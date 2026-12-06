// 設定の既定値は、JS (web/settings/state.js の DEFAULTS) と Kotlin (data/AppSettings.kt の optX("キー", 既定値)) の両方にある。
// 両方に出てくる項目で、既定値が食い違っていないかを確かめる (片方だけ直して、画面の表示と実際の動作がずれるのを防ぐ)。
// 実行: node app/src/test/js/settings-defaults-sync.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');

// JS: DEFAULTS の { キー: 値 } のうち、文字・数・真偽のもの
const body = read('main/assets/web/settings/state.js').match(/const DEFAULTS = \{([^\n]*)\};/)[1];
const js = {};
for (const m of body.matchAll(/(\w+): ('([^']*)'|true|false|-?\d+(?:\.\d+)?)/g)) {
  js[m[1]] = m[3] !== undefined ? m[3] : m[2] === 'true' ? true : m[2] === 'false' ? false : Number(m[2]);
}

// Kotlin: optString("キー", "既定") / optBoolean("キー", 既定) / optInt("キー", 既定)。定数 (AUTO_DEFAULT_HOURS) は数に置き換える
const kt = read('main/java/com/tonbo2339/yomikura/data/AppSettings.kt');
const consts = Object.fromEntries([...kt.matchAll(/const val (\w+) = (\d+)/g)].map((m) => [m[1], Number(m[2])]));
const ktDefaults = {};
for (const m of kt.matchAll(/opt(String|Boolean|Int)\("(\w+)", ("[^"]*"|true|false|\w+)\)/g)) {
  const raw = m[3];
  ktDefaults[m[2]] = raw.startsWith('"') ? raw.slice(1, -1) : raw === 'true' ? true : raw === 'false' ? false : (consts[raw] ?? raw);
}

const shared = Object.keys(js).filter((k) => k in ktDefaults);
let failed = 0;
const check = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); } };

check('両方に既定値がある項目が 1 つ以上ある (正規表現が外れていない)', () => assert.ok(shared.length >= 4, shared.join(',')));
for (const k of shared) check(`既定値が同じ: ${k}`, () => assert.equal(js[k], ktDefaults[k]));

console.log(failed ? `${failed} 件失敗` : `共通 ${shared.length} 項目、すべて一致`);
process.exit(failed ? 1 : 0);
