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
const EN = {};
function T(zh, vars) {
  let s = zh;
  if (USER_MODE === 'work' && WORK[s] !== undefined) s = WORK[s];
  if (LANG === 'en') s = EN[s] ?? EN[zh] ?? s;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}
// 页面里写死的文字：记住原文，按当前语言 / 身份替换；换回来时从原文重新算
const i18nOrig = new WeakMap();
function i18nAuto(root) {
  const r = root || document.body;
  if (!r) return;
  const known = (s) => WORK[s] !== undefined || EN[s] !== undefined;
  const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const orig = i18nOrig.get(n) ?? n.nodeValue;
    const key = orig.trim();
    if (!key || !known(key)) continue;
    i18nOrig.set(n, orig);
    n.nodeValue = orig.replace(key, T(key));
  }
  for (const e of r.querySelectorAll('[placeholder], [title]')) {
    for (const a of ['placeholder', 'title']) {
      if (!e.hasAttribute(a)) continue;
      const mk = 'i18n_' + a;
      const orig = e[mk] ?? e.getAttribute(a);
      if (!known(orig)) continue;
      e[mk] = orig;
      e.setAttribute(a, T(orig));
    }
  }
}
