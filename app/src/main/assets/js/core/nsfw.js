// Yomikura 共通基盤 (4): NSFW モード (R18 を隠す・アクセスしない)
window.NH.define('nsfw', function (NH) {
  // NSFW モード (settings.nsfw): オンの間は、R18 のサイトへ一切アクセスせず (Kotlin 側で遮断)、リスト・履歴・ランキングにも R18 の作品を出さない。
  // R18 の作品 = narou18 の作品、または r18 の印のある作品 (ハーメルンの R-18 タグ)。履歴は同じキーのリストの作品の印も見る
  // 設定に無いときの既定は版で決まる (window.NH_EDITION.r18OptIn。Kotlin の NHData.nsfwOn と同じ)
  NH.R18_OPT_IN = !!(window.NH_EDITION || {}).r18OptIn;

  // NSFW モードがオンか (設定が未設定なら版の既定 R18_OPT_IN)
  // 本物の true / false だけを読む (文字列の "false" などは既定値)。Kotlin の NHData.nsfwOn と同じ読み方にする
  // (違うと、画面ではオンに見えるのに、アプリの通信の遮断はオフになる。セキュリティ監査 2026-12-13)
  NH.nsfwOn = (d) => { const v = d && d.settings && d.settings.nsfw; return typeof v === 'boolean' ? v : NH.R18_OPT_IN; };
  // 作品が R18 か (narou18 のサイト・r18 の印・同じキーのリストの作品の印のどれか)
  NH.isR18Item = (d, it) => it.site === 'narou18' || !!it.r18 || !!((d.readLater || []).find((x) => x.key === it.key) || {}).r18;
  // NSFW モードがオンのとき、その作品を隠すか (R18 の作品なら true)
  NH.nsfwHides = (d, it) => NH.nsfwOn(d) && NH.isR18Item(d, it);
  // 同じことを、作品のキーだけで調べる (統計・ブロック・保存した作品など、r18 の印を持たない記録用。印は、リスト・履歴・お気に入りの記録から取る)
  NH.nsfwHidesKey = (d, key) => NH.nsfwOn(d) && [{ key, ...NH.splitKey(key) }, ...(d.history || []), ...(d.favorites || [])].some((x) => x.key === key && NH.isR18Item(d, x));
  // 保存した作品の並び works (NH.off.list など。{site, id}。key も r18 の印も無い) から、NSFW モードで隠す作品を除く。
  // 保存した作品を並べる・数える所は、必ずここを通す (そのまま nsfwHides に渡すと、サイト名で分からないハーメルンの R18 が出てしまう)
  NH.savedVisible = (d, works) => works.filter((w) => !NH.nsfwHidesKey(d, NH.workKey(w)));
});
