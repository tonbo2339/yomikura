// list.html: オフライン保存した作品への入り口 (上部のアイコン・通信が無いときの帯) と、カードの保存済みのアイコン
// 保存した作品の一覧 (NH.off.list) は、作品ごとに容量も数えるので、描き直しのたびには読まない。
// ページを開いたとき・ほかの画面から戻ったとき (pageshow)・アプリに戻ったとき (visibilitychange) だけ読み直す
let savedWorks = null; // 話が 1 つ以上ある、保存した作品の並び (null = まだ読んでいない)
let savedKeys = new Set(); // その key ('site:id') の集合
// 保存した作品の並びを返す (読んでいなければ読む)。話が 1 つも無い (保存が途中で止まった) 作品は数えない
function savedList() {
  if (!savedWorks) {
    savedWorks = NH.off.available() ? NH.off.list().filter((w) => w.epCount > 0) : [];
    savedKeys = new Set(savedWorks.map(NH.workKey));
  }
  return savedWorks;
}
// その作品が保存してあるか (カードのアイコン)
const isSaved = (key) => (savedList(), savedKeys.has(key));
// 上部のアイコンと、通信が無いときの帯を、保存した作品の数と通信の状態に合わせる。
// 数は NSFW モードで隠す作品を除く (「オフライン」の画面の一覧と同じ)
function paintSaved(d) {
  const n = NH.savedVisible(d, savedList()).length;
  $('savedEntry').hidden = !n;
  const band = $('offlineBand');
  band.hidden = !n || navigator.onLine !== false;
  $('offlineBandN').textContent = String(n);
}
// 保存した作品を読み直し、増減していたら描き直す (カードのアイコン・上部のアイコン・帯)
function refreshSaved() {
  const before = [...savedKeys].join();
  savedWorks = null;
  if ([...(savedList(), savedKeys)].join() !== before) render();
}
$('savedEntry').innerHTML = svg('offline');
$('offlineBand').querySelector('.go').innerHTML = svg('next'); // 帯の右端の矢印 (文字の「›」は行の下へずれるので、アイコンにする)
// 通信が切れた・戻ったときは、帯だけ出し入れする (カードを押したときの開く先は、押したときの通信の状態で決まる)
window.addEventListener('online', () => paintSaved(load()));
window.addEventListener('offline', () => paintSaved(load()));
// 「オフライン」の画面で削除してから戻ったとき (ページが前の状態のまま戻るとき) と、裏で保存が進んだあとアプリに戻ったとき
window.addEventListener('pageshow', (e) => { if (e.persisted) refreshSaved(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshSaved(); });
