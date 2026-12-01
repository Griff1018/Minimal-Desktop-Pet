// 界面文字：中 / 英两种语言，加上“学生 / 上班族”两种身份的不同说法。
//   t('键名', {占位符})：先找「键名.身份」（如 ev.work），再找「键名」；当前语言没有就用中文
//   HTML 里：data-i18n="键名" 换文字、data-i18n-ph 换 placeholder、data-i18n-title 换 title，调用 i18nApply() 生效
// 秘书的台词不在这里，在 persona（persona.default.json / persona.default.en.json）。
const I18N = {
  zh: {
    // 身份相关的说法
    ev: '课程', 'ev.work': '日程',
    evs: '课程表', 'evs.work': '日程表',
    'ev.add': '＋ 添加课程', 'ev.add.work': '＋ 添加日程',
    'ev.teacher': '老师', 'ev.teacher.work': '参与人',
    'ev.place': '教室 / 地点', 'ev.place.work': '地点',
    'ev.showOnCal': '显示课程', 'ev.showOnCal.work': '显示日程',
    'mode.student': '学生', 'mode.work': '上班族',

    // 日历：月 / 周
    'cal.month': '月', 'cal.week': '周', 'cal.today': '今天', 'cal.thisWeek': '本周',
    'wk.planTitle': '拖到日历里排专注',
    'wk.planHint': '把待办拖到某个时段，就排好一个专注块；到点宠物会叫你开工。点空白处可以新建。',
    'wk.noTasks': '没有待办 🎉',
    'wk.legend.ev': '课程', 'wk.legend.ev.work': '日程',
    'wk.legend.block': '计划专注', 'wk.legend.done': '已专注', 'wk.legend.task': '截止',
    'wk.newAt': '{day} {time}',
    'wk.newPh': '写点什么…',
    'wk.asEvent': '📅 日程', 'wk.asEvent.student': '📅 课程',
    'wk.asTask': '📌 待办（截止这时）',
    'wk.asBlock': '🧐 专注块',
    'wk.dur': '时长',
    'wk.mins': '{n} 分钟',
    'wk.blockStart': '▶ 现在开始',
    'wk.delete': '删除',
    'wk.focusLabel': '🧐 {title}',
    'wk.doneLabel': '✓ 专注 {n} 分',
    'wk.free': '自由专注',
    'wk.needTitle': '先写个名字～',
    days: ['一', '二', '三', '四', '五', '六', '日'],
  },
  en: {
    ev: 'Class', 'ev.work': 'Event',
    evs: 'Timetable', 'evs.work': 'Schedule',
    'ev.add': '＋ Add class', 'ev.add.work': '＋ Add event',
    'ev.teacher': 'Teacher', 'ev.teacher.work': 'People',
    'ev.place': 'Room / place', 'ev.place.work': 'Place',
    'ev.showOnCal': 'Show classes', 'ev.showOnCal.work': 'Show events',
    'mode.student': 'Student', 'mode.work': 'Working',

    'cal.month': 'Month', 'cal.week': 'Week', 'cal.today': 'Today', 'cal.thisWeek': 'This week',
    'wk.planTitle': 'Drag to plan focus time',
    'wk.planHint': 'Drop a to-do on a time slot to plan a focus block; your pet will call you when it starts. Click an empty slot to add something.',
    'wk.noTasks': 'Nothing to do 🎉',
    'wk.legend.ev': 'Class', 'wk.legend.ev.work': 'Event',
    'wk.legend.block': 'Planned focus', 'wk.legend.done': 'Focused', 'wk.legend.task': 'Due',
    'wk.newAt': '{day} {time}',
    'wk.newPh': 'What is it…',
    'wk.asEvent': '📅 Event', 'wk.asEvent.student': '📅 Class',
    'wk.asTask': '📌 To-do (due then)',
    'wk.asBlock': '🧐 Focus block',
    'wk.dur': 'Length',
    'wk.mins': '{n} min',
    'wk.blockStart': '▶ Start now',
    'wk.delete': 'Delete',
    'wk.focusLabel': '🧐 {title}',
    'wk.doneLabel': '✓ Focused {n} min',
    'wk.free': 'Free focus',
    'wk.needTitle': 'Give it a name first~',
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  },
};
let LANG = 'zh';
let USER_MODE = 'student';
let i18nReady = false; // 第一次拿到设置时一定要套一遍（HTML 里的 data-i18n 默认文字可能是空的）
function t(key, vars) {
  const d = I18N[LANG] || I18N.zh;
  let s = d[key + '.' + USER_MODE] ?? d[key] ?? I18N.zh[key + '.' + USER_MODE] ?? I18N.zh[key] ?? key;
  if (vars && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}
function i18nApply(root) {
  const r = root || document;
  r.querySelectorAll('[data-i18n]').forEach((e) => (e.textContent = t(e.dataset.i18n)));
  r.querySelectorAll('[data-i18n-ph]').forEach((e) => (e.placeholder = t(e.dataset.i18nPh)));
  r.querySelectorAll('[data-i18n-title]').forEach((e) => (e.title = t(e.dataset.i18nTitle)));
}
// 设置变了就调用：返回 true 表示语言或身份变了（页面据此重画）
function i18nSettings(s) {
  const lang = s.lang === 'en' ? 'en' : 'zh';
  const mode = s.userMode === 'work' ? 'work' : 'student';
  if (i18nReady && lang === LANG && mode === USER_MODE) return false;
  i18nReady = true;
  LANG = lang;
  USER_MODE = mode;
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.mode = mode; // CSS 用：.student-only 在上班族模式下隐藏
  i18nApply();
  i18nAuto();
  i18nWatch();
  return true;
}

// ---------- 用中文原文当钥匙：T('原文', {占位符}) ----------
// 界面里大部分文字直接写中文（学生的说法），这里给出“上班族的说法”（WORK）和英文（EN，键是中文原文；上班族说法也可以作为键）。
// 页面里写死在 HTML 的文字由 i18nAuto() 自动替换（只替换和表里完全一样的文字，用户自己写的内容不会被动到）。
const WORK = {
  '课程表': '日程表', '课程': '日程', '＋ 添加课程': '＋ 添加日程', '添加课程': '添加日程', '编辑课程': '编辑日程', '清空课程表': '清空日程表',
  '显示课程': '显示日程', '全部课程 · ': '全部日程 · ', '课程名称（必填）': '名称（必填）', '例如：数据库原理': '例如：周会、客户拜访',
  '老师（可选）': '参与人（可选）', '例如：王老师': '例如：产品组', '上课星期（可多选，每个星期会各建一条）': '哪几天（可多选，每天各建一条；只有一次的就把开始和结束日期填成同一天）',
  '上课方式': '形式', '教室 / 地点': '地点', '例如：B3-201': '例如：3 楼会议室', '学期开始（可空）': '从哪天开始（可空）', '学期结束（可空）': '到哪天结束（可空）',
  '还没有课程。点「＋ 添加课程」手动添加，或「📥 导入 .ics」从学校课表导入（也可以把 .ics 文件直接拖进窗口）。':
    '还没有日程。点「＋ 添加日程」手动添加，或「📥 导入 .ics」从 Outlook / Google 日历导出的文件导入（也可以把 .ics 文件直接拖进窗口），也可以在「日历 → 周」里点空白处直接建。',
  '点击编辑这门课': '点击编辑这个日程', '请填写课程名称': '请填写名称', '请至少选择一个上课的星期': '请至少选择一天',
  '已有完全相同的课程，跳过 {n} 条重复': '已有完全相同的日程，跳过 {n} 条重复', '确定清空整个课程表？（所有课程都会删除）': '确定清空整个日程表？（所有日程都会删除）',
  '删除课程“{name}”（{when}）？': '删除日程“{name}”（{when}）？', '已导入 {n} 条课程': '已导入 {n} 条日程',
  '导入前先清除之前导入的课程（用于更新课表）': '导入前先清除之前导入的日程（用于更新）', '没有结束日期的课程统一结束于': '没有结束日期的日程统一结束于',
  '🎓 今天 {n} 节课 · {tail}': '📅 今天 {n} 个日程 · {tail}', '今天的课都上完啦': '今天的日程都结束啦', '正在上 {name}（{mode}，到 {end}）': '正在进行：{name}（{mode}，到 {end}）',
  '下一节 {start} {name}（{mode}）': '下一个 {start} {name}（{mode}）', '🎓 今天课程': '📅 今天日程', '🎓 {m} 月 {d} 日课程': '📅 {m} 月 {d} 日日程', '{n} 节': '{n} 个',
  '🎓 课程 · {n} 节': '📅 日程 · {n} 个', '打开上课链接': '打开会议链接', '今天 {n} 节课{rest}': '今天 {n} 个日程{rest}', '，下一节 {start} {name}': '，下一个 {start} {name}',
  '，都上完啦': '，都结束啦', '上课前提醒': '日程开始前提醒', '截止、上课': '截止、日程', '截止、上课、逾期什么时候提醒，怎么提醒': '截止、日程、逾期什么时候提醒，怎么提醒',
  '截止前 {a} 分 · 上课前 {b} 分 · 死缠烂打 {c}': '截止前 {a} 分 · 日程前 {b} 分 · 死缠烂打 {c}',
};
// 文字表（星期名、上课方式…）：取值时按当前语言翻译，用法和普通数组 / 对象一样
const i18nTable = (o) => new Proxy(o, { get: (x, k) => (typeof x[k] === 'string' && x[k] ? T(x[k]) : x[k]) });
// 英文对照表在 i18n-en.js（键 = 中文原文）。键里可以带 {占位符}：例如 '待办 {n} 项': '{n} to-dos'，
// 这样拼出来的 “待办 3 项” 也能认出来（占位符里的中文会再翻一次，比如 “截止 明天 15:00”）。
const EN = {};
const CJK = /[㐀-鿿！-～]/;
let enPats = null;
function enPatterns() {
  if (enPats) return enPats;
  const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  enPats = Object.keys(EN)
    .filter((k) => /\{\w+\}/.test(k))
    .map((k) => {
      const names = [];
      const parts = k.split(/\{(\w+)\}/);
      let re = '^';
      parts.forEach((p, i) => (i % 2 ? (names.push(p), (re += '([\\s\\S]*?)')) : (re += esc(p).replace(/[{}]/g, '\\$&'))));
      return { re: new RegExp(re + '$'), names, out: EN[k], lit: parts.filter((_, i) => !(i % 2)).join('').length };
    })
    .filter((p) => p.lit > 0)
    .sort((a, b) => b.lit - a.lit); // 字面部分越长越具体，先试
  return enPats;
}
function enLookup(s, depth = 0) {
  if (EN[s] !== undefined) return EN[s];
  const k = s.trim();
  if (!k) return null;
  if (k !== s && EN[k] !== undefined) return s.replace(k, EN[k]);
  if (depth > 3 || !CJK.test(k)) return null;
  for (const p of enPatterns()) {
    const m = k.match(p.re);
    if (!m) continue;
    const v = {};
    p.names.forEach((n, i) => (v[n] = CJK.test(m[i + 1]) ? enLookup(m[i + 1], depth + 1) ?? m[i + 1] : m[i + 1]));
    return s.replace(k, p.out.replace(/\{(\w+)\}/g, (x, n) => (n in v ? v[n] : x)));
  }
  return null;
}
function T(zh, vars) {
  let s = String(zh);
  if (USER_MODE === 'work' && WORK[s] !== undefined) s = WORK[s];
  if (LANG === 'en') s = EN[s] ?? EN[zh] ?? (vars ? s : enLookup(s)) ?? s;
  if (vars) {
    s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    if (LANG === 'en' && CJK.test(s)) s = enLookup(s) ?? s; // 填进去的值里还有中文（比如日期）
  }
  return s;
}
// 页面里的文字（写死在 HTML 的、脚本后来塞进去的）：记住原文，按当前语言 / 身份替换；换回来时从原文重新算。
// 带 data-noi18n 的元素里面不动（用户自己写的内容，比如聊天里自己说的话、任务标题）。
const i18nOrig = new WeakMap(); // 文本节点 → { orig, shown }
function i18nText(n) {
  const cur = n.nodeValue;
  const rec = i18nOrig.get(n);
  const orig = rec && rec.shown === cur ? rec.orig : cur; // 被脚本改过就以新文字为原文
  if (!CJK.test(orig) && !rec) return;
  const p = n.parentElement;
  if (!p || p.closest('[data-noi18n], script, style, textarea')) return;
  const key = orig.trim();
  let out = orig;
  if (USER_MODE === 'work' && WORK[key] !== undefined) out = orig.replace(key, WORK[key]);
  if (LANG === 'en') out = enLookup(out) ?? out;
  if (out === orig && !rec) return;
  i18nOrig.set(n, { orig, shown: out });
  if (cur !== out) n.nodeValue = out;
}
function i18nAttrs(e) {
  if (e.closest('[data-noi18n]')) return;
  for (const a of ['placeholder', 'title', 'aria-label']) {
    if (!e.hasAttribute(a)) continue;
    const mk = 'i18n_' + a;
    const cur = e.getAttribute(a);
    const orig = e[mk] && e[mk][1] === cur ? e[mk][0] : cur;
    if (!CJK.test(orig) && !e[mk]) continue;
    let out = orig;
    if (USER_MODE === 'work' && WORK[orig] !== undefined) out = WORK[orig];
    if (LANG === 'en') out = enLookup(out) ?? out;
    e[mk] = [orig, out];
    if (cur !== out) e.setAttribute(a, out);
  }
}
function i18nAuto(root) {
  const r = root || document.body;
  if (!r) return;
  if (r.nodeType === 3) return i18nText(r);
  const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) i18nText(n);
  if (r.nodeType === 1) {
    if (r.matches('[placeholder], [title], [aria-label]')) i18nAttrs(r);
    r.querySelectorAll('[placeholder], [title], [aria-label]').forEach(i18nAttrs);
  }
}
// 脚本后来塞进页面的文字也自动换（只在英文 / 上班族模式下开着；中文学生模式什么都不做）
let i18nObs = null;
function i18nWatch() {
  const need = LANG === 'en' || USER_MODE === 'work';
  if (!need) return i18nObs && (i18nObs.disconnect(), (i18nObs = null));
  if (i18nObs || !document.body) return;
  i18nObs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') i18nText(m.target);
      else if (m.type === 'attributes') m.target.nodeType === 1 && i18nAttrs(m.target);
      else m.addedNodes.forEach((n) => (n.nodeType === 3 || n.nodeType === 1) && i18nAuto(n));
    }
  });
  i18nObs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] });
}
// confirm / alert 的文字也走翻译
const i18nConfirm = window.confirm.bind(window);
const i18nAlert = window.alert.bind(window);
window.confirm = (s) => i18nConfirm(T(s));
window.alert = (s) => i18nAlert(T(s));
