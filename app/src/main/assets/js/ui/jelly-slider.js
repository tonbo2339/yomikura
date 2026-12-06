// ゼリーのスライダー (DesignBookmark の Jelly slider を、素の JS で作り直した部品)。設定の画面 (web/settings) と、話ページの「表示の設定」(ui-viewer.js) が、同じこのファイルを使う。
// つまみはバネで指を追い、速さに合わせて横に伸びる。動かしている間は、値のしずくがつまみから上に出て (同じ「goo」フィルターの層なので、液体のようにつながる)、離すと戻る。
// 端より先へ引くと、ゴムのように重くなって戻る。目盛りは、値が通り過ぎた分だけ色が付く。
// バネの値は元のまま: 追う 900/50・しずく 420/22・離す 300/14・キーなどで滑らせる 420/34・しずくの横の遅れ 260/18・押したときの大きさ 520/16・goo のぼかし 8。
//
// 使い方: const s = NH_JELLY.create(host, {min, max, step, value, label, format, drop, ticks, pageStep, engine, onInput, onChange});
//   format(v) = 読み上げ用の値の文 (aria-valuetext)。drop(v) = しずくの中の短い文字 (無ければ format)。
//   ticks = {minor: 小さい目盛りの間隔 (値), major: [数字を出す値…], text(v) = 数字の文}。無ければ目盛りを出さない。
//   onInput(v) = 動かしている間に値が変わるたび。onChange(v) = 離したとき・キーで変えたとき (値が変わっていれば)。
//   engine = バネの計算とループ ({reduce, spring, tune, step, settled, run})。アプリ内のページは web/spring.js を渡す。無ければ、このファイルの中の同じ式のループを使う (サイトのページには spring.js が無い)。
//   戻り値: {el, value (今の値), set(v, snap) (外から値を変える。snap = 滑らせずに置く), layout() (幅を測り直す), destroy()}。
// 見た目の色は CSS の変数 (--nh-jelly-fill など。下の CSS の説明) で、使う側が決める。CSS はこのファイルが 1 回だけ <style> で入れる (サイトの CSS に負けないよう、全部 !important)。
(function (root) {
  if (root.NH_JELLY) return; // 二重に注入されても、2 度は作らない

  // ---- 値の計算 (画面に触らない。テストはここを直に呼ぶ) ----
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // step の小数の桁数 (0.1 → 1)。足し算の誤差 (0.30000000000000004) を丸めるのに使う
  const decimals = (step) => { const s = String(step); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
  // 値を、min から step 刻みのいちばん近い値に丸める (max が刻みに乗らないときは、max を超えない最後の刻みまで)
  function snap(v, min, max, step) {
    if (!(step > 0)) step = 1;
    if (!Number.isFinite(v)) v = min;
    const last = Math.floor((max - min) / step + 1e-9); // 刻みの数
    const n = clamp(Math.round((v - min) / step), 0, Math.max(0, last));
    return Number((min + n * step).toFixed(decimals(step) + decimals(min)));
  }
  // 値 → つまみの中心の位置 (幅 w の線の中を、半径 r ぶん内側で動く)
  const toX = (v, min, max, w, r) => r + (max > min ? (v - min) / (max - min) : 0) * Math.max(w - 2 * r, 1);
  // つまみの中心の位置 → 値 (丸める前。端は min・max で止める)
  const toV = (x, min, max, w, r) => min + clamp((x - r) / Math.max(w - 2 * r, 1), 0, 1) * (max - min);
  // 端より先は、ゴムのように重くする (どこまで引いても、端から d より先へは行かない)
  const rubber = (x, lo, hi, d = 18) =>
    x < lo ? lo - (1 - 1 / ((lo - x) * .55 / d + 1)) * d :
    x > hi ? hi + (1 - 1 / ((x - hi) * .55 / d + 1)) * d : x;
  // PageUp / PageDown で動く量 (指定が無ければ、幅の 1 割を刻みに丸めたもの。最低 1 刻み)
  const pageOf = (min, max, step, page) => (page > 0 ? page : Math.max(step, Math.round((max - min) / 10 / step) * step));
  // キーを押したあとの値 (関係ないキーなら null)。右・上で増え、左・下で減る
  function keyTarget(key, v, min, max, step, page) {
    const big = pageOf(min, max, step, page);
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big }[key];
    if (key === 'Home') return snap(min, min, max, step);
    if (key === 'End') return snap(max, min, max, step);
    return d === undefined ? null : snap(v + d, min, max, step);
  }
  // 目盛りの一覧 [{v, p (0〜1 の位置), major}]。小さい目盛りは min から minor おき、数字を出す値 (major) は必ず入れる
  function tickList(min, max, ticks) {
    if (!ticks || !(max > min)) return [];
    const major = (ticks.major || []).filter((v) => v >= min && v <= max);
    const at = new Map();
    const minor = ticks.minor > 0 ? ticks.minor : 0;
    if (minor) for (let i = 0; min + i * minor <= max + 1e-9 && i < 200; i++) at.set(Number((min + i * minor).toFixed(6)), false);
    major.forEach((v) => at.set(v, true));
    return [...at.keys()].sort((a, b) => a - b).map((v) => ({ v, p: (v - min) / (max - min), major: at.get(v) }));
  }

  // ---- バネの計算とループ (engine を渡されなかったとき用。式と刻み方は web/spring.js と同じ) ----
  let own = null;
  function ownEngine() {
    if (own) return own;
    const reduce = typeof root.matchMedia === 'function' && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const comps = new Set();
    let raf = 0, last = 0;
    // 登録された動きを 1 フレームぶん進める (4 分割して安定させる)。終わった動きは外し、残りが無ければ止める
    const loop = (now) => {
      const dt = Math.min(Math.max(0, now - last) / 1000, 1 / 30); last = Math.max(last, now);
      comps.forEach((c) => { for (let k = 0; k < 4; k++) c.frame(dt / 4); c.render(); if (c.done()) comps.delete(c); });
      raf = comps.size ? root.requestAnimationFrame(loop) : 0;
    };
    own = {
      reduce, comps,
      spring: (x, k, c) => ({ x, v: 0, t: x, k, c: reduce ? 2 * Math.sqrt(k) : c }), // 「動きを減らす」では臨界減衰 (跳ねない)
      tune: (s, k, c) => { s.k = k; s.c = reduce ? 2 * Math.sqrt(k) : c; },
      step: (s, dt) => { s.v += (-s.k * (s.x - s.t) - s.c * s.v) * dt; s.x += s.v * dt; },
      settled: (s) => Math.abs(s.x - s.t) < .005 && Math.abs(s.v) < .005,
      run: (c) => { comps.add(c); if (!raf) { last = root.performance.now(); raf = root.requestAnimationFrame(loop); } },
    };
    return own;
  }

  // ---- 見た目 ----
  // 色は使う側が変数で決める (無いときは右の値):
  //   --nh-jelly-fill (つまみ・しずく・線の塗り。不透明な色) / --nh-jelly-on (しずくの中の文字) / --nh-jelly-track (線の地)
  //   --nh-jelly-mark・--nh-jelly-major (目盛り・数字を出す目盛り) / --nh-jelly-lit (通り過ぎた目盛り) / --nh-jelly-num・--nh-jelly-num-lit (数字) / --nh-jelly-focus (フォーカスの枠)
  // 線と目盛りは、左右の端がそろう。つまみは線の中を動き (左右 12px 内側)、数字は、その値のときのつまみの中心に合わせる。
  // 「;」は、入れるときに全部「!important;」にする (JS が style で動かす transform・width・opacity・--p は、ここに書かない)
  const CSS = `
    .nh-jelly *{margin:0;padding:0;}
    .nh-jelly,.nh-jelly *{box-sizing:border-box;border:0;min-width:0;min-height:0;max-width:none;max-height:none;float:none;background:none;box-shadow:none;text-shadow:none;letter-spacing:normal;text-indent:0;}
    .nh-jelly{display:block;position:relative;flex:1 1 0;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;}
    .nh-jelly-rail{display:block;position:relative;height:32px;touch-action:pan-y;cursor:pointer;}
    .nh-jelly-track{display:block;position:absolute;left:0;right:0;top:13px;height:6px;border-radius:999px;background:var(--nh-jelly-track,rgba(118,118,128,.28));overflow:hidden;}
    .nh-jelly-fill{display:block;position:absolute;left:0;top:0;bottom:0;background:var(--nh-jelly-fill,#157a42);border-radius:999px;}
    .nh-jelly-goo{display:block;position:absolute;left:-40px;right:-40px;top:-80px;height:140px;pointer-events:none;}
    .nh-jelly-blob{display:block;position:absolute;left:0;top:0;background:var(--nh-jelly-fill,#157a42);border-radius:50%;will-change:transform;}
    .nh-jelly-drop{width:36px;height:36px;}
    .nh-jelly-thumb{width:28px;height:28px;}
    .nh-jelly-label{display:grid;place-items:center;position:absolute;left:0;top:0;width:36px;height:36px;font:inherit;font-size:11px;font-weight:700;line-height:1;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--nh-jelly-on,#fff);pointer-events:none;will-change:transform,opacity;}
    .nh-jelly-hit{display:block;position:absolute;left:0;right:0;top:0;bottom:0;border-radius:16px;outline:none;}
    .nh-jelly-hit:focus-visible{outline:2px solid var(--nh-jelly-focus,#157a42);outline-offset:2px;}
    .nh-jelly-ticks{display:block;margin-top:6px;pointer-events:none;}
    .nh-jelly-marks{display:block;position:relative;height:8px;}
    .nh-jelly-marks i{display:block;position:absolute;top:0;left:calc(12px + (100% - 24px) * var(--p,0));width:1.5px;height:4px;margin-left:-.75px;border-radius:1px;background:var(--nh-jelly-mark,rgba(118,118,128,.4));transition:background .2s ease,height .25s cubic-bezier(.3,1.5,.5,1);}
    .nh-jelly-marks i.major{height:8px;background:var(--nh-jelly-major,rgba(60,60,67,.5));}
    .nh-jelly-marks i.on,.nh-jelly-marks i.major.on{background:var(--nh-jelly-lit,#157a42);}
    .nh-jelly-nums{display:block;position:relative;height:14px;margin-top:4px;font:inherit;font-size:10px;font-weight:500;line-height:14px;color:var(--nh-jelly-num,rgba(60,60,67,.75));font-variant-numeric:tabular-nums;}
    .nh-jelly-nums span{display:block;position:absolute;top:0;left:calc(12px + (100% - 24px) * var(--p,0));transform:translateX(-50%);white-space:nowrap;font:inherit;color:inherit;transition:color .2s ease;}
    .nh-jelly-nums span.on{color:var(--nh-jelly-num-lit,#12703c);}
    .nh-jelly-svg{display:block;position:absolute;width:0;height:0;overflow:hidden;}
    @media (prefers-reduced-motion:reduce){.nh-jelly-marks i,.nh-jelly-nums span{transition:none;}}
  `.replace(/;/g, '!important;');
  // CSS を、その文書に 1 回だけ入れる
  function ensureStyle(doc) {
    if (doc.getElementById('nh-jelly-style')) return;
    const st = doc.createElement('style');
    st.id = 'nh-jelly-style';
    st.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(st);
  }
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let serial = 0;
  // つまみとしずくを 1 つの液体に見せるフィルター (ぼかしてから、アルファを切り立たせる)。スライダーごとに自分の id で持つ
  function gooFilter(doc, id) {
    const el = (name, attrs) => { const e = doc.createElementNS(SVG_NS, name); Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k])); return e; };
    const svg = el('svg', { width: 0, height: 0, 'aria-hidden': 'true', class: 'nh-jelly-svg' });
    const f = el('filter', { id, x: '-50%', y: '-50%', width: '200%', height: '200%' });
    f.appendChild(el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: BLUR, result: 'b' }));
    f.appendChild(el('feColorMatrix', { in: 'b', mode: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10', result: 'g' }));
    f.appendChild(el('feComposite', { in: 'SourceGraphic', in2: 'g', operator: 'atop' }));
    svg.appendChild(f);
    return svg;
  }

  // バネの値 (元の Jelly slider と同じ) [硬さ, 減衰]
  const SPR = { follow: [900, 50], bubble: [420, 22], release: [300, 14], glide: [420, 34], lag: [260, 18], press: [520, 16] };
  const BLUR = 8;
  // R = つまみの半径、TR = 描くつまみの半分の大きさ (goo フィルターが縁を 2px ほど削るので、28 で描いて 24 に見せる)、D = しずくの半径、
  // OX・OY = goo の層のずれ、CY = 線の中心の高さ、RISE = しずくが上がる量、REST_DROP = しまっているときのしずくの大きさ
  const R = 12, TR = 14, D = 18, OX = 40, OY = 80, CY = 16, RISE = -38, REST_DROP = .5;
  const SLOP = 6; // 指は、横にこれだけ動いてから「動かしている」とみなす (縦のスクロールと取り違えない)

  function create(host, opts) {
    const doc = host.ownerDocument;
    const E = opts.engine || ownEngine();
    const min = Number(opts.min), max = Number(opts.max), step = opts.step > 0 ? Number(opts.step) : 1;
    const format = opts.format || String, dropText = opts.drop || format;
    const fix = (v) => snap(Number(v), min, max, step);
    ensureStyle(doc);

    // ---- 部品を組み立てる ----
    const mk = (tag, cls) => { const e = doc.createElement(tag); if (cls) e.className = cls; return e; };
    const gooId = 'nh-jelly-goo-' + (++serial);
    host.classList.add('nh-jelly');
    host.textContent = '';
    const rail = mk('div', 'nh-jelly-rail'), track = mk('div', 'nh-jelly-track'), fill = mk('div', 'nh-jelly-fill');
    const goo = mk('div', 'nh-jelly-goo'), drop = mk('div', 'nh-jelly-blob nh-jelly-drop'), thumb = mk('div', 'nh-jelly-blob nh-jelly-thumb');
    const label = mk('div', 'nh-jelly-label'), hit = mk('div', 'nh-jelly-hit');
    goo.style.filter = 'url(#' + gooId + ')';
    label.setAttribute('aria-hidden', 'true');
    hit.setAttribute('role', 'slider');
    hit.setAttribute('tabindex', '0');
    hit.setAttribute('aria-orientation', 'horizontal');
    if (opts.label) hit.setAttribute('aria-label', opts.label);
    hit.setAttribute('aria-valuemin', String(min));
    hit.setAttribute('aria-valuemax', String(fix(max)));
    track.appendChild(fill); goo.append(drop, thumb);
    rail.append(track, goo, label, hit);
    host.append(gooFilter(doc, gooId), rail);
    // 線の下の目盛り (通り過ぎた分に色を付ける)
    const ticks = tickList(min, max, opts.ticks);
    const marks = [], nums = [];
    if (ticks.length) {
      const box = mk('div', 'nh-jelly-ticks'), markBox = mk('div', 'nh-jelly-marks'), numBox = mk('div', 'nh-jelly-nums');
      box.setAttribute('aria-hidden', 'true');
      ticks.forEach((t) => {
        const m = mk('i', t.major ? 'major' : '');
        m.style.setProperty('--p', String(t.p));
        markBox.appendChild(m); marks.push([t.v, m]);
        if (!t.major) return;
        const n = mk('span');
        n.style.setProperty('--p', String(t.p));
        n.textContent = (opts.ticks.text || format)(t.v);
        numBox.appendChild(n); nums.push([t.v, n]);
      });
      box.append(markBox, numBox);
      host.appendChild(box);
    }

    // ---- 状態 ----
    let value = fix(opts.value);         // 今の値 (使う側に伝えた値。バネの途中の位置ではない)
    let W = 0;                           // 線の幅 (隠れたページの中では 0。見えたときに測り直す)
    const X = E.spring(0, ...SPR.follow);          // つまみの中心 x
    const DX = E.spring(0, ...SPR.lag);            // しずくの x (遅れてついてくるので、傾く)
    const DY = E.spring(CY, ...SPR.bubble);        // しずくの中心 y
    const DS = E.spring(REST_DROP, ...SPR.bubble); // しずくの大きさ
    const PS = E.spring(1, ...SPR.press);          // つまみの大きさ (マウスを乗せた・押した)
    let dragging = false, hover = false, lifted = false, running = false, dead = false;
    let pending = null;                  // 指を置いてから、横に動かすか離すまでの間 {id, x, y}
    let startValue = value;              // 動かし始めたときの値 (離したとき、変わっていれば onChange)
    let shown = null, litAt = null;      // しずくに出している値・目盛りに色を付けた値 (変わったときだけ書き直す)
    const posOf = (v) => toX(v, min, max, W, R);
    const valOf = (x) => fix(toV(x, min, max, W, R));

    // 読み上げ用の属性を、今の値に合わせる
    function aria() {
      hit.setAttribute('aria-valuenow', String(value));
      hit.setAttribute('aria-valuetext', format(value));
    }
    // 押している・キーで選んでいる間は、しずくを上げて大きくする
    function sync() {
      const up = dragging || lifted;
      DY.t = up ? CY + RISE : CY;
      DS.t = up ? 1 : REST_DROP;
      PS.t = dragging ? 1.16 : hover ? 1.08 : 1;
    }
    // バネの今の値を、画面へ反映する
    function render() {
      const x = X.x;
      // つまみ: 速いほど、線に沿って伸びる (面積は変えない)。「動きを減らす」では伸ばさない
      const st = E.reduce ? 1 : 1 + Math.min(Math.abs(X.v) / 2400, .4);
      thumb.style.transform = `translate(${x - TR + OX}px,${CY - TR + OY}px) scale(${st * PS.x},${PS.x / st})`;
      // しずく: 上がり、引かれている向きと逆へ傾く
      const tilt = E.reduce ? 0 : clamp((DX.x - X.x) * .9, -28, 28);
      const dTr = `translate(${DX.x - D}px,${DY.x - D}px) rotate(${tilt}deg) scale(${DS.x})`;
      drop.style.transform = `translate(${OX}px,${OY}px) ` + dTr;
      label.style.transform = dTr;
      label.style.opacity = String(clamp((DS.x - .7) / .25, 0, 1));
      // 塗りは、つまみの中心まで。つまみが左端にあるときは、塗りを消す
      fill.style.width = clamp(x, 0, Math.max(W, 0)) * clamp((x - R) / R, 0, 1) + 'px';
      // しずくの数字と目盛りは、つまみの今の位置の値 (滑っている間は、通った値を順に出す)
      const v = W > 2 * R ? valOf(x) : value;
      if (v !== shown) { shown = v; label.textContent = dropText(v); }
      if (v !== litAt) {
        litAt = v;
        marks.forEach(([tv, m]) => m.classList.toggle('on', tv <= v && v > min));
        nums.forEach(([tv, n]) => n.classList.toggle('on', tv <= v && v > min));
      }
    }
    // バネを動かし始める (止まったら、ループから外れる。動かし続けない)
    function run() {
      if (running || dead || !W) return;
      running = true;
      E.run({
        frame(dt) { DX.t = X.x; E.step(X, dt); E.step(DX, dt); E.step(DY, dt); E.step(DS, dt); E.step(PS, dt); },
        render,
        done() {
          const d = dead || (E.settled(X) && E.settled(DX) && E.settled(DY) && E.settled(DS) && E.settled(PS));
          if (d) running = false;
          return d;
        },
      });
    }
    // 幅を測り直して、つまみを今の値の位置に置く (動かさずに置く)
    function layout() {
      const w = rail.clientWidth || 0;
      if (!w || w === W) return;
      W = w;
      if (dragging) return;
      X.x = X.t = DX.x = DX.t = posOf(value); X.v = DX.v = 0;
      render();
    }
    // 値を変えて、使う側へ知らせる (変わったときだけ)
    function setValue(v) {
      if (v === value) return false;
      value = v; aria();
      if (opts.onInput) opts.onInput(v);
      return true;
    }
    // 離した・キーで変えたあとの知らせ
    const changed = () => { if (value !== startValue) { startValue = value; if (opts.onChange) opts.onChange(value); } };

    // ---- 指・マウス ----
    const localX = (e) => e.clientX - rail.getBoundingClientRect().left;
    // 動かし始める (つまみが、バネで指の位置へ来る)
    function begin(e) {
      layout();
      if (!W) return;
      dragging = true; pending = null; startValue = value;
      try { rail.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても、線の上では動く */ }
      E.tune(X, ...SPR.follow);
      X.t = rubber(localX(e), R, W - R);
      setValue(valOf(X.t));
      sync(); run();
      try { hit.focus({ preventScroll: true }); } catch (err) { /* フォーカスできなくても続ける */ }
    }
    // 離した: つまみを、決まった値 (刻みに合わせた位置) へ、揺らして戻す
    function end() {
      if (!dragging) return;
      dragging = false;
      E.tune(X, ...SPR.release);
      X.t = posOf(value);
      sync(); run(); changed();
    }
    // 外から値を変える (− ・＋ のボタン、描き直し)。snap = 滑らせずに置く。onInput・onChange は呼ばない
    function set(v, snapNow) {
      v = fix(v);
      if (v === value) return;
      value = startValue = v; aria();
      if (dragging || !W) return; // 動かしている間は、指に任せる。幅が無い間は、見えたときに置く
      if (snapNow) { X.x = X.t = DX.x = DX.t = posOf(v); X.v = DX.v = 0; render(); return; }
      E.tune(X, ...SPR.glide);
      X.t = posOf(v);
      run();
    }
    const on = (el, type, fn) => el.addEventListener(type, fn);
    on(rail, 'pointerdown', (e) => {
      if (e.button > 0 || dragging) return; // 右クリックなどでは動かさない
      // 指は、縦のスクロールかもしれないので、横に動くか、動かさずに離すまで待つ (touch-action: pan-y。縦と決まれば pointercancel が来る)
      if (e.pointerType === 'touch') { pending = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
      begin(e);
    });
    on(rail, 'pointermove', (e) => {
      if (pending && e.pointerId === pending.id) {
        const dx = Math.abs(e.clientX - pending.x), dy = Math.abs(e.clientY - pending.y);
        if (dx >= SLOP && dx > dy) begin(e);
        return;
      }
      if (!dragging) return;
      X.t = rubber(localX(e), R, W - R);
      setValue(valOf(X.t));
      run();
    });
    on(rail, 'pointerup', (e) => {
      // 動かさずに離した (タップ): その位置の値へ
      if (pending && e.pointerId === pending.id) { begin(e); end(); return; }
      end();
    });
    on(rail, 'pointercancel', () => { pending = null; end(); }); // 待っている間に縦のスクロールになったら、何も変えない
    on(rail, 'pointerenter', (e) => { if (e.pointerType === 'mouse') { hover = true; sync(); run(); } });
    on(rail, 'pointerleave', () => { if (hover) { hover = false; sync(); run(); } });

    // ---- キー (TalkBack の「増やす・減らす」も、矢印キーとして届く) ----
    // キーで選んでいる間は、しずくを上げたままにする (値が、フォーカスの見た目になる)
    on(hit, 'keydown', (e) => {
      const next = keyTarget(e.key, value, min, max, step, opts.pageStep);
      if (next === null) return;
      e.preventDefault();
      layout();
      startValue = value;
      lifted = true; sync();
      if (setValue(next)) { E.tune(X, ...SPR.glide); X.t = posOf(next); }
      run(); changed();
    });
    on(hit, 'focus', () => {
      let visible = false;
      try { visible = hit.matches(':focus-visible'); } catch (err) { /* 古い WebView は、しずくを上げないだけ */ }
      if (visible) { lifted = true; sync(); run(); }
    });
    on(hit, 'blur', () => { if (lifted) { lifted = false; sync(); run(); } });

    // 隠れていたページが見えた・幅が変わったら、測り直す
    let ro = null;
    if (typeof root.ResizeObserver === 'function') { ro = new root.ResizeObserver(layout); ro.observe(rail); }

    aria(); sync(); layout(); render();
    return {
      el: host, hit,
      get value() { return value; },
      set, layout,
      // 片付ける (ループから外れ、幅の監視をやめる)
      destroy() { dead = true; if (ro) ro.disconnect(); },
    };
  }

  root.NH_JELLY = { create, SPR, BLUR, math: { snap, toX, toV, rubber, keyTarget, pageOf, tickList } };
})(typeof window !== 'undefined' ? window : globalThis);
