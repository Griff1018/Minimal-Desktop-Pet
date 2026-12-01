// 速记窗口：全局快捷键呼出，一句话记任务；剪贴板速记时带入复制的文字。
// 一行一条，用 nlp.js 的规则识别；开启了 AI 时可按 Tab 让 AI 把整段话拆成任务。
const q = document.getElementById('q');
const list = document.getElementById('list');
const msg = document.getElementById('msg');
const card = document.getElementById('card');
let settings = {};
let aiItems = null; // AI 拆出来的任务（改了文字就作废）
let aiBusy = false;
const esc = (s) => String(s).replace(/[<&>]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' })[c]);
const aiOn = () => settings.aiProvider && settings.aiProvider !== 'off';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const chip = (text, cls) => el('span', 'chip' + (cls ? ' ' + cls : ''), text);

// 规则识别：一行一条，去掉行首的序号 / 项目符号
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
const items = () => aiItems || ruleItems(q.value.trim());

function setMsg(html) {
  msg.innerHTML = html;
  fit();
}
function defaultMsg() {
  const text = q.value.trim();
  const parts = ['<kbd>Enter</kbd> 记下', '<kbd>Shift+Enter</kbd> 换行', '<kbd>Esc</kbd> 关闭'];
  if (aiOn()) parts.splice(1, 0, aiItems ? '<span class="ok">✨ AI 已拆好</span>' : '<span class="ai" id="aiBtn"><kbd>Tab</kbd> ✨ AI 拆解</span>');
  else if (text.length > 40) parts.splice(1, 0, '长段落可在设置里开启 AI 拆解');
  setMsg(parts.join(' · '));
  const b = document.getElementById('aiBtn');
  if (b) b.onclick = runAi;
}

function render() {
  list.replaceChildren();
  const arr = q.value.trim() ? items() : [];
  arr.forEach((t, i) => {
    const row = el('div', 'item');
    row.append(chip('📝 ' + t.title, 'title'));
    const past = t.due && new Date(t.due) <= new Date();
    row.append(t.due ? chip('📅 ' + nlpDescribe(new Date(t.due)) + (past ? '（已过）' : ''), past ? 'past' : '') : chip('📅 不设截止'));
    if (t.repeat) row.append(chip('🔁 ' + repeatLabel(t.repeat)));
    row.append(chip(t.priority === 3 ? '🔴 高' : t.priority === 1 ? '🟢 低' : '🟡 中'));
    if (arr.length > 1) {
      const x = el('span', 'x', '×');
      x.title = '不要这条';
      x.onclick = () => {
        if (!aiItems) {
          // 规则模式：删掉对应那一行
          const lines = q.value.split('\n').filter((l) => l.trim().length >= 2);
          lines.splice(i, 1);
          q.value = lines.join('\n');
        } else aiItems.splice(i, 1);
        render();
      };
      row.append(x);
    }
    if (t.note) row.append(el('div', 'note', t.note));
    list.append(row);
  });
  defaultMsg();
}

// 输入框随内容长高，窗口跟着卡片高度变
function grow() {
  q.style.height = 'auto';
  q.style.height = Math.min(q.scrollHeight, 160) + 'px';
}
let lastH = 0;
function fit() {
  const h = card.offsetHeight + 16;
  if (Math.abs(h - lastH) > 2) {
    lastH = h;
    window.api.quickResize(h);
  }
}
new ResizeObserver(fit).observe(card);

q.addEventListener('input', () => {
  aiItems = null;
  grow();
  render();
});

async function runAi() {
  const text = q.value.trim();
  if (!text || aiBusy || !aiOn()) return;
  aiBusy = true;
  setMsg('✨ AI 正在拆解…');
  const r = await window.api.aiParse(text);
  aiBusy = false;
  if (r.error) {
    setMsg(`<span class="err">AI 拆解失败：${esc(r.error)}</span>（仍可按 Enter 用普通识别记下）`);
    return;
  }
  aiItems = r.tasks.length ? r.tasks : null;
  render();
  if (!r.tasks.length) setMsg('AI 没找到要做的事，可以直接按 Enter 按原文记下');
}

async function submit() {
  const arr = q.value.trim() ? items() : [];
  if (!arr.length) return window.api.quickClose();
  for (const t of arr) await window.api.addTask({ title: t.title, text: t.note || '', priority: t.priority, due: t.due, repeat: t.repeat, source: 'quick' });
  q.value = '';
  aiItems = null;
  grow();
  render();
  window.api.quickClose();
}

q.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape') window.api.quickClose();
  else if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submit();
  } else if (e.key === 'Tab' && aiOn()) {
    e.preventDefault();
    runAi();
  }
});

const applySettings = (s) => {
  settings = s;
  document.documentElement.dataset.theme = s.bubbleTheme === 'dark' ? 'dark' : 'light';
  document.getElementById('hot').textContent = [s.quickAddKey && '速记 ' + s.quickAddKey, s.clipKey && '剪贴板 ' + s.clipKey].filter(Boolean).join(' · ');
  render();
};
window.api.onSettings(applySettings);
window.api.getSettings().then(applySettings);
// 每次被呼出：带入剪贴板文字（剪贴板速记）或清空，然后聚焦
window.api.onQuickShow((p) => {
  q.value = (p && p.text) || '';
  aiItems = null;
  grow();
  render();
  q.focus();
  q.setSelectionRange(q.value.length, q.value.length);
  // 剪贴板速记带进来的是一大段话（群通知、邮件）且开了 AI：直接帮你拆
  if (p && p.text && aiOn() && p.text.length > 30) runAi();
});
q.focus();
