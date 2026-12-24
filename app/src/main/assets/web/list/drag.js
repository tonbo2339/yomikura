// list.html: 長押しの並べ替え・横スワイプの削除 (設定の「横にスワイプして削除」でオフにできる)
// ---- 長押しして上下へ動かす並べ替え / 横にスワイプして削除 ----
// 作品を長押しすると持ち上がり、指を上下に動かして離した場所に入る。画面の端の向きへ指を動かすと自動でスクロールする。
// 長押しになる前に横へ動かすと、カードが指について動き、幅の SWIPE_RATIO を越えて離すとリストから削除する (Gmail と同じ)。
// 指の動きの見分け (持ち上げた直後の横の動きはスワイプ、スクロールの最中に触れた指は長押しにしない、など) は gesture.js。
// 表示中 (絞り込み後) の並びの中で入れ替え、見えていない作品の位置は変えない。
const LONG_PRESS_MS = 380;
const HINT_MS = 700; // 「自分で並べた順」でないときに、長押しの案内を出すまで
const SWIPE_RATIO = 0.35; // 幅のこの割合を越えて離すと削除
const ARM_PX = 16; // 持ち上げた所から、端の向きへこれだけ動かすまでは、自動のスクロールをしない
let hintShown = false; // 「自分で並べた順」でないと長押しで並べ替えられない、という案内は、1 回開いているあいだに 1 度だけ出す

// 表示中の作品 (keys) の並びを新しい順にした、リスト (list) の新しい配列を返す。表示中の作品が占めていた場所に順に入れ直し、
// 見えていない作品の位置は変えない。keys のうち、いまのリストに無い作品 (動かしている間に、更新の確認などで消えた) は飛ばす
// (飛ばさないと、場所と作品の数が合わずに、リストに空の項目が入って、ほかの作品が消える)
function orderedList(list, keys) {
  const byKey = new Map(list.map((x) => [x.key, x]));
  const ks = [...new Set(keys)].filter((k) => byKey.has(k)); // keys の重複は 1 つにする (場所より作品が多いと、場所の外へ書いてしまう)
  const set = new Set(ks);
  const slots = [];
  list.forEach((x, i) => { if (set.has(x.key)) slots.push(i); });
  const out = list.slice();
  ks.forEach((k, j) => { out[slots[j]] = byKey.get(k); });
  return out;
}
// 元の並び (key の配列) へ戻した配列を返す。元の並びにある作品を元の順に並べ、そのあとに、増えた作品を今の順のまま続ける
function restoreOrder(list, keys) {
  const byKey = new Map(list.map((x) => [x.key, x]));
  const known = new Set(keys);
  return [...keys.filter((k) => byKey.has(k)).map((k) => byKey.get(k)), ...list.filter((x) => !known.has(x.key))];
}
// 表示中の作品 (keys) の並びを新しい順にする (元に戻せる)
function applyOrder(keys) {
  mutateOrder((d) => { d.readLater = orderedList(d.readLater, keys); }, '並べ替えました');
}

// 持ち上げた作品 (idx 番目) を dy だけ動かしたとき、入る位置 (動かしたあとの番号) を返す。tops / hs = 各作品の上端の位置と高さ。
// 上へ動かしたときは、持ち上げた作品の上端が、上にある作品の中心を越えたら、その作品の前に入る。下へ動かしたときは、下端が下にある作品の中心を越えたら、
// その作品の後に入る。(中心どうしで比べると、持ち上げた作品が先頭・末尾の作品より背が高いとき、いちばん上・下まで動かしても 1 つ手前にしか入れない)
function dragTarget(tops, hs, idx, dy) {
  const top = tops[idx] + dy;
  const bottom = top + hs[idx];
  if (dy < 0) {
    for (let j = 0; j < idx; j++) if (top < tops[j] + hs[j] / 2) return j;
  } else if (dy > 0) {
    for (let j = tops.length - 1; j > idx; j--) if (bottom > tops[j] + hs[j] / 2) return j;
  }
  return idx;
}

// 持ち上げ中の自動のスクロールの 1 コマの量 (px。上へは負)。y = いまの指、startY = 持ち上げた所 (どちらも画面の上からの位置)、viewH = 画面の高さ。
// 端に近いほど速く (上は 150px・下は 90px の手前から。遅い 6px から速い 22px まで)。長い一覧でも、いちばん上・下まで時間がかかりすぎない。
// 持ち上げた所から、その端の向きへ ARM_PX 以上動かしたときだけ流す (上の方の作品を長押ししただけで、指を動かさずに先頭まで流れていかないように)
function autoScrollStep(y, startY, viewH) {
  const edge = 90, topZone = edge + 60;
  const near = (a) => Math.min(1, Math.max(0, a));
  if (y < topZone && y < startY - ARM_PX) return -(6 + 16 * near((topZone - y) / topZone));
  if (y > viewH - edge && y > startY + ARM_PX) return 6 + 16 * near((y - (viewH - edge)) / edge);
  return 0;
}

// reorder = 長押しで動かせるか (自分で並べた順で、選択中でないとき)。hint = 長押しされたら「自分で並べた順にすると並べ替えられる」と案内するか (ほかの並べ替えのとき)。swipe = 横スワイプで削除できるか (設定。選択中は使わない)。まとめての削除は選択モード (select.js)
// 指の動きの見分け (スクロール・スワイプ・長押し) と、操作の途中に描き直さないことは、共通の部品 (gesture.js) に任せる。ここは並べ替えの中身だけ
function enableDrag(c, it, visible, reorder, swipe, hint) {
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  if (!reorder && !swipe && !hint) return;
  let st = null, raf = 0;

  // 指の位置に合わせて持ち上げた作品を動かし、入る位置を求めて、ほかの作品を空けるように寄せる
  const layout = (clientY) => {
    st.y = clientY;
    const dy = Math.max(st.minDy, Math.min(st.maxDy, clientY + scrollY - st.startY));
    c.style.transform = 'translateY(' + dy + 'px) scale(1.02)';
    const target = dragTarget(st.tops, st.hs, st.idx, dy); // 入る位置
    st.target = target;
    const step = st.hs[st.idx] + st.gap;
    st.cards.forEach((x, j) => {
      if (j === st.idx) return;
      const shift = st.idx < target && j > st.idx && j <= target ? -step : st.idx > target && j >= target && j < st.idx ? step : 0;
      x.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
    });
  };
  // 画面の端の向きへ指を動かしているあいだは、自動でスクロールする (autoScrollStep)
  const autoScroll = () => {
    if (!st) return;
    const v = autoScrollStep(st.y, st.y0, innerHeight);
    if (v) { scrollBy(0, v); layout(st.y); }
    raf = requestAnimationFrame(autoScroll);
  };
  // 長押しが決まったとき: この作品の並びを測って、持ち上げた状態にする。並びに無ければ持ち上げない (false)
  const start = (y) => {
    const cards = [...$('active').querySelectorAll('.item')];
    const idx = cards.indexOf(c);
    if (idx < 0) return false;
    const tops = cards.map((x) => x.getBoundingClientRect().top + scrollY);
    const hs = cards.map((x) => x.offsetHeight);
    const gap = cards.length > 1 ? Math.max(0, tops[1] - (tops[0] + hs[0])) : 0;
    st = { cards, idx, tops, hs, gap, startY: y + scrollY, y, y0: y, target: idx,
      minDy: tops[0] - tops[idx], maxDy: tops[cards.length - 1] + hs[cards.length - 1] - hs[idx] - tops[idx] };
    c.classList.add('dragging');
    cards.forEach((x) => { if (x !== c) x.style.transition = 'transform .15s'; });
    NHGesture.vibrate(15);
    raf = requestAnimationFrame(autoScroll);
    return true;
  };
  // 指を離したとき: apply なら入る位置へ寄せてから並べ替えを確定し (終わるまでの Promise を返す)、そうでなければ元の位置に戻す
  const finish = (apply) => {
    if (!st) return null;
    cancelAnimationFrame(raf);
    const { cards, idx, target, tops, hs, gap } = st;
    st = null;
    // 持ち上げの見た目 (dragging のクラスと transform・transition) を元に戻す
    const settle = () => { c.classList.remove('dragging'); cards.forEach((x) => { x.style.transform = ''; x.style.transition = ''; }); };
    if (!apply || target === idx) { settle(); return null; }
    const keys = visible.map((x) => x.key);
    keys.splice(target, 0, keys.splice(idx, 1)[0]);
    // 落とす場所へ、持ち上げた作品をなめらかに寄せてから (ほかの作品は、もうその場所にいる) 描き直す。
    // すぐ元の位置に戻して描き直すと、作品が指の位置から落とす場所へ一気に飛んで、ずれて見える
    const step = hs[idx] + gap;
    const finalTop = target > idx ? tops[target] - step + hs[target] + gap : tops[target]; // 下へ動かしたときは、ずれた作品のすぐ下。上へ動かしたときは、target 番目の場所
    c.style.transition = 'transform .12s';
    c.style.transform = 'translateY(' + (finalTop - tops[idx]) + 'px)';
    return new Promise((done) => setTimeout(() => { settle(); applyOrder(keys); done(); }, 130)); // 待つあいだも操作の途中 (描き直しは gesture.js が待たせる)
  };
  // 横スワイプで消える所を越えて離したとき: 画面の外へ出してから削除する
  const away = (dx) => new Promise((done) => {
    c.style.transition = 'transform .18s, opacity .18s';
    c.style.transform = 'translateX(' + (dx > 0 ? '110%' : '-110%') + ')';
    c.style.opacity = '0';
    setTimeout(() => { remove(it.key); done(); }, 180);
  });

  const lift = reorder ? { ms: LONG_PRESS_MS, onLift: (x, y) => start(y), onMove: (x, y) => layout(y), onDrop: () => finish(true), onCancel: () => { finish(false); } }
    : hint && !hintShown ? { ms: HINT_MS, onLift: () => { if (!hintShown) { hintShown = true; snack('長押しで動かすには、リストの左上の並べ替えを「自分で並べた順」にしてください'); } return false; } }
    : null;
  NHGesture.attach(c, {
    ignore: 'button',
    swipe: swipe ? { ratio: SWIPE_RATIO, dirs: 'both', overClass: 'removing', onAway: away } : null,
    lift,
  });
}
