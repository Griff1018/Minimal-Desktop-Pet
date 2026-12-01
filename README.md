<p align="center"><img src="build/icon.png" alt="icon" width="128"></p>

# EZ Pet

**English** | [简体中文](README.zh-CN.md)

A Windows desktop pet that keeps your to-do list and class timetable. The pet sits on your desktop, shows pending tasks in a speech bubble ordered by priority, and nudges you to rest your eyes, drink water and move around. Draw your own character and drop the PNGs in.

## Features

- **Tasks**: title + content, file links, images, priority (red / amber / green), optional due date and time (24h).
- **Speech bubble**: lists tasks by priority. Click one to focus it, or open it in its own window. A faint "work left to do" hint stays by the pet when the list is closed.
- **Calendar**: a full calendar in the manager, plus a mini calendar in the bubble with today's tasks and classes.
- **Timetable**: weekly courses with name, time slot, online / offline / online + offline, teacher, place, credits, term range and every-N-weeks interval. Shown in both calendars.
- **ICS import** (e.g. a university timetable export): preview before importing, repeated events merged into weekly rules, duplicates skipped, and overlapping online / offline entries of the same course merged only if you choose to.
- **Stats**: course count, credits, weekly study hours. Overlapping online / offline slots count once.
- **One-line quick add**: press `Ctrl+Alt+J` anywhere and type something like "明天下午3点交报告!", "30分钟后喝药" or "每周五4点周报". Dates, times, relative times, repeats and priority are recognized with a live preview. The manager's title field understands the same phrases.
- **Clipboard to tasks**: copy a group-chat notice or a teacher's message and press `Ctrl+Alt+V`; each line becomes a task.
- **AI splitting (optional)**: press `Tab` in the quick-add box to have AI split a paragraph into tasks, using a local model through Ollama (offline, free). An online-API slot is reserved but not connected yet.
- **Repeating tasks**: daily, weekdays, weekly, monthly, or every N days counted from the last check-in (handy for things like washing hair every 3 days); checking one off rolls it to the next occurrence and counts check-ins.
- **Precise reminders**: woken on the exact second rather than by polling; deadlines missed while the PC was off or asleep are reported on the next start; Windows notifications are sent when the pet is hidden (or always, if you prefer).
- **Persistent nagging**: due-now and high-priority reminders stay until you act on them; dismissing one brings it back a few minutes later, more insistently each time, with a Windows notification from the third round.
- **One-tap focus (supervisor mode)**: right-click the pet and choose "🚀 一键开工". It picks the task to do now and starts a focus timer (25 minutes by default, with do-not-disturb on). A countdown sits above its head, and staying on Bilibili, Xiaohongshu or a game for more than 8 seconds gets you caught. At the end it asks whether you finished.
- **Secretary-style reminders**: alerts before a task is due (configurable lead times, e.g. 60 and 15 minutes) and when it is due, a periodic nudge for overdue tasks, and a notice a few minutes before each class (with a button to open the meeting link). Reminders queue by priority and show one at a time; reminders can be completed, opened or snoozed straight from the pet.
- **Daily rhythm**: a morning brief on the first activity of the day (classes, tasks due today, overdue items), a "today's summary" on request, and a gentle bedtime nudge if you are still at the computer after a set time.
- **Behavior detection**: keyboard / mouse idle time, screen lock and sleep are tracked. While you are away the pet sleeps and holds reminders, then welcomes you back. Eye and movement reminders count continuous computer use, so a real break resets them; chatter waits while you are typing hard. Do-not-disturb (30 min / 1 h / 2 h / until 7 am) from the pet or tray menu lets only the most urgent reminders through.
- **Forced breaks (off by default)**: turn it on under Settings → Health, and eye / movement / water reminders cover every screen with a wallpaper and a countdown that unlocks by itself when time is up. In a hurry? Hold Shift for 5 seconds to unlock early. Drop a `break.png` into the character folder to use your own wallpaper.
- **Companionship**: stroke the pet's head (move the mouse back and forth over it) for hearts, shake it while dragging to make it dizzy, feed it snacks from the right-click menu, and it sways along when music is playing. An affection level grows with petting, snacks, finished tasks and taking breaks. It taps along while you type, leans toward the mouse, comments now and then when you read documents, code or watch videos, and dozes off (💤) when you stop using the keyboard and mouse. (The keyboard hook only knows that a key was pressed, never which one; app detection reads window titles only, no screenshots. Each can be turned off in settings.)
- **Light and clean**: about 3% of one CPU core when idle (0.2% of the whole machine); the uninstaller asks whether to remove your data too.
- **Pet window**: drag, resize, always on top, click-through outside the pet. The bubble flips above / below and the controls move away from screen edges.
- **Mini radio**: always shown beside the pet. Previous / play-pause / next, volume down / mute / up, and the current song title (scrolls if long). Works with any player that uses Windows media controls (Spotify, browsers, etc.). Click ⏻ to collapse it to a 📻 icon; it can also be hidden in settings.
- **Fade when idle**: the bubble and radio become semi-transparent a few seconds after the mouse leaves them and return to full opacity on hover. Can be turned off in settings.
- **Themes**: light (blueprint palette) and dark. One setting switches the pet bubble, quick-add box, task window and manager together. The manager uses a sidebar with floating panels (to-do / done / calendar / timetable / 我的专属秘书 / settings).

## Install

Download `Setup` from the [Releases](../../releases) page and run it.

- The installer registers the app to **start with Windows** (current user). Uninstalling removes it.
- It is unsigned, so Windows SmartScreen may warn: *More info → Run anyway*.
- Your data is stored in `%APPDATA%\desktop-pet-todo\data` and survives updates.

## Use your own character

Open the tray icon menu → **Open character folder** (`%APPDATA%\desktop-pet-todo\pet` for the installed app, `assets/pet` when running from source) and put transparent PNGs there:

| State | Files | When shown |
| --- | --- | --- |
| idle | `idle.png` | default |
| talk | `talk.png` | bubble open |
| urgent | `urgent.png` | urgent task pending |
| happy | `happy.png` | tasks done |
| sleep | `sleep.png` | no tasks |
| drag | `drag.png` | being dragged |
| type (optional) | `type_1.png`, `type_2.png` | while you type; advances one frame per key press |
| watch (optional) | `watch.png` | during a one-tap focus session |
| nudge (optional) | `nudge.png` | nagging, or catching you slacking off (falls back to urgent) |

Add frames with `_1`, `_2`, … (e.g. `idle_1.png`, `idle_2.png`) for animation. A square canvas around 800×800 is recommended. Changes are picked up automatically. See `assets/pet/README.txt` for details. Without images the pet falls back to an emoji.

## Make your own secretary

Everything you can swap (name, form of address, sprites, lines, emoji, bond level names, colors, secretary packs, icon) is listed in **[CUSTOMIZE.md](CUSTOMIZE.md)** (Chinese). In the manager, the 我的专属秘书 page in the sidebar collects every entry point, and each customizable spot carries a small ● 自定义 tag.

- **Name and form of address**: set them on the 我的专属秘书 page in the manager's sidebar.
- **All lines**: "编辑全部台词…" creates a documented `persona.json` in the character folder. Each entry is an array of lines picked at random; keep only the entries you want to change. Changes apply as soon as you save. Lines support placeholders such as `{name}` and `{user}`; an empty array turns that kind of message off.
- **Multiple secretaries**: under 我的专属秘书 → 我的秘书们 you can keep several secretaries (each with its own sprites, name and lines) and switch with one click. The tray and the pet's right-click menu also have 🎀 切换秘书.
- **Secretary packs**: a folder with character images plus `persona.json` is a shareable pack. "导入秘书包…" adds it as a new secretary without overwriting the existing ones.

## Custom app icon

Put a square, transparent `icon.png` (512×512 recommended, at least 256×256) at `build/icon.png`. It is used for the tray, the manager and task windows, and for the installer and the exe. For the Tauri build, run `npx tauri icon build/icon.png -o src-tauri/icons` after changing it.

## Run from source

Requires Node.js 18+, Rust ([rustup.rs](https://rustup.rs)) and the Visual Studio C++ build tools.

```bash
npm install
npm run dev     # run in development (after editing a page, press Ctrl+R in that window)
npm run build   # build the installer into src-tauri/target/release/bundle/nsis/
```

When running from source, data lives in `data/` inside the project (git-ignored) and sprites in `assets/pet/`.

When upgrading from an older version, the character folder is reorganized into one sub-folder per secretary (files are only moved, never deleted).

## Customize

- Lines, name, sprites and colors: see [CUSTOMIZE.md](CUSTOMIZE.md). Lines live in `persona.json` in the character folder; defaults are in [renderer/persona.default.json](renderer/persona.default.json).
- Reminders, health, focus and companionship, bubble appearance, AI splitting and power saving: the 设置 page in the manager's sidebar. Section 10 of CUSTOMIZE.md maps each option to its `settings.json` key.

## Project layout

```
src-tauri/       Tauri app (Rust): windows, tray, hotkeys, behavior detection, data
renderer/        Pages: pet, manager, task window, quick add, timetable, themes; tauri-api.js is the page API
assets/pet/      Character sprites, one folder per secretary
build/icon.png   App icon (after changing it run npx tauri icon build/icon.png -o src-tauri/icons)
```

## License

Not specified yet.
