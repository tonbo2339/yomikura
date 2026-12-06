// ランキング・検索の一覧のボタン (後で読む・お気に入り) を押したときの動き (DesignBookmark の Like burst を参考に作り直したもの。サイト上の画面)。
// ボタンの頭の印 (＋ ✓ ☆ ★) がつぶれてバネで跳ね返り、追加のときは小さな点が輪になって飛んで消える。外すときは小さくへこむだけ。
// ばねの値は元と同じ (跳ね 520/13)。アプリ内ページの同じ動きは web/list/burst.js (こちらはサイトのページの中なので、アプリの CSS 変数が使えず、色を直に持つ)。
// ctx なし。戻り値: {label (ボタンの文字を作る), play (動きを再生)}
window.NH_UI_LIST_BURST = function () {
  const COLORS = ['#2f8f5b', '#4a8fe0', '#e07b3c', '#22b3a4', '#d9529a', '#e0a030', '#8a3fb8', '#2f8f5b'];
  const MS = 800; // 動きの長さの上限
  // 値を a〜b の範囲に収める
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // 動きを付けてよいか (動きを減らす設定なら false)
  const canAnimate = () => typeof requestAnimationFrame === 'function' && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ボタンの文字を「印 + 名前」に作り直す (印の部分だけを動かせるように。textContent は「印 名前」のまま)
  function label(btn, sym, text) {
    btn.textContent = '';
    const s = document.createElement('span');
    s.className = 'nh-sym';
    s.textContent = sym;
    btn.append(s, ' ' + text);
  }

  // on = 追加 (点も飛ばす) / off = 外す (小さくへこむだけ)
  function play(btn, on) {
    const sym = btn.querySelector('.nh-sym');
    if (!sym || !canAnimate()) return;
    const ring = document.createElement('span');
    ring.className = 'nh-burst';
    const dots = on ? COLORS.map((c, i) => {
      const d = document.createElement('i'); d.style.background = c; ring.appendChild(d);
      return { el: d, a: i / COLORS.length * Math.PI * 2 + .2 };
    }) : [];
    sym.appendChild(ring);
    // ばねの状態 (x: 位置、v: 速さ、t: 目標、k: ばね定数、c: 減衰)
    const H = { x: on ? .6 : .85, v: on ? 9 : 3, t: 1, k: 520, c: 13 };
    let bt = 0, total = 0, last = performance.now();
    // 1 フレームごとに、ばねと点の位置を進める。MS を過ぎたら片付ける
    (function frame(now) {
      const dt = Math.min((now - last) / 1000, 1 / 30); last = now; total += dt; bt += dt;
      for (let k = 0; k < 4; k++) { H.v += (-H.k * (H.x - H.t) - H.c * H.v) * dt / 4; H.x += H.v * dt / 4; }
      sym.style.transform = 'scale(' + (H.x * (2 - Math.min(H.x, 1.15))).toFixed(4) + ',' + H.x.toFixed(4) + ')';
      // 点の広がり (0→1。終わりに向けてゆっくりになる)
      const k = clamp(bt / .55, 0, 1), e = 1 - Math.pow(1 - k, 3);
      dots.forEach((d, i) => {
        const r = 8 + e * (18 + (i % 2) * 5);
        d.el.style.opacity = k >= 1 ? 0 : (1 - k * k).toFixed(3);
        d.el.style.transform = 'translate(' + (Math.cos(d.a) * r).toFixed(2) + 'px,' + (Math.sin(d.a) * r).toFixed(2) + 'px) scale(' + (1 - .7 * k).toFixed(3) + ')';
      });
      if (total * 1000 < MS && sym.isConnected) requestAnimationFrame(frame);
      else { sym.style.transform = ''; ring.remove(); }
    })(last);
  }
  return { label, play };
};
