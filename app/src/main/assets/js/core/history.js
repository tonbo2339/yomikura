// Yomikura 共通基盤 (15): 閲覧履歴
window.NH.define('history', function (NH) {
  NH.need('store');
  NH.need('siteinfo');
  NH.need('list-model');
  NH.need('stats'); // NH.dayKey
  // ---- 閲覧履歴 ----
  // history: [{key, site, id, title, url, ep, at, appAt, siteAt, siteUrl, total, totalAt, status, r18, sub, epNo, epNoEp, pr, reads}] 新しい順。
  //   appAt  = アプリで最後に開いた時刻 (url / ep はそのときの話。短編・目次は ep = null)
  //   siteAt = 公式の閲覧履歴ページで最後に見かけた時刻 (siteUrl は公式の「続きから」)
  //   total / totalAt / status / r18 = 作品情報から (ui-work.js) / epNo = 何話目か (epNoEp = そのときの話) / pr = 読み具合 {y, done, ep} (ui-readpos.js。読むのは NH.historyPos)
  //   reads = 日ごとに読んだ話 (NH.noteEpisodeRead)
  // 公式の履歴はユーザーがそのページを開いたときだけ取り込む (こちらから取りに行かない)。
  NH.HISTORY_MAX = 300; // 保存する作品数の既定 (settings.historyMax。0 = 無制限)
  // 閲覧履歴を記録するか (設定 history が false でなければ true)
  NH.historyOn = (d) => NH.flag(d, 'history');
  // 1.0.x の不具合 (ログインしていない話ページで、なろうの作品名を「ログイン」と取った) で残った作品名を片付ける。
  // リストは ID を仮の名前に (開いたときに直る)、履歴はリストの名前か空 (「作品名不明」と出て、開いたときに直る) にする。直した数を返す
  NH.fixLoginTitles = function (d) {
    const bad = (x) => (x.site === 'narou' || x.site === 'narou18') && x.title === 'ログイン';
    let n = 0;
    (d.readLater || []).forEach((x) => { if (bad(x)) { x.title = x.id; n++; } });
    (d.history || []).forEach((e) => {
      if (!bad(e)) return;
      const it = NH.itemByKey(d, e.key);
      e.title = it && it.title !== it.id ? it.title : '';
      n++;
    });
    return n;
  };

  // 古い履歴を消す: 保存する日数 (settings.historyDays。0 = 無期限、既定) を過ぎたものと、保存する作品数 (settings.historyMax) を超えた分。
  // 日数は最後に開いた時刻 (アプリ at / 公式 siteAt の新しい方) で見る。戻り値: 消した数
  NH.pruneHistory = function (d) {
    if (!Array.isArray(d.history)) return 0;
    const st = d.settings || {};
    const max = st.historyMax == null ? NH.HISTORY_MAX : st.historyMax;
    const days = st.historyDays || 0;
    const before = d.history.length;
    if (days > 0) {
      const limit = Date.now() - days * NH.DAY_MS;
      d.history = d.history.filter((e) => Math.max(e.at || 0, e.siteAt || 0) >= limit);
    }
    if (max > 0 && d.history.length > max) d.history.length = max;
    return before - d.history.length;
  };

  // アプリで作品 / 話のページを開いた
  // 作品名がどこからも分からないときは記録しない (作品の URL のまま出るエラーや確認の途中のページで、作品を開いたことにしない)
  // short: 短編 (作品ページそのものが本文) なら、目次でなく話を開いたのと同じに扱う
  NH.recordVisit = function (w, title, url, short) {
    const key = NH.workKey(w);
    // R18 はサイトをリストの項目に書き足す (更新の取得で入った作品はブックマーク一覧からは分からず、開いて初めて分かる)
    const sub = w.site === 'narou18' ? NH.r18Sub() : '';
    const d = NH.load();
    const fixSub = !!sub && d.readLater.some((x) => x.key === key && x.sub !== sub);
    // 作品名の分からないまま入れた作品 (外から来た R18 のリンクなど。ID を仮の名前にしている) は、開いたときの作品名に直す
    const pageTitle = title;
    const fixTitle = !!pageTitle && d.readLater.some((x) => x.key === key && (!x.title || x.title === x.id));
    const h = d.history || [];
    const i = h.findIndex((x) => x.key === key);
    // 作品名: 引数 → 履歴 → リストの順に探す
    title = title || (i >= 0 && h[i].title) || (NH.findItem(d, w) || {}).title || '';
    const track = NH.historyOn(d) && !!title;
    if (!fixSub && !fixTitle && !track) return;
    NH.update((d) => {
      // リストの作品の掲載サイト・作品名を直す
      if (fixSub) d.readLater.forEach((x) => { if (x.key === key) x.sub = sub; });
      if (fixTitle) d.readLater.forEach((x) => { if (x.key === key && (!x.title || x.title === x.id)) x.title = pageTitle; });
      if (!track || !NH.historyOn(d)) return;
      const h = (d.history = d.history || []);
      const i = h.findIndex((x) => x.key === key);
      // 同じ作品は履歴の中から外して、先頭に入れ直す
      const e = i >= 0 ? h.splice(i, 1)[0] : { key, site: w.site, id: w.id };
      e.title = title;
      if (i >= 0 && e.url && w.episode == null && !short) { h.splice(i, 0, e); return; } // 目次を開いただけなら、読んだ時刻も順番も変えない
      if (w.episode != null || short || !e.url) {
        e.url = url; e.ep = w.episode != null ? String(w.episode) : null; // 目次を開いただけなら、読んだ話は残す
      }
      e.at = e.appAt = Date.now();
      if (sub) e.sub = sub;
      const listed = NH.itemByKey(d, key);
      if (listed && listed.r18 !== undefined) e.r18 = listed.r18; // ハーメルンの R-18 (リストで調べた結果)。NSFW モードで履歴から隠すため
      h.unshift(e);
      NH.pruneHistory(d);
    });
  };

  // ---- 日ごとに読んだ話の記録 (履歴の行に「今日 3〜5・7話」と出す)。history[].reads = {'2026-10-17': [3, 5, ...]} (話番号の昇順) ----
  NH.READ_LOG_DAYS = 30; // 何日前の日まで残すか
  // 日付の形 'YYYY-MM-DD' は NH.dayKey (stats.js。こちらより先に読み込まれる)
  // key の履歴に、その日読んだ話 n を足す。足したら true (履歴に無い作品・すでに足した話は false)。NH.update の fn の中で呼ぶ
  NH.noteEpisodeRead = (d, key, n, now = Date.now()) => {
    const h = (d.history || []).find((x) => x.key === key);
    if (!h || !n) return false;
    const reads = (h.reads = h.reads && typeof h.reads === 'object' && !Array.isArray(h.reads) ? h.reads : {});
    const k = NH.dayKey(now);
    const day = (reads[k] = Array.isArray(reads[k]) ? reads[k] : []); // 配列でない (手で直した・古いバックアップ) ときは作り直す (includes で落ちて、同じ NH.update の書き込みごと消えないように)
    if (day.includes(n)) return false;
    day.push(n);
    day.sort((a, b) => a - b);
    const limit = NH.dayKey(now - NH.READ_LOG_DAYS * NH.DAY_MS);
    Object.keys(reads).forEach((k) => { if (k < limit) delete reads[k]; }); // 日付の文字列は、そのまま大小で比べられる
    return true;
  };
  // 読書位置 (d.progress[key]) を書いたあと、履歴の行にも読み具合を写す。NH.update の fn の中で呼ぶ。
  // サイトの話ページ (ui-readpos.js) と保存した本文 (offline/reader.js) が共通で使う (どちらで読んでも、履歴の「途・未」と「今日 3〜5 話」が同じになるように)
  NH.noteHistoryPos = (d, key, now = Date.now()) => {
    const p = (d.progress || {})[key];
    if (!p) return;
    const hist = (d.history || []).find((x) => x.key === key);
    const ordinal = NH.epNumber(p); // カクヨムは目次から求めた番号 (no)
    if (hist) hist.pr = { y: Math.round(Math.max(0, p.y || 0) * 100) / 100, done: !!p.done, ep: p.ep, ...(p.done && p.next ? { next: p.next } : {}) }; // 読書位置が消えても (リストから外す・整理) 「途・未」を出せるよう、履歴にも読み具合を覚える
    if (hist && ordinal) { hist.epNo = ordinal; hist.epNoEp = p.ep; } // リストから外して読書位置が消えても、「さっき何話まで読んだか」が分かるように
    if (ordinal && ((p.y || 0) >= 0.1 || p.done)) NH.noteEpisodeRead(d, key, ordinal, now); // 読んだ話 (1 割まで読んだか、最後まで読んだ話) を、その日の記録に足す
  };
  // 話番号の並び (昇順) を「1〜3・5・7〜8」の形にする。まとまりが max 個を超えるときは、最後の max 個だけを「…・」付きで出す (1 話おきに読む人の行が数字で埋まらないように)
  NH.fmtEpisodes = (list, max = Infinity) => {
    const out = [];
    for (let i = 0; i < list.length;) {
      let j = i;
      while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
      out.push(j > i ? list[i] + '〜' + list[j] : String(list[i]));
      i = j + 1;
    }
    return (out.length > max ? '…・' : '') + out.slice(-max).join('・');
  };

  // 公式の閲覧履歴ページの内容 ([{id, title, url, total}] 新しい順) を突き合わせて取り込む。戻り値: 新しく増えた件数
  NH.importSiteHistory = function (site, items) {
    let added = 0;
    if (!NH.historyOn(NH.load())) return added;
    NH.update((d) => {
      added = 0; // NH.update がやり直したときのために、ここで数え直す
      const h = (d.history = d.history || []);
      const now = Date.now();
      items.forEach((u, idx) => {
        const key = site + ':' + u.id;
        let e = h.find((x) => x.key === key);
        if (!e) {
          e = { key, site, id: u.id, title: u.title };
          h.push(e);
          added++;
        }
        // 公式にしか無い作品 (別の端末で読んだものなど) は時刻が分からない。
        // at を負の値 (公式の並び順) にして、アプリで読んだ作品より後ろに並べる
        if (!e.appAt && !(e.at > 0)) e.at = -(idx + 1); // アプリで読んだ時刻 (at > 0) を持つものは消さない (古い版・バックアップの、appAt の無いもの)
        Object.assign(e, { siteAt: now, siteUrl: u.url, title: e.title || u.title });
        if (u.total) e.total = u.total;
      });
      h.sort((a, b) => b.at - a.at);
      NH.pruneHistory(d);
    });
    return added;
  };
});
