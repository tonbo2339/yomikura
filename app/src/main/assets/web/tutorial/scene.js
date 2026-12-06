// 使い方のスライドの、動く見本の土台 (1 枚ぶんの「場面」)。見本の中身は tutorial/mocks.js、バネの計算は spring.js。
// 場面は、予約した手順 (at) とバネの動き (move) を持ち、stop() で全部止める (スライドを送ったとき・画面が隠れたとき)。
// 「動きを減らす」設定 (SPRING_REDUCE) のときは、手順を待たずにすぐ行い、バネも行き先へ置く。くり返さないので、最後の様子が止まって見える。
function tutScene(stage) {
  const timers = new Set();
  let alive = true;
  const reduce = typeof SPRING_REDUCE !== 'undefined' && SPRING_REDUCE;
  const sc = {
    stage, reduce,
    get alive() { return alive; },
    // ms ミリ秒後に fn を行う (止めたあとは行わない)
    at(ms, fn) {
      if (reduce) { if (alive) fn(); return; }
      const id = setTimeout(() => { timers.delete(id); if (alive) fn(); }, ms);
      timers.add(id);
    },
    // ms ミリ秒後に、見本を最初からやり直す (動きを減らす設定では、くり返さない)
    loop(ms, again) { if (!reduce) sc.at(ms, again); },
    // バネ s を行き先 to へ動かし、動いている間 apply(今の値) を呼ぶ。同じバネを動かしている途中なら、行き先だけ変える
    move(s, to, apply) {
      s.t = to;
      if (reduce) { s.x = to; s.v = 0; apply(to); return; }
      if (s.running) return;
      s.running = true;
      springRun({
        frame: (dt) => springStep(s, dt),
        render: () => { if (alive) apply(s.x); },
        done: () => { const end = !alive || springSettled(s); if (end) s.running = false; return end; },
      });
    },
    // バネ s を、動かさずに値 x へ置く
    put(s, x, apply) { s.x = s.t = x; s.v = 0; apply(x); },
    // 要素 node の真ん中の位置 (見本の箱の左上から)
    point(node) {
      const a = stage.getBoundingClientRect(), b = node.getBoundingClientRect();
      return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2 };
    },
    stop() { alive = false; timers.forEach(clearTimeout); timers.clear(); },
  };
  return sc;
}

// 見本の中を動く指 (押す場所を示す丸)。move で行き先へ滑り、tap で押す動き (縮んで戻る・波紋) をする
function tutFinger(sc) {
  const node = el('div', 'tm-finger');
  sc.stage.appendChild(node);
  const x = spring(0, 170, 21), y = spring(0, 170, 21), s = spring(0, 420, 22);
  const paint = () => { node.style.transform = 'translate(' + (x.x - 15).toFixed(1) + 'px,' + (y.x - 15).toFixed(1) + 'px) scale(' + Math.max(0, s.x).toFixed(3) + ')'; };
  return {
    // 指を出さずに、位置だけ置く
    place(p) { sc.put(x, p.x, paint); sc.put(y, p.y, paint); sc.put(s, 0, paint); },
    show() { sc.move(s, 1, paint); },
    hide() { sc.move(s, 0, paint); },
    go(p) { sc.move(x, p.x, paint); sc.move(y, p.y, paint); },
    tap() {
      sc.move(s, 0.78, paint);
      sc.at(120, () => sc.move(s, 1, paint));
      node.classList.remove('tm-ripple'); void node.offsetWidth; node.classList.add('tm-ripple');
    },
  };
}

// 見本の横の並び (タブバー・ボタンの列など) が箱からはみ出すときは、見本の文字を小さくして収める (端末の文字を大きくしたとき)。
// 見本の文字の大きさは、箱 (.tm) の大きさに対する em で書いてあるので、箱の文字だけを変えれば足りる。WebView の文字の拡大がかかった値を測って割り戻すと二重に縮むので、小さい方へ順に試す。
// 縮めるだけで、大きくは戻さない (戻すと、部品の大きさの変化を見張っているとき、縮める・戻すをくり返す)
const TUT_FIT_SIZES = [12, 11, 10, 9, 8];
function tutFit(stage) {
  const rows = stage.querySelectorAll('.tm-bar, .tm-top, .tm-row, .tm-guide, .tm-tabbar');
  // はみ出すか: 横に並ぶ子の幅 (transform の影響を受けない offsetWidth) と隙間・余白の合計が、列の幅を超えるか。
  // scrollWidth は使わない (弾んで出る途中で縮んでいる部品の分を数えないので、はみ出しを見落とす)
  const need = (n) => {
    const cs = getComputedStyle(n);
    if (cs.flexDirection === 'column') return 0;
    const kids = [...n.children].filter((k) => getComputedStyle(k).position !== 'absolute');
    const gap = parseFloat(cs.columnGap) || 0;
    return kids.reduce((w, k) => w + k.offsetWidth, 0) + gap * Math.max(0, kids.length - 1) + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  };
  const over = () => [...rows].some((n) => need(n) > n.clientWidth + 1);
  if (!over()) return;
  const now = parseFloat(stage.style.fontSize) || TUT_FIT_SIZES[0];
  for (const px of TUT_FIT_SIZES.filter((p) => p < now)) {
    stage.style.fontSize = px + 'px';
    if (!over()) return;
  }
}
// 見本の部品の大きさが変わったら (フォントの読み込み・数の表示の変化など)、収まるか測り直す。戻り値は見張りをやめる関数
function tutWatchFit(stage) {
  tutFit(stage);
  if (typeof ResizeObserver === 'undefined') return () => {};
  const ro = new ResizeObserver(() => tutFit(stage));
  stage.querySelectorAll('.tm-bar > *, .tm-top > *, .tm-row > *, .tm-guide > *').forEach((n) => ro.observe(n));
  return () => ro.disconnect();
}
