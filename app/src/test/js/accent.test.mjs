// アプリの色 (web/accent.js) の単体テスト。実行: node app/src/test/js/accent.test.mjs
// 確かめること: 緑は何も上書きしない・知らない名前は緑・各色で、塗りの上の文字と、本文の色の文字が、ライト・ダークとも 4.5:1 以上
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/accent.js', import.meta.url)), 'utf8');
function load(dark) {
  const props = new Map(), dataset = {};
  const documentElement = { dataset, style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } };
  const ctx = vm.createContext({
    document: { documentElement }, NH: { load: () => ({ settings: {} }) },
    matchMedia: () => ({ matches: dark, addEventListener() {} }),
  });
  vm.runInContext(src + '\nthis.__a = { ACCENTS, applyAccent, accentOf };', ctx);
  return { props, dataset, ...ctx.__a };
}

// 色の文字 → 相対輝度。#rgb・#rrggbb・oklch(l c h) だけ読む
function lum(c) {
  let rgb;
  if (c[0] === '#') { const h = c.length === 4 ? c.slice(1).replace(/./g, (x) => x + x) : c.slice(1); rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); }
  else {
    const [L, C, H] = c.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/).slice(1).map(Number), hr = H * Math.PI / 180;
    const a = C * Math.cos(hr), b = C * Math.sin(hr);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    rgb = lin.map((x) => { const v = Math.min(1, Math.max(0, x)); return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055; });
  }
  const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

let n = 0;
for (const dark of [false, true]) {
  const t = load(dark);
  t.applyAccent('green');
  assert.equal(t.props.size, 0, '緑は何も上書きしない');
  t.applyAccent('nonexistent');
  assert.equal(t.dataset.accent, 'green', '知らない名前は緑');
  assert.equal(t.props.size, 0);
  for (const a of t.ACCENTS.filter((x) => x.p || x.mono)) {
    const v = t.applyAccent(a.key);
    assert.equal(t.dataset.accent, a.key);
    const bg = dark ? '#1f1f23' : '#ffffff'; // 面の色
    const r1 = ratio(v['--on-accent'], v['--accent-fill']);
    const r2 = ratio(v['--accent-text'], bg);
    const tonal = v['--tonal'].startsWith('var') ? bg : v['--tonal'];
    const r3 = ratio(v['--on-tonal'].startsWith('var') ? (dark ? '#e6e6ea' : '#000000') : v['--on-tonal'], tonal);
    for (const [name, r] of [['塗りの上の文字', r1], ['色の文字', r2], ['カードの文字', r3]]) assert.ok(r >= 4.5, `${a.key} ${dark ? 'ダーク' : 'ライト'} ${name} ${r.toFixed(2)}:1`);
    // 切り替えると前の色が残らない
    t.applyAccent('green'); assert.equal(t.props.size, 0, '緑に戻すと上書きが消える');
    n++;
  }
}
console.log('accent.test.mjs OK (' + n + ' 通り)');
