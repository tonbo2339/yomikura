// offline.js (保存のループ NH.offlineRun) の単体テスト。実行: node app/src/test/js/offline.test.mjs (Node 18 以上)
// 端末の保存 (NHOffline) と通信 (fetch) の代わりを、このファイルで用意する
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// 確かめる対象の offline.js の場所。読み込んで、仮の大域の中で動かす。
const OFFLINE = fileURLToPath(new URL('../../main/assets/js/offline/offline.js', import.meta.url));

// 1 回の取り込み (fetch) の結果を決める。status を省くと 200 (本文あり)。challenge なら確認画面
function makeEnv({ status = 200, meta = null, fetchFor = null, imageFor = null } = {}) {
  const log = { stored: [], meta: [], rest: [], fetched: 0, urls: [], images: [], data: [], imageFor };
  // 保存 (NH.off = NHOffline の代わり) と通信の仮の NH。呼ばれた内容は log に記録する。
  const NH = {
    CHALLENGE: 'challenge',
    sleep: async () => {},
    pause: async () => {}, // 本物は 1.5〜3 秒待つ (core/fetch.js の NH.pause)。テストでは待たない
    withSub: (x) => x,
    cleanNode: () => '<p>本文</p>',
    markRest: (id) => log.rest.push(id),
    isChallenge: () => false,
    // core/fetch.js の NH.fetchDoc と同じ働き (その検査は core.test.mjs)。ここでは fetch の代わりを通す
    fetchDoc: async (url) => {
      const res = await ctx.fetch(url, { credentials: 'include' });
      const doc = new ctx.DOMParser().parseFromString(await res.text(), 'text/html');
      if ([403, 429, 503].includes(res.status)) throw new Error('challenge');
      if (!res.ok) throw new Error('http ' + res.status);
      return doc;
    },
    // 挿絵: 保存した名前を記録する (実際の保存は OfflineStore が確かめる)

    off: {
      putEpisode: (site, id, ep, rec) => { log.stored.push(ep); return true; },
      putMeta: (site, id, meta) => { log.meta.push(meta); return true; },
      meta: () => meta,
      // ページの中で取った挿絵 (base64) の保存。名前は saveImage と同じ決め方
      saveImageData: (site, id, url, base64) => {
        const bytes = Buffer.from(base64, 'base64');
        if (bytes[0] !== 0xff) return {}; // JPEG だけ通す (本物は ImageSaver.kindOf が種類を確かめる)
        const name = 'i' + url.length.toString(16).padStart(8, '0') + '.jpg';
        log.images.push(name);
        log.data.push({ url, bytes: bytes.length });
        return { name, bytes: bytes.length };
      },
      saveImage: (site, id, url, referer) => {
        const r = log.imageFor ? log.imageFor(url) : { status: 200, ok: true, type: 'image/jpeg', bytes: 50 };
        if (r.status === 403 || r.status === 429 || r.status === 503) return { error: 'challenge' };
        if (!r.ok || r.type !== 'image/jpeg' || r.bytes > 8 * 1048576) return {};
        const name = 'i' + url.length.toString(16).padStart(8, '0') + '.jpg';
        log.images.push(name);
        return { name, bytes: r.bytes };
      },
    },
  };
  // スクリプトの大域 (fetch・DOMParser・location など) の仮の物。
  const ctx = {
    window: null,
    NH,
    DOMParser: class { parseFromString() { return { querySelectorAll: () => [{}], title: '' }; } },
    Blob,
    URL,
    JSON,
    Date,
    Math,
    console,
    document: { querySelectorAll: () => [], body: null },
    location: { href: 'https://example.test/work/1/', origin: 'https://example.test' },
    btoa: (x) => Buffer.from(x, 'binary').toString('base64'),
    Uint8Array,
    String,
    fetch: async (url) => {
      log.fetched++;
      log.urls.push(url);
      const special = fetchFor && fetchFor(url);
      if (special) return special;
      return { status, ok: status < 400, text: async () => '<html></html>' };
    },
  };
  // window を自分自身にして、ページと同じ大域の形にする。
  ctx.window = ctx;
  vm.createContext(ctx);
  // offline.js を仮の大域の中で動かし、NH.offlineRun などを定義させる。
  vm.runInContext(fs.readFileSync(OFFLINE, 'utf8'), ctx);
  return { NH, log };
}

// 作品・話・アダプターの仮の値 (アダプターは narou として扱う)。
const adapter = { id: 'narou', bodySel: '.body' };
const w = { id: '1', url: 'https://example.test/work/1/' };
// 取り込み済みの話 (doc を持つ) を並べる。doc があれば通信しない
const emptyBody = () => ({ nodeType: 1, tagName: 'DIV', childNodes: [], querySelectorAll: () => [] });
const eps = (n) => Array.from({ length: n }, (_, i) => ({ ep: String(i + 1), url: 'https://example.test/work/1/' + (i + 1), title: '第' + (i + 1) + '話', doc: { querySelectorAll: () => [emptyBody()] } }));
// 保存の計画 (offlinePlan の結果) の形を仮に作る。todo は渡された話の全部。
const planOf = (NH, list) => ({ title: '作品', workUrl: w.url, eps: list, saved: new Map(), todo: list, meta: null });
// 通信が必要な話 (doc なし) は、fetch の結果で成功・失敗が決まる
const netEps = (n) => eps(n).map((e) => ({ ...e, doc: undefined }));

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('全部取り込めたら、話の数と容量を数えて保存する', async () => {
  const { NH, log } = makeEnv();
  const list = eps(3);
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list);
  assert.equal(st.ok, 3);
  assert.equal(st.failedTotal, 0);
  assert.equal(st.blocked, false);
  assert.deepEqual(log.stored, ['1', '2', '3']);
  assert.ok(st.bytes > 0);
});

test('shouldStop で、次の話から先へ進まない (保存済みはそのまま)', async () => {
  const { NH, log } = makeEnv();
  const list = eps(5);
  let n = 0;
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list, {
    shouldStop: () => n >= 2,
    onEpisode: () => { n++; },
  });
  assert.equal(st.ok, 2);
  assert.deepEqual(log.stored, ['1', '2']);
});

test('onEpisode は話ごとに呼ばれ、進み具合 (ok) が増えていく', async () => {
  const { NH } = makeEnv();
  const list = eps(3);
  const seen = [];
  await NH.offlineRun(adapter, w, planOf(NH, list), list, { onEpisode: (e, s) => seen.push([e.ep, s.ok]) });
  assert.deepEqual(seen, [['1', 1], ['2', 2], ['3', 3]]);
});

test('確認画面 (403) は休止して止める。確認画面の話は保存しない', async () => {
  const { NH, log } = makeEnv({ status: 403 });
  const list = netEps(3);
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list);
  assert.equal(st.blocked, true);
  assert.equal(st.ok, 0);
  assert.equal(st.lastErr, 'challenge');
  assert.deepEqual(log.rest, ['narou']);
  assert.equal(log.fetched, 1); // 止まったら次の話は取りに行かない
});

// 回線切れの失敗は失敗の数に入れず、つながったあとに同じ話を取り直す (取り直しの分だけ fetch が増える)。
test('回線が切れている間の失敗は数えず、つながってから同じ話を取り直す', async () => {
  let down = 4; // はじめの 4 回は、回線が切れていて失敗する
  let offline = false; // 窓口の offline() が返す値 (切れて失敗したあと、取り直す前に、つながったことにする)
  const { NH, log } = makeEnv({ fetchFor: () => {
    if (down > 0) { down--; offline = true; return { status: 500, ok: false, text: async () => '' }; }
    return null;
  } });
  // つながったあとの取り込みは、本文のある話にする (この試験の DOMParser の代わりは本文を持たないため)
  const fetchDoc = NH.fetchDoc;
  NH.fetchDoc = async (url) => { await fetchDoc(url); return { querySelectorAll: () => [emptyBody()] }; };
  const list = netEps(2);
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list, {
    offline: () => offline,
    wait: async () => { offline = false; }, // つながるまで待つ
  });
  assert.equal(st.ok, 2);
  assert.equal(st.failedTotal, 0);
  assert.equal(log.fetched, 6);
  assert.deepEqual(log.stored, ['1', '2']);
});

test('続けて 3 回失敗したら止める (1 回目の失敗では止まらない)', async () => {
  const { NH, log } = makeEnv({ status: 500 });
  const list = netEps(5);
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list);
  assert.equal(st.fails, 3);
  assert.equal(st.failedTotal, 3);
  assert.equal(st.blocked, false);
  assert.equal(log.fetched, 3);
  assert.deepEqual(log.rest, []); // 確認画面ではないので休止はしない
});

test('最後に目次 (meta) を書く。途中で止まっても、保存済みの話は残る。1 話も保存していなくて、以前の保存も無いときは、空の作品を作らない', async () => {
  const { NH, log } = makeEnv();
  const list = eps(2);
  await NH.offlineRun(adapter, w, planOf(NH, list), list, { shouldStop: () => true });
  assert.equal(log.meta.length, 0); // 1 話も保存していない (以前の保存も無い) ので、meta を書かない
  assert.deepEqual(log.stored, []);
});
// 1 話も新しく保存しなくても、以前の保存があれば目次の更新 (meta) は書く。
test('以前の保存がある作品は、1 話も新しく保存しなくても meta を書く (目次の更新を残す)', async () => {  const { NH, log } = makeEnv();  const list = eps(2);  const plan = { ...planOf(NH, list), meta: { eps: [{ ep: '1' }], title: '保存済み' } };  await NH.offlineRun(adapter, w, plan, list, { shouldStop: () => true });  assert.equal(log.meta.length, 1);});

test('wait は話ごとに呼ばれ、止まっている間は次の話へ進まない', async () => {
  const { NH, log } = makeEnv();
  const list = eps(3);
  let waits = 0;
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list, { wait: async () => { waits++; } });
  assert.equal(waits, 3);
  assert.equal(st.ok, 3);
  assert.deepEqual(log.stored, ['1', '2', '3']);
});

test('wait の途中で中止されたら、その話は保存しない', async () => {
  const { NH, log } = makeEnv();
  const list = eps(3);
  let stop = false;
  const st = await NH.offlineRun(adapter, w, planOf(NH, list), list, {
    shouldStop: () => stop,
    wait: async () => { stop = true; }, // 待っている間に中止された
  });
  assert.equal(st.ok, 0);
  assert.deepEqual(log.stored, []);
});

test('offlinePlanFrom: 保存済みの話を除き、全話数 (total) を渡せる', () => {
  const { NH } = makeEnv({ meta: { eps: [{ ep: '1' }, { ep: '2' }], title: '保存済みの題名' } });
  const list = eps(4);
  const plan = NH.offlinePlanFrom(adapter, w, list, '', 10);
  assert.deepEqual(plan.todo.map((e) => e.ep), ['3', '4']);
  assert.equal(plan.total, 10);
  assert.equal(plan.title, '保存済みの題名'); // 題名が空なら保存済みの題名
  assert.equal(NH.offlinePlanFrom(adapter, w, list, '題', undefined).total, 4); // 省けば話の数
});

test('一部の話だけ選んで保存しても、保存した話は番号の順に並ぶ (11〜12 を 1〜2 のあとに保存)', async () => {
  const { NH, log } = makeEnv({ meta: { eps: [{ ep: '1', title: 'a' }, { ep: '2', title: 'b' }], title: '作品', updatedAt: 5 } });
  const list = eps(12).slice(10); // 11, 12 だけ (キューから来る選んだ話)
  const plan = NH.offlinePlanFrom(adapter, w, list, '作品', 12);
  await NH.offlineRun(adapter, w, plan, plan.todo);
  assert.deepEqual([...log.meta.at(-1).eps.map((e) => e.ep)], ['1', '2', '11', '12']);
});

test('カクヨム: 一部の話だけ保存しても、目次の順が分かっていれば、その順に並ぶ (話の ID は年代で桁数が違い、番号の順にならない)', async () => {
  const A = '1177354054880000001', B = '16816452218000000002', C = '822139836000000003'; // 目次の順
  const { NH, log } = makeEnv({ meta: { eps: [{ ep: A, title: 'a' }, { ep: B, title: 'b' }], title: '作品', updatedAt: 5 } });
  const kaku = { ...adapter, id: 'kakuyomu' };
  const plan = NH.offlinePlanFrom(kaku, w, [{ ...eps(1)[0], ep: C, title: 'c' }], '作品', 3);
  plan.order = [A, B, C];
  await NH.offlineRun(kaku, w, plan, plan.todo);
  assert.deepEqual([...log.meta.at(-1).eps.map((e) => e.ep)], [A, B, C]);
});

test('なろう: 番号が同じでも題名が変わった話は、別の話として取り直す (途中の話が消えて番号がずれた)', () => {
  const { NH } = makeEnv({ meta: { eps: [{ ep: '1', title: '第1話' }, { ep: '2', title: '古い2話' }], title: '作品' } });
  const list = eps(2).map((e, i) => (i === 1 ? { ...e, title: '新しい2話' } : e));
  assert.deepEqual(NH.offlinePlanFrom(adapter, w, list, '').todo.map((e) => e.ep), ['2']);
  // ハーメルン・カクヨムの番号は話そのものの ID なので、題名が変わっても取り直さない
  assert.deepEqual(NH.offlinePlanFrom({ ...adapter, id: 'kakuyomu' }, w, list, '').todo.map((e) => e.ep), []);
});

test('なろう: 話が消えて目次が短くなったら、目次の最後より後ろの番号の古い話を並びから外す。大量に外れるとき (目次の読み損ね) と、なろう以外では外さない', () => {
  const metaOf = (n) => ({ eps: eps(n).map(({ ep, title }) => ({ ep, title })), title: '作品' });
  const commit = (site, n, toc) => {
    const { NH, log } = makeEnv({ meta: metaOf(n) });
    NH.offlineCommit({ ...adapter, id: site }, w, NH.offlinePlanFrom({ ...adapter, id: site }, w, eps(toc), ''));
    return log.meta.at(-1).eps.map((e) => e.ep);
  };
  assert.deepEqual(commit('narou', 100, 99).at(-1), '99'); // 100 を外す
  assert.equal(commit('narou', 100, 99).length, 99);
  assert.equal(commit('narou', 100, 20).length, 100); // 80 話も外れるのは読み損ね: 残す
  assert.deepEqual(commit('kakuyomu', 100, 99).at(-1), '100'); // 番号が話の ID のサイトは残す
});

test('何も保存しなかった実行では、更新日時を変えない', async () => {
  const { NH, log } = makeEnv({ meta: { eps: [{ ep: '1', title: '第1話' }], title: '作品', updatedAt: 5 } });
  const plan = NH.offlinePlanFrom(adapter, w, eps(1), '作品');
  await NH.offlineRun(adapter, w, plan, plan.todo);
  assert.equal(log.meta.at(-1).updatedAt, 5);
});


// 挿絵のある話: 挿絵はアプリの中で取って保存し、本文は保存した名前で指す。文字だけの話は挿絵を取りに行かない
// 挿絵 (img) の仮の要素。src だけを持つ。
const imgEl = (src) => ({ nodeType: 1, tagName: 'IMG', childNodes: [], getAttribute: (k) => (k === 'src' ? src : null), setAttribute() {} });
// 本文の仮の要素。querySelectorAll('img') で渡した挿絵を返す。
const bodyWith = (imgs) => {
  const body = { nodeType: 1, tagName: 'DIV', childNodes: [{ nodeType: 3, nodeValue: '本文' }, ...imgs] };
  body.querySelectorAll = (sel) => (sel === 'img' ? imgs : []);
  return body;
};
// 本文 (.body) だけを返す仮の document。
const docWith = (imgs) => ({ querySelectorAll: (sel) => (sel === '.body' ? [bodyWith(imgs)] : []) });
const epWith = (imgs) => ({ ep: '1', url: 'https://example.test/work/1/1/', title: '第1話', doc: docWith(imgs) });
// 取得の成功 (画像の応答) の仮の値。
const ok = (bytes = 100, type = 'image/jpeg') => ({ status: 200, ok: true, type, bytes });

test('挿絵あり: 取って保存し、本文は保存した名前で指す', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ok() });
  const e = epWith([imgEl('https://img.example.net/a.jpg'), imgEl('https://img.example.net/b.jpg')]);
  const rec = await NH.offlineGet(adapter, w, e, true);
  assert.equal(rec.withImages, true);
  assert.equal(rec.imgSaved, 2);
  assert.equal(log.images.length, 2);
  assert.ok(log.images.every((n) => /^i[0-9a-f]{8}\.jpg$/.test(n)));
  assert.ok(e.bytes > 200); // 挿絵の大きさも容量に入る
});

test('挿絵あり: 同じ挿絵は 1 回だけ取る。画像でない物・大きすぎる物は保存しない', async () => {
  const { NH, log } = makeEnv({ imageFor: (url) => {
    if (url.endsWith('/svg.svg')) return ok(10, 'image/svg+xml');
    if (url.endsWith('/big.jpg')) return ok(9 * 1048576);
    if (url.endsWith('/html.jpg')) return ok(10, 'text/html');
    return ok(50);
  } });
  const e = epWith([imgEl('https://img.example.net/a.jpg'), imgEl('https://img.example.net/a.jpg'), imgEl('https://img.example.net/svg.svg'), imgEl('https://img.example.net/big.jpg'), imgEl('https://img.example.net/html.jpg')]);
  const rec = await NH.offlineGet(adapter, w, e, true);
  assert.equal(rec.imgSaved, 1);
  assert.equal(log.images.length, 1);
});

test('挿絵の取得で確認画面 (403) が出たら、話ごと止める', async () => {
  const { NH } = makeEnv({ imageFor: () => ({ status: 403, ok: false }) });
  await assert.rejects(NH.offlineGet(adapter, w, epWith([imgEl('https://img.example.net/a.jpg')]), true), (err) => err.message === NH.CHALLENGE);
});

// 画像へのリンク (ハーメルンの「【挿絵表示】」): アダプターの imageLinkSel で見つけて、画像として取る
const linkEl = (href, withImg = false) => {
  const marks = {};
  return { nodeType: 1, tagName: 'A', childNodes: [], marks, getAttribute: (k) => (k === 'href' ? href : null), setAttribute: (k, v) => { marks[k] = v; }, querySelector: () => (withImg ? {} : null) };
};
// 画像へのリンク (a.pic) を持つ仮の本文。
const linkDoc = (imgs, links) => ({ querySelectorAll: (sel) => (sel === '.body' ? [{ nodeType: 1, tagName: 'DIV', childNodes: [{ nodeType: 3, nodeValue: '本文' }], querySelectorAll: (s) => (s === 'img' ? imgs : s === 'a.pic' ? links : []) }] : []) });
const linkAdapter = { id: 'hameln', bodySel: '.body', imageLinkSel: 'a.pic' };

test('挿絵のリンク: リンク先の画像を取り (http は https にして)、保存した印を付ける', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ok() });
  const a = linkEl('http://syosetu.org/img/user/v2/1/2/3.jpg');
  const e = { ep: '1', url: 'https://syosetu.org/novel/1/1.html', title: '第1話', doc: linkDoc([], [a]) };
  const rec = await NH.offlineGet(linkAdapter, w, e, true);
  assert.equal(rec.imgCount, 1);
  assert.equal(rec.imgSaved, 1);
  assert.match(a.marks['data-nh-local'], /^img\/i[0-9a-f]{8}\.jpg$/);
  assert.equal(log.images.length, 1);
});

test('挿絵のリンク: 取るのは https だけ (http のリンクは https で取りに行く)', async () => {
  const urls = [];
  const { NH } = makeEnv({ imageFor: (u) => { urls.push(u); return ok(); } });
  const e = { ep: '1', url: 'https://syosetu.org/novel/1/1.html', title: '第1話', doc: linkDoc([], [linkEl('http://syosetu.org/img/user/a.jpg'), linkEl('//syosetu.org/img/user/b.jpg')]) };
  await NH.offlineGet(linkAdapter, w, e, true);
  assert.deepEqual(urls, ['https://syosetu.org/img/user/a.jpg', 'https://syosetu.org/img/user/b.jpg']);
});

test('挿絵のリンク: アダプターの imageUrl で、取りに行く URL を変えられる (名前も変えた URL で決まる)', async () => {
  const urls = [];
  const { NH } = makeEnv({ imageFor: (u) => { urls.push(u); return ok(); } });
  const a = { ...linkAdapter, imageUrl: (u) => u.replace('//syosetu.org/img/', '//img.syosetu.org/img/') };
  await NH.offlineGet(a, w, { ep: '1', url: 'https://syosetu.org/novel/1/1.html', title: '第1話', doc: linkDoc([], [linkEl('http://syosetu.org/img/user/a.jpg')]) }, true);
  assert.deepEqual(urls, ['https://img.syosetu.org/img/user/a.jpg']);
});

test('挿絵のリンク: 画像を含むリンクは、画像の方だけ数える。挿絵なしの取り込みでは取りに行かない', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ok() });
  const e = { ep: '1', url: 'https://syosetu.org/novel/1/1.html', title: '第1話', doc: linkDoc([imgEl('https://img.example.net/a.jpg')], [linkEl('http://syosetu.org/img/user/a.jpg', true)]) };
  const plain = await NH.offlineGet(linkAdapter, w, e, false);
  assert.equal(plain.imgCount, 1); // 画像を含むリンクは数えない
  assert.equal(log.images.length, 0);
});

test('挿絵のリンク: imageLinkSel を持たないサイトは、リンクを画像として扱わない', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ok() });
  const e = { ep: '1', url: 'https://example.test/work/1/1/', title: '第1話', doc: linkDoc([], [linkEl('http://example.test/x.jpg')]) };
  const rec = await NH.offlineGet({ id: 'narou', bodySel: '.body' }, w, e, true);
  assert.equal(rec.imgCount, 0);
  assert.equal(log.images.length, 0);
});

// 本文と同じサイトの挿絵: ページの fetch (WebView の通信) で取り、中身を窓口へ渡して保存する。アプリ自身の通信 (saveImage) は使わない
const jpegBlob = (n = 4) => ({ size: n, arrayBuffer: async () => Uint8Array.from([0xff, 0xd8, 0xff, ...new Array(n - 3).fill(1)]).buffer });
// ページの fetch の仮の応答。同じサイトの https://example.test/img/ の URL だけ応答する。
const here = (url) => (url.startsWith('https://example.test/img/') ? { status: 200, ok: true, blob: async () => jpegBlob() } : null);

test('同じサイトの挿絵: ページの fetch で取って、中身を渡して保存する (アプリの通信は使わない)', async () => {
  let native = 0;
  const { NH, log } = makeEnv({ fetchFor: here, imageFor: () => { native++; return ok(); } });
  const a = linkEl('http://example.test/img/user/1.jpg');
  const rec = await NH.offlineGet({ id: 'hameln', bodySel: '.body', imageLinkSel: 'a.pic' }, w, { ep: '1', url: 'https://example.test/novel/1/1.html', title: '第1話', doc: linkDoc([], [a]) }, true);
  assert.equal(rec.imgSaved, 1);
  assert.deepEqual(log.urls, ['https://example.test/img/user/1.jpg']); // https で取る
  assert.equal(log.data.length, 1);
  assert.equal(log.data[0].bytes, 4);
  assert.equal(native, 0);
  assert.match(a.marks['data-nh-local'], /^img\/i[0-9a-f]{8}\.jpg$/);
});

test('同じサイトの挿絵: 確認画面 (403) なら話ごと止める。404 なら挿絵だけ飛ばす。大きすぎる物は取らない', async () => {
  const hameln = { id: 'hameln', bodySel: '.body', imageLinkSel: 'a.pic' };
  const epOf = (href) => ({ ep: '1', url: 'https://example.test/novel/1/1.html', title: '第1話', doc: linkDoc([], [linkEl(href)]) });
  let r = makeEnv({ fetchFor: (u) => (u.endsWith('/403.jpg') ? { status: 403, ok: false } : null) });
  await assert.rejects(r.NH.offlineGet(hameln, w, epOf('https://example.test/img/user/403.jpg'), true), (err) => err.message === r.NH.CHALLENGE);
  r = makeEnv({ fetchFor: (u) => (u.endsWith('/gone.jpg') ? { status: 404, ok: false } : null) });
  const rec = await r.NH.offlineGet(hameln, w, epOf('https://example.test/img/user/gone.jpg'), true);
  assert.equal(rec.imgSaved, 0);
  assert.equal(r.log.data.length, 0);
  r = makeEnv({ fetchFor: () => ({ status: 200, ok: true, blob: async () => ({ size: 9 * 1048576, arrayBuffer: async () => { throw new Error('読まない'); } }) }) });
  assert.equal((await r.NH.offlineGet(hameln, w, epOf('https://example.test/img/user/big.jpg'), true)).imgSaved, 0);
});

test('別のサイトの挿絵 (CORS でページから読めない物) は、アプリが取る', async () => {
  let page = 0;
  const { NH, log } = makeEnv({ fetchFor: () => { page++; return null; }, imageFor: () => ok() });
  const rec = await NH.offlineGet({ id: 'narou', bodySel: '.body' }, w, epWith([imgEl('https://img1.mitemin.net/x/y.jpg')]), true);
  assert.equal(rec.imgSaved, 1);
  assert.equal(page, 0); // ページの fetch は使わない
  assert.equal(log.images.length, 1);
  assert.equal(log.data.length, 0);
});

test('挿絵が取れなくても、話は保存できる (挿絵だけ飛ばす)', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ({ status: 404, ok: false }) });
  const rec = await NH.offlineGet(adapter, w, epWith([imgEl('https://img.example.net/gone.jpg')]), true);
  assert.equal(rec.imgSaved, 0);
  assert.equal(log.images.length, 0);
  assert.ok(rec.html.includes('本文'));
});

test('挿絵なし: 挿絵を取りに行かない。挿絵ありの取り込みは使い回さず作り直す', async () => {
  const { NH, log } = makeEnv({ imageFor: () => ok() });
  const e = epWith([imgEl('https://img.example.net/a.jpg')]);
  const plain = await NH.offlineGet(adapter, w, e, false);
  assert.equal(plain.withImages, false);
  assert.equal(log.images.length, 0);
  const withImg = await NH.offlineGet(adapter, w, e, true);
  assert.equal(withImg.withImages, true);
  assert.equal(log.images.length, 1);
});

test('挿絵だけの話: 挿絵を保存しなくても、失敗にせず 1 行の案内で保存する', async () => {
  const { NH } = makeEnv({ imageFor: () => ok() });
  NH.cleanNode = () => ''; // 保存しない <img> は落ちて、本文が空になる
  const rec = await NH.offlineGet(adapter, w, epWith([imgEl('https://img.example.net/a.jpg')]), false);
  assert.match(rec.html, /挿絵だけの話/);
  await assert.rejects(NH.offlineGet(adapter, w, epWith([]), false), /本文が見つかりません/); // 挿絵も無い空の話は、これまでどおり失敗
});

test('挿絵を取り損ねた話は、次の保存で取り直す (3 回まで)。挿絵なしの保存では取り直さない', async () => {
  const { NH } = makeEnv({ imageFor: () => ({ status: 404, ok: false }) });
  const list = [epWith([imgEl('https://img.example.net/a.jpg')])];
  const plan = planOf(NH, list);
  await NH.offlineGet(adapter, w, list[0], true);
  NH.offlineStore(adapter, w, plan, list[0]);
  assert.equal(plan.saved.get('1').imgMissing, 1);
  const metaOf = (tries) => ({ eps: [{ ep: '1', title: '第1話', url: list[0].url, imgMissing: tries }] });
  const again = (tries, images) => makeEnv({ meta: metaOf(tries) }).NH.offlinePlanFrom(adapter, w, [{ ep: '1', title: '第1話', url: list[0].url }], '作品', 1, images).todo.length;
  assert.equal(again(1, true), 1);
  assert.equal(again(2, true), 1);
  assert.equal(again(3, true), 0); // 3 回で諦める
  assert.equal(again(1, false), 0);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' 件失敗' : tests.length + ' 件すべて成功');
process.exit(failed ? 1 : 0);
