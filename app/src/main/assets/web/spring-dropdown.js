// アプリ内ページ: ばねで開く選択メニュー (DesignBookmark の Spring dropdown を参考に、素の JS で作り直したもの。見た目は spring-dropdown.css)
// ボタンを押すと、メニューの高さがばねで開き、行が 1 つずつ順に落ちてくる。ハイライトは、進む側の縁が硬く・残る側の縁がやわらかく、行のあいだで伸びる。
// 選ぶと、チェックが描かれてから閉じる。外を押す・Esc・「戻る」でも閉じる。
// ばねの値は元と同じ: 高さ 300/23・メニューの透け 400/34・矢印 300/18・ハイライトの縁 620/36 (残る側 200/20)・ハイライトの透け 400/32・行 300/24・チェック 260/26。
// 動かす仕組みは spring.js (spring・springRun)。順に落とす待ち時間は、この部品の中の時計 (frame で進める) で数える。
// 中身 (どんな項目を並べるか・選んだら何をするか) は、呼ぶ側が渡す。ここは動きと操作だけ。
var SDD_SEQ = 0; // 部品ごとの id の連番 (aria-controls・aria-activedescendant 用)
var SDD_GAP = 8; // ボタンとメニューのあいだ (px。CSS の .sdd-menu と合わせる)
var SDD_EDGE = 8; // 画面の端とメニューのあいだ (px)
var SDD_MIN_H = 120; // 上にも下にも入りきらないときの、メニューの高さの下限 (中はスクロールする)
var SDD_MIN_HL = 16; // ハイライトの高さの下限 (縁が行き過ぎても、つぶれないように)
var SDD_RISE = 14; // 行が落ちてくる距離 (px)

// キーで動かしたあとの行の番号を返す (cur = 今の番号。-1 = どれでもない、n = 行の数)。端では止まる (回り込まない)。関係ないキーは cur のまま
function springDropdownNext(cur, key, n) {
  if (n <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  if (key === 'ArrowDown') return Math.min(n - 1, cur + 1);
  if (key === 'ArrowUp') return Math.max(0, cur < 0 ? 0 : cur - 1);
  return cur;
}

// host (空の要素) の中に、ボタンとメニューを作る。
// opt: items = [{key, label}]・selectedKey = 選んでいる項目・label = 読み上げ用の名前 (「並べ替え」など)・onPick(item) = 別の項目を選んだとき
//      align = 'right' ならメニューの右端をボタンに揃える (既定は左)・back = true なら Android の「戻る」で閉じる (履歴に 1 つ積む)
//      bounds() = メニューを収める縦の範囲 {top, bottom} (画面の座標。既定は画面全体。上に固定の帯があるページは、その下端を top に渡す)
// 戻り値: {host, select(key) 外から値を合わせる, open(), close(), isOpen, destroy()}
function springDropdown(host, opt) {
  const items = opt.items || [];
  const id = 'sdd' + (++SDD_SEQ);
  const reduce = typeof SPRING_REDUCE !== 'undefined' && SPRING_REDUCE; // 「動きを減らす」: 行を順に遅らせず、落とさない (ばねは spring.js が跳ねないようにする)
  const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rectOf = (e) => (e.getBoundingClientRect ? e.getBoundingClientRect() : { top: 0, bottom: 0, left: 0, width: 0 });

  // ---- 部品を組み立てる ----
  host.classList.add('sdd');
  host.replaceChildren();
  const trigger = mk('button', 'sdd-trigger');
  trigger.type = 'button'; trigger.id = id;
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', id + '-list');
  const value = mk('span', 'sdd-value');
  const chev = mk('span', 'sdd-chev'); chev.setAttribute('aria-hidden', 'true');
  chev.innerHTML = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
  trigger.append(value, chev);
  const menu = mk('div', 'sdd-menu'); menu.hidden = true;
  const scroll = mk('div', 'sdd-scroll');
  const list = mk('div', 'sdd-list');
  list.id = id + '-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('tabindex', '-1'); // 開いている間は、ここにフォーカスを置いてキーを受ける (行は aria-activedescendant で指す)
  if (opt.label) list.setAttribute('aria-label', opt.label);
  const hl = mk('i', 'sdd-hl'); hl.setAttribute('aria-hidden', 'true');
  list.appendChild(hl);
  let sel = items.findIndex((it) => it.key === opt.selectedKey); // -1 = どれでもない
  const rows = items.map((item, i) => {
    const e = mk('div', 'sdd-row');
    e.id = id + '-o' + i;
    e.setAttribute('role', 'option');
    const name = mk('span', 'sdd-label'); name.textContent = item.label;
    const tick = mk('span', 'sdd-tick'); tick.setAttribute('aria-hidden', 'true');
    tick.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
    e.append(name, tick);
    e.addEventListener('pointerenter', () => { if (open) { hover(i); run(); } });
    e.addEventListener('pointermove', () => { if (open) { hover(i); run(); } });
    e.addEventListener('click', () => pick(i));
    list.appendChild(e);
    // s = 行の登場 (0 → 1)、k = チェックを描く (0 → 1)、top・bot = 行の上下の端 (開くときに測る。文字の大きさで変わる)
    return { el: e, tick: tick.querySelector('path'), s: spring(0, 300, 24), k: spring(i === sel ? 1 : 0, 260, 26), top: 0, bot: 0 };
  });
  scroll.appendChild(list); menu.appendChild(scroll);
  host.append(trigger, menu);

  // ---- 状態 ----
  let open = false, dead = false, hov = -1;
  let MH = 0, CH = 0; // MH = 開いたメニューの高さ、CH = 中身の高さ (入りきらないときは MH < CH で、中がスクロールする)
  let clock = 0, timers = []; // 部品の中の時計 (秒) と、予定 [{at, fn}]
  let eatTimer = 0;
  const H = spring(0, 300, 23), O = spring(0, 400, 34), C = spring(0, 300, 18);
  const HT = spring(0, 620, 36), HB = spring(0, 620, 36), HO = spring(0, 400, 32);
  const all = () => [H, O, C, HT, HB, HO, ...rows.flatMap((r) => [r.s, r.k])];

  // sec 秒あとに fn を呼ぶ (時計は、動きのループが進める)
  const after = (sec, fn) => { timers.push({ at: clock + sec, fn }); };
  const anim = {
    frame(dt) {
      clock += dt;
      if (timers.some((t) => t.at <= clock)) {
        const due = timers.filter((t) => t.at <= clock);
        timers = timers.filter((t) => t.at > clock); // 先に外す (fn が、次の予定を足したり、予定を捨てたりする)
        due.forEach((t) => t.fn());
      }
      all().forEach((s) => springStep(s, dt));
    },
    render: paint,
    done() {
      if (dead) return true;
      const d = !timers.length && all().every(springSettled);
      if (d && !open) { menu.hidden = true; menu.style.height = '0px'; }
      return d;
    },
  };
  const run = () => { if (!dead) springRun(anim); };

  // ばねの現在値を、見た目へ反映する
  function paint() {
    const h = Math.max(0, H.x), o = clamp(O.x, 0, 1);
    menu.style.height = h.toFixed(2) + 'px';
    menu.style.opacity = o.toFixed(3);
    menu.style.transform = 'scaleX(' + (0.92 + 0.08 * clamp(H.x / (MH || 1), 0, 1.06)).toFixed(4) + ')';
    if (h < 1 && !open) menu.hidden = true;
    chev.style.transform = 'rotate(' + (180 * C.x).toFixed(2) + 'deg)';
    rows.forEach((r) => {
      r.el.style.opacity = clamp(r.s.x, 0, 1).toFixed(3);
      r.el.style.transform = reduce ? '' : 'translateY(' + ((r.s.x - 1) * SDD_RISE).toFixed(2) + 'px)';
      r.tick.style.strokeDashoffset = (22 * (1 - clamp(r.k.x, 0, 1))).toFixed(2);
    });
    // ハイライト: 縁が行き過ぎても、最初の行の上・最後の行の下へは出さない
    const lo = rows.length ? rows[0].top : 0, hi = rows.length ? rows[rows.length - 1].bot : 0;
    const ht = clamp(Math.min(HT.x, HB.x - SDD_MIN_HL), lo, Math.max(lo, hi - SDD_MIN_HL));
    const hb = clamp(HB.x, ht + SDD_MIN_HL, Math.max(ht + SDD_MIN_HL, hi));
    hl.style.opacity = (clamp(HO.x, 0, 1) * o).toFixed(3);
    hl.style.height = (hb - ht).toFixed(2) + 'px';
    hl.style.transform = 'translateY(' + ht.toFixed(2) + 'px)';
  }

  // 行の位置と中身の高さを測る (行の高さは決め打ちにしない。文字を大きくすると行が伸びる)
  function measure() {
    CH = list.offsetHeight || 0;
    rows.forEach((r) => { r.top = r.el.offsetTop || 0; r.bot = r.top + (r.el.offsetHeight || 0); });
  }
  // メニューの置き場所を決める: ボタンの下。下に入りきらず、上のほうが広ければ上。どちらにも入りきらなければ、広いほうに収めて中をスクロールする。左右は画面からはみ出さない
  function place() {
    const r = rectOf(trigger), hr = rectOf(host);
    const b = (opt.bounds && opt.bounds()) || {};
    const top = Math.max(0, b.top || 0) + SDD_EDGE;
    const bottom = (b.bottom != null ? b.bottom : innerHeight) - SDD_EDGE;
    const below = bottom - r.bottom - SDD_GAP, above = r.top - SDD_GAP - top;
    const up = CH > below && above > below;
    MH = Math.min(CH, Math.max(SDD_MIN_H, up ? above : below));
    menu.classList.toggle('up', up);
    scroll.classList.toggle('scrolls', MH < CH);
    const w = menu.offsetWidth || 0;
    // 右揃えは、右からの距離で置く (選んでボタンの文字の幅が変わっても、メニューの右端がボタンの右端に付いたまま)
    if (opt.align === 'right') {
      const right = hr.left + hr.width;
      const off = Math.min(right - w - SDD_EDGE, Math.max(0, right - (innerWidth - SDD_EDGE))); // 左へはみ出すなら負 (右へずらす)・右へはみ出すなら正
      menu.style.left = 'auto'; menu.style.right = off.toFixed(1) + 'px';
    } else {
      menu.style.right = 'auto';
      menu.style.left = Math.max(SDD_EDGE - hr.left, Math.min(0, innerWidth - SDD_EDGE - w - hr.left)).toFixed(1) + 'px';
    }
  }

  // ハイライトを i 番目の行へ動かす (snap = 滑らせずに置く)。読み上げ・キー操作の「今の行」もここで決める
  function hover(i, snap) {
    if (i === hov || i < 0 || i >= rows.length) return;
    const r = rows[i];
    if (snap || hov < 0) { HT.x = HT.t = r.top; HB.x = HB.t = r.bot; HT.v = HB.v = 0; }
    else { // 進む側の縁は硬く、残る側の縁はやわらかく: 行のあいだで、ハイライトが伸びる
      const down = i > hov;
      springTune(down ? HB : HT, 620, 36); springTune(down ? HT : HB, 200, 20);
      HT.t = r.top; HB.t = r.bot;
    }
    hov = i; HO.t = 1;
    list.setAttribute('aria-activedescendant', r.el.id);
    // 中がスクロールするときは、今の行を見える所へ (scrollIntoView は、ページごと動かすことがあるので使わない)
    if (MH < CH) {
      if (r.top < scroll.scrollTop) scroll.scrollTop = Math.max(0, r.top - 6);
      else if (r.bot > scroll.scrollTop + MH) scroll.scrollTop = r.bot + 6 - MH;
    }
  }

  // 値を i 番目にする (見た目だけ。知らせない): ボタンの文字・チェック・aria-selected
  function select(i) {
    sel = i;
    const text = i > -1 ? items[i].label : (opt.placeholder || '');
    value.textContent = text;
    if (opt.label) trigger.setAttribute('aria-label', opt.label + ' ' + text); // 読み上げは「並べ替え 名前順」
    rows.forEach((r, j) => { r.k.t = j === i ? 1 : 0; r.el.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
  }
  // 行を選ぶ: チェックが描かれてから閉じる。別の項目を選んだときだけ、呼ぶ側へ知らせる
  function pick(i) {
    if (!open || i < 0 || i >= rows.length) return;
    const changed = i !== sel;
    select(i);
    after(0.24, () => setOpen(false));
    run();
    if (changed && opt.onPick) opt.onPick(items[i]);
  }

  // ---- 開いている間だけ付ける受け口 ----
  // 外を押したら閉じる。その指の「押した」は、下の部品へ渡さない (OS のメニューと同じ。閉じるときの「戻る」と、押した先が履歴に積む処理が、ぶつからないように)
  const eatClick = (e) => { e.preventDefault(); e.stopPropagation(); stopEating(); };
  function stopEating() {
    clearTimeout(eatTimer); eatTimer = 0;
    document.removeEventListener('click', eatClick, true);
    document.removeEventListener('pointercancel', stopEating, true);
  }
  const onDown = (e) => {
    if (host.contains(e.target)) return;
    setOpen(false);
    document.addEventListener('click', eatClick, true);
    document.addEventListener('pointercancel', stopEating, true); // スクロールになった指は「押した」にならない
    eatTimer = setTimeout(stopEating, 700);
  };
  const onResize = () => setOpen(false, { instant: true }); // 画面の大きさ・向きが変わったら、測った位置が合わなくなる
  // 「戻る」で履歴が戻った (自分の積んだ分が外れた) とき
  const onPop = () => { if (!(history.state && history.state.nhDropdown === id)) setOpen(false, { fromPop: true }); };

  // 開く・閉じる。how: instant = 動かさずに終わりの形にする・fromPop = 「戻る」で閉じた (履歴はもう戻っている)・focus = false ならフォーカスをボタンへ戻さない
  function setOpen(o, how) {
    how = how || {};
    if (open === o || dead) return;
    open = o;
    trigger.setAttribute('aria-expanded', o ? 'true' : 'false');
    host.classList.toggle('open', o);
    timers = []; // 前の開け閉めの予定 (行の順番待ち・選んだあとの閉じる待ち) は捨てる
    const n = rows.length;
    if (o) {
      menu.hidden = false;
      // 角丸のグループ (.group) は中身を切り抜くので、その中に置かれたときは、メニューがはみ出せるようにする (見た目は spring-dropdown.css の .sdd-in)
      const group = host.closest ? host.closest('.group') : null;
      if (group) group.classList.add('sdd-in');
      measure(); place();
      hover(Math.max(sel, 0), true);
      // 上から順に落ちる。長い一覧で、選んでいる行までスクロールして開いたときは、見えている最初の行から数える (それより上の行は待たせない)
      const top = Math.max(0, rows.findIndex((r) => r.bot > (scroll.scrollTop || 0)));
      rows.forEach((r, i) => after(reduce ? 0 : 0.05 + Math.max(0, i - top) * 0.045, () => { r.s.t = 1; }));
      document.addEventListener('pointerdown', onDown, true);
      addEventListener('resize', onResize);
      if (opt.back) { history.pushState({ nhDropdown: id }, ''); addEventListener('popstate', onPop); }
      list.focus({ preventScroll: true });
    } else {
      rows.forEach((r, i) => after(reduce ? 0 : (n - 1 - i) * 0.02, () => { r.s.t = 0; })); // 下から順にしまう
      hov = -1; HO.t = 0;
      list.removeAttribute('aria-activedescendant');
      document.removeEventListener('pointerdown', onDown, true);
      removeEventListener('resize', onResize);
      if (opt.back) {
        removeEventListener('popstate', onPop);
        if (!how.fromPop && history.state && history.state.nhDropdown === id) history.back();
      }
      // キー・読み上げの位置を、開いたボタンへ戻す (フォーカスがもう外へ移っているときは、取り返さない)
      if (how.focus !== false && host.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    }
    H.t = o ? MH : 0; O.t = o ? 1 : 0; C.t = o ? 1 : 0;
    if (how.instant) {
      timers.forEach((t) => t.fn()); timers = [];
      all().forEach((s) => { s.x = s.t; s.v = 0; });
      paint();
    }
    run();
  }

  // ---- 操作 ----
  trigger.addEventListener('click', () => setOpen(!open)); // Enter・Space と、TalkBack のダブルタップもここへ来る
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } // シートの中で使うとき、Esc でシートまで閉じないように、ここで止める
  });
  list.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (hov > -1) pick(hov); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false, { focus: false }); // フォーカスは、そのまま次へ進める
    else {
      const to = springDropdownNext(hov, e.key, rows.length);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) e.preventDefault(); // ページをスクロールさせない
      if (to !== hov) { hover(to); run(); }
    }
  });
  // フォーカスが部品の外へ移ったら閉じる (TalkBack で、外のボタンを押したときなど。指で外を押したときは onDown が先に閉じる)
  host.addEventListener('focusout', (e) => { if (open && e.relatedTarget && !host.contains(e.relatedTarget)) setOpen(false, { focus: false }); });

  select(sel);
  paint();
  return {
    host,
    // 外から値が変わったとき (保存データの変更など) に、表示だけを合わせる
    select(key) { const i = items.findIndex((it) => it.key === key); if (i !== sel) { select(i); run(); } },
    open() { setOpen(true); },
    close(how) { setOpen(false, how); },
    get isOpen() { return open; },
    // 部品を捨てる (host を作り直すとき)。開いていれば、動かさずに閉じて、受け口と履歴を片付ける
    destroy() { setOpen(false, { instant: true, focus: false }); stopEating(); dead = true; },
  };
}
