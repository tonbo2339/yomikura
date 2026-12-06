// アプリ内ページ: ドラム式の選択 (ホイールピッカー)。見た目は wheel-picker.css
// Kokonut UI の Wheel picker を、素の JS で作り直したもの (元は React + motion)。
//   元: Wheel Picker 1.0.0 / @dorianbaffier / MIT License / https://kokonutui.com / https://github.com/kokonut-labs/kokonutui
// 作り: 列ごとに、行を円筒の上に並べ (rotateX → translateZ)、円筒ごと 1 つの transform で回す。円筒は 2 枚重ねて描く。
//   下の 1 枚は薄い色、上の 1 枚は濃い色で、選択の帯の形に切り抜く (文字は、帯の縁を越える所で色が変わる)。
// 寸法と動きは元と同じ: 行の高さ 36・行ごとの角度 20°・遠近 1000px・端より先は指に付いてくるが重くなる (最大 1.2 行)・
//   払うと「離したときの速さ × 0.32 秒」先の行へ、速さを持ったまま、ばね (硬さ 140・減衰 24) で止まる。
//   押した行・マウスのホイールのあとの移動は、元では「0.4 秒・bounce 0.15」のばね。motion はこれを、減衰比 0.85 (= 1 − bounce) で、
//   0.4 秒後の揺れの幅が 0.1% になる硬さに直す (ω = ln(0.85 / √(1 − 0.85²) ÷ 0.001) ÷ (0.85 × 0.4) ≒ 21.72)。
//   ここでは、それと同じ 硬さ 472 (= ω²)・減衰 36.9 (= 2 × 0.85 × ω) を使う。
// 動かす仕組みは spring.js (spring・springTune・springStep・springSettled・springRun)。「動きを減らす」設定では、滑らせずにその行へ移す (元と同じ)。
// 中身 (どんな列を並べるか・決めた値をどうするか) は、呼ぶ側が渡す。時刻 (24 時間) 用の列と値の変換は、下の wheelTime…。
var WP_ITEM_H = 36; // 行の高さ (px)
var WP_ANGLE = 20; // 行ごとに、円筒の上で進む角度 (度)
var WP_RADIUS = Math.round((WP_ITEM_H / 2 / Math.tan((WP_ANGLE / 2) * (Math.PI / 180))) * 100) / 100; // となりの行がちょうど接する円筒の半径 (px)
var WP_WINDOW = Math.ceil(90 / WP_ANGLE); // 真ん中の行の上下に、何行まで描くか (90° より先は裏を向くので要らない)
var WP_VIEW_H = Math.round(WP_RADIUS * 2) + WP_ITEM_H / 2; // 列の高さ (px)
var WP_MAX_OVER = 1.2; // 回り込まない列で、端より先へ引っ張れる行数
var WP_VEL_MS = 80; // 離したときの速さを測る時間 (ミリ秒)。これより長く止めてから離したら、払いではなく置いたものとして扱う
var WP_TAP_SLOP = 4; // これより動かなければ「押した」(px)
var WP_COAST = 0.32; // 払いが進む距離: 離したときの速さ (行 / 秒) × この秒数
var WP_MIN_FLICK = 2; // これより遅い払い (行 / 秒) は、近い行へ寄せるだけ
var WP_FLICK = [140, 24]; // 払ったあとのばね (硬さ・減衰)
var WP_MOVE = [472, 36.9]; // 押した行などへ移るばね (元の「0.4 秒・bounce 0.15」と同じ動き。上の説明)
var WP_WHEEL_GAIN = 0.4; // マウスのホイールの効き (deltaY ÷ 行の高さ × これ)
var WP_WHEEL_MS = 120; // ホイールが止まってから、近い行へ寄せるまでの待ち (ミリ秒)
var WP_KEYS = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }; // キーで動く行数

// ---- 計算だけの部分 (画面に触らない。テストはここを直接確かめる) ----
// 負の数でも 0 〜 m − 1 に収まる余り
function wheelMod(n, m) { return ((n % m) + m) % m; }
// 端より先の引っ張り: 進むほど重くなり、max には届かない
function wheelDamp(distance, max) { return max * (1 - Math.exp(-distance / max)); }
// 行の番号を、選べる範囲に収める (回り込む列は、そのまま)
function wheelClamp(index, count, loop) { return loop ? index : Math.min(Math.max(index, 0), count - 1); }
// 指の位置 raw (行) を、円筒の位置に直す。回り込まない列の端より先は、重くする
function wheelOverscroll(raw, count, loop) {
  if (loop) return raw;
  if (raw < 0) return -wheelDamp(-raw, WP_MAX_OVER);
  if (raw > count - 1) return count - 1 + wheelDamp(raw - (count - 1), WP_MAX_OVER);
  return raw;
}
// キーを押したあとの行の番号 (index = 今の番号)。関係ないキーは null。
// Home・End は、今いる 1 周の中の最初・最後 (回り込む列で、何周も戻らないように)
function wheelKeyTarget(index, key, count, loop) {
  if (key === 'Home') return index - wheelMod(index, count);
  if (key === 'End') return index - wheelMod(index, count) + count - 1;
  if (Object.prototype.hasOwnProperty.call(WP_KEYS, key)) return wheelClamp(index + WP_KEYS[key], count, loop);
  return null;
}
// 押した所 (列の真ん中からの縦の距離 px) が、真ん中から何行先か。円筒は端ほど詰まって見えるので、asin で戻す
function wheelTapRows(offsetY) {
  const ratio = Math.max(-1, Math.min(1, offsetY / WP_RADIUS));
  return Math.round((Math.asin(ratio) * 180) / Math.PI / WP_ANGLE);
}
// 離したときの速さ (行 / 秒)。samples = [{t ミリ秒, v 行}] (直近 WP_VEL_MS の分)、upT = 離した時刻。止めてから離したら 0
function wheelVelocity(samples, upT) {
  if (!samples.length) return 0;
  const first = samples[0], last = samples[samples.length - 1];
  const elapsed = (last.t - first.t) / 1000;
  if (elapsed <= 0 || upT - last.t > WP_VEL_MS) return 0;
  return (last.v - first.v) / elapsed;
}
// 位置 p から速さ v で払ったときに止まる行
function wheelFlickTarget(p, v, count, loop) { return wheelClamp(Math.round(p + v * WP_COAST), count, loop); }

// ---- 時刻 (24 時間) 用 ----
// 「時」(0 〜 23) と「分」(00 〜 59) の列。どちらも回り込む。text は読み上げ用 (「7 時」「5 分」)
function wheelTimeColumns() {
  const range = (n, unit, pad) => Array.from({ length: n }, (_, i) => ({ value: String(i), label: pad ? String(i).padStart(2, '0') : String(i), text: i + ' ' + unit }));
  return [
    { id: 'hour', label: '時', unit: '時', loop: true, options: range(24, '時', false) },
    { id: 'minute', label: '分', unit: '分', loop: true, options: range(60, '分', true) },
  ];
}
// "HH:MM" を列の値 {hour, minute} に直す (読めない・範囲の外は 0 時 0 分)
function wheelTimeValue(text) {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(String(text == null ? '' : text).trim());
  const h = m ? Number(m[1]) : 0, min = m ? Number(m[2]) : 0;
  const ok = h < 24 && min < 60;
  return { hour: String(ok ? h : 0), minute: String(ok ? min : 0) };
}
// 列の値 {hour, minute} を "HH:MM" に直す (保存の形)
function wheelTimeText(value) {
  const two = (v) => String(Math.min(99, Math.max(0, Number(v) || 0))).padStart(2, '0');
  return two(value.hour) + ':' + two(value.minute);
}

// ---- 部品 ----
// 1 列ぶんを作る。col = {id, label 読み上げ用の名前, options: [{value, label, text?}], loop}、selected = 初めの値、onSettle(value) = 止まって値が決まったとき
function wheelColumn(col, selected, onSettle) {
  const options = col.options, count = options.length, loop = !!col.loop;
  const reduce = typeof SPRING_REDUCE !== 'undefined' && SPRING_REDUCE;
  const mk = (cls) => { const e = document.createElement('div'); e.className = cls; return e; };
  const optionAt = (index) => options[wheelMod(index, count)];
  // 値が全部数なら、読み上げの「今の値」はその数 (7 時なら 7)。そうでなければ行の番号
  const numeric = options.every((o) => o.value !== '' && isFinite(Number(o.value)));
  const now = (i) => (numeric ? Number(options[i].value) : i);

  let sel = Math.max(options.findIndex((o) => o.value === selected), 0); // 止まっている行 (0 〜 count − 1)
  // 円筒の位置 (行)。回り込む列は、何周でも回せるように、収めない番号で持つ (選ぶ値は、count で割った余り)
  const S = spring(sel, WP_MOVE[0], WP_MOVE[1]);
  let center = null; // 真ん中にある行の番号 (変わったときだけ、行を並べ直す)
  let animating = false, drag = null, pointerType = 'mouse', wheelTimer = 0, dead = false;

  // ---- 組み立て ----
  const root = mk('wp-col');
  root.tabIndex = 0;
  root.setAttribute('role', 'spinbutton');
  root.setAttribute('aria-label', col.label);
  root.setAttribute('aria-valuemin', String(now(0)));
  root.setAttribute('aria-valuemax', String(now(count - 1)));
  root.style.height = WP_VIEW_H + 'px';
  const fade = mk('wp-fade'); // 上下を薄くする層 (フォーカスの枠は薄くしないように、内側に分ける)
  const slots = 2 * WP_WINDOW + 1;
  const edge = 'calc(50% - ' + WP_ITEM_H / 2 + 'px)';
  const drums = [false, true].map((on) => {
    const drum = mk('wp-drum' + (on ? ' wp-on' : ''));
    drum.setAttribute('aria-hidden', 'true'); // 読み上げは、列の aria-valuetext だけ
    drum.style.perspective = '1000px';
    if (on) drum.style.clipPath = 'inset(' + edge + ' 0 ' + edge + ' 0)'; // 濃い色の 1 枚は、選択の帯の形に切り抜く
    const spin = mk('wp-spin');
    const rows = [];
    for (let j = 0; j < slots; j++) {
      const r = mk('wp-row');
      r.style.top = -WP_ITEM_H / 2 + 'px';
      r.style.height = WP_ITEM_H + 'px';
      rows.push({ el: r, index: null });
      spin.appendChild(r);
    }
    drum.appendChild(spin);
    fade.appendChild(drum);
    return { spin, rows };
  });
  root.appendChild(fade);

  // ---- 描く ----
  // 真ん中の行の上下 WP_WINDOW 行を並べる。行の要素は使い回す (番号 ÷ 枠の数の余りで決めるので、1 行進んでも、書き換わるのは 1 行だけ)
  function layoutRows() {
    drums.forEach((d) => {
      for (let i = center - WP_WINDOW; i <= center + WP_WINDOW; i++) {
        const row = d.rows[wheelMod(i, slots)];
        if (row.index === i) continue;
        row.index = i;
        const show = loop || (i >= 0 && i < count);
        row.el.hidden = !show;
        if (!show) continue;
        row.el.textContent = optionAt(i).label;
        row.el.style.transform = 'rotateX(' + -i * WP_ANGLE + 'deg) translateZ(' + WP_RADIUS + 'px)';
      }
    });
  }
  // ばねの現在値を、見た目へ反映する
  function paint() {
    const t = 'translateZ(' + -WP_RADIUS + 'px) rotateX(' + (S.x * WP_ANGLE).toFixed(3) + 'deg)';
    drums.forEach((d) => { d.spin.style.transform = t; });
    const c = Math.round(S.x);
    if (c === center) return;
    const first = center === null;
    center = c;
    layoutRows();
    // 指で回しているときは、行を越えるたびに、ごく短く振動させる (元と同じ。振動できない端末では何も起きない)
    if (!first && pointerType === 'touch') { try { if (navigator.vibrate) navigator.vibrate(1); } catch (e) { /* 振動なし */ } }
  }
  // 止まっている行を i にして、読み上げ用の値を合わせる
  function setSel(i) {
    sel = i;
    root.setAttribute('aria-valuenow', String(now(i)));
    root.setAttribute('aria-valuetext', options[i].text || options[i].label);
  }

  // ---- 動かす ----
  const anim = {
    frame(dt) { if (animating) springStep(S, dt); },
    render: paint,
    done() {
      if (dead || !animating) return true;
      if (!springSettled(S)) return false;
      S.x = S.t; S.v = 0; animating = false;
      paint();
      settle();
      return true;
    },
  };
  // 動いている途中なら、その場で止める
  function stop() { animating = false; S.v = 0; S.t = S.x; }
  // 滑らせずに target へ移す
  function jump(target) { stop(); S.x = S.t = target; paint(); }
  // 止まった: 値を決めて、変わっていれば呼ぶ側へ知らせる
  function settle() {
    const i = wheelMod(Math.round(S.x), count);
    const changed = i !== sel;
    setSel(i);
    if (changed) onSettle(options[i].value);
  }
  // ばね (硬さ k・減衰 c) で target へ。v = 初めの速さ (行 / 秒)
  function springTo(target, k, c, v) {
    springTune(S, k, c);
    S.t = target; S.v = v;
    animating = true;
    springRun(anim);
  }
  // target の行へ移る (押した行・ホイールのあと・払いにならなかったとき)
  function goTo(target) {
    stop();
    if (reduce) { jump(target); settle(); return; }
    springTo(target, WP_MOVE[0], WP_MOVE[1], 0);
  }

  // ---- 指・マウス ----
  function onDown(e) {
    if (drag || dead) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stop();
    pointerType = e.pointerType || 'mouse';
    try { root.setPointerCapture(e.pointerId); } catch (err) { /* つかめなくても、列の上で動かす分には動く */ }
    drag = { id: e.pointerId, startY: e.clientY, start: S.x, moved: false, samples: [{ t: e.timeStamp, v: S.x }] };
  }
  function onMove(e) {
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dy) < WP_TAP_SLOP) return;
    d.moved = true;
    const raw = d.start - dy / WP_ITEM_H;
    S.x = S.t = wheelOverscroll(raw, count, loop);
    paint();
    d.samples.push({ t: e.timeStamp, v: raw });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > WP_VEL_MS) d.samples.shift();
  }
  // 指を離した・取り消された (pointerup・pointercancel・lostpointercapture)
  function onUp(e) {
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    drag = null;
    if (!d.moved && e.type !== 'pointerup') { goTo(wheelClamp(Math.round(S.x), count, loop)); return; } // 動かす前に取り消された: 今の行に落ち着く
    if (!d.moved) {
      // 押しただけ: 指の下の行へ回す
      const rect = root.getBoundingClientRect ? root.getBoundingClientRect() : { top: 0, height: 0 };
      goTo(wheelClamp(Math.round(S.x) + wheelTapRows(e.clientY - (rect.top + rect.height / 2)), count, loop));
      return;
    }
    const v = wheelVelocity(d.samples, e.timeStamp);
    const p = S.x;
    const out = !loop && (p < 0 || p > count - 1);
    if (reduce || out || Math.abs(v) < WP_MIN_FLICK) { goTo(wheelClamp(Math.round(p), count, loop)); return; }
    // 払った: 進みそうな先の行を決めて、離したときの速さを持ったまま、ばねで止まる。
    // 回り込まない列で先が足りないときは、端を少し行き過ぎて戻る (跳ね返ったように見える)
    stop();
    springTo(wheelFlickTarget(p, v, count, loop), WP_FLICK[0], WP_FLICK[1], v);
  }
  // ---- キー (TalkBack の「値を増やす・減らす」も、↑・↓ のキーとして届く) ----
  // キーは続けて押されるので、滑らせずにすぐ移す (滑らせると、いつも 1 つ遅れる)
  function onKey(e) {
    if (dead) return;
    const target = wheelKeyTarget(Math.round(S.x), e.key, count, loop);
    if (target === null) return;
    e.preventDefault();
    pointerType = 'keyboard';
    jump(target);
    settle();
  }
  // ---- マウスのホイール・トラックパッド: 回して、止まったら近い行へ寄せる ----
  function onWheel(e) {
    if (dead) return;
    e.preventDefault();
    stop();
    pointerType = 'mouse';
    const raw = S.x + (e.deltaY / WP_ITEM_H) * WP_WHEEL_GAIN;
    S.x = S.t = loop ? raw : Math.min(Math.max(raw, -WP_WHEEL_GAIN), count - 1 + WP_WHEEL_GAIN);
    paint();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { if (!dead) goTo(wheelClamp(Math.round(S.x), count, loop)); }, WP_WHEEL_MS);
  }
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onUp);
  root.addEventListener('lostpointercapture', onUp);
  root.addEventListener('keydown', onKey);
  root.addEventListener('wheel', onWheel, { passive: false });

  setSel(sel);
  paint();
  return {
    id: col.id,
    el: root,
    // いま選んでいる値。回っている途中なら行き先、指で持っている途中なら近い行 (「決定」を、止まる前に押してもよいように)
    current() { return optionAt(wheelClamp(Math.round(animating ? S.t : S.x), count, loop)).value; },
    // 外から値を合わせる (知らせない)。回り込む列は、近い向きへ
    select(value) {
      const to = options.findIndex((o) => o.value === value);
      if (to < 0) return;
      const at = Math.round(S.x);
      let delta = to - wheelMod(at, count);
      if (loop && Math.abs(delta) > count / 2) delta -= Math.sign(delta) * count;
      jump(at + delta);
      setSel(to);
    },
    destroy() { dead = true; animating = false; drag = null; clearTimeout(wheelTimer); },
  };
}

// host (空の要素) の中に、列を並べたピッカーを作る。
// opt: columns = [{id, label, options: [{value, label, text?}], loop?, unit?}] (unit = 列の右に添える文字。「時」など)
//      value = {列の id: 値}・label = 全体の読み上げ用の名前・onChange(value) = どれかの列が止まって、値が変わったとき
// 戻り値: {host, value() いまの値 (回っている途中なら行き先), set(value) 外から合わせる, destroy()}
function wheelPicker(host, opt) {
  const mk = (tag, cls) => { const e = document.createElement(tag); e.className = cls; e.setAttribute('aria-hidden', 'true'); return e; };
  const value = Object.assign({}, opt.value);
  host.classList.add('wp');
  host.replaceChildren();
  host.setAttribute('role', 'group');
  if (opt.label) host.setAttribute('aria-label', opt.label);
  // 選択の帯 (全部の列で共通) と、その両端の短い線
  const band = mk('div', 'wp-band');
  band.style.height = WP_ITEM_H + 'px';
  host.append(band, mk('span', 'wp-tick l'), mk('span', 'wp-tick r'));
  const cols = (opt.columns || []).map((col) => {
    const c = wheelColumn(col, value[col.id], (v) => {
      if (value[col.id] === v) return;
      value[col.id] = v;
      if (opt.onChange) opt.onChange(Object.assign({}, value));
    });
    value[col.id] = c.current(); // 渡された値が選択肢に無ければ、最初の行
    host.appendChild(c.el);
    if (col.unit) { const u = mk('span', 'wp-unit'); u.textContent = col.unit; host.appendChild(u); }
    return c;
  });
  return {
    host,
    value() { const v = {}; cols.forEach((c) => { v[c.id] = c.current(); }); return v; },
    set(v) { cols.forEach((c) => { if (v && v[c.id] != null) { c.select(v[c.id]); value[c.id] = c.current(); } }); },
    destroy() { cols.forEach((c) => c.destroy()); },
  };
}
