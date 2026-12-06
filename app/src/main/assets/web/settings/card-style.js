// settings.html: リストのカードの見た目の選択 (設定 → リスト)。見本は、リストと同じ部品 (card-view.js) で描く
// 見本の文字は、作品ではなく「どの部分か」を示す
const CARD_SAMPLE = {
  site: 'narou', siteName: 'サイト名', status: 'serial', statusName: '連載中', tags: ['タグ', 'タグ'],
  title: 'タイトル', memo: '自分のメモをここに表示', view: { main: '45 / 120 話', note: '読んでいる話の題', pct: 0.38 },
  fav: false, preview: true,
};
// 見本のカード 1 枚 (押せない)。D・E は一覧の面 (.cv-group) に入れて見せる
function cardSample(style) {
  const c = el('div', 'item cs-' + style);
  c.append(...cardParts(style, CARD_SAMPLE));
  if (!cardGrouped(style)) return c;
  const g = el('div', 'cv-group'); g.appendChild(c);
  return g;
}
// 見た目の一覧を描く (A〜E。選んでいる行に ✓)
function paintCardStyles() {
  const box = $('cardStyleList'); box.innerHTML = '';
  const cur = cardStyleOf(S.listCard);
  CARD_STYLES.forEach((k) => {
    const row = checkRow(k.toUpperCase(), k === cur, () => { S.listCard = k; commit(); });
    row.classList.add('cs-opt');
    row.setAttribute('aria-label', '見た目 ' + k.toUpperCase());
    const prev = el('div', 'cs-prev'); prev.setAttribute('aria-hidden', 'true');
    prev.appendChild(cardSample(k));
    row.appendChild(prev);
    box.appendChild(row);
  });
}
