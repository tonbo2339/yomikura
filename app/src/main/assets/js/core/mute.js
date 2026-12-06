// Yomikura 共通基盤 (14): ランキング・検索結果のミュートとブロック
window.NH.define('mute', function (NH) {
  NH.need('store');
  // ---- ランキング / 検索結果のミュート ----
  // mute: {authors: [作者名], words: [キーワード・タグ], tags: [タグ], mode: 'hide' | 'dim', block: {works: [{key, title}], authors, words}}
  //   作者は完全一致、キーワードはタイトルとタグに含まれていれば一致、タグ (tags) はタグだけと完全一致で比べる (題名には効かない)。どれも全角半角・大小は区別しない
  //   ミュートは隠す / 薄く (一時的に表示もできる)。ブロック (block) は完全に出さない (件数にも「表示する」にも入れない)。
  //   ブロックはランキング・検索の一覧に加えて、おすすめや作者の作品一覧など、ページの中の作品へのリンクにも効く (ui.js の sweepBlocked)
  // ミュートの設定を既定値と合わせて返す (保存データに無い項目は既定値)
  NH.muteOf = (d) => Object.assign({ authors: [], words: [], tags: [], mode: 'hide' }, d.mute);
  // ブロックの設定を既定値と合わせて返す (ミュートの block の中身)
  NH.blockOf = (d) => Object.assign({ works: [], authors: [], words: [] }, NH.muteOf(d).block);
  const norm = NH.norm;
  // 判定用に前処理した一覧を、元の配列ごとに覚える (一覧 300 作品 × ミュート数千件で、毎回すべてを正規化し直すと数秒かかる)。
  // 保存データの配列は書き換えずに作り直される (NH.update は読み直した写しに書く) ので、配列が同じなら中身も同じ
  const memo = new WeakMap();
  const prepared = (arr, make) => { let r = memo.get(arr); if (!r) { r = make(arr); memo.set(arr, r); } return r; };
  const nameSet = (arr) => prepared(arr, (a) => new Set(a.map(norm).filter(Boolean)));
  const wordList = (arr) => prepared(arr, (a) => a.map((w) => [norm(w), w]).filter(([n]) => n)); // [[正規化した語, 元の語]] (並びは保存の順のまま)
  const workKeys = (arr) => prepared(arr, (a) => new Set(a.map((w) => w && w.key).filter(Boolean)));
  // 作者・キーワード・タグに一致した理由 (無ければ null)。info = {title, author, tags}。tags (タグのミュート) はブロックには無い
  const matchReason = (authors, words, info, tags) => {
    const author = norm(info.author);
    if (author && nameSet(authors).has(author)) return '作者: ' + info.author;
    const hay = [info.title, ...(info.tags || [])].map(norm).join('\n'); // 題名とタグを 1 つにして調べる (語は改行を含まないので、またがって一致しない)
    const w = wordList(words).find(([n]) => hay.includes(n));
    if (w) return 'キーワード: ' + w[1];
    const t = tags && tags.length ? (info.tags || []).find((x) => nameSet(tags).has(norm(x))) : null;
    return t ? 'タグ: ' + t : null;
  };
  // 作品がミュートされた理由 (「作者: ○○」など。ミュートされていなければ null)
  NH.muteReason = (d, info) => { const m = NH.muteOf(d); return matchReason(m.authors, m.words, info, m.tags); };
  // info = {key, title, author, tags}。作者が分からないとき (おすすめなどのリンク) は、作品とキーワードだけで判定する
  NH.blockReason = (d, info) => {
    const b = NH.blockOf(d);
    if (info.key && workKeys(b.works).has(info.key)) return 'この作品';
    return matchReason(b.authors, b.words, info);
  };
  // ブロックが 1 つでもあるか
  NH.hasBlock = (d) => { const b = NH.blockOf(d); return !!(b.works.length || b.authors.length || b.words.length); };
  // 語の一覧への追加と削除 (作者・キーワードで共通)。どちらも全角半角・大小を区別せずに比べる (追加と解除の規則をそろえる)
  const addUnique = (list, value) => { const v = String(value || '').trim(); if (v && !list.some((x) => norm(x) === norm(v))) list.push(v); };
  const withoutValue = (list, value) => list.filter((x) => norm(x) !== norm(value));
  // ブロックの追加と解除。kind: 'works' (value = {key, title}、解除は key) | 'authors' | 'words'
  NH.addBlock = (kind, value) => NH.update((d) => {
    d.mute = NH.muteOf(d);
    const b = (d.mute.block = NH.blockOf(d));
    // 作品は key で重複を除いて足す
    if (kind !== 'works') return addUnique(b[kind], value);
    if (value && value.key && !b.works.some((w) => w && w.key === value.key)) b.works.push({ key: value.key, title: String(value.title || '') });
  });
  // ブロックを解除する (works は key で、authors・words は値で指定)
  NH.removeBlock = (kind, value) => NH.update((d) => {
    d.mute = NH.muteOf(d);
    const b = (d.mute.block = NH.blockOf(d));
    b[kind] = kind === 'works' ? b.works.filter((x) => !x || x.key !== value) : withoutValue(b[kind], value);
  });
  // 追加 (重複は足さない)。kind: 'authors' | 'words' | 'tags'
  NH.addMute = (kind, value) => NH.update((d) => { d.mute = NH.muteOf(d); addUnique(d.mute[kind], value); });
  // ミュートを解除する (値が一致するものを外す)
  NH.removeMute = (kind, value) => NH.update((d) => { d.mute = NH.muteOf(d); d.mute[kind] = withoutValue(d.mute[kind], value); });
});
