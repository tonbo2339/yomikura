// Yomikura 共通基盤 (12): サイトからの取得のマナー (間をあける・止められたら休む)
window.NH.define('fetch', function (NH) {
  NH.need('store');
  // ---- 取得のマナー (アクセスしすぎで Bot 扱いされないように) ----
  //  - 1ページ目は今開いているページをそのまま使い、同じページを取り直さない
  //  - 2ページ目以降は 1.5〜3 秒あけて取る
  //  - Cloudflare の確認画面 / 403 / 429 / 503 が返ったら、それ以上は取りに行かずに止める (NH.CHALLENGE)
  NH.CHALLENGE = 'challenge';
  // 指定のミリ秒だけ待つ
  NH.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // サイトへのアクセスのマナー: 続けて取りに行くときは、1 件ごとに 1.5〜3 秒あける (Kotlin の Politeness と同じ値。これより短くしない)
  NH.POLITE_MS = { min: 1500, jitter: 1500 };
  // 1 件ごとに待つミリ秒を決める (random は 0〜1 の乱数。ずらして一定のリズムに見えないようにする)
  NH.pauseMs = (random = Math.random()) => NH.POLITE_MS.min + (Number.isFinite(random) ? Math.min(Math.max(random, 0), 0.999999) : 0) * NH.POLITE_MS.jitter;
  // 1 件ごとの待ちを入れる
  NH.pause = () => NH.sleep(NH.pauseMs());
  // 確認画面 (Cloudflare) と、R18 の年齢確認 (なろうの「年齢確認」・ハーメルンの「R18閲覧確認ページ」。2026-10-27 に実機で確認したタイトル) は、
  // どちらも人が通す画面。巡回は止まって、アプリが画面に出して通してもらう (年齢確認はアプリが自動では押さない)
  NH.isChallenge = (doc) => /Just a moment|しばらくお待ちください|^年齢確認$|^R18閲覧確認ページ$/.test((doc && doc.title) || '');
  // URL を取って HTML の文書にする。止められた (403 / 429 / 503 や確認画面) ときは NH.CHALLENGE の Error、
  // それ以外の 4xx / 5xx は Error('http 状態')。どちらも呼び出し側の catch で扱う (HTML を返して「ログインしていない」と誤判定しない)
  NH.fetchDoc = async function (href) {
    const res = await fetch(href, { credentials: 'include' });
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    if ([403, 429, 503].includes(res.status) || NH.isChallenge(doc)) throw new Error(NH.CHALLENGE);
    if (!res.ok) throw new Error('http ' + res.status);
    return doc;
  };
  // 更新の確認 (しおり・ブックマーク・アンテナ) で 1 回に取る一覧のページ数の上限。超えたら truncated にして、今回見ていない作品をリストから外さない
  NH.COLLECT_MAX_PAGES = 10;
  // 一覧の 1 ページを文書にする (pageIndex 0 で今のページと同じ URL なら、取り直さずに今の文書を使う)
  NH.fetchListDoc = async function (url, pageIndex) {
    const u = new URL(url, location.href);
    if (pageIndex === 0 && u.origin === location.origin && u.pathname === location.pathname && u.search === location.search) {
      if (NH.isChallenge(document)) throw new Error(NH.CHALLENGE);
      return document;
    }
    if (pageIndex > 0) await NH.pause();
    return NH.fetchDoc(u.href);
  };

  // 止められたサイトは一定時間おやすみする (自動チェックは 60 分、手動の更新は 10 分)
  NH.restMinutes = (auto) => (auto ? 60 : 10);
  // そのサイトがまだ休み中か (止められた時刻から、休みの分数がたっていなければ true)
  NH.isResting = (d, id, auto) => {
    const at = (d.rest || {})[id];
    return !!at && Date.now() - at < NH.restMinutes(auto) * 60000;
  };
  // 止められた時刻を記録して、そのサイトを休ませる
  NH.markRest = (id) => NH.update((d) => { d.rest = d.rest || {}; d.rest[id] = Date.now(); });
});
