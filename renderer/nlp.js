// 中文自然语言速记解析：“明天下午3点交报告!” → { title: '交报告', due: '2026-11-29T15:00', priority: 3, repeat: null }
// 速记窗口、管理窗口共用；也能在 node 里 require 做测试。
//
// 支持：
//   日期  今天/今晚/明天/明早/明晚/后天/大后天、周X/星期X/礼拜X/下周X/下下周X、X月X日/号、X号、2026-12-01、12/1
//   时间  早上/上午/中午/下午/傍晚/晚上/凌晨 + X点[X分/半/一刻/三刻]、15:30、15点30
//   相对  X分钟后、半小时后、X个小时后、X天后
//   重复  每天/每日、工作日、每周X、每月X号
//   优先级 !/！/紧急/重要/急 → 高；不急/有空/随便 → 低
// 只给日期不给时间：默认 18:00（和管理窗口一致）；只给时间且今天已过：顺延到明天。

const NLP_CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
// “十五” “二十三” “三十” “5” → 数字
function nlpNum(s) {
  if (s == null || s === '') return NaN;
  if (/^\d+$/.test(s)) return +s;
  if (s === '半') return 0.5;
  let n = 0;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    n = (a ? NLP_CN[a] : 1) * 10 + (b ? NLP_CN[b] : 0);
  } else n = [...s].reduce((acc, ch) => acc * 10 + (NLP_CN[ch] ?? NaN), 0);
  return n;
}
const NLP_D = '(\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';
const NLP_WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7 };
const NLP_PERIOD = { 凌晨: 'night', 早上: 'am', 早晨: 'am', 上午: 'am', 中午: 'noon', 下午: 'pm', 傍晚: 'pm', 晚上: 'pm', 今晚: 'pm', 明晚: 'pm', 明早: 'am', 夜里: 'pm' };
const NLP_PERIOD_DEFAULT = { night: [1, 0], am: [9, 0], noon: [12, 0], pm: [20, 0] };

// 英文的时间说法：先换成对应的中文说法，再交给下面同一套规则（“tomorrow 3pm” → “明天 15:00”）
const NLP_EN_WD = { mon: '一', tue: '二', wed: '三', thu: '四', fri: '五', sat: '六', sun: '日' };
const NLP_EN_MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function nlpEnglish(s) {
  if (!/[a-z]/i.test(s)) return s;
  const P = '(?:\\b(?:at|by|on|before|due|until|for)\\s+)?'; // 前面的介词一起去掉
  // 只认真正的写法（Monica 不是周一）；单独出现时只认全称（“sat down” 不是周六）
  const WD = '(mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|rs|rsday|urday)?\\.?(?![a-z])';
  const WDF = '(mon|tues|wednes|thurs|fri|satur|sun)day(?![a-z])';
  const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|tember|t|ober|ember)?\\.?(?![a-z])';
  const r = (re, fn) => (s = s.replace(new RegExp(re, 'gi'), (...m) => ' ' + (typeof fn === 'string' ? fn : fn(...m)) + ' '));
  r('\\bremind me to\\b|\\bdon\'?t forget to\\b|\\bremember to\\b', '');
  r('\\b(?:not urgent|no rush|whenever|low priority)\\b', '不急');
  r('\\b(?:urgent|important|asap|high priority)\\b', '！');
  r('\\bevery\\s+weekdays?\\b|\\bon weekdays\\b', '工作日');
  r('\\bevery\\s+(\\d{1,3})\\s+days?\\b', (_, n) => `每${n}天`);
  r('\\bevery\\s*day\\b|\\bdaily\\b|\\beveryday\\b', '每天');
  r('\\bevery\\s+' + WD, (_, d) => '每周' + NLP_EN_WD[d.toLowerCase()]);
  r('\\bevery\\s+week\\b|\\bweekly\\b', '每周');
  r('\\bevery\\s+month\\b|\\bmonthly\\b', '每月');
  r('\\bin\\s+(?:half an hour|30\\s*min(?:ute)?s?)\\b', '半小时后');
  r('\\bin\\s+(\\d{1,3})\\s*(min(?:ute)?s?|m|hours?|hrs?|h|days?|d)\\b', (_, n, u) => n + (/^m/i.test(u) ? '分钟' : /^h/i.test(u) ? '小时' : '天') + '后');
  r('\\bin\\s+an?\\s+(hour|day)\\b', (_, u) => (/^h/i.test(u) ? '1小时后' : '1天后'));
  r(P + '\\b(?:the\\s+)?day after tomorrow\\b', '后天');
  r(P + '\\btomorrow\\s+(morning|afternoon|evening|night)\\b', (_, p) => '明天' + ({ morning: '上午', afternoon: '下午', evening: '晚上', night: '晚上' })[p.toLowerCase()]);
  r(P + '\\b(?:tomorrow|tmr|tmrw)\\b', '明天');
  r(P + '\\btonight\\b', '今晚');
  r(P + '\\bthis\\s+(morning|afternoon|evening)\\b', (_, p) => '今天' + ({ morning: '上午', afternoon: '下午', evening: '晚上' })[p.toLowerCase()]);
  r(P + '\\btoday\\b', '今天');
  r(P + '\\bnext\\s+' + WD, (_, d) => '下周' + NLP_EN_WD[d.toLowerCase()]);
  r(P + '\\bthis\\s+' + WD, (_, d) => '本周' + NLP_EN_WD[d.toLowerCase()]);
  r(P + '\\b' + WDF, (_, d) => '周' + NLP_EN_WD[d.toLowerCase().slice(0, 3)]);
  r(P + '\\b' + MON + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b', (_, mo, d) => `${NLP_EN_MON[mo.toLowerCase()]}月${d}日`);
  r(P + '\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MON, (_, d, mo) => `${NLP_EN_MON[mo.toLowerCase()]}月${d}日`);
  r('\\bin the (morning|afternoon|evening)\\b', (_, p) => ({ morning: '上午', afternoon: '下午', evening: '晚上' })[p.toLowerCase()]);
  r(P + '\\bnoon\\b', '12:00');
  r(P + '\\b(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)', (_, h, mi, ap) => {
    let x = +h % 12;
    if (/^p/i.test(ap)) x += 12;
    return `${String(x).padStart(2, '0')}:${mi || '00'}`;
  });
  r('\\b(?:at|by)\\s+(\\d{1,2}:[0-5]\\d)\\b', (_, t) => t);
  return s;
}

function parseQuick(input, nowArg) {
  const now = nowArg ? new Date(nowArg) : new Date();
  let s = ' ' + nlpEnglish(String(input || '').trim()) + ' ';
  const hints = [];
  let date = null; // Date（只用年月日）
  let time = null; // [h, m]
  let period = null;
  let exact = null; // 相对时间直接得到的 Date
  let priority = null;
  let repeat = null;
  const cut = (re, fn) => {
    const m = s.match(re);
    if (!m) return false;
    if (fn(m) === false) return false;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return true;
  };
  const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  let bareWeekday = false; // 只说了“周六”（没说本周 / 下周）
  const isoWd = (d) => ((d.getDay() + 6) % 7) + 1;

  // ---- 优先级 ----
  cut(/[!！]{1,3}/, () => (priority = 3));
  cut(/不(着)?急|有空(再|的时候)?|随便/, () => (priority = 1));
  cut(/(非常|很|特别|超)?(紧急|重要|急)(?=[\s，,。!！]|$)|(非常|很|特别)?(紧急|重要)/, () => (priority = 3));

  // ---- 重复 ----
  cut(/(每个?)?工作日/, () => (repeat = 'weekday'));
  // “每3天” “每隔两天” “三天一次”：从上次完成算起，过 N 天再提醒（洗头、换床单、给狗驱虫这类）
  cut(new RegExp('每隔?' + NLP_D + '个?天|' + NLP_D + '天一次'), (m) => {
    const n = nlpNum(m[1] || m[2]);
    if (!(n >= 2 && n <= 365)) return false;
    repeat = 'days:' + n;
  });
  cut(/每(天|日)/, () => (repeat = repeat || 'day'));
  cut(/每(周|星期|礼拜)([一二三四五六日天1-7])?/, (m) => {
    repeat = 'week';
    if (m[2]) {
      const wd = NLP_WD[m[2]];
      let d = addDays(day0(now), (wd - isoWd(now) + 7) % 7);
      date = d;
    }
  });
  cut(new RegExp('每(个)?月' + NLP_D + '?[号日]?'), (m) => {
    repeat = 'month';
    const n = nlpNum(m[2]);
    if (n >= 1 && n <= 31) {
      let d = new Date(now.getFullYear(), now.getMonth(), n);
      if (d < day0(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, n);
      date = d;
    }
  });

  // ---- 相对时间：X分钟后 / 半小时后 / X个小时后 / X天后 ----
  cut(new RegExp('(半|' + NLP_D.slice(1, -1) + ')(个)?(半)?(分钟|分|小时|钟头|天)(以?后|之后)'), (m) => {
    let n = nlpNum(m[1]);
    if (!(n > 0)) return false;
    if (m[3]) n += 0.5;
    const unit = m[4];
    if (unit === '天') {
      date = addDays(day0(now), Math.round(n));
    } else {
      const ms = (unit.startsWith('分') ? n : n * 60) * 60000;
      exact = new Date(Math.round((now.getTime() + ms) / 60000) * 60000);
    }
  });

  // ---- 日期 ----
  cut(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/, (m) => (date = new Date(+m[1], +m[2] - 1, +m[3])));
  if (!date) {
    cut(new RegExp(NLP_D + '月' + NLP_D + '[日号]?'), (m) => {
      const mo = nlpNum(m[1]);
      const d = nlpNum(m[2]);
      if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return false;
      let x = new Date(now.getFullYear(), mo - 1, d);
      if (x < day0(now)) x = new Date(now.getFullYear() + 1, mo - 1, d);
      date = x;
    });
  }
  if (!date) {
    cut(/(?<![\d:])(\d{1,2})\/(\d{1,2})(?![\d])/, (m) => {
      const mo = +m[1];
      const d = +m[2];
      if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return false;
      let x = new Date(now.getFullYear(), mo - 1, d);
      if (x < day0(now)) x = new Date(now.getFullYear() + 1, mo - 1, d);
      date = x;
    });
  }
  if (!date) {
    cut(/(下下|下个?|这个?|本)?(周|星期|礼拜)([一二三四五六日天1-7])/, (m) => {
      const wd = NLP_WD[m[3]];
      const pre = m[1] || '';
      const monday = addDays(day0(now), 1 - isoWd(now));
      if (pre.startsWith('下下')) date = addDays(monday, 14 + wd - 1);
      else if (pre.startsWith('下')) date = addDays(monday, 7 + wd - 1);
      else if (pre) date = addDays(monday, wd - 1);
      else {
        // 裸“周三”：本周还没过就是本周，过了就是下周（今天的话看时间，后面再判断）
        date = addDays(monday, wd - 1);
        if (date < day0(now)) date = addDays(date, 7);
        bareWeekday = true;
      }
    });
  }
  if (!date) {
    cut(/大后天|后天|明天|明日|明早|明晚|今天|今日|今晚|今早/, (m) => {
      const w = m[0];
      date = addDays(day0(now), w === '大后天' ? 3 : w === '后天' ? 2 : w.startsWith('明') ? 1 : 0);
      if (NLP_PERIOD[w]) period = NLP_PERIOD[w];
    });
  }
  if (!date) {
    cut(new RegExp('(?<![月\\d])' + NLP_D + '[号日](?![子期楼线床位记])'), (m) => {
      const d = nlpNum(m[1]);
      if (!(d >= 1 && d <= 31)) return false;
      let x = new Date(now.getFullYear(), now.getMonth(), d);
      if (x < day0(now)) x = new Date(now.getFullYear(), now.getMonth() + 1, d);
      date = x;
    });
  }

  // ---- 时间 ----
  cut(/凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里/, (m) => (period = NLP_PERIOD[m[0]]));
  const fixHour = (h) => {
    if (period === 'pm' && h < 12) return h + 12;
    if (period === 'noon' && h < 6) return h + 12; // 中午1点 = 13点
    if (period === 'am' && h === 12) return 0;
    return h;
  };
  cut(/(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/, (m) => (time = [fixHour(+m[1]), +m[2]]));
  if (!time) {
    cut(new RegExp(NLP_D + '[点时](?:(半)|(一刻)|(三刻)|' + NLP_D + '分?)?'), (m) => {
      const h = nlpNum(m[1]);
      if (!(h >= 0 && h <= 24)) return false;
      const min = m[2] ? 30 : m[3] ? 15 : m[4] ? 45 : m[5] ? nlpNum(m[5]) : 0;
      if (!(min >= 0 && min < 60)) return false;
      time = [fixHour(h % 24), min];
    });
  }
  if (!time && period) time = NLP_PERIOD_DEFAULT[period];

  // ---- 合成截止时间 ----
  let due = null;
  if (exact) due = exact;
  else if (date || time) {
    const base = date || day0(now);
    const [h, m] = time || [18, 0];
    due = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m);
    // 只说了时间、或者说了“周三”而周三就是今天但时间已过：往后顺延
    if (due <= now) {
      if (!date) due = addDays(due, 1);
      else if (repeat === 'week' || bareWeekday) due = addDays(due, 7);
      else if (repeat === 'day' || repeat === 'weekday' || /^days:/.test(repeat || '')) due = addDays(due, 1);
    }
  } else if (repeat) {
    due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0);
    if (due <= now) due = addDays(due, 1);
  }
  if (due && repeat === 'weekday') while (isoWd(due) > 5) due = addDays(due, 1);

  // ---- 标题：去掉识别过的部分和连接词 ----
  let title = s
    .replace(/\s+/g, ' ')
    .replace(/^[\s,，。:：、]*(?:之前|以前|前|提醒我|记得|要|的时候)+/, '')
    .replace(/(?:提醒我|记得)/g, '')
    .replace(/^[\s,，。:：、的]+|[\s,，。:：、]+$/g, '')
    .trim();
  if (!title) title = String(input || '').trim();

  const pad = (n) => String(n).padStart(2, '0');
  const dueIso = due ? `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}` : null;
  const tr = (x) => (typeof T === 'function' ? T(x) : x); // 页面里按界面语言显示
  if (dueIso) hints.push('📅 ' + tr(nlpDescribe(due, now)));
  if (repeat) hints.push('🔁 ' + tr(repeatLabel(repeat)));
  if (priority) hints.push(tr(priority === 3 ? '🔴 高优先级' : '🟢 低优先级'));
  return { title, due: dueIso, priority, repeat, hints };
}

const REPEAT_LABEL = { day: '每天', weekday: '工作日', week: '每周', month: '每月' };
// 'days:3' → “每 3 天”（从上次完成算起）
function repeatLabel(r) {
  if (!r) return '';
  const m = /^days:(\d+)$/.exec(r);
  const s = m ? `每 ${m[1]} 天` : REPEAT_LABEL[r] || r;
  return typeof T === 'function' ? T(s) : s;
}
const isRepeat = (r) => !!r && (r in REPEAT_LABEL || /^days:([2-9]|[1-9]\d|[12]\d\d|3[0-5]\d|36[0-5])$/.test(r));
// “今天 15:00” “明天 09:00” “周三 18:00” “12月1日 18:00”
function nlpDescribe(d, nowArg) {
  const now = nowArg ? new Date(nowArg) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  const names = { 0: '今天', 1: '明天', 2: '后天' };
  if (names[diff] !== undefined) return `${names[diff]} ${t}`;
  if (diff > 0 && diff < 7) return `${'周' + '日一二三四五六'[d.getDay()]} ${t}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${t}`;
}

// 重复任务完成后的下一次截止时间（必须晚于 now）
function nextRepeatDue(dueIso, repeat, nowArg) {
  const now = nowArg ? new Date(nowArg) : new Date();
  let d = new Date(dueIso);
  if (!Number.isFinite(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
  // 每 N 天：从“现在完成”的那天起算 N 天，时刻沿用原来的
  const every = /^days:(\d+)$/.exec(repeat || '');
  if (every) {
    const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + +every[1], d.getHours(), d.getMinutes());
    return fmt(x);
  }
  const day = d.getDate();
  const step = () => {
    if (repeat === 'day') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekday') do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
    else if (repeat === 'week') d.setDate(d.getDate() + 7);
    else if (repeat === 'month') {
      const m = d.getMonth() + 1;
      d = new Date(d.getFullYear(), m, Math.min(day, new Date(d.getFullYear(), m + 1, 0).getDate()), d.getHours(), d.getMinutes());
    } else return false;
    return true;
  };
  // 至少往后推一次；如果拖了很久才完成，跳到第一个还没过的
  if (!step()) return null;
  for (let i = 0; d <= now && i < 1000; i++) step();
  return fmt(d);
}

if (typeof module !== 'undefined') module.exports = { parseQuick, nlpDescribe, nextRepeatDue, REPEAT_LABEL, repeatLabel, isRepeat };
