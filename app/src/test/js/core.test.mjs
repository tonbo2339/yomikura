// core/ (共通基盤) の単体テスト。実行: node app/src/test/js/core.test.mjs (Node 18 以上)
// アプリの窓口 (NHStore) の代わりに、版付きの置き場をこのファイルで用意する
// 読み込み: Node の標準モジュールと、テスト用の runGroup (scripts.mjs)。core の JS は vm の中で動かす
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';


// NHStore の代わり。onSetIf を差し込むと、書く直前に「ほかの WebView が先に書いた」状態を作れる
function makeStore(initial) {
  const s = { raw: JSON.stringify(initial), v: 0, onSetIf: null, setIfCalls: 0 };
  s.api = {
    get: (t) => (t === 'tok' ? s.raw : ''),
    set: (json, t) => { if (t === 'tok') { s.raw = json; s.v++; } },
    version: () => s.v,
    setIf: (json, v, t) => {
      s.setIfCalls++;
      if (s.onSetIf) { const f = s.onSetIf; s.onSetIf = null; f(); }
      if (t !== 'tok' || v !== s.v) return false;
      s.raw = json; s.v++;
      return true;
    },
  };
  return s;
}

// core の JS を、偽の NHStore・location・document を持つ vm の文脈 (ctx) で読み込み、できた NH を返す
function loadCore(store, extra = {}) {
  const style = { textContent: '' };
  const ctx = {
    __nhT: 'tok',
    NHStore: store.api,
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/list.html', hostname: 'yomikura.local', pathname: '/list.html' },
    document: { createElement: () => style, head: { appendChild: () => {} }, documentElement: { appendChild: () => {} }, querySelectorAll: () => [] },
    setTimeout, clearTimeout, URL, console,
    ...extra,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  return ctx.NH;
}

// テストの登録先。test() で名前と関数の組を積む
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// 合言葉 (__nhT) が、ページ側の NH や store の読み出しから見えないことを確かめる
test('合言葉はページから消える', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  assert.equal(NH.load().readLater.length, 0);
  assert.equal(st.api.get(undefined), ''); // 合言葉なしでは読めない
  assert.equal(NH.token, undefined); // 合言葉は NH にも置かない (ページのスクリプトから読ませない)
});

test('NH.update: ほかが先に書いていたら読み直してやり直す (書き込みが消えない)', () => {
  const st = makeStore({ readLater: [], progress: {} });
  const NH = loadCore(st);
  // 1 回目の setIf の直前に、ほかの WebView が progress を書いた
  st.onSetIf = () => {
    const other = JSON.parse(st.raw);
    other.progress['narou:n1111aa'] = { url: 'u', ep: '1', y: 0.5, at: 1 };
    st.raw = JSON.stringify(other); st.v++;
  };
  let calls = 0;
  NH.update((d) => { calls++; d.readLater.push({ key: 'hameln:1', site: 'hameln', id: '1', done: false }); });
  const d = JSON.parse(st.raw);
  assert.equal(calls, 2);
  assert.equal(d.readLater.length, 1);
  assert.ok(d.progress['narou:n1111aa'], 'ほかの書き込みが残っている');
});

test('NH.update: 書き込みを断られ続けたら、版を見ずに書き直さない (空として読んだデータで上書きしない)', () => {
  const st = makeStore({ readLater: [{ key: 'narou:n1', site: 'narou', id: 'n1', done: false }] });
  const NH = loadCore(st);
  // 信頼の決まる前のページ: get は ''・setIf は false。そのあと信頼が決まって、set は通るようになった
  st.api.get = () => '';
  st.api.setIf = () => { st.setIfCalls++; return false; };
  NH.update((d) => { d.readLater.push({ key: 'hameln:1', site: 'hameln', id: '1', done: false }); });
  assert.equal(st.setIfCalls, 8);
  assert.equal(JSON.parse(st.raw).readLater.length, 1); // 元のデータのまま
  assert.equal(JSON.parse(st.raw).readLater[0].key, 'narou:n1');
  assert.equal(NH.updateGaveUp, true); // 呼び出し側が「保存できなかった」と知らせられる
  st.api.setIf = () => true;
  NH.update(() => {});
  assert.equal(NH.updateGaveUp, false); // 次の書き込みが通れば戻る
});

test('NH.update: 書いた中身を控え、続く読み書きで窓口から読み直さない (ほかが書いたら、次のタスクで読み直す)', async () => {
  const st = makeStore({ readLater: [], progress: {} });
  const NH = loadCore(st, { structuredClone }); // WebView にはある (無いと、毎回窓口から読む)
  let gets = 0;
  const get = st.api.get;
  st.api.get = (t) => { gets++; return get(t); };
  NH.load();
  const before = gets;
  NH.update((d) => { d.progress['narou:n1'] = { url: 'u', ep: '1', y: 0.2, at: 1 }; });
  NH.update((d) => { d.progress['narou:n1'].y = 0.4; });
  assert.equal(NH.load().progress['narou:n1'].y, 0.4);
  assert.equal(gets, before, '自分の書き込みのあとは読み直さない');
  // ほかの WebView が書いた (版が進んだ) ら、次のタスクで読み直して、その中身を使う
  // (同じタスクの中では、版の問い合わせを 1 回にまとめるので、控えのまま)
  await Promise.resolve();
  NH.load();
  const other = JSON.parse(st.raw);
  other.progress['narou:n2'] = { url: 'v', ep: '2', y: 0.1, at: 2 };
  st.raw = JSON.stringify(other); st.v++;
  assert.ok(!NH.load().progress['narou:n2'], '同じタスクの中では、版を聞き直さない');
  await Promise.resolve();
  assert.ok(NH.load().progress['narou:n2']);
  assert.equal(gets, before + 1);
  // 控えは、返したデータと別の物 (呼び出し側が返り値を書き換えても、控えは変わらない)
  const r = NH.update((d) => { d.readLater.push({ key: 'hameln:1', site: 'hameln', id: '1' }); });
  r.readLater.length = 0;
  assert.equal(NH.load().readLater.length, 1);
});

// 版の問い合わせ (窓口の呼び出し。ページの処理が止まる) は、同じタスクの中では 1 回だけ。書いたあとと、次のタスクでは聞き直す
test('NH.load: 同じタスクの中では、版を窓口に 1 回だけ聞く', async () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st, { structuredClone });
  let asks = 0;
  const version = st.api.version;
  st.api.version = () => { asks++; return version(); };
  await Promise.resolve();
  asks = 0;
  NH.load(); NH.load(); NH.load();
  assert.equal(asks, 1);
  NH.update((d) => { d.readLater.push({ key: 'narou:n1', site: 'narou', id: 'n1' }); }); // 書き込みは自分で版を聞いて確かめる
  const afterWrite = asks;
  assert.equal(NH.load().readLater.length, 1);
  assert.equal(asks, afterWrite + 1, '書いたあとは聞き直す');
  await Promise.resolve();
  NH.load();
  assert.equal(asks, afterWrite + 2, '次のタスクでは聞き直す');
});

// NH.afterHydration: Next.js のページでは、React の組み立て (#__next の最初の子に __reactFiber$ が付く) を待ってから呼ぶ。ほかのページはすぐ呼ぶ
test('NH.afterHydration: Next.js 以外はすぐ、Next.js は組み立てが終わってから呼ぶ', async () => {
  const first = {}; // #__next の最初の子 (組み立て前は、React の印が無い)
  const root = { firstElementChild: first };
  const doc = (next) => ({ createElement: () => ({}), head: { appendChild: () => {} }, documentElement: { appendChild: () => {} }, querySelectorAll: () => [],
    getElementById: (id) => (next && id === '__next' ? root : null) });
  // Next.js でないページ (__NEXT_DATA__ が無い): すぐ呼ぶ
  let NH = loadCore(makeStore({}), { document: doc(false) });
  let called = 0;
  NH.afterHydration(() => called++);
  assert.equal(called, 1);
  // Next.js のページで、組み立て前: 待つ → 印が付いたら呼ぶ
  NH = loadCore(makeStore({}), { document: doc(true), __NEXT_DATA__: {} });
  called = 0;
  NH.afterHydration(() => called++);
  assert.equal(called, 0);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(called, 0, '印が付くまでは呼ばない');
  first.__reactFiber$abc = {};
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(called, 1);
  // すでに組み立て済みなら、すぐ呼ぶ
  NH.afterHydration(() => called++);
  assert.equal(called, 2);
});

// ここから mergeUpdates (サイトの更新情報をリストに取り込む処理) の確認
test('mergeUpdates: やり直しても数が二重にならない', () => {
  const st = makeStore({ readLater: [{ key: 'kakuyomu:1', site: 'kakuyomu', id: '1', title: 'A', done: false, kind: 'update', unread: 1, lastEp: 5 }] });
  const NH = loadCore(st);
  st.onSetIf = () => { st.v++; }; // 1 回目は必ず失敗させる
  const r = NH.mergeUpdates('kakuyomu', [
    { id: '1', title: 'A', url: 'u1', unread: 2, lastEp: 6 }, // 話が増えた
    { id: '2', title: 'B', url: 'u2', unread: 3, lastEp: 3 }, // 新しい作品
  ]);
  assert.deepEqual({ added: r.added, updates: r.updates, fresh: [...r.fresh] }, { added: 1, updates: 2, fresh: ['A', 'B'] });
  assert.deepEqual([...r.freshKeys], ['kakuyomu:1', 'kakuyomu:2']);
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater.length, 2);
});

test('mergeUpdates: 「後で読む」の作品は未読にしない。今回の取得に無い「更新」の作品は、何も変えずに残る', () => {
  const st = makeStore({ readLater: [
    { key: 'hameln:1', site: 'hameln', id: '1', title: 'L', kind: 'later' },
    { key: 'hameln:2', site: 'hameln', id: '2', title: 'U', kind: 'update', unread: 1, lastEp: 3 },
  ] });
  const NH = loadCore(st);
  const r = NH.mergeUpdates('hameln', [{ id: '1', title: 'L', url: 'x', unread: 2, lastEp: 9 }]);
  assert.equal(r.updates, 0);
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater.length, 2); // 取得に無い「更新」の作品も、消えない
  assert.deepEqual([d.readLater[0].key, d.readLater[0].kind], ['hameln:1', 'later']);
  assert.deepEqual([d.readLater[1].key, d.readLater[1].kind, d.readLater[1].unread, d.readLater[1].lastEp], ['hameln:2', 'update', 1, 3]); // そのまま
  assert.equal(d.readLater[0].unread, undefined);
  assert.equal(d.readLater[0].lastEp, 9);
});

test('mergeUpdates: 最終話が取れなかった回 (カクヨム) は、保存済みの最終話を空で上書きしない', () => {
  const st = makeStore({ readLater: [
    { key: 'kakuyomu:1', site: 'kakuyomu', id: '1', title: 'A', kind: 'update', url: 'u', unread: 3, lastEp: 12, urlAt: 100 },
  ] });
  const NH = loadCore(st);
  NH.mergeUpdates('kakuyomu', [{ id: '1', title: 'A', url: 'u', unread: 3, lastEp: null }]);
  assert.equal(JSON.parse(st.raw).readLater[0].lastEp, 12);
});

// 読み終えて外した作品の、履歴に覚えた最後の位置 (話番号と読み具合)
const hist = (key, no, done, last = 0) => ({ key, url: 'https://syosetu.org/novel/' + key.split(':')[1] + '/' + no + '.html', ep: String(no), epNo: no, pr: { y: 1, done, ep: String(no), ...(last ? { last } : {}) }, at: 5 }); // 読み終えて外した作品の、履歴に覚えた最後の位置 (last は、以前の版が付けた印。いまは判断に使わない)

test('mergeUpdates: リストに無い作品 (読み終えて外した作品) は、サイトに未読があれば、新規の「更新」に入る (ハーメルンのしおり 12話／全14話)', () => {
  const st = makeStore({ readLater: [], history: [hist('hameln:1', 12, true)] });
  const NH = loadCore(st);
  const r = NH.mergeUpdates('hameln', [{ id: '1', title: 'A', url: 'https://syosetu.org/novel/1/12.html#nh-next', unread: 2, lastEp: 14 }]);
  const d = JSON.parse(st.raw);
  assert.equal(r.added, 1);
  assert.equal(d.readLater[0].kind, 'update');
  assert.equal(d.readLater[0].unread, 2);
});

test('mergeUpdates: リストに無い作品は、履歴や読書位置 (最後まで読んだ・話が増えた・飛ぶ話番号) にかかわらず、サイトに未読があれば新規の「更新」に入る。判断は「後で読む」に入っているかだけ', () => {
  const url = 'https://syosetu.org/novel/1/31.html#nh-next';
  const site = [{ id: '1', title: 'A', url, unread: 1, lastEp: 32 }];
  // 履歴の有無・読み具合・話の増え方を変えても、結果は「後で読む」に入っているかだけで決まることを確かめる
  const cases = [
    { history: [hist('hameln:1', 12, true)] },                      // 途中まで
    { history: [hist('hameln:1', 31, true, 31)] },                  // 最新話まで読み終えたが、そのあと話が増えた
    { history: [hist('hameln:1', 32, true, 32)] },                  // 最新話まで読み終えている
    { progress: { 'hameln:1': { ep: '32', url: 'https://syosetu.org/novel/1/32.html', y: 1, done: true, next: null, at: 200, lt: 32 } } },
    {},                                                             // 記録なし
  ];
  cases.forEach((c, i) => {
    const r = loadCore(makeStore({ readLater: [], ...c })).mergeUpdates('hameln', site);
    assert.equal(r.added, 1, 'case ' + i);
  });
  // 「後で読む」に入っていれば、入らない (更新に数えない)
  const st = makeStore({ readLater: [{ key: 'hameln:1', site: 'hameln', id: '1', title: 'A', kind: 'later', url: 'x', lastEp: 31 }] });
  assert.equal(loadCore(st).mergeUpdates('hameln', site).updates, 0);
  assert.equal(JSON.parse(st.raw).readLater[0].kind, 'later');
});

test('mergeUpdates: 作品ごとの判定を trace で返す (開発用ログ用: 後で読む・新規・既存・一覧に無くて外した)', () => {
  const st = makeStore({ readLater: [
    { key: 'hameln:2', site: 'hameln', id: '2', title: 'B', kind: 'later', url: 'x', lastEp: 5 },
    { key: 'hameln:4', site: 'hameln', id: '4', title: 'D', kind: 'update', url: 'x', unread: 1, lastEp: 3 },
    { key: 'hameln:5', site: 'hameln', id: '5', title: 'E', kind: 'update', url: 'x', unread: 1, lastEp: 3 },
  ], history: [hist('hameln:6', 14, true, 14)] });
  const NH = loadCore(st);
  const r = NH.mergeUpdates('hameln', [
    { id: '2', title: 'B', url: 'x', unread: 1, lastEp: 5 },
    { id: '3', title: 'C', url: 'x', unread: 1, lastEp: 7 },
    { id: '5', title: 'E', url: 'x', unread: 2, lastEp: 4 },
    { id: '6', title: 'F', url: 'x', unread: 1, lastEp: 14 },
  ]);
  // trace の 1 行 (「キー 判定の語 …」の形) に、そのキーと判定の語が含まれるかを調べる補助
  const has = (key, word) => r.trace.some((l) => l.startsWith(key + ' ') && l.includes(word));
  assert.ok(has('hameln:2', 'later'));
  assert.ok(has('hameln:3', 'new'));
  assert.ok(has('hameln:5', 'exist'));
  assert.ok(has('hameln:6', 'new')); // 履歴で最後まで読んでいても、リストに無ければ入る
  assert.ok(!r.trace.some((l) => l.startsWith('hameln:4 '))); // 取得に無い作品は、何も変えない (判定も残らない)
});

test('mergeUpdates: 外した作品が更新に再び入るときも、履歴の連載状態・全話数・R18 の印・掲載サイトを引き継ぐ。ハーメルンの h.syosetu.org は R18 と見なす', () => {
  const st = makeStore({ readLater: [], history: [{ key: 'narou18:n1', site: 'narou18', id: 'n1', at: 1, status: 'serial', total: 20, totalAt: 5, r18: true, sub: 'mnlt' }] });
  const NH = loadCore(st);
  NH.mergeUpdates('narou18', [{ id: 'n1', title: 'N', url: 'https://novel18.syosetu.com/n1/3/', unread: 2, lastEp: 20 }]);
  const it = JSON.parse(st.raw).readLater[0];
  assert.deepEqual([it.status, it.total, it.totalAt, it.r18, it.sub], ['serial', 20, 5, true, 'mnlt']);
  // 履歴に無くても、ハーメルンの R-18 (h.syosetu.org) は r18 の印を付ける (NSFW モードで隠すため)。ふつうの syosetu.org には付けない
  const st2 = makeStore({ readLater: [] });
  loadCore(st2).mergeUpdates('hameln', [
    { id: '1', title: 'R', url: 'https://h.syosetu.org/novel/1/2.html#nh-next', unread: 1, lastEp: 5 },
    { id: '2', title: 'G', url: 'https://syosetu.org/novel/2/2.html#nh-next', unread: 1, lastEp: 5 },
  ]);
  const [a, b] = JSON.parse(st2.raw).readLater;
  assert.equal(a.r18, true);
  assert.equal(b.r18, undefined);
});

test('mergeUpdates: 外した作品が更新に再び入るとき、履歴の全話数より増えていなければ、新着として数えない (確認のたびに通知しない)。増えていれば数える', () => {
  const hs = [{ key: 'hameln:1', site: 'hameln', id: '1', at: 1, total: 31, status: 'serial' }];
  const site = (lastEp) => [{ id: '1', title: 'A', url: 'https://syosetu.org/novel/1/31.html#nh-next', unread: 1, lastEp }];
  const a = loadCore(makeStore({ readLater: [], history: hs })).mergeUpdates('hameln', site(31));
  assert.deepEqual([a.added, a.updates, a.fresh.length], [1, 1, 0]); // 更新には入る・新着には数えない
  const b = loadCore(makeStore({ readLater: [], history: hs })).mergeUpdates('hameln', site(32));
  assert.deepEqual([b.added, b.fresh.length], [1, 1]); // 話が増えた: 新着
  const c = loadCore(makeStore({ readLater: [] })).mergeUpdates('hameln', site(31));
  assert.deepEqual([c.added, c.fresh.length], [1, 1]); // 履歴に無い (初めて見る作品): 新着
});

test('mergeUpdates: 「後で読む」の作品は、サイトに未読があっても更新に数えず、「後で読む」のまま', () => {
  const st = makeStore({ readLater: [
    { key: 'hameln:2', site: 'hameln', id: '2', title: 'B', kind: 'later', url: 'x', lastEp: 5 },
  ] });
  const NH = loadCore(st);
  const r = NH.mergeUpdates('hameln', [{ id: '2', title: 'B', url: 'x', unread: 1, lastEp: 6 }]);
  assert.equal(r.updates, 0);
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater[0].kind, 'later');
  assert.equal(d.readLater[0].lastEp, 6);
});

test('mergeUpdates: 行き先も話数も変わらなければ urlAt を変えない (アプリで読んだ位置を捨てない)', () => {
  const st = makeStore({ readLater: [
    { key: 'narou:n1', site: 'narou', id: 'n1', title: 'A', done: false, kind: 'update', url: 'u10', unread: 3, lastEp: 12, urlAt: 100 },
    { key: 'narou:n2', site: 'narou', id: 'n2', title: 'B', done: false, kind: 'later', url: 'v', lastEp: 5, urlAt: 100 },
  ] });
  const NH = loadCore(st);
  NH.mergeUpdates('narou', [{ id: 'n1', title: 'A', url: 'u10', unread: 3, lastEp: 12 }, { id: 'n2', title: 'B', url: 'v', lastEp: 5 }]);
  let d = JSON.parse(st.raw);
  assert.equal(d.readLater[0].urlAt, 100);
  assert.equal(d.readLater[1].urlAt, 100);
  // 話が増えた・行き先が変わったときは新しくする
  NH.mergeUpdates('narou', [{ id: 'n1', title: 'A', url: 'u10', unread: 4, lastEp: 13 }, { id: 'n2', title: 'B', url: 'w', lastEp: 5 }]);
  d = JSON.parse(st.raw);
  assert.ok(d.readLater[0].urlAt > 100);
  assert.ok(d.readLater[1].urlAt > 100);
});

test('mergeUpdates: 読み終えた話の次へ、サイトのしおりが進んだだけなら、アプリの読書位置を捨てない (上の「続きから読む」から消えない)', () => {
  const ep = (n) => 'https://ncode.syosetu.com/n1234ab/' + n + '/';
  const st = makeStore({ readLater: [
    { key: 'narou:n1234ab', site: 'narou', id: 'n1234ab', title: 'A', done: false, kind: 'update', url: ep(3), unread: 3, lastEp: 12, urlAt: 100 },
  ], progress: { 'narou:n1234ab': { ep: '3', url: ep(3), y: 1, done: true, next: ep(4), at: 200 } } });
  const NH = loadCore(st);
  // 第 3 話を読み終えたので、サイトのしおりも第 4 話 (次に読む話) へ進んだ。話数は増えていない
  NH.mergeUpdates('narou', [{ id: 'n1234ab', title: 'A', url: ep(4), unread: 2, lastEp: 12 }]);
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater[0].urlAt, 100);
  assert.ok(NH.progressOf(d, d.readLater[0])); // アプリの位置がまだ使える
  // サイトのしおりがアプリより先 (別の端末で第 8 話まで読んだ) なら、サイトの位置を使う
  NH.mergeUpdates('narou', [{ id: 'n1234ab', title: 'A', url: ep(8), unread: 0, lastEp: 12 }]);
  assert.ok(JSON.parse(st.raw).readLater[0].urlAt > 100);
});

test('mergeUpdates: 話を途中まで読んで離れたあと、サイトのしおりが次の話へ進んでいても、読みかけの位置を捨てない', () => {
  const ep = (n) => 'https://ncode.syosetu.com/n1234ab/' + n + '/';
  const start = () => makeStore({ readLater: [
    { key: 'narou:n1234ab', site: 'narou', id: 'n1234ab', title: 'A', kind: 'update', url: ep(5), unread: 3, lastEp: 7, urlAt: 100 },
  ], progress: { 'narou:n1234ab': { ep: '5', url: ep(5), y: 0.4, done: false, next: ep(6), at: 200 } } });
  // 第 5 話を開いただけで、サイトの行き先は第 6 話になる
  let st = start(), NH = loadCore(st);
  NH.mergeUpdates('narou', [{ id: 'n1234ab', title: 'A', url: ep(6), unread: 2, lastEp: 7 }]);
  let d = JSON.parse(st.raw);
  assert.equal(NH.resumeUrl(d, d.readLater[0]), ep(5));
  // 2 話以上先 (別の端末で第 6 話まで読んだ) なら、サイトの位置を使う
  st = start(); NH = loadCore(st);
  NH.mergeUpdates('narou', [{ id: 'n1234ab', title: 'A', url: ep(7), unread: 1, lastEp: 7 }]);
  d = JSON.parse(st.raw);
  assert.equal(NH.resumeUrl(d, d.readLater[0]), ep(7));
});

test('mergeUpdates: サイトの行き先から話番号が読めないとき (カクヨムの続き) は、新しい話が出てもアプリの読書位置を捨てない', () => {
  const resume = 'https://kakuyomu.jp/works/111/resume_reading';
  const st = makeStore({ readLater: [
    { key: 'kakuyomu:111', site: 'kakuyomu', id: '111', title: 'K', done: false, kind: 'update', url: resume, unread: 3, lastEp: 10, urlAt: 100 },
    { key: 'hameln:5', site: 'hameln', id: '5', title: 'H', done: false, kind: 'update', url: 'https://syosetu.org/novel/5/5.html#nh-next', unread: 2, lastEp: 10, urlAt: 100 },
  ], progress: {
    'kakuyomu:111': { ep: 'e9', no: 7, url: 'https://kakuyomu.jp/works/111/episodes/9', y: 0.4, done: false, next: null, at: 200 },
    'hameln:5': { ep: '6', url: 'https://syosetu.org/novel/5/6.html', y: 0.2, done: false, next: null, at: 200 },
  } });
  const NH = loadCore(st);
  NH.mergeUpdates('kakuyomu', [{ id: '111', title: 'K', url: resume, unread: 4, lastEp: 11 }]); // 行き先は同じ。話が 1 話増えた
  NH.mergeUpdates('hameln', [{ id: '5', title: 'H', url: 'https://syosetu.org/novel/5/5.html#nh-next', unread: 3, lastEp: 11 }]); // しおり (次は 6 話) のまま。アプリは 6 話の途中
  const d = JSON.parse(st.raw);
  d.readLater.forEach((x) => { assert.equal(x.urlAt, 100, x.key); assert.ok(NH.progressOf(d, x), x.key); });
});


// nextCollectId (確認画面で止まったときの続きを、どの WebView が取るか) の確認
test('nextCollectId: 確認画面で止まったなろうの続きを別の WebView が取るとき、同じホストの R18 は飛ばす。止まった側は通ったあと R18 だけを続ける', () => {
  const NH = loadCore(makeStore());
  const seq = ['hameln', 'narou', 'narou18', 'kakuyomu'];
  const all = seq.slice();
  assert.equal(NH.nextCollectId(seq, all, 'hameln'), 'narou');
  assert.equal(NH.nextCollectId(seq, all, 'narou'), 'narou18'); // 止まらないときは、同じ WebView が順に取る
  assert.equal(NH.nextCollectId(seq, all, 'narou', { held: true }), 'kakuyomu'); // 別の WebView は R18 を飛ばす
  assert.equal(NH.nextCollectId(seq, all, 'narou', { split: true }), 'narou18'); // 止まった WebView は、通ったあと R18 だけ続ける
  assert.equal(NH.nextCollectId(seq, all, 'narou18', { split: true }), null); // R18 のあとは終わり (カクヨムは別の WebView が取る)
  assert.equal(NH.nextCollectId(seq, all, 'kakuyomu'), null);
  // R18 が対象でないとき
  const noR18 = ['hameln', 'narou', 'kakuyomu'];
  assert.equal(NH.nextCollectId(seq, noR18, 'narou', { split: true }), null);
  assert.equal(NH.nextCollectId(seq, noR18, 'narou', { held: true }), 'kakuyomu');
  // R18 だけが止まったとき (なろうは先に終わっている): 続きはカクヨム
  assert.equal(NH.nextCollectId(seq, all, 'narou18', { held: true }), 'kakuyomu');
  // 間にほかのサイトがあっても、同じホストは飛ばせる
  assert.equal(NH.nextCollectId(['narou', 'kakuyomu', 'narou18'], ['narou', 'kakuyomu', 'narou18'], 'narou', { held: true }), 'kakuyomu');
  assert.equal(NH.nextCollectId(['narou', 'kakuyomu', 'narou18'], ['narou', 'kakuyomu', 'narou18'], 'narou', { split: true }), 'narou18');
});

// sanitize (保存データの形の正規化) の確認
test('sanitize: ミュート・ブロック・履歴の中の形をそろえる (壊れたバックアップで例外にしない)', () => {
  const st = makeStore({ readLater: [], mute: { authors: 'foo', words: ['a', 1], tags: 'bad', block: { works: [null, { key: 'narou:n1' }], authors: 'x' } }, history: [{ key: 'narou:n1' }, 'bad', { title: 'no key' }] });
  const NH = loadCore(st);
  const d = NH.load();
  assert.deepEqual([...d.mute.authors], []);
  assert.deepEqual([...d.mute.words], ['a']);
  assert.deepEqual([...d.mute.tags], []);
  assert.deepEqual([...d.mute.block.works.map((w) => w.key)], ['narou:n1']);
  assert.deepEqual([...d.mute.block.authors], []);
  assert.equal(d.history.length, 1);
  assert.equal(d.history[0].at, 0);
  assert.equal(NH.muteReason(d, { author: 'foo', title: 't', tags: [] }), null);
});

test('update: 保存データが読めないときは書かない (空のデータで上書きしない)。force なら、読めなかった中身を残して書く', () => {
  const st = makeStore({});
  st.raw = '{"readLater":[{"key":"narou:a"'; // 途中で切れた
  const NH = loadCore(st);
  NH.update((d) => { d.settings = { theme: 'dark' }; });
  assert.equal(st.raw, '{"readLater":[{"key":"narou:a"');
  assert.equal(NH.unreadable, true);
  NH.update((d) => { d.settings = { theme: 'dark' }; }, { force: true });
  const d = JSON.parse(st.raw);
  assert.equal(d.settings.theme, 'dark');
  assert.equal(d.unreadableCopy, '{"readLater":[{"key":"narou:a"');
});

test('load が一度読めなくても、その空のデータを使い回して上書きしない。読めたら「読めない」の知らせも外れる', () => {
  const st = makeStore({ readLater: [{ key: 'narou:a', title: 'A' }, { key: 'narou:b', title: 'B' }] });
  const NH = loadCore(st);
  const get = st.api.get;
  st.api.get = () => { throw new Error('bridge'); }; // 窓口が一度だけ例外
  assert.equal(NH.load().readLater.length, 0); // 読めないときは空を返す (画面は空で描く)
  assert.equal(NH.unreadable, true);
  st.api.get = get;
  NH.update((d) => { d.settings = { theme: 'dark' }; }); // 版は変わっていないが、空の写しに書かず、読み直して書く
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater.length, 2);
  assert.equal(d.settings.theme, 'dark');
  assert.equal(NH.unreadable, false);
});

test('信頼されていないページ (窓口が空を返す) の空のデータは、使い回さない', () => {
  const st = makeStore({ readLater: [{ key: 'narou:a', title: 'A' }] });
  const NH = loadCore(st);
  const get = st.api.get;
  st.api.get = () => ''; // 信頼されていないページの間は空
  assert.equal(NH.load().readLater.length, 0);
  st.api.get = get;
  assert.equal(NH.load().readLater.length, 1); // 版が同じでも読み直す
});

// nextPool (次に読む作品の選び方) の確認。NSFW モードで隠れている作品は選ばない
test('nextPool: NSFW モードで隠れている作品は、次の作品に選ばない (並びの続きでも)', () => {
  const d = { settings: { nsfw: true }, readLater: [
    { key: 'narou:a', site: 'narou', title: 'A' },
    { key: 'narou18:r', site: 'narou18', title: 'R' },
    { key: 'narou:b', site: 'narou', title: 'B' },
  ], readSeq: { keys: ['narou:a', 'narou18:r', 'narou:b'], at: Date.now() } };
  const NH = loadCore(makeStore(d));
  const r = NH.nextPool(d, d.readLater[0]);
  assert.equal(r.next.key, 'narou:b');
  assert.equal(r.remaining, 1);
  d.readSeq = null;
  assert.equal(NH.nextPool(d, d.readLater[0]).next.key, 'narou:b');
});

test('mergeUpdates: 手で「未読の更新」へ移した作品は、サイトの一覧に無くてもリストから外さない', () => {
  const st = makeStore({ readLater: [{ key: 'narou:m', site: 'narou', id: 'm', title: 'M', kind: 'update', manualKind: true }] });
  const NH = loadCore(st);
  NH.mergeUpdates('narou', []);
  assert.equal(JSON.parse(st.raw).readLater.length, 1);
  NH.mergeUpdates('narou', [{ id: 'm', title: 'M', url: 'u', unread: 1, lastEp: 3 }]); // 一覧に出たら、ふつうの更新の作品になる
  assert.equal(JSON.parse(st.raw).readLater[0].manualKind, undefined);
});

// recordVisit (作品を開いたときの記録) の確認
test('recordVisit: 作品名の分からないまま入れた作品 (ID が仮の名前) は、開いたときの作品名に直す', () => {
  const st = makeStore({ readLater: [{ key: 'narou18:n1234ab', site: 'narou18', id: 'n1234ab', title: 'n1234ab' }, { key: 'narou:x', site: 'narou', id: 'x', title: '元の名前' }] });
  const NH = loadCore(st);
  NH.recordVisit({ site: 'narou18', id: 'n1234ab', episode: 1 }, '本当の作品名', 'u', false);
  NH.recordVisit({ site: 'narou', id: 'x', episode: 1 }, '別の名前', 'u', false);
  const d = JSON.parse(st.raw);
  assert.equal(d.readLater[0].title, '本当の作品名');
  assert.equal(d.readLater[1].title, '元の名前'); // 名前のある作品は変えない
});

// readState (話数・全話数・割合・読了の求め方) の確認。読書位置とサイトのしおりの両方を見る
test('readState: 話数・全話数・割合・短編を、読書位置とサイトのしおりから求める', () => {
  const NH = loadCore(makeStore({}));
  const now = Date.now();
  const d = { readLater: [], progress: {
    'narou:a': { ep: '12', y: 0.5, done: false, at: now },
    'narou:s': { ep: '0', y: 0.62, done: false, at: now },
    'narou:f': { ep: '30', y: 1, done: true, at: now },
    'narou:n': { ep: '5', y: 1, done: true, next: 'u6', at: now },
    'narou:old': { ep: '3', y: 0.2, done: false, at: now - 1000 },
    'kakuyomu:last': { ep: '1177354054880238394', y: 1, done: true, at: now }, // 話番号 (no) が分からないカクヨムで、次の話が無い話を読み終えた
    'kakuyomu:mid': { ep: '1177354054880238395', y: 0.5, done: false, at: now },
  } };
  const a = NH.readState(d, { key: 'narou:a', site: 'narou', total: 120, unread: 3 });
  assert.equal(a.ep, 12); assert.equal(a.total, 120); assert.ok(Math.abs(a.workPct - 11.5 / 120) < 1e-9);
  assert.equal(a.unread, 3); // サイトの未読と、アプリで読んだ分から求めた数 (109) の小さいほう
  const s = NH.readState(d, { key: 'narou:s', site: 'narou' });
  assert.equal(s.short, true); assert.equal(s.total, 1); assert.equal(s.workPct, 0.62);
  const f = NH.readState(d, { key: 'narou:f', site: 'narou', total: 30 });
  assert.equal(f.finished, true); assert.equal(f.unread, 0); assert.equal(f.workPct, 1);
  const n = NH.readState(d, { key: 'narou:n', site: 'narou', lastEp: 10 });
  assert.equal(n.ep, 6); assert.equal(n.workPct, 0.5); assert.equal(n.unread, 5);
  // 更新の確認のあと (urlAt) に読んでいなければ、サイトのしおり (行き先の話) から
  const kl = NH.readState(d, { key: 'kakuyomu:last', site: 'kakuyomu', total: 80 });
  assert.equal(kl.finished, true); assert.equal(kl.workPct, 1); // 話番号が分からなくても、最後の話 (次の話が無い) まで読み終えたら読了
  const km = NH.readState(d, { key: 'kakuyomu:mid', site: 'kakuyomu', total: 80 });
  assert.equal(km.finished, false); assert.equal(km.started, true);
  const o = NH.readState(d, { key: 'narou:old', site: 'narou', url: 'https://ncode.syosetu.com/n1234ab/8/', urlAt: now, lastEp: 20 });
  assert.equal(o.ep, 8); assert.equal(o.fromSite, true); assert.equal(o.unread, 13);
  const h = NH.readState(d, { key: 'hameln:1', site: 'hameln', url: 'https://syosetu.org/novel/1/12.html#nh-next' });
  assert.equal(h.ep, 13); assert.equal(h.workPct, null); // 全話数が分からなければ、全体の割合は出さない
  const z = NH.readState(d, { key: 'kakuyomu:1', site: 'kakuyomu', url: 'https://kakuyomu.jp/works/1', total: 48 });
  assert.equal(z.started, false); assert.equal(z.total, 48);
  // 未読の話数から位置を求める (カクヨムの続きの URL は話番号が無い)
  const k = NH.readState(d, { key: 'kakuyomu:2', site: 'kakuyomu', url: 'https://kakuyomu.jp/works/2/resume_reading', lastEp: 20, unread: 3 });
  assert.equal(k.ep, 18); assert.equal(k.fromSite, true); assert.equal(k.unread, 3);
  // 全話数より先の話を読んでいて、まだ終わっていない (話番号が飛ぶ・全話数が古い): 読了にせず、全話数を出さない
  d.progress['hameln:9'] = { ep: '52', y: 0.3, done: false, at: now };
  const g = NH.readState(d, { key: 'hameln:9', site: 'hameln', lastEp: 50, unread: 4 });
  assert.equal(g.finished, false); assert.equal(g.total, 0); assert.equal(g.ep, 52); assert.equal(g.unread, 4);
  d.progress['narou:z'] = { ep: '30', y: 1, done: true, next: 'u31', at: now };
  assert.equal(NH.readState(d, { key: 'narou:z', site: 'narou', total: 30 }).finished, false); // 次の話がある
});

test('safeUrl: https だけ通し、javascript: や空白・制御文字を含む URL は通さない', () => {
  const NH = loadCore(makeStore({}));
  assert.equal(NH.safeUrl('https://ncode.syosetu.com/n1234ab/1/'), true);
  assert.equal(NH.safeUrl('HTTPS://kakuyomu.jp/works/1'), true);
  assert.equal(NH.safeUrl('javascript://yomou.syosetu.com/%0Aalert(1)'), false);
  assert.equal(NH.safeUrl('javascript:alert(1)'), false);
  assert.equal(NH.safeUrl('http://syosetu.org/'), false);
  assert.equal(NH.safeUrl('https://syosetu.org/\nx'), false);
  assert.equal(NH.safeUrl('https:///path'), false);
  assert.equal(NH.safeUrl(null), false);
});

test('mergeUpdates: 読み終えて外した作品も、サイトに未読があれば、再び更新に入る (履歴や読書位置では判断しない)', () => {
  const st = makeStore({ readLater: [], history: [hist('narou:n1', 10, true)] });
  const NH = loadCore(st);
  assert.equal(NH.mergeUpdates('narou', [{ id: 'n1', title: 'B', url: 'u', unread: 1, lastEp: 11 }]).added, 1);
});

test('pruneProgress: リストの作品と、それ以外の最近 PROGRESS_KEEP 作品だけ残す', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  const progress = {};
  for (let i = 0; i < NH.PROGRESS_KEEP + 5; i++) progress['narou:n' + (1000 + i) + 'aa'] = { at: i };
  progress['hameln:9'] = { at: -1 }; // 古いがリストにある
  progress['hameln:8'] = { at: 100 }; // 新しいが、リストに無い (最近読んだ作品として残る)
  const d = { readLater: [{ key: 'hameln:9' }], progress };
  NH.pruneProgress(d);
  const keys = Object.keys(d.progress);
  assert.ok(keys.includes('hameln:9'));
  assert.ok(keys.includes('hameln:8'));
  assert.equal(keys.length, NH.PROGRESS_KEEP + 1); // hameln:9 + (hameln:8 を含む新しい PROGRESS_KEEP 件)
  assert.ok(!keys.includes('narou:n1000aa'));
});

test('siteKey / siteLabel: R18 はサイトごと、タブの名前を優先', () => {
  const st = makeStore({ readLater: [], settings: { siteNames: { noc: 'ノク' } } });
  const NH = loadCore(st);
  assert.equal(NH.siteKey({ site: 'narou18', sub: 'mnlt' }), 'mnlt');
  assert.equal(NH.siteKey({ site: 'narou18' }), 'narou18');
  assert.equal(NH.siteLabel({ site: 'narou18', sub: 'noc' }), 'ノク');
  assert.equal(NH.siteLabel({ site: 'narou18' }), 'R18');
  assert.equal(NH.siteLabel({ site: 'kakuyomu' }), 'カクヨム');
});

// 以下は tests.push で直接登録するテスト (test() と同じ形で、一覧の末尾に積む)
// collectOn / collectAny (更新確認の対象サイトの判定) の確認
tests.push(['collectOn / collectAny: 表示するサイトで、collectSites がオフでないもの', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.collectAny({}), true); // 未設定は全部対象
  const off = { settings: { collectSites: { hameln: false } } };
  assert.equal(NH.collectOn(off, 'hameln'), false);
  assert.equal(NH.collectOn(off, 'narou'), true);
  // 表示しないサイトは、collectSites がオンでも対象外。R18 は 3 サイトのどれかが表示中なら対象
  const hidden = { settings: { sites: { noc: false, mnlt: false, mid: true, kakuyomu: false } } };
  assert.equal(NH.collectOn(hidden, 'kakuyomu'), false);
  assert.equal(NH.collectOn(hidden, 'narou18'), true);
  assert.equal(NH.collectOn({ settings: { sites: { noc: false, mnlt: false, mid: false } } }, 'narou18'), false);
  // 全部オフなら collectAny は false
  const none = { settings: { collectSites: { narou: false, narou18: false, hameln: false, kakuyomu: false } } };
  assert.equal(NH.collectAny(none), false);
}]);

// NSFW モードの隠し方と、R18 を更新確認の対象から外すことの確認
tests.push(['NSFW モード: オンなら R18 の作品を隠し、R18 は更新確認の対象外 (オフなら何も変わらない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const on = { settings: { nsfw: true }, readLater: [{ key: 'hameln:1', site: 'hameln', r18: true }, { key: 'narou:n1', site: 'narou' }, { key: 'narou18:n2', site: 'narou18' }] };
  assert.equal(NH.nsfwOn(on), true);
  assert.equal(NH.nsfwHides(on, on.readLater[0]), true); // ハーメルンの R-18
  assert.equal(NH.nsfwHides(on, on.readLater[1]), false); // 通常の作品
  assert.equal(NH.nsfwHides(on, on.readLater[2]), true); // R18 のサイトの作品
  assert.equal(NH.nsfwHides(on, { key: 'hameln:1', site: 'hameln' }), true); // 履歴: 同じキーのリストの作品の印を見る
  assert.equal(NH.collectOn(on, 'narou18'), false);
  assert.equal(NH.collectOn(on, 'narou'), true);
  const off = { settings: {}, readLater: on.readLater };
  assert.equal(NH.nsfwOn(off), false);
  assert.equal(NH.nsfwHides(off, off.readLater[2]), false);
  assert.equal(NH.collectOn(off, 'narou18'), true);
}]);

// seqRest (絞り込みの並びの続き) の確認
tests.push(['seqRest: 絞り込みの並びの続きで、リストに無い作品 (読み終えて外した作品) は飛ばして順に返す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const item = (key) => ({ key });
  const d = { readLater: [item('a'), item('b'), item('d'), item('e')] };
  // 並びは a → c → e → b (並べ替え後の順)。c はリストに無い (読み終えて外した) ので飛ばす
  NH.setReadSeq(d, ['a', 'c', 'e', 'b']);
  assert.deepEqual(NH.seqRest(d, d.readLater[0]).map((x) => x.key), ['e', 'b']);
  assert.deepEqual(NH.seqRest(d, d.readLater[3]).map((x) => x.key), ['b']);
  assert.deepEqual(NH.seqRest(d, d.readLater[1]), []); // b は並びの最後 (続きは無い)
  assert.deepEqual(NH.seqRest(d, d.readLater[2]), null); // d は並びに無い (通常の次の作品を使う)
  // 絞り込みなし (null) や 1 日以上前の並びは使わない
  NH.setReadSeq(d, null);
  assert.equal(NH.seqRest(d, d.readLater[0]), null);
  NH.setReadSeq(d, ['a', 'b']);
  d.readSeq.at -= NH.READ_SEQ_TTL + 1;
  assert.equal(NH.seqRest(d, d.readLater[0]), null);
}]);

tests.push(['pruneHistory: 作品数と日数の上限で古い履歴を消す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const DAY = 86400000, now = Date.now();
  const mk = () => ({ history: [
    { key: 'a', at: now - 1 * DAY }, { key: 'b', at: now - 10 * DAY }, { key: 'c', at: now - 40 * DAY },
    { key: 'd', at: -1, siteAt: now - 2 * DAY }, // 公式にしか無い作品は、公式で見かけた時刻で数える
    { key: 'e', at: -2, siteAt: now - 100 * DAY },
  ] });
  // 未設定 = 300 作品・無期限なので何も消えない
  let d = mk(); assert.equal(NH.pruneHistory(d), 0); assert.equal(d.history.length, 5);
  // 日数 30: c と e が消える
  d = mk(); d.settings = { historyDays: 30 };
  assert.equal(NH.pruneHistory(d), 2); assert.deepEqual(d.history.map((e) => e.key), ['a', 'b', 'd']);
  // 作品数 2: 新しい順の先頭 2 件だけ残す
  d = mk(); d.settings = { historyMax: 2 };
  assert.equal(NH.pruneHistory(d), 3); assert.deepEqual(d.history.map((e) => e.key), ['a', 'b']);
  // 作品数 0 は無制限
  d = mk(); d.settings = { historyMax: 0 }; assert.equal(NH.pruneHistory(d), 0);
  // 履歴が無いデータでも落ちない
  assert.equal(NH.pruneHistory({ readLater: [] }), 0);
}]);

// readStates (読書の状態: 読みかけ・読了・閲覧済み) の確認
tests.push(['readStates: 話を読み終えても、次の話があれば読みかけ。最後の話は読了', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = {
    readLater: [],
    progress: {
      'narou:n1': { ep: '1', done: true, next: 'https://ncode.syosetu.com/n1/2/' },
      'narou:n2': { ep: '9', done: true },
      'narou:n3': { ep: '3', y: 0.4 },
    },
    history: [{ key: 'narou:n5' }],
  };
  const st = NH.readStates(d);
  assert.deepEqual(['narou:n1', 'narou:n2', 'narou:n3', 'narou:n4', 'narou:n5', 'narou:n6'].map(st), ['reading', 'done', 'reading', null, 'seen', null]);
}]);

tests.push(['readStates: 読書位置が消えた (リストから外した) 作品の読了は、履歴の最後の位置で見る。最後の話まで読んでいなければ閲覧済み', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const h = (key, no, done, total, ep = String(no)) => ({ key, ep, epNo: no, total, pr: { y: 1, done, ep }, at: 1 });
  const d = { readLater: [], progress: {}, history: [h('narou:a', 10, true, 10), h('narou:b', 5, true, 10), h('narou:c', 10, false, 10), { key: 'narou:s', ep: '0', status: 'short', pr: { y: 1, done: true, ep: '0' }, at: 1 }] };
  const st = NH.readStates(d);
  assert.deepEqual(['narou:a', 'narou:b', 'narou:c', 'narou:s'].map(st), ['done', 'seen', 'seen', 'done']);
}]);

tests.push(['fixLoginTitles: なろうの作品名が「ログイン」のまま残ったものを片付ける', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = {
    readLater: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: 'ログイン' }, { key: 'narou:n2', site: 'narou', id: 'n2', title: '本当の名前' }],
    history: [
      { key: 'narou:n1', site: 'narou', id: 'n1', title: 'ログイン' },
      { key: 'narou:n2', site: 'narou', id: 'n2', title: 'ログイン' },
      { key: 'kakuyomu:9', site: 'kakuyomu', id: '9', title: 'ログイン' }, // なろう以外は触らない (本当にその名前の作品かもしれない)
    ],
  };
  assert.equal(NH.fixLoginTitles(d), 3);
  assert.equal(d.readLater[0].title, 'n1'); // ID を仮の名前に (開いたときに直る)
  assert.deepEqual(d.history.map((e) => e.title), ['', '本当の名前', 'ログイン']);
  assert.equal(NH.fixLoginTitles(d), 0); // 2 回目は何もしない
  assert.equal(NH.fixLoginTitles({ readLater: [] }), 0);
}]);

// backupJson (バックアップ用の JSON。選んだ項目だけを入れる) の確認
tests.push(['backupJson: 選んだ項目だけ、無い項目は空で入れる', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [{ key: 'a' }], settings: { theme: 'dark' }, collectLog: { x: 1 } };
  const o = JSON.parse(NH.backupJson(d, ['list', 'history', 'settings'], '1.2.3'));
  assert.equal(o.app, 'yomikura'); // NH_EDITION が無いときの既定
  assert.equal(o.format, 1);
  assert.equal(o.appVersion, '1.2.3');
  assert.deepEqual(Object.keys(o.parts), ['list', 'history', 'settings']);
  assert.deepEqual(o.parts.list, [{ key: 'a' }]);
  assert.deepEqual(o.parts.history, []); // 無い項目は空
  assert.equal(JSON.stringify(o).includes('collectLog'), false); // 一時的なものは入れない
}]);

// ブロック (作品・作者・キーワード) の追加・削除と判定。ミュートとは別に持つ
tests.push(['ブロック: 作品・作者・キーワードで判定し、ミュートとは別に持つ', () => {
  const st = makeStore({ readLater: [], mute: { words: ['追放'], authors: [], mode: 'hide' } });
  const NH = loadCore(st);
  NH.addBlock('works', { key: 'narou:n1', title: 'A' });
  NH.addBlock('works', { key: 'narou:n1', title: 'A' }); // 重複は足さない
  NH.addBlock('authors', '作者X');
  NH.addBlock('words', 'ハーレム');
  let d = NH.load();
  assert.equal(JSON.stringify(NH.blockOf(d).works), JSON.stringify([{ key: 'narou:n1', title: 'A' }]));
  assert.equal(JSON.stringify(NH.muteOf(d).words), '["追放"]'); // ミュートはそのまま
  assert.equal(NH.blockReason(d, { key: 'narou:n1', title: 'なにか' }), 'この作品');
  assert.equal(NH.blockReason(d, { key: 'narou:n2', title: 't', author: '作者Ｘ' }), '作者: 作者Ｘ'); // 全角半角はそろえる
  assert.equal(NH.blockReason(d, { key: 'narou:n3', title: 't', tags: ['ハーレム'] }), 'キーワード: ハーレム');
  assert.equal(NH.blockReason(d, { key: 'narou:n4', title: '追放された' }), null); // ミュートのキーワードはブロックではない
  assert.equal(NH.muteReason(d, { title: '追放された' }), 'キーワード: 追放');
  NH.removeBlock('works', 'narou:n1');
  NH.removeBlock('words', 'ハーレム');
  d = NH.load();
  assert.equal(NH.blockReason(d, { key: 'narou:n1', title: 'x' }), null);
  assert.equal(NH.hasBlock(d), true); // 作者が残っている
  NH.removeBlock('authors', '作者X');
  assert.equal(NH.hasBlock(NH.load()), false);
  assert.equal(NH.hasBlock({ readLater: [] }), false);
}]);

test('nextPool: 読み終えた作品は後回し。読んでいない作品が無いときだけ選ぶ', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const short = (id) => ({ key: 'narou:' + id, site: 'narou', id, kind: 'later', status: 'short', url: 'u' + id });
  const read = { ep: '0', url: 'u', y: 1, done: true, at: 1 };
  const d = { readLater: [short('a'), short('b'), short('c')], progress: { 'narou:b': read } };
  let r = NH.nextPool(d, d.readLater[0]);
  assert.equal(r.next.key, 'narou:c'); assert.equal(r.remaining, 1);
  // 絞り込みの並びの続きでも同じ
  NH.setReadSeq(d, ['narou:a', 'narou:b', 'narou:c']);
  r = NH.nextPool(d, d.readLater[0]);
  assert.equal(r.seq, true); assert.equal(r.next.key, 'narou:c');
  // 読み終えた作品しか無ければ、並びの先頭
  d.progress['narou:c'] = read;
  r = NH.nextPool(d, d.readLater[0]);
  assert.equal(r.next.key, 'narou:b'); assert.equal(r.remaining, 2);
  // 同じ種類が読み終えた作品だけなら、もう一方のタブの読んでいない作品を先にする
  const e = { readLater: [{ ...short('a'), kind: 'update' }, { ...short('b'), kind: 'update' }, short('c')], progress: { 'narou:b': read } };
  assert.equal(NH.nextPool(e, e.readLater[0]).next.key, 'narou:c');
});

test('nextPool: 並びの続き > 同じ種類 > 残り全体の順で次の作品を選ぶ', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const mk = (id, kind) => ({ key: 'narou:' + id, kind, title: id });
  const a = mk('a', 'update'), b = mk('b', 'later'), c = mk('c', 'update');
  let d = { readLater: [a, b, c] };
  let r = NH.nextPool(d, a);
  assert.equal(r.next.key, 'narou:c'); // 同じ種類 (update) を優先
  assert.equal(r.remaining, 1);
  assert.equal(r.seq, false);
  d = { readLater: [a, b] };
  assert.equal(NH.nextPool(d, a).next.key, 'narou:b'); // 同じ種類が無ければ残り全体
  d = { readLater: [a], readSeq: { keys: ['narou:a'], at: Date.now() } };
  r = NH.nextPool(d, a);
  assert.equal(r.seq, true); // 並びの最後: 次は無い
  assert.equal(r.next, undefined);
});

test('selectEpisodes: すべて / 範囲 / えらぶ', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const eps = [1, 2, 3, 4].map((n) => ({ ep: String(n) }));
  const plan = { eps, todo: eps.filter((e) => e.ep !== '2') }; // 2 話目は保存済み
  // 話の一覧を「1,3,4」の形の文字列にして、結果を比べやすくする補助
  const ids = (l) => l.map((e) => e.ep).join(',');
  assert.equal(ids(NH.selectEpisodes(plan, { mode: 'all' })), '1,3,4');
  assert.equal(ids(NH.selectEpisodes(plan, { mode: 'range', from: 2, to: 3 })), '3'); // 目次の順番で数え、保存済みは除く
  assert.equal(ids(NH.selectEpisodes(plan, { mode: 'pick', picked: new Set(['4', '2']) })), '4');
});

test('scrollState: 本文の位置と、読み終えた判定', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  let r = NH.scrollState(100, 100, 1000, 500);
  assert.equal(r.y, 0);
  assert.equal(r.done, false);
  r = NH.scrollState(600, 100, 1000, 500);
  assert.equal(r.y, 0.5);
  assert.equal(r.done, true); // 画面の下端が本文の 100%
});

test('sanitize: 型が違う項目と、壊れた作品を捨てて、画面が白くならないようにする', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  const d = NH.sanitize({ readLater: [null, 5, {}, { key: 'narou:a1', url: 'u' }], settings: 'x', progress: null, history: [1, { key: 'narou:a1', at: 5 }] });
  assert.deepEqual(d.readLater.map((e) => e.key), ['narou:a1']);
  assert.equal('settings' in d, false);
  assert.equal('progress' in d, false);
  assert.equal(JSON.stringify(d.history), '[{"key":"narou:a1","at":5,"site":"narou","id":"a1","title":"","appAt":5}]'); // 閲覧履歴は配列なので残す (オブジェクト扱いで消した不具合の再発防止)。壊れた行だけ捨てる (site・id・title はキーから補う。アプリで読んだ時刻 at から appAt も補う)
  assert.equal('history' in NH.sanitize({ readLater: [], history: {} }), false);
  assert.equal(JSON.stringify(NH.sanitize('5')), '{"readLater":[]}'); // 数字や文字なら空のデータ (vm の別の環境のオブジェクトなので JSON で比べる)
  assert.equal(JSON.stringify(NH.sanitize(null)), '{"readLater":[]}');
});

test('sanitize: key だけの作品は site・id をキーから補い、題名を文字にする (読み込んだバックアップで「undefined」のカードが出た)', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  const d = NH.sanitize({
    readLater: [{ key: 'narou:n0000aa' }, { key: 'nocolon' }, { key: 'hameln:5', site: 'hameln', id: 5, title: 7 }],
    favorites: [{ key: 'narou:n3333dd', title: {} }, { key: '' }],
    history: [{ key: 'narou:n2222cc', title: null }],
  });
  assert.deepEqual(d.readLater.map((e) => [e.key, e.site, e.id, e.title]), [['narou:n0000aa', 'narou', 'n0000aa', ''], ['nocolon', undefined, undefined, ''], ['hameln:5', 'hameln', 5, '']]); // 入っている id (数) は書き換えない。キーに「:」が無ければ補わない
  assert.deepEqual(d.favorites.map((e) => [e.key, e.site, e.title]), [['narou:n3333dd', 'narou', '']]);
  assert.equal(d.history[0].title, '');
  assert.equal(NH.titleOf(d.readLater[0]), '(作品名不明)');
  assert.equal(NH.titleOf({ title: '題' }), '題');
});

// cleanNode (本文の HTML を安全な形に直す処理) の確認。挿絵・画像リンク・書式・表・<style> を場合ごとに見る
test('cleanNode: 挿絵は端末に保存した物 (img/...) だけ残す。サイトの画像の URL は残さない', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  // DOM の代わりの最小の要素 (el) と文字ノード (txt) を作る補助。cleanNode に渡すために使う
  const el = (tag, attrs, kids) => ({ nodeType: 1, tagName: tag, childNodes: kids || [], getAttribute: (k) => (attrs && k in attrs ? attrs[k] : null) });
  const txt = (v) => ({ nodeType: 3, nodeValue: v });
  const root = el('DIV', {}, [
    el('IMG', { 'data-nh-local': 'img/i0a1b2c3d.jpg' }),
    el('IMG', { src: 'img/i0a1b2c3d.png' }),              // 保存したあとの本文 (読む画面で使う)
    el('IMG', { src: 'https://evil.example/x.jpg' }),      // サイトの URL: 残さない
    el('IMG', { src: 'img/../../x.jpg' }),                 // 形が違う: 残さない
    el('IMG', { 'data-nh-local': 'img/i0a1b2c3d.svg' }),   // SVG は対象外: 残さない
    el('P', {}, [txt('本文 & <b>')]),
  ]);
  assert.equal(NH.cleanNode(root), '<img src="img/i0a1b2c3d.jpg" alt=""><img src="img/i0a1b2c3d.png" alt=""><p>本文 &amp; &lt;b&gt;</p>');
});

test('cleanNode: 画像へのリンク (ハーメルンの【挿絵表示】) は、保存した画像があればその画像に、なければリンクの文字だけ残す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const el = (tag, attrs, kids) => ({ nodeType: 1, tagName: tag, childNodes: kids || [], getAttribute: (k) => (attrs && k in attrs ? attrs[k] : null) });
  const txt = (v) => ({ nodeType: 3, nodeValue: v });
  const link = (attrs) => el('A', { href: 'http://syosetu.org/img/user/v2/1/2/3.jpg', ...attrs }, [txt('【挿絵表示】')]);
  assert.equal(NH.cleanNode(el('DIV', {}, [link({ 'data-nh-local': 'img/i0a1b2c3d.jpg' })])), '<img src="img/i0a1b2c3d.jpg" alt="">'); // 保存した: 画像 (リンクの文字は出さない)
  assert.equal(NH.cleanNode(el('DIV', {}, [link({})])), '【挿絵表示】'); // 保存していない: 文字だけ (リンクの URL は残さない)
  assert.equal(NH.cleanNode(el('DIV', {}, [link({ 'data-nh-local': 'https://evil.example/x.jpg' })])), '【挿絵表示】'); // 形が違う印は信用しない
});

// 書式 (ハーメルンの掲示板形式・色・大小など): 許可したクラス・色・目印・>>N だけ残す
const fmt = () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const el = (tag, attrs, kids) => ({ nodeType: 1, tagName: tag, childNodes: kids || [], getAttribute: (k) => (attrs && k in attrs ? attrs[k] : null),
    get textContent() { return (kids || []).map((k) => (k.nodeType === 3 ? k.nodeValue : k.textContent)).join(''); } });
  const txt = (v) => ({ nodeType: 3, nodeValue: v });
  const run = (...kids) => NH.cleanNode(el('DIV', {}, kids));
  return { el, txt, run };
};

test('cleanNode 書式: 許可したクラスと色だけ残し、何も付かない span / div は今までどおり中身だけにする', () => {
  const { el, txt, run } = fmt();
  assert.equal(run(el('SPAN', {}, [txt('素')])), '素'); // 書式なし: 中身だけ
  assert.equal(run(el('DIV', { class: 'unknown' }, [txt('素')])), '素'); // 許可していないクラス: 中身だけ
  assert.equal(run(el('SPAN', { class: 'bold big evil' }, [txt('強')])), '<span class="bold big">強</span>');
  assert.equal(run(el('SPAN', { class: 'color', style: 'color:#0000EE' }, [txt('名')])), '<span class="color" style="color:#0000EE">名</span>');
  assert.equal(run(el('DIV', { class: 'bgcolor', style: 'background-color:#f2eaea' }, [txt('枠')])), '<div class="bgcolor" style="background-color:#f2eaea">枠</div>');
  assert.equal(run(el('DIV', { class: 'center' }, [txt('中')])), '<div class="center">中</div>');
});

test('cleanNode 書式: スタイルは許可した項目だけ、値の形も確かめる (url() や expression は通さない)', () => {
  const { el, txt, run } = fmt();
  const st = (style, cls = 'color') => run(el('SPAN', { class: cls, style }, [txt('x')]));
  // 許可した style は、expected の形 (空白や !important を整えた形) で出ることを確かめる
  const kept = (style, expected) => assert.equal(st(style), '<span class="color" style="' + expected + '">x</span>', style);
  const dropped = (style) => assert.equal(st(style), '<span class="color">x</span>', style);
  kept('color:rgb(1, 2, 3);background-color:red;border-color:#abc', 'color:rgb(1, 2, 3);background-color:red;border-color:#abc');
  kept('font-size:0.85em;display:inline-block;width:100%;line-height:0em', 'font-size:0.85em;display:inline-block;width:100%;line-height:0em');
  kept('box-sizing:border-box;white-space:normal;overflow:hidden !important;border:1px solid #000;border-radius:1em', 'box-sizing:border-box;white-space:normal;overflow:hidden;border:1px solid #000;border-radius:1em');
  kept('transform:rotateX(180deg);position:relative;left:10px;top:-5px;z-index:3', 'transform:rotateX(180deg);position:relative;left:10px;top:-5px;z-index:3');
  kept('writing-mode:vertical-rl;-webkit-writing-mode:vertical-rl;text-orientation:upright;text-combine-upright:all', 'writing-mode:vertical-rl;-webkit-writing-mode:vertical-rl;text-orientation:upright;text-combine-upright:all');
  kept('animation-name:blink-anim-1-90;animation-duration:5s;animation-iteration-count:900;animation-delay:2s;animation-timing-function:ease', 'animation-name:blink-anim-1-90;animation-duration:5s;animation-iteration-count:900;animation-delay:2s;animation-timing-function:ease');
  kept('filter:blur(2px)', 'filter:blur(2px)');
  kept('filter:opacity(0.50)', 'filter:opacity(0.50)');
  kept('-webkit-text-stroke:1px #0000FF', '-webkit-text-stroke:1px #0000FF');
  kept('background-image:linear-gradient(to right, #FF0000 50%,#FFFFFF 50%);background-size:200% 200%;background-clip: text;-webkit-background-clip:text', 'background-image:linear-gradient(to right, #FF0000 50%,#FFFFFF 50%);background-size:200% 200%;background-clip:text;-webkit-background-clip:text');
  // 通さない物
  dropped('color:url(javascript:alert(1))');
  dropped('background-image:url(https://evil.example/x.png)');
  dropped('background-image:linear-gradient(to right, red 50%, url(x) 50%)');
  dropped('position:fixed'); // 画面に固定して、読む画面を覆えてしまう
  dropped('z-index:99'); // バー (10) の上には出さない
  dropped('display:none');
  dropped('width:calc(100% - 1px)');
  dropped('filter:drop-shadow(0 0 1px red)');
  dropped('filter:url(#x)');
  dropped('transform:matrix(1,2,3,4,5,6)');
  dropped('animation-name:a b');
  dropped('animation-name:1abc');
  dropped('content:"x"');
  dropped('behavior:url(x.htc)');
  // 継承されたプロパティの名前 (constructor など) が、許可表に当たって例外にならない
  dropped('constructor:1');
  dropped('__proto__:1');
  dropped('toString:1');
  dropped('background-color:expression(alert(1))');
  dropped('color:"><script>');
  dropped('font-size:9em'); // 極端な大きさ
  dropped('font-size:1px'); // 単位は em と % だけ
  dropped('-webkit-text-stroke:1px url(x)');
});

test('cleanNode 書式: クラスは許可した物だけ (動く装飾・脚注・番号つき)', () => {
  const { el, txt, run } = fmt();
  const c = (cls) => run(el('SPAN', { class: cls }, [txt('x')]));
  assert.equal(c('tag_blink'), '<span class="tag_blink">x</span>');
  assert.equal(c('shake-1 tag_shake'), '<span class="shake-1 tag_shake">x</span>');
  assert.equal(c('vib-12 tag_vib'), '<span class="vib-12 tag_vib">x</span>');
  assert.equal(c('inner_marquee tag_inview'), '<span class="inner_marquee tag_inview">x</span>');
  assert.equal(c('shake-123'), 'x'); // 数字が長い
  assert.equal(c('evil webfont_subset'), 'x'); // 許可していないクラス
  assert.equal(c('tag_blink onclick'), '<span class="tag_blink">x</span>');
});

test('cleanNode 書式: 脚注 (a.footnote_number / a.footnote_link) とページ内ジャンプ。ほかのリンクは文字だけ', () => {
  const { el, txt, run } = fmt();
  assert.equal(run(el('A', { class: 'footnote_number', href: '#fn_V2iCKpPW1', id: 'f_V2iCKpPW1' }, [txt('注')])), '<a class="footnote_number" href="#fn_V2iCKpPW1" id="f_V2iCKpPW1">注</a>');
  assert.equal(run(el('A', { class: 'footnote_link', href: '#f_V2iCKpPW1', id: 'fn_V2iCKpPW1' }, [txt('注')])), '<a class="footnote_link" href="#f_V2iCKpPW1" id="fn_V2iCKpPW1">注</a>');
  assert.equal(run(el('A', { class: 'footnote_number', href: 'javascript:alert(1)', id: 'f_x' }, [txt('注')])), '注'); // 行き先が違う
  assert.equal(run(el('A', { class: 'footnote_number', href: '#fn_x', id: 'bad id' }, [txt('注')])), '注'); // ID が違う
  assert.equal(run(el('A', { class: 'jump_link', href: '#jump.uenohou' }, [txt('上へ')])), '<a class="jump_link" href="#jump.uenohou">上へ</a>');
  assert.equal(run(el('A', { class: 'jump_link', href: 'https://syosetu.org/?mode=url_jump&url=https%3A%2F%2Fyahoo.co.jp%2F', target: '_blank' }, [txt('外部')])), '外部'); // 外部サイトへのリンクは文字だけ
  assert.equal(run(el('A', { href: 'https://evil.example/' }, [txt('link')])), 'link');
  assert.equal(run(el('SPAN', { id: 'jump.uenohou' }, [])), '<span id="jump.uenohou"></span>'); // 行き先の目印
});

test('cleanNode 書式: カクヨムの傍点 (em.emphasisDots) は印を残す。ただの em は今までどおり', () => {
  const { el, txt, run } = fmt();
  assert.equal(run(el('EM', { class: 'emphasisDots' }, [el('SPAN', {}, [txt('傍')]), el('SPAN', {}, [txt('点')])])), '<em class="emphasisDots">傍点</em>');
  assert.equal(run(el('EM', {}, [txt('強調')])), '<em>強調</em>');
  assert.equal(run(el('EM', { class: 'evil emphasisDots2' }, [txt('x')])), '<em>x</em>');
});

test('cleanNode 書式: 上付き・下付き・表のセルの結合', () => {
  const { el, txt, run } = fmt();
  assert.equal(run(el('SUP', {}, [txt('上')]), el('SUB', {}, [txt('下')])), '<sup>上</sup><sub>下</sub>');
  const th = el('TH', { class: 'bordercolor', style: 'border-color:#00f;text-align:center;', colspan: '3', rowspan: '1', onclick: 'x()' }, [txt('見出し')]);
  assert.equal(run(th), '<th class="bordercolor" colspan="3" style="border-color:#00f;text-align:center">見出し</th>'); // rowspan="1" は付けない
  assert.equal(run(el('TD', { colspan: '99999' }, [txt('x')])), '<td>x</td>'); // 桁が多い物は通さない
});

test('cleanNode 書式: 本文の中の <style> は @keyframes (opacity / transform) だけ残す', () => {
  const { el, txt, run } = fmt();
  const css = '@keyframes blink-anim-1-90 {  0%{opacity:0}1%{opacity:1}90%{opacity:1}91%{opacity:0} 100%{opacity:0}}' +
    '@keyframes evil { 0%{opacity:0;background:url(https://evil.example/x)} 100%{opacity:1}}' + // 外れた宣言がある定義は捨てる
    'body { display: none } .x { color: red }' + // ふつうの CSS は捨てる
    '@keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)}}';
  assert.equal(run(el('STYLE', {}, [txt(css)])), '<style>@keyframes blink-anim-1-90{0%{opacity:0}1%{opacity:1}90%{opacity:1}91%{opacity:0}100%{opacity:0}}@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}</style>');
  assert.equal(run(el('STYLE', {}, [txt('body{display:none}')])), ''); // 残る物が無ければ <style> も出さない
  assert.equal(run(el('STYLE', {}, [txt('@keyframes x{0%{opacity:1}} </style><script>alert(1)</script>')])), '<style>@keyframes x{0%{opacity:1}}</style>');
});

test('cleanNode 書式: 引用元の目印 (jump.rN / jump.rNe)。形が違う物は通さない。>>N のリンクは文字だけ残す', () => {
  const { el, txt, run } = fmt();
  assert.equal(run(el('SPAN', { id: 'jump.r233' }, [])), '<span id="jump.r233"></span>');
  assert.equal(run(el('SPAN', { id: 'jump.r233e' }, [])), '<span id="jump.r233e"></span>');
  assert.equal(run(el('SPAN', { id: 'x" onclick="alert(1)' }, [txt('a')])), 'a');
  assert.equal(run(el('P', { id: 'jump.r5' }, [txt('p')])), '<p>p</p>'); // p の id は残さない
  const a = el('A', { class: 'bbs_template_popup', 'data-res-num': '233', href: '#jump.r233' }, [txt('>>233')]);
  assert.equal(run(a), '&gt;&gt;233'); // リンクは外し、文字だけ (ページの JS が作ったリンクでも、生の HTML の文字でも、同じになる)
  assert.equal(run(el('A', { href: 'https://evil.example/' }, [txt('link')])), 'link'); // ふつうのリンクは中身だけ
});

test('cleanNode 書式: 表 (枠線の色・背景色だけ)。script や属性は落とす', () => {
  const { el, txt, run } = fmt();
  const td = el('TD', { class: 'bordercolor bgcolor', style: 'border-color:#a9a9a9;background-color:#ffffff;', onclick: 'x()' }, [txt('セル')]);
  const t = el('TABLE', { class: 'tag_table bordercolor', style: 'border-color:#a9a9a9', bordercolor: '#000' }, [el('TBODY', {}, [el('TR', {}, [td])]), el('SCRIPT', {}, [txt('alert(1)')])]);
  assert.equal(run(t), '<table class="tag_table bordercolor" style="border-color:#a9a9a9"><tbody><tr><td class="bordercolor bgcolor" style="border-color:#a9a9a9;background-color:#ffffff">セル</td></tr></tbody></table>');
});

test('epNumber: なろう・ハーメルンは ep、カクヨムは no (目次の並びの番号)。短編・分からないものは null', () => {
  const NH = loadCore(makeStore({}));
  assert.equal(NH.epNumber({ ep: '18' }), 18);
  assert.equal(NH.epNumber({ ep: '119', no: 120 }), 120); // no があれば優先
  assert.equal(NH.epNumber({ ep: '822139839701948462', no: 37 }), 37); // カクヨムの話 ID は連番でない
  assert.equal(NH.epNumber({ ep: '822139839701948462' }), null); // no が未記録の読書位置
  assert.equal(NH.epNumber({ ep: '0' }), null); // 短編
  assert.equal(NH.epNumber({ ep: '3', no: 0 }), 3); // 不正な no は使わない
  assert.equal(NH.epNumber({ ep: '3', no: 2.5 }), 3);
  assert.equal(NH.epNumber({ ep: '3', no: 100000 }), 3);
  assert.equal(NH.epNumber(null), null);
  assert.equal(NH.epNumber(undefined), null);
});

test('collectActive: 設定で対象 かつ ログインしているサイトだけ。logins が未記録なら、ログイン済みとみなす。R18 はなろうと同じログイン', () => {
  const NH = loadCore(makeStore({}));
  const d = (settings, logins) => ({ settings, logins });
  assert.equal(NH.collectActive(d({}), 'narou'), true); // logins が無い (まだ写していない) = ログイン済み扱い
  assert.equal(NH.collectAnyActive(d({})), true);
  const none = { narou: false, hameln: false, kakuyomu: false };
  assert.equal(NH.collectAnyActive(d({}, none)), false); // どこにもログインしていない
  assert.equal(NH.collectActive(d({}, { narou: true, hameln: false, kakuyomu: false }), 'hameln'), false); // ログインしていないサイトは飛ばす
  assert.equal(NH.collectActive(d({}, { narou: true }), 'narou'), true);
  assert.equal(NH.collectActive(d({}, { narou: true }), 'narou18'), true); // R18 はなろうのログイン
  assert.equal(NH.collectActive(d({}, { narou: false, kakuyomu: true }), 'narou18'), false);
  // ログインしていても、設定で対象でなければ確認しない
  assert.equal(NH.collectActive(d({ collectSites: { hameln: false } }, { hameln: true }), 'hameln'), false);
  assert.equal(NH.collectActive(d({ sites: { kakuyomu: false } }, { kakuyomu: true }), 'kakuyomu'), false);
  assert.equal(NH.collectActive(d({ nsfw: true }, { narou: true }), 'narou18'), false); // NSFW モードで R18 の確認はオフ
  assert.equal(NH.collectAnyActive(d({ collectSites: { narou: false, hameln: false } }, { kakuyomu: true })), true);
  assert.equal(NH.loginOf(d({}, { hameln: false }), 'hameln'), false);
  assert.equal(NH.loginOf(null, 'hameln'), true);
});

test('裏での確認の時刻: ほかの時刻と 30 分以上あける (0:00 をまたぐ差も測る)', () => {
  const NH = loadCore(makeStore({}));
  assert.equal(NH.BG_MIN_GAP, 30);
  assert.equal(NH.timeGap('07:00', '07:30'), 30);
  assert.equal(NH.timeGap('23:50', '00:10'), 20); // 0:00 をまたぐ
  assert.equal(NH.timeGap('07:00', 'abc'), Infinity); // 読めない値は比べない
  const times = ['07:30', '21:00'];
  assert.equal(NH.timeSlotOk(times, -1, '07:59'), false); // 追加: 29 分差
  assert.equal(NH.timeSlotOk(times, -1, '08:00'), true); // 30 分ちょうどは OK
  assert.equal(NH.timeSlotOk(times, -1, '07:00'), true);
  assert.equal(NH.timeSlotOk(times, -1, '07:01'), false); // 07:30 の 29 分前
  assert.equal(NH.timeSlotOk(times, -1, '06:45'), true); // 45 分前
  assert.equal(NH.timeSlotOk(times, 0, '07:45'), true); // 自分自身 (0 番目) は比べない: 時刻 1 を 07:30 → 07:45 に直せる
  assert.equal(NH.timeSlotOk(times, 0, '20:45'), false); // 21:00 に 15 分差
  assert.equal(NH.timeSlotOk(['00:10'], -1, '23:50'), false);
  assert.equal(NH.freeTimeSlot(['07:30', '21:00']), '12:00');
  assert.equal(NH.freeTimeSlot(['12:00']), '12:30'); // 12:00 は使えない。次の空き (30 分刻み)
  // 30 分刻みで 1 日の時刻を全部並べる。すべて埋まっているとき、空きが無いことを確かめるため
  const full = []; for (let m = 0; m < 1440; m += 30) full.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  assert.equal(NH.freeTimeSlot(full), null); // 30 分刻みで埋まっている: 追加できない
});

test('NH.load: 版が変わらない間は読み直さず、書き込みのあとは新しい内容を返す', () => {
  const st = makeStore({ readLater: [] });
  let gets = 0;
  const get = st.api.get;
  st.api.get = (t) => { gets++; return get(t); };
  const NH = loadCore(st);
  assert.equal(NH.load(), NH.load());
  assert.equal(gets, 1);
  NH.update((d) => d.readLater.push({ key: 'narou:n1' }));
  assert.equal(NH.load().readLater.length, 1); // 版が進んだので読み直す
  assert.equal(NH.load(), NH.load());
});

// ---- 追加: 履歴・読書位置・ミュート・バックアップなど ----
const D = 86400000;
const now = () => Date.now();
const NO_TITLE_DOC = { createElement: () => ({ textContent: '' }), head: { appendChild: () => {} }, documentElement: { appendChild: () => {} }, querySelectorAll: () => [] };

test('recordVisit: 履歴に新しい順で入り、目次を開いただけなら読んだ話は残す', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  const w = { site: 'narou', id: 'n1111aa' };
  NH.recordVisit({ ...w, episode: 3 }, '作品A', 'https://x/n1111aa/3/', false);
  NH.recordVisit({ site: 'narou', id: 'n2222bb', episode: null }, '作品B', 'https://x/n2222bb/', false);
  NH.recordVisit({ ...w, episode: null }, '作品A', 'https://x/n1111aa/', false); // 目次だけ
  const h = JSON.parse(st.raw).history;
  assert.deepEqual(h.map((e) => e.key), ['narou:n2222bb', 'narou:n1111aa']); // 目次だけでは、順番も時刻も変えない
  assert.equal(h[1].url, 'https://x/n1111aa/3/');
  assert.equal(h[1].ep, '3');
  assert.ok(h[1].at === h[1].appAt && h[1].at > 0);
  NH.recordVisit({ ...w, episode: null }, '作品A', 'https://x/n1111aa/', true); // 短編扱いなら url / ep も更新して先頭へ
  assert.equal(JSON.parse(st.raw).history[0].url, 'https://x/n1111aa/');
});

test('recordVisit: 作品名が分からなければ記録しない。履歴オフなら記録しない。名前は履歴 / リストから補う', () => {
  const st = makeStore({ readLater: [{ key: 'narou:n1111aa', site: 'narou', id: 'n1111aa', title: 'リストの名前' }] });
  const NH = loadCore(st);
  NH.recordVisit({ site: 'narou', id: 'n9999zz', episode: 1 }, '', 'u', false);
  assert.equal(JSON.parse(st.raw).history, undefined);
  NH.recordVisit({ site: 'narou', id: 'n1111aa', episode: 1 }, '', 'u', false);
  assert.equal(JSON.parse(st.raw).history[0].title, 'リストの名前');
  const off = makeStore({ readLater: [], settings: { history: false } });
  const NH2 = loadCore(off);
  NH2.recordVisit({ site: 'narou', id: 'n1111aa', episode: 1 }, 'A', 'u', false);
  assert.equal(JSON.parse(off.raw).history, undefined);
});

test('recordVisit: 履歴オフでも R18 のサイト (sub) はリストに書き足す。書き込みは 1 回で済む', () => {
  const st = makeStore({ readLater: [{ key: 'narou18:n1111aa', site: 'narou18', id: 'n1111aa', title: 'R' }], settings: { history: false } });
  const NH = loadCore(st, { location: { href: 'https://noc.syosetu.com/n1111aa/', hostname: 'noc.syosetu.com', pathname: '/n1111aa/' } });
  const v0 = st.v;
  NH.recordVisit({ site: 'narou18', id: 'n1111aa', episode: null }, 'R', 'u', false);
  assert.equal(JSON.parse(st.raw).readLater[0].sub, 'noc');
  assert.equal(st.v - v0, 1);
  const st2 = makeStore({ readLater: [{ key: 'narou18:n1111aa', site: 'narou18', id: 'n1111aa', title: 'R' }] });
  const NH2 = loadCore(st2, { location: { href: 'https://noc.syosetu.com/n1111aa/', hostname: 'noc.syosetu.com', pathname: '/n1111aa/' } });
  NH2.recordVisit({ site: 'narou18', id: 'n1111aa', episode: 2 }, 'R', 'u', false);
  const d2 = JSON.parse(st2.raw);
  assert.equal(d2.readLater[0].sub, 'noc');
  assert.equal(d2.history[0].sub, 'noc');
  assert.equal(st2.v, 1); // リストの sub と履歴を 1 回の書き込みで
});

test('addLater: 履歴に連載状態・全話数が覚えてあれば、リストの項目に引き継ぐ (作品ページのメニューから足したときも)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [], history: [{ key: 'narou:n1234ab', status: 'complete', total: 286, totalAt: 5 }] };
  assert.equal(NH.addLater(d, { site: 'narou', id: 'n1234ab', url: 'https://ncode.syosetu.com/n1234ab/' }, '作品', ''), 'added');
  assert.equal(d.readLater[0].status, 'complete');
  assert.equal(d.readLater[0].total, 286);
  // 読書位置が消えている作品は、履歴に覚えた最後の位置から戻す (外したあとの足し直し)
  const d3 = { readLater: [], progress: {}, history: [{ key: 'narou:n1234ab', url: 'https://ncode.syosetu.com/n1234ab/5/', ep: '5', pr: { y: 0.3, done: false }, at: 99 }] };
  NH.addLater(d3, { site: 'narou', id: 'n1234ab', url: 'u' }, '作品', '');
  assert.equal(d3.progress['narou:n1234ab'].ep, '5'); assert.equal(d3.progress['narou:n1234ab'].y, 0.3); assert.equal(d3.progress['narou:n1234ab'].done, false);
  const d4 = { readLater: [], progress: { 'narou:n1234ab': { ep: '9', y: 1, done: true, at: 1 } }, history: d3.history };
  NH.addLater(d4, { site: 'narou', id: 'n1234ab', url: 'u' }, '作品', '');
  assert.equal(d4.progress['narou:n1234ab'].ep, '9'); // 読書位置が残っていれば、上書きしない
  // 途中の話を読み終えて外した作品: 次の話も戻す (無いと、続きが作品のトップになり、一覧で「読了」と出る)
  const ep5 = 'https://ncode.syosetu.com/n1234ab/5/', ep6 = 'https://ncode.syosetu.com/n1234ab/6/';
  const d7 = { readLater: [], history: [{ key: 'narou:n1234ab', url: ep5, ep: '5', at: 99 }], progress: { 'narou:n1234ab': { ep: '5', url: ep5, y: 1, done: true, next: ep6, at: 99 } } };
  NH.noteHistoryPos(d7, 'narou:n1234ab', 99);
  d7.progress = {};
  NH.addLater(d7, { site: 'narou', id: 'n1234ab', url: 'u' }, '作品', '');
  assert.equal(NH.resumeUrl(d7, d7.readLater[0]), ep6);
  assert.equal(NH.readStates(d7)('narou:n1234ab'), 'reading');
  // ページから読めた状態があれば、そちらを優先する
  const d2 = { readLater: [], history: [{ key: 'narou:n1234ab', status: 'complete' }] };
  NH.addLater(d2, { site: 'narou', id: 'n1234ab', url: 'u' }, '作品', 'serial');
  assert.equal(d2.readLater[0].status, 'serial');
  // 4 話を読み終えたあと、5 話を開いてすぐ離れた (5 話の位置は記録されていない): 4 話の番号・読了を 5 話に当てない
  const d5 = { readLater: [], progress: {}, history: [{ key: 'narou:n1234ab', url: 'https://ncode.syosetu.com/n1234ab/5/', ep: '5', epNo: 4, epNoEp: '4', pr: { y: 1, done: true, ep: '4' }, at: 99 }] };
  NH.addLater(d5, { site: 'narou', id: 'n1234ab', url: 'u' }, '作品', '');
  const p5 = d5.progress['narou:n1234ab'];
  assert.equal(p5.ep, '5'); assert.equal(p5.no, undefined); assert.equal(p5.y, 0); assert.equal(p5.done, false);
  assert.equal(NH.epNumber(p5), 5);
  // ハーメルンの R-18 (作品情報で調べた結果) も引き継ぐ (NSFW モードで隠すため)
  const d6 = { readLater: [], history: [{ key: 'hameln:1', r18: true }] };
  NH.addLater(d6, { site: 'hameln', id: '1', url: 'u' }, '作品', '');
  assert.equal(d6.readLater[0].r18, true);
});

test('historyPos: 履歴に覚えた番号・読み具合は、最後に開いた話のものだけ使う (古い記録・短編はそのまま)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const pr = (ep) => ({ y: 0.5, done: false, ep });
  // historyPos の結果を JSON の文字列にして比べる補助 (別の realm の値のため)
  const pos = (e) => JSON.stringify(NH.historyPos(e)); // 別の realm (vm) の値なので、文字列にして比べる
  assert.equal(pos({ ep: '7', epNo: 7, epNoEp: '7', pr: pr('7') }), JSON.stringify({ no: 7, pr: pr('7') }));
  assert.equal(pos({ ep: '8', epNo: 7, epNoEp: '7', pr: pr('7') }), JSON.stringify({ no: null, pr: null })); // 8 話を開いてすぐ離れた
  assert.equal(pos({ ep: 'abc', epNo: 3, pr: { y: 0.2, done: true } }), JSON.stringify({ no: 3, pr: { y: 0.2, done: true } })); // 覚えた話の印が無い古い記録
  assert.equal(pos({ ep: null, pr: pr('0') }), JSON.stringify({ no: null, pr: pr('0') })); // 短編 (話番号 '0')
  assert.equal(pos({ ep: '2' }), JSON.stringify({ no: null, pr: null }));
});

test('noteEpisodeRead / fmtEpisodes: 日ごとに読んだ話を足し (重複なし・昇順)、古い日は消す。連続する話は「3〜5」にまとめる', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  // 指定した月日の正午の時刻 (ms) を作る補助。日付の境目でずれないように正午にしている
  const at = (m, day) => new Date(2026, m - 1, day, 12).getTime();
  const d = { history: [{ key: 'narou:n1', site: 'narou', id: 'n1' }], readLater: [] };
  assert.equal(NH.noteEpisodeRead(d, 'narou:n1', 5, at(10, 17)), true);
  assert.equal(NH.noteEpisodeRead(d, 'narou:n1', 3, at(10, 17)), true);
  assert.equal(NH.noteEpisodeRead(d, 'narou:n1', 5, at(10, 17)), false); // 同じ話は重ねない
  assert.equal(NH.noteEpisodeRead(d, 'narou:zz', 1, at(10, 17)), false); // 履歴に無い作品
  assert.equal(JSON.stringify(d.history[0].reads['2026-10-17']), '[3,5]');
  NH.noteEpisodeRead(d, 'narou:n1', 4, at(10, 18));
  NH.noteEpisodeRead(d, 'narou:n1', 6, at(12, 1)); // 30 日より前の日は消える
  assert.equal(JSON.stringify(Object.keys(d.history[0].reads)), '["2026-12-01"]');
  assert.equal(NH.fmtEpisodes([1, 2, 3, 5, 7, 8]), '1〜3・5・7〜8');
  assert.equal(NH.fmtEpisodes([4]), '4');
  assert.equal(NH.fmtEpisodes([1, 3, 5, 7, 9, 10, 11], 3), '…・5・7・9〜11'); // 多すぎるときは、最後の 3 まとまり
  assert.equal(NH.fmtEpisodes([]), '');
  assert.equal(NH.dayKey(at(1, 5)), '2026-01-05');
});

test('pruneHistory: 日数と作品数の両方で古いものを消す (既定は 300 作品・無期限)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  // n 件の履歴を作る補助。今から ago ミリ秒前を基準に、1 件ごとに 1 ms ずつ古くする
  const mk = (n, ago) => Array.from({ length: n }, (_, i) => ({ key: 'narou:n' + i, at: now() - ago - i }));
  const d = { readLater: [], history: mk(305, 0) };
  assert.equal(NH.pruneHistory(d), 5);
  assert.equal(d.history.length, 300);
  const d2 = { readLater: [], settings: { historyDays: 7, historyMax: 0 }, history: [{ key: 'a', at: now() - 10 * D }, { key: 'b', at: 1, siteAt: now() - D }, { key: 'c', at: now() - D }] };
  assert.equal(NH.pruneHistory(d2), 1); // 公式で見かけた時刻 (siteAt) が新しければ残る
  assert.deepEqual(d2.history.map((e) => e.key), ['b', 'c']);
  const d3 = { readLater: [], settings: { historyMax: 2 }, history: mk(5, 0) };
  NH.pruneHistory(d3);
  assert.equal(d3.history.length, 2);
  assert.equal(NH.pruneHistory({ readLater: [] }), 0);
});

test('importSiteHistory: 新しい作品だけ数え、公式にしか無い作品はアプリで読んだ作品より後ろに並べる', () => {
  const st = makeStore({ readLater: [], history: [{ key: 'hameln:1', site: 'hameln', id: '1', title: 'A', at: now() - 1000, appAt: now() - 1000 }] });
  const NH = loadCore(st);
  const items = [{ id: '2', title: 'B', url: 'u2', total: 7 }, { id: '1', title: 'A', url: 'u1', total: null }];
  assert.equal(NH.importSiteHistory('hameln', items), 1);
  const h = JSON.parse(st.raw).history;
  assert.deepEqual(h.map((e) => e.id), ['1', '2']);
  assert.equal(h[1].at, -1); // 公式の並びの 1 番目
  assert.equal(h[1].total, 7);
  assert.equal(h[0].siteUrl, 'u1');
  assert.ok(h[0].appAt, 'アプリで読んだ印は残る');
  assert.equal(NH.importSiteHistory('hameln', items), 0); // 2 回目は増えない
  const off = makeStore({ readLater: [], settings: { history: false } });
  assert.equal(loadCore(off).importSiteHistory('hameln', items), 0);
  assert.equal(JSON.parse(off.raw).history, undefined);
});

test('sanitize: 履歴の同じキーの作品は、先頭 (新しい方) だけ残す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [], history: [{ key: 'a', at: 9, title: '新' }, { key: 'b', at: 8 }, { key: 'a', at: 1, title: '古' }] });
  assert.deepEqual(Array.from(d.history, (x) => x.key), ['a', 'b']);
  assert.equal(d.history[0].title, '新');
});

test('sanitize: アプリで読んだ時刻 (at > 0) だけを持つ古い履歴は、appAt を補う (「公式の履歴のみ」に入れない)。公式だけの履歴 (at <= 0) はそのまま', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [], history: [{ key: 'a', at: 500 }, { key: 'b', at: 400, appAt: 300 }, { key: 'c', at: -1, siteAt: 9 }, { key: 'e', at: 0 }] });
  assert.deepEqual(Array.from(d.history, (x) => x.appAt), [500, 300, undefined, undefined]);
});

test('sanitize: 履歴の読んだ話の記録 (reads) の形をそろえる (日付でない鍵・配列でない日・数でない話を捨てる)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [], history: [
    { key: 'a', at: 1, reads: { '2026-12-01': null, 'x': [1], '2026-12-02': [3, 'z', 4, 1.5] } },
    { key: 'b', at: 1, reads: [1, 2] },
    { key: 'c', at: 1, reads: 'bad' },
  ] });
  assert.equal(JSON.stringify(d.history[0].reads), '{"2026-12-02":[3,4]}');
  assert.equal('reads' in d.history[1], false);
  assert.equal('reads' in d.history[2], false);
  assert.equal(NH.fmtEpisodes(d.history[0].reads['2026-12-02'], 12), '3〜4'); // 開いた欄の表示が例外にならない
});

test('sanitize: 使わなくなった古い項目 (設定の pruneDone / pruneDays / barButtonLight / barSplit / barWide・読書位置の lt・履歴の読み具合の last) は、読み込むときに除く', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({
    readLater: [],
    settings: { pruneDone: true, pruneDays: 30, barButtonLight: 1, barSplit: 2, barWide: 3, theme: 'dark' },
    progress: { 'hameln:1': { ep: '3', y: 1, done: true, next: null, at: 1, lt: 13 } },
    history: [{ key: 'hameln:1', at: 1, pr: { y: 1, done: true, ep: '3', last: 13 } }],
  });
  assert.deepEqual(Object.keys(d.settings), ['theme']);
  assert.equal('lt' in d.progress['hameln:1'], false);
  assert.deepEqual(Object.keys(d.history[0].pr), ['y', 'done', 'ep']);
});

test('sanitize: 同じキーの作品は最初の 1 つだけ残し、古い読了の印 (done / doneAt) は残る作品からも外す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [{ key: 'a', done: false, doneAt: 5, title: '1' }, { key: 'a', title: '2' }, { key: 'b' }] });
  assert.deepEqual(d.readLater.map((x) => x.key), ['a', 'b']);
  assert.equal(d.readLater[0].title, '1');
  assert.deepEqual([d.readLater[0].done, d.readLater[0].doneAt], [undefined, undefined]);
});

test('seqRest: 並びの時刻 (at) が無い・壊れているときは、期限切れとして使わない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [{ key: 'a' }, { key: 'b' }], readSeq: { keys: ['a', 'b'] } };
  assert.equal(NH.seqRest(d, d.readLater[0]), null);
});

test('sanitize: 以前の版で「読了」の印 (done) を付けて隠していた作品は、読み込むときにリストから外す (読んだ記録は履歴に残る)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [{ key: 'a', done: true, doneAt: 1 }, { key: 'b', done: false }, { key: 'c' }], history: [{ key: 'a' }] });
  assert.deepEqual(d.readLater.map((x) => x.key), ['b', 'c']);
  assert.deepEqual(d.history.map((x) => x.key), ['a']);
});

// ミュート (muteReason) とブロック (blockReason) の判定。作者は完全一致、キーワードは部分一致で見る
test('blockReason / muteReason: 作者は完全一致、キーワードはタイトルとタグに含まれれば一致 (全角半角・大小は区別しない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [], mute: { authors: ['山田 太郎'], words: ['ＴＳ'], block: { works: [{ key: 'narou:n1', title: 'x' }], authors: ['悪者'], words: ['ng'] } } };
  assert.equal(NH.muteReason(d, { title: 'a', author: '山田 太郎', tags: [] }), '作者: 山田 太郎');
  assert.equal(NH.muteReason(d, { title: 'a', author: '山田', tags: [] }), null);
  assert.equal(NH.muteReason(d, { title: 'ts もの', author: '', tags: [] }), 'キーワード: ＴＳ');
  assert.equal(NH.muteReason(d, { title: 'a', author: '', tags: ['TS転生'] }), 'キーワード: ＴＳ');
  assert.equal(NH.blockReason(d, { key: 'narou:n1', title: 'q' }), 'この作品');
  assert.equal(NH.blockReason(d, { key: 'narou:n2', title: 'q', author: '悪者' }), '作者: 悪者');
  assert.equal(NH.blockReason(d, { key: 'narou:n2', title: 'NG集', tags: [] }), 'キーワード: ng');
  assert.equal(NH.blockReason(d, { key: 'narou:n2', title: 'ok' }), null);
  assert.equal(NH.blockReason({ readLater: [] }, { key: 'k', title: 't' }), null);
  assert.equal(NH.hasBlock(d), true);
  assert.equal(NH.hasBlock({ readLater: [] }), false);
});

test('muteReason: タグのミュート (tags) はタグとだけ完全一致で比べ、題名・部分一致では隠さない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [], mute: { tags: ['転生'] } };
  assert.equal(NH.muteReason(d, { title: 'a', author: '', tags: ['恋愛', '転生'] }), 'タグ: 転生');
  assert.equal(NH.muteReason(d, { title: '転生した話', author: '', tags: [] }), null);
  assert.equal(NH.muteReason(d, { title: 'a', author: '', tags: ['異世界転生'] }), null);
  assert.equal(NH.muteReason({ readLater: [], mute: { tags: ['ｔｓ'] } }, { title: 'a', tags: ['TS'] }), 'タグ: TS'); // 全角半角・大小は区別しない
  NH.addMute('tags', '悪役令嬢');
  NH.addMute('tags', '悪役令嬢');
  assert.deepEqual([...NH.muteOf(NH.load()).tags], ['悪役令嬢']);
  NH.removeMute('tags', '悪役令嬢');
  assert.deepEqual([...NH.muteOf(NH.load()).tags], []);
});

test('addBlock / addMute: 重複を足さず、removeBlock で外せる', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  NH.addBlock('works', { key: 'narou:n1', title: 'T' });
  NH.addBlock('works', { key: 'narou:n1', title: 'T' });
  NH.addBlock('words', ' ＮＧ ');
  NH.addBlock('words', 'ng');
  NH.addMute('authors', 'A'); NH.addMute('authors', 'a');
  let m = JSON.parse(st.raw).mute;
  assert.equal(m.block.works.length, 1);
  assert.deepEqual(m.block.words, ['ＮＧ']);
  assert.deepEqual(m.authors, ['A']); // 大小違いは同じ扱い
  NH.removeBlock('works', 'narou:n1');
  assert.equal(JSON.parse(st.raw).mute.block.works.length, 0);
});

test('resumeUrl: 読書位置が新しければそれ。読了なら次の話。更新取得の方が新しければ url', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const it = { key: 'k', url: 'upd', urlAt: 1000 };
  assert.equal(NH.resumeUrl({ progress: {} }, it), 'upd');
  assert.equal(NH.resumeUrl({ progress: { k: { url: 'ep3', at: 2000, done: false } } }, it), 'ep3');
  assert.equal(NH.resumeUrl({ progress: { k: { url: 'ep3', at: 2000, done: true, next: 'ep4' } } }, it), 'ep4');
  assert.equal(NH.resumeUrl({ progress: { k: { url: 'ep3', at: 2000, done: true, next: null } } }, it), 'upd'); // 次が無い
  assert.equal(NH.resumeUrl({ progress: { k: { url: 'old', at: 500 } } }, it), 'upd'); // 更新取得の方が新しい
  assert.equal(NH.resumeUrl({}, it), 'upd');
});

// 読書の統計。日付は端末の時刻 (ローカル) なので、時刻は new Date(年, 月, 日, 時) で作る (どのタイムゾーンでも同じ結果になる)
const at = (m, d, h = 12) => new Date(2026, m - 1, d, h).getTime();

test('noteRead / statsSummary: 話数・文字数・作品数・連続日数', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [] };
  NH.noteRead(d, 'narou:n1', 1000, at(10, 9));
  NH.noteRead(d, 'narou:n1', 2000, at(10, 10, 9));
  NH.noteRead(d, 'hameln:5', 500, at(10, 10, 21));
  NH.noteRead(d, 'narou:n1', 1500, at(10, 11));
  const s = NH.statsSummary(d, at(10, 11, 23));
  assert.deepEqual(JSON.parse(JSON.stringify(s.today)), { e: 1, c: 1500, works: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(s.week)), { e: 4, c: 5000, works: 2 });
  assert.equal(s.all.e, 4); assert.equal(s.all.c, 5000);
  assert.equal(s.streak.now, 3); assert.equal(s.streak.best, 3);
  assert.equal(s.last14.length, 14); assert.equal(s.last14[13].day, '2026-10-11'); assert.equal(s.last14[13].e, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(s.top)), [{ key: 'narou:n1', n: 3 }, { key: 'hameln:5', n: 1 }]);
});

test('statsSummary: 今日まだ読んでいなければ、昨日までの連続日数。途切れたら 0、最長は残る', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [] };
  [1, 2, 3, 4, 8, 9].forEach((day) => NH.noteRead(d, 'a:1', 10, at(10, day)));
  assert.equal(NH.statsSummary(d, at(10, 9, 8)).streak.now, 2);  // 8・9 日。今日 (9 日) は読んだ
  assert.equal(NH.statsSummary(d, at(10, 10, 8)).streak.now, 2); // 10 日はまだ。昨日 (9 日) まで
  assert.equal(NH.statsSummary(d, at(10, 11, 8)).streak.now, 0); // 10 日に読んでいなければ途切れ
  assert.equal(NH.statsSummary(d, at(10, 11, 8)).streak.best, 4);
});

test('statsSummary: 月をまたぐ連続・今日・記録なし', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [] };
  NH.noteRead(d, 'a:1', 1, at(9, 30)); NH.noteRead(d, 'a:1', 1, at(10, 1));
  assert.equal(NH.statsSummary(d, at(10, 1, 20)).streak.now, 2);
  const empty = NH.statsSummary({ readLater: [] }, at(10, 1));
  assert.equal(empty.all.e, 0); assert.equal(empty.streak.now, 0); assert.equal(empty.last14.length, 14); assert.equal(empty.top.length, 0);
});

// NSFW モードがオンの間は、よく読んだ作品に R18 の作品を出さない (合計には数える)。r18 の印は、リストから外した作品なら履歴の記録で見る
test('statsSummary: NSFW モードの間は、R18 の作品を上位に出さない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { settings: { nsfw: true }, readLater: [], history: [{ key: 'hameln:9', site: 'hameln', r18: true }, { key: 'hameln:8', site: 'hameln' }] };
  ['narou18:n1', 'hameln:9', 'hameln:8', 'narou:n2'].forEach((key) => NH.noteRead(d, key, 1, at(10, 1)));
  const s = NH.statsSummary(d, at(10, 1, 20));
  assert.deepEqual([...s.top.map((x) => x.key)].sort(), ['hameln:8', 'narou:n2']);
  assert.equal(s.today.e, 4);
  d.settings.nsfw = false;
  assert.equal(NH.statsSummary(d, at(10, 1, 20)).top.length, 4);
});

test('readChars / readOnce: 文字数は空白・改行を除く。読了は、開いているあいだ 1 回だけ数える', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.readChars(' あい\n う　え\t'), 4); // 半角・全角の空白と改行は数えない
  assert.equal(NH.readChars(null), 0); assert.equal(NH.readChars(undefined), 0);
  const first = NH.readOnce(false);
  assert.equal(first(false), false); // まだ最後まで読んでいない
  assert.equal(first(true), true);   // 初めて最後まで読んだ
  assert.equal(first(true), false);  // 同じ話では、もう数えない
  assert.equal(first(false), false);
  assert.equal(NH.readOnce(true)(true), false); // 前に最後まで読んだ話を開き直した: 数えない
  assert.equal(NH.readOnce(undefined)(true), true);
});

test('noteRead: 設定でオフなら記録しない。古い日は old に足して捨てる。型の違うデータでも落ちない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const off = { readLater: [], settings: { stats: false } };
  NH.noteRead(off, 'a:1', 10, at(10, 1));
  assert.equal(off.readStats, undefined);
  const d = { readLater: [], readStats: { days: 'こわれた', old: null } }; // 型の違う保存データでも、数え直して続けられる
  for (let i = 0; i < NH.STATS_DAYS + 5; i++) NH.noteRead(d, 'a:1', 10, new Date(2025, 0, 1 + i, 12).getTime()); // 400 日を 5 日超える
  assert.equal(Object.keys(d.readStats.days).length, NH.STATS_DAYS);
  assert.equal(d.readStats.old.e, 5); assert.equal(d.readStats.old.c, 50); // 古い 5 日は合計に足して捨てた
  assert.equal(NH.statsSummary(d, new Date(2025, 0, 1 + NH.STATS_DAYS + 4, 12).getTime()).all.e, NH.STATS_DAYS + 5); // 全期間の合計は減らない
});

test('pauseMs: 1.5〜3 秒。範囲外の乱数でも、短くならない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.pauseMs(0), 1500);
  assert.ok(NH.pauseMs(0.5) > 2200 && NH.pauseMs(0.5) < 2300);
  assert.ok(NH.pauseMs(1) < 3000);
  for (const r of [-5, 7, NaN, Infinity, undefined === 0 ? 0 : -Infinity]) assert.ok(NH.pauseMs(r) >= 1500 && NH.pauseMs(r) < 3000, String(r));
});

test('isBackupApp: 版が決めた形式名だけ読み込める (ほかの版の形式も読めるかは、版が決める)', () => {
  const single = loadCore(makeStore({ readLater: [] }));
  assert.ok(single.isBackupApp('yomikura'));
  assert.ok(!single.isBackupApp('old-name')); // 何も決めていなければ、自分の形式だけ
  const multi = loadCore(makeStore({ readLater: [] }), { NH_EDITION: { backupApp: 'old-name', backupApps: ['old-name', 'yomikura'] } });
  assert.equal(multi.BACKUP_APP, 'old-name');
  assert.ok(multi.isBackupApp('old-name'));
  assert.ok(multi.isBackupApp('yomikura'));
  for (const bad of ['', 'other', undefined, null, 'Yomikura']) assert.ok(!single.isBackupApp(bad) && !multi.isBackupApp(bad), String(bad));
});

test('backupJson: 形式・項目ごとの出し分け・無い項目は空', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [{ key: 'a' }], settings: { size: 110 }, history: [{ key: 'h' }] };
  const j = JSON.parse(NH.backupJson(d, ['list', 'progress', 'history'], '1.2.3'));
  assert.equal(j.format, 1);
  assert.equal(j.app, NH.BACKUP_APP);
  assert.equal(j.appVersion, '1.2.3');
  assert.deepEqual(Object.keys(j.parts), ['list', 'progress', 'history']);
  assert.deepEqual(j.parts.list, [{ key: 'a' }]);
  assert.deepEqual(j.parts.progress, {}); // 無い項目は空 (オブジェクト)
  assert.ok(!Number.isNaN(Date.parse(j.exportedAt)));
  assert.deepEqual(JSON.parse(NH.backupJson({ readLater: [] }, ['history'])).parts.history, []);
  assert.equal(JSON.parse(NH.backupJson(d, ['settings'])).appVersion, '');
});

test('restoredSettings: 読み込む設定は初回の画面を出さず、アイコンの「後で」の予約は戻さない (古いファイルで、次の起動にアイコンが変わらない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const v = { theme: 'dark', launcherIconPending: 'night' };
  const s = NH.restoredSettings(v);
  assert.equal(s.theme, 'dark');
  assert.equal(s.welcomed, true);
  assert.equal('launcherIconPending' in s, false);
  assert.equal(v.launcherIconPending, 'night'); // 元のファイルの中身は変えない
});

test('SITE_DEFS: 名前・掲載サイト・既定が 1 つの定義から導かれる (従来の形のまま)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.deepEqual({ ...NH.SITE_NAMES }, { narou: 'なろう', narou18: 'R18', hameln: 'ハーメルン', kakuyomu: 'カクヨム' });
  assert.deepEqual({ ...NH.SUB_NAMES }, { noc: 'ノクターン', mnlt: 'ムーンライト', mid: 'ミッドナイト' });
  assert.deepEqual({ ...NH.SITE_DEFAULT }, { narou: true, hameln: true, kakuyomu: true, noc: true, mnlt: true, mid: true });
  assert.deepEqual([...NH.R18_SITES], ['noc', 'mnlt', 'mid']);
  assert.deepEqual([...NH.COLLECT_IDS], ['narou', 'narou18', 'hameln', 'kakuyomu']);
  assert.deepEqual([...NH.COLLECT_ORDER].sort(), [...NH.COLLECT_IDS].sort()); // 順が違うだけで、同じサイトの集まり
  assert.equal(NH.COLLECT_ORDER[0], 'hameln');
  assert.equal(NH.siteLabel({ site: 'narou18', sub: 'mnlt' }), 'ムーンライト');
});

// 一覧ページの取得 (fetchListDoc) の判定。確認画面・年齢確認は、人が通すために止める
test('fetchListDoc: 403/429/503・確認画面は challenge、それ以外の 4xx/5xx は http エラー (ログインなしと誤判定しない)', async () => {
  // 応答の状態 (res) とタイトルを決めて、偽の fetch と DOMParser を持つ NH を作る補助
  const mk = (res, title = '') => loadCore(makeStore({ readLater: [] }), {
    location: { href: 'https://syosetu.com/favnovelmain/list/', hostname: 'syosetu.com', pathname: '/favnovelmain/list/', search: '', origin: 'https://syosetu.com' },
    fetch: async () => ({ status: res, ok: res < 400, text: async () => '<html></html>' }),
    DOMParser: class { parseFromString() { return { title, body: {} }; } },
  });
  const NH0 = mk(200);
  NH0.sleep = async () => {};
  assert.equal((await NH0.fetchListDoc('https://syosetu.com/x', 1)).title, '');
  for (const code of [403, 429, 503]) { const NH = mk(code); NH.sleep = async () => {}; await assert.rejects(() => NH.fetchListDoc('https://syosetu.com/x', 1), /challenge/); }
  for (const code of [404, 500, 502]) { const NH = mk(code); NH.sleep = async () => {}; await assert.rejects(() => NH.fetchListDoc('https://syosetu.com/x', 1), new RegExp('http ' + code)); }
  const NH2 = mk(200, 'Just a moment...'); NH2.sleep = async () => {};
  await assert.rejects(() => NH2.fetchListDoc('https://syosetu.com/x', 1), /challenge/);
  // R18 の年齢確認の画面も、人が通す画面として止める (なろう = 「年齢確認」、ハーメルン = 「R18閲覧確認ページ」)
  for (const title of ['年齢確認', 'R18閲覧確認ページ']) { const NH3 = mk(200, title); NH3.sleep = async () => {}; await assert.rejects(() => NH3.fetchListDoc('https://syosetu.com/x', 1), /challenge/); }
  const NH4 = mk(200, '年齢確認のお知らせ'); NH4.sleep = async () => {}; assert.equal((await NH4.fetchListDoc('https://syosetu.com/x', 1)).title, '年齢確認のお知らせ'); // 似たタイトルは止めない
});

// watchWork (作品ページで話が変わったことを知らせる処理) の確認
test('watchWork: 作品 / 話が変わったときだけ 1 度呼ぶ (一覧どうしの移動・同じ URL は呼ばない)', () => {
  const loc = { href: 'https://kakuyomu.jp/works/1/episodes/10', hostname: 'kakuyomu.jp', pathname: '/works/1/episodes/10', search: '' };
  const hist = { pushState(_a, _b, url) { loc.href = new URL(url, loc.href).href; }, replaceState(_a, _b, url) { loc.href = new URL(url, loc.href).href; } };
  const listeners = {};
  let intervalFn = null;
  const NH = loadCore(makeStore({ readLater: [] }), {
    location: loc, history: hist, addEventListener: (ev, f) => (listeners[ev] = f), setInterval: (f) => (intervalFn = f),
  });
  NH.register({ id: 'kakuyomu', match: () => true, parseWork: (u) => { const m = new URL(u).pathname.match(/^\/works\/(\d+)(?:\/episodes\/(\d+))?$/); return m ? { id: m[1], episode: m[2] || null } : null; } });
  let n = 0;
  const changed = NH.watchWork(() => n++);
  {
    hist.replaceState(null, '', '/works/1/episodes/10?x=1'); // 同じ話
    assert.equal(n, 0);
    assert.equal(changed(), false);
    hist.pushState(null, '', '/works/1/episodes/11');
    assert.equal(n, 1);
    assert.equal(changed(), true);
    intervalFn(); listeners.popstate();
    assert.equal(n, 1, '1 度だけ');
  }
  // history を使わない移動も、定期確認で気づく
  loc.href = 'https://kakuyomu.jp/works/2';
  const n2 = n;
  intervalFn();
  assert.equal(n, n2); // すでに通知済み
  const NH2 = loadCore(makeStore({ readLater: [] }), { location: { ...loc, href: 'https://kakuyomu.jp/rankings/all/daily' }, history: { pushState() {}, replaceState() {} }, addEventListener() {}, setInterval: (f) => (intervalFn = f) });
  NH2.register({ id: 'kakuyomu', match: () => true, parseWork: () => null });
  let m = 0;
  NH2.watchWork(() => m++);
  intervalFn();
  assert.equal(m, 0); // 作品でないページどうしでは何もしない
});

test('watchWork: 移る直前に beforeChange を呼ぶ (まだ前の話のうちに)。移ったあとの確認は止める', () => {
  const loc = { href: 'https://kakuyomu.jp/works/1/episodes/10', hostname: 'kakuyomu.jp', pathname: '/works/1/episodes/10', search: '' };
  const hist = { pushState(_a, _b, url) { loc.href = new URL(url, loc.href).href; }, replaceState(_a, _b, url) { loc.href = new URL(url, loc.href).href; } };
  let cleared = 0;
  const NH = loadCore(makeStore({ readLater: [] }), {
    location: loc, history: hist, addEventListener() {}, setInterval: () => 7, clearInterval: (t) => { if (t === 7) cleared++; },
  });
  NH.register({ id: 'kakuyomu', match: () => true, parseWork: (u) => { const m = new URL(u).pathname.match(/^\/works\/(\d+)(?:\/episodes\/(\d+))?$/); return m ? { id: m[1], episode: m[2] || null } : null; } });
  const seen = [];
  NH.watchWork(() => seen.push('change'), () => seen.push('before:' + loc.pathname));
  hist.pushState(null, '', '/works/1/episodes/11');
  assert.deepEqual(seen, ['before:/works/1/episodes/10', 'change']);
  assert.equal(cleared, 1);
  hist.pushState(null, '', '/works/1/episodes/12');
  assert.equal(seen.length, 2, '移ったあとは呼ばない');
});

test('NH.load の結果を書き換えると例外 (__NH_READONLY の検査)。NH.update と読み取りの関数は通る', () => {
  const st = makeStore({ readLater: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: 'A', done: false, kind: 'update' }], history: [], progress: { 'narou:n1': { url: 'u', at: 1 } } });
  const NH = loadCore(st, { __NH_READONLY: true });
  const d = NH.load();
  assert.throws(() => { d.readLater.push({}); }, /書き換えられません/);
  assert.throws(() => { d.readLater[0].done = true; }, /書き換えられません/);
  assert.throws(() => { delete d.progress['narou:n1']; }, /書き換えられません/);
  // 読み取りだけの関数
  NH.readStates(d)('narou:n1'); NH.resumeUrl(d, d.readLater[0]); NH.nextPool(d, d.readLater[0]); NH.blockReason(d, { key: 'x', title: 't' });
  NH.muteOf(d); NH.blockOf(d); NH.nsfwOn(d); NH.collectAnyActive(d); NH.findItem(d, { site: 'narou', id: 'n1' });
  // 書き込みの関数は NH.update の中で (update は別に読み直すので通る)
  NH.recordVisit({ site: 'narou', id: 'n1', episode: 1 }, 'A', 'u', false);
  NH.mergeUpdates('narou', [{ id: 'n1', title: 'A', url: 'u', unread: 1, lastEp: 2 }]);
  NH.importSiteHistory('narou', [{ id: 'n2', title: 'B', url: 'u' }]);
  NH.addBlock('words', 'x'); NH.addMute('authors', 'y');
  assert.equal(NH.load().history.length, 2);
});


test('NH.hintDue / hintDone: 出すのは、ヒントがオフでなく、まだ見ていないときだけ。見たことにしても、ほかの設定と、ほかのヒントは消えない', () => {
  const s = makeStore({ readLater: [], settings: { font: 'mincho', hintsSeen: { other: true } } });
  const NH = loadCore(s);
  assert.equal(NH.hintDue('a'), true);
  assert.equal(NH.hintDue('other'), false);
  NH.hintDone('a');
  assert.equal(NH.hintDue('a'), false);
  const st = JSON.parse(s.raw).settings;
  assert.equal(st.font, 'mincho');
  assert.deepEqual(st.hintsSeen, { other: true, a: true });
  const off = loadCore(makeStore({ readLater: [], settings: { hints: false } })); // 設定でヒントをオフにしていれば、見ていなくても出さない
  assert.equal(off.hintDue('a'), false);
  assert.equal(loadCore(makeStore({ readLater: [] })).hintDue('a'), true); // 設定が無い (新規) なら出す
});

test('ガイド: 手順は、操作を見分けて順に進む。足す数は始めてからの増え方で数え、終えるか、やめるか、で止まる', () => {
  // 「後で読む」の作品を n 件作る補助。extra を渡すと、各作品にその状態を足す
  const later = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ key: 'narou:' + i, kind: 'later', done: false, ...extra }));
  const s = makeStore({ readLater: later(3), settings: { font: 'mincho' } });
  const NH = loadCore(s);
  const d = () => JSON.parse(s.raw);
  assert.equal(NH.guideActive(d()), false); // 始めていない
  assert.equal(NH.guideStep(d()), -1);
  assert.equal(NH.guideNext(d(), { onRanking: true }), -1);
  NH.update((x) => NH.guideStart(x));
  assert.equal(NH.guideStep(d()), 0);
  assert.equal(d().settings.guide.base, 3); // 始める前から 3 件あった
  assert.equal(d().settings.font, 'mincho'); // ほかの設定は消えない
  assert.match(NH.guideText(d()), /ランキング/);
  assert.equal(NH.guideNext(d(), {}), 0); // 何もしていない
  assert.equal(NH.guideNext(d(), { onList: true }), 0); // 順番どおり (先の手順の操作だけでは進まない)
  assert.equal(NH.guideNext(d(), { onRanking: true }), 1);
  NH.update((x) => NH.guideSet(x, 1));
  assert.match(NH.guideText(d()), /いま 0 \/ 2/);
  // 1 つ足しただけでは進まない。2 つで進む (始める前にあった 3 件は数えない)
  NH.update((x) => { x.readLater = later(4); });
  assert.match(NH.guideText(d()), /いま 1 \/ 2/);
  assert.equal(NH.guideNext(d(), {}), 1);
  NH.update((x) => { x.readLater = later(5); });
  assert.equal(NH.guideNext(d(), {}), 2);
  assert.equal(NH.guideNext(d(), { onList: true }), 3); // 続けて満たしていれば、まとめて進む
  assert.equal(NH.guideNext(d(), { onList: true, onWork: true }), 4); // 4 = 終わり
  NH.update((x) => NH.guideSet(x, 4));
  assert.deepEqual(d().settings.guide, { step: 'done' });
  assert.equal(NH.guideActive(d()), false);
  assert.equal(NH.guideNext(d(), { onWork: true }), -1); // 終えたあとは動かない
  NH.update((x) => NH.guideStart(x));
  NH.update((x) => NH.guideStop(x));
  assert.deepEqual(d().settings.guide, { step: 'off' });
  assert.equal(NH.guideActive(d()), false);
  // 読了・更新の作品は「後で読む」に数えない
  const t = makeStore({ readLater: [...later(1, { done: true }), ...later(1, { kind: 'update' })] });
  const N2 = loadCore(t);
  N2.update((x) => N2.guideStart(x));
  assert.equal(JSON.parse(t.raw).settings.guide.base, 0);
});

test('NH.flag / flagOf: 未設定は既定 (既定はオン)。書かれていればその真偽。既定オフの項目は def に false', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.flag({}, 'x'), true);
  assert.equal(NH.flag({ settings: {} }, 'x'), true);
  assert.equal(NH.flag({ settings: { x: false } }, 'x'), false);
  assert.equal(NH.flag({ settings: { x: true } }, 'x'), true);
  assert.equal(NH.flag({ settings: { x: null } }, 'x'), true);
  assert.equal(NH.flag({ settings: { x: 0 } }, 'x'), true); // 既定オンは false のときだけオフ (early.js と同じ)
  assert.equal(NH.flag({ settings: { x: 0 } }, 'x', false), false);
  assert.equal(NH.flag({}, 'x', false), false);
  assert.equal(NH.flag({ settings: { x: true } }, 'x', false), true);
  assert.equal(NH.flagOf(undefined, 'x'), true);
  assert.equal(NH.flagOf({ x: false }, 'x'), false);
  assert.equal(NH.historyOn({ settings: { history: false } }), false);
  assert.equal(NH.statsOn({}), true);
});

test('mergeUpdates: サイトの一覧に無い「更新」の作品は、読書位置・メモ・ジャンルがあってもなくても、何も変えずに残る (消さない・「後で読む」へ移さない・未読の数も変えない)', () => {
  const st = makeStore({ readLater: [
    { key: 'hameln:1', site: 'hameln', id: '1', title: 'A', kind: 'update', unread: 1, lastEp: 5, memo: 'メモ' },
    { key: 'hameln:2', site: 'hameln', id: '2', title: 'B', kind: 'update', unread: 2, lastEp: 5, tag: '恋愛' },
    { key: 'hameln:3', site: 'hameln', id: '3', title: 'C', kind: 'update', unread: 3, lastEp: 5 },
  ], progress: {
    'hameln:1': { url: 'u', ep: '5', y: 0.4, done: false, at: Date.now() }, // 読んでいる途中
    'hameln:2': { url: 'u', ep: '5', y: 1, done: true, at: Date.now() },    // 読み終えた
  } });
  const before = JSON.parse(st.raw);
  const r = loadCore(st).mergeUpdates('hameln', []); // 3 作品とも、サイトの未読の一覧には無い
  const after = JSON.parse(st.raw);
  assert.deepEqual(after.readLater, before.readLater); // 1 つも、消えず・移らず・変わらない
  assert.deepEqual(after.progress, before.progress);
  assert.deepEqual([r.added, r.updates, r.trace.length], [0, 0, 0]);
});

test('mergeUpdates: 一覧を最後まで見ていない・カテゴリを絞って確認したときも、取得に無い作品は何も変えない。取得した作品のカテゴリは覚える', () => {
  const st = makeStore({ readLater: [
    { key: 'narou:a', site: 'narou', id: 'a', title: 'A', kind: 'update', cat: 1, unread: 2 },
    { key: 'narou:b', site: 'narou', id: 'b', title: 'B', kind: 'update', cat: 2, unread: 1 },
    { key: 'narou:d', site: 'narou', id: 'd', title: 'D', kind: 'update' },
  ] });
  loadCore(st).mergeUpdates('narou', [{ id: 'd', title: 'D', url: 'u', unread: 1, lastEp: 2, cat: 1 }]);
  const by = (k) => JSON.parse(st.raw).readLater.find((x) => x.key === k);
  assert.deepEqual([by('narou:a').kind, by('narou:a').unread, by('narou:b').kind, by('narou:b').unread], ['update', 2, 'update', 1]);
  assert.equal(by('narou:d').cat, 1); // カテゴリを覚える
});

test('removeItem: お気に入りの作品の読書位置は、リストから外しても消さない (ふつうの作品は消す)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = {
    readLater: [{ key: 'narou:n1', kind: 'later' }, { key: 'narou:n2', kind: 'later' }],
    progress: { 'narou:n1': { ep: '3', at: 5 }, 'narou:n2': { ep: '4', at: 6 } },
    favorites: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: 'F' }],
  };
  NH.removeItem(d, d.readLater[0]);
  NH.removeItem(d, d.readLater[0]);
  assert.deepEqual(Object.keys(d.progress), ['narou:n1']);
});

test('「更新」の作品を「後で読む」にすると、種類だけ「後で読む」へ移る (手で移した印は外れる)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const w = { site: 'hameln', id: '1', url: 'https://syosetu.org/novel/1/' };
  const d = { readLater: [{ key: 'hameln:1', site: 'hameln', id: '1', kind: 'update', manualKind: true }], progress: {} };
  assert.equal(NH.addLater(d, w, '作品'), 'moved');
  assert.deepEqual([d.readLater[0].kind, 'manualKind' in d.readLater[0]], ['later', false]);
  assert.equal(d.readLater.length, 1);
});

test('tagsOf: スペース・読点・カンマで区切って複数のタグ。以前の 1 つだけの値もそのまま。重複・空は除く', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.deepEqual([...NH.tagsOf({ tag: '異世界 恋愛、ざまぁ,  異世界' })], ['異世界', '恋愛', 'ざまぁ']);
  assert.deepEqual([...NH.tagsOf({ tag: 'ラブコメ' })], ['ラブコメ']);
  assert.deepEqual([...NH.tagsOf({})], []);
  assert.deepEqual([...NH.tagsOf(null)], []);
});

test('「更新」の作品を「後で読む」にすると、外さずにタブを移す (消えない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const w = { site: 'narou', id: 'n1', url: 'https://ncode.syosetu.com/n1/' };
  const d = { readLater: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: '作品', kind: 'update', unread: 3, manualKind: true, memo: 'メモ', done: false }], progress: { 'narou:n1': { y: 0.4 } } };
  assert.equal(NH.inLater(d, w), false); // 「更新」の作品は「後で読む」に入っていない
  const t = NH.toggleLater(d, w, '作品');
  assert.equal(t.result, 'moved');
  assert.equal(t.removed, null);
  assert.deepEqual([d.readLater.length, d.readLater[0].kind, 'manualKind' in d.readLater[0], d.readLater[0].memo, d.progress['narou:n1'].y], [1, 'later', false, 'メモ', 0.4]);
  assert.equal(NH.inLater(d, w), true);
  assert.equal(NH.toggleLater(d, w, '作品').result, 'removed'); // 「後で読む」に入ったあとは、押すと外れる
  // メニューからの追加 (addLater) も同じ
  const d2 = { readLater: [{ key: 'narou:n1', site: 'narou', id: 'n1', kind: 'update', done: false }], progress: {} };
  assert.equal(NH.addLater(d2, w, '作品'), 'moved');
  assert.equal(NH.addLater(d2, w, '作品'), 'exists');
});

test('「後で読む」の追加・削除・元に戻す (addLater / toggleLater / removeItem / restoreItem)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const w1 = { site: 'narou', id: 'n1', url: 'https://ncode.syosetu.com/n1/' };
  const w2 = { site: 'hameln', id: '2', url: 'https://syosetu.org/novel/2/' };
  const d = { readLater: [], progress: {} };
  // 足す: 状態 (status) は分かっているときだけ付く
  assert.equal(NH.addLater(d, w1, '作品1', 'serial'), 'added');
  assert.equal(NH.addLater(d, w2, '作品2'), 'added');
  assert.deepEqual([d.readLater[0].key, d.readLater[0].kind, d.readLater[0].status, d.readLater[0].title], ['narou:n1', 'later', 'serial', '作品1']);
  assert.equal('status' in d.readLater[1], false);
  assert.equal(NH.addLater(d, w1, '作品1'), 'exists');
  assert.equal(d.readLater.length, 2);
  assert.equal(d.readLater.length, 2);
  // 外す: 読書位置も消え、元の位置と読書位置の控えが返る
  d.progress['narou:n1'] = { url: 'https://ncode.syosetu.com/n1/3/', y: 0.4 };
  d.readLater[0].memo = 'メモ';
  const t1 = NH.toggleLater(d, w1, '作品1');
  assert.equal(t1.result, 'removed');
  assert.deepEqual([d.readLater.length, 'narou:n1' in d.progress], [1, false]);
  assert.deepEqual([t1.removed.at, t1.removed.progress.y, t1.removed.item.memo], [0, 0.4, 'メモ']);
  // 元に戻す: 元の位置へ、メモと読書位置も戻る。2 回目は何もしない (重複しない)
  NH.restoreItem(d, t1.removed);
  assert.deepEqual([d.readLater.map((x) => x.key), d.readLater[0].memo, d.progress['narou:n1'].y], [['narou:n1', 'hameln:2'], 'メモ', 0.4]);
  NH.restoreItem(d, t1.removed);
  assert.equal(d.readLater.length, 2);
  // toggleLater: あれば外す (removed)、無ければ足す (added)
  assert.equal(NH.toggleLater(d, w1, '作品1').result, 'removed');
  assert.equal(NH.toggleLater(d, w1, '作品1', 'complete').result, 'added');
  assert.equal(d.readLater[d.readLater.length - 1].status, 'complete');
  assert.equal(NH.toggleLater(d, w1, '作品1').removed.at, 1); // 末尾に足したので、位置は 1
  // removeItem は作品ページのメニュー (「リストから削除」) からも使う
  const r = NH.removeItem(d, d.readLater[0]);
  assert.deepEqual([r.item.key, d.readLater.map((x) => x.key)], ['hameln:2', []]);
});

// お気に入り (favorites) の追加・外す・元に戻す。読んだ場所の上限 (favProtected) もここで確かめる
test('お気に入り: 足す・重ねて足さない・外す・元に戻す', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [], history: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: '履歴の名前', status: 'serial', url: 'https://ncode.syosetu.com/n1/' }] };
  const w = { site: 'narou', id: 'n1' };
  assert.equal(NH.isFav(d, w), false);
  assert.equal(NH.addFav(d, w), 'added');
  assert.equal(d.favorites[0].title, '履歴の名前'); // 作品名・連載状態・URL は、履歴に覚えたものを使う
  assert.equal(d.favorites[0].status, 'serial');
  assert.equal(NH.addFav(d, w), 'exists');
  assert.equal(d.favorites.length, 1);
  NH.addFav(d, { site: 'hameln', id: '9' }, '二つ目');
  assert.equal(d.favorites.map((x) => x.key).join(), 'hameln:9,narou:n1'); // 新しく足した作品が先頭
  const r = NH.removeFav(d, w);
  assert.equal(d.favorites.length, 1);
  NH.restoreFav(d, r);
  assert.equal(d.favorites.map((x) => x.key).join(), 'hameln:9,narou:n1'); // 元の位置へ戻る
  assert.equal(NH.removeFav(d, { site: 'x', id: 'none' }), null);
});

test('お気に入り: 読んだ場所の記録は、新しく読んだ順に最大数まで守り、超えたら古いものから消える (作品は残る)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [], settings: { favoritePosMax: 2 }, progress: {} };
  ['a', 'b', 'c'].forEach((id, i) => {
    NH.addFav(d, { site: 'narou', id }, id.toUpperCase());
    d.progress['narou:' + id] = { url: 'u' + id, ep: '1', y: 0.1, at: 100 + i };
  });
  assert.equal(d.favorites.length, 3); // 作品の数に上限は無い
  assert.equal([...NH.favProtected(d)].sort().join(), 'narou:b,narou:c'); // 一番古い a は守られない
  // 100 作品以上の「ふつうの」記録が古い順に消える中でも、守られた b・c は残る (a は、ふつうの作品と同じ扱い)
  for (let i = 0; i < 120; i++) d.progress['hameln:x' + i] = { url: 'x', ep: '1', y: 0, at: 1000 + i };
  NH.pruneProgress(d);
  assert.ok(d.progress['narou:b'] && d.progress['narou:c']);
  assert.ok(!d.progress['narou:a']);
  d.progress['narou:a'] = { url: 'ua', ep: '2', y: 0.5, at: 5000 }; // 読み直すと a が新しくなり、いちばん古い b が守られなくなる
  assert.equal([...NH.favProtected(d)].sort().join(), 'narou:a,narou:c');
  d.settings.favoritePosMax = 0; // 0 は無制限
  assert.equal(NH.favProtected(d).size, 3);
  assert.equal(NH.favPosMaxOf({}), 100);
  assert.equal(d.favorites.length, 3);
});
test('お気に入り: 壊れたデータでも画面が止まらない (sanitize)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.sanitize({ readLater: [], favorites: 'x' }).favorites, undefined);
  const d = NH.sanitize({ readLater: [], favorites: [{ key: 'a:1' }, null, { id: 3 }, 'z'] });
  assert.equal(d.favorites.map((x) => x.key).join(), 'a:1');
  // 同じ作品が二重にあるデータ (バックアップの読み込みなど): 先頭だけ残す
  const dup = NH.sanitize({ readLater: [], favorites: [{ key: 'a:1', title: '新' }, { key: 'b:2' }, { key: 'a:1', title: '旧' }] });
  assert.equal(dup.favorites.map((x) => x.key + x.title).join(), 'a:1新,b:2'); // 題名の無い作品は空の文字にそろえる
});

test('バーの出し方: 2 つの設定 (hideBarOnScroll・barEdge) と選択の行き来。上は always / scroll、左右は always / edge (左右では「スクロールで隠す」を選べない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.barModeOf({}), 'scroll'); // 既定
  assert.equal(NH.barModeOf({ hideBarOnScroll: false }), 'always');
  assert.equal(NH.barModeOf({ barEdge: true, barPos: 'left' }), 'edge');
  assert.equal(NH.barModeOf({ barEdge: true, hideBarOnScroll: false, barPos: 'right' }), 'edge'); // 端から出すが優先
  assert.equal(NH.barModeOf({ barEdge: true }), 'scroll'); // 上 (既定) に置くときは、端から出すは使わない
  assert.equal(NH.barModeOf({ barEdge: true, barPos: 'top', hideBarOnScroll: false }), 'always');
  for (const m of ['always', 'edge']) assert.equal(NH.barModeOf(NH.setBarMode({ barPos: 'left' }, m)), m, m);
  for (const m of ['always', 'scroll']) assert.equal(NH.barModeOf(NH.setBarMode({ barPos: 'top' }, m)), m, m);
  assert.equal(NH.barModeOf({ barPos: 'left', hideBarOnScroll: true }), 'always'); // 上で「スクロールで隠す」にしていて、左右へ移したとき: 常に表示
  assert.equal(NH.barModesFor('top').map((x) => x[0]).join(), 'always,scroll');
  assert.equal(NH.barModesFor('left').map((x) => x[0]).join(), 'always,edge');
  assert.equal(NH.barModesFor(undefined).map((x) => x[0]).join(), 'always,scroll');
  // 知らない置き場所 (壊れたバックアップなど) は、アプリ (AppSettings.barPos) と同じく上として扱う
  assert.equal(NH.barModesFor('bottom').map((x) => x[0]).join(), 'always,scroll');
  assert.equal(NH.barModeOf({ barPos: 'bottom', barEdge: true }), 'scroll');
  assert.deepEqual([NH.barOnSide('left'), NH.barOnSide('right'), NH.barOnSide('top'), NH.barOnSide('x'), NH.barOnSide(undefined)], [true, true, false, false, false]);
});

test('タブバーの置き場所 (setBarPos): 上へ移すときは「端から表示」を「スクロールで隠す」に変える。左右の間・左右へ移すときは、表示方法を変えない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  assert.equal(NH.BAR_POSITIONS.map((x) => x[0]).join(), 'top,left,right');
  const fromEdge = NH.setBarPos(NH.setBarMode({ barPos: 'left' }, 'edge'), 'top');
  assert.equal(fromEdge.barPos, 'top');
  assert.equal(NH.barModeOf(fromEdge), 'scroll');
  assert.equal(fromEdge.barEdge, false);
  assert.equal(NH.barModeOf(NH.setBarPos(NH.setBarMode({ barPos: 'left' }, 'edge'), 'right')), 'edge');
  assert.equal(NH.barModeOf(NH.setBarPos(NH.setBarMode({ barPos: 'left' }, 'always'), 'top')), 'always');
  assert.equal(NH.barModeOf(NH.setBarPos({ barPos: 'top' }, 'left')), 'always'); // 上で「スクロールで隠す」(既定) から左右へ: 常に表示
});

test('挿絵の保存は、窓口をすぐ戻し、返事 (imageDone) を Promise で待つ。窓口が無い・例外なら {}', async () => {
  const calls = [];
  const NH = loadCore(makeStore({ readLater: [] }), { NHOffline: { saveImage: (...a) => calls.push(a) } });
  const p1 = NH.off.saveImage('hameln', '1', 'https://img.example/a.jpg', 'https://syosetu.org/x');
  const p2 = NH.off.saveImage('hameln', '1', 'https://img.example/b.jpg', 'https://syosetu.org/x');
  assert.equal(calls.length, 2); // 通信の終わりを待たずに、2 件とも窓口へ渡った
  assert.notEqual(calls[0][4], calls[1][4]); // 番号 (req) は別
  assert.equal(calls[0][5], 'tok'); // 合言葉を添える
  NH.off.imageDone(calls[1][4], { name: 'ib.jpg', bytes: 5 }); // 返事は順不同でよい
  NH.off.imageDone(calls[0][4], { error: 'challenge' });
  assert.equal((await p2).name, 'ib.jpg');
  assert.equal((await p1).error, 'challenge');
  NH.off.imageDone(999, { name: 'x' }); // 待っていない番号の返事は無視
  const NH2 = loadCore(makeStore({ readLater: [] }), { NHOffline: { saveImage: () => { throw new Error('x'); } } });
  assert.equal(Object.keys(await NH2.off.saveImage('a', '1', 'https://a/b', '')).length, 0);
  assert.equal(Object.keys(await loadCore(makeStore({ readLater: [] })).off.saveImage('a', '1', 'https://a/b', '')).length, 0); // 窓口なし
});

test('sanitize: 読書位置の値が null・文字でも捨てて、pruneProgress が例外にならない', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [], progress: { a: null, b: 'x', c: { at: 3, lt: 1 }, e: { at: 5 } } });
  assert.deepEqual(Object.keys(d.progress).sort(), ['c', 'e']);
  assert.equal('lt' in d.progress.c, false);
  NH.pruneProgress(d); // 例外にならない
});

test('restoreItem: 控えの位置が -1 (元から無かった) でも、先頭に入る (末尾の 1 つ手前にしない)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = { readLater: [{ key: 'a' }, { key: 'b' }], progress: {} };
  NH.restoreItem(d, { item: { key: 'z' }, at: -1 });
  assert.deepEqual(d.readLater.map((x) => x.key), ['z', 'a', 'b']);
});

test('mergeUpdates: 同じ作品が 1 回の取得に 2 度あっても、updates は 1 と数える', () => {
  const st = makeStore({ readLater: [] });
  const NH = loadCore(st);
  const r = NH.mergeUpdates('hameln', [
    { id: '9', title: 'D', url: 'u', unread: 1, lastEp: 2 },
    { id: '9', title: 'D', url: 'u', unread: 1, lastEp: 2 },
  ]);
  assert.equal(r.updates, 1);
  assert.equal(r.added, 1);
  assert.equal(JSON.parse(st.raw).readLater.length, 1);
});

test('sanitize: 履歴・お気に入りの重複と作品の形でないものを除く (最初の 1 つを残す)', () => {
  const NH = loadCore(makeStore({ readLater: [] }));
  const d = NH.sanitize({ readLater: [{ key: 'a', done: true }, { key: 'a' }, { key: 'a', x: 1 }, null],
    history: [{ key: 'h', at: 2 }, { key: 'h', at: 1 }, { key: 3 }], favorites: [{ key: 'f', n: 1 }, { key: 'f', n: 2 }, 'x'] });
  assert.deepEqual(d.readLater.map((e) => e.key), ['a']);
  assert.equal(d.readLater[0].x, undefined);
  assert.deepEqual(d.history.map((e) => e.at), [2]);
  assert.deepEqual(d.favorites.map((e) => e.n), [1]);
});

// 登録したテストを順に実行し、結果を表示して終了コードを決める (必ずファイルの最後に置く: これより後ろの test() は実行されない)
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' 件失敗' : tests.length + ' 件すべて成功');
process.exit(failed ? 1 : 0);
