// 提醒调度 + 行为反应 + 陪伴互动（只在宠物窗口里运行，pet.html 在 pet.js 之后加载）
//
// 用到 pet.js 的全局：settings, tasks, courses, reminder, pinned, happyUntil, petWrap, persona,
//   showReminder, renderPet, renderCheer, renderBubble, bubbleVisible, showBubble, focusTask, pending, isOverdue,
//   el, pick, L；detail.js / course.js / nlp.js 的 taskTitle, coursesOnDate, dateToKey, hm2min, MODE_LABEL,
//   nlpDescribe, REPEAT_LABEL
// pet.js 调用这里的：careStart, careNext, careIsAway, careSettingsChanged, careOnData, careOnHover, careOnDragMove,
//   careOnDrop, careOnMedia, careNextDueLine, careBondBadge
//
// 所有提醒都走 notify() 进同一个队列：一次只显示一条，按优先级先后；离开电脑时先攒着，回来再弹；
// 免打扰时只放行最紧急的（到点 / 马上上课）。
// 精确性：每次检查完都算出“下一次该提醒的时刻”，交给主进程按点唤醒（误差在 1 秒内），
// 主进程每 5 秒的行为采样只是兜底。所有台词都来自 persona（L('键名', 占位符)）。

// ---------- 本地存储（localStorage，键名带 care. 前缀） ----------
const careStore = {
  get(k, d) {
    try {
      const v = localStorage.getItem('care.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('care.' + k, JSON.stringify(v));
    } catch {}
  },
};
const todayKey = () => dateToKey(new Date());
const MIN = 60000;
function fmtLeft(ms) {
  const m = Math.max(1, Math.round(ms / MIN));
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} 小时 ${m % 60} 分` : `${h} 小时`;
  return `${Math.floor(h / 24)} 天${h % 24 ? ` ${h % 24} 小时` : ''}`;
}
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
let careStarted = false;

// ---------- 行为状态（主进程每 5 秒推一次 tick，另有 away / back 事件） ----------
const beh = { away: false, activeMs: 0, busy: 0, idle: 0 };
// 你离开了，或者键鼠 90 秒没动（专注时除外）：宠物打瞌睡
const SLEEPY_SEC = 90;
function careIsAway() {
  return beh.away || (beh.idle >= SLEEPY_SEC && !(typeof focusActive === 'function' && focusActive()));
}
const dndOn = () => settings.dndUntil > Date.now();
const petHidden = () => settings.visible === false;

// ---------- 提醒队列 ----------
// n: { key, prio, icon, text, actions, ms, at（最早显示时间）, expires（过期就丢掉）, taskId }
const PRIO = { react: -1, chat: 0, care: 1, nag: 2, soon: 3, now: 4 };
let queue = [];
let breakOn = null; // 正在强制休息的那条健康提醒（见下面 startForcedBreak）
let showing = null; // 当前显示的那条（reminder 由 pet.js 持有，这里记它的来源和优先级）

function notify(n) {
  if (!n.text) return; // persona 里把这类台词清空 = 不提醒
  n.key = n.key || 'n' + Math.random();
  if ((showing && showing.key === n.key && reminder) || queue.some((q) => q.key === n.key)) return;
  n.at = n.at || Date.now();
  queue.push(n);
  careNext();
}
// 任务类提醒：任务已完成 / 删掉 / 改了截止时间，就不必再提醒了
function stillValid(n) {
  if (!n.taskId || !n.dueKey) return true;
  const t = tasks.find((x) => x.id === n.taskId);
  return !!(t && !t.done && `t|${t.id}|${t.due}` === n.dueKey);
}
function canShow(n, now) {
  if (n.at > now || beh.away || breakOn) return false; // 强制休息时屏幕被盖住了，提醒先攒着
  if (dndOn() && n.prio < PRIO.now) return false;
  if (n.prio <= PRIO.chat && beh.busy > 0.85) return false; // 正忙着敲键盘：闲聊先憋着
  return true;
}
function bestNotice(now) {
  let best = null;
  for (const n of queue) if (canShow(n, now) && (!best || n.prio > best.prio || (n.prio === best.prio && n.at < best.at))) best = n;
  return best;
}
function careNext() {
  const now = Date.now();
  queue = queue.filter((n) => !(n.expires && n.expires < now) && stillValid(n));
  if (!reminder) showing = null;
  const top = bestNotice(now);
  if (!top) return;
  if (reminder) {
    // 正在显示的是闲聊 / 反应 / 健康提醒，而来了截止、上课这种：直接顶掉，健康提醒放回队列稍后再说
    if (!(showing && top.prio >= PRIO.soon && showing.prio <= PRIO.care)) return;
    if (showing.prio === PRIO.care) queue.push({ ...showing, at: now + MIN });
  }
  queue.splice(queue.indexOf(top), 1);
  if (top.forceBreak && settings.forceBreak) return void startForcedBreak(top);
  showing = top;
  top.shownAt = now;
  // 宠物被藏起来时：重要提醒同时发系统通知；桌面上那条也别一直挂着挡住队列。死缠烂打到第 3 次也会发
  const native =
    top.prio >= PRIO.soon &&
    settings.nativeNotify !== 'off' &&
    (settings.nativeNotify === 'always' || petHidden() || (top.level || 1) >= 3);
  if (native) window.api.nativeNotify({ title: `${persona.name} · 提醒`, body: top.text, taskId: top.taskId });
  showReminder(nagText(top), petHidden() ? Math.min(top.ms ?? 8000, 8000) : top.ms);
}

// ---------- 死缠烂打：重要提醒（到点、高优先级快截止、错过补报）没处理就一直催 ----------
// 点提醒空白处 = “看到了但先不管”→ nagMinutes 分钟后再弹，次数越多越急；
// 一直挂着没人理 → 每 nagMinutes 分钟宠物跳一下、加感叹号；第 3 次起同时发系统通知。
// 点“完成 / 看看 / 10 分钟后 / 知道啦”任何一个按钮都算处理过了。
const nagOn = () => (+settings.nagMinutes || 0) > 0;
let nudgeUntil = 0;
function nagText(n) {
  const lv = n.level || 1;
  return lv > 1 ? { ...n, text: L('nagAgain', { n: lv }) + n.text } : n;
}
function careOnIgnore() {
  if (!showing || !showing.persistent || !nagOn()) return;
  const n = { ...showing, level: (showing.level || 1) + 1, at: Date.now() + settings.nagMinutes * MIN };
  delete n.shownAt;
  queue.push(n);
}
function checkNagOnScreen(now) {
  if (!reminder || !showing || !showing.persistent || !nagOn()) return;
  if (now - showing.shownAt < settings.nagMinutes * MIN) return;
  showing.level = (showing.level || 1) + 1;
  showing.shownAt = now;
  nudge();
  if (showing.level >= 3 && settings.nativeNotify !== 'off') {
    window.api.nativeNotify({ title: `${persona.name} · 第 ${showing.level} 次提醒`, body: showing.text, taskId: showing.taskId });
  }
  showReminder(nagText(showing), Infinity);
}
function nudge() {
  nudgeUntil = Date.now() + 2500;
  playAnim('nudge', 1200);
  burst('❗', 2);
  renderPet();
  setTimeout(renderPet, 2600);
}
const careIsNudging = () => Date.now() < nudgeUntil;
// 不进队列、立刻说一句（摸头、投喂之类的即时反应）；有正经提醒在显示时就不说话
function say(icon, text, ms = 3000) {
  if (!text) return false;
  if (reminder && showing && showing.prio > PRIO.react) return false;
  showing = { key: 'react', prio: PRIO.react };
  showReminder({ icon, text }, ms);
  return true;
}
const snooze = (n, minutes) => () => notify({ ...n, at: Date.now() + minutes * MIN });

// 已经提醒过的事（键 → 时间戳），重启后不会重复提醒
let fired = careStore.get('fired', {});
const wasFired = (k) => k in fired;
function markFired(...keys) {
  const now = Date.now();
  for (const k of keys) fired[k] = now;
  for (const k of Object.keys(fired)) if (now - fired[k] > 14 * 864e5) delete fired[k];
  careStore.set('fired', fired);
}
// 第一次运行的时间：之后才截止却没提醒到的（关机、睡眠、程序没开），下次启动补报
if (!careStore.get('since', 0)) careStore.set('since', Date.now());

// ---------- 打开某个任务（提醒上的“看看”、点系统通知） ----------
function openTask(id) {
  pinned = true;
  showBubble(false);
  focusTask(id);
}
const taskActions = (t, n) => [
  { label: '看看', fn: () => openTask(t.id) },
  { label: t.repeat ? '打卡 ✓' : '完成 ✓', fn: () => window.api.completeTask(t.id), primary: true },
  { label: '10 分钟后', fn: () => snooze(n, 10)() },
];

// ---------- 1. 任务截止提醒：提前 N 分钟（可多档）+ 到点 + 错过补报 + 逾期定期催 ----------
const parseLeads = () =>
  String(settings.dueLeads ?? '60,15').split(',').map(Number).filter((x) => x > 0).sort((a, b) => b - a);
function checkTasks(now) {
  const leads = parseLeads();
  const since = careStore.get('since', now);
  const missed = [];
  for (const t of pending()) {
    if (!t.due) continue;
    const due = new Date(t.due).getTime();
    if (!Number.isFinite(due)) continue;
    const base = `t|${t.id}|${t.due}`; // 改了截止时间（含重复任务推到下一次）就会重新提醒
    const title = taskTitle(t);
    if (now >= due) {
      if (wasFired(base + '|0')) continue;
      markFired(base + '|0', ...leads.map((l) => `${base}|${l}`));
      if (now - due < 30 * MIN) {
        const n = { key: base, prio: PRIO.now, icon: '🚨', text: L('dueNow', { title }), ms: Infinity, taskId: t.id, dueKey: base, persistent: true };
        n.actions = taskActions(t, n);
        notify(n);
      } else if (due >= since) missed.push({ t, ago: now - due }); // 程序没开 / 电脑睡着时错过的
      continue;
    }
    const left = due - now;
    // 已到的档 + 2 分钟内就要到的下一档（免得“还有 16 分钟”“还有 15 分钟”连着弹两次）
    const reached = leads.filter((l) => left <= (l + 2) * MIN && (left <= l * MIN || leads.some((x) => x > l && left <= x * MIN)));
    if (!reached.length) continue;
    const k = `${base}|${Math.min(...reached)}`;
    if (wasFired(k)) continue;
    markFired(...reached.map((l) => `${base}|${l}`)); // 晚启动时一次跳过已经错过的几档，只提醒一次
    const tail = L(t.priority === 3 ? 'dueSoonTailHigh' : left <= 20 * MIN ? 'dueSoonTailClose' : 'dueSoonTailFar');
    const n = { key: base, prio: PRIO.soon, icon: '⏰', text: L('dueSoon', { title, left: fmtLeft(left), tail }), taskId: t.id, dueKey: base, persistent: t.priority === 3, ms: t.priority === 3 ? Infinity : undefined };
    n.actions = taskActions(t, n);
    notify(n);
  }
  if (missed.length) {
    missed.sort((a, b) => b.t.priority - a.t.priority);
    const first = missed[0];
    const n = {
      key: 'missed', prio: PRIO.soon, icon: '📮', taskId: first.t.id, ms: Infinity, persistent: true,
      text: L('dueMissed', { title: taskTitle(first.t), ago: fmtLeft(first.ago) }) + (missed.length > 1 ? `（另外还有 ${missed.length - 1} 项也过了）` : ''),
    };
    n.actions = [{ label: '看看', fn: () => openTask(first.t.id), primary: true }, { label: '知道啦', fn: () => {} }];
    notify(n);
  }
  // 逾期：每隔 overdueNagMinutes 汇总催一次
  const nag = +settings.overdueNagMinutes || 0;
  const over = pending().filter(isOverdue);
  if (nag > 0 && over.length) {
    const last = careStore.get('lastNag', 0);
    if (now - last >= nag * MIN) {
      careStore.set('lastNag', now);
      const first = over.sort((a, b) => b.priority - a.priority)[0];
      const n = {
        key: 'overdue', prio: PRIO.nag, icon: '📌', expires: now + 30 * MIN, taskId: first.id,
        text: over.length === 1 ? L('overdueOne', { title: taskTitle(first) }) : L('overdueMany', { n: over.length, title: taskTitle(first) }),
      };
      n.actions = [{ label: '看看', fn: () => openTask(first.id), primary: true }, { label: '知道啦', fn: () => {} }];
      notify(n);
    }
  }
}

// ---------- 2. 上课提醒 ----------
function checkCourses(now) {
  const lead = +settings.courseLead || 0;
  if (lead <= 0) return;
  const d = new Date(now);
  const day = dateToKey(d);
  const cur = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  for (const c of coursesOnDate(courses, day)) {
    const start = hm2min(c.start);
    if (cur < start - lead || cur >= start + 5) continue;
    const key = `c|${c.id}|${day}`;
    if (wasFired(key)) continue;
    markFired(key);
    const where = [MODE_LABEL[c.mode], c.place].filter(Boolean).join(' · ');
    const mins = Math.round(start - cur);
    // 上班族模式用 eventSoon / eventNow（开会），没写就退回上课的台词
    const work = USER_MODE === 'work';
    const text = mins > 0 ? (work && L('eventSoon', { mins, name: c.name, where })) || L('courseSoon', { mins, name: c.name, where }) : (work && L('eventNow', { name: c.name, where })) || L('courseNow', { name: c.name, where });
    const url = ((c.link || '') + ' ' + (c.place || '')).match(/https?:\/\/\S+/);
    const n = { key, prio: PRIO.now, icon: '🎓', text, ms: Math.max((+settings.reminderSeconds || 12) * 1000, 20000) };
    n.actions = url ? [{ label: T('打开上课链接'), fn: () => window.api.openTarget(url[0]), primary: true }, { label: '好的', fn: () => {} }] : [];
    notify(n);
  }
}

// ---------- 3. 健康提醒：护眼 / 久坐按“连续使用电脑的时长”，喝水按挂钟；离开休息过就重新计时 ----------
const HEALTH = {
  eye: { setting: 'eyeMinutes', icon: '👀', active: true },
  move: { setting: 'moveMinutes', icon: '🚶', active: true },
  water: { setting: 'waterMinutes', icon: '💧', active: false },
};
const healthLast = {};
function resetHealth(keys, now) {
  for (const k of keys) healthLast[k] = now;
}
function checkHealth(now) {
  for (const [k, h] of Object.entries(HEALTH)) {
    const m = +settings[h.setting] || 0;
    if (m <= 0) continue;
    if (now - healthLast[k] < m * MIN) continue;
    if (h.active && beh.activeMs < m * MIN) continue; // 中途离开休息过，就不算“连续”
    healthLast[k] = now;
    const n = { key: 'h|' + k, kind: k, forceBreak: true, prio: PRIO.care, icon: h.icon, expires: now + 20 * MIN, text: L(k, { m: Math.round(beh.activeMs / MIN) }) };
    n.actions = [
      { label: '做到啦 ✓', fn: () => { addBond(1, 'care', 6); burst('💖', 3); say('💖', L('careOk'), 1800); }, primary: true },
      { label: '等会儿', fn: () => snooze(n, 10)() },
    ];
    notify(n);
  }
}

// 强制休息（settings.forceBreak，默认关）：健康提醒到了不弹气泡，直接铺满屏幕倒计时；按住 Shift 5 秒可提前解锁
async function startForcedBreak(n, seconds) {
  if (breakOn) return;
  breakOn = n;
  const ok = await window.api.breakStart({
    kind: n.kind, icon: n.icon, text: n.text, name: persona.name,
    title: L('breakTitle'), hint: L('breakHint'), doneText: L('breakDone'),
    seconds: seconds || settings.breakSeconds,
  });
  if (ok) return;
  breakOn = null; // 已经有一个在休息了：这条改回普通提醒
  notify({ ...n, forceBreak: false });
}
function onBreakEnd(r) {
  const n = breakOn;
  breakOn = null;
  if (n && n.kind && !n.test) resetHealth([n.kind], Date.now());
  if (r && r.reason === 'done') {
    addBond(1, 'care', 6);
    burst('💖', 3);
    say('💖', L('careOk'), 2200);
  } else say('😤', L('breakSkip'), 3500);
  careNext();
}

// ---------- 4. 作息：早安简报 / 熬夜劝睡 / 今日小结 ----------
function greet(h) {
  return h < 5 ? '这么晚还没睡呀' : h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好';
}
function dayBrief() {
  const now = new Date();
  const day = todayKey();
  const cs = coursesOnDate(courses, day);
  const cur = now.getHours() * 60 + now.getMinutes();
  const next = cs.find((c) => hm2min(c.start) > cur);
  const p = pending();
  const dueToday = p.filter((t) => t.due && t.due.slice(0, 10) === day && !isOverdue(t));
  const over = p.filter(isOverdue);
  const parts = [];
  if (cs.length) parts.push(T('今天 {n} 节课{rest}', { n: cs.length, rest: next ? T('，下一节 {start} {name}', { start: next.start, name: next.name }) : T('，都上完啦') }));
  parts.push(p.length ? `待办 ${p.length} 项` : '没有待办，轻松的一天');
  if (dueToday.length) parts.push(`今天要交 ${dueToday.length} 项（${dueToday.slice(0, 2).map(taskTitle).join('、')}${dueToday.length > 2 ? '…' : ''}）`);
  if (over.length) parts.push(`还有 ${over.length} 项逾期`);
  return parts.join('，');
}
function checkMorning(now) {
  const d = new Date(now);
  if (d.getHours() < 5 || careStore.get('briefDay', '') === todayKey()) return false;
  careStore.set('briefDay', todayKey());
  const n = { key: 'brief', prio: PRIO.nag, icon: '☀️', text: L('brief', { greet: greet(d.getHours()), plan: dayBrief() }), ms: 15000 };
  n.actions = [{ label: '看看今天', fn: () => { pinned = true; showBubble(false); }, primary: true }];
  notify(n);
  return true;
}
function isLateNight(d) {
  const bt = /^\d\d:\d\d$/.test(settings.bedtime || '') ? hm2min(settings.bedtime) : null;
  if (bt === null) return false;
  const cur = d.getHours() * 60 + d.getMinutes();
  const dawn = 5 * 60;
  return bt >= dawn ? cur >= bt || cur < dawn : cur >= bt && cur < dawn;
}
const doneToday = () =>
  tasks.reduce((n, t) => n + ((t.done && t.doneAt && dateToKey(new Date(t.doneAt)) === todayKey()) || (t.lastDoneAt && dateToKey(new Date(t.lastDoneAt)) === todayKey()) ? 1 : 0), 0);
function checkBedtime(now) {
  const d = new Date(now);
  if (!isLateNight(d) || beh.activeMs < 3 * MIN) return;
  if (now - careStore.get('lastBed', 0) < 45 * MIN) return;
  careStore.set('lastBed', now);
  const n = doneToday();
  notify({ key: 'bed', prio: PRIO.nag, icon: '🌙', expires: now + 15 * MIN, text: L('bed', { t: hhmm(d), done: n ? `今天完成了 ${n} 项，已经很棒了，` : '' }) });
}
function addActiveTime(ms) {
  const k = todayKey();
  const rec = careStore.get('active', {});
  if (rec.day !== k) {
    rec.day = k;
    rec.ms = 0;
  }
  rec.ms += ms;
  careStore.set('active', rec);
}
async function showSummary() {
  const rec = careStore.get('active', {});
  const ms = rec.day === todayKey() ? rec.ms : 0;
  const n = doneToday();
  const log = (await window.api.focusLogGet()) || [];
  const fm = log.filter((f) => dateToKey(new Date(f.start)) === todayKey()).reduce((x, f) => x + (f.minutes || 0), 0);
  const focusPart = fm ? `，专注了 ${fmtLeft(fm * MIN)}${fm >= 120 ? '，超厉害！' : ''}` : '';
  const text = `今日工作小结：陪${persona.userCall}用了 ${fmtLeft(ms)}电脑，完成了 ${n} 项${focusPart}${n >= 3 ? '，效率超高！' : n ? '，不错哦！' : '，还没开张…不急，先挑最小的一件～'} ${dayBrief()}。`;
  notify({ key: 'summary', prio: PRIO.nag, icon: '📋', text, ms: 15000 });
}

// ---------- 5. 闲聊：偶尔自言自语（按时间段、好感度、你的状态） ----------
const CHAT_TIME = [
  [[6 * 60, 9 * 60], 'chatMorning'],
  [[11 * 60 + 30, 13 * 60], 'chatLunch'],
  [[15 * 60, 16 * 60], 'chatTea'],
  [[17 * 60 + 30, 19 * 60], 'chatDinner'],
];
let nextChatAt = Date.now() + 25 * MIN;
let lastTouch = Date.now(); // 上次摸头 / 投喂 / 点我
function checkChatter(now) {
  if (settings.chatterEnabled === false || now < nextChatAt || reminder) return;
  nextChatAt = now + (20 + Math.random() * 25) * MIN;
  const cur = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const timed = CHAT_TIME.find(([[a, b]]) => cur >= a && cur < b);
  let text = '';
  if (timed && Math.random() < 0.6) text = L(timed[1]);
  else if (now - lastTouch > 3 * 60 * MIN && Math.random() < 0.5) text = L('lonely');
  else if (beh.activeMs > 90 * MIN && Math.random() < 0.5) text = L('focus', { m: Math.round(beh.activeMs / MIN) });
  notify({ key: 'chat', prio: PRIO.chat, icon: '💬', text: text || L('chat'), ms: 6000, expires: now + 2 * MIN });
}

// ---------- 6. 好感度：摸头、投喂、完成任务、照顾自己都会加 ----------
const BOND_LV = [0, 10, 30, 60, 100, 160, 240, 350];
const bondName = (lv) => (persona.bondNames && persona.bondNames[lv - 1]) || `Lv.${lv}`;
let bond = careStore.get('bond', { pts: 0, day: '', daily: {} });
const bondLevel = (pts) => BOND_LV.filter((x) => pts >= x).length; // 1 起
function addBond(n, kind, dailyCap) {
  if (bond.day !== todayKey()) {
    bond.day = todayKey();
    bond.daily = {};
  }
  const used = bond.daily[kind] || 0;
  if (dailyCap && used >= dailyCap) return;
  bond.daily[kind] = used + n;
  const before = bondLevel(bond.pts);
  bond.pts += n;
  careStore.set('bond', bond);
  const after = bondLevel(bond.pts);
  if (after > before) {
    notify({ key: 'lvup', prio: PRIO.nag, icon: '🎀', text: L('lvup', { lv: after, lvName: bondName(after) }), ms: 8000 });
    burst('💖✨', 6);
  }
  if (bubbleVisible()) renderBubble();
}
function careBondBadge() {
  const lv = bondLevel(bond.pts);
  const s = el('span', 'bond', `❤ ${persona.name} · Lv.${lv} ${bondName(lv)}`);
  const next = BOND_LV[lv];
  s.title = `好感度 ${bond.pts}${next ? ` / 下一级 ${next}` : '（满级）'}\n摸头、投喂、完成任务、听话休息都会增加`;
  if (dndOn()) s.append(el('span', 'dnd', ` · 🔕 到 ${hhmm(new Date(settings.dndUntil))}`));
  return s;
}
// 对话框列表顶部：最近一个要截止的事项
function careNextDueLine() {
  const now = Date.now();
  const next = pending()
    .filter((t) => t.due && new Date(t.due).getTime() > now)
    .sort((a, b) => new Date(a.due) - new Date(b.due))[0];
  if (!next) return null;
  const left = new Date(next.due).getTime() - now;
  if (left > 48 * 60 * MIN) return null;
  const line = el('div', 'cline' + (left < 60 * MIN ? ' soon' : ''), `⏰ 最近截止：${taskTitle(next)} · 还有 ${fmtLeft(left)}`);
  line.style.cursor = 'pointer';
  line.onclick = () => focusTask(next.id);
  return line;
}

// ---------- 7. 互动：摸头 / 晃晕 / 投喂 / 小粒子 ----------
function burst(chars, n) {
  const arr = [...chars];
  const v = visRect();
  const pr = petWrap.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const s = el('span', 'fx', arr[i % arr.length]);
    s.style.left = v.left - pr.left + (v.right - v.left) * (0.25 + Math.random() * 0.5) + 'px';
    s.style.top = v.top - pr.top + (v.bottom - v.top) * (0.05 + Math.random() * 0.2) + 'px';
    s.style.animationDelay = i * 0.12 + 's';
    s.style.setProperty('--dx', (Math.random() * 40 - 20).toFixed(0) + 'px');
    s.addEventListener('animationend', () => s.remove());
    petWrap.append(s);
  }
}
function playAnim(cls, ms) {
  petWrap.classList.remove(cls);
  void petWrap.offsetWidth;
  petWrap.classList.add(cls);
  setTimeout(() => petWrap.classList.remove(cls), ms);
}
function beHappy(ms) {
  happyUntil = Date.now() + ms;
  renderPet();
  setTimeout(() => renderPet(), ms + 50);
}
const interactOn = () => settings.interactEnabled !== false;

let stroke = null; // 正在头上来回蹭的轨迹
let patCooldown = 0;
function careOnHover(e, onPet) {
  if (!interactOn() || !onPet || beh.away) return void (stroke = null);
  const v = visRect();
  const inHead = e.clientX > v.left && e.clientX < v.right && e.clientY > v.top && e.clientY < v.top + (v.bottom - v.top) * 0.45;
  if (!inHead) return void (stroke = null);
  const now = Date.now();
  if (!stroke || now - stroke.t0 > 2000) stroke = { t0: now, x: e.clientX, dir: 0, dist: 0, flips: 0 };
  const dx = e.clientX - stroke.x;
  stroke.x = e.clientX;
  if (Math.abs(dx) < 2) return;
  const dir = Math.sign(dx);
  if (stroke.dir && dir !== stroke.dir) stroke.flips++;
  stroke.dir = dir;
  stroke.dist += Math.abs(dx);
  if (stroke.flips >= 2 && stroke.dist >= (v.right - v.left) * 1.2 && now > patCooldown) {
    stroke = null;
    patCooldown = now + 2500;
    lastTouch = now;
    beHappy(1800);
    playAnim('pat', 600);
    burst('💕', 3);
    addBond(1, 'pat', 12);
    if (Math.random() < 0.7) say('💕', L('pat'), 2500);
  }
}

// 拖着来回猛晃 → 晕了
let shake = { xs: [], dizzy: false };
function careOnDragMove(e) {
  const now = Date.now();
  const xs = shake.xs;
  xs.push({ t: now, x: e.screenX });
  while (xs.length && now - xs[0].t > 1200) xs.shift();
  // 统计 1.2 秒内方向反转的次数（每段至少 25px，过滤手抖）
  let flips = 0;
  let dir = 0;
  let anchor = xs.length ? xs[0].x : 0;
  for (const p of xs) {
    const d = p.x - anchor;
    if (Math.abs(d) < 25) continue;
    const s = Math.sign(d);
    if (dir && s !== dir) flips++;
    dir = s;
    anchor = p.x;
  }
  if (flips >= 4) shake.dizzy = true;
}
function careOnDrop() {
  const dizzy = shake.dizzy;
  shake = { xs: [], dizzy: false };
  lastTouch = Date.now();
  if (!dizzy || !interactOn()) return;
  playAnim('dizzy', 2400);
  burst('💫⭐', 4);
  say('💫', L('dizzy'), 3000);
}

function feedSnack() {
  if (!interactOn()) return;
  lastTouch = Date.now();
  const day = todayKey();
  const s = careStore.get('snack', { day: '', n: 0 });
  if (s.day !== day) Object.assign(s, { day, n: 0 });
  if (s.n >= 3) return void say('🫃', L('snackFull'), 3000);
  s.n++;
  careStore.set('snack', s);
  beHappy(2500);
  playAnim('pat', 600);
  burst('🍪✨', 4);
  addBond(2, 'snack');
  say('🍪', L('snack'), 3000);
}

// ---------- 8. 音乐：放歌时跟着轻轻晃，偶尔点评一句 ----------
let lastSong = '';
let songTalkAt = 0;
function careOnMedia(info) {
  const playing = !!(info && info.playing && info.title);
  petWrap.classList.toggle('groove', playing && interactOn());
  if (!playing || info.title === lastSong) return;
  lastSong = info.title;
  const now = Date.now();
  if (settings.chatterEnabled === false || now < songTalkAt || Math.random() > 0.3) return;
  songTalkAt = now + 10 * MIN;
  notify({ key: 'song', prio: PRIO.chat, icon: '🎵', text: L('song', { title: info.title }), ms: 5000, expires: now + MIN });
}

// ---------- 9. 记下 / 完成任务的反馈 ----------
function onTaskAdded(info) {
  if (!info || info.source === 'chat') return; // 聊天窗口里已经回复过了
  const when = info.due ? `（${nlpDescribe(new Date(info.due))}${info.repeat ? ' · 🔁 ' + repeatLabel(info.repeat) : ''}）` : '';
  lastTouch = Date.now();
  if (!say('📝', L('added', { title: info.title, when }), 3500)) notify({ key: 'added', prio: PRIO.care, icon: '📝', text: L('added', { title: info.title, when }), ms: 3500, expires: Date.now() + MIN });
}
let combo = { n: 0, t: 0 };
function onTaskCompleted(info) {
  const now = Date.now();
  combo = now - combo.t < 10 * MIN ? { n: combo.n + 1, t: now } : { n: 1, t: now };
  lastTouch = now;
  beHappy(3000);
  burst('🎉✨', 5);
  addBond(3, 'done', 30);
  if (settings.cheerEnabled === false) return;
  const ms = settings.cheerSeconds > 0 ? settings.cheerSeconds * 1000 : 4000;
  // 主进程先广播 tasks 再发 task-completed，这里的 tasks 已经是完成后的
  let text = L('done');
  if (info && info.nextDue) text = L('repeatDone', { next: nlpDescribe(new Date(info.nextDue)) });
  else if (pending().length === 0) text = L('allClear');
  else if (combo.n >= 2) text = L('combo', { n: combo.n });
  if (!say('🎉', text, ms)) notify({ key: 'done', prio: PRIO.care, icon: '🎉', text, ms, expires: now + MIN });
}

// ---------- 10. 离开 / 回来 ----------
function onBehavior(ev) {
  const now = Date.now();
  if (ev.type === 'tick') {
    const wasAway = beh.away;
    Object.assign(beh, { away: ev.away, activeMs: ev.activeMs, busy: ev.busy, idle: ev.idle });
    if (wasAway !== beh.away) renderPet();
    if (!beh.away) addActiveTime(5000);
    tick(now);
    return;
  }
  if (ev.type === 'away') {
    beh.away = true;
    // 闲聊 / 反应类的话没人看，收起来
    if (reminder && showing && showing.prio <= PRIO.chat) {
      reminder = null;
      showing = null;
      renderCheer();
    }
    renderPet();
    return;
  }
  if (ev.type === 'back') {
    beh.away = false;
    beh.activeMs = 0;
    const awayMin = ev.awayMs / MIN;
    // 离开休息过：护眼 / 久坐重新计时（离开超过 15 分钟喝水也算你顺便喝过了）
    resetHealth(awayMin >= 15 ? ['eye', 'move', 'water'] : ['eye', 'move'], now);
    renderPet();
    // 新的一天第一次回来 → 早安简报（它本身就是打招呼）；否则离开超过 2 分钟就说声欢迎回来
    if (!checkMorning(now) && settings.chatterEnabled !== false && awayMin >= 2) {
      const held = queue.filter((q) => q.prio >= PRIO.soon).length;
      const away = fmtLeft(ev.awayMs);
      const text = held ? L('backHeld', { away, n: held }) : awayMin > 60 ? L('backLong', { away }) : L('back', { away });
      notify({ key: 'back', prio: PRIO.nag, icon: '👋', text, ms: 5000, expires: now + 5 * MIN });
    }
    addBond(1, 'back', 1); // 每天第一次见面 +1
    careNext();
  }
}

// ---------- 调度：检查一遍，再算出下一次该醒的时刻交给主进程 ----------
function tick(now) {
  if (!careStarted) return;
  checkCourses(now);
  checkTasks(now);
  checkHealth(now);
  checkBedtime(now);
  checkChatter(now);
  checkNagOnScreen(now);
  if (typeof watchTick === 'function') watchTick(now); // watch.js：专注结束、犯困
  careNext(); // 放出之前因离开 / 免打扰 / 忙碌憋着的提醒
  scheduleNextWake(now);
}
function nextWakeAt(now) {
  let best = Infinity;
  const consider = (t) => {
    if (t > now && t < best) best = t;
  };
  const leads = parseLeads();
  for (const t of pending()) {
    if (!t.due) continue;
    const due = new Date(t.due).getTime();
    if (!Number.isFinite(due) || due <= now) continue;
    consider(due);
    for (const l of leads) consider(due - l * MIN);
  }
  const lead = +settings.courseLead || 0;
  if (lead > 0) {
    for (const off of [0, 1]) {
      const d = new Date(now);
      d.setDate(d.getDate() + off);
      for (const c of coursesOnDate(courses, dateToKey(d))) {
        const [h, m] = c.start.split(':').map(Number);
        consider(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime() - lead * MIN);
      }
    }
  }
  for (const n of queue) consider(n.at); // “10 分钟后”再提醒
  if (dndOn()) consider(settings.dndUntil); // 免打扰结束时立刻放出憋着的
  if (reminder && Number.isFinite(reminder.until)) consider(reminder.until);
  if (reminder && showing && showing.persistent && nagOn()) consider(showing.shownAt + settings.nagMinutes * MIN);
  if (typeof watchNextWake === 'function') consider(watchNextWake(now)); // 专注结束时刻
  return best;
}
function scheduleNextWake(now) {
  const t = nextWakeAt(now);
  window.api.scheduleWake(Number.isFinite(t) ? t : 0);
}
// 任务 / 课程变了（新加、改时间、完成）：马上检查，并重新排下一次唤醒
let dataTimer = 0;
function careOnData() {
  if (!careStarted) return;
  clearTimeout(dataTimer);
  dataTimer = setTimeout(() => tick(Date.now()), 200);
}

function careSettingsChanged() {
  if (!interactOn()) petWrap.classList.remove('groove');
  careOnData();
}

function careStart() {
  const now = Date.now();
  careStarted = true;
  resetHealth(Object.keys(HEALTH), now);
  if (!careStore.get('lastNag', 0)) careStore.set('lastNag', now);
  window.api.onBehavior(onBehavior);
  window.api.onCareWake(() => tick(Date.now()));
  window.api.onTaskCompleted(onTaskCompleted);
  window.api.onTaskAdded(onTaskAdded);
  window.api.onOpenTask(openTask);
  window.api.onPetAction((a) => {
    if (a.type === 'snack') feedSnack();
    else if (a.type === 'breakTest') startForcedBreak({ key: 'h|test', kind: 'eye', test: true, icon: '👀', text: L('eye', { m: Math.round(beh.activeMs / MIN) }) }, 10);
    else if (a.type === 'summary') showSummary();
    else if (a.type === 'chat') {
      lastTouch = Date.now();
      const lv = bondLevel(bond.pts);
      say('💬', pick([L('chat'), L('chat'), `我们现在是「${bondName(lv)}」啦～`, dayBrief() + '。']), 5000);
    }
  });
  window.api.onBreakEnd(onBreakEnd);
  window.api.getBehavior().then((b) => {
    if (b) Object.assign(beh, b);
    renderPet();
  });
  setTimeout(() => checkMorning(Date.now()), 4000);
  if (typeof watchStart === 'function') watchStart();
  tick(now);
}
