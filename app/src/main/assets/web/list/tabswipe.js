// list.html: タブ (更新・後で読む・お気に入り・履歴) の切り替えの動き。Kokonut UI の Smooth tab (MIT) を、素の JS で作り直したもの。
// 選びの印と中身を、1 本のバネ (硬さ 420・減衰 38。元と同じ) で動く「タブの番号 p」(小数) だけで動かす:
//   印 = 選んでいる側の見た目のタブを重ねた層 (.seg-ov) を、p の位置の角丸の四角で切り抜く (clip-path)。動いている途中も、印にかかった文字の部分だけが選んだ側の色になる
//   中身 = 前のタブの写し (ghost。押せない・読まれない) が外へ抜け、新しいタブの中身 (#pane) が反対側から入る。離れるほど薄く (1 枚ぶんで 35%)
// タブを押したときのほか、中身を横にスワイプしても切り替える (カードのスワイプでの削除がオフのときだけ。オンのときは、カードの横の動きと取り合うため)。
// 中身は今のタブの分しか作らないので、スワイプの向きが決まった時点で、隣のタブの中身を #pane に作り、今の中身を写しにする。
// 離したとき: 半分を越えたか、速く払ったら (0.11px/ms より速い) 隣へ。指の速さはバネへ引き継ぐ。端のタブの先へは重く (0.35 倍) しか動かない。
const TAB_FADE = 0.35;   // 隣の中身の濃さ (1 枚ぶん離れたとき)
const TAB_RUBBER = 0.35; // 動ける範囲の先へ引いたときの重さ
const TAB_FLICK = 0.11;  // px/ms: これより速く払えば、半分に届かなくても隣へ
const TAB_VEL_MS = 100;  // 離したときの速さは、直近のこの時間の動きから測る
// p = 選びの印と中身の位置 (タブの番号。小数)。keys = 並んでいるタブ。running = バネが動いている。drag = スワイプの途中 { from, step, has }
// ghost = 前のタブの写し。p0 → to が中身の動き (to = 行き先の番号)。ty = 写しを作ったとき、中身の先頭が上の帯に隠れていた分。saved = 切り替える前の画面の状態 (戻すとき)
const TS = { p: spring(0, 420, 38), keys: [], running: false, drag: null, ghost: null, p0: 0, to: 0, ty: 0, w: 0, saved: null, box: null, ov: null, glow: null, ring: null, rects: null };

// render() がタブを作り直すたびに呼ぶ: 印の層を作り、p の位置に描く (動いている途中なら、その続きから)
function tabIndicator(box) {
  const btns = [...box.querySelectorAll(':scope > button')];
  const keys = btns.map((b) => b.dataset.tab);
  box.classList.add('smooth');
  const glow = el('span', 'seg-glow'); // 印の影と地 (タブの文字の下)
  box.insertBefore(glow, box.firstChild);
  const ov = el('div', 'seg-ov'); // 選んでいる側の見た目のタブ (印の形に切り抜く。押せない・読まれない)
  ov.setAttribute('aria-hidden', 'true');
  const ring = el('span', 'seg-ring'); // ダークの縁 (切り抜きの中に置く)
  ov.appendChild(ring);
  btns.forEach((b) => { const c = b.cloneNode(true); c.classList.remove('on'); c.removeAttribute('aria-pressed'); c.removeAttribute('data-tab'); c.tabIndex = -1; ov.appendChild(c); });
  box.appendChild(ov);
  Object.assign(TS, { box, ov, glow, ring, rects: null });
  const changed = keys.join() !== TS.keys.join();
  TS.keys = keys;
  const i = keys.indexOf(ui.tab);
  // 止まっているとき・タブの並びが変わったときは、今のタブに置く (動いている途中は、そのまま続ける)
  if (i >= 0 && (changed || (!TS.running && !TS.drag && !TS.ghost))) { TS.p.x = TS.p.t = i; TS.p.v = 0; }
  tabPaint();
}

// タブの左右の端 (箱の中の位置) を測っておく (描くたびに測らない)
function tabRects() {
  if (TS.rects) return TS.rects;
  const box = TS.box;
  TS.rects = [...box.querySelectorAll(':scope > button')].map((b) => ({ L: b.offsetLeft, R: b.offsetLeft + b.offsetWidth, top: b.offsetTop, bottom: box.clientHeight - b.offsetTop - b.offsetHeight }));
  return TS.rects;
}
addEventListener('resize', () => { TS.rects = null; tabPaint(); });

// p の今の値で、印と中身を描く
function tabPaint() {
  const box = TS.box;
  if (box && box.isConnected && box.offsetWidth) {
    const r = tabRects();
    if (r.length) {
      const p = Math.min(r.length - 1, Math.max(0, TS.p.x));
      const a = Math.floor(p), b = Math.min(r.length - 1, a + 1), f = p - a;
      const L = r[a].L + (r[b].L - r[a].L) * f, R = r[a].R + (r[b].R - r[a].R) * f;
      TS.ov.style.clipPath = 'inset(' + r[a].top + 'px ' + (box.clientWidth - R).toFixed(2) + 'px ' + r[a].bottom + 'px ' + L.toFixed(2) + 'px round 7px)';
      [TS.glow, TS.ring].forEach((x) => { x.style.transform = 'translateX(' + L.toFixed(2) + 'px)'; x.style.width = (R - L).toFixed(2) + 'px'; });
    }
  }
  panePaint();
}
// 中身: 写しが抜け、新しい中身が入る (スワイプで端の先へ引いたときは、今の中身が重く動くだけ)
function panePaint() {
  const pane = $('pane');
  if (!TS.ghost) {
    pane.style.transform = TS.drag ? 'translate3d(' + ((TS.drag.from - TS.p.x) * TS.w).toFixed(2) + 'px,0,0)' : '';
    return;
  }
  const span = TS.to - TS.p0, dir = Math.sign(span);
  const t = (TS.p.x - TS.p0) / span; // 0 = 前のタブ、1 = 新しいタブ
  const near = Math.min(1, Math.max(0, t));
  TS.ghost.style.transform = 'translate3d(' + (-t * dir * TS.w).toFixed(2) + 'px,0,0)';
  TS.ghost.style.opacity = String(1 - near * (1 - TAB_FADE));
  pane.style.transform = 'translate3d(' + ((1 - t) * dir * TS.w).toFixed(2) + 'px,' + TS.ty + 'px,0)';
  pane.style.opacity = String(TAB_FADE + near * (1 - TAB_FADE));
}

// 写しのうち、画面の外にある部分は描かない (抜けていく間に見えない分の描画を省く。配置は変えない)。中にはたどるのは 3 段まで
function hideOffscreen(box, depth) {
  for (const c of box.children) {
    const r = c.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) c.style.visibility = 'hidden';
    else if (depth < 3) hideOffscreen(c, depth + 1);
  }
}
// 新しい中身の入れ物: 今の #pane の子の、中身の無い写し (並べ替えの欄は、render が選択肢と受け口を付け直す)
function paneSkeleton(pane) {
  const sk = pane.cloneNode(false);
  [...pane.children].forEach((c) => {
    if (c.id !== 'listBar') { sk.appendChild(c.cloneNode(false)); return; }
    const row = sk.appendChild(c.cloneNode(true));
    const dd = row.querySelector('#sortDd'); // 選択メニューと絞り込みの置き場は空にする (写した中身には受け口が無い。render が作り直す)
    dd.replaceChildren(); dd.className = '';
    row.querySelector('#filters').replaceChildren();
  });
  return sk;
}
// 切り替えを始める: 今の中身を、そのまま写し (ghost) にして、新しいタブ (key) の中身を新しい #pane に作る。to = 行き先の番号
// 写しは作り直さずに今の要素を使う (指の下のカードが文書から外れると、その指の touchmove・touchend が document に届かなくなる)
function tabBegin(to, key) {
  const panes = $('panes'), pane = $('pane');
  const bar = document.querySelector('.tabbar').getBoundingClientRect().bottom;
  const ty = Math.max(0, bar - pane.getBoundingClientRect().top); // 中身の先頭が上の帯に隠れている分。新しい中身は、帯のすぐ下から見せる
  const top = pane.offsetTop, left = pane.offsetLeft, width = pane.offsetWidth;
  panes.style.minHeight = panes.offsetHeight + 'px'; // 新しい中身が短くても、今のスクロールの位置のまま動かす
  const fresh = paneSkeleton(pane);
  const ghost = pane;
  ghost.removeAttribute('id');
  ghost.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id')); // $('active') などが写しを指さないように
  ghost.classList.add('ghost');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { top: top + 'px', left: left + 'px', width: width + 'px' });
  hideOffscreen(ghost, 0);
  panes.insertBefore(fresh, ghost);
  panes.classList.add('moving'); // 動く間だけ、写しと中身を GPU に任せる (毎コマ描き直さず、重ねる位置を変えるだけにする)
  Object.assign(TS, { ghost, p0: TS.p.x, to, ty, w: panes.clientWidth, saved: { tab: ui.tab, site: ui.site, tag: ui.tag, status: ui.status } });
  ui.tab = key; ui.site = ''; ui.tag = ''; ui.status = '';
  render();
  tabPaint();
}

// 切り替えを終える (バネが止まったとき)。行き先が元のタブなら (スワイプを戻した)、元の中身を作り直す
function tabFinish() {
  const g = TS.ghost;
  if (!g) { if (!TS.drag) $('pane').style.transform = ''; return; }
  const back = TS.keys[Math.round(TS.p.t)] === TS.saved.tab && TS.saved.tab !== ui.tab;
  TS.ghost = null;
  g.remove();
  const pane = $('pane');
  pane.style.transform = ''; pane.style.opacity = '';
  if (back) {
    Object.assign(ui, TS.saved);
    render();
  } else {
    try { localStorage.setItem('nh-tab', ui.tab); } catch (e) { /* 覚えられなくても動く */ }
  }
  const panes = $('panes');
  panes.classList.remove('moving');
  if (!back && TS.ty) {
    // 帯のすぐ下に見えていた新しい中身の先頭を、そのままの位置に残す。新しい中身が短くてもそこまで戻れるように、次に切り替えるまで高さを足しておく
    panes.style.minHeight = Math.max(0, innerHeight - document.querySelector('.tabbar').getBoundingClientRect().bottom) + 'px';
    window.scrollBy(0, -TS.ty);
  } else panes.style.minHeight = '';
  TS.saved = null; TS.ty = 0;
}
// 動いている途中の切り替えを、行き先で終わらせる (次の切り替えを始める前)
function tabFinishNow() {
  if (!TS.ghost && !TS.running) return;
  TS.p.x = TS.p.t; TS.p.v = 0;
  tabFinish();
  tabPaint();
}

// バネを動かす (止まったら tabFinish)。スワイプの途中は、指が p を決めるので止める
function tabRun() {
  if (TS.running) return;
  TS.running = true;
  springRun({
    frame(dt) { if (!TS.drag) springStep(TS.p, dt); },
    render() { tabPaint(); },
    done() {
      if (TS.drag) { TS.running = false; return true; }
      const w = Math.max(TS.w, 300); // 中身の幅 (px) で見て、0.5px・毎秒 10px より小さくなったら止まった (タブ 1 枚の単位だと、見えない揺れが長く続く)
      const s = Math.abs(TS.p.x - TS.p.t) * w < .5 && Math.abs(TS.p.v) * w < 10;
      if (s) { TS.running = false; TS.p.x = TS.p.t; tabFinish(); tabPaint(); }
      return s;
    },
  });
}

// タブを押したとき。動かせないとき (指の操作の途中・画面に出ていない) は、これまでどおり描き直すだけ
function tabGo(key) {
  if (TS.drag) return;
  if (TS.running && TS.keys[Math.round(TS.p.t)] === key) return; // 動いている先と同じ
  tabFinishNow();
  const to = TS.keys.indexOf(key);
  if (key === ui.tab || to < 0 || NHGesture.busy() || !$('pane').offsetWidth || Math.abs(to - TS.p.x) < .01) {
    ui.tab = key; ui.site = ''; ui.tag = ''; ui.status = '';
    try { localStorage.setItem('nh-tab', key); } catch (e) { /* 覚えられなくても動く */ }
    $('panes').style.minHeight = '';
    render();
    return;
  }
  tabBegin(to, key);
  TS.p.t = to;
  tabRun();
}

// ---- 中身の横スワイプ ----
// スワイプで切り替えてよいか: カードのスワイプでの削除がオフ・選択中でない
const tabSwipeOn = () => !swipeOn(load()) && !selecting();
// 向きが決まったとき: step = 1 (次のタブへ) / -1 (前のタブへ)。隣が無ければ、今の中身を重く動かすだけ
function tabDragStart(step) {
  tabFinishNow();
  const from = TS.keys.indexOf(ui.tab);
  if (from < 0 || !$('pane').offsetWidth) return false;
  const to = from + step, has = to >= 0 && to < TS.keys.length;
  TS.p.x = TS.p.t = from; TS.p.v = 0;
  TS.drag = { from, step, has };
  if (has) tabBegin(to, TS.keys[to]);
  else TS.w = $('panes').clientWidth;
  return true;
}
// 指の横の動き dx (px)・幅 w から、スワイプを始めたタブからの動き (タブの数。+ = 次のタブの向き) を求める。隣との間は指のまま、その先は重く
function tabDragOffset(dx, w, dr) {
  let r = -dx / w;
  if (!dr.has) return r * TAB_RUBBER;
  const lo = Math.min(0, dr.step), hi = Math.max(0, dr.step);
  if (r < lo) r = lo + (r - lo) * TAB_RUBBER; else if (r > hi) r = hi + (r - hi) * TAB_RUBBER;
  return r;
}
// 離したときの行き先の番号。p = 今の位置、vx = 指の横の速さ (px/ms)。速く払ったらその向き、そうでなければ半分を越えたか
function tabReleaseTarget(dr, p, vx) {
  if (!dr.has) return dr.from;
  if (Math.abs(vx) > TAB_FLICK) return -vx * dr.step > 0 ? dr.from + dr.step : dr.from;
  return (p - dr.from) * dr.step > .5 ? dr.from + dr.step : dr.from;
}
function tabDragMove(dx) {
  TS.p.x = TS.drag.from + tabDragOffset(dx, TS.w, TS.drag);
  tabPaint();
}
// 離した (vx = 指の横の速さ px/ms)・奪われた (cancel) とき: 行き先を決めて、バネで動かす
function tabDragEnd(vx, cancel) {
  const dr = TS.drag;
  if (!dr) return;
  TS.drag = null;
  TS.p.t = cancel ? dr.from : tabReleaseTarget(dr, TS.p.x, vx);
  TS.p.v = cancel ? 0 : (-vx * 1000) / TS.w; // 指の速さ (タブ / 秒) を引き継ぐ
  tabRun();
}
// 指を受けるのは、タブの帯より下 (中身が短いときの下の空きも含む)。シート・検索欄・選択の帯・横に流れる絞り込みの列などは、そのまま
const TAB_SWIPE_SKIP = '.tabbar, .searchbar, .selbar, .sheet, .scrim, .snack, .chips, select, input, textarea';
(() => {
  let f = null; // 指 { id, sx, sy, drag (向きが決まった), log: [[時刻, x]] }
  document.addEventListener('touchstart', (e) => {
    if (f || e.touches.length !== 1 || !tabSwipeOn()) return;
    const t = e.touches[0];
    const x = e.target.closest ? e.target : document.body;
    if (x.closest(TAB_SWIPE_SKIP) || t.clientY < document.querySelector('.tabbar').getBoundingClientRect().bottom) return;
    if (!x.closest('main') && x !== document.body && x !== document.documentElement) return;
    f = { id: t.identifier, sx: t.clientX, sy: t.clientY, drag: false, log: [[e.timeStamp, t.clientX]] };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!f) return;
    const t = [...e.touches].find((x) => x.identifier === f.id);
    if (!t) return;
    const dx = t.clientX - f.sx, dy = t.clientY - f.sy;
    if (!f.drag) {
      if (Math.hypot(dx, dy) <= NHGesture.SLOP) return;
      // 縦が勝つ・カードの長押し (持ち上げ) の途中なら、何もしない (カードの操作は、同じ指の動きを先に受けて、横ならスクロール扱いで手放している)
      if (Math.abs(dx) <= Math.abs(dy) * 1.2 || NHGesture.busy() || !tabDragStart(dx < 0 ? 1 : -1)) { f = null; return; }
      f.drag = true;
    }
    if (e.cancelable) e.preventDefault();
    f.log.push([e.timeStamp, t.clientX]);
    while (f.log.length > 2 && e.timeStamp - f.log[0][0] > TAB_VEL_MS) f.log.shift();
    tabDragMove(dx);
  }, { passive: false });
  const end = (e, cancel) => {
    if (!f || ![...e.changedTouches].some((x) => x.identifier === f.id)) return;
    const g = f; f = null;
    if (!g.drag) return;
    const a = g.log[0], b = g.log[g.log.length - 1];
    tabDragEnd(b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0, cancel);
  };
  document.addEventListener('touchend', (e) => end(e, false));
  document.addEventListener('touchcancel', (e) => end(e, true)); // OS の戻るジェスチャーなどに指を奪われた: 元のタブへ戻す
})();
