// 設定「アプリの色」: 丸を並べて選ぶ。色の表と反映は web/accent.js (ACCENTS・applyAccent)
// モノクロの丸だけ、ライトは黒・ダークは白 (白い丸は縁で見えるようにする)
function accentSwatchColor(a) {
  if (a.mono) return accentDark() ? '#ffffff' : '#000000';
  return a.p ? oklch(a.p.light.fill, a.p.h) : a.swatch;
}
function paintAccentList() {
  const box = $('accentList'), cur = accentOf(S.accent).key;
  box.textContent = '';
  ACCENTS.forEach((a) => {
    const b = el('button', 'swc'); b.type = 'button';
    b.setAttribute('role', 'radio'); b.setAttribute('aria-label', a.name); b.setAttribute('aria-checked', String(a.key === cur));
    b.style.setProperty('--c', accentSwatchColor(a));
    b.onclick = () => { S.accent = a.key; applyAccent(a.key); commit(); };
    box.appendChild(b);
  });
}
