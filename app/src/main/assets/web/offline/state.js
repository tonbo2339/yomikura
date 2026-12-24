// offline.html: 画面の状態 (開く作品・読む元)・戻る・エラー・設定の読み書き
// オフライン保存した作品を、一覧 → 目次 → 本文の順に開く画面。
// ?w=<site:id> で作品の目次、?w=...&ep=<話> で本文。保存と削除は端末の内部ストレージ (OfflineStore)。
// ?src=<EXT.srcName> なら、端末ではなく外の作品を読む (版ごとに足される機能。EXT の登録は、その版が差し込む JS)。
const { load } = NH;
const q = new URLSearchParams(location.search);
const wkey = q.get('w');
const root = $('app');
// 時刻 t を「M/D」の短い日付の文字にする
const date = (t) => new Date(t).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
// 指定の URL へ移る (履歴に残さず、このページを置き換える)
const go = (url) => location.replace(url);
// 一覧へ移ってからお知らせを出す (移るとお知らせが消えるので、控えて移った先で出す)
const goWithFlash = (url, text) => { flashNext(text); go(url); };
// 版ごとに足される機能の差し込み口。登録が無い版は、端末の作品だけ
//   srcName = ?src= がこの値なら外の作品を読む / source = その読み元 {meta, episode} / srcLabel = 保存先の名前 (「N 話を○○に保存」)
//   rowButtons(w) = 一覧の端末の作品の行に足すボタン / section() = 一覧の下に足す欄 (無ければ null)
//   tocButtons(site, id, title) = 端末の作品の目次に足すボタン / remoteTocButtons = 外の作品の目次のボタン / onOpen() = 開いたときの処理
const EXT = { srcName: '', source: null, srcLabel: '', rowButtons: () => [], section: () => null, tocButtons: () => [], remoteTocButtons: () => [], onOpen: () => {} };
const SRC = EXT.srcName && q.get('src') === EXT.srcName ? EXT.srcName : '';
// 読む元。どちらも Promise を返す
const source = SRC && EXT.source ? EXT.source
  : { meta: async (site, id) => NH.off.meta(site, id), episode: async (site, id, ep) => NH.off.episode(site, id, ep) };
// 作品 (w)・話 (ep)・読む元 (src) から offline.html の URL を作る
const here = (w, ep, src = SRC) => NH.savedUrl(w, ep) + (src ? '&src=' + src : '');
// 履歴の 1 つ下にある画面 (?up=)。'lib' = 作品の一覧、'toc' = この作品の目次、'' = そのほか (リストから開いたなど)。
// 画面の中の「目次」「‹ オフライン」は、行き先が 1 つ下にあれば、開き直さずに戻る (開き直すと同じ画面が 2 つ並び、端末の「戻る」で同じ画面がもう一度出る)
const UP = ['lib', 'toc'].includes(q.get('up')) ? q.get('up') : '';
// 戻る先が本当にあるか (表示が落ちて開き直したときは、同じ URL でも履歴が無い)
const canGoUp = (up) => UP === up && history.length > 1;
const withUp = (url, up) => (up ? url + '&up=' + up : url);
// 作品の一覧へ
const toLibrary = () => (canGoUp('lib') ? history.back() : go('offline.html'));
// 本文から、この作品の目次へ (一覧から本文を直接開いたときは、目次に置き換えても 1 つ下は一覧のまま)
const toToc = (w) => (canGoUp('toc') ? history.back() : go(withUp(here(w), UP)));

// 目次のスクロール位置: 本文へ移る前に控え、本文から目次へ戻って作り直すとき (戻る・本文の「目次」ボタン) に 1 回だけ戻す。
// 一覧から目次を開くときは控えを捨てて、先頭から表示する (古い控えで途中から始まらないように)
const LIB_Y = '#library'; // 作品の一覧の位置は、目次と同じ仕組みで控える (w の代わりにこの名前)
// 目次のスクロール位置を控えておく sessionStorage のキー名を作る
const tocYKey = (w) => 'nh-toc-y:' + w;
// 目次のスクロール位置を控える (保存できない環境では何もしない)
function rememberTocY(w) { try { sessionStorage.setItem(tocYKey(w), String(Math.round(window.scrollY))); } catch (e) { /* 保存できなくても動く */ } }
// 控えた位置を 1 回だけ取り出して消す (無ければ 0)
function takeTocY(w) {
  try {
    const v = Number(sessionStorage.getItem(tocYKey(w))) || 0;
    sessionStorage.removeItem(tocYKey(w));
    return v;
  } catch (e) { return 0; }
}
// 控えた目次の位置を消す
function forgetTocY(w) { try { sessionStorage.removeItem(tocYKey(w)); } catch (e) { /* 無視 */ } }

// 上の帯の「‹ オフライン」(一覧へ戻る)
function backNav() {
  const nav = el('div', 'topnav');
  const bk = el('button'); bk.innerHTML = svg('back') + '<span>オフライン</span>'; bk.onclick = toLibrary;
  nav.appendChild(bk);
  return nav;
}
// 読めなかったとき (外の作品につながらないなど)
function showError(text) {
  root.innerHTML = '';
  const e = el('div', 'empty'); e.append(el('h2', '', '開けませんでした'), el('p', '', text));
  root.append(backNav(), e);
}
// 保存データの設定の写しを返す (無ければ空のオブジェクト)
const settings = () => load().settings || {};
const setSetting = NH.setSetting;

// ---- 確認シート (削除など): ask(見出し, 実行の名前, 実行, 説明) と closeConfirm() は app.js ----
