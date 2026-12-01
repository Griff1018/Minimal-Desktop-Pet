# CLAUDE.md

Windows 桌面宠物 + 待办 / 课程表管理（**Tauri 2**：Rust 主程序 + `renderer/` 里的普通 HTML/JS 页面，无前端框架、无前端构建步骤、无测试框架）。
产品定位：**可爱的私人秘书，而且是一个模板**——任何人都能换立绘、名字、称呼、台词，做出自己的专属秘书。
核心卖点（和其他桌宠拉开差距的地方，来自小红书调研）：
1. **记得快**：全局快捷键一句话速记（`明天下午3点交报告!`）、剪贴板一键变任务、可选 AI 把一段群通知拆成多条。
2. **提醒准、不会被忘**：按点唤醒（误差 < 1 秒）；离开时攒着、回来补报；关机期间错过的补报；重要提醒死缠烂打；宠物隐藏时发系统通知。
3. **陪你干活**：一键开工 + 监工（专注计时、抓摸鱼）、跟着敲键盘、视线跟鼠标、看你在用什么软件、犯困、摸头、投喂、好感度。
4. **轻**：安装包约 3 MB、exe 约 4.8 MB；卸载干净。
新功能优先围绕“日程 / 提醒 / 陪伴”，不做与任务管理无关的小游戏；**所有用户可见的台词都要走 persona（`L('键名')`），不要在代码里写死**。

## 运行

```bash
npm install
npm run dev                   # = tauri dev：cargo run + 内置静态服务器；改页面在窗口里按 Ctrl+R，改 Rust 会自动重编重启
npm run build                 # = tauri build：NSIS 安装包到 src-tauri/target/release/bundle/nsis/
cd src-tauri && cargo check   # 改完 Rust 至少过一遍
node --check <file>           # 页面 JS 没有 lint / 测试，改完至少做语法检查
```

- 需要 Rust（rustup，MSVC 工具链）和 Visual Studio C++ 生成工具。杀毒软件（这台电脑是 Avira）可能误报隔离 `cargo.exe` / `rustc.exe` / 编出来的 `ez-pet.exe`，要把 `%USERPROFILE%\.rustup`、`%USERPROFILE%\.cargo`、`src-tauri\target` 加进例外。
- 数据位置：源码运行 `./data`（用户的真实数据，已 gitignore）、角色 `assets/pet/`；安装版 `%APPDATA%\desktop-pet-todo\{data,pet}`。测试时设 `EZPET_DATA_DIR=<另一份数据目录>`，别动真实数据；测试加的任务、秘书要删掉，改过的设置要还原。
- 打包时 `assets/pet/` 作为资源带进安装包，首次运行复制到 `%APPDATA%\desktop-pet-todo\pet`。`target/release/pet/` 是上次打包的残留，不会自动清理：改了角色文件夹结构后先删掉它再打包。
- 单实例：`tauri-plugin-single-instance`，再开一次 = 把宠物叫出来 + 打开待办管理。
- 远程调试：设环境变量 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9334` 再 `npm run dev`，可以用 Chrome DevTools Protocol 连到 `pet.html` / `quick.html` / `manager.html` 执行表达式（渲染脚本的函数都是全局的，例如 `notify({...})`、`onBehavior({type:'away'})`、`focusOffer()`）。
- **测 CPU**：空闲 30 秒统计 `ez-pet.exe` 及其 WebView2 子进程的 CPU 时间。改动渲染相关代码后要复测，别让透明窗口出现常驻动画。

## 结构

| 文件 | 作用 |
| --- | --- |
| `src-tauri/src/main.rs` | 主程序：窗口（宠物 / 管理 / 任务详情 / 速记 / 强制休息）、托盘与右键菜单、全局快捷键、拖拽缩放、**行为检测**（5 秒采样）、观察者线程、精确唤醒、系统通知、秘书切换；`mod cmd` 是给页面的全部命令 |
| `src-tauri/src/data.rs` | 数据：任务、课程（`clean_course`）、设置默认值与校验（`apply_settings`）、persona 合并、多套秘书与文件夹迁移、立绘扫描（含不透明包围盒）、重复任务 `next_repeat_due`（与 nlp.js 同逻辑） |
| `src-tauri/src/sys.rs` | Win32：屏幕与缩放、鼠标、键鼠空闲、锁屏、前台窗口、全局键盘钩子（只报“有按键”）、媒体键、系统媒体会话（正在播放） |
| `src-tauri/src/ai.rs` | AI 拆解（可选）：本机 Ollama；在线 API 位置预留（`via_api` 空实现） |
| `src-tauri/tauri.conf.json` `capabilities/` `installer-hooks.nsh` | 配置；安装时写开机自启，卸载时删自启并询问是否删数据（升级时不问） |
| `renderer/tauri-api.js` | `window.api`：每个窗口创建时由 Rust 注入；新命令要同时加进这里和 `generate_handler!` |
| `renderer/pet.html` + `pet.js` | 宠物窗口：形象状态、任务对话框、日历、收音机、布局避让、鼠标穿透 |
| `renderer/care.js` | 宠物窗口：**提醒队列与调度**、死缠烂打、行为反应、摸头 / 晃晕 / 投喂、好感度、早安简报 / 劝睡 / 小结 |
| `renderer/watch.js` | 宠物窗口：一键开工（专注 + 监工 + 摸鱼检测）、按键拍爪、视线跟鼠标、前台软件反应、犯困 💤 |
| `renderer/nlp.js` | 中文自然语言解析 `parseQuick`（日期 / 时间 / 相对时间 / 重复 / 优先级）、`nextRepeatDue`、`repeatLabel`、`isRepeat`（重复规则改了要同步 data.rs） |
| `renderer/break.*` | 强制休息全屏窗口：壁纸、倒计时、按住 Shift 解锁 |
| `renderer/quick.*` | 速记窗口：一行一条、Tab 调 AI 拆解；剪贴板速记时带入复制的文字 |
| `renderer/week.js` | 日历的周视图（时间网格、专注块 blocks） |
| `renderer/chat.*` | 聊天窗口（取代速记框）：/task、/focus、AI 聊天、语音 |
| `renderer/i18n.js` `i18n-en.js` | 中 / 英界面 + 学生 / 上班族说法。页面里直接写中文；`T('中文原文', {占位符})` 按语言 / 身份换，`i18n-en.js` 是英文对照表（键 = 中文原文，可带 `{占位符}` 匹配拼接出来的文字，占位符里的中文会再查一次）。英文 / 上班族模式下有 MutationObserver 自动替换后来塞进页面的文字和 title / placeholder；用户自己写的内容（任务标题、聊天里自己的话）加 `data-noi18n` 不翻。新界面文字：在 `i18n-en.js` 加一行英文 |
| `renderer/persona.default.en.json` | 英文默认台词。英文模式读每套秘书的 `persona.en.json`（名字、emoji 沿用 `persona.json`） |
| `renderer/persona.default.json` | 秘书人设默认值：名字、称呼、emoji、好感度等级名、全部台词（编译时嵌进 exe）。角色文件夹里的 `persona.json` 覆盖它 |
| `renderer/manager.*` | 管理窗口（风格参考 Vault：左侧栏 + 悬浮磨砂标题栏 + 面板）：视图 list / cal / tt / me（我的专属秘书）/ set（设置），`setView(v, tab)` 切换；任务表单（标题智能识别、重复）、列表、日历；设置页 = 首页（立绘居中，分类卡围成一圈慢慢转：`.orbit` 的 CSS 动画，悬停 / 窗口失焦 `body.still` / 减少动态效果时停，窄窗口改成网格）→ `showSetCat(id)` 进分类（顶部方形标签栏 + 单栏），内容由 `SET_ROWS` / `SET_CATS` 生成；我的专属秘书 = 秘书们卡片 + 下面全部区块的两列网格（`.me-grid`） |
| `CUSTOMIZE.md` | 所有可自定义的地方（名字、立绘、台词、配色、秘书包、图标、设置键名）。界面里可自定义的地方带 `.cz` 小标签，改了自定义点要同步这份文档 |
| `renderer/timetable.js` `course.js` `ics.js` | 课程表、课程共用工具、.ics 解析 |
| `renderer/detail.js` | 任务详情渲染（对话框与独立任务窗口共用），`taskTitle` / `taskBody` |
| `renderer/theme.css` | 亮 / 暗主题变量（`--b-*`），宠物对话框 / 速记 / 任务窗口共用；管理窗口的配色变量在 `manager.html` 顶部 |
| `assets/pet/<名字>/` | 每套秘书一个文件夹：`<state>[_N].png`（state ∈ idle/talk/urgent/happy/sleep/drag，可选 type/watch/nudge）+ `persona.json` + 可选 `break.png` |
| `build/icon.png` | 应用图标源图；改了之后运行 `npx tauri icon build/icon.png -o src-tauri/icons` |

渲染进程脚本是**普通 `<script>`，共享全局作用域**（顶层 `let` 跨文件可读写）。`pet.html` 的加载顺序是 `detail.js → course.js → nlp.js → pet.js → care.js → watch.js`（新加全局名前先查重名）；pet.js 只在事件回调 / 启动之后调用后面文件的函数（并用 `typeof x === 'function'` 保护）。

## Rust 主程序要点

- 页面 ↔ Rust：页面只调 `window.api.xxx()`（tauri-api.js 转成 `invoke('xxx')`）；Rust 发事件：广播用 `bc()`，只给宠物用 `to_pet()`。事件名：`tasks`、`courses`、`settings`、`sprites`、`persona`、`profiles`、`behavior`、`care:wake`、`watch:*`、`zone`、`break:*` 等。窗口刚建好时推的第一条消息可能早于页面监听：用“监听 + 主动拉一次”（`quick_pending`、`break_info`）。
- 坐标：存的、算的都是**逻辑坐标**（物理像素 / 屏幕缩放），摆窗口时 `sys::set_rect` / `place_pet` 按所在屏幕换成物理像素，一次设好位置和尺寸。宠物位置以 `G`（`cx`、`top`）为准，不要从窗口读回尺寸再设回去（高 DPI 取整会累积）。
- 鼠标穿透：Tauri 没有 Electron 的 “forward”，`mouse_loop` 在穿透时约 30 次 / 秒读鼠标位置，用 `pet:pointer` 事件让页面合成 mousemove（离开发 mouseleave），pet.js 的悬停 / 穿透判断照常工作。
- 图片走 asset 协议：`asset_url()`；目录要在 setup 里 `allow_directory`，路径里不能有 `..`（否则 403）。
- WebView2 拿不到拖入文件的路径：管理窗口关了 Tauri 的拖放接管（否则日历里 HTML5 拖动任务不工作），拖进来的图片 / .ics 直接读文件内容，其他文件请用「📎 文件」按钮。
- 线程：同步命令、菜单 / 托盘 / 快捷键回调都在主线程，**不要在里面建窗口或弹阻塞对话框**，用 `bg(...)` 放到线程里；持有 `d()` / `lk(..)` 锁时不要调用窗口方法（会和主线程互等）。
- 省电模式（`settings.lowPower`，默认开）：给 WebView2 加 `--disable-gpu`，所有窗口参数必须一致，改了需重启。

## 提醒与行为检测（care.js / watch.js）

- Rust `behavior_loop` 每 5 秒采样键鼠空闲秒数和锁屏状态，发 `behavior` 事件：`tick {idle, away, activeMs, busy}`、`away {reason}`、`back {reason, awayMs}`。锁屏算离开；两次采样隔了 30 秒以上 = 电脑睡过，从上次采样起算离开并立刻 `care:wake`。键鼠 90 秒没动（非专注时）宠物就犯困睡觉。
- 所有提醒走 `notify(n)` 进同一队列，一次只显示一条，按 `PRIO`（now > soon > nag > care > chat > react）排序：
  - 离开时全部攒着，回来先“欢迎回来”再依次弹；免打扰（`settings.dndUntil`）只放行 `PRIO.now`；忙着打字（`busy > 0.85`）时不闲聊。
  - 截止 / 上课类会顶掉正在显示的健康提醒和闲聊。
  - 即时反应（摸头、投喂）用 `say()`，不进队列，有正经提醒在显示时不说话。
  - 带 `taskId` + `dueKey` 的提醒，任务完成 / 删除 / 改时间后自动作废（`stillValid`）。
- **死缠烂打**：`persistent: true` 的提醒（到点、高优先级快截止、错过补报）。点空白处关掉 = 忽略，`nagMinutes` 后再弹，次数加一；一直挂着没人理也会每 `nagMinutes` 跳一下（`nudge`）；第 3 次起发系统通知。点任何按钮都算处理过。
- 提醒过的事记在 `localStorage` 的 `care.fired`（键含任务 id + 截止时间，改了截止时间会重新提醒）。好感度、零食次数、今日使用时长、专注状态也在 `care.*` 键下（存在 WebView2 的数据目录里）。
- 护眼 / 久坐按**连续使用时长**（`activeMs`）计算，离开休息过就重新计时；喝水按挂钟。
- **强制休息**（`settings.forceBreak`，默认关）：健康提醒（带 `forceBreak: true`）轮到显示时不弹气泡，`startForcedBreak()` 让主程序在每块屏幕开一个 `break.html`（置顶、关不掉、切走拉回），倒计时 `breakSeconds` 秒；按住 Shift 5 秒 = 提前解锁。休息期间 `breakOn` 让队列全部攒着。壁纸是当前秘书文件夹的 `break.png`。
- **精确唤醒**：每次 `tick()` 结束都用 `nextWakeAt()` 算出下一个提醒时刻（任务各档提前量、到点、上课、稍后提醒、免打扰结束、专注结束、死缠烂打），通过 `scheduleWake` 交给 Rust（`wake_loop`，Condvar 定时，最多睡 30 分钟），按点发 `care:wake`。任务 / 课程 / 设置一变就 `careOnData()` 重算。**新增提醒类型时记得把它的时刻加进 `nextWakeAt`**。
- **错过补报**：`care.since` 之后截止、但到点时程序没开或电脑在睡的任务，下次检查时合并成一条“你不在的时候…”。
- **系统通知**：`settings.nativeNotify`（hidden / always / off），优先级 ≥ soon 的提醒才发；点通知会打开宠物并定位到任务（Windows Toast，源码运行时以 PowerShell 的身份发）。
- **一键开工**（watch.js）：挑最该做的任务（逾期 > 高优先级 > 截止最早）→ 专注 `focusMinutes` 分钟，期间设免打扰、头顶倒计时、`watch` 形态；前台窗口 2 秒查一次，标题 / 进程名命中 `slackList` 连续 8 秒算摸鱼。结束时问完成没、再来一轮、休息 5 分钟。
- **观察者的隐私边界**：键盘钩子只报告“有按键”，绝不读取按键内容；前台窗口只读标题和进程名，不截屏；所有数据只在本机。改这些代码（`sys.rs`）时保持这个边界。

## 任务数据

- 任务字段：`id, title, text, priority(1-3), due('YYYY-MM-DDTHH:mm' 本地时间), repeat(day|weekday|week|month|days:N|null), links, images, done, doneAt, createdAt`；重复任务另有 `doneCount, lastDoneAt`。
- 旧任务可能没有 `title`（只有 `text`），一律用 `taskTitle(t)` 取标题。
- 重复任务“完成”= Rust 用 `next_repeat_due` 把 `due` 推到下一次、`doneCount+1`，不会变成 done。`days:N` 从完成那天起算 N 天。
- 重复规则的显示一律用 `repeatLabel(r)`，合法性用 `isRepeat(r)`（Rust 里是 `is_repeat`）。

## 秘书人设（模板）

- `load_persona()` 合并 `persona.default.json` 和当前秘书文件夹的 `persona.json`，变化时广播 `persona`；Rust 监视秘书文件夹，改了 persona.json / 图片立即生效。
- 渲染进程用 `L('键名', {占位符})` 取台词（随机一句），`{name}` `{user}` 自动替换。某项台词写成空数组 → 那类提醒不弹（`notify` 遇到空文本直接跳过）。
- **多套秘书（profile）**：角色素材文件夹下**每个子文件夹是一套秘书**（`pet/<名字>/`，平级，没有特殊的默认）；`settings.petProfile` = 文件夹名，找不到就用第一套（`first_profile`）。旧布局（根目录 = 默认、其余在 `profiles/`）启动时由 `migrate_layout` 自动搬过来，只搬不删。切换走 `switch_profile()`：重扫立绘、重读 persona、重新监视文件夹、广播 `profiles`。当前文件夹一律读 `d().pet_dir`。删除放回收站，至少留一套。
- “秘书包” = 一个文件夹（立绘 + persona.json），“导入秘书包”会复制成 `pet/<文件夹名>/` 新的一套并切过去，不覆盖原有素材。
- 新增台词时：加到 `persona.default.json`（同时写 `_键名` 说明占位符），代码里用 `L()`。「编辑全部台词」会用 `full_persona()` 把默认的全部项和这套秘书改过的合并写回 persona.json（新台词自动补上），所以不用手动同步。

## AI 拆解（ai.rs）

- 默认关闭；规则解析（nlp.js）永远是第一道，AI 只在用户按 Tab / 剪贴板长文本时调用。
- 在线 API：位置预留，`via_api` 目前直接报“暂未接入”，设置里的选项是 disabled。接入时要同时改 `data.rs` 的 `aiProvider` 校验、`manager.js` 的选项；Key 不要进 settings、不要发给页面。
- Ollama 走本机 `http://127.0.0.1:11434/api/chat`，`format` 传 JSON Schema，默认 `qwen2.5:3b`。

## 性能

- 透明窗口里的**任何持续动画都会让整窗不停重绘**（radio 歌名跑马灯无限滚动时空闲 CPU 曾高达 32% 单核）。动画要有限次数，或只在悬停 / 状态变化时播放。
- 布局轮询（`pollEnv`）：拖动 / 缩放时 150ms，平时 1 秒且位置没变不重排；帧动画只在多帧状态时重画。
- 观察者按需启停（`sync_watchers()`）：宠物隐藏时全部停；前台窗口平时 15 秒、专注时 2 秒；收音机歌名只在收音机显示时查。

## 约定

- 代码注释和界面文案用简体中文；文案语气可爱、简短，像贴心秘书。
- 新设置项要同时改：`data.rs` 的 `default_settings` + `apply_settings` 校验、`manager.js` 的 `SET_ROWS`（定义控件：num / text / time / select / toggle）并放进 `SET_CATS` 某个分类的 `rows`（想常用就也放进 common）、`CUSTOMIZE.md` 第 10 节。设置界面由这两张表生成，控件靠 `data-key` 读写，不要在 `manager.html` 里手写设置行。开关类设置存布尔值，页面发 `'true'/'false'` 字符串。
- 宠物身上的动画只能动 `#sprite` / `#emoji` 的 transform（视线跟鼠标用独立的 `rotate` 属性）；`visRect()` 用 offset 计算，避免周围对话框跟着抖。
- 数据文件：`tasks.json`、`courses.json`、`settings.json`（安装版在 `%APPDATA%\desktop-pet-todo\data`）。改数据结构要兼容旧数据（参考 `clean_course`、`winVer`、`quickAddKey` 迁移、`migrate_layout`）。
- README 有中英两份（`README.md` / `README.zh-CN.md`），用户可见功能变化时两份都要更新。

## 待办清单（已确认要做、还没做）

- **拖文件喂宠物 → 变任务**：把文件 / 网址拖到宠物身上，它“吃掉”并生成一条附带该文件的任务（依据：小红书“奶蛙吃文件”43.3K 赞、CatDeskPet 拖文件喂猫）。难点：透明窗口鼠标穿透时收不到拖放事件；Tauri 的拖放事件能给出文件路径，可以在宠物窗口单独开启。
- 手机端同步、宠物在屏幕上走动、情侣 / 好友互相监督：调研里有需求，但还没决定做。
