const bubble = document.getElementById('bubble');
const bubbleBody = document.getElementById('bubbleBody');
const btabs = document.getElementById('btabs');
const hmenu = document.getElementById('hmenu');
const stage = document.getElementById('stage');
const zoneTop = document.getElementById('zoneTop');
const zoneBottom = document.getElementById('zoneBottom');
const petWrap = document.getElementById('petWrap');
const sprite = document.getElementById('sprite');
const emoji = document.getElementById('emoji');

const EMOJI = { idle: '😺', talk: '😸', urgent: '🙀', happy: '😻', sleep: '😴', drag: '😿', type: '😼', watch: '🧐', nudge: '🙀' };
const FALLBACK = { talk: null, urgent: 'idle', sleep: 'idle', happy: 'idle', drag: 'idle', idle: null };

let tasks = [];
let sprites = {};
let settings = { bubbleSeconds: 10, petHeight: 220, bubbleWidth: 330, bubbleHeight: 380, bubblePos: 'auto', bubbleTheme: 'light' };
let reminder = null; // 当前显示的定时提醒 / 完成鼓励 { icon, text, until }
let cheerText = '';
let cheerDismissed = false; // 打气话已到时间消失（任务对话框可能还开着）
let cheerTimer = null;
let cheerSide = 'right';
let bubbleMode = 'list'; // 'list' 任务列表 | 'cal' 日历 + 当天待办
let calMonth = null; // 日历当前显示的月份（当月 1 号）
let calSel = null; // 日历选中的日期 'YYYY-MM-DD'
let focusId = null; // 对话框里正在“聚焦”查看的任务
let env = null; // { x, y, wa }：窗口位置与所在屏幕工作区
let appliedX = 0;
let appliedY = 0;
let currentPos = 'above';
let dragging = false;
let happyUntil = 0;
let pinned = false;
let hideTimer = null;
let frameIdx = 0;
let shownKey = '';

const pending = () => tasks.filter((t) => !t.done);
const isOverdue = (t) => t.due && new Date(t.due).getTime() < Date.now();
const isUrgent = (t) => t.priority === 3 || isOverdue(t);
const bubbleVisible = () => !bubble.classList.contains('hidden');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function fmtDue(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- 状态与形象 ----------
function baseState() {
  const p = pending();
  if (!p.length) return 'sleep';
  return p.some(isUrgent) ? 'urgent' : 'idle';
}
let voiceOn = false; // 聊天窗口在语音输入：宠物换成录音立绘（listen，没有就用 talk）
function currentState() {
  if (dragging) return 'drag';
  if (voiceOn) return 'listen';
  if (Date.now() < happyUntil) return 'happy';
  if (typeof careIsNudging === 'function' && careIsNudging()) return 'nudge'; // 死缠烂打 / 抓到摸鱼
  if (bubbleVisible() || reminder) return 'talk';
  if (typeof focusActive === 'function' && focusActive()) return 'watch'; // 专注中：监工
  if (typeof careIsAway === 'function' && careIsAway()) return 'sleep'; // 你离开 / 好一会儿没动：它也睡一会儿
  if (typeof careIsTyping === 'function' && careIsTyping()) return 'type'; // 你在打字：跟着拍爪
  return baseState();
}
function resolveState(s) {
  // 沿回退链找到第一个有素材的状态：talk / watch → 当前基础状态，nudge → urgent，最后都回到 idle
  const chain = [s];
  if (s === 'listen') chain.push('talk');
  if (s === 'talk' || s === 'watch' || s === 'listen') chain.push(baseState());
  if (s === 'nudge') chain.push('urgent');
  chain.push('idle');
  return chain.find((x) => sprites[x] && sprites[x].length) || null;
}
// ---------- 悬停淡入淡出：鼠标在宠物 / 对话框 / 收音机上时完全显示，离开几秒后变半透明 ----------
const DIM_DELAY = 3000;
let dimTimer = 0;
function wake(hovering) {
  if (hovering || settings.dimEnabled === false) {
    clearTimeout(dimTimer);
    dimTimer = 0;
    document.body.classList.remove('dim');
  } else if (!dimTimer && !document.body.classList.contains('dim')) {
    dimTimer = setTimeout(() => {
      dimTimer = 0;
      document.body.classList.add('dim');
    }, DIM_DELAY);
  }
}
document.addEventListener('mouseleave', () => (wake(false), typeof hoverMenu === 'function' && hoverMenu(false, false)));

// ---------- 媒体条：有音乐 / 视频在放时出现在宠物脚下（歌名 + 上一首 / 暂停 / 下一首） ----------
const radioEl = document.getElementById('radio');
radioEl.addEventListener('mousedown', (e) => e.stopPropagation()); // 不触发宠物拖动
radioEl.addEventListener('click', (e) => {
  const b = e.target.closest('b[data-k]');
  if (b) window.api.mediaKey(b.dataset.k);
});
radioEl.addEventListener('wheel', (e) => e.stopPropagation()); // 滚轮不缩放宠物
for (const ev of ['dblclick', 'contextmenu']) radioEl.addEventListener(ev, (e) => e.stopPropagation());
const rTitle = document.getElementById('rTitle');
const rPlay = document.getElementById('rPlay');
const MEDIA_LINGER = 3 * 60000; // 暂停后再留 3 分钟（方便点继续），然后收起
let media = { title: '', playing: false };
let lastPlaying = 0;
let lingerTimer = 0;
let musicForced = false; // 点了悬停选项里的「音乐」：没在放也先露出来
const mediaShown = () => musicForced || (settings.radioEnabled !== false && !!media.title && (media.playing || Date.now() - lastPlaying < MEDIA_LINGER));
function showMediaInfo(info) {
  media = { title: (info && info.title) || '', artist: (info && info.artist) || '', playing: !!(info && info.playing) };
  if (media.playing) lastPlaying = Date.now();
  clearTimeout(lingerTimer);
  if (!media.playing && media.title) lingerTimer = setTimeout(() => (placeRadio(), updateLayout()), MEDIA_LINGER + 500);
  const text = media.title ? `♪ ${media.title}${media.artist ? ' - ' + media.artist : ''}` : musicForced ? T('♪ 现在没有在放的音乐') : '';
  const span = rTitle.firstElementChild;
  if (span.dataset.t !== text) {
    span.dataset.t = text;
    span.textContent = text;
    rTitle.title = text;
    rTitle.classList.remove('scroll');
    requestAnimationFrame(() => {
      if (span.scrollWidth > rTitle.clientWidth) {
        span.textContent = text + '　' + text; // 复制一份，滚动时首尾衔接（只在悬停时滚）
        rTitle.classList.add('scroll');
      }
    });
  }
  rPlay.textContent = media.playing ? '⏸' : '▶';
  const was = !radioEl.classList.contains('hidden');
  placeRadio();
  if (was !== mediaShown()) updateLayout(); // 出现 / 收起：缩放按钮、对话框重新避让
  if (typeof careOnMedia === 'function') careOnMedia(info);
}
window.api.onMediaInfo(showMediaInfo);
let radioWatching = false;
function placeRadio() {
  // 一直留意有没有在放（开了这个设置才查）；只有在放时才显示
  const want = settings.radioEnabled !== false || musicForced;
  if (want !== radioWatching) {
    radioWatching = want;
    window.api.mediaWatch(want);
  }
  const show = mediaShown();
  radioEl.classList.toggle('hidden', !show);
  if (!show) return;
  const pr = petWrap.getBoundingClientRect();
  const vis = visRect();
  // 宽度跟着宠物：大约是看得见的身体宽度，限制在 9–16 个字宽
  const fs = parseFloat(getComputedStyle(radioEl).fontSize);
  const w = Math.min(Math.max(vis.right - vis.left, 9 * fs), 16 * fs);
  radioEl.style.width = Math.round(w) + 'px';
  const h = radioEl.offsetHeight;
  const wa = env ? env.wa : null;
  // 横向：对准身体中间；不出窗口、不出屏幕
  const xMin = Math.max(-pr.left + 2, wa ? wa.x + 2 - env.x - pr.left : -1e9);
  const xMax = Math.min(window.innerWidth - pr.left - w - 2, wa ? wa.x + wa.width - 2 - env.x - pr.left - w : 1e9);
  const x = Math.min(Math.max((vis.left + vis.right) / 2 - pr.left - w / 2, xMin), Math.max(xMin, xMax));
  // 纵向：脚下；下面放不下（窗口 / 屏幕底）就盖在脚上
  const yMin = Math.max(-pr.top + 2, wa ? wa.y + 2 - env.y - pr.top : -1e9);
  const yMax = Math.min(window.innerHeight - pr.top - h - 2, wa ? wa.y + wa.height - 2 - env.y - pr.top - h : 1e9);
  const y = Math.min(Math.max(vis.bottom - pr.top + 4, yMin), Math.max(yMin, yMax));
  radioEl.style.left = Math.round(x) + 'px';
  radioEl.style.top = Math.round(y) + 'px';
}
function renderPet(force) {
  const s = currentState();
  const key = resolveState(s) || 'emoji:' + s;
  if (key !== shownKey || force) {
    shownKey = key;
    frameIdx = 0;
  }
  const frames = resolveState(s) ? sprites[resolveState(s)] : null;
  if (frames) {
    sprite.hidden = false;
    emoji.hidden = true;
    const url = frames[frameIdx % frames.length];
    if (sprite.getAttribute('src') !== url) sprite.src = url;
  } else {
    sprite.hidden = true;
    emoji.hidden = false;
    emoji.textContent = (persona.emoji && persona.emoji[s]) || EMOJI[s];
  }
  placeRadio();
}
// 帧动画：只有当前状态有多帧、或状态变了时才重画（单帧时每 500ms 重画一次纯属浪费：会触发布局计算）
setInterval(() => {
  const s = currentState();
  const key = resolveState(s) || 'emoji:' + s;
  const frames = sprites[resolveState(s)];
  if (key === shownKey && !(frames && frames.length > 1)) return;
  frameIdx++;
  renderPet();
}, 500);

// ---------- 打气话 / 定时提醒（宠物左右的半透明小对话框） ----------
const cheerEl = document.getElementById('cheer');
const hintEl = document.getElementById('hint');
// 任务列表收起、还有未完成事项时，宠物旁边一直挂着一条淡淡的提示（不自动弹出列表）
function renderHint() {
  const show = pending().length > 0 && !bubbleVisible() && !reminder;
  if (show && hintEl.classList.contains('hidden')) hintEl.textContent = L('hint') || '还有工作没完成哟~';
  hintEl.classList.toggle('hidden', !show);
  if (show) placeHint();
}
// 提示条和任务对话框同一位置：在窗口当前这一侧的气泡区里，贴着宠物，套用对话框保存的偏移，并保持在屏幕内
function placeHint() {
  if (!env || hintEl.classList.contains('hidden')) return;
  const zone = env.side === 'above' ? zoneTop : zoneBottom;
  if (hintEl.parentElement !== zone) zone.append(hintEl);
  hintEl.classList.toggle('below', env.side === 'below');
  hintEl.style.transform = '';
  const r = hintEl.getBoundingClientRect();
  // 对准宠物可见部分：水平居中，紧贴头顶（在下方时贴脚下）
  const vis = visRect();
  const off = {
    x: (vis.left + vis.right) / 2 - (r.left + r.right) / 2,
    y: env.side === 'above' ? vis.top - 6 - r.bottom : vis.bottom + 6 - r.top,
  };
  const wa = env.wa;
  const sL = env.x + r.left;
  const sT = env.y + r.top;
  const clamp = (v, lo, hi) => (hi < lo ? lo : Math.min(Math.max(v, lo), hi));
  const x = clamp(off.x, Math.max(wa.x + 4 - sL, 2 - r.left), Math.min(wa.x + wa.width - 4 - (sL + r.width), window.innerWidth - 2 - r.right));
  const y = clamp(off.y, Math.max(2 - r.top, wa.y + 2 - sT), Math.min(window.innerHeight - 2 - r.bottom, wa.y + wa.height - 2 - (sT + r.height)));
  hintEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
// ---------- 秘书人设：名字、称呼、所有台词都来自 persona（renderer/persona.default.json + 角色文件夹的 persona.json） ----------
let persona = { name: '小秘书', userCall: '你', emoji: {}, lines: {} };
function fillText(s, vars = {}) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : k === 'name' ? persona.name : k === 'user' ? persona.userCall : m));
}
// 随机取一句台词并替换占位符；没有这项台词时返回空串
function L(key, vars) {
  const arr = persona.lines[key];
  return arr && arr.length ? fillText(pick(arr), vars) : '';
}
function cheerPhrase() {
  const p = pending();
  if (!p.length) return L('cheerNone');
  if (p.some(isUrgent)) return L('cheerUrgent');
  if (p.length <= 2) return L('cheerFew');
  return L('cheerNormal');
}

// 宠物旁的提醒小对话框。排队、优先级、何时弹出都由 care.js 决定，这里只负责显示一条。
// r: { icon, text, actions?: [{ label, fn, primary? }] }；ms 省略时按设置的停留秒数（0 = 点了才消失）
function showReminder(r, ms) {
  if (ms === undefined) ms = settings.reminderSeconds > 0 ? settings.reminderSeconds * 1000 : Infinity;
  reminder = { icon: r.icon, text: r.text, actions: r.actions || [], until: Date.now() + ms };
  renderCheer();
  renderPet();
}
function clearReminder() {
  if (!reminder) return;
  reminder = null;
  renderCheer();
  renderPet();
  if (typeof careNext === 'function') careNext(); // 队列里还有就接着弹
}
cheerEl.addEventListener('click', (e) => {
  if (!reminder) return;
  const b = e.target.closest('button[data-i]');
  const act = b && reminder.actions[+b.dataset.i];
  // 没点按钮、只是点掉：重要提醒会在几分钟后再催（死缠烂打）
  if (!act && typeof careOnIgnore === 'function') careOnIgnore();
  clearReminder();
  if (act) act.fn();
});
setInterval(() => {
  if (reminder && Date.now() > reminder.until) clearReminder();
}, 1000);

function renderCheer() {
  renderHint();
  const show = reminder || (settings.cheerEnabled !== false && bubbleVisible() && !cheerDismissed);
  if (!show) {
    cheerEl.classList.add('hidden');
    return;
  }
  const text = reminder ? reminder.text : cheerText;
  const wasHidden = cheerEl.classList.contains('hidden');
  if (wasHidden || cheerEl.dataset.text !== text) {
    cheerEl.replaceChildren();
    if (reminder) cheerEl.append(el('span', 'ico', reminder.icon));
    cheerEl.append(document.createTextNode(text));
    if (reminder && reminder.actions.length) {
      const row = el('div', 'acts');
      reminder.actions.forEach((a, i) => {
        const b = el('button', a.primary ? 'primary' : null, a.label);
        b.dataset.i = i;
        row.append(b);
      });
      cheerEl.append(row);
    }
    cheerEl.dataset.text = text;
  }
  cheerEl.classList.toggle('reminder', !!reminder);
  cheerEl.classList.remove('hidden');
  positionCheer();
}
// 放在宠物可见部分的右 / 左 / 头顶：优先保持上次的位置；每个候选位置都先夹进屏幕（任务栏、屏幕边缘）和窗口里，
// 再按“被推开多远 / 压到宠物 / 盖住任务对话框 / 盖住小收音机”打分，取最合适的一个
function placeBeside(elm) {
  if (elm.classList.contains('hidden') || !env) return;
  // 任务对话框打开时：打气话叠在对话框的外侧（对话框在宠物上方就叠在它上面，在下方就叠在它下面），宽度一致，像两层
  elm.style.width = '';
  elm.style.maxWidth = '';
  elm.classList.remove('at-stack');
  if (bubbleVisible() && !bubble.classList.contains('hidden')) {
    const br = bubble.getBoundingClientRect();
    elm.style.width = br.width + 'px';
    elm.style.maxWidth = 'none';
    const h = elm.offsetHeight;
    const above = currentPos !== 'below';
    const top = above ? br.top - h - 16 : br.bottom + 6; // 上方留出对话框左上角的 + 标记
    const wa = env.wa;
    const okY = top >= Math.max(2, wa.y + 2 - env.y) && top + h <= Math.min(window.innerHeight - 2, wa.y + wa.height - 2 - env.y);
    const okX = br.left >= 2 && br.right <= window.innerWidth - 2;
    if (okY && okX) {
      elm._side = 'stack';
      elm.style.left = Math.round(br.left) + 'px';
      elm.style.top = Math.round(top) + 'px';
      elm.classList.remove('at-right', 'at-left', 'at-top');
      elm.classList.add('at-stack');
      return;
    }
    elm.style.width = ''; // 外侧放不下：退回到宠物旁边
    elm.style.maxWidth = '';
  }
  const vis = visRect();
  const w = elm.offsetWidth;
  const h = elm.offsetHeight;
  const wa = env.wa;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const minX = Math.max(2, wa.x + 2 - env.x);
  const maxX = Math.min(window.innerWidth - 2 - w, wa.x + wa.width - 2 - env.x - w);
  const minY = Math.max(2, wa.y + 2 - env.y);
  const maxY = Math.min(window.innerHeight - 2 - h, wa.y + wa.height - 2 - env.y - h);
  const hit = (l, t, r) => l < r.right && l + w > r.left && t < r.bottom && t + h > r.top;
  const avoid = [];
  if (bubbleVisible()) avoid.push([bubble.getBoundingClientRect(), 1000]);
  if (!radioEl.classList.contains('hidden')) {
    avoid.push([radioEl.getBoundingClientRect(), 500]);
  }
  if (!hintEl.classList.contains('hidden')) avoid.push([hintEl.getBoundingClientRect(), 300]);
  const cy = vis.top + (vis.bottom - vis.top) * 0.36 - h / 2; // 偏上一些，给脚边的收音机留位置
  const cands = [
    { side: 'right', left: vis.right + 12, top: cy },
    { side: 'left', left: vis.left - 12 - w, top: cy },
    { side: 'top', left: (vis.left + vis.right) / 2 - w / 2, top: vis.top - 12 - h },
  ].map((c) => {
    const x = clamp(c.left, minX, maxX);
    let y = clamp(c.top, minY, maxY);
    // 会盖住收音机（含天线）就整体往上挪到它上面
    for (const [r, pen] of avoid) if (pen === 500 && hit(x, y, r)) y = clamp(r.top - 8 - h, minY, maxY);
    let bad = Math.abs(x - c.left) + Math.abs(y - c.top) * 0.3;
    if (hit(x, y, { left: vis.left + 6, right: vis.right - 6, top: vis.top + 6, bottom: vis.bottom - 6 })) bad += 400; // 压到宠物
    for (const [r, pen] of avoid) if (hit(x, y, r)) bad += pen;
    if (c.side !== (elm._side || 'right')) bad += 4; // 小惯性，避免来回跳
    if (c.side === 'top') bad += 3; // 头顶是最后的选择
    return { side: c.side, x: Math.round(x), y: Math.round(y), bad };
  });
  const best = cands.reduce((a, b) => (b.bad < a.bad ? b : a));
  elm._side = best.side;
  elm.style.left = best.x + 'px';
  elm.style.top = best.y + 'px';
  elm.style.setProperty('--tail-x', Math.min(Math.max((vis.left + vis.right) / 2 - best.x, 16), w - 16) + 'px');
  elm.classList.toggle('at-right', best.side === 'right');
  elm.classList.toggle('at-left', best.side === 'left');
  elm.classList.toggle('at-top', best.side === 'top');
}
const positionCheer = () => placeBeside(cheerEl);

// ---------- 气泡 ----------
// 一节课（对话框用）：时间、课程名、线上/线下、老师、地点；今天的会标出“进行中 / 下一节”
function bubbleCourseRow(c, now) {
  const row = el('div', 'bcourse');
  const bar = el('div', 'cbar');
  bar.style.background = courseColor(c.name);
  const body = el('div', 'cbody');
  // 第一行：时间（和“进行中 / 下一节”标记）；下面才是课程内容
  const time = el('div', 'ctime', `${c.start}–${c.end}`);
  if (now) {
    const cur = now.getHours() * 60 + now.getMinutes();
    if (cur >= hm2min(c.start) && cur < hm2min(c.end)) {
      row.classList.add('now');
      time.append(el('span', 'tagnow', '进行中'));
    } else if (cur < hm2min(c.start) && !coursesOnDate(courses, dateToKey(now)).some((x) => cur < hm2min(x.start) && hm2min(x.start) < hm2min(c.start))) {
      time.append(el('span', 'tagnext', '下一节'));
    }
  }
  const name = el('div', 'cname');
  name.append(document.createTextNode(c.name + ' '), el('span', 'mode ' + c.mode, MODE_LABEL[c.mode]));
  body.append(time, name);
  const info = [c.teacher && `👤 ${c.teacher}`, ...courseWhere(c)].filter(Boolean).join('  ');
  if (info) body.append(el('div', 'cinfo', info));
  row.append(bar, body);
  return row;
}
// 列表视图顶部的一行：今天有几节课、下一节是什么
function todayCourseLine() {
  const now = new Date();
  const list = coursesOnDate(courses, dateToKey(now));
  if (!list.length) return null;
  const cur = now.getHours() * 60 + now.getMinutes();
  const next = list.find((c) => hm2min(c.start) > cur);
  const doing = list.find((c) => cur >= hm2min(c.start) && cur < hm2min(c.end));
  let tail = T('今天的课都上完啦');
  if (doing) tail = T('正在上 {name}（{mode}，到 {end}）', { name: doing.name, mode: MODE_LABEL[doing.mode], end: doing.end });
  else if (next) tail = T('下一节 {start} {name}（{mode}）', { start: next.start, name: next.name, mode: MODE_LABEL[next.mode] });
  return el('div', 'cline', T('🎓 今天 {n} 节课 · {tail}', { n: list.length, tail }));
}

// 一条任务行（任务列表和日历下方的当天待办共用）
function bubbleTaskRow(t) {
  const row = el('div', `task p${t.priority}`);
  row.title = '点击放大查看';
  row.onclick = () => focusTask(t.id);
  row.append(el('div', 'bar'));
  const body = el('div', 'body');
  const ttl = el('div', 't-title', taskTitle(t));
  ttl.dataset.noi18n = ''; // 用户自己写的标题，不翻译
  body.append(ttl);
  if (taskBody(t)) body.append(el('div', 't-sub', taskBody(t)));
  if (t.due) body.append(el('div', 'meta' + (isOverdue(t) ? ' over' : ''), (isOverdue(t) ? '已逾期 ' : '截止 ') + fmtDue(t.due) + (t.repeat ? ` · 🔁 ${repeatLabel(t.repeat)}` : '')));
  if ((t.links && t.links.length) || (t.imageUrls && t.imageUrls.length)) {
    const chips = el('div', 'chips');
    for (const l of t.links || []) {
      const c = el('span', 'chip', '📎 ' + l.name);
      c.title = l.target;
      c.onclick = (e) => {
        e.stopPropagation();
        window.api.openTarget(l.target);
      };
      chips.append(c);
    }
    (t.imageUrls || []).forEach((u, i) => {
      const img = el('img', 'thumb');
      img.src = u;
      img.onclick = (e) => {
        e.stopPropagation();
        window.api.openImage(t.images[i]);
      };
      chips.append(img);
    });
    body.append(chips);
  }
  row.append(body);
  const btn = el('button', 'done-btn', '✓');
  btn.title = '完成';
  btn.onclick = (e) => {
    e.stopPropagation();
    window.api.completeTask(t.id);
  };
  row.append(btn);
  return row;
}

// 对话框底部右侧：打开管理窗口
function footLinks() {
  const box = el('span', 'links');
  const open = el('span', 'link', '＋管理');
  open.onclick = () => window.api.openManager();
  box.append(open);
  return box;
}
function focusTask(id) {
  focusId = id;
  renderBubble();
  updateLayout();
}
function renderBubble() {
  renderTabs();
  if (bubbleMode === 'add') return renderQuickAdd();
  bubbleBody.dataset.mode = bubbleMode;
  bubbleBody.replaceChildren();
  const ft = focusId && tasks.find((t) => t.id === focusId && !t.done);
  if (focusId && !ft) focusId = null;
  if (ft) {
    renderTaskDetail(bubbleBody, ft, {
      quiet: true,
      onBack: () => focusTask(null),
      onPopout: () => window.api.openTaskWindow(ft.id),
      onDone: () => window.api.completeTask(ft.id),
    });
    return;
  }
  if (bubbleMode === 'cal') return renderBubbleCalendar();
  const p = pending();
  const head = el('div', 'head');
  if (!p.length) {
    head.textContent = '没有待办事项，好轻松～';
  } else {
    head.append(el('span', null, `待办 ${p.length} 项`));
    if (p.some(isUrgent)) head.append(el('span', 'warn', '⚠ 有紧急 / 逾期'));
  }
  bubbleBody.append(head);
  const cl = todayCourseLine();
  if (cl) bubbleBody.append(cl);
  const nl = careNextDueLine();
  if (nl) bubbleBody.append(nl);

  for (const t of p) bubbleBody.append(bubbleTaskRow(t));

  const foot = el('div', 'foot');
  foot.append(careDndBadge() || el('span'));
  foot.append(footLinks());
  bubbleBody.append(foot);
}

// ---------- 对话框里的日历 + 当天待办 ----------
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function renderBubbleCalendar() {
  const now = new Date();
  const todayKey = ymd(now);
  if (!calMonth) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  if (!calSel) calSel = todayKey;
  const y = calMonth.getFullYear();
  const m = calMonth.getMonth();

  // 每天的未完成任务
  const byDay = new Map();
  for (const t of pending()) {
    if (!t.due) continue;
    const k = t.due.slice(0, 10);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(t);
  }

  const head = el('div', 'bcal-head');
  const nav = (label, n) => {
    const b = el('span', 'bcal-nav', label);
    b.onclick = () => {
      calMonth = new Date(y, m + n, 1);
      renderBubble();
      updateLayout();
    };
    return b;
  };
  head.append(nav('‹', -1), el('span', 'ttl', `${y} 年 ${m + 1} 月`), nav('›', 1));
  const todayBtn = el('span', 'bcal-nav', '今天');
  todayBtn.onclick = () => {
    calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    calSel = todayKey;
    renderBubble();
    updateLayout();
  };
  head.append(todayBtn);
  bubbleBody.append(head);

  const grid = el('div', 'bcal-grid');
  for (const w of '一二三四五六日') grid.append(el('div', 'bcal-w', w));
  const offset = (new Date(y, m, 1).getDay() + 6) % 7; // 周一为一周之首
  const rows = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7);
  for (let i = 0; i < rows * 7; i++) {
    const d = new Date(y, m, 1 - offset + i);
    const k = ymd(d);
    const list = byDay.get(k) || [];
    const cell = el('div', 'bcal-d' + (d.getMonth() !== m ? ' other' : '') + (k === todayKey ? ' today' : '') + (k === calSel ? ' sel' : ''), String(d.getDate()));
    if (list.length) {
      const top = Math.max(...list.map((t) => t.priority));
      cell.append(el('span', `dot p${list.some(isOverdue) ? 3 : top}`));
    }
    if (coursesOnDate(courses, k).length) cell.append(el('span', 'cdot'));
    cell.onclick = () => {
      calSel = k;
      if (d.getMonth() !== m) calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      renderBubble();
      updateLayout();
    };
    grid.append(cell);
  }
  bubbleBody.append(grid);

  // 选中那天的待办；今天顺带列出已逾期的
  const [yy, mm, dd] = calSel.split('-').map(Number);
  const isToday = calSel === todayKey;
  const items = [...(byDay.get(calSel) || [])];
  if (isToday) for (const t of pending()) if (t.due && t.due.slice(0, 10) < todayKey) items.push(t);
  items.sort((a, b) => b.priority - a.priority || (a.due || '').localeCompare(b.due || ''));
  // 当天的课程（放在待办上面）
  const dayCourses = coursesOnDate(courses, calSel);
  if (dayCourses.length) {
    const csec = el('div', 'bcal-sec');
    csec.append(el('span', null, isToday ? T('🎓 今天课程') : T('🎓 {m} 月 {d} 日课程', { m: mm, d: dd })), el('span', 'cnt', T('{n} 节', { n: dayCourses.length })));
    bubbleBody.append(csec);
    for (const c of dayCourses) bubbleBody.append(bubbleCourseRow(c, isToday ? now : null));
  }
  const sec = el('div', 'bcal-sec');
  sec.append(el('span', null, isToday ? '今天待办' : `${mm} 月 ${dd} 日`), el('span', 'cnt', `${items.length} 项`));
  bubbleBody.append(sec);
  if (!items.length) bubbleBody.append(el('div', 'meta', isToday ? '今天没有待办，轻松一下吧 🎉' : '这天没有待办事项'));
  for (const t of items) bubbleBody.append(bubbleTaskRow(t));

  const foot = el('div', 'foot');
  foot.append(careDndBadge() || el('span'));
  foot.append(footLinks());
  bubbleBody.append(foot);
}
// ---------- 对话框上边框的小白点：切换「今天待办 / 日历」（速记时不显示） ----------
function renderTabs() {
  btabs.hidden = bubbleMode === 'add' || !!focusId;
  btabs.querySelectorAll('.bt').forEach((b) => b.classList.toggle('on', b.dataset.m === bubbleMode));
}
btabs.addEventListener('mousedown', (e) => e.stopPropagation()); // 不当成拖动对话框
btabs.addEventListener('click', (e) => {
  const b = e.target.closest('.bt');
  if (!b || b.dataset.m === bubbleMode) return;
  bubbleMode = b.dataset.m;
  focusId = null;
  if (bubbleMode === 'cal') calSel = null; // 每次打开日历都先回到今天
  renderBubble();
  updateLayout();
});
// 打开对话框的某一页（悬停选项用）；已经开着同一页就收起
function openBubbleMode(m) {
  const same = bubbleVisible() && (m === 'add' ? bubbleMode === 'add' : bubbleMode !== 'add');
  if (same) return hideBubble();
  if (m === 'add' || bubbleMode === 'add') bubbleMode = m === 'add' ? 'add' : 'list';
  focusId = null;
  pinned = true;
  showBubble(false);
  if (m === 'add') setTimeout(() => bubbleBody.querySelector('.qt')?.focus(), 30);
}

// ---------- 速记：和管理窗口「添加待办」一样的表单 ----------
const qa = { title: '', text: '', priority: '2', repeat: '', date: '', time: '', links: [], images: [] };
let qaMsgTimer = 0;
function renderQuickAdd() {
  if (bubbleBody.dataset.mode === 'add' && bubbleBody.querySelector('.qa')) return; // 已经建好了：别把正在打的字刷掉
  bubbleBody.dataset.mode = 'add';
  bubbleBody.innerHTML = `<div class="qa">
  <div class="qa-head"><span>✏️ 速记</span><span class="sp"></span><span class="x" title="收起（Esc）">×</span></div>
  <input class="qt" maxlength="120" placeholder="标题：也可以直接写“明天下午3点交报告!”">
  <div class="smart" hidden></div>
  <textarea class="qx" placeholder="内容（可选）"></textarea>
  <div class="r"><select class="qp"><option value="3">高优先级</option><option value="2">中优先级</option><option value="1">低优先级</option></select>
    <select class="qr"><option value="">不重复</option><option value="day">🔁 每天</option><option value="weekday">🔁 工作日</option><option value="week">🔁 每周</option><option value="month">🔁 每月</option>
    <option value="days:2">🔁 每 2 天（从上次完成算）</option><option value="days:3">🔁 每 3 天（从上次完成算）</option><option value="days:7">🔁 每 7 天（从上次完成算）</option><option value="days:14">🔁 每 14 天（从上次完成算）</option><option value="days:30">🔁 每 30 天（从上次完成算）</option></select></div>
  <div class="r"><input class="qd" type="date" title="截止时间（可选）"><input class="qh" type="time" style="flex:0 0 96px"></div>
  <div class="r"><button class="fbtn qf">📎 文件</button><button class="fbtn qi">🖼 图片</button><input class="ql" placeholder="粘贴网址 / 路径，回车添加"></div>
  <div class="chips"></div>
  <div class="r"><button class="go">添加</button></div>
  <div class="msg" hidden></div>
</div>`;
  const $q = (c) => bubbleBody.querySelector(c);
  const f = { title: $q('.qt'), text: $q('.qx'), priority: $q('.qp'), repeat: $q('.qr'), date: $q('.qd'), time: $q('.qh') };
  for (const [k, inp] of Object.entries(f)) {
    inp.value = qa[k];
    inp.addEventListener('input', () => {
      qa[k] = inp.value;
      if (k === 'title') qaSmart();
      if (k === 'date' && qa.date && !qa.time) f.time.value = qa.time = '18:00';
    });
  }
  f.title.addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && (e.preventDefault(), qaSubmit()));
  $q('.qa').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) qaSubmit();
    if (e.key === 'Escape') hideBubble();
  });
  $q('.x').onclick = hideBubble;
  $q('.go').onclick = qaSubmit;
  $q('.qf').onclick = async () => {
    qa.links.push(...(await window.api.pickFiles()));
    qaChips();
  };
  $q('.qi').onclick = async () => {
    qa.images.push(...(await window.api.pickImages()));
    qaChips();
  };
  $q('.ql').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const target = e.target.value.trim().replace(/^"(.*)"$/, '$1');
    if (!target) return;
    const isUrl = /^https?:\/\//i.test(target);
    qa.links.push({ type: isUrl ? 'url' : 'file', target, name: (isUrl ? target.replace(/^https?:\/\//i, '') : target.split(/[\\/]/).pop()) || target });
    e.target.value = '';
    qaChips();
  });
  $q('.smart').onclick = () => {
    const r = parseQuick(qa.title);
    qa.title = f.title.value = r.title || qa.title;
    if (r.due) {
      qa.date = f.date.value = r.due.slice(0, 10);
      qa.time = f.time.value = r.due.slice(11, 16);
    }
    if (r.priority) qa.priority = f.priority.value = String(r.priority);
    if (r.repeat) qa.repeat = f.repeat.value = r.repeat;
    qaSmart();
  };
  qaSmart();
  qaChips();
}
// 标题里认出了时间 / 优先级 / 重复：提示一下（添加时自动套用，点一下立刻套用）
function qaSmart() {
  const box = bubbleBody.querySelector('.qa .smart');
  if (!box) return;
  const r = qa.title.trim() ? parseQuick(qa.title) : null;
  const show = !!(r && (r.due || r.priority || r.repeat));
  box.hidden = !show;
  if (show) box.textContent = T('✨ 识别到：「{t}」 {h}（添加时自动套用，点这里立即套用）', { t: r.title, h: r.hints.join(' · ') });
}
function qaChips() {
  const box = bubbleBody.querySelector('.qa .chips');
  if (!box) return;
  box.replaceChildren();
  const chip = (label, list, i) => {
    const c = el('span', 'chip', label);
    const x = el('b', null, '×');
    x.onclick = () => {
      list.splice(i, 1);
      qaChips();
    };
    c.append(x);
    box.append(c);
  };
  qa.links.forEach((l, i) => chip('📎 ' + l.name, qa.links, i));
  qa.images.forEach((im, i) => chip('🖼 ' + im.name, qa.images, i));
  updateLayout();
}
function qaMsg(text, bad) {
  const m = bubbleBody.querySelector('.qa .msg');
  if (!m) return;
  clearTimeout(qaMsgTimer);
  m.textContent = text;
  m.className = 'msg' + (bad ? ' bad' : '');
  m.hidden = false;
  if (!bad) qaMsgTimer = setTimeout(() => (m.hidden = true), 3000);
  updateLayout();
}
async function qaSubmit() {
  let title = qa.title.trim();
  let text = qa.text.trim();
  if (!title && text) {
    const lines = text.split('\n');
    title = lines[0].slice(0, 80);
    text = lines.slice(1).join('\n').trim();
  }
  if (!title) return qaMsg(T('还差一个标题哦：写在第一行，比如“明天下午3点交报告”'), true);
  let due = qa.date ? `${qa.date}T${qa.time || '18:00'}` : null;
  let priority = +qa.priority;
  let repeat = qa.repeat || null;
  // 标题里写了时间而表单没手动设：自动套用识别结果（和管理窗口一样）
  const r = parseQuick(title);
  if (r && (r.due || r.priority || r.repeat)) {
    title = r.title || title;
    if (!due && r.due) due = r.due;
    if (r.priority && priority === 2) priority = r.priority;
    if (r.repeat && !repeat) repeat = r.repeat;
  }
  if (repeat && !due) return qaMsg(T('选了重复，还差一个截止时间：第一次是什么时候？'), true);
  try {
    await window.api.addTask({ title, text, priority, due, repeat, links: qa.links, images: qa.images.map((i) => i.name) });
  } catch (err) {
    return qaMsg(T('没保存上：{e}', { e: (err && err.message) || err }), true);
  }
  Object.assign(qa, { title: '', text: '', priority: '2', repeat: '', date: '', time: '', links: [], images: [] });
  bubbleBody.dataset.mode = '';
  renderQuickAdd();
  qaMsg(T('已添加「{t}」', { t: title }) + (due ? ' · ' + T(nlpDescribe(new Date(due))) : ''));
  bubbleBody.querySelector('.qt')?.focus();
}

// ---------- 悬停宠物：两侧冒出「待办 / 速记 / 音乐 / 聊天」 ----------
let hmOn = false;
let hmShowTimer = 0;
let hmHideTimer = 0;
let musicTimer = 0;
function hoverMenu(overPet, overMenu) {
  if (dragging || down || resizing) return hideHmenu();
  if (overPet || overMenu) {
    clearTimeout(hmHideTimer);
    hmHideTimer = 0;
    if (!hmOn && !hmShowTimer && overPet) hmShowTimer = setTimeout(() => ((hmShowTimer = 0), showHmenu()), 350);
  } else {
    clearTimeout(hmShowTimer);
    hmShowTimer = 0;
    if (hmOn && !hmHideTimer) hmHideTimer = setTimeout(() => ((hmHideTimer = 0), hideHmenu()), 600);
  }
}
function showHmenu() {
  hmOn = true;
  hmState();
  placeHmenu();
  hmenu.classList.add('on');
}
function hideHmenu() {
  clearTimeout(hmShowTimer);
  hmShowTimer = 0;
  if (!hmOn) return;
  hmOn = false;
  hmenu.classList.remove('on');
}
function hmState() {
  const open = bubbleVisible();
  hmenu.querySelector('[data-k="todo"]').classList.toggle('on', open && bubbleMode !== 'add');
  hmenu.querySelector('[data-k="add"]').classList.toggle('on', open && bubbleMode === 'add');
  hmenu.querySelector('[data-k="music"]').classList.toggle('on', musicForced);
}
// 两列围在宠物身体两侧（上半身的高度）；一侧放不下就四个都放另一侧
function placeHmenu() {
  if (!hmOn) return;
  const items = [...hmenu.querySelectorAll('.hm')];
  const vis = visRect();
  const wa = env ? env.wa : null;
  const minX = Math.max(2, wa ? wa.x - env.x + 2 : 2);
  const maxX = Math.min(window.innerWidth - 2, wa ? wa.x + wa.width - env.x - 2 : 1e9);
  const minY = Math.max(2, wa ? wa.y - env.y + 2 : 2);
  const maxY = Math.min(window.innerHeight - 2, wa ? wa.y + wa.height - env.y - 2 : 1e9);
  const ws = items.map((b) => b.offsetWidth);
  const h = items[0].offsetHeight;
  const gap = 12;
  const cy = vis.top + (vis.bottom - vis.top) * 0.42;
  const wL = Math.max(ws[0], ws[1]);
  const wR = Math.max(ws[2], ws[3]);
  const leftOk = vis.left - gap - wL >= minX;
  const rightOk = vis.right + gap + wR <= maxX;
  const cols = leftOk && rightOk ? [[0, 1], [2, 3]] : rightOk ? [[], [0, 1, 2, 3]] : [[0, 1, 2, 3], []];
  cols.forEach((idx, side) => {
    const n = idx.length;
    idx.forEach((k, i) => {
      const off = i - (n - 1) / 2;
      const tuck = n > 2 ? Math.abs(off) * 10 : 0; // 四个一列时排成弧形
      let x = side === 0 ? vis.left - gap - ws[k] + tuck : vis.right + gap - tuck;
      x = Math.min(Math.max(x, minX), maxX - ws[k]);
      const y = Math.min(Math.max(cy + off * (h + 7) - h / 2, minY), maxY - h);
      items[k].style.left = Math.round(x) + 'px';
      items[k].style.top = Math.round(y) + 'px';
      items[k].style.transformOrigin = side === 0 ? 'right center' : 'left center';
    });
  });
}
hmenu.addEventListener('click', (e) => {
  const b = e.target.closest('.hm');
  if (!b) return;
  const k = b.dataset.k;
  if (k === 'todo') openBubbleMode('list');
  else if (k === 'add') openBubbleMode('add');
  else if (k === 'chat') window.api.quickOpen();
  else if (k === 'music') {
    musicForced = !musicForced;
    clearTimeout(musicTimer);
    // 没在放：露 20 秒（方便点播放），之后自己收起
    if (musicForced && !media.playing) musicTimer = setTimeout(() => ((musicForced = false), showMediaInfo(media), hmState()), 20000);
    showMediaInfo(media);
  }
  hmState();
});
function showBubble(auto) {
  clearTimeout(hideTimer);
  if (!bubbleVisible()) {
    cheerText = cheerPhrase();
    cheerDismissed = false;
    clearTimeout(cheerTimer);
    // cheerSeconds 为 0 时不自动消失，跟着任务对话框一起收起
    if (settings.cheerSeconds > 0) {
      cheerTimer = setTimeout(() => {
        cheerDismissed = true;
        renderCheer();
      }, settings.cheerSeconds * 1000);
    }
  }
  renderBubble();
  bubble.classList.remove('hidden');
  document.body.classList.remove('dim'); // 刚弹出时完全显示，没被悬停就几秒后变淡
  wake(false);
  renderCheer();
  updateLayout();
  if (auto) armHide();
  renderPet();
  hmState();
}
function hideBubble() {
  clearTimeout(hideTimer);
  focusId = null;
  bubble.classList.add('hidden');
  pinned = false;
  clearTimeout(cheerTimer);
  renderCheer();
  renderPet();
  hmState();
}
function armHide() {
  clearTimeout(hideTimer);
  if (!pinned && settings.bubbleSeconds > 0) hideTimer = setTimeout(hideBubble, settings.bubbleSeconds * 1000);
}
bubble.addEventListener('mouseenter', () => clearTimeout(hideTimer));
bubble.addEventListener('mouseleave', armHide);


// ---------- 防挡布局：按屏幕边缘自动换位 ----------
let down = null;
let resizing = false;
let bubbleResizing = null;
let bubbleMoving = null;
let lastInteractive = false;
const MIN_ROOM = 150; // 一侧至少要有这么多空间（压到最矮 120 + 间隙）才能放对话框
const GAP = 6;
const fits = (r) => {
  const wa = env.wa;
  return r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight &&
    env.x + r.left >= wa.x + 2 && env.x + r.right <= wa.x + wa.width - 2 &&
    env.y + r.top >= wa.y + 2 && env.y + r.bottom <= wa.y + wa.height - 2;
};

// 宠物“看得见”的范围：用图片不透明区域（主进程算好的包围盒），不是整个画布，这样对话框能挪进透明留白里
// 用 offset* 而不是 getBoundingClientRect：宠物身上的动画（摸头、律动、晃晕）有 transform，不能让周围的对话框跟着抖
function visRect() {
  const pr = petWrap.getBoundingClientRect();
  const node = sprite.hidden ? emoji : sprite;
  const r = { left: pr.left + node.offsetLeft, top: pr.top + node.offsetTop, width: node.offsetWidth, height: node.offsetHeight };
  const box = sprites._boxes && sprites._boxes[sprite.getAttribute('src')];
  if (!sprite.hidden && box) {
    return {
      left: r.left + box.l * r.width, right: r.left + box.r * r.width,
      top: r.top + box.t * r.height, bottom: r.top + box.b * r.height,
    };
  }
  if (!r.width) return pr;
  return { left: r.left, right: r.left + r.width, top: r.top, bottom: r.top + r.height };
}

// 对话框的位置 = 默认位置 + 用户偏移。优先级：一定要完整显示在屏幕内 > 不盖住宠物的可见部分
function positionBubble(off) {
  const wa = env.wa;
  const pr = petWrap.getBoundingClientRect();
  const vis = visRect();
  const br = bubble.getBoundingClientRect();
  const natL = br.left - appliedX;
  const natT = br.top - appliedY;
  const sL = env.x + natL;
  const sT = env.y + natT;
  const clamp = (v, lo, hi) => (hi < lo ? lo : Math.min(Math.max(v, lo), hi));
  const x = clamp(
    off.x,
    Math.max(wa.x + 4 - sL, 2 - natL),
    Math.min(wa.x + wa.width - 4 - (sL + br.width), window.innerWidth - 2 - (natL + br.width)),
  );
  // 窗口内、屏幕内能到的纵向范围
  const winMin = 2 - natT;
  const winMax = window.innerHeight - 2 - (natT + br.height);
  const scrMin = Math.max(winMin, wa.y + 2 - sT);
  const scrMax = Math.min(winMax, wa.y + wa.height - 2 - (sT + br.height));
  // 与宠物可见部分水平相交时，不能越过它
  const bl = natL + x;
  const overlapX = bl < vis.right && bl + br.width > vis.left;
  let lo = scrMin;
  let hi = scrMax;
  if (overlapX) {
    if (currentPos === 'above') hi = Math.min(hi, vis.top - 6 - (natT + br.height));
    else lo = Math.max(lo, vis.bottom + 6 - natT);
  }
  const y = lo > hi ? clamp(off.y, scrMin, scrMax) : clamp(off.y, lo, hi);
  appliedX = Math.round(x);
  appliedY = Math.round(y);
  bubble.style.transform = `translate(${appliedX}px, ${appliedY}px)`;
  const tail = (pr.left + pr.right) / 2 - (natL + appliedX);
  bubble.style.setProperty('--tail-x', Math.min(Math.max(tail, 22), br.width - 22) + 'px');
  positionCheer(); // 打气话叠在对话框外侧，跟着走
}
const savedOff = () => (settings.bubbleOff && settings.bubbleOff[currentPos]) || { x: 0, y: 0 };

let layoutBusy = false;
function applyEnv() {
  document.documentElement.style.setProperty('--zone', env.z + 'px');
  if (stage.dataset.side !== env.side) stage.dataset.side = env.side;
}
async function updateLayout() {
  if (!env || layoutBusy) return;
  layoutBusy = true;
  try {
    await doLayout();
  } finally {
    if (stage.style.visibility === 'hidden') {
      // 窗口换边时整体藏起来，等 DOM 排好、画面刷新后再显示，避免宠物闪到别处
      await new Promise((r) => setTimeout(r, 80)); // 不用 rAF：窗口被判定为遮挡时 rAF 会暂停，画面就一直藏着
      stage.style.visibility = '';
    }
    layoutBusy = false;
  }
}
async function doLayout() {
  applyEnv();
  placeHmenu();
  positionCheer();
  placeHint();
  placeRadio();
  if (!bubbleVisible() || bubbleResizing || bubbleMoving) return;
  const pr = petWrap.getBoundingClientRect();
  // 对话框高度上限；可用空间不够时压矮，空间够了自动恢复
  const cap = Math.min(settings.bubbleHeight, env.z - 30);
  const wa = env.wa;
  const roomAbove = env.y + pr.top - wa.y;
  const roomBelow = wa.y + wa.height - (env.y + pr.bottom);
  // 位置是“粘住”的：只有当前这一侧连最小尺寸都放不下时才自动换到另一侧，换过去之后不会再自己跳回来
  const pref = settings.bubblePos === 'below' ? 'below' : 'above';
  const room = { above: roomAbove, below: roomBelow };
  const other = pref === 'above' ? 'below' : 'above';
  let pos = pref;
  if (room[pref] < MIN_ROOM && room[other] > room[pref]) {
    pos = other;
    settings.bubblePos = other;
    window.api.setSettings({ bubblePos: other });
  }
  if (dragging || resizing) pos = env.side; // 拖动 / 缩放宠物的过程中不换边
  currentPos = pos;
  const eff = Math.max(120, Math.min(cap, room[pos] - 24));
  document.documentElement.style.setProperty('--bubble-h-eff', eff + 'px');
  if (pos !== env.side) {
    // 窗口换边：先藏起对话框，等主进程把窗口移好、宠物位置不变后再摆放
    stage.style.visibility = 'hidden';
    await window.api.setSide(pos);
    env = await window.api.getEnv();
    applyEnv();
    appliedX = appliedY = 0;
    bubble.style.transform = '';
  }
  const zone = pos === 'above' ? zoneTop : zoneBottom;
  if (bubble.parentElement !== zone) {
    zone.append(bubble);
    appliedX = appliedY = 0;
    bubble.style.transform = '';
  }
  bubble.classList.toggle('below', pos === 'below');
  positionBubble(savedOff());
  bubble.style.visibility = '';
}
// 窗口位置 / 屏幕信息轮询：拖动、缩放、调对话框时 150ms 一次保证跟手；平时 1 秒一次就够（省 CPU）
const busyLayout = () => dragging || resizing || down || bubbleMoving || bubbleResizing || stage.style.visibility === 'hidden';
let lastEnvKey = '';
let envTimer = 0;
let envPolling = false;
// 开始拖动 / 缩放时立刻切到快速轮询，不用等满 1 秒
function kickEnv() {
  if (envPolling) return;
  clearTimeout(envTimer);
  pollEnv();
}
async function pollEnv() {
  envPolling = true;
  try {
    // 保险：任何情况下藏起来的画面都不能一直不显示
    if (!layoutBusy && stage.style.visibility === 'hidden') stage.style.visibility = '';
    if (resizing || layoutBusy) return; // 缩放过程中锁定按钮位置；换边过程中不许用旧快照覆盖 env
    const snap = await window.api.getEnv();
    if (layoutBusy) return; // 等待期间开始了换边：这份快照已过时，丢弃
    env = snap;
    // 平时位置没变、也没有对话框 / 提醒要摆放，就不重排（重排要读很多元素尺寸）
    const k = snap && JSON.stringify(snap);
    if (k === lastEnvKey && !busyLayout() && !bubbleVisible() && !reminder) return;
    lastEnvKey = k;
    updateLayout();
  } finally {
    envPolling = false;
    envTimer = setTimeout(pollEnv, busyLayout() ? 150 : 1000);
  }
}
pollEnv();

// ---------- 交互：拖动 / 缩放 / 点击 / 穿透 ----------
petWrap.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  down = { sx: e.screenX, sy: e.screenY, moved: false };
  kickEnv();
});
// 对话框：按住边框（内容以外的地方，或标题、分组标题这类不能点的字）拖动；远离宠物那一侧的角上缩放
const MOVE_HANDLE = '.head, .head > span:not(.link), .bcal-sec, .bcal-sec > span, .foot, .qa-head, .qa-head > span:not(.x)';
bubble.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const t = e.target;
  const corner = t.closest('.bcorner');
  if (corner) {
    e.stopPropagation();
    e.preventDefault();
    clearTimeout(hideTimer);
    bubbleResizing = {
      x: e.clientX, y: e.clientY,
      w: bubble.offsetWidth, h: bubbleBody.offsetHeight + 24,
      sx: corner.dataset.c.includes('r') ? 1 : -1,
      sy: currentPos === 'above' ? -1 : 1,
    };
    bubble.classList.add('resizing');
    return;
  }
  const onScrollbar = t === bubbleBody && e.offsetX > bubbleBody.clientWidth;
  if (!(t === bubble || (t === bubbleBody && !onScrollbar) || t.matches(MOVE_HANDLE))) return;
  e.preventDefault();
  clearTimeout(hideTimer);
  bubbleMoving = { x: e.clientX, y: e.clientY, ox: appliedX, oy: appliedY };
  bubble.classList.add('moving');
});
window.addEventListener('mousemove', (e) => {
  const hov = document.elementFromPoint(e.clientX, e.clientY);
  wake(!!(hov && hov.closest('#bubble, #petWrap, #radio, #hmenu')) || !!(bubbleMoving || bubbleResizing || dragging || resizing));
  if (bubbleMoving) {
    const m = bubbleMoving;
    positionBubble({ x: m.ox + e.clientX - m.x, y: m.oy + e.clientY - m.y });
    return;
  }
  if (bubbleResizing) {
    const r = bubbleResizing;
    settings.bubbleWidth = Math.round(Math.min(Math.max(r.w + 2 * r.sx * (e.clientX - r.x), 200), 370));
    settings.bubbleHeight = Math.round(Math.min(Math.max(r.h + r.sy * (e.clientY - r.y), 120), 480));
    applyBubbleVars();
    positionCheer();
    return;
  }
  if (resizing) return;
  if (down) {
    if (!down.moved && Math.hypot(e.screenX - down.sx, e.screenY - down.sy) > 4) {
      down.moved = true;
      dragging = true;
      petWrap.classList.add('dragging');
      hideHmenu();
      window.api.dragStart(); // 之后由主进程跟随鼠标
      renderPet();
    }
    if (dragging) careOnDragMove(e);
    return;
  }
  careOnHover(e, !!(hov && hov.closest('#petWrap')));
  hoverMenu(!!(hov && hov.closest('#petWrap')), !!(hmOn && hov && hov.closest('#hmenu .hm')));
  // 透明区域鼠标穿透
  const t = document.elementFromPoint(e.clientX, e.clientY);
  const interactive = !!(t && (t.closest('#bubble') || t.closest('#petWrap') || t.closest('#cheer') || (hmOn && t.closest('#hmenu .hm'))));
  if (interactive !== lastInteractive) {
    lastInteractive = interactive;
    window.api.ignoreMouse(!interactive);
  }
});
window.addEventListener('mouseup', () => {
  if (bubbleMoving) {
    bubbleMoving = null;
    bubble.classList.remove('moving');
    settings.bubbleOff = { ...settings.bubbleOff, [currentPos]: { x: appliedX, y: appliedY } };
    window.api.setSettings({ bubbleOff: settings.bubbleOff });
    return;
  }
  if (bubbleResizing) {
    bubbleResizing = null;
    bubble.classList.remove('resizing');
    window.api.setSettings({ bubbleWidth: settings.bubbleWidth, bubbleHeight: settings.bubbleHeight });
    return;
  }
  if (resizing) {
    resizing = false;
    petWrap.classList.remove('resizing');
    window.api.loopEnd();
    return;
  }
  if (!down) return;
  const wasDrag = down.moved;
  down = null;
  if (wasDrag) {
    dragging = false;
    petWrap.classList.remove('dragging');
    window.api.loopEnd();
    renderPet();
    careOnDrop();
  } else if (bubbleVisible()) {
    hideBubble();
  } else {
    pinned = true;
    showBubble(false);
  }
});
petWrap.addEventListener('wheel', (e) => {
  e.preventDefault();
  window.api.resizeBy(e.deltaY < 0 ? 12 : -12);
});
petWrap.addEventListener('dblclick', () => window.api.openManager());
petWrap.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  window.api.petMenu();
});

// ---------- 数据同步 ----------
function applyBubbleVars() {
  const root = document.documentElement.style;
  root.setProperty('--bubble-w', settings.bubbleWidth + 'px');
  root.setProperty('--bubble-h', settings.bubbleHeight + 'px');
  root.setProperty('--bubble-h-eff', settings.bubbleHeight + 'px');
}
function applySettings() {
  if (i18nSettings(settings) && typeof bubbleVisible === 'function' && bubbleVisible()) setTimeout(renderBubble); // 语言 / 身份变了
  document.documentElement.dataset.theme = settings.bubbleTheme === 'dark' ? 'dark' : 'light';
  document.documentElement.style.setProperty('--pet-h', settings.petHeight + 'px');
  applyBubbleVars();
  careSettingsChanged();
  renderCheer();
}
window.api.onTasks((t) => {
  tasks = t;
  renderHint();
  if (bubbleVisible()) renderBubble();
  renderPet();
  careOnData(); // 新任务 / 改了截止时间：立刻重算提醒
});
window.api.onSettings((s) => {
  if (bubbleResizing || bubbleMoving) return;
  settings = s;
  applySettings();
  if (s.dimEnabled === false) wake(true);
  placeRadio();
  if (bubbleVisible()) renderBubble();
});
window.api.onSprites((s) => {
  sprites = s;
  renderPet(true);
});
if (window.api.onVoiceState) window.api.onVoiceState((v) => {
  voiceOn = !!(v && v.on);
  renderPet(true);
});
window.api.onCourses((c) => {
  courses = c;
  if (bubbleVisible()) renderBubble();
  careOnData();
});
window.api.onPersona((p) => {
  persona = p;
  renderPet(true);
  if (bubbleVisible()) renderBubble();
});
window.api.onZone((z) => document.documentElement.style.setProperty('--zone', z + 'px'));
window.api.onToggleBubble(() => (bubbleVisible() ? hideBubble() : ((pinned = true), showBubble(false))));

(async () => {
  [tasks, settings, sprites, courses, persona] = await Promise.all([window.api.getTasks(), window.api.getSettings(), window.api.getSprites(), window.api.getCourses(), window.api.getPersona()]);
  applySettings();
  renderPet(true);
  renderHint();
  careStart();
})();
