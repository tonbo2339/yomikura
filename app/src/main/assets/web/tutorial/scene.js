// 使い方のスライドの、動く見本の土台 (1 枚ぶんの「場面」)。見本の中身は tutorial/mocks.js、バネの計算は spring.js。
// 場面は、予約した手順 (at) とバネの動き (move) を持ち、stop() で全部止める (スライドを送ったとき・画面が隠れたとき)。
// 「動きを減らす」設定 (SPRING_REDUCE) のときは、手順を待たずにすぐ行い、バネも行き先へ置く。くり返さないので、最後の様子が止まって見える。
// root は枠 (.tm)。見本の部品は、その中に作るキャンバス (sc.stage = .tm-canvas) に置く。
// 指と位置 (point・root の幅や高さ) は、縮める前の見た目の px で扱う (指はキャンバスの外 = 枠に置くので、縮まない)
function tutScene(root) {
  const timers = new Set();
  let alive = true;
  const reduce = typeof SPRING_REDUCE !== 'undefined' && SPRING_REDUCE;
  const stage = el('div', 'tm-canvas');
  root.appendChild(stage);
  const sc = {
    root, stage, reduce,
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
      const a = root.getBoundingClientRect(), b = node.getBoundingClientRect();
      return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2 };
    },
    stop() { alive = false; timers.forEach(clearTimeout); timers.clear(); },
  };
  return sc;
}

// 見本の中を動く指 (押す場所を示す丸)。move で行き先へ滑り、tap で押す動き (縮んで戻る・波紋) をする
function tutFinger(sc) {
  const node = el('div', 'tm-finger');
  sc.root.appendChild(node);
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

// キャンバスを、枠 (.tm) の幅に合わせて丸ごと縮める (キャンバスは 280 × 168px の決まった大きさ。tutorial/style.css の .tm-canvas)。
// 枠の幅が変わったら (回転など) 測り直す。戻り値は見張りをやめる関数
function tutWatchScale(root) {
  const canvas = root.querySelector('.tm-canvas');
  if (!canvas) return () => {};
  tutCancelTextZoom(canvas);
  const fit = () => { if (canvas.offsetWidth) canvas.style.transform = 'scale(' + (root.clientWidth / canvas.offsetWidth).toFixed(4) + ')'; };
  fit();
  if (typeof ResizeObserver === 'undefined') return () => {};
  const ro = new ResizeObserver(fit);
  ro.observe(root);
  return () => ro.disconnect();
}
// 端末の文字の大きさの設定 (WebView の textZoom) は、指定した文字の大きさに倍率を掛けて、文字だけを拡大する。見本の中だけ、それを打ち消す。
// 1. text-size-adjust の割合は、その倍率に掛け算される (新しい WebView。2026-12 の 158 で確かめた) ので、「100% ÷ 倍率」にする。
//    指定する文字の大きさは変えないので、WebView の最小の文字 (8px。これより小さい指定は 8px になる) にも当たらない。
// 2. 効かない WebView (133 で確かめた) では、キャンバスの文字の大きさを倍率で割る。最小の文字に当たる大きな倍率 (1.3 倍など) では打ち消しきれないので、
//    .tm-squeeze を付けて、横に並ぶ部品を縮める
function tutCancelTextZoom(canvas) {
  const z = tutTextZoom(document.body);
  if (Math.abs(z - 1) < 0.01) return;
  canvas.style.textSizeAdjust = canvas.style.webkitTextSizeAdjust = (100 / z).toFixed(2) + '%';
  if (Math.abs(tutTextZoom(canvas) - 1) < 0.02) return;
  canvas.style.textSizeAdjust = canvas.style.webkitTextSizeAdjust = '';
  canvas.style.fontSize = (parseFloat(getComputedStyle(canvas).fontSize) / z / z).toFixed(2) + 'px';
  if (tutTextZoom(canvas) > 1.02) canvas.classList.add('tm-squeeze'); // それでも大きいまま: 部品を縮めて、枠からはみ出さないようにする (名前の端が切れる)
}
// 置き場所 parent の中での、文字の拡大の倍率 (1 = 拡大なし)。100px を指定した文字が、実際に何 px になるかで測る
function tutTextZoom(parent) {
  const p = document.createElement('i');
  p.style.cssText = 'position:absolute;visibility:hidden;font-size:100px';
  parent.appendChild(p);
  const z = parseFloat(getComputedStyle(p).fontSize) / 100;
  p.remove();
  return z > 0 ? z : 1;
}
