// EZ Pet（Tauri 版）主进程：窗口、托盘与右键菜单、全局快捷键、行为检测、观察者、精确唤醒、系统通知、强制休息、
// 以及给页面用的全部命令（页面那边的 window.api 见 renderer/tauri-api.js，和 Electron 版接口一样）。
// 坐标约定：存的、算的都是逻辑坐标（= Electron 的 DIP），真正摆窗口时才按所在屏幕的缩放换成物理像素。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod data;
mod sys;
mod voice;

use data::*;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Condvar, Mutex, MutexGuard, OnceLock};
use std::time::Duration;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const ADAPTER: &str = include_str!("../../renderer/tauri-api.js");

// ---------- 全局状态 ----------
static APP: OnceLock<AppHandle> = OnceLock::new();
static D: OnceLock<Mutex<Data>> = OnceLock::new();
fn app() -> &'static AppHandle {
    APP.get().expect("app")
}
fn d() -> MutexGuard<'static, Data> {
    D.get().expect("data").lock().unwrap_or_else(|e| e.into_inner())
}
fn lk<T>(m: &'static Mutex<T>) -> MutexGuard<'static, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
fn bg(f: impl FnOnce() + Send + 'static) {
    std::thread::spawn(f);
}
fn bc<S: serde::Serialize + Clone>(ch: &str, p: S) {
    let _ = app().emit(ch, p);
}
fn to_pet<S: serde::Serialize + Clone>(ch: &str, p: S) {
    let _ = app().emit_to("pet", ch, p);
}
fn win(label: &str) -> Option<WebviewWindow> {
    app().get_webview_window(label)
}
fn raw_hwnd(w: &WebviewWindow) -> Option<isize> {
    w.hwnd().ok().map(|h| h.0 as isize)
}
fn settings_value() -> Value {
    Value::Object(d().settings.clone())
}
fn save_and_broadcast_settings() {
    let s = {
        let g = d();
        g.save_settings();
        Value::Object(g.settings.clone())
    };
    bc("settings", s);
}
fn open_path(p: &Path) -> String {
    match app().opener().open_path(p.to_string_lossy(), None::<&str>) {
        Ok(_) => String::new(),
        Err(e) => e.to_string(),
    }
}

// 所有窗口一样的 WebView2 参数（同一进程里必须一致）。省电模式 = 不用显卡（改了要重启）
static BROWSER_ARGS: OnceLock<String> = OnceLock::new();
fn builder(label: &str, page: &str) -> WebviewWindowBuilder<'static, Wry, AppHandle> {
    let b = WebviewWindowBuilder::new(app(), label, WebviewUrl::App(PathBuf::from(page)))
        .initialization_script(ADAPTER)
        .additional_browser_args(BROWSER_ARGS.get().map(|s| s.as_str()).unwrap_or(""));
    // 源码运行：WebView2 用单独的数据目录，不和装好的版本共用浏览器进程（否则调试参数无效、localStorage 也混在一起）
    if cfg!(debug_assertions) {
        return b.data_directory(std::env::temp_dir().join("ezpet-dev-webview"));
    }
    b
}

// ---------- 宠物窗口几何（同 main.js：窗口 = 宠物 + 一侧的气泡区） ----------
struct Geo {
    side: &'static str,
    zone: f64,
    cx: f64,
    top: f64,
    w: f64,
    h: f64,
}
static G: Mutex<Geo> = Mutex::new(Geo { side: "above", zone: 560.0, cx: 0.0, top: 0.0, w: 0.0, h: 0.0 });
fn calc_zone(pet_h: f64, wa: &sys::Rc) -> f64 {
    (wa.h - pet_h - 20.0).min(560.0).max(200.0)
}
fn pet_width(h: f64, wa: &sys::Rc) -> f64 {
    wa.w.min(js_round(h * 1.2) + 2.0 * (370.0 + 40.0))
}
fn max_pet_height(wa: &sys::Rc) -> f64 {
    (wa.h - 220.0).max(80.0).min(600.0)
}
fn window_y_for(side: &str, top: f64, zone: f64) -> f64 {
    js_round(if side == "above" { top - zone } else { top })
}
fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    v.max(lo).min(hi)
}
fn pet_h() -> f64 {
    d().num("petHeight")
}
/// 按宠物所在屏幕的缩放摆好宠物窗口
fn place_pet() {
    let Some(w) = win("pet") else { return };
    let Some(h) = raw_hwnd(&w) else { return };
    let ph = pet_h();
    let (x, y, ww, hh, cx, cy) = {
        let g = lk(&G);
        (js_round(g.cx - g.w / 2.0), window_y_for(g.side, g.top, g.zone), g.w, g.h, g.cx, g.top + ph / 2.0)
    };
    let s = sys::nearest(cx, cy).scale;
    sys::set_rect(h, (x * s).round() as i32, (y * s).round() as i32, (ww * s).round() as i32, (hh * s).round() as i32);
}
fn init_pet_geo() {
    let wa = sys::primary().work;
    let mut g = d();
    let ph = g.num("petHeight").min(max_pet_height(&wa));
    g.settings.insert("petHeight".into(), json!(ph));
    let cx = g.settings.get("petCX").filter(|v| !v.is_null()).map(js_num).filter(|v| v.is_finite()).unwrap_or(wa.x + wa.w - js_round(ph * 0.6) - 30.0);
    let top = g.settings.get("petTop").filter(|v| !v.is_null()).map(js_num).filter(|v| v.is_finite()).unwrap_or(wa.y + wa.h - ph);
    drop(g);
    let dw = sys::nearest(cx, top + ph / 2.0).work;
    let mut geo = lk(&G);
    geo.zone = calc_zone(ph, &dw);
    geo.w = pet_width(ph, &dw);
    geo.h = ph + geo.zone;
    geo.cx = clamp(cx, dw.x + 50.0, dw.x + dw.w - 50.0);
    geo.top = clamp(top, dw.y, dw.y + dw.h - ph);
}
/// 以“宠物底边中点”为锚点缩放
fn apply_pet_size(h: f64, anchor: Option<(f64, f64)>) {
    let mut h = js_round(h).max(80.0);
    let (cx, bottom) = anchor.unwrap_or_else(|| {
        let ph = pet_h();
        let g = lk(&G);
        (g.cx, g.top + ph)
    });
    let wa = sys::nearest(cx, bottom - 1.0).work;
    h = h.min(max_pet_height(&wa));
    d().settings.insert("petHeight".into(), json!(h));
    let zone = {
        let mut g = lk(&G);
        g.zone = calc_zone(h, &wa);
        g.w = pet_width(h, &wa);
        g.h = h + g.zone;
        g.cx = cx;
        g.top = bottom - h;
        g.zone
    };
    place_pet();
    to_pet("zone", zone);
    bc("settings", settings_value());
}
fn save_pet_pos() {
    let (cx, top) = {
        let g = lk(&G);
        (g.cx, g.top)
    };
    let mut g = d();
    g.settings.insert("petCX".into(), json!(cx));
    g.settings.insert("petTop".into(), json!(top));
    g.save_settings();
}

// ---------- 宠物窗口、鼠标穿透 ----------
static PET_VISIBLE: AtomicBool = AtomicBool::new(true);
static IGNORING: AtomicBool = AtomicBool::new(true);
fn create_pet_window() {
    init_pet_geo();
    let w = builder("pet", "pet.html")
        .title("EZ Pet")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build();
    let Ok(w) = w else { return };
    place_pet();
    let _ = w.set_ignore_cursor_events(true);
    let _ = w.show();
}
fn toggle_pet() {
    let Some(w) = win("pet") else { return };
    let vis = !PET_VISIBLE.load(SeqCst);
    PET_VISIBLE.store(vis, SeqCst);
    d().settings.insert("visible".into(), json!(vis));
    IGNORING.store(true, SeqCst);
    let _ = w.set_ignore_cursor_events(true);
    let _ = if vis { w.show() } else { w.hide() };
    save_and_broadcast_settings(); // 宠物页面据此决定要不要改发系统通知
    sync_watchers(); // 隐藏时观察者全部停掉
}

// ---------- 其他窗口 ----------
fn open_manager() {
    if let Some(w) = win("manager") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // 关掉 Tauri 的文件拖放接管：否则日历里拖动任务（HTML5 拖放）在 Windows 上不工作
    let _ = builder("manager", "manager.html").title("EZ Pet").skip_taskbar(true).inner_size(1060.0, 780.0).min_inner_size(480.0, 320.0).center().disable_drag_drop_handler().build();
}
fn open_task_window(id: String) {
    let label: String = format!("task-{}", id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect::<String>());
    if let Some(w) = win(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    // task.js 从地址的 # 读任务 id
    let hash = format!("if(!location.hash)history.replaceState(null,'','#'+{});", serde_json::to_string(&urlenc(&id)).unwrap());
    let _ = builder(&label, "task.html").initialization_script(&hash).title("任务详情").skip_taskbar(true).inner_size(480.0, 620.0).min_inner_size(340.0, 300.0).build();
}
fn urlenc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{:02X}", b) }).collect()
}

// 聊天窗口（原来的速记框）：像社交软件的私信，和宠物打字 / 语音聊天，/task 记任务。
// 默认出现在宠物旁边；prefill = 剪贴板速记带进来的文字。再按一次快捷键（窗口在前台时）就收起
static QUICK_PENDING: Mutex<Option<Value>> = Mutex::new(None);
const CHAT_W: f64 = 400.0;
const CHAT_H: f64 = 600.0;
fn chat_pos() -> (f64, f64) {
    let ph = pet_h();
    let (cx, top) = {
        let g = lk(&G);
        (g.cx, g.top)
    };
    let wa = sys::nearest(cx, top + ph / 2.0).work;
    let half = js_round(ph * 0.45);
    let mut x = cx - half - CHAT_W - 8.0; // 先放宠物左边，放不下就放右边
    if x < wa.x {
        x = cx + half + 8.0;
    }
    let x = clamp(x, wa.x + 8.0, wa.x + wa.w - CHAT_W - 8.0);
    let y = clamp(top + ph - CHAT_H, wa.y + 8.0, wa.y + wa.h - CHAT_H - 8.0);
    (js_round(x), js_round(y))
}
fn open_quick(prefill: Option<String>) {
    let text = prefill.unwrap_or_default();
    let qw = match win("quick") {
        Some(qw) => {
            if text.is_empty() && qw.is_visible().unwrap_or(false) && qw.is_focused().unwrap_or(false) {
                let _ = qw.hide();
                return;
            }
            if !qw.is_visible().unwrap_or(false) {
                let (x, y) = chat_pos();
                if let Some(hw) = raw_hwnd(&qw) {
                    sys::place(hw, x, y, CHAT_W, CHAT_H);
                }
            }
            let _ = qw.emit_to("quick", "quick:show", json!({ "text": text }));
            qw
        }
        None => {
            *lk(&QUICK_PENDING) = Some(json!({ "text": text }));
            let Ok(qw) = builder("quick", "chat.html").title("和秘书聊天").transparent(true).decorations(false).resizable(false).skip_taskbar(true).always_on_top(true).shadow(false).visible(false).build() else { return };
            let (x, y) = chat_pos();
            if let Some(hw) = raw_hwnd(&qw) {
                sys::place(hw, x, y, CHAT_W, CHAT_H);
            }
            qw
        }
    };
    let _ = qw.show();
    let _ = qw.set_focus();
}
fn open_quick_from_clipboard() {
    let t = app().clipboard().read_text().unwrap_or_default();
    open_quick(Some(t.trim().chars().take(6000).collect()));
}

// ---------- 全局快捷键：注册失败（被别的软件占用 / 写法不对）时把结果告诉设置页 ----------
static HK: Mutex<Vec<(u32, &'static str)>> = Mutex::new(Vec::new());
static HK_STATUS: Mutex<Option<Map<String, Value>>> = Mutex::new(None);
fn register_hotkeys() {
    let gs = app().global_shortcut();
    let _ = gs.unregister_all();
    let mut st = Map::new();
    let mut list = Vec::new();
    for (key, act) in [("quickAddKey", "quick"), ("clipKey", "clip"), ("toggleKey", "toggle")] {
        let acc = s_of(d().settings.get(key));
        let r = if acc.is_empty() {
            "off"
        } else {
            match acc.parse::<Shortcut>() {
                Err(_) => "invalid",
                Ok(sc) => {
                    if gs.register(sc).is_ok() {
                        list.push((sc.id(), act));
                        "ok"
                    } else {
                        "busy"
                    }
                }
            }
        };
        st.insert(key.into(), json!(r));
    }
    *lk(&HK) = list;
    *lk(&HK_STATUS) = Some(st);
}
fn on_hotkey(id: u32) {
    let act = lk(&HK).iter().find(|x| x.0 == id).map(|x| x.1);
    match act {
        Some("quick") => bg(|| open_quick(None)),
        Some("clip") => bg(open_quick_from_clipboard),
        Some("toggle") => {
            if !PET_VISIBLE.load(SeqCst) {
                toggle_pet();
            }
            to_pet("toggle-bubble", ());
        }
        _ => {}
    }
}

// ---------- 菜单（托盘 / 宠物右键） ----------
fn mi(id: &str, text: &str, enabled: bool, accel: Option<String>) -> MenuItem<Wry> {
    if let Some(a) = accel.filter(|a| !a.is_empty()) {
        if let Ok(m) = MenuItem::with_id(app(), id, text, enabled, Some(a.as_str())) {
            return m;
        }
    }
    MenuItem::with_id(app(), id, text, enabled, None::<&str>).unwrap()
}
fn sep() -> PredefinedMenuItem<Wry> {
    PredefinedMenuItem::separator(app()).unwrap()
}
/// 菜单、对话框的文字按语言选
fn en() -> bool {
    d().lang() == "en"
}
fn tr<'a>(e: bool, zh: &'a str, en: &'a str) -> &'a str {
    if e {
        en
    } else {
        zh
    }
}
fn hm(ts: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(ts).single().map(|t| t.format("%H:%M").to_string()).unwrap_or_default()
}
fn dnd_menu() -> Submenu<Wry> {
    let until = d().num("dndUntil") as i64;
    let e = en();
    let on = until > now_ms();
    let items = [mi("dnd:30", tr(e, "30 分钟", "30 minutes"), true, None), mi("dnd:60", tr(e, "1 小时", "1 hour"), true, None), mi("dnd:120", tr(e, "2 小时", "2 hours"), true, None), mi("dnd:tomorrow", tr(e, "到明早 7 点", "Until 7 am tomorrow"), true, None)];
    let off = mi("dnd:0", tr(e, "关闭免打扰", "Turn off Do Not Disturb"), on, None);
    let s = sep();
    let label = match (on, e) {
        (true, true) => format!("🔕 Do Not Disturb (until {})", hm(until)),
        (true, false) => format!("🔕 免打扰中（到 {}）", hm(until)),
        _ => tr(e, "🔕 免打扰", "🔕 Do Not Disturb").into(),
    };
    Submenu::with_items(app(), label, true, &[&items[0], &items[1], &items[2], &items[3], &s, &off]).unwrap()
}
fn profile_menu() -> Submenu<Wry> {
    let list = d().list_profiles();
    let items: Vec<CheckMenuItem<Wry>> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|p| CheckMenuItem::with_id(app(), format!("profile:{}", s_of(p.get("id"))), s_of(p.get("name")), true, p["active"].as_bool().unwrap_or(false), None::<&str>).unwrap())
        .collect();
    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|x| x as &dyn IsMenuItem<Wry>).collect();
    Submenu::with_items(app(), tr(en(), "🎀 切换秘书", "🎀 Switch secretary"), true, &refs).unwrap()
}
fn tray_menu() -> Menu<Wry> {
    let e = en();
    let a = [mi("quick", tr(e, "💬 和秘书聊天", "💬 Chat with secretary"), true, None), mi("clip", tr(e, "📋 剪贴板 → 任务", "📋 Clipboard → task"), true, None), mi("manager", tr(e, "待办管理", "To-do manager"), true, None), mi("togglePet", tr(e, "显示 / 隐藏宠物", "Show / hide pet"), true, None)];
    let dnd = dnd_menu();
    let b = mi("petDir", tr(e, "打开角色素材文件夹", "Open character folder"), true, None);
    let prof = profile_menu();
    let c = [mi("importPack", tr(e, "导入秘书包…", "Import secretary pack…"), true, None), mi("editPersona", tr(e, "编辑秘书台词 (persona.json)", "Edit lines (persona.en.json)"), true, None), mi("reload", tr(e, "重新加载角色", "Reload character"), true, None)];
    let (s1, q) = (sep(), mi("quit", tr(e, "退出", "Quit"), true, None));
    Menu::with_items(app(), &[&a[0], &a[1], &a[2], &a[3], &dnd, &b, &prof, &c[0], &c[1], &c[2], &s1, &q]).unwrap()
}
fn refresh_tray_menu() {
    if let Some(t) = app().tray_by_id("main") {
        let _ = t.set_menu(Some(tray_menu()));
    }
}
static FOCUS: Mutex<(bool, String)> = Mutex::new((false, String::new()));
// 专注的完整状态（宠物页面报上来的），广播给管理窗口 / 聊天窗口显示
static FOCUS_FULL: Mutex<Option<Value>> = Mutex::new(None);
fn pet_menu() {
    let (fa, ft) = lk(&FOCUS).clone();
    let (qk, ck, tk, inter) = {
        let g = d();
        (s_of(g.settings.get("quickAddKey")), s_of(g.settings.get("clipKey")), s_of(g.settings.get("toggleKey")), g.flag("interactEnabled"))
    };
    let e = en();
    let focus = if fa { mi("focusStop", &format!("{}{}{}", tr(e, "⏹ 结束专注（", "⏹ Stop focus ("), trunc(&ft, 12), tr(e, "）", ")")), true, None) } else { mi("focusStart", tr(e, "🚀 一键开工", "🚀 Start working"), true, None) };
    let a = [mi("quick", tr(e, "💬 和秘书聊天", "💬 Chat with secretary"), true, Some(qk)), mi("clip", tr(e, "📋 剪贴板 → 任务", "📋 Clipboard → task"), true, Some(ck)), mi("manager", tr(e, "添加待办…", "Add a to-do…"), true, None), mi("toggleBubble", tr(e, "显示 / 隐藏任务气泡", "Show / hide task bubble"), true, Some(tk))];
    let b = [mi("snack", tr(e, "🍪 投喂小零食", "🍪 Give a snack"), inter, None), mi("chat", tr(e, "💬 跟我说说话", "💬 Say something"), true, None), mi("summary", tr(e, "📋 今日小结", "📋 Today's summary"), true, None)];
    let dnd = dnd_menu();
    let prof = profile_menu();
    let c = [mi("petDir", tr(e, "打开角色素材文件夹", "Open character folder"), true, None), mi("editPersona", tr(e, "编辑秘书台词 (persona.json)", "Edit lines (persona.en.json)"), true, None), mi("reload", tr(e, "重新加载角色", "Reload character"), true, None), mi("togglePet", tr(e, "隐藏宠物（托盘可找回）", "Hide pet (find it in the tray)"), true, None)];
    let (s1, s2, s3, q) = (sep(), sep(), sep(), mi("quit", tr(e, "退出", "Quit"), true, None));
    let menu = Menu::with_items(app(), &[&focus, &a[0], &a[1], &a[2], &a[3], &s1, &b[0], &b[1], &b[2], &dnd, &s2, &prof, &c[0], &c[1], &c[2], &c[3], &s3, &q]).unwrap();
    if let Some(w) = win("pet") {
        let _ = w.popup_menu(&menu);
    }
}
fn pet_action(t: &str) {
    to_pet("pet:action", json!({ "type": t }));
}
fn on_menu(id: &str) {
    match id {
        "quick" => bg(|| open_quick(None)),
        "clip" => bg(open_quick_from_clipboard),
        "manager" => bg(open_manager),
        "togglePet" => toggle_pet(),
        "toggleBubble" => to_pet("toggle-bubble", ()),
        "petDir" => {
            let p = d().pet_dir.clone();
            open_path(&p);
        }
        "importPack" => bg(import_pack),
        "editPersona" => {
            edit_persona();
        }
        "reload" => {
            let s = d().scan_sprites();
            bc("sprites", s);
            reload_persona();
        }
        "quit" => quit(),
        "focusStart" | "focusStop" | "snack" | "chat" | "summary" => pet_action(id),
        _ => {
            if let Some(m) = id.strip_prefix("dnd:") {
                set_dnd(m);
            } else if let Some(p) = id.strip_prefix("profile:") {
                switch_profile(p);
            }
        }
    }
}
fn quit() {
    lk(&BRK).ending = true; // 退出时允许关掉强制休息窗口
    sys::keyboard(false, || {});
    app().exit(0);
}
// 免打扰：只放行“到点 / 马上上课”这种最紧急的提醒
fn set_dnd(m: &str) {
    let until = if m == "tomorrow" {
        use chrono::{Duration, Local, TimeZone, Timelike};
        let now = Local::now();
        let day = if now.hour() < 7 { now.date_naive() } else { now.date_naive() + Duration::days(1) };
        Local.from_local_datetime(&day.and_hms_opt(7, 0, 0).unwrap()).single().map(|t| t.timestamp_millis()).unwrap_or(0)
    } else {
        let n: i64 = m.parse().unwrap_or(0);
        if n > 0 { now_ms() + n * 60000 } else { 0 }
    };
    d().settings.insert("dndUntil".into(), json!(until));
    save_and_broadcast_settings();
    refresh_tray_menu();
}

// ---------- 行为检测：键鼠空闲 / 锁屏 / 睡眠 → 离开、回来、连续使用时长、忙碌程度（每 5 秒采样） ----------
struct Beh {
    away: bool,
    away_since: i64,
    active_since: i64,
    locked: bool,
    samples: Vec<u8>,
}
static BEH: Mutex<Beh> = Mutex::new(Beh { away: false, away_since: 0, active_since: 0, locked: false, samples: Vec::new() });
fn go_away(b: &mut Beh, reason: &str, since: i64) {
    if b.away {
        return;
    }
    b.away = true;
    b.away_since = since;
    to_pet("behavior", json!({ "type": "away", "reason": reason }));
}
fn come_back(b: &mut Beh, reason: &str) {
    if !b.away {
        return;
    }
    let away_ms = now_ms() - b.away_since;
    b.away = false;
    b.locked = false;
    b.active_since = now_ms();
    b.samples.clear();
    to_pet("behavior", json!({ "type": "back", "reason": reason, "awayMs": away_ms }));
}
fn behavior_loop() {
    lk(&BEH).active_since = now_ms();
    let mut last = now_ms();
    loop {
        std::thread::sleep(Duration::from_secs(5));
        let now = now_ms();
        let idle = sys::idle_secs();
        let locked_now = sys::screen_locked();
        let away_sec = d().num("awayMinutes").max(1.0) * 60.0;
        let mut b = lk(&BEH);
        // 两次采样隔了很久 = 电脑睡过一觉：从上次采样起算离开，并立刻重算提醒（睡眠期间定时器停了）
        if now - last > 30000 {
            b.locked = true;
            go_away(&mut b, "suspend", last);
            b.locked = false;
            wake_care_now();
        }
        last = now;
        if locked_now && !b.locked {
            b.locked = true;
            go_away(&mut b, "lock", now);
        } else if !locked_now && b.locked && b.away {
            come_back(&mut b, "unlock");
        }
        if !b.away && idle >= away_sec {
            go_away(&mut b, "idle", now - (idle * 1000.0) as i64);
        } else if b.away && !b.locked && idle < 5.0 {
            come_back(&mut b, "input");
        }
        // 最近 1 分钟里“有键鼠操作”的采样比例 = 忙碌程度
        b.samples.push(if idle < 5.0 { 1 } else { 0 });
        if b.samples.len() > 12 {
            b.samples.remove(0);
        }
        let busy = b.samples.iter().map(|x| *x as f64).sum::<f64>() / b.samples.len() as f64;
        let ev = json!({ "type": "tick", "idle": idle, "away": b.away, "activeMs": if b.away { 0 } else { now - b.active_since }, "busy": busy });
        drop(b);
        to_pet("behavior", ev);
    }
}

// ---------- 精确提醒：宠物页面算出下一次提醒时刻，这里按点唤醒（最多睡 30 分钟再醒一次重算） ----------
static WAKE_AT: Mutex<i64> = Mutex::new(0);
static WAKE_CV: Condvar = Condvar::new();
fn wake_care_now() {
    to_pet("care:wake", ());
}
fn wake_loop() {
    let mut g = lk(&WAKE_AT);
    loop {
        if *g == 0 {
            g = WAKE_CV.wait(g).unwrap_or_else(|e| e.into_inner());
            continue;
        }
        let left = *g - now_ms();
        if left <= 0 {
            *g = 0;
            drop(g);
            wake_care_now();
            g = lk(&WAKE_AT);
            continue;
        }
        g = WAKE_CV.wait_timeout(g, Duration::from_millis(left as u64)).unwrap_or_else(|e| e.into_inner()).0;
    }
}

// ---------- 观察者：前台窗口、键盘、鼠标（只在需要时运行） ----------
static FG_MS: AtomicU64 = AtomicU64::new(0);
static CURSOR_ON: AtomicBool = AtomicBool::new(false);
fn sync_watchers() {
    let visible = PET_VISIBLE.load(SeqCst);
    let (inter, apps, chat, typing) = {
        let g = d();
        (g.flag("interactEnabled"), g.flag("watchApps"), g.flag("chatterEnabled"), g.flag("typingReact"))
    };
    let focus = lk(&FOCUS).0;
    FG_MS.store(if !visible { 0 } else if focus { 2000 } else if apps && chat { 15000 } else { 0 }, SeqCst);
    sys::keyboard(visible && inter && typing, || to_pet("watch:key", ()));
    CURSOR_ON.store(visible && inter, SeqCst);
}
fn fg_loop() {
    let mut last = (String::new(), String::new());
    loop {
        let ms = FG_MS.load(SeqCst);
        if ms == 0 {
            last = (String::new(), String::new());
            std::thread::sleep(Duration::from_millis(1000));
            continue;
        }
        let now = sys::foreground();
        if now != last {
            to_pet("watch:fg", json!({ "proc": now.0, "title": now.1 }));
            last = now;
        }
        let mut slept = 0;
        while slept < ms && FG_MS.load(SeqCst) == ms {
            std::thread::sleep(Duration::from_millis(250));
            slept += 250;
        }
    }
}
// 鼠标：① 视线跟鼠标（watch:cursor，约 120ms 一次）② 宠物窗口穿透时把鼠标位置转给页面（pet:pointer，约 30 次 / 秒）
fn mouse_loop() {
    let (mut lx, mut ly, mut last_emit) = (-1e9, -1e9, 0i64);
    let mut inside = false;
    let mut lp = (i32::MIN, i32::MIN);
    loop {
        let visible = PET_VISIBLE.load(SeqCst);
        let cur_on = CURSOR_ON.load(SeqCst);
        let ign = IGNORING.load(SeqCst);
        if !visible || (!cur_on && !ign) {
            inside = false;
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }
        let (px, py) = sys::cursor_phys();
        let (x, y) = sys::cursor();
        let now = now_ms();
        if cur_on && now - last_emit >= 120 && (x - lx).abs() + (y - ly).abs() >= 4.0 {
            lx = x;
            ly = y;
            last_emit = now;
            to_pet("watch:cursor", json!({ "x": x.round(), "y": y.round() }));
        }
        if ign {
            if let Some((rx, ry, rw, rh)) = win("pet").and_then(|w| raw_hwnd(&w)).and_then(sys::window_rect) {
                let hit = px >= rx && px < rx + rw && py >= ry && py < ry + rh;
                if hit && (px, py) != lp {
                    let s = sys::nearest(x, y).scale;
                    to_pet("pet:pointer", json!({ "x": (px - rx) as f64 / s, "y": (py - ry) as f64 / s, "sx": x, "sy": y }));
                    lp = (px, py);
                } else if !hit && inside {
                    to_pet("pet:pointer", json!({ "leave": true }));
                    lp = (i32::MIN, i32::MIN);
                }
                inside = hit;
            }
        } else {
            inside = false;
        }
        std::thread::sleep(Duration::from_millis(33));
    }
}

// ---------- 正在播放的歌（小收音机显示时才查） ----------
static MEDIA_ON: AtomicBool = AtomicBool::new(false);
static MEDIA_RUNNING: AtomicBool = AtomicBool::new(false);
static MEDIA_LAST: Mutex<Option<Value>> = Mutex::new(None);
fn media_loop() {
    let Some(ms) = sys::MediaSession::open() else {
        MEDIA_RUNNING.store(false, SeqCst);
        return;
    };
    while MEDIA_ON.load(SeqCst) {
        let (t, a, p) = ms.now();
        let v = json!({ "title": t, "artist": a, "playing": p });
        let changed = lk(&MEDIA_LAST).as_ref() != Some(&v);
        if changed {
            *lk(&MEDIA_LAST) = Some(v.clone());
            to_pet("media:info", v);
        }
        std::thread::sleep(Duration::from_millis(1500));
    }
    MEDIA_RUNNING.store(false, SeqCst);
}

// ---------- 拖动 / 缩放：按全局鼠标位置驱动（约 60Hz），避免 DPI 缩放下窗口相对鼠标漂移 ----------
static LOOP_GEN: AtomicU64 = AtomicU64::new(0);
fn start_drag() {
    let gen = LOOP_GEN.fetch_add(1, SeqCst) + 1;
    let (c0x, c0y) = sys::cursor();
    let (scx, stop) = {
        let g = lk(&G);
        (g.cx, g.top)
    };
    let ph = pet_h();
    bg(move || {
        let mut last = (f64::NAN, f64::NAN);
        while LOOP_GEN.load(SeqCst) == gen {
            let (px, py) = sys::cursor();
            // 可以拖出屏幕一部分，但宠物至少要有约 35% 留在屏幕内
            let wa = sys::nearest(px, py).work;
            let cx = clamp(scx + px - c0x, wa.x - 0.15 * ph, wa.x + wa.w + 0.15 * ph);
            let top = clamp(stop + py - c0y, wa.y - 0.65 * ph, wa.y + wa.h - 0.35 * ph);
            let pos = {
                let mut g = lk(&G);
                g.cx = cx;
                g.top = top;
                (js_round(cx - g.w / 2.0), window_y_for(g.side, top, g.zone))
            };
            if pos != last {
                last = pos;
                place_pet();
            }
            std::thread::sleep(Duration::from_millis(16));
        }
    });
}
fn start_resize(sign: f64) {
    let gen = LOOP_GEN.fetch_add(1, SeqCst) + 1;
    let (c0x, _) = sys::cursor();
    let h0 = pet_h();
    let anchor = {
        let g = lk(&G);
        (g.cx, g.top + h0)
    };
    bg(move || {
        while LOOP_GEN.load(SeqCst) == gen {
            let (px, _) = sys::cursor();
            apply_pet_size(h0 + (px - c0x) * 2.0 * if sign < 0.0 { -1.0 } else { 1.0 }, Some(anchor));
            std::thread::sleep(Duration::from_millis(16));
        }
    });
}

// ---------- 秘书人设 / 多套秘书 ----------
fn reload_persona() {
    let p = d().load_persona();
    d().persona = p.clone();
    bc("persona", p);
}
fn edit_persona() -> String {
    let (file, mine) = {
        let g = d();
        (g.persona_file(), g.read_mine())
    };
    if let Ok(m) = mine {
        let lang = d().lang();
        write_json(&file, &full_persona(&m, lang)); // 格式有误时原样打开让用户修，不覆盖
    }
    open_path(&file)
}
static PET_WATCH: Mutex<Option<notify::RecommendedWatcher>> = Mutex::new(None);
fn watch_pet_dir() {
    use notify::Watcher;
    let dir = d().pet_dir.clone();
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    let w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                let _ = tx.send(p.file_name().map(|f| f.to_string_lossy().to_lowercase()).unwrap_or_default());
            }
        }
    });
    let Ok(mut w) = w else { return };
    if w.watch(&dir, notify::RecursiveMode::NonRecursive).is_err() {
        return;
    }
    *lk(&PET_WATCH) = Some(w); // 换掉旧的 watcher，旧的发送端随之关闭，旧线程结束
    bg(move || {
        while let Ok(first) = rx.recv() {
            let mut persona = is_persona_file(&first);
            while let Ok(f) = rx.recv_timeout(Duration::from_millis(300)) {
                persona |= is_persona_file(&f);
            }
            if persona {
                reload_persona();
            } else {
                let s = d().scan_sprites();
                bc("sprites", s);
            }
            let p = d().list_profiles();
            bc("profiles", p);
        }
    });
}
fn switch_profile(id: &str) -> Value {
    let id = base_name(id);
    if id.is_empty() || !d().profile_dir(&id).is_dir() {
        return json!({ "error": "找不到这套秘书的文件夹" });
    }
    d().apply_profile(&id);
    save_and_broadcast_settings();
    let s = d().scan_sprites();
    bc("sprites", s);
    reload_persona();
    watch_pet_dir();
    let p = d().list_profiles();
    bc("profiles", p);
    refresh_tray_menu();
    json!({})
}
// 导入秘书包：一个文件夹（立绘图片 + 可选的 persona.json），复制成新的一套秘书并切过去，不覆盖现有的
fn import_pack() {
    let e = en();
    let Some(src) = app().dialog().file().set_title(tr(e, "选择秘书包文件夹（立绘图片 + persona.json）", "Choose a secretary pack folder (images + persona.json)")).blocking_pick_folder().and_then(|p| p.into_path().ok()) else { return };
    let files: Vec<String> = std::fs::read_dir(&src)
        .map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| { let l = f.to_lowercase(); is_persona_file(&l) || IMAGE_EXT.iter().any(|e| l.ends_with(&format!(".{e}"))) }).collect())
        .unwrap_or_default();
    if files.is_empty() {
        app().dialog().message(tr(e, "这个文件夹里没有图片或 persona.json", "This folder has no images or persona.json")).kind(MessageDialogKind::Warning).blocking_show();
        return;
    }
    let base = Some(safe_name(&base_name(&src.to_string_lossy()))).filter(|s| !s.is_empty()).unwrap_or_else(|| "秘书包".into());
    let mut id = base.clone();
    let mut i = 2;
    while d().profile_dir(&id).exists() {
        id = format!("{base} {i}");
        i += 1;
    }
    let dir = d().profile_dir(&id);
    let _ = std::fs::create_dir_all(&dir);
    for f in &files {
        let _ = std::fs::copy(src.join(f), dir.join(f));
    }
    switch_profile(&id);
    let msg = if e { format!("Imported \"{id}\" and switched to it ({} files).\nYour other secretaries are still there; switch back any time from My Secretary or the tray menu.", files.len()) } else { format!("已导入「{id}」并切换过去（{} 个文件）。\n原来的秘书还在，随时可以在「我的专属秘书」或托盘菜单里切回去。", files.len()) };
    app().dialog().message(msg).kind(MessageDialogKind::Info).blocking_show();
}

// ---------- 强制休息：铺满每块屏幕，倒计时结束或按住 Shift 5 秒才解锁 ----------
struct Brk {
    labels: Vec<String>,
    info: Value,
    ending: bool,
    primary: String,
    gen: u64,
}
static BRK: Mutex<Brk> = Mutex::new(Brk { labels: Vec::new(), info: Value::Null, ending: false, primary: String::new(), gen: 0 });
fn clip_s(v: &Value, k: &str, n: usize) -> String {
    trunc(&s_of(v.get(k)), n)
}
fn start_break(info: Value) -> bool {
    if !lk(&BRK).labels.is_empty() || !info.is_object() {
        return false;
    }
    let (secs_default, sprite, wall, theme) = {
        let g = d();
        let sp = g.scan_sprites();
        let sprite = sp.get("idle").or(sp.get("happy")).and_then(|a| a.get(0)).map(js_str).unwrap_or_default();
        (g.num("breakSeconds"), sprite, g.break_wallpaper(), if s_of(g.settings.get("bubbleTheme")) == "dark" { "dark" } else { "light" })
    };
    let s0 = js_num(info.get("seconds").unwrap_or(&Value::Null));
    let base = if s0.is_finite() && s0 != 0.0 { s0 } else if secs_default.is_finite() && secs_default != 0.0 { secs_default } else { 60.0 };
    let seconds = clamp(js_round(base), 5.0, 1800.0) as i64;
    let bi = json!({
      "kind": clip_s(&info, "kind", 20), "icon": clip_s(&info, "icon", 8), "title": clip_s(&info, "title", 80), "text": clip_s(&info, "text", 200),
      "hint": clip_s(&info, "hint", 80), "doneText": clip_s(&info, "doneText", 80), "name": clip_s(&info, "name", 20),
      "seconds": seconds, "endsAt": now_ms() + seconds * 1000, "holdMs": 5000, "wallpaper": wall, "sprite": sprite, "theme": theme,
    });
    let gen = {
        let mut b = lk(&BRK);
        b.info = bi;
        b.ending = false;
        b.gen += 1;
        b.gen
    };
    for (i, disp) in sys::displays().into_iter().enumerate() {
        let label = format!("break{gen}_{i}");
        if disp.primary {
            lk(&BRK).primary = label.clone();
        }
        let Ok(w) = builder(&label, "break.html").title("休息一下").decorations(false).resizable(false).skip_taskbar(true).always_on_top(true).shadow(false).visible(false).build() else { continue };
        if let Some(h) = raw_hwnd(&w) {
            sys::set_rect(h, disp.phys.x as i32, disp.phys.y as i32, disp.phys.w as i32, disp.phys.h as i32);
        }
        let primary = disp.primary;
        let (w2, l2) = (w.clone(), label.clone());
        w.on_window_event(move |e| match e {
            // Alt+F4 之类关不掉
            WindowEvent::CloseRequested { api, .. } => {
                if !lk(&BRK).ending {
                    api.prevent_close();
                }
            }
            // 切走了就拉回来（点了另一块屏幕上的休息窗口不算切走）
            WindowEvent::Focused(false) => {
                let w3 = w2.clone();
                bg(move || {
                    std::thread::sleep(Duration::from_millis(150));
                    let labels = {
                        let b = lk(&BRK);
                        if b.ending { return; }
                        b.labels.clone()
                    };
                    if labels.iter().any(|l| win(l).and_then(|x| x.is_focused().ok()).unwrap_or(false)) {
                        return;
                    }
                    let _ = w3.set_always_on_top(true);
                    if primary {
                        let _ = w3.set_focus();
                    }
                });
            }
            // 万一还是被关掉了：去掉它；一块屏幕都不剩就当提前解锁，免得状态卡住
            WindowEvent::Destroyed => {
                let l = l2.clone();
                bg(move || {
                    let empty = {
                        let mut b = lk(&BRK);
                        if b.ending || !b.labels.contains(&l) { return; }
                        b.labels.retain(|x| x != &l);
                        b.labels.is_empty()
                    };
                    if empty {
                        finish_break("skip", true);
                    }
                });
            }
            _ => {}
        });
        lk(&BRK).labels.push(label);
        let _ = w.show();
        if primary {
            let _ = w.set_focus();
        }
    }
    // 兜底：页面没回报也按时结束
    bg(move || {
        std::thread::sleep(Duration::from_millis(seconds as u64 * 1000 + 6000));
        if lk(&BRK).gen == gen {
            end_break("done");
        }
    });
    true
}
fn end_break(reason: &str) {
    finish_break(reason, false);
}
fn finish_break(reason: &str, already_empty: bool) {
    let (labels, kind) = {
        let mut b = lk(&BRK);
        if b.labels.is_empty() && !already_empty {
            return;
        }
        b.ending = true;
        b.gen += 1;
        (std::mem::take(&mut b.labels), s_of(b.info.get("kind")))
    };
    for l in labels {
        if let Some(w) = win(&l) {
            let _ = w.destroy();
        }
    }
    {
        let mut b = lk(&BRK);
        b.info = Value::Null;
        b.ending = false;
    }
    to_pet("break:end", json!({ "reason": reason, "kind": kind }));
}

// ============================== 命令（window.api） ==============================
mod cmd {
    use super::*;

    // ----- 任务 -----
    #[tauri::command]
    pub fn tasks_get() -> Value {
        d().decorated()
    }
    fn broadcast_tasks() {
        let t = {
            let g = d();
            g.save_tasks();
            g.decorated()
        };
        bc("tasks", t);
    }
    #[tauri::command]
    pub fn tasks_add(t: Value) -> Value {
        let due = t.get("due").filter(|v| !v.is_null() && v.as_str() != Some("")).cloned().unwrap_or(Value::Null);
        let rep = if due.is_null() { Value::Null } else { t.get("repeat").and_then(|v| v.as_str()).filter(|r| is_repeat(r)).map(|r| json!(r)).unwrap_or(Value::Null) };
        let pr = t.get("priority").and_then(|v| v.as_i64()).filter(|p| (1..=3).contains(p)).unwrap_or(2);
        let task = json!({
          "id": new_id(4), "title": s_of(t.get("title")).trim(), "text": s_of(t.get("text")).trim(), "priority": pr,
          "due": due, "repeat": rep, "links": t.get("links").cloned().filter(|v| !v.is_null()).unwrap_or(json!([])),
          "images": t.get("images").cloned().filter(|v| !v.is_null()).unwrap_or(json!([])), "done": false, "createdAt": now_ms(),
        });
        d().tasks.push(task.clone());
        broadcast_tasks();
        // 宠物回一句“记下啦”（速记窗口记的尤其需要这个反馈）
        to_pet("task-added", json!({ "id": task["id"], "title": task["title"], "due": task["due"], "repeat": task["repeat"], "source": s_of(t.get("source")) }));
        task
    }
    #[tauri::command]
    pub fn tasks_update(id: String, patch: Value) {
        let Value::Object(p) = patch else { return };
        {
            let mut g = d();
            let Some(i) = g.tasks.iter().position(|x| x.get("id").and_then(|v| v.as_str()) == Some(&id)) else { return };
            if let Some(Value::Array(keep)) = p.get("images") {
                let old: Vec<String> = g.tasks[i].get("images").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                let gone: Vec<String> = old.into_iter().filter(|n| !keep.contains(&json!(n))).collect();
                g.remove_images(&gone);
            }
            let t = g.tasks[i].as_object_mut().unwrap();
            for (k, v) in &p {
                t.insert(k.clone(), v.clone());
            }
            if p.contains_key("repeat") || p.contains_key("due") {
                let has_due = t.get("due").map(|v| !v.is_null() && v.as_str() != Some("")).unwrap_or(false);
                let r = t.get("repeat").and_then(|v| v.as_str()).filter(|r| has_due && is_repeat(r)).map(|r| json!(r)).unwrap_or(Value::Null);
                t.insert("repeat".into(), r);
            }
            if p.get("done") == Some(&Value::Bool(false)) {
                t.remove("doneAt");
            }
        }
        broadcast_tasks();
    }
    #[tauri::command]
    pub fn tasks_complete(id: String) {
        let ev = {
            let mut g = d();
            let Some(t) = g.tasks.iter_mut().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(&id)) else { return };
            // 重复任务：不标记完成，而是把截止时间推到下一次，并记一笔完成次数
            let next = match (t.get("repeat").and_then(|v| v.as_str()), t.get("due").and_then(|v| v.as_str())) {
                (Some(r), Some(due)) if !r.is_empty() && !due.is_empty() => next_repeat_due(due, r),
                _ => None,
            };
            let o = t.as_object_mut().unwrap();
            if let Some(n) = &next {
                o.insert("due".into(), json!(n));
                o.insert("lastDoneAt".into(), json!(now_ms()));
                let c = o.get("doneCount").map(js_num).filter(|x| x.is_finite()).unwrap_or(0.0);
                o.insert("doneCount".into(), json!(c as i64 + 1));
            } else {
                o.insert("done".into(), json!(true));
                o.insert("doneAt".into(), json!(now_ms()));
            }
            json!({ "id": o["id"], "title": o.get("title").cloned().unwrap_or(Value::Null), "nextDue": next })
        };
        broadcast_tasks();
        to_pet("task-completed", ev);
    }
    #[tauri::command]
    pub fn tasks_delete(id: String) {
        {
            let mut g = d();
            if let Some(t) = g.tasks.iter().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(&id)) {
                let imgs: Vec<String> = t.get("images").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                g.remove_images(&imgs);
            }
            g.tasks.retain(|x| x.get("id").and_then(|v| v.as_str()) != Some(&id));
        }
        broadcast_tasks();
    }
    #[tauri::command]
    pub fn tasks_clear_done() {
        {
            let mut g = d();
            let imgs: Vec<String> = g.tasks.iter().filter(|t| t.get("done") == Some(&Value::Bool(true))).flat_map(|t| t.get("images").and_then(|v| v.as_array()).cloned().unwrap_or_default()).filter_map(|x| x.as_str().map(String::from)).collect();
            g.remove_images(&imgs);
            g.tasks.retain(|t| t.get("done") != Some(&Value::Bool(true)));
        }
        broadcast_tasks();
    }

    // ----- 文件、图片 -----
    fn manager_parent() -> Option<WebviewWindow> {
        win("manager")
    }
    #[tauri::command]
    pub async fn dialog_files() -> Value {
        let mut dlg = app().dialog().file();
        if let Some(w) = manager_parent() {
            dlg = dlg.set_parent(&w);
        }
        let list = dlg.blocking_pick_files().unwrap_or_default();
        Value::Array(list.into_iter().filter_map(|f| f.into_path().ok()).map(|p| json!({ "type": "file", "target": p.to_string_lossy(), "name": base_name(&p.to_string_lossy()) })).collect())
    }
    #[tauri::command]
    pub async fn dialog_images() -> Value {
        let mut dlg = app().dialog().file().add_filter("图片", &IMAGE_EXT);
        if let Some(w) = manager_parent() {
            dlg = dlg.set_parent(&w);
        }
        let list = dlg.blocking_pick_files().unwrap_or_default();
        let g = d();
        Value::Array(list.into_iter().filter_map(|f| f.into_path().ok()).filter_map(|p| g.import_image_file(&p)).collect())
    }
    #[tauri::command]
    pub async fn dialog_ics() -> Value {
        let mut dlg = app().dialog().file().add_filter("日历文件 (.ics)", &["ics"]);
        if let Some(w) = manager_parent() {
            dlg = dlg.set_parent(&w);
        }
        let Some(p) = dlg.blocking_pick_file().and_then(|f| f.into_path().ok()) else { return Value::Null };
        json!({ "name": base_name(&p.to_string_lossy()), "text": std::fs::read_to_string(&p).unwrap_or_default() })
    }
    #[tauri::command]
    pub fn image_import(p: String) -> Value {
        d().import_image_file(Path::new(&p)).unwrap_or(Value::Null)
    }
    #[tauri::command]
    pub fn image_save(data: String, ext: String) -> Value {
        use base64::Engine;
        let ext = if IMAGE_EXT.contains(&ext.as_str()) { ext } else { "png".into() };
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).unwrap_or_default();
        let name = format!("{}.{}", new_id(5), ext);
        let g = d();
        let _ = std::fs::write(g.paths.img.join(&name), bytes);
        g.image_entry(&name)
    }
    #[tauri::command]
    pub fn read_text_file(p: String) -> String {
        std::fs::read_to_string(p).unwrap_or_default()
    }
    #[tauri::command]
    pub fn open_target(t: String) -> String {
        let l = t.to_lowercase();
        if l.starts_with("http://") || l.starts_with("https://") {
            let _ = app().opener().open_url(&t, None::<&str>);
            return String::new();
        }
        open_path(Path::new(&t)) // 失败时返回错误信息
    }
    #[tauri::command]
    pub fn open_image(n: String) -> String {
        let p = d().paths.img.join(base_name(&n));
        open_path(&p)
    }

    // ----- 设置、立绘 -----
    #[tauri::command]
    pub fn settings_get() -> Value {
        settings_value()
    }
    #[tauri::command]
    pub fn settings_set(patch: Value) {
        let Value::Object(p) = patch else { return };
        let old_lang = d().lang();
        let (keys, ph) = d().apply_settings(&p);
        if keys {
            register_hotkeys();
        }
        if d().lang() != old_lang {
            // 换语言：台词换成那种语言的一套，菜单也重建
            reload_persona();
            refresh_tray_menu();
        }
        sync_watchers();
        if let Some(h) = ph {
            apply_pet_size(h, None);
        }
        save_and_broadcast_settings();
    }
    #[tauri::command]
    pub fn sprites_get() -> Value {
        d().scan_sprites()
    }

    // ----- 收音机 -----
    #[tauri::command]
    pub fn media_watch(on: bool) {
        MEDIA_ON.store(on, SeqCst);
        if !on {
            return;
        }
        if let Some(v) = lk(&MEDIA_LAST).clone() {
            to_pet("media:info", v);
        }
        if !MEDIA_RUNNING.swap(true, SeqCst) {
            bg(media_loop);
        }
    }
    #[tauri::command]
    pub fn media_key(name: String) {
        sys::media_key(&name);
    }

    // ----- 宠物窗口 -----
    #[tauri::command]
    pub fn pet_drag_start() {
        start_drag();
    }
    #[tauri::command]
    pub fn pet_resize_start(sign: f64) {
        start_resize(sign);
    }
    #[tauri::command]
    pub fn pet_loop_end() {
        LOOP_GEN.fetch_add(1, SeqCst);
        save_pet_pos();
    }
    #[tauri::command]
    pub fn pet_resize_by(delta: f64) {
        let h = pet_h();
        apply_pet_size(h + delta, None);
        save_pet_pos();
    }
    #[tauri::command]
    pub fn pet_get_env() -> Value {
        let ph = pet_h();
        let g = lk(&G);
        let wa = sys::nearest(g.cx.round(), (g.top + ph / 2.0).round()).work;
        json!({ "x": js_round(g.cx - g.w / 2.0), "y": window_y_for(g.side, g.top, g.zone), "z": g.zone, "side": g.side, "wa": wa.json() })
    }
    #[tauri::command]
    pub fn pet_set_side(side: String) {
        let s: &'static str = match side.as_str() {
            "above" => "above",
            "below" => "below",
            _ => return,
        };
        {
            let mut g = lk(&G);
            if g.side == s {
                return;
            }
            g.side = s; // 宠物位置不变，只把窗口移到另一侧
        }
        place_pet();
    }
    #[tauri::command]
    pub fn pet_ignore_mouse(ignore: bool) {
        IGNORING.store(ignore, SeqCst);
        if let Some(w) = win("pet") {
            let _ = w.set_ignore_cursor_events(ignore);
        }
    }
    #[tauri::command]
    pub fn pet_menu() {
        bg(super::pet_menu);
    }
    #[tauri::command]
    pub fn manager_open() {
        bg(open_manager);
    }
    #[tauri::command]
    pub fn task_open_window(id: String) {
        bg(move || open_task_window(id));
    }

    // ----- 课程表 -----
    #[tauri::command]
    pub fn courses_get() -> Value {
        Value::Array(d().courses.clone())
    }
    fn commit_courses() {
        let c = {
            let g = d();
            g.save_courses();
            Value::Array(g.courses.clone())
        };
        bc("courses", c);
    }
    fn push_unique(g: &mut Data, cc: Value) -> bool {
        if s_of(cc.get("name")).is_empty() {
            return false;
        }
        let sig = full_sig(&cc);
        if g.courses.iter().any(|x| full_sig(x) == sig) {
            return false;
        }
        g.courses.push(cc);
        true
    }
    fn without_id(c: &Value, src: Option<&str>) -> Value {
        let mut o = c.clone();
        if let Some(m) = o.as_object_mut() {
            m.remove("id");
            if let Some(s) = src {
                m.insert("source".into(), json!(s));
            }
        }
        o
    }
    #[tauri::command]
    pub fn courses_add(list: Vec<Value>) -> Value {
        let mut added = 0;
        {
            let mut g = d();
            for c in &list {
                if push_unique(&mut g, clean_course(&without_id(c, None), None)) {
                    added += 1;
                }
            }
        }
        commit_courses();
        json!({ "added": added, "skipped": list.len() - added })
    }
    #[tauri::command]
    pub fn courses_update(id: String, patch: Value) {
        {
            let mut g = d();
            let Some(i) = g.courses.iter().position(|c| c.get("id").and_then(|v| v.as_str()) == Some(&id)) else { return };
            let mut m = g.courses[i].as_object().cloned().unwrap_or_default();
            if let Value::Object(p) = patch {
                for (k, v) in p {
                    m.insert(k, v);
                }
            }
            g.courses[i] = clean_course(&Value::Object(m), Some(&id));
        }
        commit_courses();
    }
    #[tauri::command]
    pub fn courses_delete(id: String) {
        d().courses.retain(|c| c.get("id").and_then(|v| v.as_str()) != Some(&id));
        commit_courses();
    }
    #[tauri::command]
    pub fn courses_clear() {
        d().courses.clear();
        commit_courses();
    }
    #[tauri::command]
    pub fn courses_import(payload: Value) -> Value {
        let list = payload.get("list").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let mut added = 0;
        {
            let mut g = d();
            if payload.get("replaceIcs").map(|v| v.as_bool().unwrap_or(false) || js_str(v) == "true").unwrap_or(false) {
                g.courses.retain(|c| c.get("source").and_then(|v| v.as_str()) != Some("ics"));
            }
            for c in &list {
                if push_unique(&mut g, clean_course(&without_id(c, Some("ics")), None)) {
                    added += 1;
                }
            }
        }
        commit_courses();
        json!({ "added": added, "skipped": list.len() - added })
    }

    // ----- 行为、速记、快捷键、提醒 -----
    #[tauri::command]
    pub fn behavior_get() -> Value {
        let b = lk(&BEH);
        json!({ "away": b.away, "activeMs": if b.away { 0 } else { now_ms() - b.active_since } })
    }
    #[tauri::command]
    pub fn quick_open() {
        bg(|| open_quick(None));
    }
    #[tauri::command]
    pub fn quick_close() {
        voice::stop();
        if let Some(w) = win("quick") {
            let _ = w.hide();
        }
    }
    #[tauri::command]
    pub fn quick_pending() -> Value {
        lk(&QUICK_PENDING).take().unwrap_or(Value::Null)
    }
    #[tauri::command]
    pub fn quick_resize(height: f64) {
        let Some(w) = win("quick") else { return };
        let Some(h) = raw_hwnd(&w) else { return };
        let Some((x, y, _, _)) = sys::window_rect(h) else { return };
        let ds = sys::displays();
        let s = ds.iter().find(|d| d.phys.contains(x as f64 + 10.0, y as f64 + 10.0)).map(|d| d.scale).unwrap_or(1.0);
        let hh = js_round(height.max(150.0).min(620.0));
        sys::set_rect(h, x, y, (560.0 * s).round() as i32, (hh * s).round() as i32);
    }
    #[tauri::command]
    pub fn hotkeys_status() -> Value {
        Value::Object(lk(&HK_STATUS).clone().unwrap_or_default())
    }
    #[tauri::command]
    pub fn care_schedule(ts: f64) {
        let mut g = lk(&WAKE_AT);
        if !ts.is_finite() || ts <= 0.0 {
            *g = 0;
        } else {
            let delay = (ts as i64 - now_ms()).max(0).min(30 * 60000);
            *g = now_ms() + delay + 50;
        }
        WAKE_CV.notify_all();
    }
    // 系统通知（宠物被隐藏时兜底，或设置为截止 / 上课总是发）；点通知 → 打开宠物并定位到任务
    #[tauri::command]
    pub fn notify_native(n: Value) {
        let title: String = Some(s_of(n.get("title"))).filter(|s| !s.is_empty()).unwrap_or_else(|| "桌宠提醒".into()).chars().take(80).collect();
        let body: String = s_of(n.get("body")).chars().take(300).collect();
        let task = Some(s_of(n.get("taskId"))).filter(|s| !s.is_empty());
        bg(move || {
            let id = if cfg!(debug_assertions) { tauri_winrt_notification::Toast::POWERSHELL_APP_ID.to_string() } else { app().config().identifier.clone() };
            let _ = tauri_winrt_notification::Toast::new(&id)
                .title(&title)
                .text1(&body)
                .on_activated(move |_| {
                    if !PET_VISIBLE.load(SeqCst) {
                        toggle_pet();
                    }
                    if let Some(t) = &task {
                        to_pet("pet:openTask", t.clone());
                    }
                    Ok(())
                })
                .show();
        });
    }

    // ----- 秘书 -----
    #[tauri::command]
    pub fn persona_get() -> Value {
        d().persona.clone()
    }
    #[tauri::command]
    pub fn persona_edit() -> String {
        edit_persona()
    }
    #[tauri::command]
    pub fn persona_set(patch: Value) -> Value {
        let (file, mine) = {
            let g = d();
            (g.persona_file(), g.read_mine())
        };
        let Ok(mut mine) = mine else { return json!({ "error": "persona.json 格式有误，请先修好或删掉它" }) };
        let (lang, dir) = {
            let g = d();
            (g.lang(), g.pet_dir.clone())
        };
        for k in ["name", "userCall"] {
            if let Some(v) = patch.get(k).and_then(|v| v.as_str()) {
                if k == "name" && lang == "en" {
                    // 名字统一存在 persona.json
                    let zf = dir.join("persona.json");
                    let mut zh = read_json(&zf).and_then(|v| v.as_object().cloned()).unwrap_or_default();
                    zh.insert("name".into(), json!(trunc(v.trim(), 20)));
                    write_json(&zf, &full_persona(&zh, "zh"));
                    continue;
                }
                mine.insert(k.into(), json!(trunc(v.trim(), 20)));
            }
        }
        write_json(&file, &full_persona(&mine, lang));
        reload_persona();
        json!({})
    }
    #[tauri::command]
    pub fn persona_import() {
        bg(import_pack);
    }
    #[tauri::command]
    pub fn pet_open_dir() -> String {
        let p = d().pet_dir.clone();
        open_path(&p)
    }
    #[tauri::command]
    pub fn profiles_list() -> Value {
        d().list_profiles()
    }
    #[tauri::command]
    pub fn profiles_switch(id: String) -> Value {
        switch_profile(&id)
    }
    // 新建：复制当前这套作为起点（立绘 + persona.json），名字改成新名字，然后切过去
    #[tauri::command]
    pub fn profiles_create(name: String) -> Value {
        let id = safe_name(&name);
        if id.is_empty() {
            return json!({ "error": "先给新秘书起个名字吧" });
        }
        let (dir, src) = {
            let g = d();
            (g.profile_dir(&id), g.pet_dir.clone())
        };
        if dir.exists() {
            return json!({ "error": format!("已经有叫「{id}」的秘书了") });
        }
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(rd) = std::fs::read_dir(&src) {
            for e in rd.flatten() {
                let f = e.file_name().to_string_lossy().into_owned();
                let l = f.to_lowercase();
                if is_persona_file(&l) || IMAGE_EXT.iter().any(|x| l.ends_with(&format!(".{x}"))) {
                    let _ = std::fs::copy(e.path(), dir.join(&f));
                }
            }
        }
        let mut mine = read_json(&dir.join("persona.json")).and_then(|v| v.as_object().cloned()).unwrap_or_default();
        mine.insert("name".into(), json!(trunc(&id, 20)));
        write_json(&dir.join("persona.json"), &full_persona(&mine, "zh"));
        switch_profile(&id)
    }
    // 删除：放进回收站（还能找回）；正在用的先切回默认
    #[tauri::command]
    pub async fn profiles_delete(id: String) -> Value {
        let id = base_name(&id);
        let (dir, names) = {
            let g = d();
            (g.profile_dir(&id), profile_names(&g.paths.base_pet))
        };
        if id.is_empty() || !dir.is_dir() {
            return json!({ "error": "找不到这套秘书的文件夹" });
        }
        if names.len() <= 1 {
            return json!({ "error": "至少要留一套秘书哦" });
        }
        let active = s_of(d().settings.get("petProfile")) == id;
        if active {
            let other = names.iter().find(|n| **n != id).cloned().unwrap_or_default();
            switch_profile(&other);
        }
        if let Err(e) = trash::delete(&dir) {
            return json!({ "error": format!("删除失败：{e}") });
        }
        let p = d().list_profiles();
        bc("profiles", p);
        refresh_tray_menu();
        json!({})
    }
    #[tauri::command]
    pub fn profiles_open_dir(id: String) -> String {
        let p = d().profile_dir(&base_name(&id));
        open_path(&p)
    }

    // ----- AI、专注 -----
    #[tauri::command]
    pub async fn ai_parse(text: String) -> Value {
        let (p, m) = {
            let g = d();
            (s_of(g.settings.get("aiProvider")), s_of(g.settings.get("aiModel")))
        };
        let r = tauri::async_runtime::spawn_blocking(move || ai::parse(&text, &p, &m)).await;
        match r {
            Ok(Ok(tasks)) => json!({ "tasks": tasks }),
            Ok(Err(e)) => json!({ "error": e }),
            Err(e) => json!({ "error": e.to_string() }),
        }
    }
    #[tauri::command]
    pub async fn ai_chat(messages: Value) -> Value {
        let (p, m) = {
            let g = d();
            (s_of(g.settings.get("aiProvider")), s_of(g.settings.get("aiModel")))
        };
        let r = tauri::async_runtime::spawn_blocking(move || ai::chat(&messages, &p, &m)).await;
        match r {
            Ok(Ok(text)) => json!({ "text": text }),
            Ok(Err(e)) => json!({ "error": e }),
            Err(e) => json!({ "error": e.to_string() }),
        }
    }
    // 语音：识别出的文字 → voice:text {text, final}；开始 / 结束 → voice:state {on, error}（聊天窗口和宠物都收）
    #[tauri::command]
    pub async fn voice_start(lang: String) -> Value {
        let r = tauri::async_runtime::spawn_blocking(move || {
            voice::start(
                &lang,
                |text, fin| bc("voice:text", json!({ "text": text, "final": fin })),
                |error| bc("voice:state", json!({ "on": false, "error": error })),
            )
        })
        .await
        .unwrap_or_else(|e| Err(e.to_string()));
        match r {
            Ok(()) => {
                bc("voice:state", json!({ "on": true }));
                json!({})
            }
            Err(e) => {
                bc("voice:state", json!({ "on": false, "error": e }));
                json!({ "error": e })
            }
        }
    }
    #[tauri::command]
    pub async fn voice_stop() {
        let _ = tauri::async_runtime::spawn_blocking(voice::stop).await;
        bc("voice:state", json!({ "on": false }));
    }
    #[tauri::command]
    pub fn focus_state(s: Value) {
        let active = s.get("active").map(|v| v.as_bool().unwrap_or(false)).unwrap_or(false);
        *lk(&FOCUS) = (active, if active { s_of(s.get("title")) } else { String::new() });
        *lk(&FOCUS_FULL) = Some(s.clone());
        bc("focus", s);
        sync_watchers();
    }
    #[tauri::command]
    pub fn focus_get() -> Value {
        lk(&FOCUS_FULL).clone().unwrap_or(json!({ "active": false }))
    }
    // 管理窗口 / 聊天窗口 → 宠物：开始专注某件事（task 空 = 让宠物挑最该做的那件；"free" = 自由专注）、结束专注
    #[tauri::command]
    pub fn focus_start(task: Option<String>, minutes: f64) {
        to_pet("pet:action", json!({ "type": "focusStartTask", "taskId": task, "minutes": minutes }));
    }
    #[tauri::command]
    pub fn focus_stop() {
        pet_action("focusStop");
    }
    // 专注记录：data/focus.json，每次专注结束（做完或中途结束）记一条，最多留 3000 条
    fn focus_file() -> PathBuf {
        d().paths.data.join("focus.json")
    }
    // 专注块（日历里排好的“什么时候专注做哪件事”）：data/blocks.json，[{id, taskId, title, start: 'YYYY-MM-DDTHH:mm', minutes}]
    fn blocks_file() -> PathBuf {
        d().paths.data.join("blocks.json")
    }
    #[tauri::command]
    pub fn blocks_get() -> Value {
        read_json(&blocks_file()).filter(|v| v.is_array()).unwrap_or(json!([]))
    }
    fn blocks_save(list: Vec<Value>) {
        // 只留最近 60 天的，免得越积越多
        let cutoff = (chrono::Local::now() - chrono::Duration::days(60)).format("%Y-%m-%dT%H:%M").to_string();
        let list: Vec<Value> = list.into_iter().filter(|b| s_of(b.get("start")) >= cutoff).collect();
        let v = Value::Array(list);
        write_json(&blocks_file(), &v);
        bc("blocks", v);
    }
    #[tauri::command]
    pub fn blocks_add(b: Value) -> Value {
        let start = s_of(b.get("start"));
        if chrono::NaiveDateTime::parse_from_str(&start, "%Y-%m-%dT%H:%M").is_err() {
            return json!({ "error": "时间格式不对" });
        }
        let minutes = js_round(js_num(b.get("minutes").unwrap_or(&json!(25)))).max(5.0).min(480.0) as i64;
        let blk = json!({ "id": new_id(4), "taskId": b.get("taskId").cloned().unwrap_or(Value::Null), "title": trunc(s_of(b.get("title")).trim(), 120), "start": start, "minutes": minutes });
        let mut list = blocks_get().as_array().cloned().unwrap_or_default();
        list.push(blk.clone());
        blocks_save(list);
        blk
    }
    #[tauri::command]
    pub fn blocks_update(id: String, patch: Value) {
        let mut list = blocks_get().as_array().cloned().unwrap_or_default();
        if let Some(b) = list.iter_mut().find(|b| s_of(b.get("id")) == id) {
            if let Some(st) = patch.get("start").and_then(|v| v.as_str()).filter(|s| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").is_ok()) {
                b["start"] = json!(st);
            }
            if let Some(m) = patch.get("minutes").map(js_num).filter(|m| m.is_finite()) {
                b["minutes"] = json!(js_round(m).max(5.0).min(480.0) as i64);
            }
        }
        blocks_save(list);
    }
    #[tauri::command]
    pub fn blocks_delete(id: String) {
        let list: Vec<Value> = blocks_get().as_array().cloned().unwrap_or_default().into_iter().filter(|b| s_of(b.get("id")) != id).collect();
        blocks_save(list);
    }
    #[tauri::command]
    pub fn focus_log_get() -> Value {
        read_json(&focus_file()).filter(|v| v.is_array()).unwrap_or(json!([]))
    }
    #[tauri::command]
    pub fn focus_log_add(entry: Value) {
        let mut list = focus_log_get().as_array().cloned().unwrap_or_default();
        list.push(entry);
        if list.len() > 3000 {
            let n = list.len() - 3000;
            list.drain(..n);
        }
        let v = Value::Array(list);
        write_json(&focus_file(), &v);
        bc("focus-log", v);
    }

    // ----- 强制休息 -----
    #[tauri::command]
    pub async fn break_start(info: Value) -> bool {
        tauri::async_runtime::spawn_blocking(move || start_break(info)).await.unwrap_or(false)
    }
    #[tauri::command]
    pub fn break_info(window: WebviewWindow) -> Value {
        let b = lk(&BRK);
        if b.info.is_null() {
            return Value::Null;
        }
        let mut v = b.info.clone();
        v["main"] = json!(window.label() == b.primary);
        v
    }
    #[tauri::command]
    pub fn break_finish() {
        bg(|| end_break("done"));
    }
    #[tauri::command]
    pub fn break_unlock() {
        bg(|| end_break("skip"));
    }
    #[tauri::command]
    pub fn break_test() {
        pet_action("breakTest");
    }
}

// ============================== 启动 ==============================
fn main() {
    let mut b = tauri::Builder::default();
    // 已经开着一个：把宠物叫出来 + 打开待办管理。只在正式版启用，源码运行时能和装好的版本同时开着测试
    if !cfg!(debug_assertions) {
        b = b.plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {
            if !PET_VISIBLE.load(SeqCst) {
                toggle_pet();
            }
            bg(open_manager);
        }));
    }
    b.plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|_app, sc, ev| {
                    if ev.state() == ShortcutState::Pressed {
                        on_hotkey(sc.id());
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            cmd::tasks_get, cmd::tasks_add, cmd::tasks_update, cmd::tasks_complete, cmd::tasks_delete, cmd::tasks_clear_done,
            cmd::dialog_files, cmd::dialog_images, cmd::dialog_ics, cmd::image_import, cmd::image_save, cmd::read_text_file,
            cmd::open_target, cmd::open_image, cmd::settings_get, cmd::settings_set, cmd::sprites_get, cmd::media_watch, cmd::media_key,
            cmd::pet_drag_start, cmd::pet_resize_start, cmd::pet_loop_end, cmd::pet_resize_by, cmd::pet_get_env, cmd::pet_set_side,
            cmd::pet_ignore_mouse, cmd::pet_menu, cmd::manager_open, cmd::task_open_window,
            cmd::courses_get, cmd::courses_add, cmd::courses_update, cmd::courses_delete, cmd::courses_clear, cmd::courses_import,
            cmd::behavior_get, cmd::quick_open, cmd::quick_close, cmd::quick_pending, cmd::quick_resize, cmd::hotkeys_status,
            cmd::care_schedule, cmd::notify_native, cmd::persona_get, cmd::persona_edit, cmd::persona_set, cmd::persona_import,
            cmd::pet_open_dir, cmd::profiles_list, cmd::profiles_switch, cmd::profiles_create, cmd::profiles_delete, cmd::profiles_open_dir,
            cmd::ai_parse, cmd::ai_chat, cmd::voice_start, cmd::voice_stop, cmd::focus_state, cmd::focus_get, cmd::focus_start, cmd::focus_stop, cmd::focus_log_get, cmd::focus_log_add, cmd::blocks_get, cmd::blocks_add, cmd::blocks_update, cmd::blocks_delete, cmd::break_start, cmd::break_info, cmd::break_finish, cmd::break_unlock, cmd::break_test,
        ])
        .on_menu_event(|_app, e| on_menu(e.id().as_ref()))
        .setup(|a| {
            let _ = APP.set(a.handle().clone());
            // 数据位置：源码运行用项目里的 data/ 和 assets/pet/；安装版和 Electron 版一样放在 %APPDATA%\desktop-pet-todo，升级不丢数据
            let paths = if cfg!(debug_assertions) {
                // 不能带 “..”：asset 协议按路径前缀授权，带了就对不上（图片 403）
                let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
                let base_pet = root.join("assets").join("pet");
                // 测试时可以用 EZPET_DATA_DIR 指向另一份数据，免得和正在运行的版本抢同一个 data/
                let data = std::env::var_os("EZPET_DATA_DIR").map(PathBuf::from).unwrap_or_else(|| root.join("data"));
                Paths { img: data.join("images"), data, base_pet }
            } else {
                let root = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(".")).join("desktop-pet-todo");
                let base_pet = root.join("pet");
                // 首次运行：把自带的角色素材复制过去
                let _ = std::fs::create_dir_all(&base_pet);
                if std::fs::read_dir(&base_pet).map(|mut r| r.next().is_none()).unwrap_or(true) {
                    if let Ok(res) = a.path().resource_dir() {
                        copy_dir(&res.join("pet"), &base_pet);
                    }
                }
                Paths { data: root.join("data"), img: root.join("data").join("images"), base_pet }
            };
            let scope = a.asset_protocol_scope();
            let _ = scope.allow_directory(&paths.img, true);
            let _ = scope.allow_directory(&paths.base_pet, true);
            let data = Data::load(paths);
            let low = data.flag("lowPower");
            let _ = D.set(Mutex::new(data));
            let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --lang=zh-CN");
            if low {
                args.push_str(" --disable-gpu");
            }
            let _ = BROWSER_ARGS.set(args);

            create_pet_window();
            TrayIconBuilder::with_id("main")
                .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?)
                .tooltip("EZ Pet")
                .menu(&tray_menu())
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|_t, e| match e {
                    TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } => toggle_pet(),
                    TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => bg(open_manager),
                    TrayIconEvent::Enter { .. } => refresh_tray_menu(), // 菜单里有“免打扰到几点”，鼠标移上来时现做
                    _ => {}
                })
                .build(a)?;
            register_hotkeys();
            sync_watchers();
            watch_pet_dir();
            bg(behavior_loop);
            bg(wake_loop);
            bg(fg_loop);
            bg(mouse_loop);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("启动失败")
        .run(|_app, e| {
            // 常驻托盘：关掉所有窗口也不退出（只有菜单里的“退出”才退）
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = e {
                api.prevent_exit();
            }
        });
}
fn copy_dir(src: &Path, dst: &Path) {
    let Ok(rd) = std::fs::read_dir(src) else { return };
    let _ = std::fs::create_dir_all(dst);
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            copy_dir(&p, &dst.join(e.file_name()));
        } else {
            let _ = std::fs::copy(&p, dst.join(e.file_name()));
        }
    }
}
