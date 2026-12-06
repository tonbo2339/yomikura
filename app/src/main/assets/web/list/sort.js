// list.html: 一覧の並べ替え
// 読む順の ▲▼ ボタンを出すか (設定の flag)
const arrowsOn = (d) => NH.flag(d, 'listArrows');
// 横スワイプで削除できるか (設定の flag。既定はオン)
const swipeOn = (d) => NH.flag(d, 'listSwipe');

// 一覧の並べ替え (表示の順だけ。手動の並び (▲▼ で動かした順) は残す)。手動以外のときは ▲▼ を出さない
const SORTS = [['manual', '自分で並べた順'], ['updated', '更新が新しい順'], ['unread', '未読が多い順'], ['title', '名前順'], ['site', 'サイト順']];
const SORT_KEY = {
  updated: (x) => -(x.urlAt || x.addedAt || 0), // 並べ替えの値の関数は (作品, 保存データ)
  unread: (x, d) => -(NH.readState(d, x).unread || 0), // アプリで読んだ分も引いた未読の話数 (d = 保存データ。比べるたびに読み込まない)
  title: (x) => x.title || '',
  site: (x) => NH.siteLabel(x),
};
const COLLATOR = new Intl.Collator('ja'); // 名前順・サイト順の文字比較 (比べるたびに localeCompare で照合の設定を作らない)
// 保存データの並べ替えの種類を返す (知らない値や未設定なら、手動の並び)
const sortMode = (d) => (SORT_KEY[d.settings && d.settings.listSort] ? d.settings.listSort : 'manual');

// ---- 並べ替えの選択メニュー (ばねで開く。部品は web/spring-dropdown.js) ----
var sortDd = null; // いまの #sortDd に作った部品 (render から読むので var)
// 選択メニューを (無ければ) 作り、今の並べ替え mode に合わせる。選ぶと設定 listSort に覚えて、描き直す
// タブを切り替えると #sortDd ごと新しくなる (tabswipe.js の paneSkeleton) ので、そのときは前の部品を捨てて作り直す
function sortPicker(mode) {
  const host = $('sortDd');
  if (!sortDd || sortDd.host !== host) {
    if (sortDd) sortDd.destroy();
    sortDd = springDropdown(host, {
      items: SORTS.map(([key, label]) => ({ key, label })),
      selectedKey: mode,
      label: '並べ替え',
      align: 'right',
      back: true, // Android の「戻る」でメニューだけ閉じる (シートと同じく、履歴に 1 つ積む)
      // メニューは、上に貼り付いている帯 (タブ・選択中の帯) の下から、画面の下端までに収める
      bounds: () => ({ top: Math.max(0, ...[...document.querySelectorAll('.tabbar, .selbar:not([hidden])')].map((b) => b.getBoundingClientRect().bottom)) }),
      onPick: (it) => { NH.setSetting('listSort', it.key); render(); },
    });
  }
  sortDd.select(mode);
  if ($('sortRow').hidden) sortPickerClose();
}
// 並べ替えの欄を隠すとき、開いたままのメニューを残さない (動かさずに閉じる)
function sortPickerClose() { if (sortDd && sortDd.isOpen) sortDd.close({ instant: true, focus: false }); }

// 同じ値の作品は手動の順のまま (Array.prototype.sort は安定)
function sortItems(items, mode) {
  const k = SORT_KEY[mode];
  if (!k) return items;
  // 並べ替えの値は、作品ごとに 1 回だけ求める (比べるたびに求めると、「未読が多い順」は、比べるたびに保存データを読み込んで、作品が増えると遅い)
  const d = load();
  return items.map((x) => [k(x, d), x])
    .sort((a, b) => (typeof a[0] === 'string' ? COLLATOR.compare(a[0], b[0]) : a[0] - b[0]))
    .map((p) => p[1]);
}
