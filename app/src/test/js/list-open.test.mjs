// web/list/progress.js (リストの作品を開く先) の単体テスト。実行: node app/src/test/js/list-open.test.mjs
// 通信できないとき、オフライン保存のある作品は保存した本文で開く (リストのカード・履歴・お気に入りで同じ)。保存した作品の開く先の共通部品 (core/offline-api.js の NH.savedResumeUrl・NH.savedFind) も見る。DOM は使わない
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

const read = (p) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + p, import.meta.url)), 'utf8');

// core と list/state.js・list/progress.js を読み込む。data = 保存データ、saved = オフライン保存の meta ({'site:id': meta})、online = 通信できるか
function setup(data, saved, online) {
  const s = { raw: JSON.stringify(data), v: 0 };
  const ctx = {
    __nhT: 'tok',
    NHStore: { get: () => s.raw, set: (j) => { s.raw = j; s.v++; }, version: () => s.v, setIf: (j, v) => { if (v !== s.v) return false; s.raw = j; s.v++; return true; } },
    NHOffline: {
      meta: (site, id) => { const m = saved[site + ':' + id]; return m ? JSON.stringify(m) : ''; },
      // 一覧は、話の並びの代わりに話数 (epCount) を持つ (OfflineStore.list(withEps = false) と同じ形)
      list: () => JSON.stringify(Object.values(saved).map(({ eps, ...m }) => ({ ...m, epCount: (eps || []).length }))),
    },
    navigator: { onLine: online },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/list.html', hostname: 'yomikura.local', pathname: '/list.html', search: '', hash: '', origin: 'https://yomikura.local' },
    setTimeout, clearTimeout, URL, console,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  vm.runInContext(read('list/state.js'), ctx, { filename: 'web/list/state.js' });
  vm.runInContext(read('list/progress.js'), ctx, { filename: 'web/list/progress.js' });
  return ctx;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const meta = { site: 'narou', id: 'n1', title: '作品', eps: [{ ep: '3' }, { ep: '4' }, { ep: '5' }] };
const hist = { key: 'narou:n1', site: 'narou', id: 'n1', title: '作品', url: 'https://ncode.syosetu.com/n1/4/' };
const prog = (ep, done) => ({ 'narou:n1': { url: 'https://ncode.syosetu.com/n1/' + ep + '/', ep, y: 0.3, done, next: 'https://ncode.syosetu.com/n1/' + (Number(ep) + 1) + '/' } });

test('workOpenUrl: 通信できるときは、これまでどおりサイトの続き (読みかけの話)', () => {
  const ctx = setup({ readLater: [], history: [hist], progress: prog('4', false) }, { 'narou:n1': meta }, true);
  const d = ctx.NH.load();
  assert.equal(ctx.workOpenUrl(d, hist), 'https://ncode.syosetu.com/n1/4/');
});

test('workOpenUrl: 通信できず、保存してある作品 (リストに無い) は、保存した本文の読みかけの話', () => {
  const ctx = setup({ readLater: [], history: [hist], progress: prog('4', false) }, { 'narou:n1': meta }, false);
  assert.equal(ctx.workOpenUrl(ctx.NH.load(), hist), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=4');
});

test('workOpenUrl: 読み終えた話の次 (保存してある範囲で)。保存していない作品は、サイトの URL のまま', () => {
  const ctx = setup({ readLater: [], history: [hist], progress: prog('4', true) }, { 'narou:n1': meta }, false);
  assert.equal(ctx.workOpenUrl(ctx.NH.load(), hist), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=5');
  const other = setup({ readLater: [], history: [hist], progress: prog('4', false) }, {}, false);
  assert.equal(other.workOpenUrl(other.NH.load(), hist), 'https://ncode.syosetu.com/n1/4/');
});

test('workOpenUrl: リストにある作品 (お気に入りから開く) は、リストのカードと同じ開く先', () => {
  const item = { key: 'narou:n1', site: 'narou', id: 'n1', title: '作品', url: 'https://ncode.syosetu.com/n1/', kind: 'later' };
  const ctx = setup({ readLater: [item], favorites: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: '作品' }], progress: prog('3', false) }, { 'narou:n1': meta }, false);
  const d = ctx.NH.load();
  assert.equal(ctx.workOpenUrl(d, d.favorites[0]), ctx.openTarget(d, d.readLater[0]));
  assert.equal(ctx.workOpenUrl(d, d.favorites[0]), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=3');
});

test('NH.savedResumeUrl: 通信できるときも、保存した本文の続きの話 (⋯ のメニューの「オフラインで読む」・保存キューと保存の画面の「読む」)。保存が無い・話が無い作品は null', () => {
  const ctx = setup({ readLater: [], progress: prog('4', false) }, { 'narou:n1': meta, 'narou:n2': { site: 'narou', id: 'n2', eps: [] } }, true);
  const d = ctx.NH.load();
  assert.equal(ctx.NH.savedResumeUrl(d, 'narou:n1'), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=4');
  assert.equal(ctx.NH.savedResumeUrl(d, 'narou:n2'), null);
  assert.equal(ctx.NH.savedResumeUrl(d, 'narou:n3'), null);
  // 読んでいない作品は保存した最初の話。読んだ話が保存の範囲に無ければ、これも最初の話
  assert.equal(ctx.NH.savedResumeUrl({ progress: {} }, 'narou:n1'), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=3');
  assert.equal(ctx.NH.savedResumeUrl({ progress: prog('9', false) }, 'narou:n1'), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=3');
  // 最後の保存した話を読み終えていたら、その話のまま (保存の外へは進まない)
  assert.equal(ctx.NH.savedResumeUrl({ progress: prog('5', true) }, 'narou:n1'), ctx.NH.OFFLINE_URL + '?w=narou%3An1&ep=5');
  // 目次の画面と同じ位置の決め方 (NH.savedResumeIndex)
  assert.equal(ctx.NH.savedResumeIndex(meta.eps, null), 0);
  assert.equal(ctx.NH.savedResumeIndex(meta.eps, { ep: '4', done: true }), 2);
  assert.equal(ctx.NH.savedUrl('kakuyomu:1', null), ctx.NH.OFFLINE_URL + '?w=kakuyomu%3A1');
});

// 読み込めなかったときの画面の「保存した本文で読む」(NH.savedFind)
const nmeta = { site: 'narou', id: 'n1234ab', url: 'https://ncode.syosetu.com/n1234ab/', eps: [{ ep: '1', url: 'https://ncode.syosetu.com/n1234ab/1/' }, { ep: '2', url: 'https://ncode.syosetu.com/n1234ab/2/' }] };
const hmeta = { site: 'hameln', id: '123', url: 'https://syosetu.org/novel/123/', eps: [{ ep: '1', url: 'https://syosetu.org/novel/123/1.html' }] };
const kmeta = { site: 'kakuyomu', id: '1177', url: 'https://kakuyomu.jp/works/1177', eps: [{ ep: '9001', url: 'https://kakuyomu.jp/works/1177/episodes/9001' }] };
test('NH.savedFind: 保存した話の URL はその話、作品のページ・保存していない話は目次 (ep = null)', () => {
  const ctx = setup({ readLater: [] }, { 'narou:n1234ab': nmeta, 'hameln:123': hmeta, 'kakuyomu:1177': kmeta }, false);
  assert.deepEqual({ ...ctx.NH.savedFind('https://ncode.syosetu.com/n1234ab/2/') }, { key: 'narou:n1234ab', ep: '2' });
  assert.deepEqual({ ...ctx.NH.savedFind('https://ncode.syosetu.com/n1234ab/2') }, { key: 'narou:n1234ab', ep: '2' }); // 末尾の / の有無
  assert.deepEqual({ ...ctx.NH.savedFind('https://NCODE.syosetu.com/n1234ab/1/#nh-next') }, { key: 'narou:n1234ab', ep: '1' }); // ホストの大文字・ハッシュ
  assert.deepEqual({ ...ctx.NH.savedFind('https://ncode.syosetu.com/n1234ab/') }, { key: 'narou:n1234ab', ep: null });
  assert.deepEqual({ ...ctx.NH.savedFind('https://ncode.syosetu.com/n1234ab/5/') }, { key: 'narou:n1234ab', ep: null }); // 保存していない話
  assert.deepEqual({ ...ctx.NH.savedFind('https://kakuyomu.jp/works/1177/episodes/9001') }, { key: 'kakuyomu:1177', ep: '9001' });
  assert.deepEqual({ ...ctx.NH.savedFind('https://syosetu.org/novel/123/1.html') }, { key: 'hameln:123', ep: '1' });
});
test('NH.savedFind: 保存していない作品・ID の頭が同じ別の作品・読めない URL は null', () => {
  const ctx = setup({ readLater: [] }, { 'narou:n1234ab': nmeta, 'hameln:123': hmeta }, false);
  assert.equal(ctx.NH.savedFind('https://syosetu.org/novel/1234/1.html'), null); // hameln:123 の下ではない
  assert.equal(ctx.NH.savedFind('https://ncode.syosetu.com/n9999zz/1/'), null);
  assert.equal(ctx.NH.savedFind('https://example.com/n1234ab/1/'), null);
  assert.equal(ctx.NH.savedFind(''), null);
  // 話が 1 つも無い (保存が途中で止まった) 作品は、保存した作品に数えない
  const empty = setup({ readLater: [] }, { 'narou:n1234ab': { ...nmeta, eps: [] } }, false);
  assert.equal(empty.NH.savedFind('https://ncode.syosetu.com/n1234ab/1/'), null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
if (failed) { console.log(failed + ' 件失敗'); process.exit(1); }
console.log('すべて合格 (' + tests.length + ' 件)');
