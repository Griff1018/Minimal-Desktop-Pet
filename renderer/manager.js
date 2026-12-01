const $ = (id) => document.getElementById(id);
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'];

let tasks = [];
let tab = 'pending';
let editingId = null;
let draft = { links: [], images: [] }; // images: [{name, url}]

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function fmtDue(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const isOverdue = (t) => !t.done && t.due && new Date(t.due).getTime() < Date.now();
const extOf = (p) => (p.split('.').pop() || '').toLowerCase();
const baseName = (p) => p.split(/[\\/]/).pop();

// ---------- 截止时间：原生日期时间选择（日历 + 滚轮调时间，弹窗里自带“清除”） ----------
// 截止时间：原生日期选择 + 自己做的 24 小时制“时 : 分”，滚轮每次只走一格（并限速），
// 清除按钮放在同一个框里。
const due = { h: 18, m: 0 };
const pad2 = (n) => String(n).padStart(2, '0');
function showDue() {
  $('dueH').textContent = pad2(due.h);
  $('dueM').textContent = pad2(due.m);
  const has = !!$('dueDate').value;
  $('dueH').classList.toggle('dim', !has);
  $('dueM').classList.toggle('dim', !has);
}
function ensureDate() {
  if (!$('dueDate').value) {
    const d = new Date();
    $('dueDate').value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
}
const getDue = () => ($('dueDate').value ? `${$('dueDate').value}T${pad2(due.h)}:${pad2(due.m)}` : null);
function setDue(iso) {
  $('dueDate').value = iso ? iso.slice(0, 10) : '';
  due.h = iso ? +iso.slice(11, 13) : 18;
  due.m = iso ? +iso.slice(14, 16) : 0;
  showDue();
}
function bindTimeField(elm, key, max) {
  const set = (v) => {
    ensureDate();
    due[key] = v;
    showDue();
  };
  const step = (d) => set((due[key] + d + max + 1) % (max + 1));
  let last = 0;
  let buf = '';
  let timer;
  elm.addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now - last < 150) return; // 限速：触控板连发也不会飞快滚
    last = now;
    step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  elm.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') step(1);
    else if (e.key === 'ArrowDown') step(-1);
    else if (/^\d$/.test(e.key)) {
      buf = (buf + e.key).slice(-2);
      if (+buf > max) buf = e.key;
      set(+buf);
      clearTimeout(timer);
      timer = setTimeout(() => (buf = ''), 1200);
    } else return;
    e.preventDefault();
  });
  elm.addEventListener('blur', () => (buf = ''));
}
bindTimeField($('dueH'), 'h', 23);
bindTimeField($('dueM'), 'm', 59);
$('dueDate').addEventListener('change', showDue);
$('dueClear').onclick = () => setDue(null);

// ---------- 草稿（表单） ----------
function renderDraft() {
  if (draft.links.length || draft.images.length) $('formCard').classList.add('open');
  const box = $('draftChips');
  box.replaceChildren();
  draft.links.forEach((l, i) => {
    const c = el('div', 'chip');
    const s = el('span', null, '📎 ' + l.name);
    s.title = l.target;
    s.onclick = () => window.api.openTarget(l.target);
    const x = el('b', null, '×');
    x.onclick = () => {
      draft.links.splice(i, 1);
      renderDraft();
    };
    c.append(s, x);
    box.append(c);
  });
  draft.images.forEach((im, i) => {
    const c = el('div', 'imgchip');
    const img = el('img');
    img.src = im.url;
    img.onclick = () => window.api.openImage(im.name);
    const x = el('b', null, '×');
    x.onclick = () => {
      draft.images.splice(i, 1);
      renderDraft();
    };
    c.append(img, x);
    box.append(c);
  });
}
function addLink(raw) {
  const target = raw.trim().replace(/^"(.*)"$/, '$1');
  if (!target) return;
  const isUrl = /^https?:\/\//i.test(target);
  let name = isUrl ? target.replace(/^https?:\/\//i, '') : baseName(target);
  draft.links.push({ type: isUrl ? 'url' : 'file', target, name: name || target });
  renderDraft();
}
// ---------- 表单提示：缺了什么就直接说，并标红那一栏 ----------
let formMsgTimer = 0;
function showFormMsg(text, ok) {
  clearTimeout(formMsgTimer);
  $('formMsg').textContent = text;
  $('formMsg').className = 'form-msg' + (ok ? ' ok' : '');
  $('formMsg').hidden = false;
  if (ok) formMsgTimer = setTimeout(() => ($('formMsg').hidden = true), 3000);
}
function formError(text, field) {
  document.querySelectorAll('#formCard .invalid').forEach((x) => x.classList.remove('invalid'));
  showFormMsg(text, false);
  if (field) {
    field.classList.add('invalid');
    $('formCard').classList.add('open');
    (field.matches('input, textarea') ? field : field.querySelector('input'))?.focus();
  }
}
const formOk = (text) => showFormMsg(text, true);
// 改了标红的那一栏，提示就收起来
$('formCard').addEventListener('input', clearFormError);
$('formCard').addEventListener('change', clearFormError);
function clearFormError() {
  if (!document.querySelector('#formCard .invalid')) return;
  document.querySelectorAll('#formCard .invalid').forEach((x) => x.classList.remove('invalid'));
  if (!$('formMsg').classList.contains('ok')) $('formMsg').hidden = true;
}

// 窄窗口时表单平时收起（只露标题框），点进去 / 编辑 / 拖入附件时展开
$('formCard').addEventListener('focusin', () => $('formCard').classList.add('open'));
function resetForm() {
  editingId = null;
  $('formCard').classList.remove('open');
  draft = { links: [], images: [] };
  $('title').value = '';
  $('text').value = '';
  $('priority').value = '2';
  $('repeat').value = '';
  setDue(null);
  smartHint();
  $('formTitle').textContent = '添加待办';
  $('btnSubmit').textContent = '添加';
  $('btnCancel').hidden = true;
  renderDraft();
}
async function submit() {
  let title = $('title').value.trim();
  let text = $('text').value.trim();
  if (!title && text) {
    // 只写了内容：第一行当标题
    const lines = text.split('\n');
    title = lines[0].slice(0, 80);
    text = lines.slice(1).join('\n').trim();
  }
  if (!title) return formError('还差一个标题哦：写在第一行，比如“明天下午3点交报告”', $('title'));
  // 标题里写了时间（“明天下午3点交报告”）而表单没手动设：自动套用识别结果（编辑已有任务时不动）
  if (!editingId) {
    const r = smartParse();
    if (r) {
      title = r.title;
      if (!getDue() && r.due) setDue(r.due);
      if (r.priority && $('priority').value === '2') $('priority').value = String(r.priority);
      if (r.repeat && !$('repeat').value) $('repeat').value = r.repeat;
    }
  }
  const payload = {
    title,
    text,
    priority: +$('priority').value,
    due: getDue(),
    repeat: $('repeat').value || null,
    links: draft.links,
    images: draft.images.map((i) => i.name),
  };
  if (payload.repeat && !payload.due) return formError('选了重复，还差一个截止时间：第一次是什么时候？', $('dueDate').closest('.dt'));
  if (!window.api) return formError('这里只是预览，要在 EZ Pet 程序里打开管理窗口才能保存');
  const wasEditing = !!editingId;
  try {
    if (editingId) await window.api.updateTask(editingId, payload);
    else await window.api.addTask(payload);
  } catch (err) {
    return formError('没保存上：' + ((err && err.message) || err));
  }
  resetForm();
  formOk((wasEditing ? '已保存「' : '已添加「') + title + '」' + (payload.due ? ' · ' + fmtDue(payload.due) : ''));
}
function startEdit(t) {
  editingId = t.id;
  draft = { links: [...(t.links || [])], images: (t.images || []).map((name, i) => ({ name, url: t.imageUrls[i] })) };
  $('title').value = taskTitle(t);
  $('text').value = taskBody(t);
  $('priority').value = String(t.priority);
  $('repeat').value = t.repeat || '';
  setDue(t.due);
  smartHint();
  $('formTitle').textContent = '编辑待办';
  $('btnSubmit').textContent = '保存修改';
  $('btnCancel').hidden = false;
  renderDraft();
  if (view !== 'list') setView('list');
  $('formCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('title').focus();
}

// ---------- 智能识别：标题里的时间 / 重复 / 优先级 ----------
// 有识别结果且标题确实被“吃掉”了一部分时才算数（纯标题不提示）
function smartParse() {
  const raw = $('title').value.trim();
  if (!raw) return null;
  const r = parseQuick(raw);
  if (!r.due && !r.repeat && !r.priority) return null;
  return r;
}
function smartHint() {
  const box = $('smartHint');
  const r = editingId ? null : smartParse();
  box.hidden = !r;
  if (r) box.textContent = `✨ 识别到：「${r.title}」 ${r.hints.join(' · ')}（添加时自动套用，点这里立即套用）`;
}
$('title').addEventListener('input', smartHint);
$('smartHint').onclick = () => {
  const r = smartParse();
  if (!r) return;
  $('title').value = r.title;
  if (r.due) setDue(r.due);
  if (r.priority) $('priority').value = String(r.priority);
  if (r.repeat) $('repeat').value = r.repeat;
  smartHint();
};

$('btnSubmit').onclick = submit;
$('btnCancel').onclick = resetForm;
$('text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) submit();
});
$('title').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (e.ctrlKey) submit();
    else $('text').focus();
  }
});
$('btnFile').onclick = async () => {
  draft.links.push(...(await window.api.pickFiles()));
  renderDraft();
};
$('btnImg').onclick = async () => {
  draft.images.push(...(await window.api.pickImages()));
  renderDraft();
};
$('linkInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    addLink(e.target.value);
    e.target.value = '';
  }
});

// 粘贴截图 / 图片
document.addEventListener('paste', async (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  e.preventDefault();
  for (const f of files) {
    const ext = f.type.split('/')[1].replace('jpeg', 'jpg');
    draft.images.push(await window.api.saveImageBuffer(await f.arrayBuffer(), ext));
  }
  renderDraft();
});
// 拖拽文件 / 图片
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.add('drop-on');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop-on');
});
document.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('drop-on');
  for (const f of e.dataTransfer.files) {
    const p = window.api.pathForFile(f);
    if (!p) {
      // Tauri 版拿不到拖入文件的路径：图片和 .ics 直接读内容，其他文件请用「📎 文件」按钮
      const ext = extOf(f.name);
      if (ext === 'ics') showImportPreview(f.name, await f.text());
      else if (IMAGE_EXT.includes(ext)) draft.images.push(await window.api.saveImageBuffer(await f.arrayBuffer(), ext));
      else showFormMsg(`「${f.name}」请用下面的「📎 文件」按钮添加～`);
      continue;
    }
    if (extOf(p) === 'ics') {
      showImportPreview(f.name, await f.text());
      continue;
    }
    if (IMAGE_EXT.includes(extOf(p))) draft.images.push(await window.api.importImage(p));
    else draft.links.push({ type: 'file', target: p, name: baseName(p) });
  }
  renderDraft();
});

// ---------- 事项行（列表和日历下方共用） ----------
function taskRow(t) {
  const row = el('div', `task p${t.priority}` + (t.done ? ' done' : ''));
  row.append(el('div', 'bar'));
  const body = el('div', 'body');
  const ttl = el('div', 'text ttl', taskTitle(t));
  ttl.dataset.noi18n = ''; // 用户自己写的标题，不翻译
  body.append(ttl);
  if (taskBody(t)) body.append(el('div', 'sub', taskBody(t)));
  if (t.due) {
    const rep = t.repeat ? ` · 🔁 ${repeatLabel(t.repeat)}${t.doneCount ? `（已打卡 ${t.doneCount} 次）` : ''}` : '';
    body.append(el('div', 'meta' + (isOverdue(t) ? ' over' : ''), (isOverdue(t) ? '已逾期 · ' : '截止 ') + fmtDue(t.due) + rep));
  }
  const fm = focusByTask()[t.id];
  if (fm) body.append(el('div', 'meta focused', '⏱ 已专注 ' + fmtMins(fm)));
  if (t.links?.length || t.imageUrls?.length) {
    const chips = el('div', 'chips');
    for (const l of t.links || []) {
      const c = el('div', 'chip');
      const s = el('span', null, '📎 ' + l.name);
      s.title = l.target;
      s.onclick = async () => {
        const err = await window.api.openTarget(l.target);
        if (err) alert('无法打开：' + err);
      };
      c.append(s);
      c.style.paddingRight = '10px';
      chips.append(c);
    }
    (t.imageUrls || []).forEach((u, i) => {
      const c = el('div', 'imgchip');
      const img = el('img');
      img.src = u;
      img.onclick = () => window.api.openImage(t.images[i]);
      c.append(img);
      chips.append(c);
    });
    body.append(chips);
  }
  row.append(body);
  const acts = el('div', 'acts');
  const mk = (label, fn, cls) => {
    const b = el('button', cls, label);
    b.onclick = fn;
    acts.append(b);
  };
  if (t.done) {
    mk('恢复', () => window.api.updateTask(t.id, { done: false }));
  } else {
    mk('▶ 专注', () => openFocus(t), 'focus-btn');
    mk('完成', () => window.api.completeTask(t.id));
    mk('编辑', () => startEdit(t));
  }
  mk('删除', () => window.api.deleteTask(t.id), 'danger');
  row.append(acts);
  return row;
}

// ---------- 列表 ----------
// 待办的筛选：全部 / 今天 / 逾期 / 高优先级 / 重复
let listFilter = 'all';
const LIST_FILTERS = [
  ['all', '全部', () => true],
  ['today', '今天', (t) => t.due && t.due.slice(0, 10) <= dayKey(new Date())],
  ['over', '逾期', isOverdue],
  ['high', '高优先级', (t) => t.priority === 3],
  ['repeat', '重复', (t) => !!t.repeat],
];
function renderList() {
  const list = $('list');
  list.replaceChildren();
  const showDone = tab === 'done';
  let items = tasks.filter((t) => t.done === showDone);
  $('btnClear').hidden = !(showDone && items.length);
  const fbox = $('listFilter');
  fbox.hidden = showDone || !items.length;
  if (!showDone) {
    fbox.replaceChildren(
      ...LIST_FILTERS.map(([id, name, fn]) => {
        const n = items.filter(fn).length;
        const b = el('button', listFilter === id ? 'on' : '', T(name));
        b.append(el('i', '', String(n)));
        b.hidden = id !== 'all' && !n && listFilter !== id;
        b.onclick = () => {
          listFilter = id;
          renderList();
        };
        return b;
      }),
    );
    items = items.filter(LIST_FILTERS.find((f) => f[0] === listFilter)[2]);
  }
  if (!items.length) {
    list.append(el('div', 'empty', showDone ? '还没有完成的事项' : '没有待办事项 🎉'));
    return;
  }
  for (const t of items) list.append(taskRow(t));
}

// ---------- 专注：任务上一键开始、按日程建议时长、列表上方的状态条和统计 ----------
let focusNow = { active: false };
let focusLog = [];
const fmtMins = (m) => (m >= 60 ? `${Math.floor(m / 60)}小时${m % 60 ? (m % 60) + '分' : ''}` : `${m}分钟`);
const hmOf = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
function focusByTask() {
  const map = {};
  for (const f of focusLog) if (f.taskId) map[f.taskId] = (map[f.taskId] || 0) + (f.minutes || 0);
  return map;
}
// 某天的专注分钟数（按开始时间算在哪天）
const focusOnDay = (key) => focusLog.filter((f) => dayKey(new Date(f.start)) === key).reduce((n, f) => n + (f.minutes || 0), 0);
function renderFocusStrip() {
  const box = $('focusStrip');
  box.replaceChildren();
  box.classList.toggle('on', !!focusNow.active);
  if (focusNow.active) {
    const left = Math.max(0, focusNow.until - Date.now());
    const main = el('div', 'fs-main');
    main.append(el('b', '', `🧐 正在专注「${focusNow.title}」`), el('small', '', `${hmOf(new Date(focusNow.start))} 开始 · 到 ${hmOf(new Date(focusNow.until))} 结束 · 宠物在帮你盯着`));
    const clock = el('div', 'fs-clock', `${pad2(Math.floor(left / 60000))}:${pad2(Math.floor((left % 60000) / 1000))}`);
    const stop = el('button', '', '结束');
    stop.onclick = () => window.api.focusStop();
    box.append(main, clock, stop);
    return;
  }
  const today = dayKey(new Date());
  const mon = mondayOf(new Date());
  const week = [...Array(7)].map((_, i) => dayKey(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)));
  const mins = week.map(focusOnDay);
  const total = mins.reduce((a, b) => a + b, 0);
  const caught = focusLog.filter((f) => week.includes(dayKey(new Date(f.start)))).reduce((n, f) => n + (f.caught || 0), 0);
  const main = el('div', 'fs-main');
  main.append(el('b', '', `⏱ 今天专注 ${fmtMins(focusOnDay(today))}`), el('small', '', `本周 ${fmtMins(total)}` + (caught ? ` · 摸鱼被抓 ${caught} 次` : '') + ' · 在任务上点「▶ 专注」就能开工'));
  const chart = el('div', 'fs-week');
  const max = Math.max(60, ...mins);
  week.forEach((k, i) => {
    const col = el('div', k === today ? 'today' : '');
    const bar = el('i');
    bar.style.height = Math.round((mins[i] / max) * 28) + 'px';
    col.title = `${'一二三四五六日'[i]}：${fmtMins(mins[i])}`;
    col.append(bar, document.createTextNode('一二三四五六日'[i]));
    chart.append(col);
  });
  const go = el('button', 'primary', '▶ 开始专注');
  go.onclick = () => openFocus(null);
  box.append(main, chart, go);
}
setInterval(() => focusNow.active && view === 'list' && renderFocusStrip(), 1000);
window.api.onFocus((f) => {
  focusNow = f || { active: false };
  renderFocusStrip();
});
window.api.onFocusLog((l) => {
  focusLog = l || [];
  if (view === 'list') renderList();
  if (view === 'cal' && calMode === 'week') renderWeek();
  renderFocusStrip();
});
Promise.all([window.api.focusGet(), window.api.focusLogGet()]).then(([f, l]) => {
  focusNow = f || { active: false };
  focusLog = l || [];
  renderFocusStrip();
  if (view === 'list') renderList();
});

// 专注弹窗：时间轴（现在 → 接下来几小时）上画出日程、截止时间和这次专注的时段，按下一个日程自动建议时长
let fmTask = null;
let fmMinutes = 25;
function scheduleAround(fromMs, toMs) {
  // 今天和明天的日程（课程表 / 日程表），转成时间段
  const out = [];
  for (let i = 0; i < 2; i++) {
    const d = new Date(fromMs);
    d.setDate(d.getDate() + i);
    const key = dayKey(d);
    for (const c of coursesOnDate(courses, key)) {
      const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const a = base + hm2min(c.start) * 60000;
      const b = base + hm2min(c.end) * 60000;
      if (b > fromMs && a < toMs) out.push({ name: c.name, a, b });
    }
  }
  return out.sort((x, y) => x.a - y.a);
}
function suggestMinutes(t) {
  const now = Date.now();
  let m = +settings.focusMinutes || 25;
  const next = scheduleAround(now, now + 6 * 3600000).find((e) => e.a > now);
  if (next) {
    const gap = Math.floor((next.a - now) / 60000) - 5; // 留 5 分钟准备
    if (gap < m) m = Math.max(5, Math.floor(gap / 5) * 5);
  }
  return Math.min(Math.max(m, 5), 180);
}
function openFocus(t) {
  fmTask = t;
  fmMinutes = suggestMinutes(t);
  $('fmTask').replaceChildren(document.createTextNode(t ? taskTitle(t) : '让宠物挑现在最该做的一件'));
  if (t && t.due) $('fmTask').append(el('small', '', (isOverdue(t) ? '已逾期 · ' : '截止 ') + fmtDue(t.due)));
  if (focusNow.active) $('fmTask').append(el('small', '', `正在专注「${focusNow.title}」，开始后会换成这件`));
  $('fmPresets').replaceChildren(
    ...[15, 25, 45, 60, 90].map((m) => {
      const b = el('button', '', m + ' 分');
      b.dataset.m = m;
      b.onclick = () => setFocusMinutes(m);
      return b;
    }),
  );
  setFocusMinutes(fmMinutes);
  $('focusModal').hidden = false;
}
function setFocusMinutes(m) {
  fmMinutes = m;
  $('fmRange').value = m;
  $('fmMins').textContent = m;
  const now = Date.now();
  const end = now + m * 60000;
  $('fmEnd').textContent = hmOf(new Date(end));
  document.querySelectorAll('#fmPresets button').forEach((b) => b.classList.toggle('on', +b.dataset.m === m));
  // 时间轴
  const span = Math.min(Math.max(120, m + 60), 300) * 60000;
  const to = now + span;
  const pos = (ms) => ((Math.min(Math.max(ms, now), to) - now) / span) * 100;
  const line = $('fmLine');
  line.replaceChildren();
  const evs = scheduleAround(now, to);
  let clash = null;
  for (const e of evs) {
    const b = el('div', 'blk ev', `${hmOf(new Date(e.a))} ${e.name}`);
    b.style.left = pos(e.a) + '%';
    b.style.width = Math.max(pos(e.b) - pos(e.a), 1) + '%';
    b.title = `${hmOf(new Date(e.a))}–${hmOf(new Date(e.b))} ${e.name}`;
    line.append(b);
    if (!clash && e.a < end && e.b > now) clash = e;
  }
  const me = el('div', 'blk me' + (clash ? ' clash' : ''), '专注');
  me.style.left = '0%';
  me.style.width = pos(end) + '%';
  line.append(me);
  if (fmTask && fmTask.due) {
    const dm = new Date(fmTask.due).getTime();
    if (dm > now && dm < to) {
      const d = el('div', 'due');
      d.style.left = pos(dm) + '%';
      d.append(el('span', '', '截止'));
      line.append(d);
    }
  }
  for (let t = Math.ceil(now / 3600000) * 3600000; t < to; t += 3600000) {
    const tk = el('div', 'tick', hmOf(new Date(t)));
    tk.style.left = pos(t) + '%';
    line.append(tk);
  }
  // 说明：撞日程了 / 下一个日程还有多久
  const note = $('fmNote');
  const next = evs.find((e) => e.a > now);
  note.classList.toggle('warn', !!clash);
  if (clash) note.textContent = clash.a <= now ? `现在正是「${clash.name}」的时间哦，确定要专注吗？` : `会和 ${hmOf(new Date(clash.a))} 的「${clash.name}」撞上，建议专注到 ${hmOf(new Date(clash.a - 5 * 60000))} 前`;
  else if (next) note.textContent = `${hmOf(new Date(next.a))} 有「${next.name}」，专注完还有 ${fmtMins(Math.round((next.a - end) / 60000))} 空档`;
  else note.textContent = '接下来没有别的日程，可以安心专注～';
}
$('fmRange').oninput = (e) => setFocusMinutes(+e.target.value);
const closeFocus = () => ($('focusModal').hidden = true);
$('fmClose').onclick = closeFocus;
$('fmCancel').onclick = closeFocus;
$('fmGo').onclick = () => {
  window.api.focusStart(fmTask ? fmTask.id : null, fmMinutes);
  closeFocus();
};
$('btnClear').onclick = () => confirm('确定清空所有已完成事项？') && window.api.clearDone();

// ---------- 日历视图 ----------
let view = 'list';
let calMonth = new Date();
calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
let calShowDone = false;
let calShowCourses = true;
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
let selDay = dayKey(new Date());

function renderCalendar() {
  const y = calMonth.getFullYear();
  const m = calMonth.getMonth();
  $('calTitle').textContent = `${y} 年 ${m + 1} 月`;
  const byDay = new Map();
  for (const t of tasks) {
    if (!t.due || (t.done && !calShowDone)) continue;
    const k = t.due.slice(0, 10);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(t);
  }
  for (const arr of byDay.values()) arr.sort((a, b) => a.due.localeCompare(b.due) || b.priority - a.priority);

  const todayKey = dayKey(new Date());
  const start = new Date(y, m, 1 - ((new Date(y, m, 1).getDay() + 6) % 7)); // 周一为一周之首
  const grid = $('calGrid');
  grid.replaceChildren();
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = dayKey(d);
    const list = byDay.get(k) || [];
    const cell = el('div', 'cal-cell' + (d.getMonth() !== m ? ' other' : '') + (k === todayKey ? ' today' : '') +
      (k === selDay ? ' sel' : '') + (list.some(isOverdue) ? ' hasover' : ''));
    cell.append(el('div', 'dn', String(d.getDate())));
    const cs = calShowCourses ? coursesOnDate(courses, k) : [];
    const maxT = cs.length ? 2 : 3;
    for (const t of list.slice(0, maxT)) {
      const c = el('div', `cchip p${t.priority}` + (t.done ? ' done' : ''), `${t.due.slice(11, 16)} ${taskTitle(t)}`);
      c.title = taskTitle(t);
      c.draggable = true;
      c.ondragstart = (e) => {
        e.dataTransfer.setData('text/x-task-id', t.id);
        e.dataTransfer.effectAllowed = 'move';
      };
      cell.append(c);
    }
    for (const c of cs.slice(0, 2)) {
      const chip = el('div', 'cchip course', `${c.start} ${c.name}`);
      chip.style.borderColor = courseColor(c.name);
      chip.style.background = `color-mix(in srgb, ${courseColor(c.name)} 16%, var(--tint-base))`;
      chip.title = `${c.name}  ${c.start}–${c.end}  ${MODE_LABEL[c.mode]}  ${courseWhere(c).join('  ')}`;
      cell.append(chip);
    }
    const hiddenCount = Math.max(0, list.length - maxT) + Math.max(0, cs.length - 2);
    if (hiddenCount) cell.append(el('div', 'more', `+${hiddenCount} 项`));
    cell.onclick = () => {
      selDay = k;
      if (d.getMonth() !== m) calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      renderCalendar();
    };
    // 把事项条拖到别的日期：改截止日，保留原来的时间
    cell.ondragover = (e) => {
      if (![...e.dataTransfer.types].includes('text/x-task-id')) return;
      e.preventDefault();
      cell.classList.add('dragover');
    };
    cell.ondragleave = () => cell.classList.remove('dragover');
    cell.ondrop = (e) => {
      const id = e.dataTransfer.getData('text/x-task-id');
      cell.classList.remove('dragover');
      if (!id) return;
      e.preventDefault();
      const t = tasks.find((x) => x.id === id);
      if (t && t.due) window.api.updateTask(id, { due: k + t.due.slice(10) });
    };
    grid.append(cell);
  }

  // 选中那天的事项
  const [yy, mm, dd] = selDay.split('-').map(Number);
  const items = byDay.get(selDay) || [];
  const panel = $('dayPanel');
  panel.replaceChildren();
  const head = el('div', 'day-head');
  head.append(el('div', 'day-title', `${mm} 月 ${dd} 日 周${'日一二三四五六'[new Date(yy, mm - 1, dd).getDay()]} · ${items.length} 项`));
  const add = el('button', 'primary', '＋ 在这天添加');
  add.onclick = () => {
    setDue(`${selDay}T18:00`);
    $('title').focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  head.append(add);
  panel.append(head);
  const dayCourses = calShowCourses ? coursesOnDate(courses, selDay) : [];
  if (dayCourses.length) {
    panel.append(el('div', 'day-sub', T('🎓 课程 · {n} 节', { n: dayCourses.length })));
    for (const c of dayCourses) panel.append(courseCard(c));
    panel.append(el('div', 'day-sub', `📝 待办 · ${items.length} 项`));
  }
  if (!items.length) panel.append(el('div', 'empty', dayCourses.length ? '这天没有待办事项' : '这一天没有事项'));
  for (const t of items) panel.append(taskRow(t));

  // 没设截止日期的事项
  const noDue = tasks.filter((t) => !t.due && (calShowDone || !t.done));
  const box = $('noDue');
  box.replaceChildren();
  box.hidden = !noDue.length;
  if (noDue.length) {
    box.append(el('div', 'day-title', `未设截止日期 · ${noDue.length} 项`));
    for (const t of noDue) box.append(taskRow(t));
  }
}
const moveMonth = (n) => {
  calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1);
  renderCalendar();
};
$('calPrev').onclick = () => moveMonth(-1);
$('calNext').onclick = () => moveMonth(1);
$('calToday').onclick = () => {
  const n = new Date();
  calMonth = new Date(n.getFullYear(), n.getMonth(), 1);
  selDay = dayKey(n);
  renderCalendar();
};
$('calShowCourses').onchange = (e) => {
  calShowCourses = e.target.checked;
  renderCalendar();
};
$('calShowDone').onchange = (e) => {
  calShowDone = e.target.checked;
  renderCalendar();
};
// ---------- 左侧栏：视图切换、计数、标题栏 ----------
const VIEWS = { list: 'listView', cal: 'calView', tt: 'ttView', me: 'meView', set: 'setView' };
const VIEW_TITLE = { cal: '日历', tt: '课程表', me: '我的专属秘书', set: '设置' };
function syncChrome() {
  const pending = tasks.filter((t) => !t.done);
  const over = pending.filter(isOverdue).length;
  $('cntPending').textContent = pending.length || '';
  $('cntPending').className = 'count' + (over ? ' warn' : '');
  document.querySelectorAll('.nav-row').forEach((x) => (x.title = x.querySelector('.lbl').textContent));
  $('cntDone').textContent = tasks.length - pending.length || '';
  document.querySelectorAll('.nav-row').forEach((x) =>
    x.classList.toggle('on', x.dataset.view === view && (!x.dataset.tab || x.dataset.tab === tab)));
  $('viewTitle').textContent = view === 'list' ? (tab === 'done' ? '已完成' : '待办') : T(VIEW_TITLE[view]);
  let sub = '';
  if (view === 'list' && tab !== 'done') {
    const today = pending.filter((t) => t.due && t.due.slice(0, 10) === dayKey(new Date()) && !isOverdue(t)).length;
    sub = pending.length ? [T('{n} 项待办', { n: pending.length }), over ? T('{n} 项已逾期', { n: over }) : '', today ? T('{n} 项今天截止', { n: today }) : ''].filter(Boolean).join(' · ') : T('全部完成啦');
  }
  else if (view === 'list') sub = `${tasks.length - pending.length} 项`;
  else if (view === 'me') sub = '名字 · 立绘 · 台词 · 配色';
  else if (view === 'set') sub = setCat ? SET_CATS.find((c) => c.id === setCat).name : '选一个分类';
  $('viewSub').textContent = sub;
  if (view !== 'list') $('btnClear').hidden = true;
}
function render() {
  if (view === 'cal') typeof calMode !== 'undefined' && calMode === 'week' ? renderWeek() : renderCalendar();
  else if (view === 'tt') renderTimetable();
  else if (view === 'list') renderList();
  syncChrome();
}
function setView(v, t) {
  view = v;
  if (t) tab = t;
  for (const [k, id] of Object.entries(VIEWS)) $(id).hidden = k !== v;
  $('scroller').scrollTop = 0;
  render();
}
document.querySelectorAll('.nav-row').forEach((x) => {
  x.onclick = () => {
    if (x.dataset.view === 'set') showSetCat(''); // 点左侧「设置」回到设置首页
    setView(x.dataset.view, x.dataset.tab);
  };
});
$('btnNew').onclick = () => {
  if (tab === 'done' || view !== 'list') setView('list', 'pending');
  $('formCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('title').focus();
};

// ---------- 设置 ----------
// 每个设置项只定义一次（SET_ROWS），分类（SET_CATS）只引用键名，所以同一项可以同时出现在「常用」和它自己的分类里。
// 控件都带 data-key，改了就存；主进程广播回来的 settings 会同步到所有同键控件。
// 新加设置项：在 SET_ROWS 加一行，再放进某个分类的 rows 里。
const ON_OFF = 'toggle';
const SET_ROWS = {
  bubbleTheme: { label: '主题', type: 'select', options: [['light', '亮色'], ['dark', '暗色']] },
  lang: { label: '🌐 语言 / Language', type: 'select', options: [['zh', '中文'], ['en', 'English']] },
  userMode: { label: '👤 我是', desc: '学生：课程表、上课提醒；上班族：日程表、开会提醒', type: 'select', options: [['student', '学生'], ['work', '上班族']] },
  petHeight: { label: '宠物显示高度', desc: '像素', type: 'num', min: 80, max: 600 },
  bubblePos: { label: '对话框位置', desc: '放不下时自动换到另一侧', type: 'select', options: [['above', '优先在上方'], ['below', '优先在下方']] },
  bubbleWidth: { label: '对话框宽度', desc: '200–370，也可以拖对话框角上的按钮', type: 'num', min: 200, max: 370 },
  bubbleHeight: { label: '对话框最大高度', desc: '120–480，再多就滚动', type: 'num', min: 120, max: 480 },
  bubbleSeconds: { label: '对话框自动收起', desc: '秒，0 = 不收起', type: 'num', min: 0, max: 600 },
  dimEnabled: { label: '不悬停时变半透明', desc: '对话框和收音机', type: ON_OFF },
  cheerEnabled: { label: '打气小对话框', desc: '任务列表旁边', type: ON_OFF },
  cheerSeconds: { label: '打气话停留时间', desc: '秒，0 = 跟随任务对话框', type: 'num', min: 0, max: 600 },
  radioEnabled: { label: '🎵 音乐控制条', desc: '有音乐 / 视频在放时，宠物脚下出现一条：歌名、上一首、暂停、下一首', type: ON_OFF },
  dueLeads: { label: '任务截止前提醒', desc: '分钟，逗号分隔，如 1440,60,15；到点另有一次', type: 'text', ph: '60,15' },
  nagMinutes: { label: '😤 死缠烂打', desc: '重要提醒没处理，每隔几分钟再催，0 = 不催', type: 'num', min: 0, max: 240 },
  overdueNagMinutes: { label: '逾期事项多久催一次', desc: '分钟，0 = 不催', type: 'num', min: 0, max: 600 },
  courseLead: { label: '上课前提醒', desc: '分钟，0 = 关闭', type: 'num', min: 0, max: 600 },
  reminderSeconds: { label: '提醒停留时间', desc: '秒，0 = 点了才消失', type: 'num', min: 0, max: 600 },
  nativeNotify: { label: 'Windows 系统通知', desc: '截止、上课', type: 'select', options: [['hidden', '宠物隐藏时才发'], ['always', '总是同时发'], ['off', '不发']] },
  awayMinutes: { label: '多久没动算“离开”', desc: '分钟；离开时提醒先攒着，回来再说', type: 'num', min: 1, max: 120 },
  bedtime: { label: '🌙 劝睡时间', desc: '过了几点还在用电脑就劝你睡觉（清空 = 关闭）', type: 'time' },
  eyeMinutes: { label: '👀 护眼提醒间隔', desc: '连续用电脑多少分钟，0 = 关闭', type: 'num', min: 0, max: 600 },
  waterMinutes: { label: '💧 喝水提醒间隔', desc: '分钟，0 = 关闭', type: 'num', min: 0, max: 600 },
  moveMinutes: { label: '🚶 起来走动', desc: '连续用电脑多少分钟，0 = 关闭', type: 'num', min: 0, max: 600 },
  forceBreak: { label: '🔒 强制休息', desc: '到点时铺满屏幕倒计时，按住 Shift 5 秒才能提前解锁', type: ON_OFF },
  breakSeconds: { label: '强制休息时长', desc: '秒（10–1800）', type: 'num', min: 10, max: 1800 },
  focusMinutes: { label: '每轮专注', desc: '分钟', type: 'num', min: 1, max: 240 },
  slackList: { label: '摸鱼名单', desc: '专注时前台窗口标题 / 程序名里出现这些词就算摸鱼（逗号分隔）', type: 'text', wide: true },
  chatterEnabled: { label: '💬 闲聊', desc: '自言自语、欢迎回来、点评正在听的歌', type: ON_OFF },
  interactEnabled: { label: '💕 互动', desc: '摸头、晃晕、投喂、跟着音乐晃', type: ON_OFF },
  typingReact: { label: '打字时跟着拍爪', desc: '只知道“有按键”，不记录按了什么', type: ON_OFF },
  watchApps: { label: '对你在用的软件说一句', desc: '只读窗口标题，不截屏', type: ON_OFF },
  quickAddKey: { label: '聊天窗口', desc: '如 Ctrl+Alt+Space，清空 = 不用', type: 'text', hk: true },
  toggleKey: { label: '显示 / 收起任务对话框', type: 'text', hk: true },
  clipKey: { label: '剪贴板 → 任务', desc: '复制群通知后按一下', type: 'text', hk: true },
  aiProvider: { label: '拆成多条任务', desc: '速记框里按 Tab', type: 'select', options: [['off', '关闭（只用内置识别）'], ['ollama', '本机 Ollama'], ['api', '在线 API（预留）', true]] },
  aiModel: { label: '模型', desc: '留空 = 默认 qwen2.5:3b', type: 'text', ph: '默认' },
  lowPower: { label: '省电模式', desc: '软件渲染，CPU 更低（重启生效；显示异常时可关闭）', type: ON_OFF },
};
const SETTING_KEYS = Object.keys(SET_ROWS);
const onOff = (v) => (v === true || v === 'true' ? ' 开' : ' 关');
const SET_CATS = [
  { id: 'common', icon: '⭐', name: '常用', about: '最常调的几项，在各自的分类里也能找到',
    sum: (s) => `${s.bubbleTheme === 'dark' ? '暗色' : '亮色'} · 截止前 ${s.dueLeads || '—'} 分 · 护眼 ${s.eyeMinutes} 分`,
    sections: [
      { title: '我', rows: ['userMode', 'lang'] },
      { title: '外观', rows: ['bubbleTheme', 'petHeight'] },
      { title: '提醒', rows: ['dueLeads', 'eyeMinutes', 'waterMinutes', 'forceBreak'] },
      { title: '聊天', rows: ['quickAddKey'] },
    ] },
  { id: 'remind', icon: '⏰', name: '提醒', about: '截止、上课、逾期什么时候提醒，怎么提醒',
    sum: (s) => T('截止前 {a} 分 · 上课前 {b} 分 · 死缠烂打 {c}', { a: s.dueLeads || '—', b: s.courseLead, c: s.nagMinutes ? s.nagMinutes + ' 分' : '关' }),
    sections: [
      { title: '任务', rows: ['dueLeads', 'nagMinutes', 'overdueNagMinutes'] },
      { title: '课程', rows: ['courseLead'] },
      { title: '怎么提醒', rows: ['reminderSeconds', 'nativeNotify'] },
      { title: '离开与作息', rows: ['awayMinutes', 'bedtime'] },
    ] },
  { id: 'health', icon: '💧', name: '健康', about: '护眼、喝水、走动，和强制休息',
    sum: (s) => `护眼 ${s.eyeMinutes} · 喝水 ${s.waterMinutes} · 走动 ${s.moveMinutes} 分` + (s.forceBreak === true ? ' · 强制休息' : ''),
    sections: [
      { title: '多久提醒一次', rows: ['eyeMinutes', 'waterMinutes', 'moveMinutes'] },
      { title: '强制休息', rows: ['forceBreak', 'breakSeconds'],
        extra: '<div class="note">想换壁纸：把 <code>break.png</code>（或 .jpg）放进当前秘书的文件夹。<span class="cz" title="角色文件夹 / break.png">自定义</span></div><div class="btns"><button id="breakTest">🧪 试一下（10 秒）</button></div>' },
    ] },
  { id: 'focus', icon: '🚀', name: '专注与陪伴', about: '一键开工、抓摸鱼，以及宠物平时怎么陪你',
    sum: (s) => `专注 ${s.focusMinutes} 分 · 闲聊${onOff(s.chatterEnabled)} · 互动${onOff(s.interactEnabled)}`,
    sections: [
      { title: '一键开工', rows: ['focusMinutes', 'slackList'] },
      { title: '陪伴', rows: ['chatterEnabled', 'interactEnabled', 'typingReact', 'watchApps'] },
    ] },
  { id: 'look', icon: '🪟', name: '宠物与对话框', about: '宠物大小、对话框位置和尺寸、打气框和收音机',
    sum: (s) => `宠物 ${s.petHeight}px · 对话框 ${s.bubbleWidth}×${s.bubbleHeight}`,
    sections: [
      { title: '宠物', rows: ['petHeight', 'bubbleTheme'] },
      { title: '对话框', rows: ['bubblePos', 'bubbleWidth', 'bubbleHeight', 'bubbleSeconds', 'dimEnabled'] },
      { title: '打气与收音机', rows: ['cheerEnabled', 'cheerSeconds', 'radioEnabled'] },
    ] },
  { id: 'keys', icon: '⚡', name: '快捷键', about: '全局快捷键，在任何软件里都能用',
    sum: (s) => [s.quickAddKey, s.toggleKey].filter(Boolean).join(' · ') || '没有设置',
    sections: [{ title: '全局快捷键', rows: ['quickAddKey', 'toggleKey', 'clipKey'] }] },
  { id: 'ai', icon: '✨', name: 'AI 拆解', about: '可选：把一段群通知拆成多条任务',
    sum: (s) => (s.aiProvider === 'ollama' ? `本机 Ollama · ${s.aiModel || 'qwen2.5:3b'}` : '关闭（只用内置识别）'),
    sections: [{ title: '拆解', rows: ['aiProvider', 'aiModel'],
      extra: '<div class="note">Ollama：到 ollama.com 下载安装后，在终端运行 <code>ollama pull qwen2.5:3b</code>（约 2GB），之后全程离线。</div><div class="btns"><button id="ai_test">🧪 试一下</button><span id="ai_result" class="hint" style="margin:0"></span></div>' }] },
  { id: 'adv', icon: '🔋', name: '高级', about: '性能相关',
    sum: (s) => `省电模式${onOff(s.lowPower)}`,
    sections: [{ title: '性能', rows: ['lowPower'] }] },
];
const escAttr = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function setRowHtml(k) {
  const r = SET_ROWS[k];
  let ctl;
  if (r.type === ON_OFF) ctl = `<label class="sw" title="${escAttr(r.label)}"><input type="checkbox" data-key="${k}"><i></i></label>`;
  else if (r.type === 'select') ctl = `<select data-key="${k}">${r.options.map(([v, t, off]) => `<option value="${v}"${off ? ' disabled' : ''}>${t}</option>`).join('')}</select>`;
  else {
    const attrs = r.type === 'num' ? `type="number" min="${r.min}" max="${r.max}"` : r.type === 'time' ? 'type="time"' : '';
    ctl = `<input data-key="${k}" ${attrs} placeholder="${escAttr(r.ph)}">`;
  }
  const desc = r.desc ? `<small>${r.desc}</small>` : '';
  const hk = r.hk ? `<small class="hk" data-hk="${k}"></small>` : '';
  return `<div class="set-row${r.wide ? ' wide' : ''}"><div class="sr-l">${r.label}${desc}${hk}</div>${ctl}</div>`;
}
// 设置首页：分类列表，每行 = 图标 + 名字 + 当前设置的摘要
function buildOrbit(orbitEl, tabsEl, cats, sumAttr) {
  orbitEl.innerHTML = cats.map((c) =>
    `<button class="set-cat-row" data-cat="${c.id}"><span class="ht-ico">${c.icon}</span>` +
    `<span class="ht-txt"><b>${c.name}</b><small ${sumAttr}="${c.id}"></small></span><span class="chev">›</span></button>`).join('');
  tabsEl.innerHTML = '<button class="back" data-cat="">← 全部</button>' + cats.map((c) => `<button data-cat="${c.id}">${c.icon} ${c.name}</button>`).join('');
}
buildOrbit($('setOrbit'), $('setTabs'), SET_CATS, 'data-sum');
$('setPages').innerHTML = SET_CATS.map((c) =>
  `<div class="set-page" data-page="${c.id}" hidden><div class="set-page-head"><span class="ht-ico">${c.icon}</span><div><h3>${c.name}</h3><p>${c.about}</p></div></div>` +
  c.sections.map((sec) => `<div class="set-sec">${sec.title}</div><div class="panel"><div class="set-list">${sec.rows.map(setRowHtml).join('')}</div>${sec.extra || ''}</div>`).join('') +
  '</div>').join('');
let setCat = ''; // '' = 设置首页
function showSetCat(id) {
  setCat = id || '';
  $('setHub').hidden = !!setCat;
  $('setDetail').hidden = !setCat;
  document.querySelectorAll('.set-page').forEach((p) => (p.hidden = p.dataset.page !== setCat));
  document.querySelectorAll('#setTabs button').forEach((b) => b.classList.toggle('on', !!setCat && b.dataset.cat === setCat));
  $('scroller').scrollTop = 0;
  if (view === 'set') syncChrome();
}
document.querySelectorAll('#setOrbit .set-cat-row, #setTabs button').forEach((b) => (b.onclick = () => showSetCat(b.dataset.cat)));

const HK_TEXT = { busy: '⚠ 被别的软件占用了', invalid: '⚠ 写法不对' };
let settings = {}; // 最近一次的设置（专注弹窗等要用）
async function fillSettings(s) {
  settings = s;
  if (i18nSettings(s)) render(); // 语言或身份变了：重画
  document.documentElement.dataset.theme = s.bubbleTheme === 'dark' ? 'dark' : 'light';
  document.querySelectorAll('[data-key]').forEach((el) => {
    if (el === document.activeElement && el.type !== 'checkbox') return;
    const v = s[el.dataset.key];
    if (el.type === 'checkbox') el.checked = v === true || v === 'true';
    else el.value = v ?? '';
  });
  for (const c of SET_CATS) document.querySelectorAll(`[data-sum="${c.id}"]`).forEach((x) => (x.textContent = c.sum(s)));
  const hk = await window.api.hotkeyStatus();
  document.querySelectorAll('.hk').forEach((x) => {
    x.textContent = HK_TEXT[hk[x.dataset.hk]] || '';
    x.classList.toggle('hk-bad', !!HK_TEXT[hk[x.dataset.hk]]);
  });
}
document.addEventListener('change', (e) => {
  const k = e.target.dataset && e.target.dataset.key;
  if (!k) return;
  window.api.setSettings({ [k]: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value });
});
let meSprites = {};
// 我的专属秘书 → 立绘：每个状态显示第一张图、有几张；缺图时说明会用哪张代替
const STATE_FALLBACK = { talk: 'idle', urgent: 'idle', happy: 'idle', sleep: 'idle', drag: 'idle', type: 'idle', watch: 'idle', nudge: 'urgent', listen: 'talk' }; // 和 pet.js 的 resolveState 一致
function renderStateGrid() {
  document.querySelectorAll('#stateGrid > div').forEach((d) => {
    const st = d.querySelector('b').textContent.trim();
    if (!d.dataset.desc) d.dataset.desc = d.lastChild.nodeValue || '';
    const imgs = Array.isArray(meSprites[st]) ? meSprites[st] : [];
    const pic = el('div', 'st-pic');
    if (imgs[0]) pic.style.backgroundImage = `url("${imgs[0]}")`;
    else pic.textContent = '?';
    const info = imgs.length ? el('small', '', T('{n} 张图', { n: imgs.length })) : el('small', 'miss', st === 'idle' ? T('缺图（必备）') : T('没有图 · 用 {s}', { s: STATE_FALLBACK[st] || 'idle' }));
    const desc = el('span', '', d.dataset.desc);
    const b = el('b', '', st);
    d.replaceChildren(pic, b, desc, info);
  });
}
function gotSprites(sp) {
  meSprites = sp || {};
  renderStateGrid();
}
window.api.getSprites().then(gotSprites);
window.api.onSprites(gotSprites);

// ---------- 我的专属秘书（名字 / 称呼 / 台词 / 秘书包） ----------
function fillPersona(p) {
  if (document.activeElement !== $('p_name')) $('p_name').value = p.name || '';
  if (document.activeElement !== $('p_userCall')) $('p_userCall').value = p.userCall || '';
  $('p_err').hidden = !p.error;
  $('p_err').textContent = p.error || '';
}
for (const k of ['name', 'userCall']) {
  $('p_' + k).addEventListener('change', async (e) => {
    const r = await window.api.setPersona({ [k]: e.target.value });
    if (r && r.error) alert(r.error);
  });
}
$('breakTest').onclick = () => window.api.breakTest();
$('p_edit').onclick = () => window.api.editPersona();
$('p_openDir').onclick = () => window.api.openPetDir();
$('p_openDir2').onclick = () => window.api.openPetDir();

// ---------- 我的秘书们：多套秘书（profile）切换 / 新建 / 删除 ----------
function profMsg(text, ok) {
  $('profMsg').textContent = text;
  $('profMsg').className = 'form-msg' + (ok ? ' ok' : '');
  $('profMsg').hidden = !text;
}
function renderProfiles(list) {
  const box = $('profList');
  box.replaceChildren();
  $('profCount').textContent = list.length + ' 套';
  for (const p of list) {
    const card = el('div', 'prof' + (p.active ? ' on' : ''));
    if (p.active) card.append(el('span', 'prof-tag', '正在用'));
    const pic = el('div', 'prof-pic');
    if (p.preview) {
      const img = el('img');
      img.src = p.preview;
      pic.append(img);
    } else pic.append(el('span', 'none', '还没有立绘'));
    card.append(pic, el('div', 'prof-name', p.name), el('div', 'prof-sub', (p.id ? 'pet/' + p.id : '角色根文件夹') + ' · ' + p.images + ' 张图'));
    const acts = el('div', 'prof-acts');
    const btn = (label, fn, cls) => {
      const b = el('button', cls, label);
      b.onclick = (e) => {
        e.stopPropagation();
        fn();
      };
      acts.append(b);
    };
    btn('📂', () => window.api.profilesOpenDir(p.id));
    acts.append(el('span', 'sp'));
    if (p.id && list.length > 1) {
      btn('删除', async () => {
        if (!confirm(`把「${p.name}」放进回收站？（立绘和台词都在里面，需要的话可以从回收站找回）`)) return;
        const r = await window.api.profilesDelete(p.id);
        profMsg(r && r.error ? r.error : `「${p.name}」已放进回收站`, !(r && r.error));
      }, 'danger');
    }
    card.append(acts);
    if (!p.active) {
      card.title = '点一下换成「' + p.name + '」';
      card.onclick = async () => {
        const r = await window.api.profilesSwitch(p.id);
        profMsg(r && r.error ? r.error : `已换成「${p.name}」`, !(r && r.error));
      };
    }
    box.append(card);
  }
}
$('profCreate').onclick = async () => {
  const name = $('profName').value.trim();
  if (!name) {
    $('profName').classList.add('invalid');
    $('profName').focus();
    return profMsg('先给新秘书起个名字吧', false);
  }
  const r = await window.api.profilesCreate(name);
  if (r && r.error) return profMsg(r.error, false);
  $('profName').value = '';
  $('profName').classList.remove('invalid');
  profMsg(`已新建「${name}」并切换过去：复制了当前这套的立绘和台词，接着改就行`, true);
};
$('profName').addEventListener('input', () => $('profName').classList.remove('invalid'));
$('profName').addEventListener('keydown', (e) => e.key === 'Enter' && $('profCreate').click());
window.api.onProfiles(renderProfiles);
window.api.profilesList().then(renderProfiles);
$('p_import').onclick = () => window.api.importPack();
window.api.onPersona(fillPersona);
window.api.getPersona().then(fillPersona);

window.api.onTasks((t) => {
  tasks = t;
  render();
});
window.api.onSettings(fillSettings);
(async () => {
  tasks = await window.api.getTasks();
  fillSettings(await window.api.getSettings());
  render();
  renderDraft();
  setDue(null);
})();
setInterval(render, 60000); // 刷新“已逾期”状态

// ---------- AI 拆解：“试一下” ----------
$('ai_test').onclick = async () => {
  $('ai_result').textContent = '拆解中…';
  const r = await window.api.aiParse('周五之前交实验报告，下周一上午10点组会记得带电脑，每天晚上背30个单词');
  $('ai_result').textContent = r.error ? '❌ ' + r.error : '✅ ' + r.tasks.map((t) => `「${t.title}」${t.due ? ' ' + t.due.replace('T', ' ') : ''}${t.repeat ? ' 🔁' : ''}`).join('  ');
};
