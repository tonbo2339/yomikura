// アプリ内ページ共通: アプリの色 (settings.accent)。<html> の style に色の変数を上書きする。
// 緑 (既定) は何も上書きしない (app.css・card-view.css の値のまま)。ほかの色は、色相ごとにライト・ダークの値を OKLCH で決める。
// 塗りの上の文字は 4.5:1 以上になるように作ってある。ページの読み込み時と、設定で変えたときに applyAccent を呼ぶ。
// 色の選び分けは、CSS の light-dark() に頼らず、OS の設定 (prefers-color-scheme) を見て自分で選ぶ。
const g = (h, lf, lc, tl, tc, df = [0.80, 0.17], on = [0.22, 0.05]) => ({ h, light: { fill: [lf, lc], text: [tl, tc], on: '#fff' }, dark: { fill: df, text: df, on } });
// key: 設定に保存する名前。name: 画面の読み上げ用 (丸の aria-label)
const ACCENTS = [
  { key: 'green', name: '緑', swatch: '#157a42' },
  { key: 'blue', name: '青', p: g(255, 0.50, 0.17, 0.46, 0.16, [0.80, 0.12]) },
  { key: 'cyan', name: '水色', p: g(205, 0.50, 0.10, 0.46, 0.09, [0.82, 0.12], [0.22, 0.04]) },
  { key: 'purple', name: '紫', p: g(300, 0.48, 0.18, 0.45, 0.17, [0.78, 0.13], [0.22, 0.06]) },
  { key: 'pink', name: 'ピンク', p: g(350, 0.52, 0.19, 0.48, 0.18, [0.80, 0.13], [0.22, 0.06]) },
  { key: 'red', name: '赤', p: g(27, 0.50, 0.19, 0.47, 0.18, [0.78, 0.14], [0.22, 0.06]) },
  { key: 'orange', name: 'オレンジ', p: g(55, 0.52, 0.14, 0.47, 0.12, [0.82, 0.15], [0.22, 0.05]) },
  { key: 'yellow', name: '黄', p: { lift: 0, h: 95, light: { fill: [0.84, 0.17], text: [0.45, 0.10], on: 'oklch(0.25 0.05 95)' }, dark: { fill: [0.88, 0.16], text: [0.88, 0.16], on: [0.22, 0.05] } } },
  { key: 'mono', name: 'モノクロ', mono: true, swatch: '#000' },
];
const accentOf = (key) => ACCENTS.find((a) => a.key === key) || ACCENTS[0];
const ACCENT_VARS = ['--accent', '--accent-text', '--accent-fill', '--accent-strong', '--accent-soft', '--on-accent', '--switch-on', '--tonal', '--on-tonal', '--tonal-edge', '--hero1', '--hero2', '--hero3', '--hero-shadow', '--hero-on'];
const accentDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const oklch = (v, h, a) => `oklch(${v[0]} ${v[1]} ${h}${a ? ' / ' + a : ''})`;

// <html> に色を入れる (知らない名前は緑)。入れた色の一覧 (変数名 → 値) を返す (テスト・見本用)
function applyAccent(key) {
  const a = accentOf(key), root = document.documentElement, dark = accentDark(), out = {};
  const set = (k, v) => { out[k] = v; root.style.setProperty(k, v); };
  ACCENT_VARS.forEach((k) => root.style.removeProperty(k));
  root.dataset.accent = a.key;
  if (a.mono) { // ライトは黒・ダークは白。カードの地も無地 (面の色)
    set('--accent', dark ? '#f2f2f2' : '#2b2b2e'); set('--accent-text', dark ? '#ffffff' : '#000000'); set('--accent-fill', dark ? '#ffffff' : '#000000');
    set('--accent-strong', dark ? '#ffffff' : '#000000'); set('--switch-on', dark ? '#d8d8dc' : '#3a3a3e');
    set('--accent-soft', dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.08)'); set('--on-accent', dark ? '#000000' : '#ffffff');
    set('--tonal', 'var(--surface)'); set('--on-tonal', 'var(--fg)'); set('--tonal-edge', 'var(--line)');
    set('--hero1', dark ? '#5a5a60' : '#6b6b70'); set('--hero2', dark ? '#3d3d41' : '#48484c'); set('--hero3', dark ? '#262628' : '#2c2c2e');
    set('--hero-shadow', 'rgba(0,0,0,.3)'); set('--hero-on', '#1b1b1e');
  } else if (a.p) {
    const { h, light: L, dark: D } = a.p, lift = a.p.lift ?? 0.12, ld = (l, d) => (dark ? d : l);
    set('--accent', ld(oklch([L.fill[0] + lift, L.fill[1]], h), oklch(D.fill, h)));
    set('--accent-text', ld(oklch(L.text, h), oklch(D.text, h)));
    set('--accent-fill', ld(oklch(L.fill, h), oklch(D.fill, h)));
    set('--accent-strong', ld(oklch(L.fill, h), oklch(D.fill, h)));
    set('--accent-soft', ld(oklch([L.fill[0] + lift, L.fill[1]], h, 0.12), oklch(D.fill, h, 0.16)));
    set('--on-accent', ld(L.on, oklch(D.on, h)));
    set('--switch-on', ld(oklch([L.fill[0] + lift, L.fill[1]], h), oklch(D.fill, h)));
    set('--tonal', ld(oklch([0.972, 0.019], h), oklch([0.26, 0.026], h))); // ライトはほぼ白、ダークは面より少し色の付いた暗色
    set('--tonal-edge', ld(oklch([0.86, 0.03], h), oklch([0.40, 0.03], h)));
    set('--on-tonal', ld(oklch([0.20, 0.05], h), oklch([0.94, 0.01], h)));
    set('--hero1', oklch([0.70, Math.min(L.fill[1], 0.15)], h));
    set('--hero2', oklch([0.52, Math.min(L.fill[1], 0.13)], h));
    set('--hero3', oklch([0.40, Math.min(L.fill[1], 0.10)], h));
    set('--hero-shadow', oklch([0.52, Math.min(L.fill[1], 0.13)], h, 0.32));
    set('--hero-on', oklch([0.30, 0.07], h));
  }
  return out;
}
// 設定の値で最初に描く。OS のライト・ダークが切り替わったときも描き直す
const applySavedAccent = () => applyAccent((NH.load().settings || {}).accent);
applySavedAccent();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySavedAccent);
