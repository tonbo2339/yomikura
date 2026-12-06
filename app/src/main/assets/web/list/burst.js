// list.html: 「後で読むに追加」を押したときの動き (DesignBookmark の Like burst を参考に作り直したもの)。
// 押した印がつぶれてバネで跳ね返り、色が付き、小さな点が輪になって飛んで消える。ばねの値は元と同じ (跳ね 520/13・色 300/26)。
// 使い方: データを書き換えたあと burstAdd(ボタン, render)。動きが終わってから done を呼ぶ (先に render すると、ボタンごと作り直されて動きが消える)
var BURST_MS = 800; // 動きの長さの上限
// 点の色: アプリの色 (リストの色変数) を使う。足りない色は同じ色の繰り返しでよい
var BURST_COLORS = ['--accent', '--narou', '--hameln', '--kakuyomu', '--narou18', '--warn', '--st-complete', '--accent'];
// opts = {icon: 動きのあとの印 (既定 'check')、label: 読み上げ名、color: 最後の色 (既定はアクセントの緑)}
function burstAdd(btn, done, opts) {
  const o = Object.assign({ icon: 'check', label: 'リストに追加済み', color: 'var(--accent-text)' }, opts);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || btn.dataset.busy) { done(); return; }
  btn.dataset.busy = '1';
  btn.innerHTML = svg(o.icon);
  btn.setAttribute('aria-label', o.label);
  const icon = btn.querySelector('svg');
  const ring = el('span', 'burst');
  const dots = BURST_COLORS.map((c, i) => {
    const d = el('i'); d.style.background = 'var(' + c + ')'; ring.appendChild(d);
    return { el: d, a: i / BURST_COLORS.length * Math.PI * 2 + .2 };
  });
  btn.appendChild(ring);
  // 値 v を a〜b の範囲に収める
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const H = spring(1, 520, 13), F = spring(0, 300, 26);
  H.x = .6; H.v = 9; F.t = 1;
  let bt = 0, last = performance.now(), total = 0;
  // 1 フレームごとに、印の跳ね・色・点の位置を進めて描く。時間が過ぎたら done を呼んで終わる
  (function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30); last = now; total += dt; bt += dt;
    for (let k = 0; k < 4; k++) { springStep(H, dt / 4); springStep(F, dt / 4); }
    const sq = H.x;
    icon.style.transform = 'scale(' + (sq * (2 - Math.min(sq, 1.15))).toFixed(4) + ',' + sq.toFixed(4) + ')';
    btn.style.color = 'color-mix(in srgb, ' + o.color + ' ' + (clamp(F.x, 0, 1) * 100).toFixed(1) + '%, var(--sub))';
    // 点は速く飛び出し、ゆっくりになり、縮んで消える
    const k = clamp(bt / .55, 0, 1), e = 1 - Math.pow(1 - k, 3);
    dots.forEach((d, i) => {
      const r = 10 + e * (22 + (i % 2) * 6);
      d.el.style.opacity = k >= 1 ? 0 : (1 - k * k).toFixed(3);
      d.el.style.transform = 'translate(' + (Math.cos(d.a) * r).toFixed(2) + 'px,' + (Math.sin(d.a) * r).toFixed(2) + 'px) scale(' + (1 - .7 * k).toFixed(3) + ')';
    });
    if (total * 1000 < BURST_MS && btn.isConnected) requestAnimationFrame(frame);
    else done();
  })(last);
}
