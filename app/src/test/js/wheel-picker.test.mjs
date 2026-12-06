// web/wheel-picker.js (ドラム式の選択。設定の時刻) と、それを使う設定の時刻のボタン (settings/bg.js の timeInput・pickTime) の単体テスト。
// 実行: node app/src/test/js/wheel-picker.test.mjs
// DOM は linkedom (無ければ飛ばす。spring-dropdown.test.mjs と同じ)。バネのループ (spring.js) は自動では動かさず、登録された動きを、テストが時間を決めて進める。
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
  console.log('skip wheel-picker.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const asset = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/' + rel, import.meta.url)), 'utf8');

// spring.js と wheel-picker.js を読み込んだ大域を作る (reduce = 「動きを減らす」設定)。
// 戻り値: ctx・document・時間を進める tick・受け口へ出来事を送る send・振動の記録 buzz
function load(opt = {}) {
  const { document, Event } = linkedom.parseHTML('<html><body><div id="host"></div><div class="sheet confirm" id="confirm"></div></body></html>');
  const buzz = [];
  const ctx = {
    document, console, setTimeout, clearTimeout, navigator: { vibrate: (ms) => buzz.push(ms) },
    matchMedia: () => ({ matches: !!opt.reduce }), requestAnimationFrame: () => 1, performance: { now: () => 0 },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(asset('web/spring.js'), ctx, { filename: 'spring.js' });
  vm.runInContext(asset('web/wheel-picker.js'), ctx, { filename: 'wheel-picker.js' });
  // 登録された動きを sec 秒ぶん進める (1/240 秒刻み。終わった動きは、本物のループと同じく外す)
  const tick = (sec) => {
    for (let t = 0; t < sec; t += 1 / 240) ctx.SPRING_COMPS.forEach((c) => { c.frame(1 / 240); c.render(); if (c.done()) ctx.SPRING_COMPS.delete(c); });
  };
  // 出来事を送る (timeStamp など、読むだけの値も上書きできるように defineProperty で付ける)
  const send = (target, type, props) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.entries(props || {}).forEach(([k, v]) => Object.defineProperty(e, k, { value: v, configurable: true }));
    target.dispatchEvent(e);
    return e;
  };
  return { ctx, document, tick, send, buzz };
}
// 時刻のピッカーを 1 つ作る (value = "HH:MM")。hour・minute = 列の要素、changes = onChange に来た値
function timePicker(value, opt = {}) {
  const s = load(opt);
  const changes = [];
  const host = s.document.getElementById('host');
  const wp = s.ctx.wheelPicker(host, { columns: s.ctx.wheelTimeColumns(), value: s.ctx.wheelTimeValue(value), label: '時刻', onChange: (v) => changes.push(s.ctx.wheelTimeText(v)) });
  const [hour, minute] = [...host.querySelectorAll('.wp-col')];
  const key = (col, k) => s.send(col, 'keydown', { key: k });
  // 指で縦に動かす: y0 から、steps = [[ミリ秒, y]…] の順に動かして、upT (ミリ秒) に離す
  const drag = (col, y0, steps, upT, type = 'touch') => {
    s.send(col, 'pointerdown', { pointerId: 1, pointerType: type, button: 0, clientY: y0, timeStamp: 0 });
    steps.forEach(([t, y]) => s.send(col, 'pointermove', { pointerId: 1, clientY: y, timeStamp: t }));
    s.send(col, 'pointerup', { pointerId: 1, clientY: steps.length ? steps[steps.length - 1][1] : y0, timeStamp: upT });
  };
  const text = () => s.ctx.wheelTimeText(wp.value());
  return { ...s, wp, host, hour, minute, changes, key, drag, text };
}
const now = (col) => Number(col.getAttribute('aria-valuenow'));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≒ ${b}`);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('寸法は元と同じ: 行 36px・角度 20°・半径 102.08px・上下 5 行・列の高さ 222px', () => {
  const { ctx } = load();
  assert.equal(ctx.WP_ITEM_H, 36);
  assert.equal(ctx.WP_ANGLE, 20);
  assert.equal(ctx.WP_RADIUS, 102.08);
  assert.equal(ctx.WP_WINDOW, 5);
  assert.equal(ctx.WP_VIEW_H, 222);
  assert.deepEqual([...ctx.WP_FLICK], [140, 24]);
  // 押した行へ移るばね: 元の「0.4 秒・bounce 0.15」を、motion と同じ決め方 (減衰比 0.85、0.4 秒後の揺れの幅が 0.1%) で直した値
  const zeta = 0.85, omega = Math.log(zeta / Math.sqrt(1 - zeta * zeta) / 0.001) / (zeta * 0.4);
  near(ctx.WP_MOVE[0], omega * omega, 1);
  near(ctx.WP_MOVE[1], 2 * zeta * omega, 0.1);
});

test('計算: 余り・範囲に収める・端より先は重くなる (最大 1.2 行)', () => {
  const { ctx } = load();
  assert.equal(ctx.wheelMod(-1, 24), 23);
  assert.equal(ctx.wheelMod(25, 24), 1);
  assert.equal(ctx.wheelClamp(-3, 10, false), 0);
  assert.equal(ctx.wheelClamp(12, 10, false), 9);
  assert.equal(ctx.wheelClamp(-3, 10, true), -3); // 回り込む列は収めない
  assert.equal(ctx.wheelOverscroll(4.5, 10, false), 4.5);
  assert.equal(ctx.wheelOverscroll(-7, 10, true), -7);
  const over = ctx.wheelOverscroll(-1, 10, false);
  near(over, -1.2 * (1 - Math.exp(-1 / 1.2)));
  assert.ok(ctx.wheelOverscroll(-100, 10, false) > -1.2 - 1e-9, '端より 1.2 行より先へは行かない');
  near(ctx.wheelOverscroll(10, 10, false), 9 + 1.2 * (1 - Math.exp(-1 / 1.2)));
});

test('計算: キーの行き先 (↑ +1・↓ −1・PageUp +5・PageDown −5・Home / End は今いる 1 周の端。回り込まない列は端で止まる)', () => {
  const { ctx } = load();
  const k = ctx.wheelKeyTarget;
  assert.equal(k(7, 'ArrowUp', 24, true), 8);
  assert.equal(k(7, 'ArrowDown', 24, true), 6);
  assert.equal(k(23, 'ArrowUp', 24, true), 24); // 回り込む列は、その先の番号 (値は 0)
  assert.equal(k(0, 'ArrowDown', 24, true), -1); // 値は 23
  assert.equal(k(7, 'PageUp', 24, true), 12);
  assert.equal(k(7, 'PageDown', 24, true), 2);
  assert.equal(k(31, 'Home', 24, true), 24);
  assert.equal(k(31, 'End', 24, true), 47);
  assert.equal(k(-1, 'Home', 24, true), -24);
  assert.equal(k(9, 'ArrowUp', 10, false), 9);
  assert.equal(k(0, 'ArrowDown', 10, false), 0);
  assert.equal(k(7, 'PageUp', 10, false), 9);
  assert.equal(k(3, 'End', 10, false), 9);
  assert.equal(k(3, 'a', 10, false), null);
  assert.equal(k(3, 'Enter', 10, false), null);
});

test('計算: 押した所の行 (asin で戻す)・離したときの速さ・払いの行き先', () => {
  const { ctx } = load();
  assert.equal(ctx.wheelTapRows(0), 0);
  assert.equal(ctx.wheelTapRows(36), 1);
  assert.equal(ctx.wheelTapRows(-36), -1);
  assert.equal(ctx.wheelTapRows(66), 2); // 2 行目は、円筒の上では 102.08 × sin 40° ≒ 65.6px の所に見える
  assert.equal(ctx.wheelTapRows(500), 5); // 列の外は、90° まで
  near(ctx.wheelVelocity([{ t: 0, v: 0 }, { t: 50, v: 1 }], 60), 20);
  assert.equal(ctx.wheelVelocity([{ t: 0, v: 0 }, { t: 50, v: 1 }], 200), 0); // 止めてから離した
  assert.equal(ctx.wheelVelocity([{ t: 0, v: 0 }], 10), 0);
  assert.equal(ctx.wheelFlickTarget(3, 10, 60, true), 6); // 3 + 10 × 0.32 = 6.2
  assert.equal(ctx.wheelFlickTarget(3, 100, 10, false), 9);
  assert.equal(ctx.wheelFlickTarget(3, -100, 10, true), -29);
});

test('時刻: "HH:MM" と列の値の行き来 (0 を付けて戻す。読めない・範囲の外は 00:00)', () => {
  const { ctx } = load();
  const v = (t) => ({ ...ctx.wheelTimeValue(t) });
  assert.deepEqual(v('07:30'), { hour: '7', minute: '30' });
  assert.deepEqual(v('23:59'), { hour: '23', minute: '59' });
  assert.deepEqual(v('0:5'), { hour: '0', minute: '5' });
  assert.deepEqual(v('24:00'), { hour: '0', minute: '0' });
  assert.deepEqual(v('12:60'), { hour: '0', minute: '0' });
  assert.deepEqual(v(''), { hour: '0', minute: '0' });
  assert.deepEqual(v(undefined), { hour: '0', minute: '0' });
  assert.equal(ctx.wheelTimeText({ hour: '7', minute: '5' }), '07:05');
  assert.equal(ctx.wheelTimeText({ hour: '0', minute: '0' }), '00:00');
  assert.equal(ctx.wheelTimeText({ hour: '23', minute: '59' }), '23:59');
  const cols = ctx.wheelTimeColumns();
  assert.equal(JSON.stringify(cols.map((c) => [c.id, c.options.length, c.loop])), JSON.stringify([['hour', 24, true], ['minute', 60, true]]));
  assert.equal(cols[0].options[7].label, '7');
  assert.equal(cols[0].options[7].text, '7 時'); // 数字と日本語の間は半角スペース
  assert.equal(cols[1].options[5].label, '05');
  assert.equal(cols[1].options[5].text, '5 分');
  // どの時刻も、列の値にして戻すと元のまま
  for (const t of ['00:00', '07:30', '12:05', '21:00', '23:59']) assert.equal(ctx.wheelTimeText(ctx.wheelTimeValue(t)), t);
});

test('作った直後: 全体は group、列は spinbutton (名前・最小・最大・今の値・読み上げの文)。見た目の行と単位は読み上げから外す', () => {
  const s = timePicker('07:30');
  assert.equal(s.host.getAttribute('role'), 'group');
  assert.equal(s.host.getAttribute('aria-label'), '時刻');
  for (const [col, name, max, val, text] of [[s.hour, '時', '23', '7', '7 時'], [s.minute, '分', '59', '30', '30 分']]) {
    assert.equal(col.getAttribute('role'), 'spinbutton');
    assert.equal(col.getAttribute('tabindex'), '0');
    assert.equal(col.getAttribute('aria-label'), name);
    assert.equal(col.getAttribute('aria-valuemin'), '0');
    assert.equal(col.getAttribute('aria-valuemax'), max);
    assert.equal(col.getAttribute('aria-valuenow'), val);
    assert.equal(col.getAttribute('aria-valuetext'), text);
    assert.equal(col.style.height, '222px');
    assert.equal(col.querySelectorAll('.wp-drum').length, 2); // 薄い色の 1 枚と、帯の形に切り抜いた濃い色の 1 枚
    col.querySelectorAll('.wp-drum').forEach((d) => assert.equal(d.getAttribute('aria-hidden'), 'true'));
  }
  assert.deepEqual([...s.host.querySelectorAll('.wp-unit')].map((u) => [u.textContent, u.getAttribute('aria-hidden')]), [['時', 'true'], ['分', 'true']]);
  assert.equal(s.text(), '07:30');
  assert.deepEqual(s.changes, []);
});

test('円筒: 真ん中の上下 5 行を並べ、行は rotateX(−番号 × 20°) translateZ(半径)。円筒は位置 × 20° 回る。回り込む列は端をまたいで並ぶ', () => {
  const s = timePicker('00:30');
  const drum = s.hour.querySelector('.wp-drum');
  const rows = [...drum.querySelectorAll('.wp-row')].filter((r) => !r.hidden);
  assert.equal(rows.length, 11);
  assert.deepEqual(rows.map((r) => r.textContent).sort((a, b) => a - b), ['0', '1', '2', '3', '4', '5', '19', '20', '21', '22', '23']);
  const row3 = rows.find((r) => r.textContent === '3');
  assert.equal(row3.style.transform, 'rotateX(-60deg) translateZ(102.08px)');
  assert.equal(row3.style.height, '36px');
  assert.equal(row3.style.top, '-18px');
  assert.equal(drum.querySelector('.wp-spin').style.transform, 'translateZ(-102.08px) rotateX(0.000deg)');
  assert.equal(s.minute.querySelector('.wp-spin').style.transform, 'translateZ(-102.08px) rotateX(600.000deg)');
  assert.equal(drum.style.perspective, '1000px');
  assert.match(s.hour.querySelector('.wp-on').style.clipPath, /inset\(calc\(50% - 18px\) 0(px)? calc\(50% - 18px\) 0(px)?\)/);
});

test('回り込まない列: 端の外の行は出さない', () => {
  const s = load();
  const host = s.document.getElementById('host');
  s.ctx.wheelPicker(host, { columns: [{ id: 'x', label: '種類', options: ['a', 'b', 'c'].map((v) => ({ value: v, label: v })) }], value: { x: 'a' } });
  const col = host.querySelector('.wp-col');
  const shown = [...col.querySelector('.wp-drum').querySelectorAll('.wp-row')].filter((r) => !r.hidden).map((r) => r.textContent).sort();
  assert.deepEqual(shown, ['a', 'b', 'c']);
  // 値が数でない列は、今の値を行の番号で伝える
  assert.deepEqual(['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext'].map((a) => col.getAttribute(a)), ['0', '2', '0', 'a']);
});

test('キー: ↑ で 1 つ増え、↓ で 1 つ減る (すぐ移る・既定の動作は止める)。23 時の次は 0 時、0 分の前は 59 分。関係ないキーは通す', () => {
  const s = timePicker('22:00');
  const e = s.key(s.hour, 'ArrowUp');
  assert.equal(e.defaultPrevented, true);
  assert.equal(now(s.hour), 23);
  assert.equal(s.hour.getAttribute('aria-valuetext'), '23 時');
  s.key(s.hour, 'ArrowUp');
  assert.equal(now(s.hour), 0);
  assert.equal(s.hour.getAttribute('aria-valuetext'), '0 時');
  s.key(s.minute, 'ArrowDown');
  assert.equal(now(s.minute), 59);
  assert.equal(s.text(), '00:59');
  assert.deepEqual(s.changes, ['23:00', '00:00', '00:59']);
  assert.equal(s.ctx.SPRING_COMPS.size, 0); // キーでは滑らせない
  assert.equal(s.key(s.hour, 'Tab').defaultPrevented, false);
  assert.equal(s.key(s.hour, 'Enter').defaultPrevented, false);
  assert.equal(s.text(), '00:59');
});

test('キー: PageUp / PageDown は 5 つ、Home / End は最初と最後', () => {
  const s = timePicker('07:30');
  s.key(s.minute, 'PageUp'); assert.equal(now(s.minute), 35);
  s.key(s.minute, 'PageDown'); s.key(s.minute, 'PageDown'); assert.equal(now(s.minute), 25);
  s.key(s.minute, 'Home'); assert.equal(now(s.minute), 0);
  s.key(s.minute, 'End'); assert.equal(now(s.minute), 59);
  s.key(s.hour, 'End'); assert.equal(now(s.hour), 23);
  s.key(s.hour, 'Home'); assert.equal(now(s.hour), 0);
  s.key(s.hour, 'Home'); assert.equal(now(s.hour), 0); // 同じ値なら知らせない
  assert.equal(s.text(), '00:59');
  assert.equal(s.changes[s.changes.length - 1], '00:59');
  assert.equal(s.changes.filter((c) => c === '00:59').length, 1);
});

test('ゆっくり動かして離す: 近い行に落ち着く (2 行ぶん上へ動かすと 2 つ増える)。止まってから値が変わる', () => {
  const s = timePicker('07:30');
  s.drag(s.hour, 300, [[100, 280], [200, 260], [300, 240], [400, 226]], 600); // 74px 上へ = 2.06 行。止めてから離す
  assert.equal(now(s.hour), 7); // まだ止まっていない
  assert.equal(s.text(), '09:30'); // 「決定」を止まる前に押しても、行き先の値
  s.tick(2);
  assert.equal(now(s.hour), 9);
  assert.equal(s.hour.getAttribute('aria-valuetext'), '9 時');
  assert.deepEqual(s.changes, ['09:30']);
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
  assert.equal(s.hour.querySelector('.wp-spin').style.transform, 'translateZ(-102.08px) rotateX(180.000deg)');
});

test('払う: 離したときの速さ × 0.32 秒ぶん先の行へ、ばね (140・24) で止まる。行を越えるたびに振動する', () => {
  const s = timePicker('07:00');
  // 40 ミリ秒で 72px 上へ (= 2 行。速さ 50 行 / 秒) → 2 + 50 × 0.32 = 18 行先 = 分の 18
  s.drag(s.minute, 300, [[10, 282], [20, 264], [30, 246], [40, 228]], 45);
  assert.equal(s.text(), '07:18');
  s.tick(0.1);
  const mid = Number(/rotateX\(([-\d.]+)deg\)/.exec(s.minute.querySelector('.wp-spin').style.transform)[1]) / 20;
  assert.ok(mid > 4 && mid < 18, '途中は、まだ回っている: ' + mid);
  s.tick(3);
  assert.equal(now(s.minute), 18);
  assert.deepEqual(s.changes, ['07:18']);
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
  assert.ok(s.buzz.length >= 17 && s.buzz.every((ms) => ms === 1), '行を越えるたびに 1 ミリ秒: ' + s.buzz.length);
});

test('押すだけ (動かさない): 指の下の行へ回る。真ん中の 1 行下を押すと 1 つ増える', () => {
  const s = timePicker('07:30');
  s.hour.getBoundingClientRect = () => ({ top: 100, height: 222 }); // 真ん中は y = 211
  s.drag(s.hour, 247, [], 80, 'mouse');
  s.tick(2);
  assert.equal(now(s.hour), 8);
  s.drag(s.hour, 211 - 66, [], 80, 'mouse'); // 2 行上
  s.tick(2);
  assert.equal(now(s.hour), 6);
  assert.deepEqual(s.changes, ['08:30', '06:30']);
  assert.deepEqual(s.buzz, []); // マウスでは振動しない
});

test('回り込まない列: 端より先へ引っ張っても、離すと端へ戻る', () => {
  const s = load();
  const host = s.document.getElementById('host');
  const picked = [];
  s.ctx.wheelPicker(host, { columns: [{ id: 'x', label: '種類', options: ['a', 'b', 'c'].map((v) => ({ value: v, label: v })) }], value: { x: 'b' }, onChange: (v) => picked.push(v.x) });
  const col = host.querySelector('.wp-col');
  s.send(col, 'pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientY: 100, timeStamp: 0 });
  s.send(col, 'pointermove', { pointerId: 1, clientY: 300, timeStamp: 20 }); // 下へ 200px = 5.6 行ぶん戻す (端より 4.6 行先)
  const p = Number(/rotateX\(([-\d.]+)deg\)/.exec(col.querySelector('.wp-spin').style.transform)[1]) / 20;
  assert.ok(p < 0 && p > -1.2, '端より先は、1.2 行までしか付いてこない: ' + p);
  s.send(col, 'pointerup', { pointerId: 1, clientY: 300, timeStamp: 30 });
  s.tick(2);
  assert.equal(col.getAttribute('aria-valuenow'), '0');
  assert.deepEqual(picked, ['a']);
});

test('「動きを減らす」設定: 離すと、滑らせずに近い行へ移る (払っても進まない)', () => {
  const s = timePicker('07:00', { reduce: true });
  s.drag(s.minute, 300, [[10, 282], [20, 264], [30, 246], [40, 228]], 45);
  assert.equal(now(s.minute), 2);
  assert.deepEqual(s.changes, ['07:02']);
  assert.equal(s.minute.querySelector('.wp-spin').style.transform, 'translateZ(-102.08px) rotateX(40.000deg)');
});

test('マウスのホイール: 回して、止まったら近い行へ寄せる (ページはスクロールさせない)', async () => {
  const s = timePicker('07:30');
  const e = s.send(s.hour, 'wheel', { deltaY: 90 }); // 90 ÷ 36 × 0.4 = 1 行
  assert.equal(e.defaultPrevented, true);
  s.send(s.hour, 'wheel', { deltaY: 100 }); // + 1.11 行
  assert.equal(s.text(), '09:30');
  await new Promise((r) => setTimeout(r, 180));
  s.tick(2);
  assert.equal(now(s.hour), 9);
  assert.deepEqual(s.changes, ['09:30']);
});

test('set(value): 外から合わせる (知らせない)。destroy のあとは、キーにも動きにも反応しない', () => {
  const s = timePicker('07:30');
  s.wp.set({ hour: '23', minute: '5' });
  assert.equal(s.text(), '23:05');
  assert.equal(s.hour.getAttribute('aria-valuetext'), '23 時');
  assert.equal(s.minute.getAttribute('aria-valuetext'), '5 分');
  assert.deepEqual(s.changes, []);
  s.wp.destroy();
  s.key(s.hour, 'ArrowUp');
  s.tick(0.1);
  assert.equal(s.text(), '23:05');
  assert.equal(s.ctx.SPRING_COMPS.size, 0);
});

// ---- 設定の時刻のボタン (settings/bg.js の timeInput・pickTime) ----
// bg.js は設定の画面の一部なので、時刻のボタンとシートの所だけ切り出して、シートの開け閉め (app.js) は偽物で確かめる
function timeButton(value, label) {
  const s = load();
  const src = asset('web/settings/bg.js').match(/\/\/ 時刻のボタンを作る[\s\S]*?(?=\/\/ 裏での確認の画面を描く)/);
  assert.ok(src, 'bg.js に timeInput・pickTime が見つからない');
  vm.runInContext(asset('js/core/base.js'), s.ctx, { filename: 'base.js' });
  const log = [];
  s.ctx.sheetShow = (sh, name, onClose) => { log.push(['show', name]); s.ctx.sheetClose = onClose; };
  s.ctx.closeConfirm = () => log.push(['hide']);
  vm.runInContext('const el = window.NH.el; const $ = (id) => document.getElementById(id);\n' + src[0] + '\nglobalThis.timeInput = timeInput;', s.ctx, { filename: 'bg.js' });
  const picked = [];
  const btn = s.ctx.timeInput(value, label, (v) => picked.push(v));
  s.document.body.appendChild(btn);
  const sheet = s.document.getElementById('confirm');
  const click = (target) => s.send(target, 'click');
  const buttons = () => [...sheet.querySelectorAll('button')];
  return { ...s, btn, sheet, log, picked, click, buttons };
}

test('時刻のボタン: 今の時刻を見せ、名前と時刻を読み上げる。押すと、見出し・時と分のドラム・「キャンセル」「決定」のシートが開く', () => {
  const s = timeButton('07:30', '確認しない時間帯の開始');
  assert.equal(s.btn.tagName, 'BUTTON');
  assert.equal(s.btn.getAttribute('type'), 'button');
  assert.equal(s.btn.textContent, '07:30');
  assert.equal(s.btn.getAttribute('aria-label'), '確認しない時間帯の開始 07:30');
  assert.equal(s.btn.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(s.btn.dataset.timeKey, '確認しない時間帯の開始');
  s.click(s.btn);
  assert.deepEqual(s.log, [['show', '確認しない時間帯の開始']]);
  assert.equal(s.sheet.querySelector('.wp-title').textContent, '確認しない時間帯の開始');
  const cols = [...s.sheet.querySelectorAll('.wp-col')];
  assert.deepEqual(cols.map((c) => c.getAttribute('aria-valuetext')), ['7 時', '30 分']);
  assert.deepEqual([...s.sheet.querySelectorAll('.wp-unit')].map((u) => u.textContent), ['時', '分']);
  assert.equal(s.sheet.querySelector('.wp').getAttribute('aria-label'), '確認しない時間帯の開始');
  assert.deepEqual(s.buttons().map((b) => b.textContent), ['キャンセル', '決定']);
});

test('時刻のボタン:「決定」で、変わった時刻を HH:MM で渡して閉じる。変えずに「決定」・「キャンセル」・外を押したときは、渡さない', () => {
  let s = timeButton('07:30', '時刻 1');
  s.click(s.btn);
  const [hour, minute] = [...s.sheet.querySelectorAll('.wp-col')];
  s.send(hour, 'keydown', { key: 'ArrowDown' });
  s.send(minute, 'keydown', { key: 'PageDown' });
  s.click(s.buttons()[1]);
  assert.deepEqual(s.picked, ['06:25']);
  assert.deepEqual(s.log[s.log.length - 1], ['hide']);

  s = timeButton('07:30', '時刻 1');
  s.click(s.btn);
  s.click(s.buttons()[1]); // 変えずに「決定」
  assert.deepEqual(s.picked, []);
  assert.deepEqual(s.log[s.log.length - 1], ['hide']);

  s = timeButton('07:30', '時刻 1');
  s.click(s.btn);
  s.send(s.sheet.querySelector('.wp-col'), 'keydown', { key: 'ArrowUp' });
  s.click(s.buttons()[0]); // 「キャンセル」
  assert.deepEqual(s.picked, []);
  assert.deepEqual(s.log[s.log.length - 1], ['hide']);

  s = timeButton('07:30', '時刻 1');
  s.click(s.btn);
  s.send(s.sheet.querySelector('.wp-col'), 'keydown', { key: 'ArrowUp' });
  s.ctx.sheetClose(); // 外を押した・Esc (app.js が、渡した閉じる処理を呼ぶ)
  assert.deepEqual(s.picked, []);
  assert.deepEqual(s.log[s.log.length - 1], ['hide']);
});

test('アプリ内ページに、OS の時刻の入力欄と選択欄 (type="time"・<select>) が残っていない', () => {
  const dir = fileURLToPath(new URL('../../main/assets/web/', import.meta.url));
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(js|html)$/.test(f));
  assert.ok(files.length > 20);
  for (const f of files) {
    const text = fs.readFileSync(dir + f, 'utf8');
    // JS は、要素を作る所だけを見る (説明のコメントに <select> と書いてあるのは構わない)
    assert.ok(!/type\s*=\s*["']time["']/.test(text) && !(f.endsWith('.html') && /<select[\s>]/.test(text)) &&!/el\('select'/.test(text) && !/createElement\('select'\)/.test(text), f + ' に、OS の入力欄が残っている');
  }
  // 設定は、ばねの計算 → 部品 の順に読み込む
  const html = asset('web/settings.html');
  const at = (name) => html.indexOf('<script src="' + name + '"></script>');
  assert.ok(at('spring.js') > -1 && at('spring.js') < at('wheel-picker.js') && at('spring.js') < at('spring-dropdown.js'));
  assert.ok(html.includes('href="wheel-picker.css"') && html.includes('href="spring-dropdown.css"'));
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
