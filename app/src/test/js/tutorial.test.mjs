// 使い方のスライド (web/tutorial/ の slides.js・scene.js・mocks.js) とヒントの文 (web/hints.js) の単体テスト。実行: node app/src/test/js/tutorial.test.mjs
// 動く見本は「動きを減らす」設定で動かす (手順を待たずにすぐ行う) ので、最後の様子を確かめられる。DOM は linkedom (無ければ飛ばす)。
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
const linkedom = findLinkedom();
if (!linkedom) {
  console.log('skip tutorial.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const web = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + rel, import.meta.url)), 'utf8');

// スライドの見本を動かす場を作る。settings = 保存された設定 (タブバーの見本が読む)
function setup(settings = {}) {
  const { document } = linkedom.parseHTML('<html><body></body></html>');
  const ctx = {
    document, console, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1, performance: { now: () => 0 },
    el: (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
    svgNode: () => document.createElement('svg'),
    NH: {
      load: () => ({ settings }),
      barOnSide: (p) => p === 'left' || p === 'right',
      barModeOf: (st) => ((st.barPos === 'left' || st.barPos === 'right') ? (st.barEdge ? 'edge' : 'always') : st.hideBarOnScroll ? 'scroll' : 'always'),
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['spring.js', 'tutorial/slides.js', 'tutorial/scene.js', 'tutorial/mocks.js']) vm.runInContext(web(f), ctx, { filename: f });
  vm.runInContext('this.TUTORIAL_SLIDES = TUTORIAL_SLIDES; this.TUT_MOCKS = TUT_MOCKS; this.tutScene = tutScene;', ctx);
  // 見本を 1 つ動かし、箱を返す
  const run = (name) => {
    const stage = document.createElement('div');
    document.body.appendChild(stage);
    const sc = ctx.tutScene(stage);
    ctx.TUT_MOCKS[name](sc);
    return { stage, sc };
  };
  return { ctx, run };
}

test('スライドの見本: どのスライドにも、ある見本の名前が付いている', () => {
  const { ctx } = setup();
  assert.ok(ctx.TUTORIAL_SLIDES.length >= 4 && ctx.TUTORIAL_SLIDES.length <= 7, '枚数は絞る');
  for (const s of ctx.TUTORIAL_SLIDES) {
    assert.equal(typeof ctx.TUT_MOCKS[s.mock], 'function', s.title + ': 見本 ' + s.mock + ' が無い');
    assert.ok(s.title && s.text, '見出しと文がある');
  }
  assert.equal(ctx.TUTORIAL_SLIDES.filter((s) => s.guide).length, 1, 'ガイドの入口は 1 枚だけ');
  assert.equal(ctx.TUTORIAL_SLIDES.filter((s) => s.choose === 'barMode').length, 1, 'タブバーを選ぶのは 1 枚だけ');
});

test('動きを減らす設定: 見本は手順をすぐ行い、最後の様子で止まる', () => {
  const { run } = setup();
  let { stage } = run('later');
  assert.equal(stage.querySelector('.tm-badge').textContent, '2', '「後で読む」を 2 つ足した数');
  assert.equal(stage.querySelectorAll('.tm-add.on').length, 2);
  ({ stage } = run('card'));
  assert.equal(stage.querySelector('.tm-menu').style.opacity, '1.000', 'メニューを開いたまま見せる');
  assert.equal(stage.querySelectorAll('.tm-menu-item').length, 3);
  ({ stage } = run('update'));
  assert.equal(stage.querySelector('.tm-tab.on .tm-num').textContent, '3', '「更新」タブの数が、並んだ作品の数になる');
  ({ stage } = run('guide'));
  assert.equal(stage.querySelector('.tm-gbadge').textContent, '4 / 4');
  ({ stage } = run('welcome'));
  assert.equal(stage.querySelectorAll('.tm-chip').length, 3);
  assert.ok([...stage.querySelectorAll('.tm-chip')].every((c) => c.style.transform === 'scale(1.000)'), 'タブが全部出ている');
});

test('タブバーの見本: 設定の場所と出し方に合わせる', () => {
  let { run } = setup({ barPos: 'left', barEdge: true });
  let { stage } = run('bar');
  assert.ok(stage.querySelector('.tm-phone').classList.contains('tm-pos-left'));
  assert.ok(stage.querySelector('.tm-handle'), '端から表示はハンドルを出す');
  assert.equal(stage.querySelector('.tm-tabbar').style.transform, 'translateX(0.0%)', '動きを減らす設定では、表示したタブバーを見せたままにする');
  ({ run } = setup({ hideBarOnScroll: true }));
  ({ stage } = run('bar'));
  assert.ok(stage.querySelector('.tm-phone').classList.contains('tm-pos-top'));
  assert.equal(stage.querySelector('.tm-handle'), null);
});

test('場面を止めたら、予約した手順は行わない', async () => {
  const { ctx } = setup();
  const sc = vm.runInContext('(() => { SPRING_REDUCE = false; return tutScene(document.createElement("div")); })()', ctx);
  let ran = 0;
  sc.at(5, () => ran++);
  sc.stop();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ran, 0);
});

// 数字と日本語の間は半角スペース (画面の文言の決まり)
const JA = '[ぁ-んァ-ヶー一-龠]';
const badSpacing = (s) => new RegExp('\\d' + JA + '|' + JA + '\\d').test(s);
test('文言の決まり: スライドとヒントの、数字と日本語の間に半角スペース', () => {
  const { ctx } = setup();
  for (const s of ctx.TUTORIAL_SLIDES) assert.ok(!badSpacing(s.title + s.text), s.title);
  const h = {};
  vm.runInContext(web('hints.js') + '\nthis.HINTS = HINTS;', vm.createContext(h));
  assert.ok(Object.keys(h.HINTS).length >= 9);
  for (const [id, t] of Object.entries(h.HINTS)) {
    assert.ok(!badSpacing(t), id);
    assert.ok(!/\(設定 →/.test(t), id + ': 設定の場所は「設定の「…」」と書く');
    assert.ok(!/目印/.test(t), id + ': 「目印」ではなく「ハンドル」');
  }
});
