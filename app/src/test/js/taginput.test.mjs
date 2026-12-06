// web/list/taginput.js (作品のシートのタグの入力欄) の単体テスト。実行: node app/src/test/js/taginput.test.mjs
// DOM は linkedom (無ければ飛ばす。ui-list.test.mjs と同じ)。バネのループ (spring.js) は動かさず、登録された動きの数だけを見る。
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
  console.log('skip taginput.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}
const web = (rel) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + rel, import.meta.url)), 'utf8');

// spring.js と taginput.js を読み込む。requestAnimationFrame は呼ばれても進めない (登録だけを見る)
function setup() {
  const { document } = linkedom.parseHTML('<html><body></body></html>');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const NH = { tagsOf: (x) => String(x.tag || '').split(/[\s,、，]+/).filter(Boolean) };
  const ctx = { document, el, NH, console, setTimeout, clearTimeout, matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 1, performance: { now: () => 0 } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(web('spring.js'), ctx, { filename: 'spring.js' });
  vm.runInContext(web('list/taginput.js'), ctx, { filename: 'list/taginput.js' });
  return ctx;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('タグを何度足し外ししても、1 つの欄の動きは 1 つだけ登録する (重なると、チップが何倍も速く動く)', () => {
  const ctx = setup();
  const t = ctx.tagInput(['a', 'b', 'c'], null);
  t.toggle('d'); t.toggle('e'); t.toggle('a');
  assert.equal(ctx.SPRING_COMPS.size, 1);
  ctx.tagInput(['x'], null); // 別の欄は別の動き
  assert.equal(ctx.SPRING_COMPS.size, 2);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
