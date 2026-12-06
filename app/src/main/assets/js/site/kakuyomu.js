// カクヨム アダプター
(function () {
  // 作品トップ: /works/ID  話ページ: /works/ID/episodes/EID (EID は連番ではない)
  const WORK_RE = /^\/works\/(\d+)(?:\/episodes\/(\d+))?\/?$/;

  // 作品ページの埋め込みデータ (章 → 話の並び) から、話の一覧を順番どおりに読む。読めなければ空
  function tocOf(doc, workId) {
    const out = [];
    try {
      const st = JSON.parse(doc.getElementById('__NEXT_DATA__').textContent).props.pageProps.__APOLLO_STATE__;
      ((st['Work:' + workId] || {}).tableOfContentsV2 || []).forEach((r) => {
        ((st[r.__ref] || {}).episodeUnions || []).forEach((u) => {
          const e = st[u.__ref];
          if (e && e.id) out.push({ ep: String(e.id), url: location.origin + '/works/' + workId + '/episodes/' + e.id, title: e.title || '' });
        });
      });
    } catch (e) { /* 読めなければ空 */ }
    return out;
  }

  // フォロー中の作品 (アンテナ) の一覧のページの作り。サイトの作りが変わったらここだけ直す (未読の取り込み collectUpdates と、全部の作品を読む readBookmarks で共用)
  const ANTENNA_URL = 'https://kakuyomu.jp/my/antenna/works';
  const BM = {
    row: 'li.widget-antennaList-item', unreadRow: 'li.widget-antennaList-item[data-is-unread="1"]', list: '.widget-antennaList-item, .widget-antennaList',
    link: 'a.widget-antennaList-workInfo', title: '.widget-antennaList-title',
    unreadNum: '.widget-antennaList-unreadEpisodeCount b', events: '.widget-antennaList-event li',
    nextPage: (page) => 'a[href*="page=' + (page + 1) + '"]', // page ページ目の次のページへのリンク
  };

  // 古い作りの一覧のページ (タグ・新着など。埋め込みデータが無い) の作品のカード。サイトの作りが変わったらここだけ直す
  // (2026-11-30 に確認: タグの一覧は 1 ページ 50 作品、新着は 30 作品)
  const CARD = {
    box: 'div.widget-work', title: 'a.widget-workCard-titleLabel', author: '.widget-workCard-authorLabel', story: '.widget-workCard-introduction',
    catchphrase: '.widget-catchphrase-title', genre: '.widget-workCard-genre', status: '.widget-workCard-statusLabel',
    episodes: '.widget-workCard-episodeCount', chars: '.widget-workCard-characterCount', tags: '.widget-workCard-tags a', flags: '.widget-workCard-flags',
  };
  const CARD_STATUS = { 連載中: 'serial', 完結済: 'complete' };
  // カードから作品の情報を読む (形は worksOf と同じ。points は無い)
  function cardWorks(doc) {
    const text = (box, sel) => { const e = box.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
    const num = (s) => { const m = s.match(/[\d,]+/); return m ? Number(m[0].replace(/,/g, '')) : null; };
    const seen = new Set();
    return [...doc.querySelectorAll(CARD.box)].map((box) => {
      const a = box.querySelector(CARD.title);
      const id = a && ((a.getAttribute('href') || '').match(/\/works\/(\d+)$/) || [])[1];
      if (!id || seen.has(id)) return null;
      seen.add(id);
      return {
        id, title: a.textContent.trim(), author: text(box, CARD.author), tags: [...box.querySelectorAll(CARD.tags)].map((t) => t.textContent.trim()).filter(Boolean),
        status: CARD_STATUS[text(box, CARD.status)] || '', story: text(box, CARD.story), catchphrase: text(box, CARD.catchphrase),
        episodes: num(text(box, CARD.episodes)), chars: num(text(box, CARD.chars)), points: null, genre: text(box, CARD.genre), sexual: /性描写有り/.test(text(box, CARD.flags)),
      };
    }).filter(Boolean);
  }

  // ページの埋め込みデータ (__NEXT_DATA__ の Apollo の控え: 'Work:<id>' などのキー → 中身)。無ければ null
  function apolloOf(doc) {
    try { return JSON.parse(doc.getElementById('__NEXT_DATA__').textContent).props.pageProps.__APOLLO_STATE__ || {}; } catch (e) { return null; }
  }
  // 埋め込みデータから 1 作品の情報 (形は worksOf と同じ)。title = 埋め込みデータに題名が無いときの題名。その作品が無ければ null
  function workOf(st, id, title) {
    const w = st['Work:' + id];
    if (!w) return null;
    const a = (w.author && st[w.author.__ref]) || {};
    return {
      id, title: w.title || title, author: a.activityName || '', tags: Array.isArray(w.tagLabels) ? w.tagLabels : [],
      status: { RUNNING: 'serial', COMPLETED: 'complete' }[w.serialStatus] || '',
      story: w.introduction || '', catchphrase: w.catchphrase || '',
      episodes: typeof w.publicEpisodeCount === 'number' ? w.publicEpisodeCount : null,
      chars: typeof w.totalCharacterCount === 'number' ? w.totalCharacterCount : null,
      points: typeof w.totalReviewPoint === 'number' ? w.totalReviewPoint : null,
      genre: w.genre || '', sexual: !!w.isSexual,
    };
  }

  NH.register({
    id: 'kakuyomu',
    name: 'カクヨム',
    // ホストが kakuyomu.jp なら対応
    match: (host) => host === 'kakuyomu.jp',
    collectUrl: ANTENNA_URL,
    // 一覧の取り込み (フォロー中の作品) のページかどうか
    onCollectPage: (loc) => loc.pathname.startsWith('/my/antenna/works'),
    bodySel: '.widget-episodeBody',
    viewerBtn: '#displaySetting-button', sideTocBtn: '#sidebar-button', // 隠しているサイトのヘッダーにある「ビューワー設定」「目次」(ハンバーガー) のボタン。話ページの上の列 (ui.js) から押す
    spa: true, // 話から話へページを読み込み直さずに移る (ui.js が作品 / 話の変化を見張る)
    // 話番号が連番でないので、次の話は「次のエピソード」リンクから取る (最終話には無い)
    nextUrl() {
      const a = document.querySelector('#contentMain-readNextEpisode a, a#contentMain-readNextEpisode');
      return a ? a.href : null;
    },

    // 目次 (オフライン保存用): ページの HTML には最初の数話しかリンクが無いので、埋め込みデータ (章 → 話の並び) から読む
    async listEpisodes(w) {
      // 埋め込みデータが読めないとき、ページのリンクには最初の数話しかない。それを全話として保存の計画にしない (空なら、短編として本文を見るか、「目次を読めませんでした」で止まる)
      return tocOf(document, w.id);
    },

    // 話ページで「何話目か」(読書位置の「第N話」用)。話 ID は連番でないので、作品ページの目次の並びで数える。
    // 目次の ID の並びは、この origin の localStorage に控える (読み進める間はサイトへ通信しない)。
    // 控えに今の話が無いとき (新しい話・初めての作品) だけ作品ページを取り直す。取り直しは 1 作品 1 日 1 回まで。分からなければ null
    async episodeNo(w) {
      const key = 'nh-toc:' + w.id, id = String(w.episode), DAY = 86400000;
      // 控え (localStorage) を読む。壊れていれば null
      const read = () => { try { const v = JSON.parse(localStorage.getItem(key)); return v && Array.isArray(v.ids) ? v : null; } catch (e) { return null; } };
      // 話 ID の並びで、今の話が何話目か (無ければ null)
      const noOf = (ids) => { const i = ids.indexOf(id); return i >= 0 ? i + 1 : null; };
      // 控えに今の話があれば、取り直さずに番号を返す
      const c = read();
      const hit = c && noOf(c.ids);
      if (hit) return hit;
      if (c && Date.now() - c.at < DAY) return null; // さっき取り直したが、今の話は目次に無い (非公開の話など)。続けて取りに行かない
      const doc = await NH.fetchListDoc(location.origin + '/works/' + w.id, 1); // 間をあけてから取る。確認画面などは例外 (呼び出し側が休止する)
      const ids = tocOf(doc, w.id).map((e) => e.ep);
      if (!ids.length) return null;
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), ids })); } catch (e) { /* 控えられなくても番号は返す */ }
      return noOf(ids);
    },

    // 「読み終わり → 次の小説へ」を置く場所: 話の下の応援ボタンの直下 (作品情報・おすすめより上)
    endCardAfter: () => document.querySelector('#episodeFooter-cheerSection'),

    // ランキング / 検索結果の 1 作品の囲みから作者名を取る (ミュート用)
    authorOf(box) {
      const a = box.querySelector('a[href^="/users/"]');
      return a ? a.textContent.trim() : '';
    },

    // 連載状態 (絞り込み用): 「連載中 38話」「完結済 12話」の表示から。短編は長編/短編の切り替え (work_variation) で分かれる
    statusOf(box) {
      const m = box.innerText.match(/(連載中|完結済)\s*\d+話/);
      return m ? (m[1] === '連載中' ? 'serial' : 'complete') : '';
    },

    // ページの下の畳む欄 (セレクターは sites.js)
    foldGroups: ((window.NH_SITES || {}).kakuyomu || {}).fold,

    // 作品ページの連載状態: 「連載中全40話」「完結済全12話」の表示 (クラス名はハッシュ付きなので、前方一致で探して文字で見る)
    pageStatus() {
      const t = [...document.querySelectorAll('[class*="Meta_metaItem"]')].map((e) => e.textContent.trim()).find((s) => /^(連載中|完結済)/.test(s));
      return t ? (t.startsWith('連載中') ? 'serial' : 'complete') : '';
    },

    // 作品の全話数: 作品ページの情報欄「連載中 全44話」(ページ内だけで分かる)
    workInfoOnPage: true, // workInfo は今開いているページから読む (作品ページだけで呼ぶ。話ページでは読めず、1 日の読み直し待ちだけ付いてしまう)
    // 作品ページの情報欄から、全話数と連載状態を返す (sub は空)
    workInfo() {
      const t = [...document.querySelectorAll('[class*="Meta_metaItem"]')].map((e) => e.textContent).find((s) => /全\d+話/.test(s));
      return { total: t ? Number(t.match(/全(\d+)話/)[1]) : null, status: this.pageStatus(), sub: '' }; // 連載状態は同じ情報欄の「連載中」「完結済」から
    },

    // 作品名: 話ページはパンくず、作品ページは見出し。無ければタイトル「話 - 作品（作者） - カクヨム」から取る
    workTitle() {
      const a = document.querySelector('#worksEpisodesEpisodeHeader-breadcrumbs a') || document.querySelector('h1 a[href^="/works/"]');
      const t = a && a.textContent.trim();
      if (t) return t;
      // 作品のページ名は「作品名（作者） - カクヨム」。この形でなければ (「お探しのページは…」などのエラー) 作品名とみなさない
      const m = document.title.match(/^(?:.* - )?(.+)（[^）]*） - カクヨム$/);
      return m ? m[1].trim() : '';
    },

    // 公式の閲覧履歴 (/my/antenna/reading_histories)
    // 閲覧履歴のページかどうか
    isHistoryPage: (loc) => loc.pathname.startsWith('/my/antenna/reading_histories'),
    // 閲覧履歴の 1 ページから、作品ごとの {id, title, url, total} を取る
    parseHistory(doc) {
      return [...doc.querySelectorAll('li.js-reading-history')].map((li) => {
        const a = li.querySelector('a.widget-antennaList-workInfo');
        const w = a && this.parseWork(a.getAttribute('href'));
        if (!w) return null;
        const t = li.querySelector('.widget-antennaList-title');
        const tot = [...li.querySelectorAll('.widget-antennaList-event li')].map((e) => e.textContent.match(/(\d+)話/)).find(Boolean);
        return { id: w.id, title: t ? t.textContent.trim() : '', url: location.origin + '/works/' + w.id + '/resume_reading', total: tot ? Number(tot[1]) : null, anchor: t || a };
      }).filter(Boolean);
    },

    // URL → {id, url, episode}。作品・話ページ以外は null
    parseWork(url) {
      const u = NH.parseUrl(url);
      if (!u) return null;
      if (u.hostname !== 'kakuyomu.jp') return null;
      const m = u.pathname.match(WORK_RE);
      if (!m) return null;
      return { id: m[1], url: u.origin + '/works/' + m[1], episode: m[2] || null };
    },

    // フォロー中の小説 (未読あり) から集める。同一 origin (kakuyomu.jp) 上で実行する。
    // 次の未読話は /works/ID/resume_reading (サイトが続きの話へ飛ばしてくれる)
    async collectUpdates() {
      const items = [];
      let sawList = false;
      let truncated = false; // ページの上限で打ち切った (続きのページがある)
      for (let page = 1; page <= NH.COLLECT_MAX_PAGES; page++) {
        // 1 ページ目と続きのページを取る
        const doc = await NH.fetchListDoc(page === 1 ? this.collectUrl : this.collectUrl + '?page=' + page, page - 1);
        if (doc.querySelector(BM.list)) sawList = true;
        const lis = [...doc.querySelectorAll(BM.unreadRow)];
        // 未読のある作品だけ、題名・未読数・最新話を取る
        for (const li of lis) {
          const a = li.querySelector(BM.link);
          const w = a && this.parseWork(a.getAttribute('href'));
          if (!w) continue;
          const t = li.querySelector(BM.title);
          const unread = Number(((li.querySelector(BM.unreadNum) || {}).textContent) || 1);
          const tot = [...li.querySelectorAll(BM.events)].map((e) => e.textContent.match(/(\d+)話/)).find((m) => m && !/未読/.test(m.input));
          items.push({ id: w.id, title: t ? t.textContent.trim() : '', url: location.origin + '/works/' + w.id + '/resume_reading', unread, lastEp: tot ? Number(tot[1]) : null });
        }
        const more = !!doc.querySelector(BM.nextPage(page));
        // 未読の行が無いページで止める (後ろのページまで取りに行くと、サイトへのアクセスが増えるため)。
        // まだ続きのページがあるときは、打ち切ったことを truncated で返す (確認の記録に出す)
        if (!lis.length || !more) { if (more) truncated = true; break; }
        if (page === NH.COLLECT_MAX_PAGES) truncated = true;
      }
      return { ok: sawList, items, truncated };
    },

    // フォロー中の作品の一覧の最初のページ (未読の取り込みと同じ)
    bookmarkUrl: ANTENNA_URL,
    // フォロー中の作品の一覧の page ページ目 (1 から) から、全部の作品 (未読の有無によらない) を読む。同一 origin (kakuyomu.jp) の文書を渡す。
    // 戻り値: {ok (一覧のページだった), items: [{id, title, r18 (いつも false)}], next (次のページの URL。無ければ null), lists (いつも空)}
    readBookmarks(doc, page) {
      const lis = [...doc.querySelectorAll(BM.row)];
      const items = lis.map((li) => {
        const a = li.querySelector(BM.link);
        const w = a && this.parseWork(a.getAttribute('href'));
        const t = li.querySelector(BM.title);
        return w ? { id: w.id, title: t ? t.textContent.trim() : '', r18: false } : null;
      }).filter(Boolean);
      const more = lis.length > 0 && !!doc.querySelector(BM.nextPage(page));
      return { ok: !!doc.querySelector(BM.list), items, next: more ? ANTENNA_URL + '?page=' + (page + 1) : null, lists: [] };
    },

    // ランキング・検索結果: 作品タイトルの見出しリンク (クラス名はハッシュ付きなので見出し要素で拾う)。
    // root = 探す範囲 (既定は今のページ。取ってきた別のページの document も渡せる)
    rankingItems(root = document) {
      const seen = new Set();
      return [...root.querySelectorAll('h2 a[href^="/works/"],h3 a[href^="/works/"],h4 a[href^="/works/"]')]
        .filter((a) => /^\/works\/\d+$/.test(a.getAttribute('href')) && a.textContent.trim())
        .filter((a) => !a.closest('#episodeFooter-work')) // 話ページの下にある、今読んでいる作品自身の情報欄は除く
        .filter((a) => !seen.has(a.pathname) && seen.add(a.pathname))
        // ボタンは見出し (h2/h3/h4) の直後に置く (見出しの中だと作者名の横に並んでしまう)
        .map((a) => ({ title: a.textContent.trim(), href: a.href, anchor: a, after: a.closest('h2,h3,h4') }));
    },

    // 一覧のページ (ランキング・検索) の埋め込みデータから、作品の情報を読む。並びはページの見出しの順。
    // 埋め込みデータが無い古い作りのページ (タグ・新着) は、作品のカードから読む (cardWorks)。読めなければ空。
    // 戻り値: [{id, title, author, tags, status, story, catchphrase, episodes, chars, points, genre, sexual}]
    //   status = serial / complete / '' (分からない)、genre = サイトの分類の名前 (埋め込みデータは FANTASY など、カードは「異世界ファンタジー」など。そのまま)、
    //   sexual = 「性描写有り」
    worksOf(doc) {
      const st = apolloOf(doc);
      if (!st) return cardWorks(doc);
      return this.rankingItems(doc).map((it) => {
        const id = (it.href.match(/\/works\/(\d+)/) || [])[1];
        return id ? workOf(st, id, it.title) : null;
      }).filter(Boolean);
    },

    // 作品の情報を読むページ (作品のトップ。埋め込みデータに、その作品の情報がある) の URL
    detailUrl: (id) => 'https://kakuyomu.jp/works/' + encodeURIComponent(id),

    // 作品のトップの document から、その作品 (id) の情報を読む。形は worksOf と同じ (+ r18: false。カクヨムに R18 は無い)。読めなければ null
    detailOf(doc, id) {
      const st = apolloOf(doc);
      const w = st && workOf(st, String(id), '');
      return w ? Object.assign(w, { r18: false }) : null;
    },
  });
})();
