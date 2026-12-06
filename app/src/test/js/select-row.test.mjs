// 選択メニューの行のつなぎ (設定: settings/ranking.js の selectRow。ジャンル・裏での確認の「間隔」/ オフラインの本文: offline/reader.js のフォント) の単体テスト。
// 実行: node app/src/test/js/select-row.test.mjs
// 部品そのもの (web/spring-dropdown.js) の動きは spring-dropdown.test.mjs。ここは、値の受け渡しと、描き直しをまたいだ使い回しを確かめる。
// DOM は linkedom (無ければ飛ばす)。linkedom はフォーカスを持たないので、そこは偽物。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// linkedom を候補の場所から探して読み込む。見つからなければ null。
function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
const linkedom = findLinkedom();
if (!linkedom) {
  console.log('skip select-row.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const asset = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/' + rel, import.meta.url)), 'utf8');

const GENRES = [['all', '総合'], ['fantasy', '異世界ファンタジー'], ['sf', 'SF'], ['horror', 'ホラー']];
const HOURS = [1, 2, 3, 4, 6, 8, 12, 24].map((h) => [h, h + ' 時間ごと']);

// spring.js・spring-dropdown.js・core/base.js と、ranking.js の selectRow の所だけを読み込む。
// 戻り値: ctx・document・group (行を入れる角丸のグループ)・窓の受け口を呼ぶ fire・時間を進める tick・出来事を送る send
function setup() {
  const { document, Event } = linkedom.parseHTML('<html><body><section class="page"><div class="nav"></div><div class="group" id="g"></div></section><button id="other">外</button></body></html>');
  const winListeners = {};
  const fire = (type) => (winListeners[type] || []).slice().forEach((f) => f({ type }));
  const hist = { state: null, pushed: 0, pushState() { this.pushed++; }, back() {} };
  const ctx = {
    document, console, setTimeout, clearTimeout, history: hist, innerWidth: 400, innerHeight: 800,
    matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 1, performance: { now: () => 0 },
    addEventListener: (t, f) => { (winListeners[t] = winListeners[t] || []).push(f); },
    removeEventListener: (t, f) => { winListeners[t] = (winListeners[t] || []).filter((x) => x !== f); },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(asset('web/spring.js'), ctx, { filename: 'spring.js' });
  vm.runInContext(asset('web/spring-dropdown.js'), ctx, { filename: 'spring-dropdown.js' });
  vm.runInContext(asset('js/core/base.js'), ctx, { filename: 'base.js' });
  const src = asset('web/settings/ranking.js').match(/\/\/ 選択メニューの行[\s\S]*?window\.addEventListener\('popstate', selectRowsClose\);/);
  assert.ok(src, 'ranking.js に selectRow が見つからない');
  vm.runInContext('const el = window.NH.el;\n' + src[0] + '\nglobalThis.selectRow = selectRow; globalThis.SELECT_ROWS = SELECT_ROWS;', ctx, { filename: 'ranking.js' });
  const tick = (sec) => {
    for (let t = 0; t < sec; t += 1 / 240) ctx.SPRING_COMPS.forEach((c) => { c.frame(1 / 240); c.render(); if (c.done()) ctx.SPRING_COMPS.delete(c); });
  };
  const send = (target, type, props) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, props || {}); target.dispatchEvent(e); return e; };
  return { ctx, document, group: document.getElementById('g'), hist, fire, tick, send, click: (t) => send(t, 'click') };
}
// 行の中の部品を取り出す
const parts = (row) => ({ trigger: row.querySelector('.sdd-trigger'), value: row.querySelector('.sdd-value'), list: row.querySelector('.sdd-list'), rows: [...row.querySelectorAll('.sdd-row')] });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('行の形: 見出しと、今の値を見せるボタン (listbox を開く)。<select> は作らない。選択肢は渡した順', () => {
  const s = setup();
  const row = s.ctx.selectRow('ジャンル', GENRES, 'sf', () => {});
  s.group.appendChild(row);
  assert.equal(row.tagName, 'DIV');
  assert.ok(row.classList.contains('cell'));
  assert.equal(row.querySelector('.text').textContent, 'ジャンル');
  assert.equal(row.querySelector('select'), null);
  const p = parts(row);
  assert.equal(p.trigger.getAttribute('aria-haspopup'), 'listbox');
  assert.equal(p.trigger.getAttribute('aria-label'), 'ジャンル SF');
  assert.equal(p.value.textContent, 'SF');
  assert.equal(p.list.getAttribute('aria-label'), 'ジャンル');
  assert.deepEqual(p.rows.map((r) => r.querySelector('.sdd-label').textContent), GENRES.map((g) => g[1]));
  assert.deepEqual(p.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'true', 'false']);
});

test('選ぶと、値を文字列で渡す (数の値も。前の <select> と同じ)。同じ項目を選び直したときは渡さない。履歴には触らない', () => {
  const s = setup();
  const got = [];
  const row = s.ctx.selectRow('間隔', HOURS, 3, (v) => got.push(v));
  s.group.appendChild(row);
  const p = parts(row);
  assert.equal(p.value.textContent, '3 時間ごと');
  s.click(p.trigger);
  s.click(p.rows[5]);
  assert.deepEqual(got, ['8']);
  assert.equal(Number(got[0]), 8); // 呼ぶ側 (bg.js) は Number() で数に戻す
  s.tick(1);
  s.click(p.trigger);
  s.click(p.rows[5]);
  s.tick(1);
  assert.deepEqual(got, ['8']);
  assert.equal(s.hist.pushed, 0); // 設定の「戻る」は画面の移動に使うので、メニューは履歴に積まない
});

test('今の値が選択肢に無いときは、最初の項目を見せる (保存はしない)', () => {
  const s = setup();
  const got = [];
  const row = s.ctx.selectRow('間隔', HOURS, 5, (v) => got.push(v));
  assert.equal(parts(row).value.textContent, '1 時間ごと');
  assert.deepEqual(got, []);
});

test('描き直し (行ごと作り直す) をまたいで、部品を使い回す: 開いたままでも閉じる動きが続き、新しい行の onPick と値に付いていく', () => {
  const s = setup();
  const got = [];
  let cur = 'all';
  // 設定の画面と同じ: 選ぶと保存して、グループを空にして行を作り直す
  const paint = () => { s.group.innerHTML = ''; s.group.appendChild(s.ctx.selectRow('ジャンル', GENRES, cur, (v) => { got.push(v); cur = v; paint(); })); };
  paint();
  const first = parts(s.group.firstElementChild);
  s.click(first.trigger);
  assert.equal(first.trigger.getAttribute('aria-expanded'), 'true');
  s.click(first.rows[3]);
  assert.deepEqual(got, ['horror']);
  // 行は新しくなったが、ボタンとメニューは同じ要素のまま (開いたまま)
  const row = s.group.firstElementChild;
  assert.equal(s.group.children.length, 1);
  const p = parts(row);
  assert.equal(p.trigger, first.trigger);
  assert.equal(p.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(p.value.textContent, 'ホラー');
  s.tick(0.3);
  assert.equal(p.trigger.getAttribute('aria-expanded'), 'false'); // チェックを描いてから閉じる
  s.tick(3);
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
  assert.equal(s.ctx.SELECT_ROWS.size, 1);
  // 次に選ぶと、新しい行の onPick へ届く
  s.click(p.trigger);
  s.click(p.rows[1]);
  assert.deepEqual(got, ['horror', 'fantasy']);
  assert.equal(cur, 'fantasy');
});

test('開くと、角丸のグループに .sdd-in を付ける (メニューが切り抜かれないように)。開いたまま新しいグループへ移っても付く', async () => {
  const s = setup();
  const row = s.ctx.selectRow('ジャンル', GENRES, 'all', () => {});
  s.group.appendChild(row);
  assert.equal(s.group.classList.contains('sdd-in'), false);
  s.click(parts(row).trigger);
  assert.equal(s.group.classList.contains('sdd-in'), true);
  // 開いたまま、別のグループの新しい行へ
  const g2 = s.document.createElement('div'); g2.className = 'group';
  s.document.querySelector('.page').appendChild(g2);
  g2.appendChild(s.ctx.selectRow('ジャンル', GENRES, 'all', () => {}));
  await Promise.resolve();
  assert.equal(g2.classList.contains('sdd-in'), true);
});

test('見出しか選択肢が違えば、別の部品 (なろうとカクヨムの「ジャンル」は混ざらない)', () => {
  const s = setup();
  const a = s.ctx.selectRow('ジャンル', GENRES, 'sf', () => {});
  const b = s.ctx.selectRow('ジャンル', [['101', '異世界〔恋愛〕'], ['201', 'ハイファンタジー']], '201', () => {});
  assert.notEqual(parts(a).trigger, parts(b).trigger);
  assert.equal(parts(a).value.textContent, 'SF');
  assert.equal(parts(b).value.textContent, 'ハイファンタジー');
  assert.equal(s.ctx.SELECT_ROWS.size, 2);
});

test('行のどこを押しても開く。「戻る」(popstate) で画面を移るときは、開いたままにしない', () => {
  const s = setup();
  const row = s.ctx.selectRow('ジャンル', GENRES, 'all', () => {});
  s.group.appendChild(row);
  const p = parts(row);
  s.click(row.querySelector('.text'));
  assert.equal(p.trigger.getAttribute('aria-expanded'), 'true');
  s.fire('popstate');
  assert.equal(p.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(row.querySelector('.sdd-menu').hidden, true); // 動かさずに閉じる
});

test('選んだあとの描き直しで外れたフォーカスを、メニューへ戻す', () => {
  const s = setup();
  let cur = 'all', active = null;
  Object.defineProperty(s.document, 'activeElement', { get: () => active, configurable: true });
  const paint = () => {
    s.group.innerHTML = ''; active = null; // 画面から外れると、フォーカスは外れる
    s.group.appendChild(s.ctx.selectRow('ジャンル', GENRES, cur, (v) => { cur = v; paint(); }));
  };
  paint();
  const p = parts(s.group.firstElementChild);
  const focused = [];
  p.list.focus = () => { active = p.list; focused.push('list'); };
  p.trigger.focus = () => { active = p.trigger; focused.push('trigger'); };
  s.click(p.trigger);
  s.click(p.rows[2]);
  assert.deepEqual(focused, ['list', 'list']); // 開いたとき・描き直しのあと
  s.tick(1);
  assert.deepEqual(focused, ['list', 'list', 'trigger']); // 閉じたら、ボタンへ
});

// ---- オフラインの本文の「表示」シートのフォント (offline/reader.js) ----
test('オフライン: フォントの選択は、ばねの選択メニューで作る (offline.html は、ばねの計算 → 部品 → app.js の順に読み込む)', () => {
  const html = asset('web/offline.html');
  const at = (name) => html.indexOf('<script src="' + name + '"></script>');
  assert.ok(at('spring.js') > -1 && at('spring.js') < at('spring-dropdown.js') && at('spring-dropdown.js') < at('app.js'));
  assert.ok(html.includes('href="spring-dropdown.css"'));
  const reader = asset('web/offline/reader.js');
  assert.ok(!/el\('select'/.test(reader));
  const call = reader.match(/springDropdown\(dd, \{[\s\S]*?\n {6}\}\);/);
  assert.ok(call, 'reader.js に springDropdown の呼び出しが見つからない');
  assert.match(call[0], /onPick: \(it\) => setSetting\('font', it\.key\)/); // 保存する値は、前と同じ (フォントのキー)
  assert.match(call[0], /label: 'フォント'/);
});

test('オフライン: フォントのメニューを、reader.js と同じ渡し方で作る (今の値が一覧に無ければ最初の項目を見せ、選ぶとキーを渡す)', () => {
  const s = setup();
  const fonts = [['site', 'サイト'], ['mincho', '明朝'], ['gothic', 'ゴシック'], ['custom:a', '入れたフォント A']];
  const saved = [];
  const make = (cur) => {
    const dd = s.document.createElement('div');
    s.group.appendChild(dd);
    s.ctx.springDropdown(dd, { items: fonts.map(([v, t]) => ({ key: v, label: t })), selectedKey: fonts.some(([v]) => v === cur) ? cur : fonts[0][0], label: 'フォント', align: 'right', onPick: (it) => saved.push(it.key) });
    return parts(dd);
  };
  assert.equal(make('mincho').value.textContent, '明朝');
  const p = make('custom:gone');
  assert.equal(p.value.textContent, 'サイト');
  s.click(p.trigger);
  s.click(p.rows[3]);
  assert.deepEqual(saved, ['custom:a']);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
