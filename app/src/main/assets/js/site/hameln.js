// ハーメルン アダプター
(function () {
  // 作品トップ: /novel/ID/  話ページ: /novel/ID/12.html
  const WORK_RE = /^\/novel\/(\d+)\/(?:(\d+)\.html)?$/;
  // しおりの一覧のページの作り。サイトの作りが変わったらここだけ直す (未読の取り込み collectUpdates と、全部の作品を読む readBookmarks で共用。どちらも同じ作りのページ)
  const BM = {
    row: 'li[id^="siori-id"]', title: 'a[href*="/novel/"]', date: '.date', head: /しおり一覧\(/,
    nextPage: (page) => 'a[href*="page=' + (page + 1) + '"]', // page ページ目の次のページへのリンク
  };
  // しおりの一覧の絞り込み (ページの上の切り替え): filter=1 は「読みかけ」(未読の取り込みが読む)、filter なしは「すべて」(全部の作品を読む readBookmarks が読む)。type=2 = 小説の更新日時の新しい順
  const SIORI_URL = 'https://syosetu.org/?mode=siori2_view&type=2&filter=1';
  const SIORI_ALL_URL = 'https://syosetu.org/?mode=siori2_view&type=2';
  const R18_HOST = 'h.syosetu.org'; // R-18 の作品のホスト (しおりの一覧のリンク先もこちら)
  const bookmarkTitle = (a) => (a.childNodes[0] ? a.childNodes[0].textContent.trim() : a.textContent.trim());

  NH.register({
    id: 'hameln',
    name: 'ハーメルン',
    // ホストで対応を判定 (syosetu.org と、そのサブドメイン)
    match: (host) => host === 'syosetu.org' || host.endsWith('.syosetu.org'),
    collectUrl: SIORI_URL,
    // 一覧の取り込み (しおり) のページかどうか
    onCollectPage: (loc) => loc.search.includes('mode=siori2_view'),
    // ログインしていない・ログインが切れたときの転送先 (?mode=login_entry)。更新の巡回が、待たずに「ログイン切れ」として次のサイトへ進むために見る
    onLoginPage: (loc) => /[?&]mode=login/.test(loc.search),
    bodySel: '#honbun,#maegaki,#atogaki',
    // 挿絵は <img> ではなく、本文の中の「【挿絵表示】」のリンク (ページの JS が表示のときに画像へ変える)。リンク先が画像の URL (http://syosetu.org/img/user/…)
    imageLinkSel: 'a[href*="/img/user/"]',
    // 取りに行く画像の URL。リンクの URL (syosetu.org/img/…) は img.syosetu.org へ 301 で転送されるので、転送先を直接指す
    // (転送の前の URL は、アプリ自身の通信だと Cloudflare に止められ (403)、ページの fetch では転送先を CORS で読めない)
    imageUrl: (url) => url.replace(/^https:\/\/syosetu\.org\/img\//, 'https://img.syosetu.org/img/'),
    // ページの下の畳む欄 (セレクターは sites.js)
    foldGroups: ((window.NH_SITES || {}).hameln || {}).fold,
    seqEpisodes: true, // 話番号が 1, 2, 3... の連番
    lastEpIsCount: true, // 更新の確認で分かる最終話 (lastEp) は全話数。話番号が飛ぶ作品があるので、話番号とは比べない

    // 「<< 前の話」 (第 1 話には無い)
    prevUrl() {
      const a = [...document.querySelectorAll('a')].find((x) => /前の話/.test(x.textContent));
      return a ? a.href : null;
    },

    // 「次の話 >>」 (最終話には無い)
    nextUrl() {
      const a = [...document.querySelectorAll('a')].find((x) => /次の話/.test(x.textContent));
      return a ? a.href : null;
    },

    // 「読み終わり → 次の小説へ」を置く場所: 本文の下の「<< 前の話 / 次の話 >>」の並び (li.novelnb の ul。上にもあるので最後のもの)。
    // 短編には並びが無く、その場所に空の囲み (#nextpage) だけがあるので、その直後に置く
    // (無いとページの最後に回り、おすすめの欄より下に出ていた。2026-11-23)
    endCardAfter() {
      const li = document.querySelectorAll('li.novelnb');
      return li.length ? li[li.length - 1].closest('ul') : document.getElementById('nextpage');
    },

    // ランキング / 検索結果の 1 作品の囲みから作者名を取る (ミュート用)。「作者：名前」の文字だけ (リンクでないことが多い)。名前に空白が入ることがあるので行末まで取る
    authorOf(box) {
      // 検索結果は「作者：〇〇」。トップ・作者ページの一覧は「連載：4話 作：〇〇」(「原作：」を拾わないよう、前が空白か行頭の「作：」だけ)
      const m = box.innerText.match(/作者[：:]\s*([^\n]+)/) || box.innerText.match(/(?:^|[\s　])作[：:]\s*([^\n]+)/);
      if (m) return m[1].trim();
      const a = box.querySelector('a[href*="/user/"], a[href*="mode=user"]');
      return a ? a.textContent.trim() : '';
    },

    // タグは「タグ：A B C」の文字 (リンクではない)。原作も含める (ミュート用)
    tagsOf(box) {
      const t = box.innerText;
      const tags = ((t.match(/タグ[：:]\s*([^\n]+)/) || [])[1] || '').split(/\s+/).filter(Boolean);
      const origin = (t.match(/原作[：:]\s*([^\n]+)/) || [])[1];
      return origin ? [origin.trim(), ...tags] : tags;
    },

    // 連載状態 (絞り込み用): 行頭の「連載：5話」「完結：12話」「短編：」(と「未完」) の表示から
    statusOf(box) {
      const m = box.innerText.match(/(?:^|\n)\s*(連載|完結|短編|未完)[^：:\n]{0,6}[：:]/);
      if (m) return { 連載: 'serial', 完結: 'complete', 短編: 'short', 未完: 'unfinished' }[m[1]];
      // トップの「新着短編小説」の作品は、欄に連載状態の字が無い。同じ ul.entry の見出し (li.id5) が短編ならそう読む
      const li = box.closest && box.closest('li');
      for (let h = li && li.previousElementSibling; h; h = h.previousElementSibling) {
        if (h.classList.contains('id5')) return /短編/.test(h.textContent) ? 'short' : '';
      }
      return '';
    },

    // 作品の小説情報 (?mode=ss_detail) から全話数と連載状態。戻り値は narou と同じ形 {total, status, sub} (+ r18)
    async workInfo(w) {
      const info = this.detailOf(await NH.fetchListDoc(this.detailUrl(w.id), 1)) || {};
      return { total: info.episodes == null ? null : info.episodes, status: info.status || '', sub: '', r18: !!info.r18 };
    },

    // 小説情報のページ (作品名・原作・タグ・話数・合計文字数・作者) の URL
    detailUrl: (id) => 'https://syosetu.org/?mode=ss_detail&nid=' + encodeURIComponent(id),

    // 小説情報のページの document から、作品の情報を読む。表の 1 行 = 見出し (td.label か th) と中身。
    // 見出しだけの行 (あらすじ・タグ) は、次の行が中身。作者は表の外の「作：<a href=".../user/...">名前</a>」。
    // 戻り値: {title, author, tags (原作を先頭に), status (serial | complete | short | ''), episodes, chars, r18}。表が無ければ null
    detailOf(doc) {
      const trs = doc && doc.querySelectorAll ? [...doc.querySelectorAll('tr')] : [];
      const cells = {};
      trs.forEach((tr, i) => {
        const label = tr.querySelector('td.label, th');
        if (!label) return;
        const key = label.textContent.trim();
        const value = label.nextElementSibling || (trs[i + 1] && trs[i + 1].querySelector('td'));
        if (key && value && !(key in cells)) cells[key] = value;
      });
      if (!Object.keys(cells).length) return null;
      const text = (k) => (cells[k] ? cells[k].textContent.replace(/\s+/g, ' ').trim() : '');
      const tagCell = cells['タグ'];
      const links = tagCell ? [...tagCell.querySelectorAll('a')].map((a) => a.textContent.trim()) : [];
      const tags = (links.length ? links : text('タグ').split(' ')).filter(Boolean);
      const origin = text('原作');
      // 話数: 「連載(連載中) 8話」「連載(完結) 16話」「短編 1話」
      const ep = text('話数');
      const n = ep.match(/(\d+)\s*話/);
      const status = /短編/.test(ep) ? 'short' : /完結/.test(ep) ? 'complete' : /連載/.test(ep) ? 'serial' : '';
      const chars = text('合計文字数').match(/([\d,]+)\s*文字/);
      const a = [...doc.querySelectorAll('a[href*="/user/"]')].find((x) => /(^|[\s　])作[：:]\s*$/.test((x.previousSibling && x.previousSibling.textContent) || ''));
      return {
        title: text('作品名'), author: a ? a.textContent.trim() : '', tags: [...new Set(origin ? [origin, ...tags] : tags)], status, // 原作と同じ名前のタグもある (重ねない)
        episodes: n ? Number(n[1]) : null, chars: chars ? Number(chars[1].replace(/,/g, '')) : null,
        r18: tags.some((t) => /^R-?18$/i.test(t)) || /(^|\s)R-?18(\s|$)/i.test(text('タグ')), // R-18 は R18 の作品 (R-15 は対象外)。リンクでない R-18 も見る
      };
    },

    // 作品名: 話ページは本文上の作品リンク (href="./")、目次はタイトル「作品名 - ハーメルン」
    workTitle() {
      const a = document.querySelector('#pagetitle a[href="./"], #maind a[href="./"]'); // 見出し (短編・1 話の作品の作品トップは、ページの題が「作品名 - 話名」なので見出しから読む)
      const t = a && a.textContent.trim();
      if (t && !/^目\s*次$/.test(t)) return t;
      if (/\/\d+\.html$/.test(location.pathname)) return '';
      // 作品のページ名は「作品名 - ハーメルン」。この形でなければ作品名とみなさない
      // (削除された作品のエラーのページは、ページ名がサイト名「ハーメルン - SS･小説投稿サイト-」のままで、履歴・リストにサイト名の作品が入っていた。2026-11-23)
      const m = document.title.match(/^(.+) - ハーメルン$/);
      return m ? m[1].trim() : '';
    },

    // 公式の閲覧履歴 (?mode=rireki、新しく読んだ順に 1 ページ)。1 作品 = li#rireki-idN:
    //   作品へのリンク、最後に読んだ話 (「2話」)、最新話 (「16話」) のリンクが並ぶ
    isHistoryPage: (loc) => loc.hostname === 'syosetu.org' && new URLSearchParams(loc.search).get('mode') === 'rireki',
    // 閲覧履歴の 1 ページから、作品ごとの {id, title, url, total} を取る
    parseHistory(doc) {
      return [...doc.querySelectorAll('li[id^="rireki-id"]')].map((li) => {
        const links = [...li.querySelectorAll('a[href*="/novel/"]')];
        const w = links[0] && this.parseWork(links[0].href);
        if (!w) return null;
        const eps = links.slice(1).filter((a) => { const x = this.parseWork(a.href); return x && x.id === w.id && x.episode != null; });
        const last = eps[1] && this.parseWork(eps[1].href);
        return { id: w.id, title: links[0].textContent.trim(), url: eps[0] ? eps[0].href : w.url, total: last ? last.episode : null, anchor: links[0] };
      }).filter(Boolean);
    },

    // URL → {id, url, episode}。対象外のホスト・ページは null
    parseWork(url) {
      const u = NH.parseUrl(url);
      if (!u) return null;
      // R-18 の作品は h.syosetu.org にある。作品の ID は同じなので、キーは hameln:ID のまま。
      // 作品の URL はそのホストのまま (保存の作業は作品のページのホストで話を取るので、ホストを変えると取れない)
      if (u.hostname !== 'syosetu.org' && u.hostname !== 'h.syosetu.org') return null;
      const m = u.pathname.match(WORK_RE);
      if (!m) return null;
      return { id: m[1], url: u.origin + '/novel/' + m[1] + '/', episode: m[2] ? Number(m[2]) : null };
    },

    // しおり (読みかけ) から未読のある作品を集める。同一 origin (syosetu.org) 上で実行する。
    // 未読 = 全話数 - しおり話数。次の未読は、しおりの話 (一覧のリンク先) に #nh-next を付けておき、開いたときに ui.js が「次の話」へ移る
    // (話番号が飛ぶ作品があるので、しおり話数 + 1 では外れることがある)
    async collectUpdates() {
      const items = [];
      let sawList = false;
      let truncated = false; // ページの上限で打ち切った (続きのページがある)
      const stat = { pages: 0, lis: 0, unparsed: 0, allRead: 0, head: '' }; // 開発用ログ用の数え (ページ数・作品の行・読めなかった行・未読なしの行・見出し)
      for (let page = 1; page <= NH.COLLECT_MAX_PAGES; page++) {
        // 1 ページずつ取る (2 ページ目以降は page を付ける)
        const doc = await NH.fetchListDoc(page === 1 ? this.collectUrl : this.collectUrl + '&page=' + page, page - 1);
        if (BM.head.test(doc.body.textContent)) sawList = true;
        const lis = [...doc.querySelectorAll(BM.row)];
        stat.pages++;
        stat.lis += lis.length;
        if (page === 1) stat.head = ((doc.body.textContent.match(/しおり一覧\([^)]*\)[^\n]{0,12}/) || [])[0] || '').replace(/\s+/g, ' ');
        // 作品ごとに未読を数える (未読が無いものは飛ばす)
        for (const li of lis) {
          const a = li.querySelector(BM.title);
          const m = (li.querySelector(BM.date) || {}).textContent;
          const nums = m && m.match(/(\d+)話／全(\d+)話/);
          const w = a && this.parseWork(a.href);
          if (!w || !nums) { stat.unparsed++; continue; }
          const read = Number(nums[1]);
          const total = Number(nums[2]);
          if (total <= read) { stat.allRead++; continue; } // 未読なし (しおり話数 > 全話数 の表記ゆれも含む)
          items.push({ id: w.id, title: bookmarkTitle(a), url: a.href.split('#')[0] + '#nh-next', unread: total - read, lastEp: total });
        }
        if (!lis.length || !doc.querySelector(BM.nextPage(page))) break;
        if (page === NH.COLLECT_MAX_PAGES) truncated = true;
      }
      return { ok: sawList, items, truncated, stat };
    },

    // しおりの一覧の最初のページ (未読の取り込みと同じ)
    bookmarkUrl: SIORI_ALL_URL,
    // しおりの一覧の page ページ目 (1 から) から、全部の作品 (未読の有無によらない) を読む。同一 origin (syosetu.org) の文書を渡す。
    // 戻り値: {ok (一覧のページだった), items: [{id, title, r18 (リンク先が R-18 のホスト)}], next (次のページの URL。無ければ null), lists (いつも空)}
    readBookmarks(doc, page) {
      const lis = [...doc.querySelectorAll(BM.row)];
      const items = lis.map((li) => {
        const a = li.querySelector(BM.title);
        const w = a && this.parseWork(a.href);
        return w ? { id: w.id, title: bookmarkTitle(a), r18: NH.parseUrl(a.href).hostname === R18_HOST } : null;
      }).filter(Boolean);
      const more = lis.length > 0 && !!doc.querySelector(BM.nextPage(page));
      return { ok: BM.head.test(doc.body.textContent), items, next: more ? SIORI_ALL_URL + '&page=' + (page + 1) : null, lists: [] };
    },

    // 一覧 (ランキング・検索・作者ページなど) の作品を集める。root = 探す範囲 (既定は今のページ。取ってきた別のページの document も渡せる)
    rankingItems(root = document) {
      const items = [...root.querySelectorAll('a.search_novel_title')].map((a) => {
        const clone = a.cloneNode(true);
        clone.querySelectorAll('.search_novel_order').forEach((e) => e.remove()); // 「1位 」を除く
        return { title: clone.textContent.trim(), href: a.href, anchor: a };
      });
      // トップ・作者ページ (/user/ID/) の一覧: ul.entry > li > a.idN。カード全体が 1 つのリンクで、題名のあとに「原作・連載状況・作者」の欄 (.date) が続く。
      // ボタンはリンクの中の最後に置く (外だと、ミュートでカードを隠したときにボタンだけ残る)。
      // 目次ページの話の一覧も同じ ul.entry なので、話へのリンクは除く (作品のトップへのリンクだけ)
      root.querySelectorAll('ul.entry > li > a[href]').forEach((a) => {
        const w = this.parseWork(a.href);
        if (!w || w.episode != null) return;
        const clone = a.cloneNode(true);
        clone.querySelectorAll('.date').forEach((e) => e.remove());
        items.push({ title: clone.textContent.trim(), href: a.href, anchor: a, after: a.lastElementChild || undefined });
      });
      return items;
    },
  });
})();
