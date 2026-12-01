// 强制休息窗口：倒计时，结束后告诉主进程；按住 Shift 满 holdMs 毫秒提前解锁
const $ = (id) => document.getElementById(id);
const C = 2 * Math.PI * 88;
let info = null;
let timer = null;
let holdTimer = null;

const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s));

function render() {
  const left = Math.max(0, Math.ceil((info.endsAt - Date.now()) / 1000));
  $('num').textContent = fmt(left);
  $('bar').style.strokeDashoffset = String(C * (1 - left / info.seconds));
  if (left > 0) return;
  clearInterval(timer);
  cancelHold();
  document.body.classList.add('done');
  $('num').textContent = '✓';
  if (info.doneText) $('title').textContent = info.doneText;
  $('text').textContent = '';
  // 主屏幕那一个负责回报；稍等一下让人看到“休息好啦”
  if (info.main) setTimeout(() => window.api.breakFinish(), 1800);
}

window.api.onBreakInfo((i) => {
  info = i;
  document.documentElement.dataset.theme = i.theme;
  document.body.classList.toggle('side', !i.main);
  if (i.wallpaper) {
    $('wall').style.backgroundImage = `url("${i.wallpaper}")`;
    $('wall').hidden = false;
    document.body.classList.add('has-wall');
  } else if (i.sprite) {
    $('sprite').src = i.sprite;
    $('sprite').hidden = false;
  }
  $('title').textContent = [i.icon, i.title].filter(Boolean).join(' ');
  $('text').textContent = i.text;
  $('hint').textContent = i.hint;
  document.body.style.setProperty('--hold', i.holdMs / 1000 + 's');
  $('bar').style.strokeDasharray = String(C);
  render();
  clearInterval(timer);
  timer = setInterval(render, 1000);
});

// ---------- 按住 Shift 解锁（松手 / 切走就重来） ----------
function cancelHold() {
  clearTimeout(holdTimer);
  holdTimer = null;
  document.body.classList.remove('holding');
}
addEventListener('keydown', (e) => {
  if (e.key !== 'Shift' || holdTimer || !info || document.body.classList.contains('done')) return;
  document.body.classList.add('holding');
  holdTimer = setTimeout(() => window.api.breakUnlock(), info.holdMs);
});
addEventListener('keyup', (e) => e.key === 'Shift' && cancelHold());
addEventListener('blur', cancelHold);
addEventListener('contextmenu', (e) => e.preventDefault());
