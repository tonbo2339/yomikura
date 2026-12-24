// Yomikura 共通基盤 (2): 保存データ (読み込み・書き込み・整える・読書位置の整理)
window.NH.define('store', function (NH, T) { // T = 保存データの窓口に添える合言葉
  // ---- データ保存 ----
  // サイトごとに origin が違うので、localStorage ではなく Kotlin 側 (NHStore) に置く。
  // アプリ内ページ (リスト / 設定) もこのファイルを読み込んで同じ関数を使う。
  // データ形式:
  //   settings.menuItems: {項目: true/false}  ⋮ メニューに表示する項目 (項目と初期値は Kotlin の MenuItems。未設定は初期値。診断だけ初期値オフ)
  //   readLater: [{key, site, id, url, title, addedAt, kind('update'|'later'), unread, lastEp, total, totalAt, totalTry, r18, urlAt, memo, tag, sub, status}]  (total = 全話数、作品ページを開いたときに覚える。totalAt は覚えた時刻、totalTry は全話数を読みにいった時刻 = 読めなかったときも 1 日は読み直さない)
  //              status: 連載状態 serial | complete | short (分かったときだけ。ランキング・検索の一覧と作品ページから。リストの絞り込み用)
  //              cat: なろうのブックマークのカテゴリ番号 (更新の確認で取り込んだ作品。カテゴリを絞って確認したとき、ほかのカテゴリの作品をリストから外さないため)
  //              manualKind: 手で「未読の更新」へ移した作品 (更新の確認で、サイトの一覧に無くてもリストから外さない。サイトの一覧に出たら外す)
  //              sub: R18 (site narou18) のサイト noc | mnlt | mid (NH.r18Sub。分かったときだけ。history とオフラインの meta にも)
  //   logins:    {narou, hameln, kakuyomu: bool}   各サイトのログインの印 (Cookie) の有無。Kotlin が写す (NH.collectActive)
  //   progress:  {key: {url, ep, no, y, done, next, at}}   話ごとの読書位置。no = 何話目か (カクヨムなど話 ID が連番でないサイトだけ。目次の並びから数える。NH.epNumber)
  //   settings:  {theme, font, readBg, size, lh, vertical, offlineWifiOnly, dimRead, start, startSite, autoCheck, autoCheckHours, sites:{...}, history, rankings:{site:{url,label,spec|custom}}, statusFilter,
  //               historyMax (履歴に残す作品数。未設定は 300、0 = 無制限) / historyDays (履歴に残す日数。未設定・0 = 無期限),
  //               bgCheck (裏での確認、BgCheck.kt), bookmarkCats:{narou|narou18: [カテゴリ番号]}, r18Mode, siteNames, siteColors, tabsOneRow, tabsTinted,
  //               uiSize (アプリ内ページの操作部分の大きさ。compact | standard | large。未設定は standard),
  //               offlineAutoUpdate (保存済みの作品に新しい話が出たら、更新の確認のあとに自動で保存する。Wi-Fi のときだけ。未設定はオフ。Kotlin の OfflineAutoUpdate),
  //               externalLinks (対応サイト以外のリンク = 広告など をタップしたとき: browser = 端末のブラウザで開く / app = アプリの中で開く。未設定は browser。Kotlin の AppSettings.externalLinksInBrowser),
  //               hideBarOnScroll (サイトのページを下へスクロールすると上部バーを隠す。未設定は true),
  //               showReload (上部バーの再読み込みボタン) / showLoadBar (読み込みの進み具合の線) / menuShare (旧。⋮ メニューの共有・URL コピー・ほかのブラウザをまとめて外す。いまは menuItems が未設定のときだけ見る) / listCard (リストのカードの見た目 a〜e。既定 a。card-view.js) / heroResume (リストの上のカードを「さっきまで読んでいた作品」にする) / foldComments (話ページの下の感想・レビューの欄を畳む) / foldRecommend (おすすめ作品の欄を畳む) / foldLinks (作者マイページ・共有などのリンクを畳む) / foldReactions (ポイント・顔文字の応援を畳む) / foldRemember (畳んだ欄の開き具合をサイトごとに覚える。覚えた分は foldOpen = {サイト: {欄: true}}) = いずれも未設定は true,
  //               collectSites:{narou|narou18|hameln|kakuyomu: false} (更新を確認しないサイト。未設定は確認する),
  //               tabOrder:[サイトのキー] (上部バーのタブの並び。設定画面の ▲▼),
  //               adult (18 歳以上か。初回の画面で聞く。false なら R18 のサイトは sites でもオフにしてあり、選ぶ欄も出さない。未設定は true 扱い),
  //               nsfw (NSFW モード。オンなら R18 のサイトへ一切アクセスせず、リスト・履歴・ランキングにも R18 を出さない。未設定は false)}
  //   readSeq:{keys: [作品のキー], at} (リストで絞り込み・検索中に作品を開いたときの並び。読み終えたあとの次の作品に使う。絞り込みなしで開いたら null)
  //   favorites: [{key, site, id, url, title, addedAt, status, sub, r18}]  お気に入り (★)。新しい順。作品の数に上限は無い。core/favorites.js。settings.favoritePosMax = 読んだ場所を守る作品の数 (未設定 100、0 = 無制限)
  //   history, mute, rest:{site: 止められた時刻}, lastCollect, lastCollectFg (アプリの画面で確認した時刻), collectStartAt (確認を始めた時刻。Kotlin の CollectCooldown), collectLog:{site: {n, added, fresh} | {err}},
  //   bookmarkCatInfo:{narou|narou18: [{id, name, n}]} (ブックマークのカテゴリ名と件数。更新の確認のときに控える)
  //   readStats: {since, old: {e, c}, days: {'YYYY-MM-DD': {e: 読了した話数, c: 文字数, w: {作品のキー: 話数}}}}  読書の統計 (core/stats.js が書く。詳しい形はそちら)
  NH.DAY_MS = 24 * 60 * 60 * 1000; // 1 日 (履歴の保存日数・読んだ話の記録・次の小説の並びの期限が使う)
  const EMPTY = () => ({ readLater: [] });

  // strict = 書き込みのために読む。保存データを読めなかった (窓口が例外・中身が壊れている) ときは、空のデータを返さずに例外にする
  // (空のデータに手を加えて書くと、保存データ全体が消えてしまうため)。例外の raw は読めなかった中身
  // lastOk = 直前の loadFresh が、中身のある保存データを読めたか。読めなかった・空 (信頼されていないページ・まだ何も無い) ときは false。
  // NH.load は、読めたときだけ使い回しに控える (空のデータを控えると、NH.update がその写しに書き足して、保存データ全体を空で上書きしてしまう)
  let lastOk = false;
  const loadFresh = function (strict) {
    let raw = null;
    lastOk = false;
    try {
      raw = window.NHStore ? window.NHStore.get(T) : localStorage.getItem('nh-data');
      const d = NH.sanitize(raw ? JSON.parse(raw) : EMPTY());
      if (raw) { lastOk = true; NH.unreadable = false; } // 読めたら「読めない」の知らせを外す (一度の窓口の失敗で、ページを閉じるまで書けなくならないように)
      return d;
    } catch (e) {
      if (raw !== '') NH.unreadable = true; // 読めなかった (画面で知らせる。書き込みは NH.update が止める)
      if (strict && raw !== '') throw Object.assign(new Error('unreadable'), { raw: raw || '' });
      return EMPTY();
    }
  };

  // 保存データは大きくなるので、版 (NHStore.version) が変わらない間は読み込んだ物を使い回す (読むたびに全体を JSON.parse しない)。
  // 返す物は読み取り専用として扱う。書き換えるときは NH.update を使う (NH.update は毎回読み直す)
  // 開発用の検査: window.__NH_READONLY を立てておくと (テスト用)、使い回す物を書き換えようとした時点で例外にする
  const readonly = (x) => {
    if (!x || typeof x !== 'object') return x;
    const fail = () => { throw new Error('NH.load() の結果は書き換えられません (NH.update を使う)'); };
    return new Proxy(x, {
      get: (t, k) => readonly(t[k]),
      set: fail, deleteProperty: fail, defineProperty: fail, setPrototypeOf: fail,
    });
  };
  let cache = null;
  // 版の問い合わせは窓口の呼び出し (アプリ本体の返事を待つ間、ページの処理が止まる。Pixel 9 で 1 回 0.6〜4ms) なので、
  // 同じ処理の続き (1 つのタスク) の中では 1 回だけにする。タスクが終わると (マイクロタスク) 忘れる。
  // 書き込み (NH.update) は、これまでどおり毎回窓口に版を聞いて確かめる (ほかが書いていたら書かない)
  let taskVersion = null;
  const versionNow = (s) => {
    if (taskVersion === null) {
      taskVersion = s.version();
      Promise.resolve().then(() => { taskVersion = null; });
    }
    return taskVersion;
  };
  // 保存データを読む (版が変わらない間は使い回す。読み取り専用として返す)
  NH.load = function () {
    const s = window.NHStore;
    if (!s || !s.version) return loadFresh();
    const v = versionNow(s);
    if (!cache || cache.v !== v) {
      const d = loadFresh();
      cache = lastOk ? { v, d } : null; // 読めなかった・空のときは控えない (上の lastOk)
      if (!cache) return d;
    }
    return window.__NH_READONLY ? readonly(cache.d) : cache.d;
  };

  // 外から来たデータ (バックアップの読み込み・古い版) で型が違っても、画面が白くならないように整える。
  // 想定と違う項目は捨てる (作品の一覧は、中身が作品の形 = key が文字の物だけ残す)。
  // x がオブジェクト (配列でない) か
  const isObj = (NH.isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)); // 統計 (stats.js) も使う
  // 保存データの最上位の項目のうち、「オブジェクト」「配列」と決まっているもの (型が違えば読むときに捨てる。形の説明は上の「データ形式」。項目を足したら、ここと説明を両方に書く = store-shape.test.mjs が確かめる)
  // history は配列 (オブジェクトの扱いにすると、読むたびに消えてしまう)
  NH.DATA_SHAPE = {
    settings: 'object', progress: 'object', mute: 'object', rest: 'object', collectLog: 'object', rankings: 'object', bookmarkCatInfo: 'object', statusFilter: 'object', readStats: 'object',
    history: 'array', favorites: 'array',
  };
  const keysOfShape = (shape) => Object.keys(NH.DATA_SHAPE).filter((k) => NH.DATA_SHAPE[k] === shape);
  // 以前の版が書いて、いまは読むコードが無い設定 (読み込むときに除く。pruneDone / pruneDays = 読了から日数での片付け、barButtonLight / barSplit / barWide = 以前のバーの設定)
  const LEGACY_SETTINGS = ['pruneDone', 'pruneDays', 'barButtonLight', 'barSplit', 'barWide'];
  // 作品の形 (key が文字) でないものを除き、同じ key は最初の 1 つだけ残した配列 (リスト・履歴・お気に入りが共通)
  const uniqueWorks = (arr) => {
    const seen = new Set();
    return arr.filter((e) => isObj(e) && typeof e.key === 'string' && workShape(e) && !seen.has(e.key) && seen.add(e.key));
  };
  // 作品の項目の形をそろえる (key だけの項目を読み込んだバックアップで、リストにサイト名「undefined」・題名なしのカードが出た)。
  // site・id が無ければキー (サイト:ID) から補い、題名は文字にする。キーが空なら false (捨てる)
  const workShape = (e) => {
    if (!e.key) return false;
    const i = e.key.indexOf(':');
    if (i > 0) {
      if (e.site == null || e.site === '') e.site = e.key.slice(0, i);
      if (e.id == null || e.id === '') e.id = e.key.slice(i + 1);
    }
    if (typeof e.title !== 'string') e.title = '';
    return true;
  };
  // 読んだ保存データを整える (型が違う項目は捨て、重複を除く)。整えたデータを返す
  NH.sanitize = function (d) {
    if (!isObj(d)) return EMPTY();
    if (!Array.isArray(d.readLater)) d.readLater = [];
    // 以前の版で「読了」の印 (done) を付けて隠していた作品は、リストから外す (読んだ記録は履歴に残る。読了の印は、もう使わない)
    // 同じキーの作品が重複していたら (手で直した・混ぜたバックアップ) 最初の 1 つだけ残す。読了の印は、残る作品からも外す
    d.readLater = uniqueWorks(d.readLater.filter((e) => !(isObj(e) && e.done)));
    d.readLater.forEach((e) => { delete e.done; delete e.doneAt; });
    keysOfShape('object').forEach((k) => { if (k in d && !isObj(d[k])) delete d[k]; });
    keysOfShape('array').forEach((k) => { if (k in d && !Array.isArray(d[k])) delete d[k]; });
    // 中の形もそろえる (手で直したバックアップや古い版のデータで、配列のはずの所が文字列などだと、ミュートや履歴の並べ替えが例外で止まる)
    if (d.history) {
      d.history = uniqueWorks(d.history); // 同じ作品が二重にあると (混ぜたバックアップ)、履歴に 2 行出て、「読んだ話」の開閉も一緒に動くので、先頭 (新しい方) だけ残す
      d.history.forEach((e) => { if (typeof e.at !== 'number' || !isFinite(e.at)) e.at = 0; });
      // アプリで読んだ時刻 (at > 0) だけを持つ古い版・バックアップの履歴は、appAt を補う (公式だけの履歴は at <= 0。importSiteHistory)。補わないと「公式の履歴のみ」に並ぶ
      d.history.forEach((e) => { if (!e.appAt && e.at > 0) e.appAt = e.at; });
      // 読んだ話の記録 (reads) は、日付 'YYYY-MM-DD' → 話番号の配列 の形だけ残す (形が違うと、履歴の「読んだ話」の欄を開いたときに例外になる)
      d.history.forEach((e) => {
        if (!('reads' in e)) return;
        if (!isObj(e.reads)) { delete e.reads; return; }
        Object.keys(e.reads).forEach((k) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(e.reads[k])) delete e.reads[k];
          else e.reads[k] = e.reads[k].filter(Number.isInteger);
        });
      });
    }
    if (d.favorites) d.favorites = uniqueWorks(d.favorites); // 同じ作品が二重にあると、★ の付け外しがずれるので、先頭 (新しい方) だけ残す
    // ミュートの文字列の一覧は、文字列だけ残す
    const strings = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
    if (d.mute) {
      ['authors', 'words', 'tags'].forEach((k) => { if (k in d.mute) d.mute[k] = strings(d.mute[k]); });
      if ('block' in d.mute) {
        const b = isObj(d.mute.block) ? d.mute.block : {};
        ['authors', 'words'].forEach((k) => { if (k in b) b[k] = strings(b[k]); });
        if ('works' in b) b.works = Array.isArray(b.works) ? b.works.filter((w) => isObj(w) && typeof w.key === 'string') : [];
        d.mute.block = b;
      }
    }
    // 使わなくなった古い項目を除く (以前の版が書いたもので、読むコードが無いまま、保存データに残り続けるため)
    if (isObj(d.settings)) LEGACY_SETTINGS.forEach((k) => { delete d.settings[k]; });
    if (isObj(d.progress)) { // 読書位置の値が作品の形でない (null など) と、pruneProgress の並べ替えが例外になり、リストが開けなくなる
      Object.keys(d.progress).forEach((k) => { if (!isObj(d.progress[k])) delete d.progress[k]; });
      Object.values(d.progress).forEach((p) => { delete p.lt; });
    }
    // 読み具合の古い項目 (last) を除く
    if (d.history) d.history.forEach((e) => { if (isObj(e.pr)) delete e.pr.last; });
    return d;
  };

  // 保存データを丸ごと書く (窓口が無いときは localStorage に書く)
  NH.save = function (d) {
    const raw = JSON.stringify(d);
    if (window.NHStore) window.NHStore.set(raw, T);
    else localStorage.setItem('nh-data', raw);
  };

  // 読み込み → fn で変更 → 保存。画面と画面外の巡回 (Collector) は同時に書くことがあるので、
  // 読んだときの版のままなら書き (setIf)、ほかが先に書いていたら読み直して fn をやり直す (片方の書き込みが消えないように)。
  // fn は何度か呼ばれることがあるので、fn の外の変数に数を足していくような書き方はしない (fn の中で数え直す)
  // opts.force = 保存データが読めなくても書く (バックアップの読み込みなど、置き換えるとき)。読めなかった中身は unreadableCopy に残す。
  // force でなければ、読めないときは何も書かない (NH.unreadable を立てる)
  // 版付きの書き込み (setIf) が 8 回とも通らなかったら、書かずにあきらめる。版を見ずに書き直すと、断られて空として読んだデータ
  // (信頼の決まる前のページは get が '' を返す) で、保存データ全体を上書きしてしまうことがあるため
  NH.unreadable = false;
  // 外のリンクの作品を「後で読む」に追加して戻る: アプリに知らせる (窓口には合言葉を添える)
  NH.laterBack = function (result) { if (window.NHStore && window.NHStore.laterBack) window.NHStore.laterBack(result, T); };
  // このページ (url) の作品を「後で読む」に追加してよいか (利用者がアプリのシートで「追加して…」を選んだ作品だけ。1 回だけ true。StoreBridge.takeLater)
  NH.takeLater = function (url) { return !!(window.NHStore && window.NHStore.takeLater && window.NHStore.takeLater(url, T)); };
  // 巡回 (ui/ui-collect.js) が、Kotlin の巡回の窓口 (Collector) を呼ぶ入口。合言葉を添える (添えない呼び出しは窓口が無視する。広告などの別フレームから呼ばれないため)。
  // 呼べるのはここに並べたものだけ。窓口が無いページ (ふつうのブラウザ・アプリ内ページ) では何もしない (undefined)
  const COLLECT_CALLS = ['bgDone', 'challenge', 'progress', 'isSplit', 'devLog'];
  NH.collectCall = function (name, ...args) {
    const s = window.NHStore;
    if (!COLLECT_CALLS.includes(name) || !s || typeof s[name] !== 'function') return undefined;
    return s[name](...args, T);
  };
  // 版付きの書き込みを 8 回とも断られて書けなかったとき、直後の NH.updateGaveUp が true (呼び出し側が「保存できなかった」と知らせられる)。読めなくて書かなかったときは NH.unreadable
  NH.updateGaveUp = false;
  // 読み込み → fn で変更 → 保存 (版付きで書き、断られたら読み直して fn をやり直す)。戻り値は保存したデータ
  NH.update = function (fn, opts = {}) {
    NH.updateGaveUp = false;
    // 読み直す。読めない保存データは force のときだけ空として扱う
    const fresh = () => {
      try { return loadFresh(true); } catch (e) {
        NH.unreadable = true;
        if (!opts.force) return null;
        const d = EMPTY();
        if (e.raw) d.unreadableCopy = e.raw;
        return d;
      }
    };
    const s = window.NHStore;
    // 版付きの書き込みがある窓口は、断られたら読み直してやり直す (最大 8 回)
    if (s && s.setIf) {
      for (let i = 0; i < 8; i++) {
        const v = s.version();
        // 版が変わっていなければ、読み込んである物の写しを使う (窓口から全体を受け取って JSON.parse するより軽い。読む位置の保存などで数秒ごとに通る)。
        // 1 回目だけ。断られたあとのやり直しは、必ず窓口から読み直す
        const d = i === 0 && cache && cache.v === v && typeof structuredClone === 'function' ? structuredClone(cache.d) : fresh();
        if (!d) return loadFresh();
        fn(d);
        const raw = JSON.stringify(d);
        if (s.setIf(raw, v, T)) {
          // 書いた中身を、そのまま使い回しに控える (setIf が通ると、版はちょうど v + 1 になる)。控えないと、次の読み書きが
          // 窓口から全体を受け取り直して解析し直す (保存データ 46 KB で 1 回 10〜15ms。読む位置は数秒ごとに書く)。
          // 読み込みと同じ形にするため、書いた文字から作り直して整える (d は呼び出し側に返すので、控えに使わない)
          try { cache = { v: v + 1, d: NH.sanitize(JSON.parse(raw)) }; } catch (e) { cache = null; }
          taskVersion = null; // 書いて版が進んだので、同じタスクの次の NH.load は窓口に聞き直す
          return d;
        }
      }
      NH.updateGaveUp = true;
      return loadFresh();
    }
    // 版付きの書き込みが無い窓口 (localStorage・古い版) は、読んで書くだけ
    const d = fresh();
    if (!d) return loadFresh();
    fn(d);
    NH.save(d);
    return d;
  };

  // 読書位置 (d.progress) は、リストに入っている作品・お気に入りの作品と、それ以外で最近読んだ PROGRESS_KEEP 作品だけ残す
  NH.PROGRESS_KEEP = 100; // 履歴の「途・未」や話数の判定にも使うので、少なすぎると読んだ作品が「未」に戻る
  // 読書位置を、残す作品だけに減らす (残す作品以外は、新しく読んだ順に PROGRESS_KEEP 件を超えた分を消す)
  NH.pruneProgress = function (d) {
    const p = d.progress;
    if (!p) return;
    const inList = new Set(d.readLater.map((x) => x.key));
    if (NH.favProtected) NH.favProtected(d).forEach((k) => inList.add(k)); // お気に入りの作品 (新しく読んだ順に最大数まで) も守る (core/favorites.js)
    const others = Object.keys(p).filter((k) => !inList.has(k)).sort((a, b) => (p[b].at || 0) - (p[a].at || 0));
    others.slice(NH.PROGRESS_KEEP).forEach((k) => delete p[k]);
  };

  // 設定の 1 項目を書く (設定画面の外 = リスト・オフライン・サイトのページの画面から。設定画面は S を通して書く)
  NH.setSetting = (k, v) => NH.update((d) => { d.settings = d.settings || {}; d.settings[k] = v; });

  // ヒント (初めて開いた画面に 1 回だけ出す説明) を、いま出してよいか / 見たことにする。アプリ内ページ (app.js の showHint) とサイト上 (ui.js) の共通の窓口。
  // 出すのは、設定 hints がオフでなく、settings.hintsSeen[id] がまだ無いとき。文章は、アプリ内ページは web/hints.js、サイト上は呼ぶ側
  NH.hintDue = (id) => { const s = NH.load().settings || {}; return s.hints !== false && !(s.hintsSeen || {})[id]; };
  // ヒントを見たことにする (settings.hintsSeen に記録する)
  NH.hintDone = (id) => NH.update((d) => { d.settings = d.settings || {}; d.settings.hintsSeen = Object.assign({}, d.settings.hintsSeen, { [id]: true }); });

  // 設定のオン / オフの項目の読み取り。未設定 (undefined / null) は def (既定はオン)。既定オンの項目は false と書かれたときだけオフ (early.js の `!== false` と同じ)、既定オフの項目は真のときだけオン。
  // 設定の画面側は NH.flagOf(S, 'キー')、保存データ d (settings を持つ) からは NH.flag(d, 'キー')。既定オフの項目は def に false を渡す
  NH.flagOf = (st, key, def = true) => { const v = st ? st[key] : undefined; return v === undefined || v === null ? def : def ? v !== false : !!v; };
  // 保存データ d の settings から、オン / オフの項目を読む (既定の扱いは flagOf と同じ)
  NH.flag = (d, key, def = true) => NH.flagOf(d && d.settings, key, def);

  // バーの出し方 (設定の「バー」の一番上と、チュートリアルが共通で使う)。2 つの設定 (hideBarOnScroll・barEdge) を、1 つの選択に見せる
  //   always = いつも出す / scroll = スクロールで隠す (既定) / edge = 隠しておき、端からスワイプで出す
  NH.BAR_MODES = [['always', '常に表示', ''], ['scroll', 'スクロールで隠す', '下へスクロールすると隠れ、上へ戻すと表示される'], ['edge', '端から表示', '普段は隠れていて、端からのスワイプかハンドルで表示する。ページを触るか下へスクロールすると、また隠れる']];
  // バーを上に置くときは、「端から出す」を選べない (状態バーと重なるため)。置き場所 (barPos) に合わせた選択肢
  // 左右に置くときは、「スクロールで隠す」を選べない (隠したいときは「端から表示」)。上は always / scroll、左右は always / edge
  // 左右に置いているか。知らない値 (壊れたバックアップなど) は、アプリ (AppSettings.barPos) と同じく上として扱う
  NH.barOnSide = (pos) => pos === 'left' || pos === 'right';
  NH.barModesFor = (pos) => NH.BAR_MODES.filter((m) => (NH.barOnSide(pos) ? m[0] !== 'scroll' : m[0] !== 'edge'));
  // 保存された設定から、いまのバーの出し方 (BAR_MODES の 1 つ) を返す
  NH.barModeOf = (st) => (NH.barOnSide(st && st.barPos) ? (NH.flagOf(st, 'barEdge', false) ? 'edge' : 'always') : NH.flagOf(st, 'hideBarOnScroll') ? 'scroll' : 'always');
  // 選んだ出し方に合わせて、設定 (st) を書き換える
  NH.setBarMode = (st, mode) => {
    st.barEdge = mode === 'edge';
    st.hideBarOnScroll = mode !== 'always';
    return st;
  };
  // タブバーの置き場所 (設定の「タブバー」とチュートリアルが共通で使う)
  NH.BAR_POSITIONS = [['top', '上'], ['left', '左'], ['right', '右']];
  // 置き場所を変えて、設定 (st) を書き換える。上へ移すときは「端から表示」を選べないので、「スクロールで隠す」にする
  NH.setBarPos = (st, pos) => {
    st.barPos = pos;
    if (!NH.barOnSide(pos) && NH.flagOf(st, 'barEdge', false)) NH.setBarMode(st, 'scroll');
    return st;
  };
});
