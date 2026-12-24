// オフライン保存 (サイトのページ上で動く): 目次を読み、各話の本文を取り込んで、端末に保存する。
// 画面 (確認・進み具合) は ui.js が出す。ここは取り込みと保存だけ。
(function () {
  if (!window.NH || NH.offlinePlan) return;

  // 本文の要素 (前書き・本文・後書きなど) を文書の順に、<hr> で区切って 1 つの HTML にする (安全な要素だけ。NH.cleanNode は core/clean.js)
  // 文字が無くても、挿絵 (<img>) があるパート (挿絵だけの話・前書き) は残す
  NH.cleanBody = (doc, adapter) =>
    [...doc.querySelectorAll(adapter.bodySel)].map(NH.cleanNode).filter((h) => /<img\b/i.test(h) || h.replace(/<[^>]*>|\s/g, '')).join('<hr>');

  // 話の番号 (数字だけの文字列) の大小。桁が多い (カクヨムの ID) ので、数にせず、桁数→文字の順で比べる
  const epCompare = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

  // なろうの話の番号は「目次の何番目か」なので、途中の話の削除・挿入でずれる。番号が同じでも題名が変わっていたら、別の話として取り直す
  const byPosition = (adapter) => /^narou/.test(adapter.id);
  // 目次から消えた話を並びから外す上限 (これより多く外れるのは、目次を読み損ねたとみなす)
  const STALE_MAX = 3;

  // 目次のリンクから話の一覧を作る (作品の話ページへのリンクだけを、出てきた順に)。アダプターが listEpisodes を持っていればそちら
  NH.linkEpisodes = function (adapter, w, doc) {
    const seen = new Set();
    const out = [];
    doc.querySelectorAll('a[href]').forEach((a) => {
      const x = adapter.parseWork(a.href);
      if (!x || x.id !== w.id || x.episode == null) return;
      const ep = String(x.episode);
      if (seen.has(ep)) return;
      seen.add(ep);
      // ハーメルンは投稿日時 (span.date) がリンクの中にあるので、除いてからタイトルにする
      const t = a.cloneNode(true);
      t.querySelectorAll('.date, time').forEach((e) => e.remove());
      out.push({ ep, url: a.href.split('#')[0], title: t.textContent.replace(/\s+/g, ' ').trim() });
    });
    return out;
  };

  // 保存の計画: 話の一覧 (eps) から、保存済みの話を除いた「これから保存する話」を求める。
  // total は作品の全話数 (目次の全部)。キューからは選んだ話だけが来るので、そのときは total を別に渡す
  NH.offlinePlanFrom = function (adapter, w, eps, title, total, images) {
    // 保存済みの作品の情報 (あれば。話の一覧と保存日時に使う)
    const meta = NH.off.meta(adapter.id, w.id);
    const saved = new Map(((meta && meta.eps) || []).map((e) => [e.ep, e]));
    return {
      title: title || (meta && meta.title) || w.id,
      workUrl: w.url,
      eps,
      total: total || eps.length,
      images: images !== false, // 挿絵も保存する (既定)
      saved,
      // これから保存する話 (保存していない話・挿絵を取り損ねた話 (挿絵も保存するとき)。なろうは、題名が変わった話も取り直す)
      todo: eps.filter((e) => {
        const s = saved.get(e.ep);
        return !s || (images !== false && s.imgMissing > 0 && s.imgMissing < 3) || (byPosition(adapter) && e.title && s.title && s.title !== e.title);
      }),
      meta,
      dirty: false, // 今回の実行で話を保存したか (保存していなければ、更新日時を変えない)
    };
  };

  // 保存の計画: 目次を読み、保存済みの話を除いた「これから保存する話」を求める。今開いている目次ページの上で呼ぶ
  NH.offlinePlan = async function (adapter, w) {
    let eps = adapter.listEpisodes ? await adapter.listEpisodes(w) : NH.linkEpisodes(adapter, w, document);
    // 目次の無い作品 (短編): いま開いているページに本文があれば、それを 1 話として扱う
    if (!eps.length && NH.cleanBody(document, adapter)) {
      eps = [{ ep: '0', url: location.href.split('#')[0], title: adapter.workTitle ? adapter.workTitle() : w.id, doc: document }];
    }
    return NH.offlinePlanFrom(adapter, w, eps, adapter.workTitle && adapter.workTitle());
  };

  // 挿絵 1 枚を取って端末に保存する。保存できたら {name, bytes}、取れなかったら null。確認画面 (403 / 429 / 503) は話と同じく NH.CHALLENGE で止める
  // 本文と同じサイトにある挿絵は、ページの中で fetch して取る (WebView の通信なので、Cloudflare に止められない。アプリ自身の通信は 403 になる)。
  // ほかのサイトにある挿絵は、ページからは CORS で読めないので、アプリが取る
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // OfflineStore.MAX_IMAGE_BYTES と同じ
  // Blob を base64 の文字列にする (大きいので、分けて文字列にする)
  const toBase64 = async (blob) => {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  };
  // 挿絵を、このページの通信で取って保存する (本文と同じサイトの挿絵)
  async function fetchImageHere(site, id, url) {
    let res;
    try { res = await fetch(url, { credentials: 'include' }); } catch (x) { return null; }
    // 確認画面・アクセス制限なら、話と同じく止める (呼び出し側で休止にする)
    if ([403, 429, 503].includes(res.status)) throw new Error(NH.CHALLENGE);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > MAX_IMAGE_BYTES) return null;
    const got = NH.off.saveImageData(site, id, url, await toBase64(blob));
    return got.name ? got : null;
  }
  // 挿絵の取り方を振り分ける (同じサイトはページから、別のサイトはアプリが取る)
  async function fetchImage(site, id, url) {
    if (new URL(url).origin === location.origin) return fetchImageHere(site, id, url);
    const got = await NH.off.saveImage(site, id, url, location.href);
    if (got.error === 'challenge') throw new Error(NH.CHALLENGE);
    return got.name ? got : null;
  }

  // 1 話を取り込む (まだ保存しない)。見積もりの見本にも使うので、取り込んだ内容は e.rec に残す
  // withImages = true なら挿絵も端末に保存する。挿絵なしで取り込んだ結果は、挿絵ありとして使い回さない (作り直す)
  NH.offlineGet = async function (adapter, w, e, withImages) {
    const want = !!withImages;
    if (e.rec && !!e.rec.withImages === want) return e.rec;
    const doc = e.doc || (await NH.fetchDoc(e.url));
    // 挿絵: <img> と、アダプターが示す画像へのリンク (imageLinkSel。ハーメルンの「【挿絵表示】」)。<img> を含むリンクは <img> の方だけ数える
    const imgs = [...doc.querySelectorAll(adapter.bodySel)].flatMap((b) => [
      ...b.querySelectorAll('img'),
      ...(adapter.imageLinkSel ? [...b.querySelectorAll(adapter.imageLinkSel)].filter((a) => !a.querySelector('img')) : []),
    ]);
    // 挿絵の数と容量 (保存できたものだけ数える)
    let imgBytes = 0, saved = 0;
    if (want) {
      const seen = new Map(); // 同じ話の中で同じ挿絵は 1 回だけ取る
      const counted = new Set(); // 容量と件数は、保存した挿絵 1 枚ごとに 1 回だけ数える
      for (const img of imgs) {
        // 遅延読み込みの代わりの画像 (data: ・loading) が src にあるときは、本物の data-src などを使う
        const s0 = img.getAttribute('src') || '';
        const lazy = !s0 || /^data:|placeholder|loading/i.test(s0);
        const src = (lazy && (img.getAttribute('data-src') || img.getAttribute('data-original'))) || s0 || (img.tagName === 'A' ? img.getAttribute('href') : '') || '';
        let url;
        try { url = new URL(src, e.url).href; } catch (x) { continue; }
        url = url.replace(/^http:/, 'https:'); // 平文の通信は使わない (ImageSaver も https だけ)。画像の置き場所は https でも開ける
        if (adapter.imageUrl) url = adapter.imageUrl(url); // サイトごとの取りに行く URL (ハーメルンは転送先を直接)
        if (!/^https?:\/\//.test(url)) continue;
        if (!seen.has(url)) seen.set(url, await fetchImage(adapter.id, w.id, url));
        const got = seen.get(url);
        if (!got) continue;
        img.setAttribute('data-nh-local', 'img/' + got.name);
        if (!counted.has(url)) { counted.add(url); imgBytes += got.bytes; saved++; }
      }
    }
    // 本文を安全な HTML にする (本文が無ければ失敗にする)。挿絵だけの話で、挿絵を保存しない (設定でオフ・取れなかった) ときは、空にならないよう、その旨の 1 行にする
    // (保存しない <img> は cleanNode が落とすので、そのままだと「本文が見つかりません」になり、続けて 3 話あると作品ごと止まっていた)
    const html = NH.cleanBody(doc, adapter) || (imgs.length ? '<p>(挿絵だけの話です。挿絵は保存されていません)</p>' : '');
    if (!html) throw new Error('本文が見つかりません');
    e.rec = { ep: e.ep, title: e.title, url: e.url, html, at: Date.now(), withImages: want, imgCount: imgs.length, imgSaved: saved };
    // 容量の見積もり: 本文 (JSON) の大きさと、保存した挿絵のバイト数
    e.bytes = new Blob([JSON.stringify(e.rec)]).size + imgBytes;
    return e.rec;
  };

  // 取り込んだ 1 話を端末に保存する
  NH.offlineStore = function (adapter, w, plan, e) {
    if (!NH.off.putEpisode(adapter.id, w.id, e.ep, e.rec)) throw new Error('保存できません');
    // imgMissing = 挿絵を保存する設定なのに、取れなかった挿絵がある回数 (次の保存で取り直す。3 回までで諦める = 消えた挿絵を毎回取りに行かない。offlinePlanFrom の todo)
    const missing = e.rec.withImages && e.rec.imgSaved < e.rec.imgCount;
    const tries = missing ? ((plan.saved.get(e.ep) || {}).imgMissing || 0) + 1 : 0;
    plan.saved.set(e.ep, { ep: e.ep, title: e.title, url: e.url, ...(tries ? { imgMissing: tries } : {}) });
    plan.dirty = true;
    delete e.rec; // 保存したぶんはメモリから手放す
  };

  // 選んだ話を 1 話ずつ取り込んで保存する (画面は持たない。進み具合は hooks で知らせる)。
  // hooks: { shouldStop(): bool, wait(): Promise (一時停止のあいだ待つ), onEpisode(e, state) } 。戻り値の state: {ok, fails, failedTotal, bytes, blocked, lastErr}
  // 止められたら (確認画面・続けて 3 回の失敗・中止) そこで終わる。保存済みの話は次に飛ばすので、開き直せば続きから。
  NH.offlineRun = async function (adapter, w, plan, chosen, hooks = {}) {
    const st = { ok: 0, fails: 0, failedTotal: 0, bytes: 0, blocked: false, lastErr: '' };
    const stopped = () => !!(hooks.shouldStop && hooks.shouldStop());
    for (let i = 0; i < chosen.length && !stopped(); i++) {
      if (hooks.wait) await hooks.wait(); // 一時停止・Wi-Fi 待ちの間はここで止まる
      if (stopped()) break;
      const e = chosen[i];
      const net = !e.rec; // 見本の 1 話はもう取り込んである (通信しない)
      try {
        await NH.offlineGet(adapter, w, e, plan.images);
        st.bytes += e.bytes;
        NH.offlineStore(adapter, w, plan, e);
        st.fails = 0;
        if (++st.ok % 5 === 0) NH.offlineCommit(adapter, w, plan); // 成功した直後だけ (失敗のたびに書き直さない)
      } catch (err) {
        st.lastErr = (err && err.message) || '';
        if (st.lastErr === NH.CHALLENGE) { st.blocked = true; NH.markRest(adapter.id); break; }
        // 回線が切れていた: 失敗に数えず、つながるのを待って (hooks.wait) 同じ話を取り直す
        if (hooks.offline && hooks.offline()) { i--; continue; }
        st.failedTotal++;
        if (++st.fails >= 3) break; // 続けて失敗するなら、ログイン切れなどなのでやめる
      }
      // 1 話ぶんの進みを知らせる (画面・通知の表示に使う)
      if (hooks.onEpisode) hooks.onEpisode(e, st);
      // 通信した話のあとは間をあける (サイトに続けてアクセスしない)
      if (net && i < chosen.length - 1 && !stopped()) await NH.pause();
    }
    NH.offlineCommit(adapter, w, plan);
    return st;
  };

  // 保存した話の並びと作品の情報 (meta) を書く。目次の順に並べ、目次から消えた話は最後に残す。
  // キューからは選んだ話だけが plan.eps に入る (全話より少ない) ので、そのときは目次の順が分からない: plan.order (話の ID の目次の順) があればそれ、
  // 無ければ番号 (数字) の順に並べる。カクヨムの ID は年代で桁数が違い、番号の順は目次の順にならない
  NH.offlineCommit = function (adapter, w, plan) {
    if (!plan.saved.size && !plan.meta) return true; // 1 話も保存していなくて、以前の保存も無いなら、空の作品 (0 話) を作らない
    let order;
    const all = [...plan.saved.values()];
    if (plan.order && plan.order.length) {
      // 目次の順が分かっている (offline-bg.js)。目次から消えた話は、保存した順のまま最後に残す
      const at = new Map(plan.order.map((ep, i) => [ep, i]));
      const rank = (e) => (at.has(e.ep) ? at.get(e.ep) : plan.order.length);
      order = all.sort((a, b) => rank(a) - rank(b));
    } else if (plan.eps.length < plan.total && all.every((e) => /^\d+$/.test(e.ep))) {
      order = all.sort((a, b) => epCompare(a.ep, b.ep));
    } else {
      order = plan.eps.filter((e) => plan.saved.has(e.ep)).map((e) => plan.saved.get(e.ep));
      const known = new Set(order.map((e) => e.ep));
      const gone = all.filter((e) => !known.has(e.ep));
      // なろうは話の番号 = 目次の位置なので、作者が話を消すと、最後の番号の話が古い写しのまま残る (99 話になったのに 100 が残る)。
      // 目次の最後より後ろの番号の話だけ並びから外す (ファイルは消さない)。目次を読み損ねたとき (大量に外れる) は外さない
      const last = Math.max(0, ...plan.eps.map((e) => (/^\d+$/.test(e.ep) ? +e.ep : 0)));
      const stale = byPosition(adapter) && last > 0 ? gone.filter((e) => /^\d+$/.test(e.ep) && +e.ep > last) : [];
      const drop = stale.length && stale.length <= STALE_MAX ? new Set(stale) : new Set();
      gone.forEach((e) => { if (!drop.has(e)) order.push(e); });
    }
    const now = Date.now();
    // 更新日時: 今回保存したときだけ新しくする (そうでなければ前のまま)
    const at = plan.dirty || !(plan.meta && plan.meta.updatedAt) ? now : plan.meta.updatedAt;
    // 作品の情報を書く (sub は、あれば引き継ぐ)
    return NH.off.putMeta(adapter.id, w.id, NH.withSub({
      site: adapter.id, id: w.id, title: plan.title, url: plan.workUrl,
      savedAt: (plan.meta && plan.meta.savedAt) || now, updatedAt: at, total: plan.total, eps: order,
      images: plan.images !== false, // 挿絵を保存したか (自動更新が引き継ぐ)
      ...(plan.meta && plan.meta.sub ? { sub: plan.meta.sub } : {}),
    }));
  };
})();
