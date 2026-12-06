// web/gesture.js (カードの指の操作: 横スワイプ・長押しの持ち上げ・操作の途中の描き直しの待ち) の単体テスト。
// DOM は linkedom (無ければ飛ばす)。時計とタイマーは偽物 (tick で進める)。実行: node app/src/test/js/gesture.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// linkedom を候補の場所から探して読み込む (ui-list.test.mjs と同じ)。見つからなければ null
function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
const linkedom = findLinkedom();
if (!linkedom) { console.log('skip gesture.test.mjs: linkedom がありません'); process.exit(0); }
const SRC = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/gesture.js', import.meta.url)), 'utf8');

// gesture.js を偽の時計で動かす。戻り値: G (NHGesture)・カード 1 枚・指の操作・時計を進める tick・スクロールの知らせ
function setup() {
  const { document, window } = linkedom.parseHTML('<div id="c"><p id="body">本文</p><button id="btn">ボタン</button></div>');
  let now = 1000000;
  let timers = [];
  const ctx = {
    document, console,
    Date: { now: () => now },
    setTimeout: (fn, ms) => { const t = { at: now + (ms || 0), fn }; timers.push(t); return t; },
    clearTimeout: (t) => { timers = timers.filter((x) => x !== t); },
    navigator: { vibrate: () => true },
  };
  const scrollFns = [];
  ctx.addEventListener = (type, fn) => { if (type === 'scroll') scrollFns.push(fn); };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC + '\n;globalThis.__G = NHGesture;', ctx, { filename: 'gesture.js' });
  const G = ctx.__G;
  // 時計を ms 進め、時刻の来たタイマーを順に呼ぶ
  const tick = (ms) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = Math.max(now, t.at);
      t.fn();
    }
    now = end;
  };
  const c = document.getElementById('c');
  Object.defineProperty(c, 'offsetWidth', { value: 400 });
  // 指の知らせを送る。target = 触った所、x / y = 位置。戻り値 = preventDefault されたか
  const touch = (type, x, y, target = document.getElementById('body')) => {
    const e = new window.Event(type, { bubbles: true, cancelable: true });
    e.touches = type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX: x, clientY: y }];
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const scrolled = () => scrollFns.forEach((f) => f());
  return { G, c, document, touch, tick, scrolled };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const flushMicro = () => new Promise((r) => setImmediate(r));

test('ただ押しただけ: スワイプ・長押しにならず、「押した」を無視しない。待たせた描き直しは、少し待ってから (click を消さない)', () => {
  const { G, c, touch, tick } = setup();
  let painted = 0;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: () => {} }, lift: { ms: 380, onLift: () => assert.fail('lift'), onMove() {}, onDrop() {}, onCancel() {} } });
  touch('touchstart', 100, 100);
  assert.equal(G.busy(), true);
  G.whenIdle(() => painted++);
  assert.equal(painted, 0); // 指が触れている間は待つ
  tick(100);
  touch('touchend');
  assert.equal(G.justUsed(), false);
  assert.equal(painted, 0);
  tick(400);
  assert.equal(painted, 1);
});

test('縦に動かした: スクロールに任せ (preventDefault しない)、描き直しもすぐ', () => {
  const { G, c, touch, tick } = setup();
  let painted = 0;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: () => assert.fail('away') }, lift: { ms: 380, onLift: () => assert.fail('lift') } });
  touch('touchstart', 100, 100);
  G.whenIdle(() => painted++);
  assert.equal(touch('touchmove', 103, 130), false);
  assert.equal(painted, 1);
  assert.equal(G.busy(), false);
  tick(1000); // 長押しの時刻を過ぎても持ち上げない
  touch('touchmove', 300, 140); // 横へ動かしてもスワイプにしない
  touch('touchend');
  assert.equal(c.style.transform, '');
  assert.equal(G.justUsed(), false);
});

test('横スワイプ: 足りなければ戻り、越えれば onAway。終わるまで描き直しを待たせ、離した指の「押した」は無視する', async () => {
  const { G, c, touch, tick } = setup();
  const away = [];
  let finish;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: (dx) => { away.push(dx); return new Promise((r) => { finish = r; }); } } });
  touch('touchstart', 100, 100);
  assert.equal(touch('touchmove', 150, 102), true); // 横: preventDefault (縦にスクロールさせない)
  assert.equal(c.style.transform, 'translateX(50px)');
  touch('touchend');
  assert.deepEqual(away, []);
  assert.equal(G.justUsed(), true);
  tick(600);
  touch('touchstart', 100, 100);
  touch('touchmove', 40, 100);
  touch('touchmove', -60, 100); // 左へ 160 > 140
  assert.equal(c.classList.contains('removing'), true);
  let painted = 0;
  G.whenIdle(() => painted++);
  touch('touchend');
  assert.deepEqual(away, [-160]);
  assert.equal(painted, 0); // 画面の外へ出している間は待つ
  touch('touchstart', 100, 100); // 消えかけのカードには触れない
  assert.equal(touch('touchmove', 200, 100), false);
  finish();
  await flushMicro();
  assert.equal(painted, 1);
});

test('右だけのスワイプ: 左へは重く (left の倍率)、どれだけ動かしても消えない', () => {
  const { G, c, touch } = setup();
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'right', left: 0.25, overClass: 'away', onAway: () => assert.fail('away') } });
  touch('touchstart', 300, 100);
  touch('touchmove', 280, 100);
  touch('touchmove', 0, 100);
  assert.equal(c.style.transform, 'translateX(-75px)');
  assert.equal(c.classList.contains('away'), false);
  touch('touchend');
});

test('長押し: 持ち上げて指の動きを渡し、離すと onDrop。持ち上げ中は描き直しを待たせる', () => {
  const { G, c, touch, tick } = setup();
  const log = [];
  let painted = 0;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: () => assert.fail('away') },
    lift: { ms: 380, onLift: (x, y) => log.push('lift ' + y), onMove: (x, y) => log.push('move ' + y), onDrop: () => log.push('drop'), onCancel: () => log.push('cancel') } });
  touch('touchstart', 100, 100);
  tick(390);
  assert.deepEqual(log, ['lift 100']);
  assert.equal(touch('touchmove', 102, 160), true);
  touch('touchmove', 200, 165); // 縦に動かしたあとは、横へ動かしてもスワイプにしない
  G.whenIdle(() => painted++);
  touch('touchend');
  assert.deepEqual(log, ['lift 100', 'move 160', 'move 165', 'drop']);
  assert.equal(painted, 1);
  assert.equal(G.justUsed(), true);
});

test('持ち上げた直後に横へ動かした: 持ち上げをやめて、スワイプにする', () => {
  const { G, c, touch, tick } = setup();
  const log = [];
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: (dx) => { log.push('away ' + dx); } },
    lift: { ms: 380, onLift: () => log.push('lift'), onMove: () => log.push('move'), onDrop: () => log.push('drop'), onCancel: () => log.push('cancel') } });
  touch('touchstart', 100, 100);
  tick(400);
  touch('touchmove', 110, 102); // まだ 16px に届かない
  touch('touchmove', 200, 104);
  touch('touchmove', 300, 106);
  touch('touchend');
  assert.deepEqual(log, ['lift', 'move', 'cancel', 'away 200']);
});

test('持ち上げない長押し (onLift が false): 離しても onDrop を呼ばず、「押した」は無視する。縦に動かせば、ふつうにスクロールできる', () => {
  const { G, c, touch, tick } = setup();
  let lifts = 0;
  G.attach(c, { lift: { ms: 700, onLift: () => { lifts++; return false; }, onDrop: () => assert.fail('drop') } });
  touch('touchstart', 100, 100);
  tick(710);
  touch('touchend');
  assert.equal(lifts, 1);
  assert.equal(G.justUsed(), true);
  tick(1000);
  touch('touchstart', 100, 100);
  tick(710);
  assert.equal(touch('touchmove', 100, 140), false); // スクロールを止めない
  assert.equal(G.busy(), false);
  touch('touchend');
  assert.equal(G.justUsed(), false);
});

test('長押しを待つ間に、ブラウザが先にスクロールを始めた (指が少しずれた): 持ち上げない', () => {
  const { G, c, touch, tick, scrolled } = setup();
  let lifts = 0;
  G.attach(c, { lift: { ms: 380, onLift: () => { lifts++; } } });
  touch('touchstart', 100, 100);
  tick(200);
  touch('touchmove', 100, 106); // SLOP の中
  scrolled();
  tick(300);
  assert.equal(lifts, 0);
  assert.equal(G.busy(), false);
  touch('touchend');
});

test('持ち上げ中に知らせが 10 秒来ない (離した知らせを取りこぼした): onCancel で後始末してから、待たせた描き直しをする', () => {
  const { G, c, touch, tick } = setup();
  const log = [];
  G.attach(c, { lift: { ms: 380, onLift: () => log.push('lift'), onMove() {}, onDrop: () => log.push('drop'), onCancel: () => log.push('cancel') } });
  touch('touchstart', 100, 100);
  tick(400);
  G.whenIdle(() => log.push('paint'));
  tick(25000);
  assert.deepEqual(log, ['lift', 'cancel', 'paint']);
  touch('touchend'); // あとから来た離した知らせでは、何もしない
  assert.deepEqual(log, ['lift', 'cancel', 'paint']);
});

test('2 本目の指の知らせでは動かない (identifier で見分ける)', () => {
  const { G, c, document, tick } = setup();
  const log = [];
  G.attach(c, { lift: { ms: 380, onLift: () => log.push('lift'), onMove: (x, y) => log.push('move ' + y), onDrop: () => log.push('drop'), onCancel: () => log.push('cancel') } });
  const body = document.getElementById('body');
  const send = (type, touches, changed) => {
    const e = new c.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
    e.touches = touches; e.changedTouches = changed;
    body.dispatchEvent(e);
  };
  const f1 = { identifier: 1, clientX: 100, clientY: 100 }, f2 = { identifier: 2, clientX: 300, clientY: 300 };
  send('touchstart', [f1], [f1]);
  tick(400);
  send('touchmove', [f2, { identifier: 1, clientX: 100, clientY: 150 }], [f2]);
  send('touchend', [{ identifier: 1, clientX: 100, clientY: 150 }], [f2]); // 2 本目が離れた
  assert.deepEqual(log, ['lift', 'move 150']);
  send('touchend', [], [{ identifier: 1, clientX: 100, clientY: 150 }]);
  assert.deepEqual(log, ['lift', 'move 150', 'drop']);
});

test('長押しのメニュー (contextmenu) を出さない (出ると Chrome が指の操作を取り消す)', () => {
  const { G, c, document } = setup();
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'right', overClass: 'away', onAway() {} } });
  const e = new c.ownerDocument.defaultView.Event('contextmenu', { bubbles: true, cancelable: true });
  document.getElementById('body').dispatchEvent(e);
  assert.equal(e.defaultPrevented, true);
});

test('スクロールの最中に触れた指 (流れを止めただけ) は、長押しにしない', () => {
  const { G, c, touch, tick, scrolled } = setup();
  let lifts = 0;
  G.attach(c, { lift: { ms: 380, onLift: () => { lifts++; } } });
  scrolled();
  tick(50);
  touch('touchstart', 100, 100);
  tick(1000);
  touch('touchend');
  assert.equal(lifts, 0);
  tick(1000);
  touch('touchstart', 100, 100); // スクロールが止まってから触れた指は長押しになる
  tick(400);
  assert.equal(lifts, 1);
  touch('touchend');
});

test('ボタン (ignore) から始めた指・enabled が false のときは何もしない', () => {
  const { G, c, document, touch, tick } = setup();
  let on = true;
  G.attach(c, { ignore: 'button', enabled: () => on, swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: () => assert.fail('away') } });
  touch('touchstart', 100, 100, document.getElementById('btn'));
  assert.equal(G.busy(), false);
  assert.equal(touch('touchmove', 300, 100, document.getElementById('btn')), false);
  touch('touchend', 0, 0, document.getElementById('btn'));
  on = false;
  touch('touchstart', 100, 100);
  assert.equal(G.busy(), false);
  tick(10);
});

test('指を奪われた (touchcancel): 持ち上げは onCancel、スワイプは元へ戻す', () => {
  const { G, c, touch, tick } = setup();
  const log = [];
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway: () => assert.fail('away') },
    lift: { ms: 380, onLift: () => log.push('lift'), onMove() {}, onDrop: () => assert.fail('drop'), onCancel: () => log.push('cancel') } });
  touch('touchstart', 100, 100);
  tick(400);
  touch('touchcancel');
  assert.deepEqual(log, ['lift', 'cancel']);
  assert.equal(G.busy(), false);
  tick(600);
  touch('touchstart', 100, 100);
  touch('touchmove', 300, 100);
  touch('touchcancel');
  assert.equal(c.style.transform, '');
});

test('離した知らせを取りこぼしても、10 秒で待たせた描き直しをする', () => {
  const { G, c, touch, tick } = setup();
  let painted = 0;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway() {} } });
  touch('touchstart', 100, 100);
  touch('touchmove', 200, 100);
  G.whenIdle(() => painted++);
  tick(9000);
  assert.equal(painted, 0);
  tick(12000);
  assert.equal(painted, 1);
  assert.equal(G.busy(), false);
});

test('同じ描き直しを何度頼んでも 1 回にまとめる', () => {
  const { G, c, touch, tick } = setup();
  let painted = 0;
  const paint = () => painted++;
  G.attach(c, { swipe: { ratio: 0.35, dirs: 'both', overClass: 'removing', onAway() {} } });
  touch('touchstart', 100, 100);
  touch('touchmove', 150, 100);
  G.whenIdle(paint); G.whenIdle(paint);
  touch('touchend');
  assert.equal(painted, 1);
  tick(10);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
