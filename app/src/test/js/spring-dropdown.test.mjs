// web/spring-dropdown.js (ばねで開く選択メニュー。リストの並べ替え) の単体テスト。実行: node app/src/test/js/spring-dropdown.test.mjs
// DOM は linkedom (無ければ飛ばす。taginput.test.mjs と同じ)。バネのループ (spring.js) は自動では動かさず、登録された動きを、テストが時間を決めて進める。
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
  console.log('skip spring-dropdown.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const web = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + rel, import.meta.url)), 'utf8');

const ITEMS = [{ key: 'manual', label: '自分で並べた順' }, { key: 'updated', label: '更新が新しい順' }, { key: 'unread', label: '未読が多い順' }, { key: 'title', label: '名前順' }, { key: 'site', label: 'サイト順' }];

// spring.js と spring-dropdown.js を読み込み、部品を 1 つ作る。
// 戻り値: dd (部品)・picked (onPick に来た key)・履歴の偽物 hist・窓の受け口を呼ぶ fire・時間を進める tick・キーと「押した」を送る key / click
function setup(opt = {}) {
  const { document, Event } = linkedom.parseHTML('<html><body><div id="host"></div><button id="other">外</button></body></html>');
  const winListeners = {};
  // 履歴の偽物: pushState で積み、back で 1 つ戻して popstate を知らせる
  const hist = { stack: [null], get state() { return this.stack[this.stack.length - 1]; }, pushState(s) { this.stack.push(s); }, back() { if (this.stack.length > 1) { this.stack.pop(); fire('popstate'); } } };
  const fire = (type) => (winListeners[type] || []).slice().forEach((f) => f({ type }));
  const ctx = {
    document, console, setTimeout, clearTimeout, history: hist, innerWidth: 400, innerHeight: 800,
    matchMedia: () => ({ matches: !!opt.reduce }), requestAnimationFrame: () => 1, performance: { now: () => 0 },
    addEventListener: (t, f) => { (winListeners[t] = winListeners[t] || []).push(f); },
    removeEventListener: (t, f) => { winListeners[t] = (winListeners[t] || []).filter((x) => x !== f); },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(web('spring.js'), ctx, { filename: 'spring.js' });
  vm.runInContext(web('spring-dropdown.js'), ctx, { filename: 'spring-dropdown.js' });
  const picked = [];
  const host = document.getElementById('host');
  const dd = ctx.springDropdown(host, { items: ITEMS, selectedKey: 'selectedKey' in opt ? opt.selectedKey : 'unread', label: '並べ替え', align: 'right', back: opt.back !== false, onPick: (it) => picked.push(it.key) });
  const trigger = host.querySelector('.sdd-trigger'), list = host.querySelector('.sdd-list'), menu = host.querySelector('.sdd-menu');
  const rows = [...host.querySelectorAll('.sdd-row')];
  // フォーカスの偽物 (linkedom はフォーカスを持たない): 移した順を focused に残し、document.activeElement で今の場所を返す
  const focused = [];
  let cur = null;
  Object.defineProperty(document, 'activeElement', { get: () => cur, configurable: true });
  trigger.focus = () => { cur = trigger; focused.push('trigger'); }; list.focus = () => { cur = list; focused.push('list'); };
  // 登録された動きを sec 秒ぶん進める (1/240 秒刻み。終わった動きは、本物のループと同じく外す)
  const tick = (sec) => {
    for (let t = 0; t < sec; t += 1 / 240) ctx.SPRING_COMPS.forEach((c) => { c.frame(1 / 240); c.render(); if (c.done()) ctx.SPRING_COMPS.delete(c); });
  };
  const send = (target, type, props) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, props || {}); target.dispatchEvent(e); return e; };
  return { ctx, document, dd, host, trigger, list, menu, rows, picked, hist, fire, tick, focused, send, key: (target, k) => send(target, 'keydown', { key: k }), click: (target) => send(target, 'click') };
}
const active = (s) => s.list.getAttribute('aria-activedescendant');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('キーで動かす行の番号: 端で止まる・Home / End・関係ないキーはそのまま', () => {
  const { ctx } = setup();
  const next = ctx.springDropdownNext;
  assert.equal(next(0, 'ArrowDown', 5), 1);
  assert.equal(next(4, 'ArrowDown', 5), 4);
  assert.equal(next(0, 'ArrowUp', 5), 0);
  assert.equal(next(3, 'ArrowUp', 5), 2);
  assert.equal(next(-1, 'ArrowDown', 5), 0);
  assert.equal(next(-1, 'ArrowUp', 5), 0);
  assert.equal(next(2, 'Home', 5), 0);
  assert.equal(next(2, 'End', 5), 4);
  assert.equal(next(2, 'a', 5), 2);
  assert.equal(next(0, 'ArrowDown', 0), -1);
});

test('作った直後: ボタンは listbox を開くボタン・メニューは隠れている・行は option で、選んでいる行だけ aria-selected', () => {
  const s = setup();
  assert.equal(s.trigger.tagName, 'BUTTON');
  assert.equal(s.trigger.getAttribute('type'), 'button');
  assert.equal(s.trigger.getAttribute('aria-haspopup'), 'listbox');
  assert.equal(s.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(s.trigger.getAttribute('aria-controls'), s.list.id);
  assert.equal(s.trigger.getAttribute('aria-label'), '並べ替え 未読が多い順');
  assert.equal(s.host.querySelector('.sdd-value').textContent, '未読が多い順');
  assert.equal(s.list.getAttribute('role'), 'listbox');
  assert.equal(s.list.getAttribute('aria-label'), '並べ替え');
  assert.equal(s.menu.hidden, true);
  assert.deepEqual(s.rows.map((r) => r.getAttribute('role')), ['option', 'option', 'option', 'option', 'option']);
  assert.deepEqual(s.rows.map((r) => r.querySelector('.sdd-label').textContent), ITEMS.map((i) => i.label));
  assert.deepEqual(s.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'true', 'false', 'false']);
  assert.equal(new Set(s.rows.map((r) => r.id)).size, 5);
});

test('ボタンを押すと開き (aria-expanded・フォーカスは一覧へ・今の行は選んでいる行)、もう一度押すと閉じてフォーカスの戻し先はボタン', () => {
  const s = setup();
  s.click(s.trigger);
  assert.equal(s.dd.isOpen, true);
  assert.equal(s.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(s.menu.hidden, false);
  assert.equal(active(s), s.rows[2].id);
  assert.deepEqual(s.focused, ['list']);
  assert.equal(s.hist.state.nhDropdown, s.trigger.id);
  s.click(s.trigger);
  assert.equal(s.dd.isOpen, false);
  assert.deepEqual(s.focused, ['list', 'trigger']);
  assert.equal(s.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(active(s), null);
  assert.equal(s.hist.state, null); // 積んだ履歴は戻す
  s.tick(2);
  assert.equal(s.menu.hidden, true); // 閉じる動きが終わったら隠す
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
});

test('開くとき、行は上から順に遅れて出る (最初の行が先・最後の行はまだ)。時間がたてば全部出て、動きは止まる', () => {
  const s = setup();
  s.click(s.trigger);
  s.tick(0.12);
  const op = s.rows.map((r) => Number(r.style.opacity));
  assert.ok(op[0] > 0.2, '最初の行は出始めている: ' + op[0]);
  assert.equal(op[4], 0, '最後の行はまだ (0.05 + 4 × 0.045 秒あと)');
  s.tick(3);
  assert.deepEqual(s.rows.map((r) => Number(r.style.opacity)), [1, 1, 1, 1, 1]);
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
});

test('「動きを減らす」設定では、行を遅らせず、落とさない', () => {
  const s = setup({ reduce: true });
  s.click(s.trigger);
  s.tick(0.03);
  const op = s.rows.map((r) => Number(r.style.opacity));
  assert.ok(op[4] > 0 && op[4] === op[0], '全部の行が一緒に出る: ' + op.join(','));
  assert.equal(s.rows[0].style.transform || '', '');
});

test('矢印キー: 閉じているボタンで押すと開く。開いた一覧では今の行が動き、端で止まる', () => {
  const s = setup();
  const e = s.key(s.trigger, 'ArrowDown');
  assert.equal(s.dd.isOpen, true);
  assert.equal(e.defaultPrevented, true);
  assert.equal(active(s), s.rows[2].id);
  s.key(s.list, 'ArrowDown'); assert.equal(active(s), s.rows[3].id);
  s.key(s.list, 'ArrowDown'); s.key(s.list, 'ArrowDown'); assert.equal(active(s), s.rows[4].id);
  s.key(s.list, 'Home'); assert.equal(active(s), s.rows[0].id);
  s.key(s.list, 'ArrowUp'); assert.equal(active(s), s.rows[0].id);
  s.key(s.list, 'End'); assert.equal(active(s), s.rows[4].id);
  assert.deepEqual(s.picked, []); // 動かしただけでは選ばない
});

test('Enter で今の行を選ぶ: onPick に key が来て、チェックが描かれてから (0.24 秒あと) 閉じ、フォーカスはボタンへ戻る', () => {
  const s = setup();
  s.click(s.trigger);
  s.key(s.list, 'ArrowDown');
  const e = s.key(s.list, 'Enter');
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(s.picked, ['title']);
  assert.deepEqual(s.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'false', 'true', 'false']);
  assert.equal(s.host.querySelector('.sdd-value').textContent, '名前順');
  assert.equal(s.trigger.getAttribute('aria-label'), '並べ替え 名前順');
  assert.equal(s.dd.isOpen, true); // まだ開いている
  s.tick(0.2); assert.equal(s.dd.isOpen, true);
  s.tick(0.1); assert.equal(s.dd.isOpen, false);
  assert.deepEqual(s.focused, ['list', 'trigger']);
  assert.equal(s.hist.state, null);
  s.tick(3);
  assert.equal(s.menu.hidden, true);
  // チェック: 選んだ行は描き終わり (0)、ほかは消えている (22)
  assert.deepEqual(s.rows.map((r) => Math.round(Number(r.querySelector('path').style.strokeDashoffset))), [22, 22, 22, 0, 22]);
});

test('行を押して選ぶ。同じ項目を選び直したときは onPick を呼ばずに閉じる。閉じている間の「押した」は無視する', () => {
  const s = setup();
  s.click(s.rows[0]); // 閉じている
  assert.deepEqual(s.picked, []);
  s.click(s.trigger);
  s.click(s.rows[4]);
  assert.deepEqual(s.picked, ['site']);
  s.tick(1);
  assert.equal(s.dd.isOpen, false);
  s.click(s.trigger);
  assert.equal(active(s), s.rows[4].id); // 次に開くと、選んだ行から
  s.click(s.rows[4]);
  s.tick(1);
  assert.deepEqual(s.picked, ['site']);
  assert.equal(s.dd.isOpen, false);
});

test('Esc で閉じる (選ばない)。Tab でも閉じる', () => {
  const s = setup();
  s.click(s.trigger);
  s.key(s.list, 'ArrowDown');
  const e = s.key(s.list, 'Escape');
  assert.equal(e.defaultPrevented, true);
  assert.equal(s.dd.isOpen, false);
  assert.deepEqual(s.picked, []);
  assert.deepEqual(s.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'true', 'false', 'false']);
  s.click(s.trigger);
  const t = s.key(s.list, 'Tab');
  assert.equal(t.defaultPrevented, false); // フォーカスの移動は止めない
  assert.equal(s.dd.isOpen, false);
});

test('外を押すと閉じ、その指の「押した」は下の部品へ渡さない (次の「押した」は渡す)。中を押しても閉じない', () => {
  const s = setup();
  const other = s.document.getElementById('other');
  s.click(s.trigger);
  s.send(s.rows[1], 'pointerdown');
  assert.equal(s.dd.isOpen, true);
  s.send(other, 'pointerdown');
  assert.equal(s.dd.isOpen, false);
  assert.equal(s.hist.state, null);
  // linkedom には capture の段階が無く、伝わるのを止めたかは見られないので、既定の動作を止めたか (preventDefault) で見る
  assert.equal(s.click(other).defaultPrevented, true);
  assert.equal(s.click(other).defaultPrevented, false);
  // 閉じたあとは、外を押しても何もしない (受け口を外してある)
  s.send(other, 'pointerdown');
  assert.equal(s.click(other).defaultPrevented, false);
  // 外を押した指がスクロールになったとき (pointercancel) は、次の「押した」を止めない
  s.click(s.trigger);
  s.send(other, 'pointerdown'); s.send(other, 'pointercancel');
  assert.equal(s.click(other).defaultPrevented, false);
});

test('「戻る」(popstate) で閉じる。履歴は二重に戻さない', () => {
  const s = setup();
  s.hist.pushState({ page: 'x' }); // 前からある履歴
  s.click(s.trigger);
  assert.equal(s.hist.stack.length, 3);
  s.hist.back(); // Android の「戻る」
  assert.equal(s.dd.isOpen, false);
  assert.equal(s.hist.stack.length, 2);
  assert.deepEqual(s.hist.state, { page: 'x' });
  s.hist.back(); // 閉じたあとの popstate には反応しない
  assert.equal(s.dd.isOpen, false);
});

test('back を付けなければ、履歴に触らない', () => {
  const s = setup({ back: false });
  s.click(s.trigger);
  assert.equal(s.hist.stack.length, 1);
  s.click(s.trigger);
  assert.equal(s.hist.stack.length, 1);
});

test('select(key): 外から値を合わせる (onPick は呼ばない)。destroy: 開いていても片付け、動きを残さない', () => {
  const s = setup();
  s.dd.select('title');
  assert.equal(s.host.querySelector('.sdd-value').textContent, '名前順');
  assert.deepEqual(s.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'false', 'true', 'false']);
  assert.deepEqual(s.picked, []);
  s.click(s.trigger);
  s.dd.destroy();
  assert.equal(s.dd.isOpen, false);
  assert.equal(s.menu.hidden, true);
  assert.equal(s.hist.state, null);
  s.tick(0.1);
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
  s.click(s.trigger); // 捨てたあとは開かない
  assert.equal(s.dd.isOpen, false);
});

test('選んでいる項目が無い (知らない値) ときは、どの行も選ばず、開くと最初の行から', () => {
  const s = setup({ selectedKey: 'none' });
  assert.deepEqual(s.rows.map((r) => r.getAttribute('aria-selected')), ['false', 'false', 'false', 'false', 'false']);
  s.click(s.trigger);
  assert.equal(active(s), s.rows[0].id);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
