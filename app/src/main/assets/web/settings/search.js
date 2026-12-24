// ---- 設定の検索 (トップの上の枠) ----
// 設定の文字は、すべて、この HTML の中にある (開いていない画面は hidden)。入力した言葉を、各画面の見出し・項目名・説明から探して、一覧にする。
// 押すと、その画面へ移って、その項目までスクロールして、少しのあいだ光らせる。
// 見えない言い換え (タグ): 行・見出しに data-kw="スリープ 寝る" と付けておくと、見える名前に無い言葉でも見つかる (結果の見た目は、いつもの項目名のまま)。
// 索引は、入力のたびに、画面から作る (項目を足したときに、別の一覧を直さなくてよい)。いま隠れている項目 (条件で出ない欄) は、結果に出さない。
// JS が作る行 (フォント・起動ページの一覧など) と、条件で隠す欄は、その画面を描くまで正しくないので、入力を始めたときに全部の画面を 1 回描く (paintAllPages)。
const SEARCH_KINDS = '.cell > .text, .section-label, .hint, .slider .name, .update-card .t1';
const searchBox = $('setSearch');
const searchOut = $('searchResults');

// 画面ごとの名前 (結果に「どの画面か」を添える)。トップの行の名前は、その行が開く画面の見出しとして使う
function pageTitleOf(page) {
  const id = page.id.slice(2);
  if (TITLES[id]) return TITLES[id];
  const row = $('p-main').querySelector('[data-go="' + id + '"] .text');
  return row ? row.textContent : '';
}
// 項目が、いま画面に出せるか (自分と親が hidden でなく、CSS でも隠していない (iOS 版は、無い機能の項目を CSS で隠す)。画面 (.page) そのものは、開いていなくても hidden なので数えない)。
// 結果の欄 (前の結果) 自身は探さない。mainList は検索中に自分で隠しているだけなので、中の項目は出せる
function searchShowable(node, page) {
  for (let n = node; n && n !== page; n = n.parentElement) if (n === searchOut || ((n.hidden || getComputedStyle(n).display === 'none') && n.id !== 'mainList')) return false;
  return true;
}
// 検索の対象 [{ node, page, label, kw, kind }] (kw = 見えないタグ)。ラベルが空のものは除く
function searchIndex() {
  const items = [];
  $$('.page').forEach((page) => {
    const row = document.querySelector('.page [data-go="' + page.id.slice(2) + '"]'); // その画面を開く行。隠れていれば、開けない画面なので探さない
    if (row && !searchShowable(row, row.closest('.page'))) return;
    page.querySelectorAll(SEARCH_KINDS).forEach((node) => {
      const label = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!label || !searchShowable(node, page)) return;
      const holder = node.closest('[data-kw]');
      items.push({ node, page, label, kw: holder && page.contains(holder) ? holder.dataset.kw : '', kind: node.classList.contains('hint') ? 'hint' : 'label' });
    });
  });
  return items;
}
// 比べる形にそろえる (全角半角をそろえて小文字にし (NH.norm)、カタカナをひらがなにする)
const norm = (s) => NH.norm(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)); // カタカナもひらがなとして比べる

// 結果。項目名のほうが先 (説明文より)。同じ項目が重ならないよう、同じ画面・同じ文は 1 つ
function searchFind(query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set();
  const hits = [];
  searchIndex().forEach((it) => {
    const text = norm(it.label + ' ' + it.kw);
    if (!words.every((w) => text.includes(w))) return;
    const key = it.page.id + '|' + it.label;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push(it);
  });
  hits.sort((a, b) => (a.kind === 'hint') - (b.kind === 'hint'));
  return hits.slice(0, 40);
}

// 検索の結果の一覧を出す (入力が空なら、トップの一覧に戻す)
function showResults(query) {
  const typing = query.trim().length > 0;
  if (typing && searchOut.hidden) paintAllPages(); // 検索を始めたとき (前の検索のあとに変えた設定も反映する)
  $('mainList').hidden = typing;
  searchOut.hidden = !typing;
  if (!typing) { searchOut.textContent = ''; return; }
  // 見つかった項目を、項目名と画面名つきの行にする
  const hits = searchFind(query);
  searchOut.textContent = '';
  if (!hits.length) { searchOut.appendChild(el('div', 'hint', '見つかりませんでした')); return; }
  const group = el('div', 'group');
  hits.forEach((it) => {
    const row = el('button', 'cell search-hit');
    const title = pageTitleOf(it.page);
    const text = it.kind === 'hint' && it.label.length > 60 ? it.label.slice(0, 60) + '…' : it.label;
    row.append(el('span', 'text', text), el('span', 'where', title === text ? '' : title));
    row.onclick = () => openHit(it);
    group.appendChild(row);
  });
  searchOut.appendChild(group);
}

// 入れ子のページ (ランキングの行き先の下のサイトなど) の親のページ。そのページを開く行 (data-go) がある、トップ以外のページ
const parentOf = (id) => {
  if (document.querySelector('#p-main [data-go="' + id + '"]')) return null; // トップからも開ける画面は、そのまま
  const b = document.querySelector('.page:not(#p-main) [data-go="' + id + '"]');
  return b ? b.closest('.page').id.slice(2) : null;
};
// その項目の画面へ移り、項目まで動いて光らせる。トップの行 (data-go) は、その行が開く画面へ。
// 入れ子のページは、親のページを先に積んでから開く (戻るで親へ戻り、戻るボタンの名前とも合う)。
// 名前の一覧 (names) は、どの一覧 (作者・キーワードなど) かで中身が変わるので、開く入口のミュートのページへ
function openHit(it) {
  let id = it.page.id.slice(2);
  const target = it.node;
  searchBox.value = '';
  showResults('');
  let nav = id === 'main' ? target.closest('[data-go]') : null; // トップの行 (開く画面がある行) は、その画面へ
  if (id === 'names') { id = 'mute'; nav = true; }
  const parent = !nav && id !== 'main' ? parentOf(id) : null;
  if (nav === true) go(id, true);
  else if (nav) go(nav.dataset.go, true);
  else if (id !== 'main') { if (parent) go(parent, true); go(id, !parent); }
  // 画面を描き終えてから、項目まで動かして光らせる
  requestAnimationFrame(() => {
    if (nav) return; // 行の先の画面へ移った。その画面の先頭から見せる
    // JS が作る行は、画面を開いたときに作り直される。前の行が外れていたら、同じ画面の同じ名前の行を探し直す
    const now = target.isConnected ? target : (searchIndex().find((x) => x.page === it.page && x.label === it.label) || {}).node;
    if (!now) return;
    const row = now.closest('.cell, .section-label, .hint') || now;
    row.scrollIntoView({ block: 'center' });
    const f = row.matches('button, input, select, [tabindex]') ? row : row.querySelector('button, input, select'); // 読み上げ・キーボードの位置も、その項目へ
    if (f) f.focus({ preventScroll: true });
    row.classList.add('search-flash');
    setTimeout(() => row.classList.remove('search-flash'), 1800);
  });
}

searchBox.addEventListener('input', () => showResults(searchBox.value));
searchBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { searchBox.value = ''; showResults(''); } });
