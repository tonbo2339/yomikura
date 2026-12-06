// list.html: 検索 (虫眼鏡で開く)
// ---- 検索 (虫眼鏡で開く。閉じると、言葉を消して元の表示に戻る) ----
$('searchBtn').innerHTML = svg('search');
$('searchIcon').innerHTML = '<path d="' + ICON_PATHS.search + '"/>';
$('qClose').innerHTML = svg('close');
// 検索の入力欄を開き、フォーカスを入れる
function openSearch() {
  $('searchBar').hidden = false;
  $('searchBtn').classList.add('on');
  $('q').focus();
}
// 検索を閉じ、言葉を消して元の表示に戻す
function closeSearch() {
  runSearch.cancel();
  $('searchBar').hidden = true;
  $('searchBtn').classList.remove('on');
  $('q').value = '';
  if (ui.q) { ui.q = ''; render(); }
}
// 入力の反映を 120ms まとめて、検索語を ui.q に入れてから描き直す
const runSearch = debounce(() => { ui.q = $('q').value; render(); }, 120); // 打つたびに全体を描き直さない
// 虫眼鏡で検索欄を開く・閉じる (開いていれば閉じ、閉じていれば開く)
$('searchBtn').onclick = () => ($('searchBar').hidden ? openSearch() : closeSearch());
$('qClose').onclick = closeSearch;
$('q').addEventListener('input', runSearch);
// 変換中の Enter は無視する。Esc で閉じ、Enter で即座に検索して入力欄から離れる
$('q').addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Escape') closeSearch(); if (e.key === 'Enter') { runSearch.flush(); $('q').blur(); } });
