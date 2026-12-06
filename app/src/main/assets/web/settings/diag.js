// ---- 診断情報 (不具合の報告に貼る文。Kotlin の DiagBridge = NHDiag) ----
// 載せるのは版・端末・設定の要約・データの件数・直近のエラーだけ。外へは送らず、コピーするだけ
const DIAG = window.NHDiag || null;
// 診断情報の文を描く (取れなければ、この版では表示できない旨を出す)
function paintDiag() {
  $('diagText').textContent = DIAG ? DIAG.report() : '(このバージョンでは表示できません)';
  $('diagCopy').disabled = $('diagClear').disabled = !DIAG;
}
ON_SHOW.diag = paintDiag; // この画面を開いたとき、最新の中身にする
// コピーボタン: 診断情報をクリップボードへ
$('diagCopy').onclick = () => snack(DIAG && DIAG.copy() ? '診断情報をコピーしました' : 'コピーできませんでした');
// 記録の消去ボタン (確認してから消す)
$('diagClear').onclick = () => ask('エラー・警告の記録を削除します。', '削除', () => { DIAG.clearLog(); paintDiag(); snack('削除しました'); });
