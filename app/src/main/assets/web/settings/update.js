// ---- アプリの更新 ----
// 確認とダウンロードは Kotlin (Updater) がする。結果と進み具合は nhUpdate(JSON) で届く。
// 新しい版が見つかった結果 (latest / available) は 30 分だけ覚えておき、設定を開くたびに通信しない
const UPD_CACHE = 'nh-upd';
const CURRENT = (window.NHStore && NHStore.appVersion) ? NHStore.appVersion() : '';
const CAN_UPDATE = !!(window.NHStore && NHStore.checkUpdate);
const APP_NAME = (window.NH_EDITION || {}).appName || 'ヨミクラ'; // アプリ名 (版ごと。Kotlin の BuildConfig.APP_NAME)
// 更新に GitHub のログインが要る版か (非公開のリポジトリから取る版だけ)。要らない版は、ログインの表示を隠す
const NEEDS_LOGIN = !!(window.NHStore && NHStore.updateNeedsLogin && NHStore.updateNeedsLogin());
$('updLoginBox').hidden = !NEEDS_LOGIN;
// 更新を取る GitHub のリリースページ (Kotlin の Edition.UPDATE_REPO)。版の変更点・過去の版はここで見られる
const REPO_URL = (window.NH_EDITION || {}).updateRepo ? 'https://github.com/' + NH_EDITION.updateRepo + '/releases' : '';
$('updRepoBox').hidden = $('updRepoUrl').hidden = !REPO_URL;
$('updRepoUrl').textContent = REPO_URL;
// 「変更点・過去の版」: GitHub のリリースページを開く
$('updRepo').onclick = () => { openUrl(REPO_URL); };
// 確認の状態 (state など)。Kotlin からの結果で入れ替える
let upd = { state: 'idle' };
let avail = ''; // 入れられる新しい版 (あれば)
try {
  const c = JSON.parse(localStorage.getItem(UPD_CACHE) || 'null');
  if (c && c.v === CURRENT && Date.now() - c.at < 1800000) { upd = c.r; avail = c.r.state === 'available' ? c.r.latest : ''; }
} catch (e) { /* 覚えていない */ }
// アプリを開いたときの確認 (Kotlin の UpdateNotice) で、新しい版を見つけていたら、通信せずにカードを出す。入れるときは、Kotlin が APK の場所を探し直す
try {
  const pending = (window.NHStore && NHStore.pendingUpdate) ? NHStore.pendingUpdate() : '';
  if (!avail && pending) { avail = pending; upd = { state: 'available', latest: pending }; }
} catch (e) { /* 使わない */ }

// Kotlin からの確認・ダウンロードの結果 (JSON) を受け、覚えて画面を描く
window.nhUpdate = (json) => {
  upd = JSON.parse(json);
  if (upd.state === 'available') avail = upd.latest;
  else if (upd.state === 'latest') avail = '';
  if (upd.state === 'available' || upd.state === 'latest') {
    try { localStorage.setItem(UPD_CACHE, JSON.stringify({ at: Date.now(), v: CURRENT, r: upd })); } catch (e) { /* 覚えない */ }
  }
  paintUpdate();
};
// この版の変更点 (Kotlin の ReleaseNotes が読んだ形 [{k: h | li | p, s: [[文字, 太字か]]}])。アプリを更新した直後に 1 回だけ出すものと同じ文
(function paintReleaseNotes() {
  let blocks = [];
  try { blocks = JSON.parse((window.NHStore && NHStore.releaseNotes && NHStore.releaseNotes()) || '[]'); } catch (e) { /* 出さない */ }
  if (!Array.isArray(blocks) || !blocks.length) return;
  $('u-notesLabel').textContent = 'バージョン ' + CURRENT + ' の変更点';
  const box = $('u-notes');
  let list = null; // 続く箇条書きは 1 つの <ul> にまとめる
  blocks.forEach((b) => {
    const line = el(b.k === 'h' ? 'h4' : b.k === 'li' ? 'li' : 'p');
    (b.s || []).forEach(([t, bold]) => line.appendChild(bold ? el('b', '', t) : document.createTextNode(t)));
    if (b.k === 'li') {
      if (!list) { list = el('ul'); box.appendChild(list); }
      list.appendChild(line);
    } else {
      list = null;
      box.appendChild(line);
    }
  });
  $('u-notesBox').hidden = false;
})();
// インストールの画面を開いたまま「キャンセル」で戻ると、installing のままボタンが隠れて固まる。戻ってきたら入れ直せる状態に戻す
// (更新が済めばアプリごと入れ替わるので、戻ってくるのはキャンセルしたとき)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && upd.state === 'installing') {
    upd = { state: avail ? 'available' : 'idle', latest: avail };
    paintUpdate();
  }
});
// 更新を確認する (確認は Kotlin に頼み、画面は「確認しています」にする)
function checkUpdate() {
  if (!CAN_UPDATE) return;
  upd = { state: 'checking' };
  paintUpdate();
  NHStore.checkUpdate();
}
// 更新の画面を描く (状態に合わせた文・ボタン・ダウンロードの進み具合)
function paintUpdate() {
  const busy = upd.state === 'checking' || upd.state === 'progress' || upd.state === 'installing';
  // 状態ごとの文 (知らせ) を選ぶ
  const text = {
    idle: '', checking: '確認しています…', latest: '最新のバージョンです',
    available: '新しいバージョン ' + (upd.latest || '') + ' があります',
    login: 'GitHub にログインすると、更新を確認できます',
    error: upd.message || '確認できませんでした',
    progress: 'ダウンロードしています… ' + (upd.pct || 0) + '%',
    installing: 'インストール画面で「更新」を押してください',
    permission: '「このアプリからのインストール」を許可してから、もう一度押してください',
  }[upd.state] || '';
  const st = $('u-status');
  st.textContent = CAN_UPDATE ? text : 'このバージョンでは更新を確認できません';
  st.className = 'status' + (upd.state === 'latest' || upd.state === 'available' ? ' good' : upd.state === 'error' || upd.state === 'login' ? ' bad' : '');
  $('u-current').textContent = CURRENT;
  $('u-latest').textContent = avail || (upd.state === 'latest' ? (upd.latest || CURRENT) : '—'); // latest は GitHub 側の最新の番号 (今の版とは限らない)
  $('u-progress').hidden = upd.state !== 'progress';
  $('u-bar').style.width = (upd.pct || 0) + '%';
  $('updInstall').hidden = !avail || busy;
  $('updInstall').textContent = 'バージョン ' + avail + ' をダウンロードしてインストール';
  $('updCheck').disabled = busy || !CAN_UPDATE;
  $('updLoginTop').hidden = !(NEEDS_LOGIN && upd.state === 'login'); // 確認が「ログインが必要」と返ったときだけ、ここからもログインできる
  if (typeof paintGithub === 'function') paintGithub(); // 下のログインの表示も、確認の結果に合わせる
  $('updateCard').hidden = !avail;
  if (avail && window.NHStore && NHStore.updateSeen) NHStore.updateSeen(avail); // 見せたので、⋮ / 歯車の点は消える
  $('updateCardText').textContent = 'バージョン ' + avail + ' があります';
}
