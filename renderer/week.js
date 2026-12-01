// 日历的「周」视图（像 Google 日历）：7 天 × 24 小时的时间网格，把这些放在一起：
//   日程 / 课程（courses）、计划好的专注块（blocks）、已经专注过的时段（focus 记录，淡色）、有截止时间的待办（小标签）
// 操作：把右边的待办拖到某个时段 = 排一个专注块；拖动专注块 / 待办标签 = 改时间；点空白处 = 新建日程 / 待办 / 专注块。
// 依赖：manager.js（$、el、tasks、courses、settings、focusLog、openFocus、startEdit、setView、fmtMins、hmOf、dayKey、pad2）、
//       timetable.js（openCourseForm、tint）、course.js、i18n.js（t）
let calMode = localStorage.getItem('cal.mode') === 'month' ? 'month' : 'week';
let wkStart = mondayOf(new Date());
let blocks = [];
const WK_HOUR = 48; // 每小时的高度
const SNAP = 15; // 拖放 / 点击按 15 分钟对齐

window.api.blocksGet().then((b) => {
  blocks = b || [];
  if (view === 'cal' && calMode === 'week') renderWeek();
});
window.api.onBlocks((b) => {
  blocks = b || [];
  if (view === 'cal' && calMode === 'week') renderWeek();
});

const isoLocal = (d) => `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const minOfDay = (d) => d.getHours() * 60 + d.getMinutes();

// 同一天里时间重叠的东西并排显示
function wkLanes(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [];
  let end = -1;
  const flush = () => {
    const n = Math.max(...cluster.map((x) => x.lane)) + 1;
    cluster.forEach((x) => (x.lanes = n));
    cluster = [];
    end = -1;
  };
  for (const it of items) {
    if (cluster.length && it.s >= end) flush();
    const used = cluster.filter((x) => x.e > it.s).map((x) => x.lane);
    let lane = 0;
    while (used.includes(lane)) lane++;
    it.lane = lane;
    cluster.push(it);
    end = Math.max(end, it.e);
  }
  if (cluster.length) flush();
  return items;
}

function setCalMode(m) {
  calMode = m;
  localStorage.setItem('cal.mode', m);
  $('calModeMonth').classList.toggle('on', m === 'month');
  $('calModeWeek').classList.toggle('on', m === 'week');
  $('monthWrap').hidden = m !== 'month';
  $('weekWrap').hidden = m !== 'week';
  if (m === 'week') renderWeek();
  else renderCalendar();
}

let wkScrolled = false;
function renderWeek() {
  closeWkPop();
  const days = [...Array(7)].map((_, i) => new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + i));
  const f = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  $('wkTitle').textContent = `${days[0].getFullYear()} · ${f(days[0])} – ${f(days[6])}`;
  const today = dayKey(new Date());
  const head = $('wkHead');
  head.replaceChildren(el('div', 'wk-corner'));
  days.forEach((d, i) => {
    const h = el('div', 'wk-dh' + (dayKey(d) === today ? ' today' : ''));
    h.append(el('span', '', t('days')[i]), el('b', '', String(d.getDate())));
    head.append(h);
  });
  const body = $('wkBody');
  body.replaceChildren();
  const axis = el('div', 'wk-axis');
  for (let h = 1; h < 24; h++) {
    const l = el('div', 'wk-hl', pad2(h) + ':00');
    l.style.top = h * WK_HOUR + 'px';
    axis.append(l);
  }
  body.append(axis);
  const pending = tasks.filter((x) => !x.done);
  days.forEach((d) => {
    const key = dayKey(d);
    const col = el('div', 'wk-col' + (key === today ? ' today' : ''));
    col.dataset.day = key;
    col.style.height = 24 * WK_HOUR + 'px';
    const items = [];
    if (calShowCourses) for (const c of coursesOnDate(courses, key)) items.push({ kind: 'ev', s: hm2min(c.start), e: hm2min(c.end), c });
    for (const b of blocks.filter((b) => b.start.slice(0, 10) === key)) {
      const s = hm2min(b.start.slice(11, 16));
      items.push({ kind: 'blk', s, e: Math.min(s + b.minutes, 1440), b });
    }
    for (const fl of focusLog.filter((x) => dayKey(new Date(x.start)) === key)) {
      const s = minOfDay(new Date(fl.start));
      items.push({ kind: 'done', s, e: Math.min(s + Math.max(fl.minutes, 15), 1440), fl });
    }
    for (const it of wkLanes(items)) col.append(wkItem(it));
    // 有截止时间的待办：截止时刻的小标签（不占并排位置）
    for (const tk of pending.filter((x) => x.due && x.due.slice(0, 10) === key)) col.append(wkTaskPill(tk));
    if (key === today) {
      const now = el('div', 'wk-now');
      now.style.top = (minOfDay(new Date()) / 60) * WK_HOUR + 'px';
      col.append(now);
    }
    col.onclick = (e) => {
      if (e.target !== col) return;
      e.stopPropagation(); // 不然冒泡到 document 会把刚打开的弹窗关掉
      openWkPop(col, slotAt(col, e.clientY));
    };
    col.ondragover = (e) => {
      if (![...e.dataTransfer.types].some((x) => x.startsWith('text/wk-'))) return;
      e.preventDefault();
      showDropGhost(col, slotAt(col, e.clientY));
    };
    col.ondragleave = (e) => {
      if (!col.contains(e.relatedTarget)) hideDropGhost();
    };
    col.ondrop = (e) => {
      e.preventDefault();
      hideDropGhost();
      onWkDrop(e, key, slotAt(col, e.clientY));
    };
    body.append(col);
  });
  renderWkSide();
  // 第一次打开：滚到“现在前一小时”（或早上 8 点）
  if (!wkScrolled) {
    wkScrolled = true;
    const h = dayKey(new Date()) >= dayKey(days[0]) && dayKey(new Date()) <= dayKey(days[6]) ? Math.max(new Date().getHours() - 1, 0) : 8;
    $('wkScroll').scrollTop = h * WK_HOUR;
  }
}
function slotAt(col, clientY) {
  const r = col.getBoundingClientRect();
  const m = Math.round((((clientY - r.top) / WK_HOUR) * 60) / SNAP) * SNAP;
  return Math.min(Math.max(m, 0), 1440 - SNAP);
}
const hmStr = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

function wkItem(it) {
  const b = el('div', 'wk-item ' + it.kind);
  b.style.top = (it.s / 60) * WK_HOUR + 'px';
  const h = Math.max(((it.e - it.s) / 60) * WK_HOUR - 2, 18);
  b.style.height = h + 'px';
  b.style.left = `calc(${(it.lane / it.lanes) * 100}% + 2px)`;
  b.style.width = `calc(${100 / it.lanes}% - 4px)`;
  if (h < 34) b.classList.add('short');
  if (it.kind === 'ev') {
    const color = courseColor(it.c.name);
    b.style.borderLeftColor = color;
    b.style.background = tint(color);
    b.append(el('div', 'w-name', it.c.name), el('div', 'w-sub', `${it.c.start}–${it.c.end}` + (courseWhere(it.c).length ? ' · ' + courseWhere(it.c)[0].slice(2) : '')));
    b.title = [it.c.name, `${it.c.start}–${it.c.end}`, it.c.teacher, ...courseWhere(it.c)].filter(Boolean).join('\n');
    b.onclick = (e) => {
      e.stopPropagation();
      setView('tt');
      openCourseForm(it.c);
    };
  } else if (it.kind === 'blk') {
    const tk = it.b.taskId && tasks.find((x) => x.id === it.b.taskId);
    const title = tk ? taskTitle(tk) : it.b.title || t('wk.free');
    b.append(el('div', 'w-name', t('wk.focusLabel', { title })), el('div', 'w-sub', `${hmStr(it.s)}–${hmStr(it.e)} · ${t('wk.mins', { n: it.b.minutes })}`));
    if (tk && tk.done) b.classList.add('gone');
    b.draggable = true;
    b.ondragstart = (e) => {
      e.dataTransfer.setData('text/wk-block', it.b.id);
      e.dataTransfer.effectAllowed = 'move';
    };
    b.onclick = (e) => {
      e.stopPropagation();
      openBlockMenu(b, it.b, tk);
    };
  } else {
    b.append(el('div', 'w-name', t('wk.doneLabel', { n: it.fl.minutes })), el('div', 'w-sub', it.fl.title));
    b.title = `${it.fl.title}\n${hmStr(it.s)} · ${fmtMins(it.fl.minutes)}${it.fl.caught ? ' · 摸鱼被抓 ' + it.fl.caught + ' 次' : ''}`;
    b.onclick = (e) => e.stopPropagation();
  }
  return b;
}
function wkTaskPill(tk) {
  const p = el('div', 'wk-pill p' + tk.priority, '📌 ' + taskTitle(tk));
  p.style.top = (minOfDay(new Date(tk.due)) / 60) * WK_HOUR + 'px';
  p.title = taskTitle(tk) + '\n' + fmtDue(tk.due);
  p.draggable = true;
  p.ondragstart = (e) => {
    e.dataTransfer.setData('text/wk-due', tk.id);
    e.dataTransfer.effectAllowed = 'move';
  };
  p.onclick = (e) => {
    e.stopPropagation();
    setView('list');
    startEdit(tk);
  };
  return p;
}

// ---------- 拖放 ----------
let ghost = null;
function showDropGhost(col, m) {
  if (!ghost) ghost = el('div', 'wk-ghost');
  if (ghost.parentNode !== col) col.append(ghost);
  ghost.style.top = (m / 60) * WK_HOUR + 'px';
  ghost.style.height = ((+settings.focusMinutes || 25) / 60) * WK_HOUR + 'px';
  ghost.textContent = hmStr(m);
}
const hideDropGhost = () => ghost && ghost.remove();
async function onWkDrop(e, key, m) {
  const start = `${key}T${hmStr(m)}`;
  const taskId = e.dataTransfer.getData('text/wk-task');
  const blockId = e.dataTransfer.getData('text/wk-block');
  const dueId = e.dataTransfer.getData('text/wk-due');
  if (taskId) {
    const tk = tasks.find((x) => x.id === taskId);
    await window.api.blocksAdd({ taskId, title: tk ? taskTitle(tk) : '', start, minutes: +settings.focusMinutes || 25 });
  } else if (blockId) await window.api.blocksUpdate(blockId, { start });
  else if (dueId) await window.api.updateTask(dueId, { due: start });
}

// ---------- 右边：可以拖进日历的待办 ----------
function renderWkSide() {
  const box = $('wkTasks');
  box.replaceChildren();
  const pend = tasks.filter((x) => !x.done);
  if (!pend.length) box.append(el('div', 'hint', t('wk.noTasks')));
  for (const tk of pend) {
    const c = el('div', 'wk-chip p' + tk.priority);
    c.append(el('span', 'bar'), el('span', 'nm', taskTitle(tk)));
    if (tk.due) c.append(el('small', '', fmtDue(tk.due)));
    c.draggable = true;
    c.ondragstart = (e) => {
      e.dataTransfer.setData('text/wk-task', tk.id);
      e.dataTransfer.effectAllowed = 'copy';
    };
    box.append(c);
  }
}

// ---------- 点空白处：新建 ----------
let wkPop = null;
function closeWkPop() {
  if (wkPop) wkPop.remove();
  wkPop = null;
}
function placePop(pop, anchor) {
  const wrap = $('weekWrap').getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  $('weekWrap').append(pop);
  const w = pop.offsetWidth;
  let x = r.left - wrap.left + (anchor.classList.contains('wk-col') ? 4 : r.width + 6);
  if (x + w > wrap.width) x = r.left - wrap.left - w - 6;
  pop.style.left = Math.max(0, x) + 'px';
  // 别超出窗口底部
  const maxTop = window.innerHeight - wrap.top - pop.offsetHeight - 12;
  pop.style.top = Math.max(0, Math.min(r.top - wrap.top, maxTop)) + 'px';
}
function openWkPop(col, m) {
  closeWkPop();
  const key = col.dataset.day;
  const d = keyToDate(key);
  const pop = el('div', 'wk-pop');
  pop.onclick = (e) => e.stopPropagation();
  pop.append(el('div', 'wk-pop-h', t('wk.newAt', { day: `${d.getMonth() + 1}/${d.getDate()} ${t('days')[isoWeekday(d) - 1]}`, time: hmStr(m) })));
  const inp = el('input');
  inp.placeholder = t('wk.newPh');
  const dur = el('select');
  for (const n of [15, 30, 45, 60, 90, 120]) {
    const o = el('option', '', t('wk.mins', { n }));
    o.value = n;
    dur.append(o);
  }
  dur.value = '60';
  const row = el('div', 'wk-pop-row');
  row.append(el('span', '', t('wk.dur')), dur);
  const acts = el('div', 'wk-pop-acts');
  const need = () => {
    const v = inp.value.trim();
    if (!v) {
      inp.placeholder = t('wk.needTitle');
      inp.focus();
    }
    return v;
  };
  const mk = (label, fn, cls) => {
    const b = el('button', cls || '', label);
    b.onclick = fn;
    acts.append(b);
  };
  mk(t('wk.asEvent'), async () => {
    const name = need();
    if (!name) return;
    // 单次日程：开始和结束日期都是这一天
    await window.api.addCourses([{ name, weekday: isoWeekday(d), start: hmStr(m), end: hmStr(Math.min(m + +dur.value, 1439)), from: key, until: key, mode: 'offline' }]);
    closeWkPop();
  }, 'primary');
  mk(t('wk.asTask'), async () => {
    const title = need();
    if (!title) return;
    await window.api.addTask({ title, priority: 2, due: `${key}T${hmStr(m)}` });
    closeWkPop();
  });
  mk(t('wk.asBlock'), async () => {
    await window.api.blocksAdd({ taskId: null, title: inp.value.trim(), start: `${key}T${hmStr(m)}`, minutes: +dur.value });
    closeWkPop();
  });
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') acts.firstChild.click();
    if (e.key === 'Escape') closeWkPop();
  };
  pop.append(inp, row, acts);
  wkPop = pop;
  // 定位到点击的时刻旁边
  const anchor = el('div', 'wk-anchor');
  anchor.style.top = (m / 60) * WK_HOUR + 'px';
  col.append(anchor);
  placePop(pop, anchor);
  anchor.remove();
  inp.focus();
}
function openBlockMenu(node, b, tk) {
  closeWkPop();
  const pop = el('div', 'wk-pop small');
  pop.onclick = (e) => e.stopPropagation();
  pop.append(el('div', 'wk-pop-h', t('wk.focusLabel', { title: tk ? taskTitle(tk) : b.title || t('wk.free') })));
  const acts = el('div', 'wk-pop-acts');
  const go = el('button', 'primary', t('wk.blockStart'));
  go.onclick = () => {
    closeWkPop();
    if (tk) openFocus(tk);
    else window.api.focusStart('free', b.minutes);
  };
  const del = el('button', 'danger', t('wk.delete'));
  del.onclick = () => {
    closeWkPop();
    window.api.blocksDelete(b.id);
  };
  acts.append(go, del);
  pop.append(acts);
  wkPop = pop;
  placePop(pop, node);
}
document.addEventListener('click', (e) => wkPop && !wkPop.contains(e.target) && closeWkPop());

// ---------- 工具栏 ----------
$('calModeMonth').onclick = () => setCalMode('month');
$('calModeWeek').onclick = () => setCalMode('week');
$('wkPrev').onclick = () => {
  wkStart = new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() - 7);
  renderWeek();
};
$('wkNext').onclick = () => {
  wkStart = new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + 7);
  renderWeek();
};
$('wkToday').onclick = () => {
  wkStart = mondayOf(new Date());
  wkScrolled = false;
  renderWeek();
};
// 每分钟挪一下“现在”的红线
setInterval(() => view === 'cal' && calMode === 'week' && !wkPop && renderWeek(), 60000);
// 打开时按上次选的（默认周视图）
$('calModeMonth').classList.toggle('on', calMode === 'month');
$('calModeWeek').classList.toggle('on', calMode === 'week');
$('monthWrap').hidden = calMode !== 'month';
$('weekWrap').hidden = calMode !== 'week';
