// 一键开工（专注 + 监工 + 摸鱼检测）和“看着你”的小互动：敲键盘、视线跟鼠标、看你在用什么软件、犯困。
// 只在宠物窗口运行，pet.html 在 care.js 之后加载。用到 care.js 的 notify / say / PRIO / careStore / L / burst / playAnim / beh 等。
// 主进程 watchers.js 只在需要时才启动观察：前台窗口（专注时 2 秒一次，平时 15 秒）、按键（只知道“有按键”）、鼠标位置。

// ---------- 一键开工 ----------
// focus: { taskId, title, start, until, minutes, caught }
let focus = careStore.get('focus', null);
if (focus && focus.until <= Date.now()) focus = null; // 关机前没结束的专注，重启时已经过了就作废
const focusActive = () => !!(focus && focus.until > Date.now());
const badge = el('div', 'badge hidden');
petWrap.append(badge);

// 挑“现在最该做的一件”：逾期 > 今天截止 > 高优先级 > 截止最早
function focusCandidates() {
  const now = Date.now();
  const score = (t) => {
    const due = t.due ? new Date(t.due).getTime() : Infinity;
    return (due < now ? 0 : 1e13) + (t.priority === 3 ? 0 : t.priority === 2 ? 1e12 : 2e12) + Math.min(due, 9e11);
  };
  return pending().sort((a, b) => score(a) - score(b));
}
let pickIdx = 0;
function focusOffer(skip) {
  if (focusActive()) return;
  const list = focusCandidates();
  pickIdx = skip ? pickIdx + 1 : 0;
  const m = +settings.focusMinutes || 25;
  const t = list.length ? list[pickIdx % list.length] : null;
  const n = { key: 'focusOffer', prio: PRIO.soon, icon: '🚀', ms: 30000 };
  n.text = t ? L('focusPick', { title: taskTitle(t), m }) : L('focusFree', { m });
  n.actions = [{ label: `开工 ${m} 分钟`, fn: () => startFocus(t, m), primary: true }];
  if (list.length > 1) n.actions.push({ label: '换一件', fn: () => focusOffer(true) });
  n.actions.push({ label: '算了', fn: () => {} });
  // 直接顶掉正在说的闲话
  if (reminder && showing && showing.prio < PRIO.soon) clearReminder();
  notify(n);
}
// 报给主程序：管理窗口 / 聊天窗口据此显示“正在专注”
const focusReport = () =>
  window.api.focusState(focusActive() ? { active: true, until: focus.until, start: focus.start, minutes: focus.minutes, title: focus.title, taskId: focus.taskId } : { active: false });
// 记一条专注记录（data/focus.json）：做完或中途结束都记，不到 1 分钟的不算
function logFocus(f, finished) {
  const end = Math.min(Date.now(), f.until);
  const mins = Math.round((end - f.start) / MIN);
  if (mins < 1) return;
  window.api.focusLogAdd({ taskId: f.taskId, title: f.title, start: f.start, end, minutes: mins, planned: f.minutes, caught: f.caught || 0, finished: !!finished });
}
function startFocus(t, minutes) {
  if (focus) stopFocus(false); // 换一件事专注：上一轮先记下来
  const now = Date.now();
  // dnd：这次专注设下的免打扰截止时间，结束时只撤销自己设的那个（用户中途另设了免打扰就不动）
  focus = { taskId: t ? t.id : null, title: t ? taskTitle(t) : '自由专注', start: now, until: now + minutes * MIN, minutes, caught: 0, dnd: now + minutes * MIN };
  careStore.set('focus', focus);
  window.api.setSettings({ dndUntil: focus.dnd }); // 专注期间免打扰：只放行到点 / 上课这类最紧急的
  focusReport();
  slack = { since: 0, last: 0 };
  playAnim('pat', 600);
  burst('🔥', 3);
  say('🧐', L('focusStart', { m: minutes, title: focus.title }), 3000);
  renderBadge();
  renderPet();
  careOnData();
}
function stopFocus(finished) {
  if (!focus) return;
  const f = focus;
  focus = null;
  careStore.set('focus', null);
  logFocus(f, finished);
  if (!settings.dndUntil || settings.dndUntil === f.dnd) window.api.setSettings({ dndUntil: 0 });
  focusReport();
  renderBadge();
  renderPet();
  if (!finished) return;
  const n = { key: 'focusEnd', prio: PRIO.now, icon: '⏰', ms: Infinity };
  n.text = f.caught ? L('focusEndCaught', { title: f.title, n: f.caught, m: f.minutes }) : L('focusEnd', { title: f.title, m: f.minutes });
  n.actions = [];
  const t = f.taskId && tasks.find((x) => x.id === f.taskId && !x.done);
  if (t) n.actions.push({ label: '做完了 ✓', fn: () => window.api.completeTask(t.id), primary: true });
  n.actions.push({ label: '再来一轮', fn: () => startFocus(t || null, f.minutes) });
  n.actions.push({ label: '休息 5 分钟', fn: () => notify({ key: 'restEnd', prio: PRIO.soon, icon: '☕', at: Date.now() + 5 * MIN, text: L('focusRestEnd'), actions: [{ label: '继续开工', fn: () => startFocus(t || null, f.minutes), primary: true }] }) });
  addBond(f.caught ? 1 : 3, 'focus', 12);
  beHappy(2500);
  burst('🎉', 4);
  notify(n);
}
function renderBadge() {
  const on = focusActive();
  badge.classList.toggle('hidden', !on);
  petWrap.classList.toggle('watching', on);
  if (!on) return;
  const left = Math.max(0, focus.until - Date.now());
  const mm = Math.floor(left / MIN);
  const ss = Math.floor((left % MIN) / 1000);
  badge.textContent = `🧐 ${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  badge.title = `专注中：${focus.title}（右键宠物可结束）`;
  // 贴在角色看得见的头顶上（不是画布顶），水平居中
  const v = visRect();
  const pr = petWrap.getBoundingClientRect();
  badge.style.top = Math.round(v.top - pr.top) + 'px';
  badge.style.left = Math.round((v.left + v.right) / 2 - pr.left) + 'px';
}
setInterval(() => {
  if (!focus) return;
  if (!focusActive()) return stopFocus(true);
  renderBadge();
  checkSlack(Date.now());
}, 1000);
// ---------- 专注块：日历里排好的“几点专注做哪件事”，到点叫你开工 ----------
let planBlocks = [];
const blockAt = (b) => new Date(b.start).getTime();
function checkBlocks(now) {
  for (const b of planBlocks) {
    const at = blockAt(b);
    const end = at + b.minutes * MIN;
    // 开始后 10 分钟内还没开工才叫；正在专注这件事就不打扰
    if (now < at || now > Math.min(at + 10 * MIN, end)) continue;
    const key = `blk|${b.id}|${b.start}`;
    if (wasFired(key) || (focusActive() && b.taskId && focus.taskId === b.taskId)) continue;
    markFired(key);
    const t = b.taskId ? tasks.find((x) => x.id === b.taskId && !x.done) : null;
    if (b.taskId && !t) continue; // 那件事已经做完 / 删掉了
    const title = t ? taskTitle(t) : b.title || '自由专注';
    const n = { key, prio: PRIO.soon, icon: '🧐', ms: Infinity, persistent: true, expires: end, text: L('blockStart', { title, m: b.minutes }) };
    const left = () => Math.max(5, Math.round((end - Date.now()) / MIN));
    n.actions = [
      { label: '开工 ✓', fn: () => startFocus(t, left()), primary: true },
      { label: '晚 10 分钟', fn: () => notify({ ...n, at: Date.now() + 10 * MIN }) },
      { label: '跳过', fn: () => {} },
    ];
    notify(n);
  }
}
window.api.blocksGet().then((b) => {
  planBlocks = b || [];
  careOnData();
});
window.api.onBlocks((b) => {
  planBlocks = b || [];
  careOnData();
});

function watchTick(now) {
  if (focus && !focusActive()) stopFocus(true);
  checkBlocks(now);
  // 犯困：键鼠一段时间没动就冒 💤
  if (careIsAway() && !beh.away && interactOn() && now - lastZ > 9000) {
    lastZ = now;
    burst('💤', 1);
  }
}
// 下一次要醒：专注结束、下一个专注块开始
function watchNextWake(now) {
  let t = focusActive() ? focus.until : Infinity;
  for (const b of planBlocks) {
    const at = blockAt(b);
    if (at > now && at < t) t = at;
  }
  return t;
}
let lastZ = 0;

// ---------- 前台窗口：专注时抓摸鱼；平时偶尔对你在用的软件说一句 ----------
let fg = { proc: '', title: '' };
let slack = { since: 0, last: 0 };
const slackTerms = () => String(settings.slackList || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const isSelf = (p) => /^(ez-pet|ez pet|桌宠待办|desktop-pet-todo|minimal desktop pet)$/i.test(p.proc);
function slackHit(p) {
  if (!p || isSelf(p)) return '';
  const hay = (p.title + ' ' + p.proc).toLowerCase();
  return slackTerms().find((t) => hay.includes(t)) || '';
}
function checkSlack(now) {
  const hit = focusActive() && slackHit(fg);
  if (!hit) return void (slack.since = 0);
  if (!slack.since) slack.since = now;
  // 连续 8 秒停在摸鱼的窗口上才算；抓到一次后 60 秒内不重复
  if (now - slack.since < 8000 || now - slack.last < 60000) return;
  slack.last = now;
  focus.caught++;
  careStore.set('focus', focus);
  nudge();
  const key = focus.caught > 1 ? 'caughtAgain' : 'caught';
  if (reminder && showing && showing.prio < PRIO.now) clearReminder();
  notify({ key: 'caught' + focus.caught, prio: PRIO.now, icon: '👀', ms: 6000, text: L(key, { title: focus.title, n: focus.caught, app: hit }) });
}
const FG_KINDS = [
  ['fgRead', (p) => /^(WINWORD|POWERPNT|EXCEL|wps|wpp|et|wpspdf|AcroRd32|Acrobat|SumatraPDF|PDFXEdit|FoxitPDFReader|FoxitPhantom)$/i.test(p.proc) || /\.(pdf|docx?|pptx?|xlsx?)\b/i.test(p.title)],
  ['fgCode', (p) => /^(Code|Cursor|devenv|idea64|pycharm64|webstorm64|clion64|sublime_text|notepad\+\+|Trae|WindowsTerminal)$/i.test(p.proc)],
  ['fgVideo', (p) => /bilibili|哔哩哔哩|youtube|爱奇艺|腾讯视频|优酷|netflix/i.test(p.title) || /^(PotPlayerMini64|PotPlayer|vlc|mpv)$/i.test(p.proc)],
  ['fgGame', (p) => /^(steam|YuanShen|GenshinImpact|StarRail|League of Legends|wegame)$/i.test(p.proc)],
];
const fgLast = careStore.get('fgLast', {});
let fgAny = 0;
function onForeground(p) {
  fg = p;
  if (focusActive() || settings.chatterEnabled === false || settings.watchApps === false) return;
  const kind = FG_KINDS.find(([, test]) => test(p));
  if (!kind) return;
  const now = Date.now();
  // 同一类最多 40 分钟说一次，所有类合起来 10 分钟最多一次，而且只有一半概率开口
  if (now - (fgLast[kind[0]] || 0) < 40 * MIN || now - fgAny < 10 * MIN || Math.random() > 0.5) return;
  fgLast[kind[0]] = now;
  fgAny = now;
  careStore.set('fgLast', fgLast);
  notify({ key: 'fg', prio: PRIO.chat, icon: '💬', text: L(kind[0]), ms: 5000, expires: now + MIN });
}

// ---------- 敲键盘：你打字时它跟着拍爪 ----------
let lastKey = 0;
let tapFlip = false;
function onKey() {
  const now = Date.now();
  lastKey = now;
  if (beh.idle) {
    beh.idle = 0; // 有按键就算醒着，不用等下一个 5 秒采样
    renderPet();
  }
  if (!interactOn()) return;
  if (sprites.type && sprites.type.length) {
    frameIdx++; // 有 type 立绘：每次按键换一帧
    renderPet();
  } else {
    tapFlip = !tapFlip;
    petWrap.classList.toggle('tapA', tapFlip);
    petWrap.classList.toggle('tapB', !tapFlip);
  }
}
const careIsTyping = () => interactOn() && Date.now() - lastKey < 700 && !!(sprites.type && sprites.type.length);

// ---------- 鼠标：视线（身体）微微偏向光标 ----------
function onCursor(p) {
  if (beh.idle) {
    beh.idle = 0;
    renderPet();
  }
  if (!env || !interactOn()) return;
  const v = visRect();
  const cx = env.x + (v.left + v.right) / 2;
  const cy = env.y + (v.top + v.bottom) / 2;
  const dx = p.x - cx;
  const dist = Math.hypot(dx, p.y - cy);
  // 太远或者就在身上时不歪；越靠近越明显，最多 4 度
  const lean = dist > 900 || dist < (v.right - v.left) / 2 ? 0 : Math.max(-1, Math.min(1, dx / 400)) * 4;
  sprite.style.rotate = emoji.style.rotate = lean.toFixed(1) + 'deg';
}

function watchStart() {
  window.api.onWatchFg(onForeground);
  window.api.onWatchKey(onKey);
  window.api.onWatchCursor(onCursor);
  // 专注中把这件事完成了：提前收工（不再弹“时间到”）
  window.api.onTaskCompleted((info) => {
    if (focus && info && info.id === focus.taskId && !info.nextDue) stopFocus(false);
  });
  window.api.onPetAction((a) => {
    if (a.type === 'focusStart') focusOffer();
    else if (a.type === 'focusStartTask') {
      // 从管理窗口 / 聊天窗口开始：指定了任务就做那件，'free' = 自由专注，没指定就挑最该做的
      const m = Math.min(Math.max(Math.round(+a.minutes || +settings.focusMinutes || 25), 1), 240);
      const t = a.taskId === 'free' ? null : a.taskId ? tasks.find((x) => x.id === a.taskId && !x.done) : focusCandidates()[0];
      startFocus(t || null, m);
    } else if (a.type === 'focusStop') {
      stopFocus(false);
      say('🫡', '好的，这轮先到这里～', 2500);
    }
  });
  focusReport();
  if (focusActive()) renderBadge();
}
