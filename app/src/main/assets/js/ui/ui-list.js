// ランキング・検索の一覧に「＋ 後で読む」「ミュート」のボタンを付け、ミュート・ブロック・連載状態の絞り込み・読んだ作品の印を反映する。
// 一覧の外 (おすすめ・作者の作品一覧など) の作品へのリンクも、ブロックに一致すれば隠す。ui.js が呼ぶ (関数を定義するだけで、読み込んだだけでは何もしない)。
// ctx = ui.js の共通の部品 {adapter, mk}。見た目の CSS は ui.js の共通スタイル (.nh-chip / .nh-sheet / .nh-filter など)
// ここは「一覧の作品を読み取り、ボタンを差し込み、ページの書き換わりを見張る」流れだけ。役割ごとの部品:
//   ui-list-later (「後で読む」ボタン)・ui-list-fav (「☆ お気に入り」ボタン)・ui-list-burst (押したときの動き)・ui-list-view (表示の反映・絞り込み)・ui-list-block (一覧の外のリンクのブロック)・ui-list-sheet (ミュート・ブロックのシート)
window.NH_UI_LIST = function (ctx) {
  const { adapter, mk } = ctx;
  const SEL = window.NH_LIST_SELECTORS; // サイトの作りに依存するセレクターは sites.js

  // クリックの定型: 押しても、下のリンク (作品へ) は反応させない
  const onChip = (btn, fn) => btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(e); });

  // anchor から外へ、囲みをさかのぼる。stop(親) が true になる手前、ページの骨組みの手前、画面 1.5 枚分より大きくなる手前まで (10 段まで)。
  // 結果が 1 件だけのページでページ全体までさかのぼらないよう、段数と大きさに上限を設ける
  const climbBox = (anchor, stop) => {
    const maxH = window.innerHeight * 1.5; // 1 作品の囲みが画面 1.5 枚分より大きくなることはまず無い
    let b = anchor;
    for (let depth = 0; depth < 10; depth++) {
      const p = b.parentElement;
      if (!p || p.matches(SEL.frame) || stop(p)) break;
      if (p.getBoundingClientRect().height > maxH) break;
      b = p;
    }
    return b;
  };
  // 1 作品の囲み: タイトル (data-nh-title) を 1 つだけ含む、いちばん外側の要素。
  // counts = 祖先ごとの、中にあるタイトルの数 (titleCounts で 1 回だけ数える。祖先ごとに querySelectorAll すると、作品数 × 階層の回数になる)
  const boxOf = (anchor, counts) => climbBox(anchor, (p) => counts.get(p) !== 1);
  // ページのタイトル全部について、祖先 (20 階層まで。climbBox が上るのは 10 階層で、その祖先の中の深い所にある別のタイトルも数えるため) に、含むタイトルの数を足す
  const titleCounts = () => {
    const counts = new Map();
    document.querySelectorAll('[data-nh-title]').forEach((a) => {
      let p = a.parentElement;
      for (let i = 0; p && i < 20; i++, p = p.parentElement) counts.set(p, (counts.get(p) || 0) + 1);
    });
    return counts;
  };
  // 囲みの中のタグ: アダプターが読めればそれ (ハーメルンは文字)、無ければタグ検索へのリンク
  const tagsOf = (box) => adapter.tagsOf ? adapter.tagsOf(box)
    : [...box.querySelectorAll(SEL.tagLinks)].map((a) => a.textContent.trim()).filter(Boolean);

  const entries = []; // {box, key, title, author, tags, status, tag}。ui-list-view と共有する 1 つの配列
  const burst = NH_UI_LIST_BURST(); // 押したときの動き (後で読む・お気に入りで共有)
  const later = NH_UI_LIST_LATER({ mk, onChip, burst });
  const fav = NH_UI_LIST_FAV({ mk, onChip, burst });
  const view = NH_UI_LIST_VIEW({ mk, entries });
  const block = NH_UI_LIST_BLOCK({ climbBox });
  // 一覧とリンクの両方の表示を直す (ミュート・ブロックを足したり外したりしたとき)
  const refreshView = () => { view.applyView(); block.sweepBlocked(); };
  // ミュート・ブロックのシート (一覧の作品ごとに開く)
  const openMuteSheet = NH_UI_LIST_SHEET({ mk, refreshView });

  // 一覧が長い (300 作品) ページで固まらないよう、まず全作品ぶんを読み取り (囲み・作者・タグ・状態)、そのあとまとめて差し込む。
  // 読み取りと差し込みを交互にすると、差し込むたびにページの配置の計算がやり直しになる。保存データも 1 回だけ読む
  // 一覧に作品ごとのボタンを付ける (読み取り → 保存データの判定 → 差し込み の順)
  const addButtons = () => {
    const items = adapter.rankingItems();
    items.forEach((item) => { if (!item.anchor.dataset.nhTitle) item.anchor.dataset.nhTitle = '1'; }); // 付いていれば書かない
    // 読み取り
    const todo = [];
    let counts = null; // 新しい作品があるときだけ数える
    items.forEach((item) => {
      const work = NH.parseWork(item.href);
      if (!work || item.anchor.dataset.nhBtn) return;
      item.anchor.dataset.nhBtn = '1';
      const box = boxOf(item.anchor, counts || (counts = titleCounts()));
      const entry = { box, key: NH.workKey(work), title: item.title, author: adapter.authorOf ? adapter.authorOf(box) : '', tags: tagsOf(box), status: adapter.statusOf ? adapter.statusOf(box) : '' };
      todo.push({ item, work, entry });
    });
    // 新しい作品が無ければ何もしない (カクヨムはページが何度も書き換わる。作品の無い話ページでも、広告などで何度も呼ばれる)
    if (!todo.length) { if (!view.viewed()) view.applyView(); block.sweepBlocked(); return; }
    // 保存データは 1 回だけ読んで、下の判定で使い回す
    const d = NH.load();
    const listed = d.readLater;
    const inList = new Set(listed.map((x) => x.key));
    const favOn = NH.favOn(d); // 設定でお気に入りをオフにしていたら、☆ を出さない
    const favKeys = new Set(NH.favsOf(d).map((x) => x.key)); // お気に入り済みと出す作品
    const activeKeys = new Set(listed.filter((x) => NH.kindOf(x) === 'later').map((x) => x.key)); // 「追加済み」と出す作品 (「後で読む」だけ。「更新」は除く。ボタンを押したときの判定 NH.inLater と同じ)
    // リストにある作品は、一覧に出ている連載状態で更新する (リストの絞り込み用。状態が変わったときだけ書く)
    const known = todo.filter(({ entry }) => entry.status && inList.has(entry.key));
    if (known.length) {
      const changed = known.filter(({ entry }) => { const it = listed.find((x) => x.key === entry.key); return it && it.status !== entry.status; });
      if (changed.length) NH.update((d) => changed.forEach(({ entry }) => { const it = d.readLater.find((x) => x.key === entry.key); if (it) it.status = entry.status; }));
    }
    // 差し込み
    // 作品ごとにボタン (後で読む・ミュート・お気に入り) と、読了の印の場所を差し込む
    todo.forEach(({ item, work, entry }) => {
      const btn = later.create(work, entry, item.title, activeKeys.has(entry.key));
      entries.push(entry);
      const muteBtn = mk('button', 'nh-chip nh-chip-mute', 'ミュート');
      onChip(muteBtn, () => openMuteSheet(entry));
      // タイトル行の直下に置く (アダプターが after を指定していればその要素の後、なければ anchor の親ブロックの後)
      const row = mk('div', 'nh-chips');
      entry.tag = mk('span', 'nh-read-tag');
      entry.tag.hidden = true;
      row.append(btn, muteBtn, entry.tag);
      if (favOn) btn.insertAdjacentElement('afterend', fav.create(work, entry, item.title, favKeys.has(entry.key)));
      (item.after || item.anchor.parentElement).insertAdjacentElement('afterend', row);
    });
    refreshView();
  };

  // 一覧のあるページ (ランキング・検索) だけ。あとから増える一覧にも、ボタンを付け続ける
  if (adapter.rankingItems) {
    addButtons();
    // あとから読み込まれる一覧 (カクヨムのページ内遷移、追加読み込み) にも付ける
    let t = 0;
    // 自分で差し込んだボタンの行 (.nh-chips など) だけの変化では、探し直さない
    const OWN = '[id^="nh-"],[class^="nh-"],[class*=" nh-"]'; // このアプリの部品 (ボタンの行・畳むボタン・シートなど)
    // 部品の中か (<html>・<body> は見ない。<html> には nh-has-filter などのクラスが付く)。外した要素 (親が無い) も、その中で調べる
    const isOwn = (e) => { for (let p = e; p && p !== document.documentElement && p !== document.body; p = p.parentElement) if (p.matches(OWN)) return true; return false; };
    const ownOnly = (recs) => recs.every((r) => (r.target.nodeType === 1 && isOwn(r.target)) || [...r.addedNodes, ...r.removedNodes].every((n) => n.nodeType === 1 && isOwn(n)));
    new MutationObserver((recs) => { if (ownOnly(recs)) return; clearTimeout(t); t = setTimeout(addButtons, 400); })
      .observe(document.body || document.documentElement, { childList: true, subtree: true });
  }
};
