// list.html: 画面の外 (裏の確認・保存) で変わったデータの反映・作品の情報の補い
// 画面の外 (裏の確認・保存) で保存データが変わったとき (MainActivity が呼ぶ)。続けて来るのでまとめて描き直す。
// メニューのシートを開いている間は待つ (シートを閉じると描き直す)。指の操作の途中 (持ち上げ・スワイプ) は render が待つ (gesture.js)
let dataTimer = 0;
// 保存データが変わったときの描き直しを 400ms まとめる (持ち上げ中・シート表示中は、終わるまで待つ)
window.nhDataChanged = () => {
  clearTimeout(dataTimer);
  dataTimer = setTimeout(() => {
    if ($('sheet').classList.contains('show')) { window.nhDataChanged(); return; } // 指の操作の途中は render (gesture.js の whenIdle) が待つ
    render();
  }, 400);
};
// 更新の確認の進み具合 (何サイト目 / 全何サイト) を表示する
window.nhProgress = (i, n) => { if (checking) $('checkProg').textContent = i + ' / ' + n; };
$('collect').onclick = collect;
// サイト (ノクターンなど) が分からない R18 の作品は、アプリが作品ページを読んで判別する。分かったら描き直す
window.nhSubsFilled = () => window.nhDataChanged();
// サイトが未設定の R18 作品 (narou18) を、アプリに判別させる (id の一覧を渡す)
(() => {
  const ids = load().readLater.filter((x) => x.site === 'narou18' && !x.sub).map((x) => x.id);
  if (ids.length && window.NHStore && NHStore.fillR18Subs) NHStore.fillR18Subs(JSON.stringify(ids));
})();
// ハーメルンの作品が R-18 かは、まだ調べていない作品 (r18 が未設定) を、小説情報のページで判別する (NSFW モード中は通信しない)
(() => {
  const ids = load().readLater.filter((x) => x.site === 'hameln' && x.r18 === undefined).map((x) => x.id);
  if (ids.length && window.NHStore && NHStore.fillHamelnR18) NHStore.fillHamelnR18(JSON.stringify(ids));
})();
// 起動時の確認などが、リストを開く前から進んでいたら、確認中の表示にして、いまの進み具合を出す
if (window.NHStore && NHStore.collecting && NHStore.collecting()) {
  nhCollecting(true);
  const p = NHStore.progressNow ? NHStore.progressNow() : '';
  if (p) $('checkProg').textContent = p;
}
