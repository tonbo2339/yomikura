// offline/offline-bg.js (保存キューの 1 作品を、画面に出さない WebView で保存する) の単体テスト。実行: node app/src/test/js/offline-bg.test.mjs
// Kotlin の窓口 (NHOffline) と、取り込みの部品 (NH.offline*) の代わりを用意して、自動更新 (refresh) の止め方を確かめる
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { jsPath } from './scripts.mjs';

// 確かめる対象の offline-bg.js の中身 (パスは scripts.mjs の jsPath で得る)。
const SRC = fs.readFileSync(jsPath('offline/offline-bg.js'), 'utf8');

// job = Kotlin が置く NH_BG_JOB。nh = NH の差し替え。結果は finished に渡された JSON を並べる
async function run(job, nh = {}) {
  // 結果の記録先: finished (終わりの報告) と marked (休止した作品)。
  const finished = [];
  const marked = [];
  // NH の仮の物。既定は成功する動きで、引数 nh で一部だけ差し替える。
  const NH = {
    CHALLENGE: 'challenge',
    adapter: () => ({ id: 'narou' }),
    isChallenge: () => false,
    markRest: (id) => marked.push(id),
    sleep: async () => {},
    offlinePlan: async () => ({ eps: [{ ep: '1' }], todo: [{ ep: '1' }] }),
    offlinePlanFrom: (a, w, eps) => ({ eps, todo: eps }),
    offlineRun: async () => ({ ok: 1, failedTotal: 0, fails: 0, blocked: false, lastErr: '', bytes: 10 }),
    ...nh,
  };
  // スクリプトの大域 (NHOffline の窓口・ジョブ・document など) の仮の物。
  const ctx = {
    NH,
    NH_BG_JOB: job,
    __nhBgT: 'tok',
    NHOffline: {
      finished: (json) => finished.push(JSON.parse(json)),
      stopRequested: () => false, offline: () => false, waiting: () => false, progress: () => {},
    },
    document: { documentElement: { dataset: {} } },
    JSON, String,
  };
  // window を自分自身にして、ページと同じ大域の形にする。
  ctx.window = ctx;
  vm.createContext(ctx);
  // offline-bg.js を仮の大域の中で動かす (読み込むと保存が始まる)。
  vm.runInContext(SRC, ctx);
  await new Promise((r) => setTimeout(r, 0)); // offlineBgRun の非同期の終わりを待つ
  return { finished, marked };
}

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// 自動更新のジョブの見本 (refresh: true。目次を読んで保存する)。
const refresh = { site: 'narou', id: 'n1', url: 'https://ncode.syosetu.com/n1/', refresh: true };

test('選んだ話の保存: 話の ID が連番でないサイトだけ、開いているページの目次から並びを取る。読めなくても保存は続ける', async () => {
  const job = { site: 'kakuyomu', id: '1', url: 'u', eps: [{ ep: '9' }], total: 3 };
  const orderOf = async (adapter) => {
    let order;
    const { finished } = await run(job, {
      adapter: () => adapter,
      offlinePlanFrom: (a, w, eps) => ({ eps, todo: eps, total: 3 }),
      offlineRun: async (a, w, plan) => { order = plan.order; return { ok: 1, failedTotal: 0, fails: 0, blocked: false, lastErr: '', bytes: 1 }; },
    });
    assert.equal(finished[0].ok, 1);
    return order && [...order];
  };
  assert.deepEqual(await orderOf({ id: 'kakuyomu', listEpisodes: async () => [{ ep: '7' }, { ep: '9' }] }), ['7', '9']);
  assert.equal(await orderOf({ id: 'kakuyomu', listEpisodes: async () => { throw new Error('x'); } }), undefined);
  assert.equal(await orderOf({ id: 'narou', seqEpisodes: true, listEpisodes: async () => [{ ep: '1' }] }), undefined);
});

test('自動更新: 目次の代わりに確認画面が出ていたら、休止して「止められた」と知らせる', async () => {
  const { finished, marked } = await run(refresh, { isChallenge: () => true });
  assert.equal(finished.length, 1);
  assert.equal(finished[0].blocked, true);
  assert.deepEqual([...marked], ['narou']);
});

test('自動更新: 目次の 2 ページ目以降で確認画面 (例外) が出ても、休止して「止められた」と知らせる', async () => {
  const { finished, marked } = await run(refresh, { offlinePlan: async () => { throw new Error('challenge'); } });
  assert.equal(finished[0].blocked, true);
  assert.deepEqual([...marked], ['narou']);
});

test('自動更新: 目次が 0 話に読めたら、静かに終わらず、エラーで止める', async () => {
  const { finished } = await run(refresh, { offlinePlan: async () => ({ eps: [], todo: [] }) });
  assert.equal(finished.length, 1);
  assert.match(finished[0].error, /目次/);
});

test('自動更新: そのほかの例外は、エラーとして終わる (止まったままにしない)', async () => {
  const { finished } = await run(refresh, { offlinePlan: async () => { throw new Error('boom'); } });
  assert.equal(finished[0].error, 'boom');
});

test('自動更新: 目次が読めれば保存へ進み、挿絵の設定 (images) を引き継ぐ', async () => {
  let plan;
  const { finished } = await run({ ...refresh, images: false }, { offlineRun: async (a, w, p) => { plan = p; return { ok: 1, failedTotal: 0, fails: 0, blocked: false, lastErr: '', bytes: 1 }; } });
  assert.equal(plan.images, false);
  assert.equal(finished[0].ok, 1);
});

test('キューからの保存 (refresh でない): 渡された話の一覧で計画を作る。目次は読まない', async () => {
  let read = 0;
  const { finished } = await run({ site: 'narou', id: 'n1', url: 'u', title: 't', total: 5, eps: [{ ep: '3' }] }, { offlinePlan: async () => { read++; return {}; } });
  assert.equal(read, 0);
  assert.equal(finished[0].ok, 1);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' 件失敗' : tests.length + ' 件すべて成功');
process.exit(failed ? 1 : 0);
