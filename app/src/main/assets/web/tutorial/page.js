// 使い方のスライドの組み立てと送り (tutorial.html が読む)。初めて起動したとき (ようこそ画面のあと) と、設定の「使い方とヒント」から開く。
// スキップ・最後まで進む、のどちらでも「見た」ことにして (settings.tutorialDone)、元の画面 (最初は起動ページ、設定から開いたときは設定) へ戻る。
const fromSettings = new URLSearchParams(location.search).get('from') === 'settings';
const track = $('track'), dots = $('dots');
let cur = 0;
const stages = []; // スライドごとの動く見本の箱
TUTORIAL_SLIDES.forEach((s, i) => {
  const slide = el('section', 'tut-slide'); slide.setAttribute('aria-label', (i + 1) + ' / ' + TUTORIAL_SLIDES.length);
  const stage = el('div', 'tm'); stage.setAttribute('aria-hidden', 'true'); // 見本は飾り (読み上げは見出しと文で足りる)
  stages.push(stage);
  slide.append(stage, el('h1', '', s.title), el('p', '', s.text));
  if (s.choose === 'barMode') { // タブバーの置き場所 (上・左・右) と表示方法を、その場で選ぶ (設定の「タブバー」と同じ選択肢。選ぶとすぐ保存し、見本も選んだ形に変える)
    const box = el('div', 'tut-seg');
    const posGroup = el('div', 'group'), posCell = el('div', 'cell stack'), posSeg = el('div', 'seg');
    posCell.append(el('span', 'text', 'タブバーの位置'), posSeg);
    posGroup.appendChild(posCell);
    const modes = el('div', 'group'); modes.style.marginTop = '12px';
    box.append(posGroup, modes);
    // 選び直したら、両方を描き直す (表示方法の選択肢は、置き場所で変わる)
    const pick = (fn) => { NH.update((d) => { d.settings = fn(d.settings || {}); }); draw(); playMock(); };
    const draw = () => {
      const st = NH.load().settings || {};
      segPick(posSeg, NH.BAR_POSITIONS, NH.barOnSide(st.barPos) ? st.barPos : 'top', (k) => pick((x) => NH.setBarPos(x, k)));
      paintBarModeList(modes, st, (k) => pick((x) => NH.setBarMode(x, k)));
    };
    draw();
    slide.appendChild(box);
  }
  if (s.guide) { // 体験型のガイド (guide.js・guide-bar.js) を始める。始めないときは、下の「はじめる」「閉じる」で、そのまま終える
    const tryBtn = el('button', 'btn primary', 'やってみる'); // 名前を go にしない (下の go = スライドを送る関数と紛れる)
    tryBtn.style.marginTop = '24px';
    tryBtn.onclick = () => { NH.update((d) => NH.guideStart(d)); finish(true); };
    slide.appendChild(tryBtn);
  }
  track.appendChild(slide);
  dots.appendChild(el('i'));
});
const last = TUTORIAL_SLIDES.length - 1;
// 動く見本は、いま見ているスライドの 1 枚だけ動かす (送ったら前のを止めて空にする・画面が隠れている間は止める)
let scene = null, sceneAt = -1, unwatch = () => {};
function playMock() {
  if (scene) scene.stop();
  unwatch(); unwatch = () => {};
  stages.forEach((s) => { s.replaceChildren(); s.style.fontSize = ''; delete s.dataset.fit; s.classList.remove('tm-tight'); });
  scene = null; sceneAt = cur;
  if (document.visibilityState !== 'visible') return;
  const make = TUT_MOCKS[TUTORIAL_SLIDES[cur].mock];
  if (!make) return;
  scene = tutScene(stages[cur]);
  make(scene);
  unwatch = tutWatchFit(stages[cur]);
}
document.addEventListener('visibilitychange', playMock);
function paint() {
  if (sceneAt !== cur) playMock();
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i === cur));
  $('back').hidden = cur === 0;
  $('next').textContent = cur === last ? (fromSettings ? '閉じる' : 'はじめる') : '次へ';
  $('skip').hidden = cur === last;
}
let lockUntil = 0; // ボタンで送っている間 (スクロールの動きの途中) は、動きの途中の位置から、いまのスライドを決め直さない
const go = (i) => { cur = Math.max(0, Math.min(last, i)); lockUntil = Date.now() + 800; track.scrollTo({ left: cur * track.clientWidth, behavior: 'smooth' }); paint(); };
let scrollTimer = 0;
track.addEventListener('scroll', () => { // 指で送ったときも、いまのスライドを追う
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => { if (Date.now() < lockUntil) return; const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i !== cur) { cur = i; paint(); } }, 60);
});
function finish(startedGuide) {
  NH.update((d) => { d.settings = Object.assign(d.settings || {}, { tutorialDone: true }); });
  if (startedGuide === true && fromSettings) location.replace(NH.LIST_URL); // 設定から始めたガイドは、リストから (設定には戻らない)
  else if (fromSettings) {
    // 設定から来たときは、設定へ「戻る」 (置き換えると、設定が履歴に 2 つ並び、Back を 2 回押さないとリストに戻れない)。戻れなかった (履歴が無い・スキップされた) ときだけ、置き換える
    if (history.length > 1) { history.back(); setTimeout(() => location.replace('settings.html'), 3000); } // 戻れたらこのページごと消える。遅い端末で、戻る前に置き換えて履歴を二重にしないよう、長めに待つ
    else location.replace('settings.html');
  } else location.replace(window.NHStore && NHStore.startUrl ? NHStore.startUrl() : NH.LIST_URL);
}
$('skip').onclick = finish;
$('back').onclick = () => go(cur - 1);
$('next').onclick = () => (cur === last ? finish() : go(cur + 1));
track.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(cur + 1); else if (e.key === 'ArrowLeft') go(cur - 1); });
window.addEventListener('resize', () => track.scrollTo({ left: cur * track.clientWidth }));
paint();
