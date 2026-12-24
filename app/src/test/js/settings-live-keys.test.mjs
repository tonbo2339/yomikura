// 設定画面 (web/settings/state.js) の書き戻しの単体テスト。実行: node app/src/test/js/settings-live-keys.test.mjs
// 設定画面は、開いたときの設定を S に持ち、変えるたび丸ごと書き戻す。開いている間に画面の外から変わる項目 (LIVE_KEYS) を、古い S で上書きしないことを見る。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readJs, runGroup } from './scripts.mjs';

const STATE = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/settings/state.js', import.meta.url)), 'utf8');

// 保存データが settings の状態で、設定画面を開く。戻り値: run(式) = 画面の中で動かす、saved() = いまの保存データの設定
function openSettings(settings) {
  const s = { raw: JSON.stringify({ readLater: [], settings }), v: 0 };
  const ctx = {
    __nhT: 'tok',
    NHStore: { get: () => s.raw, set: (j) => { s.raw = j; s.v++; }, version: () => s.v, setIf: (j, v) => { if (v !== s.v) return false; s.raw = j; s.v++; return true; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/settings.html', hostname: 'yomikura.local', pathname: '/settings.html', search: '', hash: '', origin: 'https://yomikura.local' },
    document: { addEventListener: () => {}, hidden: false },
    addEventListener: () => {},
    paint: () => {}, snack: () => {}, // 画面の部品 (ここでは見ない)
    setTimeout, clearTimeout, URL, console,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  vm.runInContext(readJs('site/readbg.js'), ctx, { filename: 'site/readbg.js' }); // NH_TEXTLOOK
  vm.runInContext(STATE, ctx, { filename: 'settings/state.js' });
  return {
    run: (code) => vm.runInContext(code, ctx),
    saved: () => JSON.parse(s.raw).settings,
    // 画面の外 (リストの画面・アプリなど) が設定を書く
    writeOutside: (key, value) => {
      const d = JSON.parse(s.raw);
      if (value === undefined) delete d.settings[key]; else d.settings[key] = value;
      s.raw = JSON.stringify(d); s.v++;
    },
  };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('開いている間に外から変わったリストの並べ替え (listSort) は、別の設定を変えても残る', () => {
  const page = openSettings({ theme: 'auto', listSort: 'manual' });
  page.writeOutside('listSort', 'title');
  page.run("S.theme = 'dark'; commit();");
  assert.equal(page.saved().theme, 'dark');
  assert.equal(page.saved().listSort, 'title');
});

test('開いている間に、はじめて並べ替えが選ばれたときも残る', () => {
  const page = openSettings({ theme: 'auto' });
  page.writeOutside('listSort', 'site');
  page.run("S.theme = 'dark'; commit();");
  assert.equal(page.saved().listSort, 'site');
});

test('外から何も変わらなければ、並べ替えは前のまま (設定を変えただけで消えない)', () => {
  const page = openSettings({ theme: 'auto', listSort: 'unread' });
  page.run("S.theme = 'dark'; commit();");
  assert.equal(page.saved().listSort, 'unread');
});

test('LIVE_KEYS のどの項目も、開いている間に外から変わった値が残り、消えたものは戻らない', () => {
  const keys = openSettings({}).run('LIVE_KEYS.slice()');
  assert.ok(keys.length > 0);
  for (const k of keys) {
    const page = openSettings({ theme: 'auto', [k]: 'old' });
    page.writeOutside(k, 'new');
    page.run("S.theme = 'dark'; commit();");
    assert.equal(page.saved()[k], 'new', k);
    page.writeOutside(k, undefined);
    page.run("S.theme = 'light'; commit();");
    assert.equal(k in page.saved(), false, k);
  }
});

test('画面で変えた項目は、画面の値で書く (外の値に負けない)', () => {
  const page = openSettings({ theme: 'auto', size: 100 });
  page.writeOutside('size', 120);
  page.run('S.size = 90; commit();');
  assert.equal(page.saved().size, 90);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
