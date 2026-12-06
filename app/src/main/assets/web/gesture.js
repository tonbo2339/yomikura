// カードの指の操作 (横スワイプ・長押し) の共通の部品。リスト (list/drag.js) など、カードを指で動かすページが使う。
// 指 1 本の動きを、触れた直後 (pending) から、次のどれか 1 つに決める。決めたら、離すまで変えない:
//   scroll = 先に縦へ SLOP 動いた (ブラウザのスクロールに任せる。こちらは何もしない)
//   swipe  = 先に横へ SLOP 動いた (カードが指について動き、幅の ratio を越えて離すと onAway)
//   lift   = 動かさずに lift.ms 押し続けた (持ち上げ。指の動きを onMove へ渡す)。onLift が false を返したら held (持ち上げない長押し)
// ただし、持ち上げた直後 (縦に SWITCH_PX 動かす前) に横へ動かしたときだけ、スワイプへ移る (スワイプのつもりの指が少し止まっただけ)。
// スクロールの最中に触れた指 (流れを止めただけ) は、長押しにしない。
// 操作の途中 (触れてから、離して後始末が終わるまで) は、whenIdle に頼んだ描き直しを待たせる (指の下のカードを作り直すと、指が宙に浮く)。
const NHGesture = (() => {
  const SLOP = 8;           // これだけ動いたら、向きを決める (Chrome がスクロールを始める距離 (8dp ほど) より先に決める)
  const H_RATIO = 1.2;      // 横が縦のこの倍より大きければスワイプ
  const SWITCH_PX = 16;     // 持ち上げたあと、縦にこれだけ動かす前に横へ動かせば、スワイプへ移る
  const CATCH_MS = 150;     // 最後のスクロールからこの間に触れた指は、流れを止めただけ (長押しにしない)
  const TAP_GUARD_MS = 500; // スワイプ・長押しを終えてからこの間の「押した」は無視する (離した指でカードを開かない)
  const TAP_FLUSH_MS = 350; // ただ押しただけの指のあと、待たせた描き直しをするまでの間 (先に描き直すと、押したカードの click が消える)
  const STALE_MS = 10000;   // 指の知らせがこの間来ない操作は、終わったものとみなす (離した知らせを取りこぼしても、描き直しが止まったままにならない)

  const holders = new Set(); // 操作の途中のもの (描き直しを待たせている)
  const queue = [];          // 待たせている描き直し (同じ関数は 1 つにまとめる)
  let endedAt = 0;           // 最後にスワイプ・長押しを終えた時刻
  let lastScrollAt = 0;
  let staleTimer = 0;
  if (typeof addEventListener === 'function') addEventListener('scroll', () => { lastScrollAt = Date.now(); }, { passive: true });

  const vibrate = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 振動なし */ } };
  const busy = () => holders.size > 0;
  function flush() {
    if (holders.size) return;
    clearTimeout(staleTimer); staleTimer = 0;
    queue.splice(0).forEach((fn) => fn());
  }
  // 指の知らせが長く来ない操作を外す (STALE_MS ごとに見る)
  function dropStale() {
    staleTimer = 0;
    const now = Date.now();
    holders.forEach((g) => { if (now - g.at > STALE_MS) g.abort(); }); // 確定せずにやめる (持ち上げ・スワイプの見た目も元に戻す)
    if (holders.size) staleTimer = setTimeout(dropStale, STALE_MS); else flush();
  }
  // fn を、操作が終わってから呼ぶ (操作の途中でなければ、すぐ呼ぶ)
  function whenIdle(fn) {
    if (!holders.size) { fn(); return; }
    if (!queue.includes(fn)) queue.push(fn);
    if (!staleTimer) staleTimer = setTimeout(dropStale, STALE_MS);
  }
  function release(g, delay) {
    if (!holders.delete(g)) return;
    if (delay) setTimeout(flush, delay); else flush();
  }
  const justUsed = () => Date.now() - endedAt < TAP_GUARD_MS;

  // el (カード) に指の操作を付ける。o:
  //   ignore  = 触り始めがこの CSS セレクターの中なら何もしない (ボタンなど)。enabled() = false なら何もしない (消えかけのカードなど)
  //   swipe   = { ratio (幅のこの割合を越えて離すと onAway), dirs ('both' / 'right'), left (左への動きの倍率。既定 1), overClass (越えている間のクラス),
  //               onAway(dx) (画面の外へ出す動きと削除。Promise を返せば、終わるまで描き直しを待たせる) }。無ければ横スワイプなし
  //   lift    = { ms, onLift(x, y) (false を返すと持ち上げない), onMove(x, y), onDrop() (Promise を返せば待つ), onCancel() }。無ければ長押しなし (onLift 以外は省ける)
  function attach(el, o) {
    const sw = o.swipe, lift = o.lift;
    const g = { state: 'idle', id: null, sx: 0, sy: 0, t0: 0, shown: 0, moved: false, timer: 0, at: 0, abort: null };
    // 長押しで Chrome がメニュー・リンクのドラッグを始めると、指の操作を取り消してくる (touchcancel)。止まってからのスワイプ・持ち上げのために出さない
    if (sw || lift) ['contextmenu', 'dragstart'].forEach((t) => el.addEventListener(t, (e) => e.preventDefault()));
    const reach = () => (el.offsetWidth || 1) * sw.ratio;
    const isOver = () => (sw.dirs === 'both' ? Math.abs(g.shown) : g.shown) >= reach();
    // カードを指の横の動き dx に合わせる (左へ動けないときは重くする)。消える所を越えたら、クラスを付けて震わせる
    const follow = (dx) => {
      g.shown = dx < 0 ? dx * (sw.left == null ? 1 : sw.left) : dx;
      el.style.transform = 'translateX(' + g.shown + 'px)';
      el.style.opacity = String(1 - Math.min(1, Math.max(0, sw.dirs === 'both' ? Math.abs(g.shown) : g.shown) / reach()) * 0.4);
      const over = isOver();
      if (over !== el.classList.contains(sw.overClass)) {
        el.classList.toggle(sw.overClass, over);
        if (over) vibrate(20);
      }
    };
    const snapBack = () => {
      el.style.transition = 'transform .18s, opacity .18s';
      el.style.transform = ''; el.style.opacity = '';
      el.classList.remove(sw.overClass);
      setTimeout(() => { el.style.transition = ''; }, 200);
    };
    const startSwipe = (dx) => { g.state = 'swipe'; el.style.transition = ''; follow(dx); };
    const toScroll = () => { clearTimeout(g.timer); g.timer = 0; g.state = 'scroll'; release(g); }; // ブラウザのスクロールに任せ、描き直しも待たせない
    // 操作を終える。used = スワイプ・長押しだった (このあとの「押した」を無視する)。after = 後始末の Promise (終わるまで待たせる)
    const done = (used, after) => {
      clearTimeout(g.timer); g.timer = 0;
      const tap = g.state === 'pending';
      if (used) endedAt = Date.now();
      if (after && typeof after.then === 'function') {
        g.state = 'leaving';
        const fin = () => { if (g.state === 'leaving') g.state = 'idle'; release(g); };
        after.then(fin, fin);
      } else {
        g.state = 'idle';
        release(g, tap ? TAP_FLUSH_MS : 0);
      }
    };
    // 確定せずにやめる (指を奪われた・離した知らせを取りこぼした): スワイプは元へ戻し、持ち上げは onCancel
    const cancel = () => {
      const s = g.state;
      if (s === 'idle' || s === 'leaving' || s === 'scroll') { if (s === 'scroll') g.state = 'idle'; return; }
      if (s === 'swipe') snapBack();
      if (s === 'lift' && lift.onCancel) lift.onCancel();
      done(s !== 'pending');
    };
    g.abort = () => { if (g.state === 'leaving') { g.state = 'idle'; release(g); } else cancel(); };
    // この操作の指か (2 本目の指の知らせでは動かない)。テストの偽の指のように identifier が無ければ、そのまま
    const mine = (t) => t && (g.id == null || t.identifier == null || t.identifier === g.id);
    const ours = (e) => !e.changedTouches || g.id == null || [...e.changedTouches].some((t) => t.identifier === g.id);

    el.addEventListener('touchstart', (e) => {
      if (g.state !== 'idle' || e.touches.length !== 1) return;
      if ((o.ignore && e.target.closest && e.target.closest(o.ignore)) || (o.enabled && !o.enabled())) return;
      const t = e.touches[0];
      const now = Date.now();
      Object.assign(g, { state: 'pending', id: t.identifier == null ? null : t.identifier, sx: t.clientX, sy: t.clientY, t0: now, shown: 0, moved: false, at: now });
      holders.add(g);
      if (lift && now - lastScrollAt >= CATCH_MS) {
        g.timer = setTimeout(() => {
          g.timer = 0;
          if (g.state !== 'pending') return;
          if (lastScrollAt > g.t0) { toScroll(); return; } // 待つ間に、ブラウザが先にスクロールを始めた (指が少しずれた): 持ち上げない
          g.state = lift.onLift(g.sx, g.sy) === false ? 'held' : 'lift';
        }, lift.ms);
      }
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
      if (g.state === 'idle' || g.state === 'scroll' || g.state === 'leaving') return;
      const t = [...e.touches].find(mine);
      if (!t) return;
      g.at = Date.now();
      const dx = t.clientX - g.sx, dy = t.clientY - g.sy;
      const horizontal = Math.abs(dx) > Math.abs(dy) * H_RATIO;
      if (g.state === 'pending') {
        if (Math.hypot(dx, dy) <= SLOP) return;
        clearTimeout(g.timer); g.timer = 0;
        if (sw && horizontal) { if (e.cancelable) e.preventDefault(); startSwipe(dx); } else toScroll();
        return;
      }
      if (g.state === 'held') { // 持ち上げない長押し: 横ならスワイプ、縦ならふつうのスクロール (止めない)
        if (sw && horizontal && Math.abs(dx) > SWITCH_PX) { if (e.cancelable) e.preventDefault(); startSwipe(dx); } else if (Math.hypot(dx, dy) > SLOP) toScroll();
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (g.state === 'swipe') { follow(dx); return; }
      // 持ち上げ中: 縦に動かす前に横へ動かしたら、スワイプのつもりだった
      if (Math.abs(dy) > SWITCH_PX) g.moved = true;
      if (sw && !g.moved && horizontal && Math.abs(dx) > SWITCH_PX) {
        if (lift.onCancel) lift.onCancel();
        startSwipe(dx);
        return;
      }
      if (lift.onMove) lift.onMove(t.clientX, t.clientY);
    }, { passive: false });

    el.addEventListener('touchend', (e) => {
      const s = g.state;
      if (s === 'idle' || s === 'leaving' || !ours(e)) return;
      if (s === 'scroll') { g.state = 'idle'; return; }
      if (s === 'swipe') {
        if (isOver()) done(true, sw.onAway(g.shown));
        else { snapBack(); done(true); }
      } else if (s === 'lift') done(true, lift.onDrop && lift.onDrop());
      else done(s === 'held');
    });

    // 指を奪われた (OS の戻るジェスチャーなど): 変更を確定せず、元に戻す
    el.addEventListener('touchcancel', (e) => { if (ours(e)) cancel(); });
  }

  return { attach, whenIdle, busy, justUsed, vibrate, SLOP, SWITCH_PX, CATCH_MS };
})();
