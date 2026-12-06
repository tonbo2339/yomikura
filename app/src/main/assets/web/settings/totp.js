// ---- ログイン: なろうの認証アプリの鍵 (NHTotp) ----
// 鍵そのものは画面に出さない・読まない。登録は、なろうの認証アプリの設定画面から (login-totp.js)。ここは状況の表示と削除だけ。
const CAN_TOTP = !!(window.NHTotp && NHTotp.has);
// 鍵の登録状況を画面に出す (鍵そのものは読まない)
function paintTotp() {
  $('totpGroup').hidden = $('totpHint').hidden = !CAN_TOTP;
  if (!CAN_TOTP) return;
  const on = NHTotp.has('');
  $('totpState').textContent = on ? '登録済み' : '未登録';
  $('totpClear').hidden = !on;
}
// 鍵の削除ボタン: 確認してから削除し、画面を直す
$('totpClear').onclick = () => ask('登録した認証アプリの鍵を、この端末から削除します。なろうの設定は変わりません。今後のログインでは、認証コードを手で入力します。', '鍵を削除', () => {
  if (CAN_TOTP && NHTotp.clear()) { snack('鍵を削除しました'); paintTotp(); }
});
paintTotp();
