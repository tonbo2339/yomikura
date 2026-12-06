// 使い方のスライドの、動く見本 (画面の小さな模型)。スライドの mock の名前 → 作る関数 (sc = tutScene の場面)。
// 文字は、実際の画面の名前に合わせる (ボタン・メニューの名前を変えたら、ここも直す)。見本は飾りなので、読み上げには出さない (tutorial.html で aria-hidden)。
// 動きの値: 指の移動 170/21・押す 420/22 (scene.js)、出てくる 300/14 (跳ねる)、メニュー 300/23、数の弾み 420/14。

// 見本に使う部品: タブバーの本のマーク (数のバッジつき)
function tmBook() {
  const box = el('span', 'tm-ico');
  box.appendChild(svgNode('book'));
  const badge = el('span', 'tm-badge', '0');
  box.appendChild(badge);
  return { box, badge };
}
// サイトのタブ (色の点と名前)。short を渡すと、見本の文字を一番小さくしても収まらないとき (tutFit が .tm-tight を付ける) に、短い名前へ切り替える
function tmChip(site, label, short) {
  const c = el('span', 'tm-chip');
  const dot = el('i', 'tm-dot'); dot.style.background = 'var(--' + site + ')';
  if (short) c.append(dot, el('span', 'tm-full', label), el('span', 'tm-short', short));
  else c.append(dot, document.createTextNode(label));
  return c;
}
const TM_SITES = [['narou', 'なろう'], ['hameln', 'ハーメルン'], ['kakuyomu', 'カクヨム']];
// 本文の代わりの灰色の線 (幅を % で)
function tmLines(widths) {
  const box = el('div', 'tm-lines');
  widths.forEach((w) => { const i = el('i', 'tm-line'); i.style.width = w + '%'; box.appendChild(i); });
  return box;
}
// 数のバッジを n にして、弾ませる
function tmBump(sc, badge, s, n) {
  badge.textContent = String(n);
  const paint = (v) => { badge.style.transform = 'scale(' + v.toFixed(3) + ')'; };
  sc.put(s, 1.5, paint);
  sc.move(s, 1, paint);
}
// 要素の大きさ (scale) を動かす描き方
const tmScale = (node) => (v) => { node.style.transform = 'scale(' + Math.max(0, v).toFixed(3) + ')'; };

const TUT_MOCKS = {
  // 1 枚目: 3 つのサイトのタブが、タブバーに弾んで並ぶ
  welcome(sc) {
    const bar = el('div', 'tm-bar');
    const book = tmBook(); book.badge.hidden = true;
    const chips = TM_SITES.map(([k, label]) => tmChip(k, label, label.slice(0, 1)));
    bar.append(book.box, ...chips);
    sc.stage.append(bar, tmLines([92, 78, 86, 64, 80]));
    const springs = chips.map(() => spring(0, 300, 14));
    const play = () => {
      chips.forEach((c, i) => sc.put(springs[i], 0, tmScale(c)));
      chips.forEach((c, i) => sc.at(250 + i * 160, () => sc.move(springs[i], 1, tmScale(c))));
      sc.loop(3600, play);
    };
    play();
  },

  // 2 枚目: ランキングの「＋ 後で読む」を押すと「追加済み」になり、本のマークの数が増える
  later(sc) {
    const bar = el('div', 'tm-bar');
    const book = tmBook();
    bar.append(book.box, tmChip('narou', 'なろう'));
    const rows = [1, 2].map((n) => {
      const row = el('div', 'tm-row');
      const btn = el('span', 'tm-add', '＋ 後で読む');
      row.append(el('b', 'tm-rank', String(n)), tmLines(n === 1 ? [88, 56] : [74, 48]), btn);
      return { row, btn };
    });
    sc.stage.append(bar, ...rows.map((r) => r.row));
    const finger = tutFinger(sc), bs = spring(1, 420, 14);
    const play = () => {
      rows.forEach((r) => { r.btn.textContent = '＋ 後で読む'; r.btn.classList.remove('on'); });
      book.badge.textContent = '0';
      finger.place({ x: sc.stage.clientWidth * 0.55, y: sc.stage.clientHeight + 20 });
      finger.show();
      rows.forEach((r, i) => {
        const t = 400 + i * 1100;
        sc.at(t, () => finger.go(sc.point(r.btn)));
        sc.at(t + 550, () => { finger.tap(); r.btn.textContent = '✓ リストに追加済み'; r.btn.classList.add('on'); tmBump(sc, book.badge, bs, i + 1); });
      });
      sc.at(2900, () => finger.hide());
      sc.loop(4600, play);
    };
    play();
  },

  // 3 枚目: カードを押すと続きから開き、「⋯」から目次などを選べる
  card(sc) {
    const card = el('div', 'tm-card');
    const head = el('div', 'tm-card-head');
    const site = el('span', 'tm-site'); const dot = el('i', 'tm-dot'); dot.style.background = 'var(--narou)';
    site.append(dot, document.createTextNode('なろう'));
    const more = el('span', 'tm-more', '⋯');
    head.append(site, more);
    const prog = el('div', 'tm-prog'); const fill = el('i'); prog.appendChild(fill);
    card.append(head, tmLines([90, 62]), el('div', 'tm-count', '12 / 40 話'), prog);
    const toast = el('div', 'tm-toast', '13 話から開きます');
    const menu = el('div', 'tm-menu');
    const items = ['目次', '1 話から読む', 'オフラインに保存'].map((t) => el('div', 'tm-menu-item', t));
    menu.append(...items);
    sc.stage.append(card, toast, menu);
    const finger = tutFinger(sc);
    const press = spring(1, 420, 22), ts = spring(0, 300, 23), ms = spring(0, 300, 23);
    const paintToast = (v) => { toast.style.opacity = Math.min(1, Math.max(0, v)).toFixed(3); toast.style.transform = 'translate(-50%,' + ((1 - v) * 10).toFixed(1) + 'px)'; };
    const paintMenu = (v) => {
      menu.style.transform = 'scale(' + Math.max(0, 0.6 + 0.4 * v).toFixed(3) + ')';
      menu.style.opacity = Math.min(1, Math.max(0, v)).toFixed(3);
    };
    const play = () => {
      sc.put(ts, 0, paintToast); sc.put(ms, 0, paintMenu); sc.put(press, 1, tmScale(card));
      finger.place({ x: sc.stage.clientWidth * 0.4, y: sc.stage.clientHeight + 20 });
      finger.show();
      sc.at(350, () => { const p = sc.point(card); finger.go({ x: p.x - 40, y: p.y + 10 }); });
      sc.at(950, () => { finger.tap(); sc.move(press, 0.95, tmScale(card)); sc.at(130, () => sc.move(press, 1, tmScale(card))); sc.move(ts, 1, paintToast); });
      sc.at(2100, () => { sc.move(ts, 0, paintToast); finger.go(sc.point(more)); });
      sc.at(2700, () => {
        finger.tap(); sc.move(ms, 1, paintMenu);
        items.forEach((it, i) => { it.style.opacity = '0'; sc.at(50 + i * 45, () => { it.style.opacity = ''; }); });
      });
      sc.at(3300, () => finger.hide());
      if (!sc.reduce) sc.at(5200, () => sc.move(ms, 0, paintMenu)); // 動きを減らす設定では、開いたメニューを見せたままにする
      sc.loop(6000, play);
    };
    play();
  },

  // 4 枚目: 「更新を確認」を押すと、新しい話のある作品が「更新」タブに並ぶ
  update(sc) {
    const top = el('div', 'tm-top');
    const tab = el('span', 'tm-tab on'); const badge = el('span', 'tm-badge in', '0');
    tab.append(document.createTextNode('更新'), badge);
    const btn = el('span', 'tm-btn'); const ico = svgNode('refresh'); btn.append(ico, document.createTextNode('更新を確認'));
    top.append(tab, el('span', 'tm-tab tm-wide', '後で読む'), btn); // tm-wide: 収まらないときは省く
    const rows = TM_SITES.map(([k]) => {
      const row = el('div', 'tm-urow');
      const dot = el('i', 'tm-dot'); dot.style.background = 'var(--' + k + ')';
      row.append(dot, tmLines([70]), el('span', 'tm-new', '新しい話'));
      return row;
    });
    sc.stage.append(top, ...rows);
    const finger = tutFinger(sc);
    const spin = spring(0, 120, 16), bs = spring(1, 420, 14);
    const rs = rows.map(() => spring(0, 300, 14));
    const paintSpin = (v) => { ico.style.transform = 'rotate(' + v.toFixed(1) + 'deg)'; };
    const paintRow = (row) => (v) => { row.style.opacity = Math.min(1, Math.max(0, v)).toFixed(3); row.style.transform = 'translateY(' + ((1 - v) * 14).toFixed(1) + 'px)'; };
    const play = () => {
      badge.textContent = '0';
      sc.put(spin, 0, paintSpin);
      rows.forEach((r, i) => sc.put(rs[i], 0, paintRow(r)));
      finger.place({ x: sc.stage.clientWidth * 0.7, y: sc.stage.clientHeight + 20 });
      finger.show();
      sc.at(350, () => finger.go(sc.point(btn)));
      sc.at(950, () => { finger.tap(); sc.move(spin, 360, paintSpin); });
      sc.at(1300, () => finger.hide());
      rows.forEach((r, i) => sc.at(1500 + i * 180, () => { sc.move(rs[i], 1, paintRow(r)); tmBump(sc, badge, bs, i + 1); }));
      sc.loop(4800, play);
    };
    play();
  },

  // 5 枚目: 選んだタブバーの出し方を、その場で動かして見せる (選び直すと、tutorial.html が場面を作り直す)
  bar(sc) {
    const st = NH.load().settings || {};
    const pos = NH.barOnSide(st.barPos) ? st.barPos : 'top';
    const mode = NH.barModeOf(st);
    const frame = el('div', 'tm-phone tm-pos-' + pos);
    const bar = el('div', 'tm-tabbar');
    const book = tmBook(); book.badge.hidden = true;
    bar.append(book.box, ...TM_SITES.map(([k, label]) => (pos === 'top' ? tmChip(k, label, label.slice(0, 1)) : tmChip(k, label.slice(0, 1)))));
    const view = el('div', 'tm-view');
    const content = tmLines([90, 84, 70, 88, 76, 92, 64, 86, 80, 72, 90, 68]);
    view.appendChild(content);
    frame.append(view, bar);
    sc.stage.appendChild(frame);
    const scroll = spring(0, 170, 21), shown = spring(1, 300, 23);
    const paintScroll = (v) => { content.style.transform = 'translateY(' + (-v).toFixed(1) + 'px)'; };
    const paintBar = (v) => {
      const off = (1 - v) * 100;
      bar.style.transform = pos === 'top' ? 'translateY(' + (-off).toFixed(1) + '%)' : 'translateX(' + (pos === 'left' ? -off : off).toFixed(1) + '%)';
    };
    if (mode === 'edge') {
      const handle = el('i', 'tm-handle' + (st.barHidden === 'button' ? ' tm-handle-btn' : '')); // 設定のハンドルの種類 (細い棒・小さなボタン) に合わせる
      frame.appendChild(handle);
      const finger = tutFinger(sc);
      const play = () => {
        sc.put(shown, 0, paintBar); sc.put(scroll, 0, paintScroll);
        const r = frame.getBoundingClientRect(), a = sc.stage.getBoundingClientRect();
        const edgeX = pos === 'left' ? r.left - a.left + 6 : r.right - a.left - 6;
        const midY = r.top - a.top + r.height / 2;
        finger.place({ x: edgeX, y: midY });
        sc.at(400, () => finger.show());
        sc.at(800, () => { finger.go({ x: edgeX + (pos === 'left' ? 70 : -70), y: midY }); sc.move(shown, 1, paintBar); });
        sc.at(1500, () => finger.hide());
        if (sc.reduce) return; // 動きを減らす設定では、表示したタブバーを見せたままにする
        sc.at(2800, () => { finger.place({ x: r.left - a.left + r.width / 2, y: midY + 20 }); finger.show(); });
        sc.at(3200, () => { finger.tap(); sc.move(shown, 0, paintBar); });
        sc.at(3600, () => finger.hide());
        sc.loop(5000, play);
      };
      play();
      return;
    }
    const hides = mode === 'scroll';
    const play = () => {
      sc.put(scroll, 0, paintScroll); sc.put(shown, 1, paintBar);
      sc.at(600, () => { sc.move(scroll, 60, paintScroll); if (hides) sc.move(shown, 0, paintBar); });
      sc.at(2200, () => { sc.move(scroll, 0, paintScroll); if (hides) sc.move(shown, 1, paintBar); });
      sc.loop(3800, play);
    };
    play();
  },

  // 6 枚目: 画面の下の案内が、手順の番号を進めていく
  guide(sc) {
    const steps = ['ランキングを開く', '「＋ 後で読む」を 2 つ押す', 'リストを開く', '作品を開く'];
    sc.stage.appendChild(tmLines([88, 72, 84, 60, 78]));
    const gbar = el('div', 'tm-guide');
    const badge = el('span', 'tm-gbadge'), text = el('span', 'tm-gtext');
    gbar.append(badge, text, el('span', 'tm-gstop', 'やめる'));
    sc.stage.appendChild(gbar);
    const bs = spring(1, 420, 14), tx = spring(1, 300, 23);
    const paintText = (v) => { text.style.opacity = Math.min(1, Math.max(0, v)).toFixed(3); text.style.transform = 'translateY(' + ((1 - v) * 8).toFixed(1) + 'px)'; };
    const show = (i) => {
      badge.textContent = (i + 1) + ' / ' + steps.length;
      sc.put(bs, 1.35, tmScale(badge)); sc.move(bs, 1, tmScale(badge));
      text.textContent = steps[i];
      sc.put(tx, 0, paintText); sc.move(tx, 1, paintText);
    };
    const play = () => {
      steps.forEach((_, i) => sc.at(i * 1200, () => show(i)));
      sc.loop(steps.length * 1200 + 900, play);
    };
    play();
  },
};
