// 保存データの形の表 (store.js の NH.DATA_SHAPE) と、同じファイルの冒頭の「データ形式」の説明が、食い違っていないかを確かめる。
// 実行: node app/src/test/js/store-shape.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const text = fs.readFileSync(path.join(SRC, 'main/assets/js/core/store.js'), 'utf8');
const header = text.slice(0, text.indexOf('NH.DAY_MS')); // 「データ形式」の説明 (表より前)
const table = text.match(/NH\.DATA_SHAPE = \{([\s\S]*?)\n  \};/)[1];
const shape = Object.fromEntries([...table.matchAll(/(\w+): '(object|array)'/g)].map((m) => [m[1], m[2]]));

let failed = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); } };

t('表を読めている (正規表現が外れていない)', () => assert.ok(Object.keys(shape).length >= 11, Object.keys(shape).join(',')));
// 表にある項目は、説明にも書いてある (説明が古くならない)。settings 以外は「  項目:」「項目,」「項目:」のどこかに出る
for (const k of Object.keys(shape)) t(`説明に書いてある: ${k}`, () => assert.ok(new RegExp(`(^|[^A-Za-z])${k}([:,( ]|$)`, 'm').test(header), `${k} が「データ形式」にありません`));

console.log(failed ? `${failed} 件失敗` : `${Object.keys(shape).length} 項目、すべて説明あり`);
process.exit(failed ? 1 : 0);
