// list.html: 開いたときの初期化 (ジャンルの候補・古い作品の片付け・最初の描画)

// ジャンルの候補 (既定 + これまで使ったもの)
(() => {
  const dl = $('tagList');
  const d = load();
  // NSFW モードで隠れている作品のジャンルは候補に出さない
  [...new Set([...PRESET_TAGS, ...d.readLater.filter((x) => !NH.nsfwHides(d, x)).flatMap(NH.tagsOf)])].forEach((t) => { const o = el('option'); o.value = t; dl.appendChild(o); });
})();
// 開いたときに、見えないデータ (読書位置・履歴) を片付ける
(() => {
  NH.update((d) => { NH.pruneProgress(d); NH.pruneHistory(d); NH.fixLoginTitles(d); });
  render();
  if (NH.unreadable) snack('保存データを読み込めませんでした。上書きで消えないよう、保存を止めています。設定 → バックアップの「読み込む」から復元できます');
  // 版ごとに足される、開いたときの処理 (差し込み口。<!--#include--> は AppAssets の expandIncludes が展開する)
})();
