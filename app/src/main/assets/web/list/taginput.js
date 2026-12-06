// list.html: タグの入力欄 (DesignBookmark の Tag input を参考に作り直したもの。作品の操作シートの「ジャンル・タグ」)
// 打った言葉は、区切り (スペース・「,」・「、」・Enter) でチップになり、小さい所から跳ねて出る。× で縮んで消え、後ろのチップが詰める。空のまま Backspace で最後を消す。
// ばねの値は元と同じ: 幅 340/26・大きさ 420/16・透け 300/26。保存の形はこれまでどおり、スペース区切りの文字 (NH.tagsOf)。
// タグの入力欄を作る。打った言葉を区切りでチップにし、チップの追加・削除を外から操作できる形で返す
// 戻り値: {el 欄全体, get() いまのタグ (打ちかけも含む), has(t), toggle(t), onchange}
function tagInput(tags, listId) {
  const field = el('div', 'tg-field');
  const inp = el('input'); // type は付けない (シート共通の input[type=text] の見た目を使わない)
  inp.placeholder = 'タグを入力して Enter'; inp.setAttribute('autocomplete', 'off'); inp.setAttribute('spellcheck', 'false'); inp.setAttribute('aria-label', 'ジャンル・タグ');
  if (listId) inp.setAttribute('list', listId);
  field.appendChild(inp);
  const chips = []; // {el, word, full, w, s, o, dead}
  const api = { el: field, onchange: () => {} };
  const live = () => chips.filter((c) => !c.dead).map((c) => c.word);

  // 言葉を 1 つチップとして足す (空と重複は無視)。instant = true なら跳ねずにすぐ置く
  function add(word, instant) {
    word = word.trim();
    if (!word || live().includes(word)) return;
    const c = el('span', 'tg-chip');
    const inn = el('span', 'in');
    const x = el('button'); x.type = 'button'; x.setAttribute('aria-label', '「' + word + '」を外す');
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>';
    inn.append(el('span', '', word), x); c.appendChild(inn);
    field.insertBefore(c, inp);
    // 欄がまだ画面に付いていないとき (シートを組み立てている間) は幅が測れない → 付いた最初の描画で測る (pending)
    const attached = field.isConnected;
    const full = attached ? inn.offsetWidth : 0;
    const o = { el: c, inn, word, full, w: spring(instant ? full : 0, 340, 26), s: spring(instant ? 1 : .5, 420, 16), o: spring(instant ? 1 : 0, 300, 26), dead: false, pending: !attached };
    o.w.t = full; o.s.t = 1; o.o.t = 1;
    x.onclick = (ev) => { ev.stopPropagation(); remove(o); }; // 入力欄へは移さない (スマホでキーボードが出てしまう)
    chips.push(o);
    run();
    if (!instant) api.onchange();
  }
  // チップを縮めて消す。見た目は縮み終わってから外し、後ろのチップが詰める
  function remove(o) {
    if (!o || o.dead) return;
    o.dead = true; o.w.t = 0; o.o.t = 0; o.s.t = .6;
    setTimeout(() => { o.el.remove(); chips.splice(chips.indexOf(o), 1); }, 450);
    run();
    api.onchange();
  }
  // チップの動き (幅・大きさ・透け) をバネで進める。動きが静まったら終える。
  // 欄ごとに 1 つの動きだけを登録する (SPRING_COMPS は Set なので、同じものは二重に入らない。追加・削除のたびに新しく作ると、チップが何倍も速く動いた)
  const anim = {
    frame(dt) { chips.forEach((c) => { springStep(c.w, dt); springStep(c.s, dt); springStep(c.o, dt); }); },
    render() {
      waited++;
      chips.forEach((c) => {
        if (c.pending) {
          if (!field.isConnected) return;
          c.full = c.inn.offsetWidth; c.w.x = c.w.t = c.full; c.pending = false;
        }
        c.el.style.width = Math.max(0, c.w.x).toFixed(2) + 'px';
        c.el.style.marginRight = c.dead ? (-6 * (1 - Math.min(1, Math.max(0, c.w.x / c.full)))).toFixed(2) + 'px' : '';
        c.el.style.opacity = Math.min(1, Math.max(0, c.o.x)).toFixed(3);
        c.el.style.transform = 'scale(' + c.s.x.toFixed(4) + ')';
      });
    },
    // 付いていない欄を待ち続けない (シートを閉じて欄が消えたとき・付かないまま 2 秒たったとき)
    done() { return chips.every((c) => (c.pending ? !field.isConnected && waited > 120 : springSettled(c.w) && springSettled(c.s) && springSettled(c.o))); },
  };
  const run = () => springRun(anim);
  let waited = 0;
  // 打ちかけの言葉を区切りで分けて、それぞれをチップにし、入力欄を空にする
  const commit = () => { NH.tagsOf({ tag: inp.value }).forEach((w) => add(w)); inp.value = ''; };

  field.onclick = () => inp.focus();
  // 区切りは input で見る (日本語の変換中は、確定するまで待つ)
  inp.addEventListener('input', (e) => { if (!e.isComposing && /[\s,、，]$/.test(inp.value)) commit(); });
  inp.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Backspace' && !inp.value) remove([...chips].reverse().find((c) => !c.dead));
  });
  inp.addEventListener('blur', commit); // 打ちかけの言葉も、欄を出るときにチップにする

  api.get = () => [...new Set([...live(), ...NH.tagsOf({ tag: inp.value })])];
  api.has = (t) => live().includes(t);
  api.toggle = (t) => { if (api.has(t)) remove(chips.find((c) => !c.dead && c.word === t)); else add(t); };
  NH.tagsOf({ tag: (tags || []).join(' ') }).forEach((w) => add(w, true));
  return api;
}
