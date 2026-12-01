# EZ Pet — UI brief for redesign (paste into Stitch)

## What the app is
EZ Pet is a Windows desktop pet that is also a personal secretary. A small anime-style character stands on the desktop and keeps track of your to-dos, timetable and focus time. It reminds you on time, nags when something important is ignored, and keeps you company while you work. It is a template: users can swap the character's images, name, how she addresses them, and every line she says, and keep several "secretaries".
Tone: cute, warm, light, never cluttered. Bilingual (Chinese / English). Light and dark themes. Small, local, private (no account, no cloud).

## The dashboard center: "Today"
The main view should answer one question: **what should I do now, and what's coming next?**
Layout idea, center column:
1. **Secretary card (hero):** her picture (random pose each visit, click to change), name, bond level, and one line she says about today ("3 due today, next: weekly sync at 14:00").
2. **Now / Next strip:** if a focus session is running, a big countdown, the task name, and an End button. Otherwise the most important task with a big **▶ Focus now** button and a suggested length ("45 min, until your 14:00 meeting").
3. **Today timeline:** a vertical time ruler for today combining classes / events, planned focus blocks, task due times, focus already done (faded), and a red "now" line. Drag a to-do onto it to plan a focus block.
4. **To-do list (side or below):** overdue first, then due today, then the rest, each with Focus / Done.
5. **Small stats:** focused today / this week, 7-day mini bar chart, tasks done today, bond points.
Quick add is always one keystroke away (the chat).

## Windows and screens

### 1. Desktop pet (always on the desktop, transparent)
- Character image with states: idle, talk, urgent, happy, sleep, drag, type (taps while you type), watch (focus), nudge, listen (voice). Each state can have several frames.
- Speech bubble for reminders, with buttons (Done, In 10 min, Show me, Got it…). One reminder at a time, by priority.
- Task dialog next to her: today's to-do list, mini month calendar, today's classes, a cheer bubble. Can be moved above or below the pet and resized.
- Focus countdown above her head during focus.
- Music bar under her feet: song title, previous / play-pause / next. Very faint until hovered, only when media is playing.
- Interactions: pat her head (rub the mouse), shake her (dizzy), feed a snack, bond level ups, she sleeps when you're idle, eyes follow the mouse.
- Right-click menu and tray menu: start working, chat, clipboard → task, Do Not Disturb (30 min / 1 h / 2 h / until tomorrow), today's summary, switch secretary, open character folder, hide pet, quit.

### 2. Chat window (global hotkey; replaces "quick add")
- DM-style chat with the secretary: her avatar, name, online status; your messages on the right.
- `/task …` saves tasks ("/task hand in report tomorrow 3pm!"), shown as a task card with Undo. Long text can be split into several tasks by AI.
- `/focus 45 report` starts focus, `/focus stop` ends it, `/help`, `/clear`. Typing `/` shows a command popup.
- With AI on (local Ollama) she really chats and knows the time, your to-dos and today's schedule.
- 🎤 Voice input: an overlay with her "listening" image, live transcript, and buttons Save as task / Send to her / Cancel.

### 3. Manager window (left sidebar + pages)
Sidebar: To-do (count), Done, Calendar, Timetable / Schedule, My Secretary, Settings.

**To-do**
- Focus strip on top (countdown, or today/week focus stats + 7-day bars + Start focus).
- Task list: priority color bar, title, due (overdue in red), repeat label, "focused 25 min", attachments; buttons Focus / Done / Edit / Delete.
- Add / edit form: smart title ("tomorrow 3pm!" fills date, time, priority; shows a "✨ understood" hint), notes, priority (high/medium/low), repeat (daily, weekdays, weekly, monthly, every N days from last done), due date + time, files, images, links; drag files or paste screenshots in.
- Focus dialog: length slider and presets, today's timeline preview, warning if it clashes with an event.

**Done:** finished tasks, restore, clear all.

**Calendar:** Month / Week toggle.
- Month: grid with task chips and classes, click a day for its list, drag a task to another day to change its due date.
- Week: Google-Calendar-like time grid with events, planned focus blocks, due pills, past focus; drag to-dos from a side list to plan focus; click an empty slot to create an event, to-do, or focus block.

**Timetable (student) / Schedule (working mode)**
- Weekly grid of classes / events with colors, online / in person / hybrid, room or meeting link.
- Stats: number of classes, sessions and hours per week, credits.
- Add / edit form: name, teacher, credits, days, start / end, format, place, link, term start / end, every 1–4 weeks.
- Import .ics (school timetable, Outlook, Google) with preview, duplicate removal, merge overlapping online + in-person classes.

**My Secretary**
- Several secretaries as cards; click to switch, create new (copy current), import pack, delete (to Recycle Bin).
- Name and how she calls you.
- Images per state (with which are required), open folder.
- Edit all lines (opens the lines file), emoji fallbacks, bond level names.
- Theme colors, share as a "secretary pack" (a folder).

**Settings**
- Home: her picture in the middle, categories as tiles slowly orbiting around her. Click one → tab bar of categories + one column of settings.
- Categories: Common · Reminders (before due, nagging, overdue, before class, duration, Windows notifications, away detection, bedtime) · Health (eye / water / move breaks, forced fullscreen break with hold-Shift-to-unlock) · Focus and company (focus length, slacking list, small talk, interactions, tap while typing, comment on current app) · Pet and dialogs (size, dialog position / size, auto-hide, fade, cheer bubble, music bar) · Hotkeys (chat, show tasks, clipboard → task) · AI (off / local Ollama, model) · Advanced (power saving). Also language and student / working mode.

### 4. Task detail window
One task in its own small window: priority, title, notes, due, created / done time, links, images, Done / Restore.

### 5. Forced break (fullscreen, every monitor)
Wallpaper (the secretary's break image), big title line, countdown, the health tip, "hold Shift 5 s to unlock early" with a progress ring.

## Things the design must keep
- Pet windows are transparent and small; nothing in them may animate constantly (CPU). Animations only on hover or state change.
- Everything she says comes from her lines file; UI text is bilingual.
- Privacy: the app only knows "a key was pressed" and window titles, never key contents or screenshots. Worth a calm, trustworthy look.
