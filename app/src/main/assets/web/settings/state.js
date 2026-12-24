// サイトの表 (SITES / RANK_SITES / ACCOUNTS / COLLECT_SITES / TAB_COLOR_DEFAULT) は app.js
const { load, SITE_DEFAULT } = NH; // 保存データの読み書きは core/store.js と共通 (書くときは NH.update)
const DEFAULTS = { theme: 'auto', barPos: 'top', barHidden: 'line', font: 'site', readBg: 'site', size: 100, lh: 0, start: 'list', startSite: 'narou', externalLinks: 'browser', autoCheck: true, autoCheckHours: 3, listArrows: true, listSwipe: true, dimRead: true, historyMax: 300, historyDays: 0, sites: Object.assign({}, SITE_DEFAULT) };
const R18_MODES = [['menu', '「なろう」を素早く 2 回タップ'], ['tabs', 'タブバーにタブとして表示']];
const START = [['ranking', 'ランキング'], ['top', 'サイトのトップ'], ['list', 'リスト'], ['last', '最後に開いていたページ']];
const DENSITIES = [['compact', '小さめ'], ['standard', '標準'], ['large', '大きめ']];
const LINK_MODES = [['browser', '端末のブラウザで開く'], ['app', 'ヨミクラの中で開く']];
const BAR_HIDDEN = [['line', '細い棒'], ['button', '小さなボタン']];
const BAR_BUTTON_COLORS = [['gray', 'グレー'], ['green', '緑'], ['blue', '青'], ['orange', 'オレンジ'], ['pink', 'ピンク'], ['custom', '自由']];
const CUTOUTS = [['ignore', '上まで広げる'], ['avoid', '避ける']];
const CLOCK_SIDES = [['start', '左'], ['end', '右']];
const BAR_BUTTON_SHAPES = [['circle', '丸'], ['plain', 'マークだけ']];
const BAR_BUTTON_ALPHAS = [[30, '薄い'], [50, 'やや薄い'], [70, '標準'], [100, '濃い']];
const BAR_BUTTON_ICONS = [['more', '⋮'], ['dot', '・'], ['settings', '歯車'], ['book', '本'], ['arrow', '矢印']];
const BAR_POSITIONS = NH.BAR_POSITIONS; // タブバーの置き場所 (core/store.js。チュートリアルと共通)
const RAIL_HEIGHTS = [['auto', '自動'], ['compact', 'ボタンの分だけ'], ['full', '画面いっぱい']];
const BAR_CARD_ALPHAS = [[70, '透ける'], [85, 'やや透ける'], [95, '標準'], [100, '透けない']];
const THEMES = [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']];
// 選択肢 [[値, 表示名], ...] に無い値 (未設定・壊れたバックアップ) は、既定値として表示する (アプリは既定値で動くので、どれも選ばれていない見た目にしない)
const knownOr = (list, v, def) => (list.some(([k]) => k === v) ? v : def);
const FONT_NAMES = NH_TEXTLOOK.FONTS; // 話ページの TT と共通 (site/readbg.js)
const HOURS = [1, 3, 6, 12];
const FAV_POS_OPTIONS = [[30, '30 作品'], [50, '50 作品'], [100, '100 作品'], [200, '200 作品'], [500, '500 作品'], [0, '無制限']];
const HISTORY_MAX = [[100, '100 作品'], [300, '300 作品'], [1000, '1000 作品'], [0, '無制限']];
const HISTORY_DAYS = [[30, '30 日'], [90, '90 日'], [180, '半年'], [365, '1 年'], [0, '無期限']];
// アイコンの選択肢のキー (並びは Kotlin の LauncherIcon.ICONS と同じ。名前は付けず、画像 icons/<キー>.svg だけを並べる)
const LAUNCHER = ['paper', 'green', 'ocean', 'purple', 'sakura', 'aigold', 'yuyake', 'matcha', 'night', 'dusk', 'wood', 'sea'];
const TITLES = { names: '', bg: '定期確認と通知', bar: 'タブバー', history: '閲覧履歴', accounts: 'ログイン', data: '初期化と削除', snapshots: '復元ポイント', diag: '診断情報', privacy: 'プライバシー', licenses: 'オープンソースライセンス', stats: '読書の統計', reading: 'ページ操作・読み上げ', export: 'ファイルにバックアップ', start: '起動時の画面', links: 'リンクの開き方', offlineset: 'オフライン保存の設定', update: 'アプリのアップデート', auto: '作品の更新確認', list: 'リスト', card: 'カードの見た目', accent: 'アプリの色', fold: '感想・おすすめ欄の開閉', text: '本文の見た目', icon: 'アプリのアイコン', sites: '表示するサイト', mute: 'ミュート・ブロック・既読', ranking: 'ランキングの行き先', 'rank-narou': 'なろう', 'rank-hameln': 'ハーメルン', 'rank-kakuyomu': 'カクヨム', 'rank-noc': 'ノクターン', 'rank-mnlt': 'ムーンライト', 'rank-mid': 'ミッドナイト' };
const MUTE_MODES = [['hide', '隠す'], ['dim', '薄く表示']];

const CHEV = '<svg class="chev" viewBox="0 0 8 13"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const BACK = '<svg viewBox="0 0 12 20"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// 設定の作業用の写し (保存データに無い項目は既定値で補う)。画面の操作はこの S を変えて commit する
let S = Object.assign({}, DEFAULTS, load().settings);
S.sites = Object.assign({}, SITE_DEFAULT, S.sites);
S.size = Number(S.size) || DEFAULTS.size; // 文字の大きさは数にそろえる (バックアップの "120" のような文字だと、＋で "120" + 5 とつながり、最大まで飛んだ)
// 行間: 0 = 標準、それ以外は 1.2〜3.0。以前の版が保存した 0.1〜1.1 などは標準に戻す (サイトの文字が潰れるため)
if (S.lh && !(S.lh >= 1.2 && S.lh <= 3)) {
  S.lh = S.lh > 3 ? 3 : 0;
  NH.update((d) => { if (d.settings) d.settings.lh = S.lh; });
}
// ランキングの行き先と連載状態の絞り込みは、アプリ (メニュー) やサイト上の画面からも書き換わるので S には持たず、毎回保存データを読み書きする。
// アイコンの「後で」の予約 (launcherIconPending) も、この画面を開いている間にアプリが書くので同じ (S から書き戻すと、予約が消える)
// 小さなボタンの縦の位置 (barButtonPos) も、ボタンをなぞるとアプリが書く
// 見たヒント (hintsSeen) も、画面の中の「わかった」(app.js の showHint) が書く。S に持つと、次の設定変更で古い値に戻り、同じヒントがまた出る
// ガイドの進み具合 (guide) も、サイトのページ・リストで操作するたびに guide-bar.js が書く
// 左右のタブバーを畳んだか (railCollapsed) も、バーの矢印でアプリ (TopBar.kt) が書く
// リストの並べ替え (listSort) も、この画面を開いている間に、ほかの画面・裏の処理が書くことがある (S に持つと、次の設定変更で前の並べ替えに戻る)
const LIVE_KEYS = ['rankings', 'statusFilter', 'launcherIconPending', 'barButtonPos', 'hintsSeen', 'guide', 'railCollapsed', 'listSort'];
LIVE_KEYS.forEach((k) => delete S[k]);
// 表示するサイト = 選んでいて、成人向けのサイトは使えるとき (18 歳以上で NSFW モードがオフ) だけ。上部バー・起動ページ・更新の確認と同じ判断 (Kotlin の siteOn)。
// 選んだ値 (S.sites) は、NSFW モードをオンにしても消さない (オフに戻したら、また表示される)
const siteOn = (k) => !!S.sites[k] && (!NH.R18_SITES.includes(k) || r18Usable());
// 選択肢の一覧 [[値, 表示名], ...] から、値に対応する表示名を返す
const nameOf = (list, v) => (list.find(([k]) => k === v) || [, ''])[1];

// 保存。commit() はすぐ保存して描き直す。commitSoon() は入力中 (スライダー・文字) の連続した変更用で、画面はすぐ直し、保存は 150ms まとめる (閉じる前に必ず保存)
let commitTimer = 0;
// 設定を保存データへ書く (予約中の保存は取り消す)
function writeSettings() {
  clearTimeout(commitTimer); commitTimer = 0;
  NH.update((d) => {
    // アプリが書く項目 (LIVE_KEYS) は、保存データの値を残す (S で上書きしない)
    const live = {};
    LIVE_KEYS.forEach((k) => { if (d.settings && d.settings[k] !== undefined) live[k] = d.settings[k]; });
    d.settings = Object.assign({}, S, live);
  });
  // 保存データが読めないときは NH.update が書かない (中身を消さないため)。黙って戻らないよう、変えられなかったことを知らせる
  if (NH.unreadable) snack('保存データを読み込めないため、設定を保存できませんでした。「復元ポイント」か「バックアップから復元」で戻せます');
  else if (NH.updateGaveUp) snack('設定を保存できませんでした。もう一度お試しください'); // 書き込みを断られ続けた (ほかが書き続けている)
}
// 保存してから画面を描く (heavy が true なら、重い値も読み直す)
function commit(heavy) { writeSettings(); paint(heavy === true); } // heavy = トップの重い値 (オフラインの数・ログイン) も読み直す
function commitSoon() {
  paint();
  clearTimeout(commitTimer);
  commitTimer = setTimeout(writeSettings, 150);
}
// 予約中の保存があれば、すぐ書く (画面を閉じる・離れるとき)
const flushCommit = () => { if (commitTimer) writeSettings(); };
window.addEventListener('pagehide', flushCommit);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushCommit(); });
