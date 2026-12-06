// js/ui/jelly-slider.js (ゼリーのスライダー。設定の画面と、話ページの「表示の設定」が使う) の単体テスト。実行: node app/src/test/js/jelly-slider.test.mjs
// DOM は linkedom (無ければ飛ばす)。linkedom には配置 (幅) が無いので、線の幅と位置は偽物を渡す。バネのループは自動では動かさず、テストが時間を決めて進める。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readJs } from './scripts.mjs';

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
  console.log('skip jelly-slider.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const web = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + rel, import.meta.url)), 'utf8');

const WIDTH = 224; // 線の幅の偽物 (つまみの中心は 12〜212 = 200px を動く)
// 部品を 1 つ作る。opt.app = アプリ内ページと同じく spring.js を渡す (無ければ、部品の中のループ)。opt.reduce = 「動きを減らす」
// 戻り値: s (部品)・hit (role="slider" の要素)・rail・inputs / changes (知らせの記録)・tick (時間を進める)・running (ループに残っている動きの数)・ポインターとキーを送る道具
function setup(conf = {}, opt = {}) {
  const { document, Event } = linkedom.parseHTML('<html><head></head><body><div id="host"></div></body></html>');
  let rafs = 0;
  const ctx = {
    document, console, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: !!opt.reduce }), requestAnimationFrame: () => { rafs++; return 1; }, performance: { now: () => 0 },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opt.app) vm.runInContext(web('spring.js'), ctx, { filename: 'spring.js' });
  vm.runInContext(readJs('ui/jelly-slider.js'), ctx, { filename: 'jelly-slider.js' });
  const engine = opt.app ? vm.runInContext('({ reduce: SPRING_REDUCE, spring, tune: springTune, step: springStep, settled: springSettled, run: springRun })', ctx) : undefined;
  const host = document.getElementById('host');
  const inputs = [], changes = [];
  // 幅の偽物: 部品が作る線 (.nh-jelly-rail) に clientWidth と位置を持たせる (作る前に、要素の型へ付ける)
  let width = opt.width === undefined ? WIDTH : opt.width;
  const proto = Object.getPrototypeOf(host);
  Object.defineProperty(proto, 'clientWidth', { get() { return this.className === 'nh-jelly-rail' ? width : 0; }, configurable: true });
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 32 });
  proto.setPointerCapture = () => {};
  proto.focus = () => {};
  const s = ctx.NH_JELLY.create(host, Object.assign({
    min: 0, max: 100, step: 1, value: 40, label: '見本', format: (n) => n + '%', engine,
    onInput: (v) => inputs.push(v), onChange: (v) => changes.push(v),
  }, conf));
  const rail = host.querySelector('.nh-jelly-rail'), hit = host.querySelector('.nh-jelly-hit');
  const comps = () => ctx.SPRING_COMPS; // spring.js のループに残っている動き (opt.app のときだけ使える)
  const send = (target, type, props) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, props || {}); target.dispatchEvent(e); return e; };
  // 登録された動きを sec 秒ぶん進める (1/240 秒刻み。終わった動きは、本物のループと同じく外す)
  const tick = (sec) => {
    const set = comps();
    for (let t = 0; t < sec; t += 1 / 240) set.forEach((c) => { c.frame(1 / 240); c.render(); if (c.done()) set.delete(c); });
  };
  return {
    ctx, document, host, s, rail, hit, inputs, changes, tick, send,
    running: () => comps().size, rafs: () => rafs, setWidth: (w) => { width = w; },
    key: (k) => send(hit, 'keydown', { key: k }),
    down: (x, type = 'mouse', y = 16) => send(rail, 'pointerdown', { pointerId: 1, pointerType: type, clientX: x, clientY: y, button: 0 }),
    move: (x, type = 'mouse', y = 16) => send(rail, 'pointermove', { pointerId: 1, pointerType: type, clientX: x, clientY: y }),
    up: (x, type = 'mouse', y = 16) => send(rail, 'pointerup', { pointerId: 1, pointerType: type, clientX: x, clientY: y }),
    cancel: () => send(rail, 'pointercancel', { pointerId: 1 }),
  };
}
// 値 v のときの、つまみの中心の位置 (0〜100 の見本)
const xOf = (v) => 12 + v / 100 * (WIDTH - 24);
// style の transform から、つまみの x (goo の層のずれ 40 と、描く半分の大きさ 14 を戻す)
const thumbX = (t) => Number(/translate\(([-\d.]+)px/.exec(t.host.querySelector('.nh-jelly-thumb').style.transform)[1]) - 40 + 14;

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ---- 値の計算 ----
t('snap: 刻みに丸め、範囲に収める (小数の刻み・min が 0 でない範囲・max が刻みに乗らない範囲)', () => {
  const { snap } = setup({}, { app: true }).ctx.NH_JELLY.math;
  assert.equal(snap(123, 80, 250, 5), 125);
  assert.equal(snap(122, 80, 250, 5), 120);
  assert.equal(snap(70, 80, 250, 5), 80);
  assert.equal(snap(999, 80, 250, 5), 250);
  assert.equal(snap(0.30000000000000004, 0, 1, 0.1), 0.3);
  assert.equal(snap(1.26, 0.5, 2, 0.1), 1.3);
  assert.equal(snap(10, 0, 10, 3), 9); // max を超えない最後の刻み
  assert.equal(snap(NaN, 5, 20, 1), 5);
  assert.equal(snap(7.4, 1, 10, 0), 7); // 刻みが 0 なら 1
});

t('toX・toV: 値と位置は行き来でき、つまみは線の内側 (左右 12px) を動く', () => {
  const { toX, toV } = setup({}, { app: true }).ctx.NH_JELLY.math;
  assert.equal(toX(80, 80, 250, 224, 12), 12);
  assert.equal(toX(250, 80, 250, 224, 12), 212);
  assert.equal(toX(165, 80, 250, 224, 12), 112);
  for (const v of [80, 100, 165, 250]) assert.ok(Math.abs(toV(toX(v, 80, 250, 224, 12), 80, 250, 224, 12) - v) < 1e-9);
  assert.equal(toV(-50, 80, 250, 224, 12), 80);
  assert.equal(toV(900, 80, 250, 224, 12), 250);
});

t('rubber: 端の中はそのまま、端より先は重くなり、18px より先へは行かない', () => {
  const { rubber } = setup({}, { app: true }).ctx.NH_JELLY.math;
  assert.equal(rubber(100, 12, 212), 100);
  const a = rubber(232, 12, 212), b = rubber(2000, 12, 212);
  assert.ok(a > 212 && a < 232);
  assert.ok(b > a && b < 212 + 18);
  assert.ok(rubber(-500, 12, 212) > 12 - 18);
});

t('keyTarget: 矢印は 1 刻み、PageUp / PageDown は幅の 1 割 (刻みに丸める)、Home / End は端', () => {
  const { keyTarget, pageOf } = setup({}, { app: true }).ctx.NH_JELLY.math;
  assert.equal(keyTarget('ArrowRight', 100, 80, 250, 5), 105);
  assert.equal(keyTarget('ArrowUp', 100, 80, 250, 5), 105);
  assert.equal(keyTarget('ArrowLeft', 100, 80, 250, 5), 95);
  assert.equal(keyTarget('ArrowDown', 80, 80, 250, 5), 80);
  assert.equal(pageOf(80, 250, 5), 15);
  assert.equal(pageOf(1, 10, 1), 1);
  assert.equal(pageOf(0, 100, 1, 25), 25);
  assert.equal(keyTarget('PageUp', 100, 80, 250, 5), 115);
  assert.equal(keyTarget('PageDown', 245, 80, 250, 5), 230);
  assert.equal(keyTarget('Home', 100, 80, 250, 5), 80);
  assert.equal(keyTarget('End', 100, 80, 250, 5), 250);
  assert.equal(keyTarget('a', 100, 80, 250, 5), null);
  assert.equal(keyTarget('Tab', 100, 80, 250, 5), null);
});

t('tickList: 小さい目盛りは間隔ごと、数字を出す値は必ず入り、位置は 0〜1', () => {
  const { tickList } = setup({}, { app: true }).ctx.NH_JELLY.math;
  const size = tickList(80, 250, { minor: 10, major: [100, 150, 200, 250] });
  assert.equal(size.length, 18);
  assert.deepEqual([...size.filter((x) => x.major).map((x) => x.v)], [100, 150, 200, 250]);
  assert.equal(size[0].p, 0);
  assert.equal(size[size.length - 1].p, 1);
  const off = tickList(0, 10, { minor: 4, major: [5, 99] }); // 間隔に乗らない値も入り、範囲の外は捨てる
  assert.deepEqual([...off.map((x) => x.v)], [0, 4, 5, 8]);
  assert.equal(tickList(0, 10, null).length, 0);
});

// ---- 部品 ----
t('作ると、role="slider" と aria の値が付く (値の文は format の文)', () => {
  const a = setup({ min: 80, max: 250, step: 5, value: 123 }, { app: true });
  assert.equal(a.hit.getAttribute('role'), 'slider');
  assert.equal(a.hit.getAttribute('tabindex'), '0');
  assert.equal(a.hit.getAttribute('aria-label'), '見本');
  assert.equal(a.hit.getAttribute('aria-valuemin'), '80');
  assert.equal(a.hit.getAttribute('aria-valuemax'), '250');
  assert.equal(a.hit.getAttribute('aria-valuenow'), '125'); // 刻みに丸めた値
  assert.equal(a.hit.getAttribute('aria-valuetext'), '125%');
  assert.equal(a.s.value, 125);
  assert.equal(a.host.querySelector('.nh-jelly-ticks'), null); // ticks を渡さなければ、目盛りは無い
  assert.ok(a.document.getElementById('nh-jelly-style')); // CSS は 1 回入る
  assert.equal(a.host.querySelector('.nh-jelly-label').getAttribute('aria-hidden'), 'true');
});

t('目盛り: 数字は text の文、通り過ぎた分に色が付く (左端では、どれも付かない)', () => {
  const a = setup({ value: 60, ticks: { minor: 5, major: [0, 25, 50, 75, 100], text: (n) => n + '%' } }, { app: true });
  const marks = [...a.host.querySelectorAll('.nh-jelly-marks i')], nums = [...a.host.querySelectorAll('.nh-jelly-nums span')];
  assert.equal(marks.length, 21);
  assert.deepEqual(nums.map((n) => n.textContent), ['0%', '25%', '50%', '75%', '100%']);
  assert.equal(a.host.querySelector('.nh-jelly-ticks').getAttribute('aria-hidden'), 'true');
  assert.equal(marks.filter((m) => m.classList.contains('on')).length, 13); // 0〜60 の 13 本
  assert.deepEqual(nums.map((n) => n.classList.contains('on')), [true, true, true, false, false]);
  a.s.set(0, true);
  assert.equal(marks.filter((m) => m.classList.contains('on')).length, 0);
});

t('キー: 値・aria が変わり、onInput と onChange が 1 回ずつ。端では何も知らせない', () => {
  const a = setup({ min: 5, max: 20, step: 1, value: 19, format: (n) => (n / 10).toFixed(1) + ' 倍' }, { app: true });
  const e = a.key('ArrowRight');
  assert.equal(e.defaultPrevented, true);
  assert.equal(a.s.value, 20);
  assert.equal(a.hit.getAttribute('aria-valuenow'), '20');
  assert.equal(a.hit.getAttribute('aria-valuetext'), '2.0 倍');
  assert.deepEqual([a.inputs, a.changes], [[20], [20]]);
  a.key('ArrowRight'); // もう端
  assert.deepEqual([a.inputs, a.changes], [[20], [20]]);
  a.key('Home');
  assert.equal(a.s.value, 5);
  a.key('End');
  assert.equal(a.s.value, 20);
  a.key('PageDown');
  assert.equal(a.s.value, 18); // 幅 15 の 1 割 = 2 刻み
  assert.equal(a.key('Tab').defaultPrevented, false); // 関係ないキーは、そのまま通す
});

t('キーで動かすと、つまみは滑って (420/34) 新しい値の位置で止まり、ループから外れる', () => {
  const a = setup({}, { app: true });
  assert.ok(Math.abs(thumbX(a) - xOf(40)) < .01);
  a.key('End');
  assert.equal(a.running(), 1);
  a.tick(1 / 60);
  const mid = thumbX(a);
  assert.ok(mid > xOf(40) && mid < xOf(100)); // 途中 (飛ばない)
  a.tick(3);
  assert.ok(Math.abs(thumbX(a) - xOf(100)) < .01);
  assert.equal(a.running(), 0); // 止まったら、動かし続けない
});

t('マウスで引く: 動かしている間は onInput だけ、離したときに onChange。つまみは刻みの位置へ戻る', () => {
  const a = setup({ min: 1, max: 10, step: 1, value: 4 }, { app: true });
  const x = (v) => 12 + (v - 1) / 9 * 200;
  a.down(x(4));
  assert.deepEqual([a.inputs, a.changes], [[], []]);
  a.move(x(6) + 5); // 6 と 7 の間の、6 寄り
  a.move(x(8) - 3);
  assert.deepEqual([a.inputs, a.changes], [[6, 8], []]);
  assert.equal(a.hit.getAttribute('aria-valuenow'), '8');
  a.up(x(8) - 3);
  assert.deepEqual(a.changes, [8]);
  a.tick(4);
  assert.ok(Math.abs(thumbX(a) - x(8)) < .01); // 指の位置ではなく、8 の位置
  assert.equal(a.running(), 0);
});

t('端より先へ引くと、値は端で止まり、つまみはゴムの分だけ先へ出て、離すと戻る', () => {
  const a = setup({ value: 90 }, { app: true });
  a.down(xOf(90));
  a.move(WIDTH + 300);
  assert.equal(a.s.value, 100);
  a.tick(1);
  const over = thumbX(a);
  assert.ok(over > xOf(100) && over < xOf(100) + 18);
  a.up(WIDTH + 300);
  a.tick(4);
  assert.ok(Math.abs(thumbX(a) - xOf(100)) < .01);
});

t('指: 縦に動いてスクロールになったら (pointercancel)、値は変えない', () => {
  const a = setup({}, { app: true });
  a.down(xOf(80), 'touch');
  a.move(xOf(80) + 2, 'touch', 40); // 縦に 24px
  a.cancel();
  assert.equal(a.s.value, 40);
  assert.deepEqual([a.inputs, a.changes], [[], []]);
  assert.equal(a.running(), 0);
});

t('指: 横に 6px 以上動いてから引き始める。動かさずに離す (タップ) と、その位置の値へ', () => {
  const a = setup({}, { app: true });
  a.down(xOf(40), 'touch');
  a.move(xOf(40) + 3, 'touch');
  assert.deepEqual(a.inputs, []); // まだ待っている
  a.move(xOf(60), 'touch');
  assert.equal(a.s.value, 60);
  a.up(xOf(60), 'touch');
  assert.deepEqual([a.inputs, a.changes], [[60], [60]]);
  const b = setup({}, { app: true });
  b.down(xOf(75), 'touch');
  b.up(xOf(75), 'touch');
  assert.deepEqual([b.inputs, b.changes], [[75], [75]]);
});

t('set: 外から値を変えても知らせは出さない。同じ値・動かしている間は、つまみを動かさない', () => {
  const a = setup({}, { app: true });
  a.s.set(40);
  assert.equal(a.running(), 0); // 同じ値なら何もしない
  a.s.set(70);
  assert.equal(a.s.value, 70);
  assert.equal(a.hit.getAttribute('aria-valuenow'), '70');
  assert.deepEqual([a.inputs, a.changes], [[], []]);
  a.tick(3);
  assert.ok(Math.abs(thumbX(a) - xOf(70)) < .01);
  a.s.set(1000); // 範囲の外は端に収める
  assert.equal(a.s.value, 100);
  a.s.set(20, true); // 滑らせずに置く
  assert.ok(Math.abs(thumbX(a) - xOf(20)) < .01);
});

t('隠れている間 (幅 0) に作っても、見えて測り直すと、今の値の位置に置かれる', () => {
  const a = setup({ value: 30 }, { app: true, width: 0 });
  a.s.set(50);
  assert.equal(a.running(), 0); // 幅が無い間は、動かさない
  a.setWidth(WIDTH);
  a.s.layout();
  assert.ok(Math.abs(thumbX(a) - xOf(50)) < .01);
  assert.equal(a.host.querySelector('.nh-jelly-label').textContent, '50%');
});

t('しずく: 引いている間は上がって値を出し、離すと戻る。drop があれば短い文字を使う', () => {
  const a = setup({ drop: String }, { app: true });
  const label = a.host.querySelector('.nh-jelly-label');
  assert.equal(label.textContent, '40');
  assert.equal(label.style.opacity, '0'); // しまっている間は、文字を出さない
  a.down(xOf(40));
  a.move(xOf(55));
  a.tick(2);
  assert.equal(label.textContent, '55');
  assert.equal(label.style.opacity, '1');
  a.up(xOf(55));
  a.tick(3);
  assert.equal(label.style.opacity, '0');
});

t('「動きを減らす」では、バネを臨界減衰にして、行き過ぎない (つまみを伸ばさない)', () => {
  const a = setup({}, { app: true, reduce: true });
  a.key('End');
  let max = 0;
  for (let i = 0; i < 480; i++) { a.tick(1 / 240); max = Math.max(max, thumbX(a)); }
  assert.ok(max <= xOf(100) + .01);
  const sc = /scale\(([-\d.]+),([-\d.]+)\)/.exec(a.host.querySelector('.nh-jelly-thumb').style.transform);
  assert.equal(sc[1], sc[2]); // 横と縦が同じ = 伸びていない
});

t('engine を渡さないとき (サイトのページ): 部品の中のループで動き、止まると requestAnimationFrame を頼まなくなる', () => {
  const a = setup({}, {});
  assert.equal(a.ctx.spring, undefined); // spring.js は読んでいない
  assert.equal(a.rafs(), 0);
  a.key('ArrowRight');
  assert.equal(a.s.value, 41);
  assert.equal(a.rafs(), 1); // 動き始めたときに 1 回だけ頼む
  a.key('ArrowRight');
  assert.equal(a.rafs(), 1);
});

t('バネの値は、元の Jelly slider のまま', () => {
  const J = setup({}, { app: true }).ctx.NH_JELLY;
  assert.deepEqual(JSON.parse(JSON.stringify(J.SPR)), { follow: [900, 50], bubble: [420, 22], release: [300, 14], glide: [420, 34], lag: [260, 18], press: [520, 16] });
  assert.equal(J.BLUR, 8);
});

t('設定と TT が使う定義 (NH_TEXTLOOK.SLIDERS): 行間の左端は「標準」、目盛りは範囲の中', () => {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(readJs('site/readbg.js'), ctx, { filename: 'readbg.js' });
  const T = ctx.window.NH_TEXTLOOK;
  assert.equal(T.SLIDERS.lh.format(T.LH.std), '標準');
  assert.equal(T.SLIDERS.lh.format(15), '1.5');
  assert.equal(T.SLIDERS.size.format(120), '120%');
  for (const d of [T.SLIDERS.size, T.SLIDERS.lh]) assert.ok(d.ticks.major.every((v) => v >= d.min && v <= d.max && (v - d.min) % d.step === 0));
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.stack || e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
