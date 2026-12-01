// Windows 系统接口：屏幕、鼠标、键鼠空闲、锁屏、前台窗口、键盘钩子、媒体键、系统媒体会话（正在播放）。
// 原 Electron 版靠 PowerShell 子进程做这些，这里直接调系统接口，不起子进程。
// 隐私边界不变：键盘钩子只知道“有按键”，不读按了什么；前台窗口只读标题和进程名。
#![allow(clippy::missing_safety_doc)]

use std::sync::atomic::{AtomicU32, Ordering};
use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
use windows::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop, SwitchDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, GetLastInputInfo, KEYBD_EVENT_FLAGS, LASTINPUTINFO};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetCursorPos, GetForegroundWindow, GetMessageW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, PostThreadMessageW,
    SetWindowPos, SetWindowsHookExW, UnhookWindowsHookEx, MSG, SWP_NOACTIVATE, SWP_NOZORDER, WH_KEYBOARD_LL, WM_KEYDOWN, WM_QUIT, WM_SYSKEYDOWN,
};

// ---------- 屏幕 ----------
// 逻辑坐标 = 物理像素 / 该屏缩放（和 Electron 的 DIP 一致），页面和设置里存的都是逻辑坐标
#[derive(Clone, Copy, Debug)]
pub struct Rc {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
impl Rc {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
    fn dist(&self, x: f64, y: f64) -> f64 {
        let dx = if x < self.x { self.x - x } else if x > self.x + self.w { x - self.x - self.w } else { 0.0 };
        let dy = if y < self.y { self.y - y } else if y > self.y + self.h { y - self.y - self.h } else { 0.0 };
        dx * dx + dy * dy
    }
    pub fn json(&self) -> serde_json::Value {
        serde_json::json!({ "x": self.x.round(), "y": self.y.round(), "width": self.w.round(), "height": self.h.round() })
    }
}
#[derive(Clone, Copy, Debug)]
pub struct Disp {
    pub phys: Rc,
    pub bounds: Rc,
    pub work: Rc,
    pub scale: f64,
    pub primary: bool,
}

unsafe extern "system" fn enum_mon(m: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> windows::core::BOOL {
    let out = &mut *(data.0 as *mut Vec<Disp>);
    let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    if GetMonitorInfoW(m, &mut mi).as_bool() {
        let (mut dx, mut dy) = (96u32, 96u32);
        let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
        let s = (dx as f64 / 96.0).max(0.5);
        let r = |r: RECT| Rc { x: r.left as f64, y: r.top as f64, w: (r.right - r.left) as f64, h: (r.bottom - r.top) as f64 };
        let p = r(mi.rcMonitor);
        let w = r(mi.rcWork);
        let lg = |q: Rc| Rc { x: q.x / s, y: q.y / s, w: q.w / s, h: q.h / s };
        out.push(Disp { phys: p, bounds: lg(p), work: lg(w), scale: s, primary: mi.dwFlags & 1 == 1 });
    }
    true.into()
}
pub fn displays() -> Vec<Disp> {
    let mut v: Vec<Disp> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(enum_mon), LPARAM(&mut v as *mut _ as isize));
    }
    if v.is_empty() {
        let r = Rc { x: 0.0, y: 0.0, w: 1920.0, h: 1080.0 };
        v.push(Disp { phys: r, bounds: r, work: Rc { h: 1040.0, ..r }, scale: 1.0, primary: true });
    }
    v
}
pub fn primary() -> Disp {
    let d = displays();
    d.iter().copied().find(|x| x.primary).unwrap_or(d[0])
}
/// 离这个逻辑坐标点最近的屏幕
pub fn nearest(x: f64, y: f64) -> Disp {
    let d = displays();
    d.iter().copied().min_by(|a, b| a.bounds.dist(x, y).partial_cmp(&b.bounds.dist(x, y)).unwrap()).unwrap()
}

// ---------- 鼠标 ----------
pub fn cursor_phys() -> (i32, i32) {
    let mut p = POINT::default();
    unsafe {
        let _ = GetCursorPos(&mut p);
    }
    (p.x, p.y)
}
/// 鼠标位置（逻辑坐标）
pub fn cursor() -> (f64, f64) {
    let (x, y) = cursor_phys();
    let (fx, fy) = (x as f64, y as f64);
    let ds = displays();
    let d = ds.iter().find(|d| d.phys.contains(fx, fy)).copied().unwrap_or(ds[0]);
    (fx / d.scale, fy / d.scale)
}

// ---------- 窗口位置：一次设好位置和尺寸（物理像素），避免先移再缩放的抖动 ----------
pub fn hwnd_of(raw: isize) -> HWND {
    HWND(raw as *mut _)
}
pub fn set_rect(raw: isize, x: i32, y: i32, w: i32, h: i32) {
    unsafe {
        let _ = SetWindowPos(hwnd_of(raw), None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
    }
}
pub fn window_rect(raw: isize) -> Option<(i32, i32, i32, i32)> {
    let mut r = RECT::default();
    unsafe { GetWindowRect(hwnd_of(raw), &mut r).ok()? };
    Some((r.left, r.top, r.right - r.left, r.bottom - r.top))
}
/// 把逻辑矩形放到某块屏幕上（按那块屏的缩放换成物理像素）
pub fn place(raw: isize, x: f64, y: f64, w: f64, h: f64) {
    let d = nearest(x + w / 2.0, y + h / 2.0);
    let s = d.scale;
    set_rect(raw, (x * s).round() as i32, (y * s).round() as i32, (w * s).round() as i32, (h * s).round() as i32);
}

// ---------- 键鼠空闲（秒）、锁屏 ----------
pub fn idle_secs() -> f64 {
    let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe {
        if !GetLastInputInfo(&mut li).as_bool() {
            return 0.0;
        }
        GetTickCount().wrapping_sub(li.dwTime) as f64 / 1000.0
    }
}
/// 锁屏时输入桌面切到了登录界面，SwitchDesktop 会失败
pub fn screen_locked() -> bool {
    unsafe {
        match OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_ACCESS_FLAGS(0x0100)) {
            Ok(h) => {
                let ok = SwitchDesktop(h).is_ok();
                let _ = CloseDesktop(h);
                !ok
            }
            Err(_) => true,
        }
    }
}

// ---------- 前台窗口：只读标题和进程名 ----------
pub fn foreground() -> (String, String) {
    unsafe {
        let h = GetForegroundWindow();
        let mut buf = [0u16; 512];
        let n = GetWindowTextW(h, &mut buf);
        let title = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let mut name = String::new();
        if let Ok(ph) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut p = [0u16; 520];
            let mut len = p.len() as u32;
            if QueryFullProcessImageNameW(ph, PROCESS_NAME_WIN32, PWSTR(p.as_mut_ptr()), &mut len).is_ok() {
                let full = String::from_utf16_lossy(&p[..len as usize]);
                name = std::path::Path::new(&full).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            }
            let _ = CloseHandle(ph);
        }
        (name, title)
    }
}

// ---------- 全局键盘钩子：只报告“有按键”（每 60ms 最多一次），绝不读取按键内容 ----------
static KB_THREAD: AtomicU32 = AtomicU32::new(0);
static KB_LAST: AtomicU32 = AtomicU32::new(0);
static KB_TX: std::sync::Mutex<Option<std::sync::mpsc::Sender<()>>> = std::sync::Mutex::new(None);

unsafe extern "system" fn kb_hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    // 只看消息类型（按下），不看 l（按键内容）
    if code >= 0 && (w.0 as u32 == WM_KEYDOWN || w.0 as u32 == WM_SYSKEYDOWN) {
        let now = GetTickCount();
        if now.wrapping_sub(KB_LAST.load(Ordering::Relaxed)) > 60 {
            KB_LAST.store(now, Ordering::Relaxed);
            if let Ok(g) = KB_TX.lock() {
                if let Some(tx) = g.as_ref() {
                    let _ = tx.send(());
                }
            }
        }
    }
    CallNextHookEx(None, code, w, l)
}
/// 开 / 关键盘钩子；有按键时调用 cb（在另一个线程里，不阻塞钩子）
pub fn keyboard(on: bool, cb: impl Fn() + Send + 'static) {
    let running = KB_THREAD.load(Ordering::SeqCst);
    if !on {
        if running != 0 {
            unsafe {
                let _ = PostThreadMessageW(running, WM_QUIT, WPARAM(0), LPARAM(0));
            }
            KB_THREAD.store(0, Ordering::SeqCst);
        }
        return;
    }
    if running != 0 {
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    *KB_TX.lock().unwrap() = Some(tx);
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            cb();
        }
    });
    std::thread::spawn(|| unsafe {
        KB_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(kb_hook), None, 0);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
        if let Ok(h) = hook {
            let _ = UnhookWindowsHookEx(h);
        }
        *KB_TX.lock().unwrap() = None; // 关掉发送端，转发线程随之结束
    });
}

// ---------- 媒体键（小收音机） ----------
pub fn media_key(name: &str) {
    let vk: u8 = match name {
        "prev" => 0xb1,
        "playpause" => 0xb3,
        "next" => 0xb0,
        "mute" => 0xad,
        "volDown" => 0xae,
        "volUp" => 0xaf,
        _ => return,
    };
    unsafe {
        keybd_event(vk, 0, KEYBD_EVENT_FLAGS(1), 0);
        keybd_event(vk, 0, KEYBD_EVENT_FLAGS(3), 0);
    }
}

// ---------- 正在播放的歌（系统媒体会话 SMTC） ----------
pub struct MediaSession(windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager);
impl MediaSession {
    pub fn open() -> Option<Self> {
        use windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager as M;
        unsafe {
            let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED);
        }
        M::RequestAsync().ok()?.get().ok().map(MediaSession)
    }
    /// (歌名, 歌手, 是否在播)
    pub fn now(&self) -> (String, String, bool) {
        use windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus as PS;
        let Ok(s) = self.0.GetCurrentSession() else { return (String::new(), String::new(), false) };
        let (mut t, mut a) = (String::new(), String::new());
        if let Ok(p) = s.TryGetMediaPropertiesAsync().and_then(|op| op.get()) {
            t = p.Title().map(|x| x.to_string()).unwrap_or_default();
            a = p.Artist().map(|x| x.to_string()).unwrap_or_default();
        }
        let playing = s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).map(|st| st == PS::Playing).unwrap_or(false);
        (t, a, playing)
    }
}
