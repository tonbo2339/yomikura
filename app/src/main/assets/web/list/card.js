// list.html: 作品のカード
// ---- カード ----
// 作品 1 つのカードを作る。選択モード・読む順の矢印もここで付ける (☆・⋯ のボタンを含む中身は card-view.js)
function card(d, it, visible) {
  const c = el('div', 'card item');
  const picking = selecting(); // 選択モードでは、押すと開かず選ぶ (select.js)
  asButton(c, () => { if (picking) toggleSel(it.key); else if (!NHGesture.justUsed()) openWork(d, it, visible); }); // スワイプ・持ち上げて離したときは開かない (gesture.js) (キーボードでも Enter / Space で開く)
  const manual = sortMode(d) === 'manual';
  enableDrag(c, it, visible, manual && !picking, swipeOn(d) && !picking, !manual && !picking);
  if (picking) {
    c.dataset.key = it.key; c.setAttribute('role', 'checkbox');
    const box = el('span', 'selbox'); box.innerHTML = svg('check');
    c.appendChild(box);
  }

  // カードの中身は card-view.js (設定で選んだ見た目 A〜E)。カードを押すと続きから開く (目次・1 話から読むは ⋯ のメニュー)
  const style = cardStyleOf((d.settings || {}).listCard);
  c.classList.add('cs-' + style);
  const work = { site: it.site, id: it.id, url: it.url };
  c.append(...cardParts(style, {
    site: it.site, siteName: NH.siteLabel(it), status: it.status, statusName: STATUS_NAME[it.status] || '', tags: NH.tagsOf(it),
    title: NH.titleOf(it), memo: it.memo || '', view: stateView(NH.readState(d, it)), saved: isSaved(it.key), // saved = オフライン保存済みのアイコン (list/saved.js)
    fav: NH.favOn(d) ? NH.isFav(d, work) : undefined, onFav: (btn) => favToggle(work, it.title, it.status, btn),
    onMore: () => openSheet(it.key), moreKey: it.key, // moreKey = シートを閉じたあと、描き直したこのボタンへフォーカスを戻す目印
  }));

  // 読む順番の上下 (設定でオフにできる)。手で並べているときだけ出し、表示中の並びの端では押せないよう無効にする
  if (arrowsOn(d) && manual && visible.length > 1) {
    const i = visible.indexOf(it);
    const mv = el('div', 'move');
    const up = iconBtn('up', '上へ', () => move(it.key, -1, visible));
    const down = iconBtn('down', '下へ', () => move(it.key, 1, visible));
    up.disabled = i === 0; down.disabled = i === visible.length - 1;
    up.dataset.move = 'up'; down.dataset.move = 'down'; up.dataset.key = down.dataset.key = it.key; // 動かしたあと、同じボタンへフォーカスを戻す
    mv.append(up, down);
    c.classList.add('has-move');
    c.appendChild(mv);
  }
  return c;
}

// 作品がないときなどの空の画面 (アイコン・見出し・説明・任意のボタン) を作る
function emptyState(icon, title, text, button) {
  const e = el('div', 'empty');
  const i = el('div', 'ico'); i.innerHTML = svg(icon);
  e.append(i, el('h2', '', title), el('p', '', text));
  if (button) e.appendChild(button);
  return e;
}

// 絞り込みのチップを fl に足す関数 (label, 選択中か, 押したとき, サイトの点の色) を返す
const chipAdder = (fl) => (label, on, fn, dot) => {
  const b = setPressed(el('button', 'chip' + (on ? ' on' : '')), on);
  if (dot) b.appendChild(el('span', 'dot ' + dot));
  b.appendChild(document.createTextNode(label)); b.onclick = fn; fl.appendChild(b);
};
