// 聊天窗口：和宠物打字 / 语音聊天（像社交软件的私信）。
//   /task <内容>   记任务（可多行，一行一条；开了 AI 且是一大段话时让 AI 拆成多条）
//   /help          看有哪些命令
//   /clear         清空聊天记录
//   其他文字        开了 AI：按秘书人设（persona 的 aiPrompt）聊天；没开：提示去开，像任务的话顺手问要不要记下
// 聊天记录只存在本机（localStorage 的 chat.log，最多 200 条）。台词都走 persona（L()）。
const $ = (id) => document.getElementById(id);
const q = $('q');
const logEl = $('log');
let settings = {};
let persona = { name: '小秘书', userCall: '你', lines: {}, emoji: {} };
let sprites = {};
let tasks = [];
let busy = false;

// ---------- 台词 ----------
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function fillText(s, vars = {}) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : k === 'name' ? persona.name : k === 'user' ? persona.userCall : m));
}
function L(key, vars) {
  const a = persona.lines[key];
  return a && a.length ? fillText(pick(a), vars) : '';
}
const aiOn = () => settings.aiProvider && settings.aiProvider !== 'off';
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---------- 聊天记录 ----------
const LOG_KEY = 'chat.log';
let log = [];
try {
  log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
} catch {}
const saveLog = () => localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-200)));
function add(m) {
  m.t = Date.now();
  log.push(m);
  saveLog();
  render();
  return m;
}
const dayOf = (t) => new Date(t).toDateString();
function dayLabel(t) {
  const d = new Date(t);
  const today = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === today.toDateString()) return '今天 ' + hm;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}
function taskCard(m) {
  const c = el('div', 'card' + (m.undone ? ' undone' : ''));
  c.append(el('div', 't', '📝 ' + m.task.title));
  const meta = el('div', 'meta');
  meta.append(el('span', 'c-tag', m.task.due ? '📅 ' + T(nlpDescribe(new Date(m.task.due))) : '📅 不设截止'));
  if (m.task.repeat) meta.append(el('span', 'c-tag', '🔁 ' + repeatLabel(m.task.repeat)));
  if (m.task.priority === 3) meta.append(el('span', 'c-tag', '🔴 高'));
  if (m.task.priority === 1) meta.append(el('span', 'c-tag', '🟢 低'));
  c.append(meta);
  if (!m.undone) {
    const acts = el('div', 'acts');
    const undo = el('button', 'chipbtn', '撤销');
    undo.onclick = async () => {
      await window.api.deleteTask(m.task.id);
      m.undone = true;
      saveLog();
      add({ who: 'pet', text: L('chatUndo') || '好，划掉啦' });
    };
    acts.append(undo);
    c.append(acts);
  }
  return c;
}
function render() {
  logEl.replaceChildren();
  let lastDay = '';
  let lastT = 0;
  for (const m of log) {
    if (dayOf(m.t) !== lastDay || m.t - lastT > 30 * 60000) logEl.append(el('div', 'day', dayLabel(m.t)));
    lastDay = dayOf(m.t);
    lastT = m.t;
    if (m.kind === 'task') {
      logEl.append(taskCard(m));
      continue;
    }
    const b = el('div', 'msg ' + (m.who === 'me' ? 'me' : 'pet') + (m.cmd ? ' cmd' : '') + (m.err ? ' err' : ''), m.text);
    if (m.who === 'me' || m.ai) b.dataset.noi18n = ''; // 自己说的话、AI 的回复不翻译
    if (m.suggest && !m.used) {
      const acts = el('div', 'acts');
      const yes = el('button', 'chipbtn', '📝 记下来');
      yes.onclick = () => {
        m.used = true;
        saveLog();
        addTasks(m.suggest);
      };
      acts.append(yes);
      b.append(acts);
    }
    logEl.append(b);
  }
  if (busy) logEl.append(el('div', 'msg pet typing', '正在输入…'));
  logEl.scrollTop = logEl.scrollHeight;
}

// ---------- 记任务 ----------
function ruleItems(text) {
  return text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.、)）]|[（(]\d+[)）])\s*/, '').trim())
    .filter((l) => l.length >= 2)
    .slice(0, 30)
    .map((l) => {
      const r = parseQuick(l);
      return { title: r.title, due: r.due, priority: r.priority || 2, repeat: r.repeat, note: '' };
    });
}
async function addTasks(text) {
  let items = ruleItems(text);
  // 一大段话（群通知、邮件）且开了 AI：让 AI 拆
  if (aiOn() && (text.length > 30 || items.length > 1)) {
    setBusy(true);
    const r = await window.api.aiParse(text);
    setBusy(false);
    if (!r.error && r.tasks.length) items = r.tasks;
  }
  if (!items.length) return add({ who: 'pet', text: '要记什么呢？在 /task 后面写上内容就好～' });
  for (const t of items) {
    const task = await window.api.addTask({ title: t.title, text: t.note || '', priority: t.priority, due: t.due, repeat: t.repeat, source: 'chat' });
    const when = t.due ? T('（{d}）', { d: T(nlpDescribe(new Date(t.due))) + (t.repeat ? ' · 🔁 ' + repeatLabel(t.repeat) : '') }) : '';
    add({ who: 'pet', text: L('added', { title: t.title, when }) || '记下啦' });
    add({ who: 'pet', kind: 'task', task: { id: task && task.id, title: t.title, due: t.due, repeat: t.repeat, priority: t.priority } });
  }
}

// ---------- 聊天 ----------
function setBusy(v) {
  busy = v;
  $('status').textContent = v ? '正在输入…' : '在线';
  $('status').classList.toggle('busy', v);
  render();
}
async function context() {
  // 给 AI 的背景：现在几点、待办、今天的日程（只在本机，发给本机的 Ollama）
  tasks = await window.api.getTasks();
  const cs = await window.api.getCourses();
  const now = new Date();
  const wd = LANG === 'en' ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()] : '星期' + '日一二三四五六'[now.getDay()];
  const pend = tasks.filter((t) => !t.done).slice(0, 8).map((t) => `- ${taskTitle(t)}${t.due ? T('（{d}截止）', { d: T(nlpDescribe(new Date(t.due))) }) : ''}`);
  const today = coursesOnDate(cs, dateToKey(now)).map((c) => `- ${c.start}-${c.end} ${c.name}`);
  return [
    fillText(L('aiPrompt') || T('你是{user}的桌面小秘书{name}。')),
    T('现在是 {d} {t}（{w}）。', { d: `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`, t: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, w: wd }),
    pend.length ? T('{u}的待办：\n{list}', { u: persona.userCall, list: pend.join('\n') }) : T('{u}现在没有待办。', { u: persona.userCall }),
    today.length ? T('今天的日程：\n{list}', { list: today.join('\n') }) : '',
    T('用中文回复，口语化，一般不超过 3 句，不要用 markdown 和列表符号。如果对方让你记事，提醒他用 /task 开头。'),
  ].filter(Boolean).join('\n\n');
}
async function chat(text) {
  const parsed = parseQuick(text);
  const looksLikeTask = !!parsed.due && text.length <= 60;
  if (!aiOn()) {
    if (looksLikeTask) return add({ who: 'pet', text: L('chatSuggestTask') || '要我记下来吗？', suggest: text });
    return add({ who: 'pet', text: L('chatNoAi') });
  }
  setBusy(true);
  const history = log.filter((m) => !m.kind && !m.cmd && !m.err).slice(-12).map((m) => ({ role: m.who === 'me' ? 'user' : 'assistant', content: m.text }));
  const r = await window.api.aiChat([{ role: 'system', content: await context() }, ...history]);
  setBusy(false);
  if (r.error) return add({ who: 'pet', err: true, text: L('chatAiError', { error: r.error }) || r.error });
  add({ who: 'pet', ai: true, text: r.text || '……', suggest: looksLikeTask ? text : undefined });
}

// /focus [分钟] [关键词]：开始专注（关键词匹配任务标题，没写就让宠物挑最该做的）；/focus stop 结束
async function focusCmd(rest) {
  const f = await window.api.focusGet();
  if (/^(stop|end|结束|停)/i.test(rest.trim())) {
    if (!f || !f.active) return add({ who: 'pet', text: '现在没有在专注哦～' });
    window.api.focusStop();
    return add({ who: 'pet', text: `好，「${f.title}」这轮先到这里～` });
  }
  const m = /(\d{1,3})/.exec(rest);
  const minutes = m ? Math.min(Math.max(+m[1], 1), 240) : +settings.focusMinutes || 25;
  const kw = rest.replace(/\d{1,3}\s*(分钟|分|min|m)?/i, '').trim().toLowerCase();
  tasks = await window.api.getTasks();
  const t = kw ? tasks.find((x) => !x.done && taskTitle(x).toLowerCase().includes(kw)) : null;
  if (kw && !t) return add({ who: 'pet', text: `没找到「${kw}」这件事，换个关键词？或者直接 /focus ${minutes} 让我挑一件～` });
  window.api.focusStart(t ? t.id : null, minutes);
  add({ who: 'pet', text: t ? `开工！专注「${taskTitle(t)}」${minutes} 分钟，我帮你盯着 🧐` : `开工！专注 ${minutes} 分钟，我挑了现在最该做的那件 🧐` });
}

const COMMANDS = [
  { cmd: '/task', desc: '记任务（可多行，一行一条）', ins: '/task ' },
  { cmd: '/focus', desc: '开始专注：/focus 45 报告　结束：/focus stop', ins: '/focus ' },
  { cmd: '/help', desc: '看看能做什么', ins: '/help' },
  { cmd: '/clear', desc: '清空聊天记录', ins: '/clear' },
];
async function send(raw) {
  const text = (raw ?? q.value).trim();
  if (!text || busy) return;
  q.value = '';
  grow();
  hideCmds();
  const m = /^\/(\w+)\s*([\s\S]*)$/.exec(text);
  if (m) {
    const [, cmd, rest] = m;
    add({ who: 'me', text, cmd: true });
    if (cmd === 'task' || cmd === 't') return addTasks(rest);
    if (cmd === 'focus' || cmd === 'f') return focusCmd(rest);
    if (cmd === 'clear') {
      log = [];
      saveLog();
      return greet();
    }
    if (cmd === 'help') return add({ who: 'pet', text: COMMANDS.map((c) => `${c.cmd}  ${T(c.desc)}`).join('\n') + T('\n\n直接打字或按 🎤 说话就能聊天') + (aiOn() ? '' : T('（聊天要先在设置里开启 AI）')) });
    return add({ who: 'pet', text: `不认识「/${cmd}」这个命令，输入 /help 看看有哪些～` });
  }
  add({ who: 'me', text });
  return chat(text);
}

// ---------- 输入框 ----------
function grow() {
  q.style.height = 'auto';
  q.style.height = Math.min(q.scrollHeight, 120) + 'px';
  $('send').disabled = !q.value.trim();
}
let cmdIdx = 0;
function showCmds() {
  const v = q.value;
  const box = $('cmds');
  if (!/^\/\w*$/.test(v)) return hideCmds();
  const list = COMMANDS.filter((c) => c.cmd.startsWith(v));
  if (!list.length) return hideCmds();
  cmdIdx = Math.min(cmdIdx, list.length - 1);
  box.replaceChildren(
    ...list.map((c, i) => {
      const d = el('div', i === cmdIdx ? 'on' : '');
      d.append(el('code', '', c.cmd), el('span', '', c.desc));
      d.onmousedown = (e) => {
        e.preventDefault();
        q.value = c.ins;
        grow();
        hideCmds();
      };
      return d;
    }),
  );
  box.hidden = false;
  box.list = list;
}
function hideCmds() {
  $('cmds').hidden = true;
  cmdIdx = 0;
}
q.addEventListener('input', () => {
  grow();
  showCmds();
});
q.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const box = $('cmds');
  if (!box.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    cmdIdx = (cmdIdx + (e.key === 'ArrowDown' ? 1 : -1) + box.list.length) % box.list.length;
    return showCmds();
  }
  if (!box.hidden && (e.key === 'Tab' || (e.key === 'Enter' && box.list[cmdIdx].ins.endsWith(' ')))) {
    e.preventDefault();
    q.value = box.list[cmdIdx].ins;
    grow();
    return hideCmds();
  }
  if (e.key === 'Escape') return window.api.quickClose();
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});
$('send').onclick = () => send();
$('close').onclick = () => window.api.quickClose();
$('clear').onclick = () => {
  if (!confirm('清空所有聊天记录？（任务不受影响）')) return;
  log = [];
  saveLog();
  greet();
};
document.querySelectorAll('[data-ins]').forEach((b) => (b.onclick = () => {
  q.value = b.dataset.ins + q.value.replace(/^\/\w+\s*/, '');
  grow();
  q.focus();
}));

// ---------- 语音：录音立绘 + 识别出的文字 ----------
let vFinal = '';
let vPartial = '';
let vOn = false;
const voiceLang = () => (settings.lang === 'en' ? 'en-US' : 'zh-CN');
function renderVoice() {
  const box = $('vtext');
  box.replaceChildren();
  if (!vFinal && !vPartial) box.append(el('span', 'ph', vOn ? '…' : '还没有听到内容'));
  if (vFinal) box.append(document.createTextNode(vFinal));
  if (vPartial) box.append(el('span', 'partial', (vFinal ? ' ' : '') + vPartial));
  box.scrollTop = box.scrollHeight;
  $('stage').classList.toggle('on', vOn);
  $('vtitle').textContent = vOn ? L('chatListen') || '我在听～' : '说完啦';
  $('vtask').disabled = $('vsend').disabled = !vFinal.trim() && !vPartial.trim();
}
function stageArt() {
  const url = (sprites.listen || sprites.talk || sprites.idle || [])[0];
  const st = $('stage');
  st.replaceChildren();
  if (url) {
    const img = el('img');
    img.src = url;
    st.append(img);
  } else st.append(el('span', 'emoji', (persona.emoji && (persona.emoji.listen || persona.emoji.talk)) || '🎧'));
}
async function startVoice() {
  vFinal = '';
  vPartial = '';
  $('verr').hidden = true;
  stageArt();
  $('voice').hidden = false;
  vOn = true;
  renderVoice();
  const r = await window.api.voiceStart(voiceLang());
  if (r && r.error) voiceError(r.error);
}
function voiceError(msg) {
  vOn = false;
  $('verr').textContent = msg;
  $('verr').hidden = false;
  renderVoice();
}
async function finishVoice(action) {
  const text = (vFinal + (vPartial ? ' ' + vPartial : '')).trim();
  if (vOn) await window.api.voiceStop();
  vOn = false;
  $('voice').hidden = true;
  if (!text || action === 'cancel') return q.focus();
  if (action === 'task') send('/task ' + text);
  else send(text);
}
$('mic').onclick = startVoice;
$('vtask').onclick = () => finishVoice('task');
$('vsend').onclick = () => finishVoice('send');
$('vcancel').onclick = () => finishVoice('cancel');
window.api.onVoiceText((p) => {
  if (!p || $('voice').hidden) return;
  if (p.final) {
    vFinal += (vFinal ? ' ' : '') + p.text;
    vPartial = '';
  } else vPartial = p.text;
  renderVoice();
});
window.api.onVoiceState((s) => {
  if ($('voice').hidden || !s) return;
  if (s.error) return voiceError(s.error);
  vOn = !!s.on;
  renderVoice();
});

// ---------- 外观、启动 ----------
function applyAvatar() {
  const url = (sprites.idle || sprites.talk || [])[0];
  const a = $('avatar');
  a.style.backgroundImage = url ? `url("${url}")` : '';
  a.textContent = url ? '' : (persona.emoji && persona.emoji.idle) || '😺';
  $('name').textContent = persona.name;
}
function greet() {
  if (!log.length) add({ who: 'pet', text: L('chatHello') || '找我呀？' });
  else render();
}
const applySettings = (s) => {
  settings = s;
  i18nSettings(s);
  document.documentElement.dataset.theme = s.bubbleTheme === 'dark' ? 'dark' : 'light';
  $('hot').textContent = s.quickAddKey ? `随时按 ${s.quickAddKey} 找我` : '';
};
window.api.onSettings(applySettings);
window.api.onPersona((p) => {
  persona = p;
  applyAvatar();
});
window.api.onSprites((s) => {
  sprites = s || {};
  applyAvatar();
});
// 每次被呼出：剪贴板速记带进来的文字放进输入框（前面加 /task），然后聚焦
window.api.onQuickShow((p) => {
  if (p && p.text) {
    q.value = '/task ' + p.text;
    grow();
  }
  q.focus();
  q.setSelectionRange(q.value.length, q.value.length);
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('voice').hidden) finishVoice('cancel');
});
(async () => {
  applySettings(await window.api.getSettings());
  persona = await window.api.getPersona();
  sprites = (await window.api.getSprites()) || {};
  applyAvatar();
  greet();
  q.focus();
})();
