// list.html: バネの計算と、動かすための 1 本のループ (DesignBookmark の motion.js と同じ式。バネの値は使う側が決める)
// 使い方: const s = spring(初期値, 硬さ k, 減衰 c); s.t = 行き先; springRun({frame(dt), render(), done()})。done() が true になったら、そのループの対象から外す
// 「動きを減らす」設定のときは、減衰を臨界 (2√k) にして、跳ねないようにする (元の motion.js と同じ)
var SPRING_REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
// 初期値 x・硬さ k・減衰 c のバネを作る (t = 行き先、v = 速さ)
function spring(x, k, c) { return { x, v: 0, t: x, k, c: SPRING_REDUCE ? 2 * Math.sqrt(k) : c }; }
// 作ったバネの硬さ・減衰を変える (動きを減らす設定では臨界減衰にする)
function springTune(s, k, c) { s.k = k; s.c = SPRING_REDUCE ? 2 * Math.sqrt(k) : c; }
// バネを dt 秒ぶん進める (速さを先に更新し、その速さで位置を進める)
function springStep(s, dt) { s.v += (-s.k * (s.x - s.t) - s.c * s.v) * dt; s.x += s.v * dt; }
// 位置と速さがほぼ止まり、行き先に着いたか (true なら動きを終えてよい)
function springSettled(s) { return Math.abs(s.x - s.t) < .005 && Math.abs(s.v) < .005; }
var SPRING_COMPS = new Set();
var SPRING_RAF = 0;
var SPRING_LAST = 0;
// 登録された動きを 1 フレームぶん進める (1 回の更新を 4 分割して安定させる)。終わった動きは外し、残りが無ければループを止める
function springLoop(now) {
  // rAF の時刻はコマの始まり (重い描き直しのあとは、springRun が覚えた時刻より前のことがある)。戻った分は 0 にする (負の刻みで逆に跳ねていた)
  const dt = Math.min(Math.max(0, now - SPRING_LAST) / 1000, 1 / 30); SPRING_LAST = Math.max(SPRING_LAST, now);
  SPRING_COMPS.forEach((c) => { for (let k = 0; k < 4; k++) c.frame(dt / 4); c.render(); if (c.done()) SPRING_COMPS.delete(c); });
  SPRING_RAF = SPRING_COMPS.size ? requestAnimationFrame(springLoop) : 0;
}
// 動きを登録し、ループが止まっていれば動かし始める
function springRun(comp) {
  SPRING_COMPS.add(comp);
  if (!SPRING_RAF) { SPRING_LAST = performance.now(); SPRING_RAF = requestAnimationFrame(springLoop); }
}

// ---- 選びの印 (Tab pill) の動き: 左右の端を 2 本のバネで動かす (DesignBookmark の Tab pill を参考に作り直したもの) ----
// 進む向きの端は硬く速く (620/40)、後ろの端はやわらかく遅れて (170/19) ついてくるので、行き先へ伸びてから尻尾を引き込む。値は元と同じ。
// st = 箱ごとの状態 (pillState())。印の要素 thumb は、箱を作り直しても残るもの (設定の segPick) でも、そのたびに作るもの (リストのタブ) でもよい。
function pillState() { return { A: spring(0, 170, 19), B: spring(0, 170, 19), cur: -1, count: 0, thumb: null, running: false }; }
// 印の位置と幅を、バネの現在値から style へ反映する
function pillPaint(st) {
  if (!st.thumb) return;
  st.thumb.style.transform = 'translateX(' + st.A.x.toFixed(2) + 'px)';
  st.thumb.style.width = Math.max(0, st.B.x - st.A.x).toFixed(2) + 'px';
}
// idx = 選んだ番号、count = 選択肢の数、L・R = 選んだボタンの左右の端 (箱の中の位置)。snap = 滑らせずに置く
function pillMove(st, thumb, idx, count, L, R, snap) {
  st.thumb = thumb;
  const first = snap || st.cur < 0 || st.count !== count; // 最初・選択肢の数が変わったときも、動かさず置く
  if (!first && st.A.t === L && st.B.t === R) { pillPaint(st); return; }
  const dir = idx >= st.cur ? 1 : -1;
  st.cur = idx; st.count = count;
  st.A.t = L; st.B.t = R;
  // 進む向きは右端 (B) を硬く速く、後ろの端 (A) をやわらかく遅らせる (向きが逆なら入れ替える)
  if (dir > 0) { springTune(st.B, 620, 40); springTune(st.A, 170, 19); } else { springTune(st.A, 620, 40); springTune(st.B, 170, 19); }
  if (first) { st.A.x = L; st.B.x = R; st.A.v = st.B.v = 0; }
  pillPaint(st);
  thumb.hidden = false;
  // ループが動いていなければ、この印の動きを登録して動かし始める
  if (!st.running) {
    st.running = true;
    springRun({
      frame(dt) { springStep(st.A, dt); springStep(st.B, dt); },
      render() { pillPaint(st); },
      done() { const d = springSettled(st.A) && springSettled(st.B); if (d) st.running = false; return d; },
    });
  }
}
