// 数据：任务、课程、设置、秘书人设（persona）、多套秘书（profile）、立绘扫描。
// 逻辑与 Electron 版 main.js 一一对应；数据文件格式完全一样，两个版本可以互相读。

use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const STATES: [&str; 10] = ["idle", "talk", "urgent", "happy", "sleep", "drag", "type", "watch", "nudge", "listen"];
pub const IMAGE_EXT: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
pub const PERSONA_DEFAULT_EMBED: &str = include_str!("../../renderer/persona.default.json");
pub const PERSONA_DEFAULT_EN_EMBED: &str = include_str!("../../renderer/persona.default.en.json");
/// 默认台词（按语言）：正式版用编译时嵌进去的；源码运行每次从文件读，改了台词不用重新编译
pub fn persona_default(lang: &str) -> String {
    let (file, embed) = if lang == "en" { ("persona.default.en.json", PERSONA_DEFAULT_EN_EMBED) } else { ("persona.default.json", PERSONA_DEFAULT_EMBED) };
    if cfg!(debug_assertions) {
        if let Ok(s) = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../renderer").join(file)) {
            return s;
        }
    }
    embed.to_string()
}
/// 每套秘书的台词文件：中文 persona.json，英文 persona.en.json（名字统一以 persona.json 为准）
pub fn persona_file_name(lang: &str) -> &'static str {
    if lang == "en" {
        "persona.en.json"
    } else {
        "persona.json"
    }
}
pub fn is_persona_file(name: &str) -> bool {
    name == "persona.json" || name == "persona.en.json"
}

pub struct Paths {
    pub data: PathBuf,
    pub img: PathBuf,
    pub base_pet: PathBuf,
}

pub struct Data {
    pub paths: Paths,
    pub pet_dir: PathBuf,
    pub tasks: Vec<Value>,
    pub courses: Vec<Value>,
    pub settings: Map<String, Value>,
    pub persona: Value,
}

// ---------- 小工具：尽量照 JS 的语义来（+v、Math.round、String(v)） ----------
pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
pub fn js_num(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() { 0.0 } else { t.parse().unwrap_or(f64::NAN) }
        }
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        Value::Null => 0.0,
        _ => f64::NAN,
    }
}
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}
pub fn js_str(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => {
            let f = n.as_f64().unwrap_or(0.0);
            if f.fract() == 0.0 && f.abs() < 1e15 { format!("{}", f as i64) } else { n.to_string() }
        }
        _ => String::new(),
    }
}
pub fn s_of(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(x) => js_str(x),
    }
}
pub fn trunc(s: &str, n: usize) -> String {
    // JS 的 slice 按 UTF-16 单位算；这里按字符算，中文一样
    s.chars().take(n).collect()
}
fn rand36(n: usize) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEED: AtomicU64 = AtomicU64::new(0);
    let mut x = SEED.fetch_add(0x9E37_79B9_7F4A_7C15, Ordering::Relaxed) ^ (now_ms() as u64).wrapping_mul(0x2545_F491_4F6C_DD1D);
    let mut s = String::new();
    for _ in 0..n {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        s.push(std::char::from_digit((x % 36) as u32, 36).unwrap());
    }
    s
}
pub fn new_id(n: usize) -> String {
    format!("{}-{}", now_ms(), rand36(n))
}
pub fn read_json(p: &Path) -> Option<Value> {
    let s = fs::read_to_string(p).ok()?;
    serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()
}
pub fn write_json(p: &Path, v: &Value) {
    if let Ok(s) = serde_json::to_string_pretty(v) {
        let _ = fs::write(p, s);
    }
}
/// 本地文件 → 页面能加载的地址（Tauri 的 asset 协议；等同于前端的 convertFileSrc）
pub fn asset_url(p: &Path) -> String {
    let s = p.to_string_lossy();
    let mut out = String::from("http://asset.localhost/");
    for b in s.as_bytes() {
        let c = *b as char;
        if c.is_ascii_alphanumeric() || "-_.!~*'()".contains(c) {
            out.push(c);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}
fn mtime(p: &Path) -> i64 {
    fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0)
}
fn is_image(name: &str) -> bool {
    let l = name.to_lowercase();
    IMAGE_EXT.iter().any(|e| l.ends_with(&format!(".{e}")))
}

// ---------- 重复任务（renderer/nlp.js 的 isRepeat / nextRepeatDue） ----------
pub fn is_repeat(r: &str) -> bool {
    if ["day", "weekday", "week", "month"].contains(&r) {
        return true;
    }
    r.strip_prefix("days:").and_then(|n| if n.starts_with('0') { None } else { n.parse::<u32>().ok() }).map(|n| (2..=365).contains(&n)).unwrap_or(false)
}
fn parse_due(s: &str) -> Option<chrono::NaiveDateTime> {
    chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M").or_else(|_| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S")).ok()
}
pub fn next_repeat_due(due: &str, repeat: &str) -> Option<String> {
    use chrono::{Datelike, Duration, NaiveDate, Weekday};
    let now = chrono::Local::now().naive_local();
    let mut d = parse_due(due)?;
    let fmt = |x: chrono::NaiveDateTime| x.format("%Y-%m-%dT%H:%M").to_string();
    if let Some(n) = repeat.strip_prefix("days:").and_then(|n| n.parse::<i64>().ok()) {
        return Some(fmt((now.date() + Duration::days(n)).and_time(d.time())));
    }
    let day = d.day();
    let step = |d: &mut chrono::NaiveDateTime| -> bool {
        match repeat {
            "day" => *d += Duration::days(1),
            "weekday" => loop {
                *d += Duration::days(1);
                if !matches!(d.weekday(), Weekday::Sat | Weekday::Sun) {
                    break;
                }
            },
            "week" => *d += Duration::days(7),
            "month" => {
                let (y, m) = if d.month() == 12 { (d.year() + 1, 1) } else { (d.year(), d.month() + 1) };
                let last = (28..=31).rev().find(|&x| NaiveDate::from_ymd_opt(y, m, x).is_some()).unwrap_or(28);
                *d = NaiveDate::from_ymd_opt(y, m, day.min(last)).unwrap().and_time(d.time());
            }
            _ => return false,
        }
        true
    };
    if !step(&mut d) {
        return None;
    }
    let mut i = 0;
    while d <= now && i < 1000 {
        step(&mut d);
        i += 1;
    }
    Some(fmt(d))
}

// ---------- 启动：读数据、迁移旧设置 ----------
pub fn default_settings() -> Map<String, Value> {
    let v = json!({
      "cheerEnabled": true, "radioEnabled": true, "dimEnabled": true, "cheerSeconds": 8, "reminderSeconds": 12,
      "eyeMinutes": 20, "waterMinutes": 45, "moveMinutes": 60, "forceBreak": false, "breakSeconds": 60,
      "dueLeads": "60,15", "courseLead": 10, "overdueNagMinutes": 120, "awayMinutes": 5, "bedtime": "23:30",
      "chatterEnabled": true, "interactEnabled": true, "dndUntil": 0,
      "quickAddKey": "Ctrl+Alt+J", "toggleKey": "Ctrl+Alt+D", "nativeNotify": "hidden", "clipKey": "Ctrl+Alt+V",
      "nagMinutes": 5, "focusMinutes": 25,
      "slackList": "bilibili,哔哩哔哩,小红书,xiaohongshu,rednote,抖音,douyin,微博,weibo,youtube,netflix,爱奇艺,腾讯视频,优酷,steam,淘宝,taobao,知乎",
      "typingReact": true, "watchApps": true, "aiProvider": "off", "aiModel": "", "lowPower": true,
      "bubbleSeconds": 10, "bubbleWidth": 330, "bubbleHeight": 380, "bubblePos": "auto", "bubbleTheme": "light",
      "bubbleOff": { "above": { "x": 0, "y": 0 }, "below": { "x": 0, "y": 0 } }, "petHeight": 220, "visible": true,
      "lang": "zh", "userMode": "student"
    });
    v.as_object().unwrap().clone()
}

impl Data {
    pub fn load(paths: Paths) -> Data {
        let _ = fs::create_dir_all(&paths.img);
        let _ = fs::create_dir_all(&paths.base_pet);
        let tasks = read_json(&paths.data.join("tasks.json")).and_then(|v| v.as_array().cloned()).unwrap_or_default();
        let courses_raw = read_json(&paths.data.join("courses.json")).and_then(|v| v.as_array().cloned()).unwrap_or_default();
        let mut s = default_settings();
        if let Some(Value::Object(m)) = read_json(&paths.data.join("settings.json")) {
            for (k, v) in m {
                s.insert(k, v);
            }
        }
        // 旧版迁移（同 main.js）
        if s.get("winY").map(|v| !v.is_null()).unwrap_or(false) && s.get("winVer").and_then(|v| v.as_i64()) != Some(4) {
            let off = if s.get("winVer").and_then(|v| v.as_i64()) == Some(3) { 560.0 } else { 340.0 };
            let top = js_num(&s["winY"]) + off;
            s.insert("petTop".into(), json!(top));
            s.insert("winVer".into(), json!(4));
            s.remove("winY");
        }
        if let Some(wx) = s.get("winX").filter(|v| !v.is_null()).map(js_num) {
            let ph = js_num(&s["petHeight"]);
            s.insert("petCX".into(), json!(wx + (450f64).max(js_round(ph * 1.2) + 80.0) / 2.0));
            s.remove("winX");
        }
        if !matches!(s.get("aiProvider").and_then(|v| v.as_str()), Some("off") | Some("ollama")) {
            s.insert("aiProvider".into(), json!("off"));
        }
        // 角色文件夹：每套秘书一个子文件夹（pet/<名字>/）；旧的布局先搬一次
        migrate_layout(&paths.base_pet, &mut s);
        let prof = s_of(s.get("petProfile"));
        s.insert("visible".into(), json!(true));
        if s.get("bubbleVer").and_then(|v| v.as_i64()) != Some(2) {
            s.insert("bubbleWidth".into(), json!(330));
            s.insert("bubbleHeight".into(), json!(380));
            s.insert("bubbleVer".into(), json!(2));
        }
        s.remove("bubbleCount");
        if s.get("quickAddKey").and_then(|v| v.as_str()) == Some("Ctrl+Alt+Space") {
            s.insert("quickAddKey".into(), json!("Ctrl+Alt+J"));
        }
        let pet_dir = paths.base_pet.join(&prof);
        let mut d = Data { paths, pet_dir, tasks, courses: Vec::new(), settings: s, persona: Value::Null };
        d.courses = courses_raw.iter().map(|c| clean_course(c, c.get("id").and_then(|x| x.as_str()))).filter(|c| !s_of(c.get("name")).is_empty()).collect();
        d.persona = d.load_persona();
        d
    }
    pub fn save_tasks(&self) {
        write_json(&self.paths.data.join("tasks.json"), &Value::Array(self.tasks.clone()));
    }
    pub fn save_courses(&self) {
        write_json(&self.paths.data.join("courses.json"), &Value::Array(self.courses.clone()));
    }
    pub fn save_settings(&self) {
        write_json(&self.paths.data.join("settings.json"), &Value::Object(self.settings.clone()));
    }
    pub fn set(&self, k: &str) -> &Value {
        self.settings.get(k).unwrap_or(&Value::Null)
    }
    pub fn num(&self, k: &str) -> f64 {
        js_num(self.set(k))
    }
    pub fn flag(&self, k: &str) -> bool {
        self.set(k) != &Value::Bool(false)
    }

    // ---------- 任务 ----------
    pub fn image_entry(&self, name: &str) -> Value {
        json!({ "name": name, "url": asset_url(&self.paths.img.join(name)) })
    }
    pub fn decorated(&self) -> Value {
        let due_of = |t: &Value| t.get("due").and_then(|v| v.as_str()).and_then(parse_due);
        let mut pending: Vec<&Value> = self.tasks.iter().filter(|t| t.get("done") != Some(&Value::Bool(true))).collect();
        pending.sort_by(|a, b| {
            let pa = js_num(a.get("priority").unwrap_or(&Value::Null));
            let pb = js_num(b.get("priority").unwrap_or(&Value::Null));
            if pa != pb {
                return pb.partial_cmp(&pa).unwrap_or(std::cmp::Ordering::Equal);
            }
            match (due_of(a), due_of(b)) {
                (Some(x), Some(y)) if x != y => return x.cmp(&y),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                _ => {}
            }
            js_num(a.get("createdAt").unwrap_or(&Value::Null)).partial_cmp(&js_num(b.get("createdAt").unwrap_or(&Value::Null))).unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut done: Vec<&Value> = self.tasks.iter().filter(|t| t.get("done") == Some(&Value::Bool(true))).collect();
        let done_at = |t: &Value| t.get("doneAt").map(js_num).filter(|x| x.is_finite()).unwrap_or(0.0);
        done.sort_by(|a, b| done_at(b).partial_cmp(&done_at(a)).unwrap_or(std::cmp::Ordering::Equal));
        Value::Array(
            pending.into_iter().chain(done).map(|t| {
                let mut o = t.clone();
                let urls: Vec<Value> = t.get("images").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|n| n.as_str()).map(|n| json!(asset_url(&self.paths.img.join(n)))).collect()).unwrap_or_default();
                if let Some(m) = o.as_object_mut() {
                    m.insert("imageUrls".into(), Value::Array(urls));
                }
                o
            }).collect(),
        )
    }
    pub fn remove_images(&self, names: &[String]) {
        for n in names {
            if let Some(f) = Path::new(n).file_name() {
                let _ = fs::remove_file(self.paths.img.join(f));
            }
        }
    }
    pub fn import_image_file(&self, src: &Path) -> Option<Value> {
        let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).filter(|e| !e.is_empty()).unwrap_or_else(|| "png".into());
        let name = format!("{}-{}.{}", now_ms(), rand36(5), ext);
        fs::copy(src, self.paths.img.join(&name)).ok()?;
        Some(self.image_entry(&name))
    }

    // ---------- 设置校验（同 main.js 的 settings:set） ----------
    /// 返回 (快捷键是否改了, 宠物高度新值)
    pub fn apply_settings(&mut self, patch: &Map<String, Value>) -> (bool, Option<f64>) {
        let s = &mut self.settings;
        let tf = |v: &Value| json!(js_str(v) == "true");
        for k in ["cheerEnabled", "dimEnabled", "radioEnabled", "chatterEnabled", "interactEnabled", "typingReact", "watchApps", "lowPower", "forceBreak"] {
            if let Some(v) = patch.get(k) {
                s.insert(k.into(), tf(v));
            }
        }
        let clamp = |v: &Value, lo: f64, hi: f64| -> Option<Value> {
            let n = js_num(v);
            n.is_finite().then(|| json!(js_round(n).max(lo).min(hi) as i64))
        };
        for k in ["eyeMinutes", "waterMinutes", "moveMinutes", "cheerSeconds", "reminderSeconds", "courseLead", "overdueNagMinutes"] {
            if let Some(n) = patch.get(k).and_then(|v| clamp(v, 0.0, 600.0)) {
                s.insert(k.into(), n);
            }
        }
        if let Some(n) = patch.get("awayMinutes").and_then(|v| clamp(v, 1.0, 120.0)) {
            s.insert("awayMinutes".into(), n);
        }
        if let Some(v) = patch.get("dueLeads") {
            let mut leads: Vec<i64> = Vec::new();
            for p in js_str(v).split(|c: char| c == ',' || c == '，' || c.is_whitespace()) {
                if let Ok(n) = p.parse::<f64>() {
                    if n.fract() == 0.0 && n > 0.0 && n <= 10080.0 && !leads.contains(&(n as i64)) {
                        leads.push(n as i64);
                    }
                }
            }
            leads.sort_by(|a, b| b.cmp(a));
            leads.truncate(4);
            s.insert("dueLeads".into(), json!(leads.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")));
        }
        if let Some(v) = patch.get("bedtime") {
            let b = js_str(v);
            s.insert("bedtime".into(), json!(if is_hm(&b) { b } else { String::new() }));
        }
        if let Some(v) = patch.get("dndUntil") {
            let n = js_num(v);
            if n.is_finite() {
                s.insert("dndUntil".into(), json!(n.max(0.0) as i64));
            }
        }
        if let Some(v) = patch.get("nativeNotify").and_then(|v| v.as_str()).filter(|v| ["hidden", "always", "off"].contains(v)) {
            s.insert("nativeNotify".into(), json!(v));
        }
        if let Some(n) = patch.get("breakSeconds").and_then(|v| clamp(v, 10.0, 1800.0)) {
            s.insert("breakSeconds".into(), n);
        }
        if let Some(n) = patch.get("nagMinutes").and_then(|v| clamp(v, 0.0, 240.0)) {
            s.insert("nagMinutes".into(), n);
        }
        if let Some(n) = patch.get("focusMinutes").and_then(|v| clamp(v, 1.0, 240.0)) {
            s.insert("focusMinutes".into(), n);
        }
        if let Some(v) = patch.get("slackList") {
            let list: Vec<String> = js_str(v).split(|c: char| c == ',' || c == '，' || c == '\n').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).take(60).collect();
            s.insert("slackList".into(), json!(list.join(",")));
        }
        if let Some(v) = patch.get("aiProvider").and_then(|v| v.as_str()).filter(|v| ["off", "ollama"].contains(v)) {
            s.insert("aiProvider".into(), json!(v));
        }
        if let Some(v) = patch.get("aiModel") {
            s.insert("aiModel".into(), json!(trunc(js_str(v).trim(), 80)));
        }
        let mut keys = false;
        for k in ["quickAddKey", "toggleKey", "clipKey"] {
            if let Some(v) = patch.get(k) {
                s.insert(k.into(), json!(trunc(js_str(v).trim(), 60)));
                keys = true;
            }
        }
        for k in ["bubbleSeconds", "bubbleWidth", "bubbleHeight"] {
            if let Some(v) = patch.get(k) {
                let n = js_num(v);
                if n.is_finite() {
                    s.insert(k.into(), json!(n));
                }
            }
        }
        let bw = js_num(s.get("bubbleWidth").unwrap_or(&json!(330))).max(200.0).min(370.0);
        let bh = js_num(s.get("bubbleHeight").unwrap_or(&json!(380))).max(120.0).min(480.0);
        s.insert("bubbleWidth".into(), json!(bw));
        s.insert("bubbleHeight".into(), json!(bh));
        // 界面语言（zh / en）和身份（student 学生：课程表、上课；work 上班族：日程、开会）
        if let Some(v) = patch.get("lang").and_then(|v| v.as_str()).filter(|v| ["zh", "en"].contains(v)) {
            s.insert("lang".into(), json!(v));
        }
        if let Some(v) = patch.get("userMode").and_then(|v| v.as_str()).filter(|v| ["student", "work"].contains(v)) {
            s.insert("userMode".into(), json!(v));
        }
        if let Some(v) = patch.get("bubbleTheme").and_then(|v| v.as_str()).filter(|v| ["light", "dark"].contains(v)) {
            s.insert("bubbleTheme".into(), json!(v));
        }
        if let Some(v) = patch.get("bubblePos").and_then(|v| v.as_str()).filter(|v| ["auto", "above", "below"].contains(v)) {
            s.insert("bubblePos".into(), json!(v));
        }
        if let Some(Value::Object(off)) = patch.get("bubbleOff") {
            let num = |v: Option<&Value>| v.map(js_num).filter(|x| x.is_finite()).map(js_round).unwrap_or(0.0) as i64;
            let mut cur = s.get("bubbleOff").and_then(|v| v.as_object().cloned()).unwrap_or_default();
            for k in ["above", "below"] {
                if let Some(o) = off.get(k).filter(|o| o.is_object()) {
                    cur.insert(k.into(), json!({ "x": num(o.get("x")), "y": num(o.get("y")) }));
                }
            }
            s.insert("bubbleOff".into(), Value::Object(cur));
        }
        let ph = patch.get("petHeight").map(js_num).filter(|x| x.is_finite());
        (keys, ph)
    }

    // ---------- 立绘 ----------
    pub fn scan_sprites(&self) -> Value {
        let mut groups: HashMap<String, Vec<(u32, String)>> = HashMap::new();
        let mut boxes = Map::new();
        let Ok(rd) = fs::read_dir(&self.pet_dir) else { return json!({}) };
        for e in rd.flatten() {
            let f = e.file_name().to_string_lossy().into_owned();
            let Some((state, idx)) = sprite_name(&f) else { continue };
            let full = e.path();
            let mt = mtime(&full);
            let url = format!("{}?v={}", asset_url(&full), mt);
            if let Some(b) = opaque_box(&full, mt) {
                boxes.insert(url.clone(), b);
            }
            groups.entry(state).or_default().push((idx, url));
        }
        let mut out = Map::new();
        for st in STATES {
            if let Some(mut v) = groups.remove(st) {
                v.sort_by_key(|x| x.0);
                out.insert(st.into(), Value::Array(v.into_iter().map(|x| json!(x.1)).collect()));
            }
        }
        if !boxes.is_empty() {
            out.insert("_boxes".into(), Value::Object(boxes));
        }
        Value::Object(out)
    }
    pub fn break_wallpaper(&self) -> String {
        let Ok(rd) = fs::read_dir(&self.pet_dir) else { return String::new() };
        for e in rd.flatten() {
            let f = e.file_name().to_string_lossy().to_lowercase();
            if let Some(ext) = f.strip_prefix("break.") {
                if ["png", "jpg", "jpeg", "webp", "gif", "bmp"].contains(&ext) {
                    return format!("{}?v={}", asset_url(&e.path()), mtime(&e.path()));
                }
            }
        }
        String::new()
    }

    // ---------- 秘书人设 ----------
    pub fn lang(&self) -> &'static str {
        if self.settings.get("lang").and_then(|v| v.as_str()) == Some("en") {
            "en"
        } else {
            "zh"
        }
    }
    pub fn persona_file(&self) -> PathBuf {
        self.pet_dir.join(persona_file_name(self.lang()))
    }
    pub fn read_mine(&self) -> Result<Map<String, Value>, String> {
        let p = self.persona_file();
        if !p.exists() {
            return Ok(Map::new());
        }
        let s = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        match serde_json::from_str::<Value>(s.trim_start_matches('\u{feff}')) {
            Ok(Value::Object(m)) => Ok(m),
            Ok(_) => Ok(Map::new()),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn load_persona(&self) -> Value {
        let lang = self.lang();
        let base: Value = serde_json::from_str(&persona_default(lang)).unwrap_or(json!({ "lines": {} }));
        let mut out = base.as_object().cloned().unwrap_or_default();
        let (mut mine, err) = match self.read_mine() {
            Ok(m) => (m, String::new()),
            Err(e) => (Map::new(), format!("{} 格式有误，先用默认台词：{e}", persona_file_name(lang))),
        };
        // 英文模式：名字、emoji 沿用 persona.json（名字是专有名词，不用再写一遍）
        if lang == "en" {
            if let Some(Value::Object(zh)) = read_json(&self.pet_dir.join("persona.json")) {
                for k in ["name", "emoji"] {
                    if !mine.contains_key(k) {
                        if let Some(v) = zh.get(k) {
                            mine.insert(k.into(), v.clone());
                        }
                    }
                }
            }
        }
        let arr = |v: &Value| -> Option<Vec<Value>> {
            match v {
                Value::Array(a) => Some(a.iter().map(js_str).filter(|x| !x.is_empty()).map(Value::String).collect()),
                Value::String(s) if !s.is_empty() => Some(vec![json!(s)]),
                _ => None,
            }
        };
        for k in ["name", "userCall"] {
            if let Some(v) = mine.get(k).and_then(|v| v.as_str()).map(|v| v.trim()).filter(|v| !v.is_empty()) {
                out.insert(k.into(), json!(trunc(v, 20)));
            }
        }
        if let Some(Value::Object(e)) = mine.get("emoji") {
            let mut em = out.get("emoji").and_then(|v| v.as_object().cloned()).unwrap_or_default();
            for st in STATES {
                if let Some(v) = e.get(st).filter(|v| !js_str(v).is_empty() && !v.is_null()) {
                    em.insert(st.into(), json!(trunc(&js_str(v), 8)));
                }
            }
            out.insert("emoji".into(), Value::Object(em));
        }
        let mut lines = out.get("lines").and_then(|v| v.as_object().cloned()).unwrap_or_default();
        if let Some(Value::Object(ml)) = mine.get("lines") {
            // 写成空数组 [] = 这类话不说（notify 遇到空文本就跳过）
            for (k, v) in ml {
                if !k.starts_with('_') {
                    if let Some(a) = arr(v) {
                        lines.insert(k.clone(), Value::Array(a));
                    }
                }
            }
        }
        lines.retain(|k, _| !k.starts_with('_'));
        out.insert("lines".into(), Value::Object(lines));
        out.insert("error".into(), json!(err));
        out.remove("_说明");
        Value::Object(out)
    }
}

/// 完整的 persona.json：默认模板的全部项（含 _键名 说明）+ 这套秘书改过的项
pub fn full_persona(mine: &Map<String, Value>, lang: &str) -> Value {
    let base: Value = serde_json::from_str(&persona_default(lang)).unwrap_or(json!({}));
    let mut out = base.as_object().cloned().unwrap_or_default();
    for (k, v) in mine {
        out.insert(k.clone(), v.clone());
    }
    let mut em = base.get("emoji").and_then(|v| v.as_object().cloned()).unwrap_or_default();
    if let Some(Value::Object(e)) = mine.get("emoji") {
        for (k, v) in e {
            em.insert(k.clone(), v.clone());
        }
    }
    out.insert("emoji".into(), Value::Object(em));
    let mut lines = base.get("lines").and_then(|v| v.as_object().cloned()).unwrap_or_default();
    if let Some(Value::Object(l)) = mine.get("lines") {
        for (k, v) in l {
            lines.insert(k.clone(), v.clone());
        }
    }
    out.insert("lines".into(), Value::Object(lines));
    if lang == "en" {
        out.insert("_note".into(), json!("All English lines for this secretary. Edit and save, changes apply at once. Each entry is an array, one is picked at random; [] = never say this / never show this reminder; delete an entry = use the default. Placeholders: {name} the secretary's name, {user} what she calls you; some lines have their own, see the _key notes. The name comes from persona.json unless you set one here."));
        out.remove("_说明");
        out.remove("name"); // 名字以 persona.json 为准
    } else {
        out.insert("_说明".into(), json!("这套秘书的全部台词。直接改，保存后立即生效。每项是数组，随机挑一句；写成 [] = 这类话不说 / 这类提醒不弹；删掉某项 = 用默认。占位符：{name} 秘书名字，{user} 对你的称呼，个别台词另有专用占位符，见旁边的 _键名 说明。"));
    }
    Value::Object(out)
}

// ---------- 课程 ----------
pub fn is_hm(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && b[0].is_ascii_digit() && b[1].is_ascii_digit() && b[3].is_ascii_digit() && b[4].is_ascii_digit() && &s[..2] <= "23" && b[3] <= b'5'
}
fn is_ymd(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}
pub fn clean_course(c: &Value, id: Option<&str>) -> Value {
    let g = |k: &str| c.get(k).unwrap_or(&Value::Null);
    let wd = js_round(js_num(g("weekday")));
    let mode = match g("mode").as_str() {
        Some("online") => "online",
        Some("hybrid") => "hybrid",
        _ => "offline",
    };
    let date = |k: &str| g(k).as_str().filter(|s| is_ymd(s)).map(|s| json!(s)).unwrap_or(Value::Null);
    let iv = js_round(js_num(g("interval")));
    let iv = if iv.is_finite() && iv != 0.0 { iv } else { 1.0 };
    let cr = g("credit");
    let crn = js_num(cr);
    let credit = if crn.is_finite() && !cr.is_null() && cr != &json!("") && crn >= 0.0 { json!((js_round(crn * 10.0) / 10.0).min(30.0)) } else { Value::Null };
    let id = id.map(String::from).filter(|s| !s.is_empty()).or_else(|| c.get("id").and_then(|v| v.as_str()).map(String::from)).unwrap_or_else(|| new_id(4));
    let tm = |k: &str, d: &str| g(k).as_str().filter(|s| is_hm(s)).unwrap_or(d).to_string();
    json!({
      "id": id,
      "name": trunc(s_of(c.get("name")).trim(), 100),
      "teacher": trunc(s_of(c.get("teacher")).trim(), 60),
      "mode": mode,
      "place": trunc(s_of(c.get("place")).trim(), 300),
      "link": if mode == "hybrid" { trunc(s_of(c.get("link")).trim(), 300) } else { String::new() },
      "weekday": if (1.0..=7.0).contains(&wd) { wd as i64 } else { 1 },
      "start": tm("start", "09:00"),
      "end": tm("end", "10:00"),
      "from": date("from"),
      "until": date("until"),
      "interval": iv.max(1.0).min(8.0) as i64,
      "exceptions": g("exceptions").as_array().map(|a| a.iter().filter(|d| d.as_str().map(is_ymd).unwrap_or(false)).cloned().collect::<Vec<_>>()).unwrap_or_default(),
      "source": if g("source").as_str() == Some("ics") { "ics" } else { "manual" },
      "uid": trunc(&s_of(c.get("uid")), 200),
      "credit": credit,
    })
}
pub fn full_sig(c: &Value) -> String {
    let s = |k: &str| js_str(c.get(k).unwrap_or(&Value::Null));
    [s("name").to_lowercase(), s("weekday"), s("start"), s("end"), s("place").to_lowercase(), s("mode"), s("link").to_lowercase(), s("from"), s("until"), s("interval")].join("|")
}

// ---------- 多套秘书 ----------
pub fn safe_name(s: &str) -> String {
    let t: String = s.chars().filter(|c| !"\\/:*?\"<>|".contains(*c)).collect();
    trunc(&t.split_whitespace().collect::<Vec<_>>().join(" "), 40)
}
pub fn base_name(s: &str) -> String {
    Path::new(s).file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default()
}
impl Data {
    pub fn profile_dir(&self, id: &str) -> PathBuf {
        self.paths.base_pet.join(base_name(id))
    }
    pub fn profile_info(&self, id: &str) -> Value {
        let dir = self.profile_dir(id);
        let name = read_json(&dir.join("persona.json")).and_then(|v| v.get("name").map(js_str)).map(|s| s.trim().to_string()).unwrap_or_default();
        let mut files: Vec<String> = fs::read_dir(&dir).map(|rd| rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| is_image(f)).collect()).unwrap_or_default();
        files.sort();
        let pick = files.iter().find(|f| f.to_lowercase().starts_with("idle")).or(files.first());
        let preview = pick.map(|f| format!("{}?v={}", asset_url(&dir.join(f)), mtime(&dir.join(f)))).unwrap_or_default();
        let active = id == self.set("petProfile").as_str().unwrap_or("");
        json!({ "id": id, "name": if !name.is_empty() { name } else { id.to_string() }, "preview": preview, "images": files.len(), "active": active })
    }
    pub fn list_profiles(&self) -> Value {
        Value::Array(profile_names(&self.paths.base_pet).iter().map(|id| self.profile_info(id)).collect())
    }
    /// 定下当前秘书（找不到就用第一套）
    pub fn apply_profile(&mut self, id: &str) {
        let id = base_name(id);
        let id = if !id.is_empty() && self.profile_dir(&id).is_dir() { id } else { first_profile(&self.paths.base_pet) };
        self.pet_dir = self.profile_dir(&id);
        self.settings.insert("petProfile".into(), json!(id));
    }
}
fn sprite_name(f: &str) -> Option<(String, u32)> {
    let l = f.to_lowercase();
    let dot = l.rfind('.')?;
    if !IMAGE_EXT.contains(&&l[dot + 1..]) {
        return None;
    }
    let stem = &l[..dot];
    let st = STATES.iter().find(|s| stem.starts_with(**s))?;
    let mut rest = &stem[st.len()..];
    if rest.starts_with('_') || rest.starts_with('-') {
        rest = &rest[1..];
        if rest.is_empty() {
            return None;
        }
    }
    if rest.is_empty() {
        return Some((st.to_string(), 0));
    }
    if rest.bytes().all(|b| b.is_ascii_digit()) {
        return Some((st.to_string(), rest.parse().ok()?));
    }
    None
}

// 立绘不透明区域的包围盒（占整图比例），让对话框能挪进角色画布的透明留白里。只算 PNG（立绘基本都是 PNG），其他格式不算
static BOX_CACHE: Mutex<Option<HashMap<String, Option<Value>>>> = Mutex::new(None);
fn opaque_box(full: &Path, mt: i64) -> Option<Value> {
    let key = format!("{}|{}", full.display(), mt);
    if let Some(v) = BOX_CACHE.lock().unwrap().get_or_insert_with(HashMap::new).get(&key) {
        return v.clone();
    }
    let b = compute_box(full);
    BOX_CACHE.lock().unwrap().get_or_insert_with(HashMap::new).insert(key, b.clone());
    b
}
fn compute_box(full: &Path) -> Option<Value> {
    if !full.to_string_lossy().to_lowercase().ends_with(".png") {
        return None;
    }
    let mut dec = png::Decoder::new(std::io::BufReader::new(fs::File::open(full).ok()?));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = dec.read_info().ok()?;
    let mut buf = vec![0; r.output_buffer_size()];
    let info = r.next_frame(&mut buf).ok()?;
    let (w, h) = (info.width as usize, info.height as usize);
    let ch = info.color_type.samples();
    let alpha_at = |x: usize, y: usize| -> u8 {
        let i = (y * w + x) * ch;
        match info.color_type {
            png::ColorType::Rgba => buf[i + 3],
            png::ColorType::GrayscaleAlpha => buf[i + 1],
            _ => 255,
        }
    };
    let step = (w.max(h) / 400).max(1);
    let (mut l, mut t, mut rr, mut bb) = (w as i64, h as i64, -1i64, -1i64);
    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            if alpha_at(x, y) > 16 {
                l = l.min(x as i64);
                rr = rr.max(x as i64);
                t = t.min(y as i64);
                bb = bb.max(y as i64);
            }
            x += step;
        }
        y += step;
    }
    if rr < l || bb < t {
        return None;
    }
    let (wf, hf, s) = (w as f64, h as f64, step as f64);
    Some(json!({ "l": l as f64 / wf, "t": t as f64 / hf, "r": ((rr as f64 + s) / wf).min(1.0), "b": ((bb as f64 + s) / hf).min(1.0) }))
}

// ---------- 角色文件夹布局：pet/<名字>/ 每套秘书一个文件夹，平级，没有特殊的“默认” ----------
/// 角色根文件夹下的所有秘书（子文件夹名，按名字排序）
pub fn profile_names(base: &Path) -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(base)
        .map(|rd| rd.flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| !n.starts_with('.')).collect())
        .unwrap_or_default();
    v.sort();
    v
}
pub fn first_profile(base: &Path) -> String {
    if let Some(f) = profile_names(base).into_iter().next() {
        return f;
    }
    let _ = fs::create_dir_all(base.join("默认秘书")); // 一套都没有：建一个空的（宠物先用 emoji）
    "默认秘书".into()
}
fn unique_dir(base: &Path, name: &str) -> String {
    let mut id = name.to_string();
    let mut i = 2;
    while base.join(&id).exists() {
        id = format!("{name} {i}");
        i += 1;
    }
    id
}
fn move_path(from: &Path, to: &Path) {
    if fs::rename(from, to).is_err() && fs::copy(from, to).is_ok() {
        let _ = fs::remove_file(from);
    }
}
/// 旧布局（根文件夹本身 = 默认秘书，其他在 profiles/<名字>/）→ 新布局。只搬位置，不删素材
pub fn migrate_layout(base: &Path, s: &mut Map<String, Value>) {
    let mut cur = base_name(&s_of(s.get("petProfile")));
    let legacy = base.join("profiles");
    if legacy.is_dir() {
        for e in fs::read_dir(&legacy).map(|r| r.flatten().collect::<Vec<_>>()).unwrap_or_default() {
            if !e.path().is_dir() {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let dest = unique_dir(base, &name);
            if fs::rename(e.path(), base.join(&dest)).is_ok() && cur == name {
                cur = dest;
            }
        }
        let _ = fs::remove_dir(&legacy); // 空了才删得掉
    }
    let loose: Vec<PathBuf> = fs::read_dir(base)
        .map(|rd| rd.flatten().filter(|e| e.path().is_file()).map(|e| e.path()).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .filter(|p| {
            let n = base_name(&p.to_string_lossy()).to_lowercase();
            is_persona_file(&n) || is_image(&n)
        })
        .collect();
    if !loose.is_empty() {
        let name = read_json(&base.join("persona.json")).map(|v| safe_name(&s_of(v.get("name")))).filter(|n| !n.is_empty()).unwrap_or_else(|| "默认秘书".into());
        let dest = unique_dir(base, &name);
        let _ = fs::create_dir_all(base.join(&dest));
        for p in &loose {
            move_path(p, &base.join(&dest).join(base_name(&p.to_string_lossy())));
        }
        if cur.is_empty() {
            cur = dest; // 原来用的就是“默认”秘书
        }
    }
    if cur.is_empty() || !base.join(&cur).is_dir() {
        cur = first_profile(base);
    }
    s.insert("petProfile".into(), json!(cur));
}
