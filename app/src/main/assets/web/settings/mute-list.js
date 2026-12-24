// ---- ミュート・ブロックの一覧: 行の数を出し、押すと別の画面で全部見て・探して・解除する ----
const NAMES_TITLE = { muteWords: 'ミュートしたキーワード', muteTags: 'ミュートしたタグ', muteAuthors: 'ミュートした作者', blockWorks: 'ブロックした作品', blockWords: 'ブロックしたキーワード・タグ', blockAuthors: 'ブロックした作者' };
const NAMES_SRC = { // 一覧の種類 → 項目 ({name, remove, restore = 解除を元に戻す。並びは末尾に戻る})
  muteWords: (d) => NH.muteOf(d).words.map((v) => ({ name: v, remove: () => NH.removeMute('words', v), restore: () => NH.addMute('words', v) })),
  muteTags: (d) => NH.muteOf(d).tags.map((v) => ({ name: v, remove: () => NH.removeMute('tags', v), restore: () => NH.addMute('tags', v) })),
  muteAuthors: (d) => NH.muteOf(d).authors.map((v) => ({ name: v, remove: () => NH.removeMute('authors', v), restore: () => NH.addMute('authors', v) })),
  // NSFW モードの間は、R18 の作品名を出さない (ブロックは効いたまま)
  blockWorks: (d) => NH.blockOf(d).works.filter((w) => !NH.nsfwHidesKey(d, w.key)).map((w) => ({ name: (w.title || '(タイトル不明)') + ' (' + NH.siteLabel(NH.splitKey(w.key)) + ')', remove: () => NH.removeBlock('works', w.key), restore: () => NH.addBlock('works', { key: w.key, title: w.title }) })),
  blockWords: (d) => NH.blockOf(d).words.map((v) => ({ name: v, remove: () => NH.removeBlock('words', v), restore: () => NH.addBlock('words', v) })),
  blockAuthors: (d) => NH.blockOf(d).authors.map((v) => ({ name: v, remove: () => NH.removeBlock('authors', v), restore: () => NH.addBlock('authors', v) })),
};
let namesKind = 'muteWords'; // 別画面で開いている一覧
// 探す用に文字をそろえる (全角・半角をそろえ、大文字・小文字を区別しない)
const nameFold = (t) => String(t || '').normalize('NFKC').toLowerCase();
// 一覧の画面を、その種類で開く (探す欄は空に戻す)
function openNames(kind) { namesKind = kind; $('namesQ').value = ''; go('names'); }
// 一覧の画面を描く (見出し・探す結果・件数)
function paintNamesPage() {
  $('p-names').querySelector('.nav h2').textContent = NAMES_TITLE[namesKind];
  const all = NAMES_SRC[namesKind](load());
  const q = nameFold($('namesQ').value);
  const hit = all.filter((x) => !q || nameFold(x.name).includes(q));
  const box = $('namesList'); box.innerHTML = '';
  // 行ごとに、名前と「解除」ボタンを作る
  hit.forEach((x) => {
    const c = el('div', 'cell');
    c.appendChild(el('span', 'text', x.name));
    const del = el('button', 'del', '解除');
    del.onclick = () => { x.remove(); paint(); snack('「' + x.name + '」を解除しました', () => { x.restore(); paint(); paintNamesPage(); }); paintNamesPage(); };
    c.appendChild(del);
    box.appendChild(c);
  });
  if (!all.length) box.appendChild(el('div', 'cell', 'まだありません'));
  $('namesQ').closest('.group').hidden = !all.length; // 空のときは探す欄を出さない
  $('namesHint').textContent = !all.length ? '' : q ? hit.length + ' 件 (全 ' + all.length + ' 件中)' : all.length + ' 件';
}
$('namesQ').addEventListener('input', paintNamesPage);

// ミュートの画面を描く (モード・追加欄の種類の押した状態・一覧の件数)
function paintMute() {
  const m = NH.muteOf(load()), b = NH.blockOf(load());
  Object.keys(addKind).forEach((id) => $$('#' + id + 'Kind button').forEach((x) => { const on = x.dataset.v === addKind[id]; x.classList.toggle('on', on); setPressed(x, on); }));
  pickList($('muteModeList'), MUTE_MODES, knownOr(MUTE_MODES, m.mode, 'hide'), (k) => { NH.update((d) => { d.mute = Object.assign(NH.muteOf(d), { mode: k }); }); paint(); });
  // 一覧の行: 件数だけ出す (押すと別の画面で開く)
  Object.keys(NAMES_SRC).forEach((k) => { const n = NAMES_SRC[k](load()).length; $('nc-' + k).textContent = n ? n + ' 件' : 'なし'; });
}
