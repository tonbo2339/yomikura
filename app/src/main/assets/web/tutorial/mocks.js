// 使い方のスライドの、動く見本 (実際の画面を小さく切り取った絵)。スライドの mock の名前 → 作る関数 (sc = tutScene の場面)。
// 部品の形と文字は、実際の画面に合わせる (上のタブバー・リストの見出しとタブ・カード・「⋯」のシート・サイトの「＋ 後で読む」・ガイドの案内)。
// ボタン・メニューの名前を変えたら、ここも直す。作品名は架空。見本は飾りなので、読み上げには出さない (tutorial.html で aria-hidden)。
// 動きの値: 指の移動 170/21・押す 420/22 (scene.js)、出てくる 300/14 (跳ねる)、シート 260/24、数の弾み 420/14。

const TM_SITES = [['narou', 'なろう'], ['hameln', 'ハーメルン'], ['kakuyomu', 'カクヨム']];
const TM_WORKS = ['辺境の薬師は、今日も忙しい', '星降る図書館の司書見習い', '追放された錬金術師の小さな店', '魔導船ノクスの航海日誌'];
const TM_GEAR = 'M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.47.47 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.47.47 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.47.47 0 0 0-.12-.61l-2.01-1.58zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z';

const tmClamp = (v) => Math.min(1, Math.max(0, v));
// 要素の大きさ (scale) を動かす描き方
const tmScale = (node) => (v) => { node.style.transform = 'scale(' + Math.max(0, v).toFixed(3) + ')'; };
// 下から浮かんで出る描き方 (v = 0 で隠れ、1 で元の位置)
const tmRise = (node, dy = 12) => (v) => { node.style.opacity = tmClamp(v).toFixed(3); node.style.transform = 'translateY(' + ((1 - v) * dy).toFixed(1) + 'px)'; };
// アプリのアイコン (app.js の svgNode) を包んだ部品
function tmIcon(name, cls) { const s = el('span', cls || ''); s.appendChild(svgNode(name)); return s; }
// キャンバスの中での、部品の位置と大きさ (縮める前の px)。transform (弾む途中) は数えない
function tmPos(sc, node) {
  let x = 0, y = 0, n = node;
  while (n && n !== sc.stage) { x += n.offsetLeft || 0; y += n.offsetTop || 0; n = n.offsetParent; }
  return { x, y, w: node.offsetWidth || 0, h: node.offsetHeight || 0 };
}
// 数のバッジを n にして、弾ませる
function tmBump(sc, badge, s, n) {
  badge.textContent = String(n);
  const paint = (v) => { badge.style.transform = 'scale(' + v.toFixed(3) + ')'; };
  sc.put(s, 1.5, paint);
  sc.move(s, 1, paint);
}

// サイトのタブ (色の点と名前。背景はサイトの色を薄く混ぜる = 実際のタブバーと同じ)
function tmChip(site, label) {
  const c = el('span', 'tm-chip');
  c.style.setProperty('--site', 'var(--' + site + ')');
  c.append(el('i', 'tm-dot'), document.createTextNode(label));
  return c;
}
// 上のタブバー: サイトのタブ・本のマーク (数のバッジつき)・歯車
function tmAppBar() {
  const bar = el('div', 'tm-appbar');
  const chips = TM_SITES.map(([k, label]) => tmChip(k, label));
  const box = tmIcon('book', 'tm-ico');
  const badge = el('span', 'tm-badge', '0');
  box.appendChild(badge);
  const gear = el('span', 'tm-gear');
  gear.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + TM_GEAR + '"/></svg>';
  const end = el('span', 'tm-appbar-end');
  end.append(box, gear);
  bar.append(...chips, end);
  return { bar, chips, book: { box, badge } };
}
// リストの見出し: 「リスト」と「更新を確認」
function tmHead() {
  const head = el('div', 'tm-head');
  const btn = el('span', 'tm-btn');
  const ico = tmIcon('refresh', 'tm-spin');
  btn.append(ico, document.createTextNode('更新を確認'));
  head.append(el('span', 'tm-title', 'リスト'), btn);
  return { head, btn, ico };
}
// リストのタブ。on = 選んでいるタブ、nums = 数 (無いタブは数を出さない)
function tmTabs(on, nums) {
  const box = el('div', 'tm-tabs');
  const tabs = {};
  [['update', '更新'], ['later', '後で読む'], ['fav', 'お気に入り'], ['history', '履歴']].forEach(([k, label]) => {
    const t = el('span', 'tm-tab' + (k === on ? ' on' : ''), label);
    if (nums[k] != null) { t.num = el('span', 'tm-num', String(nums[k])); t.appendChild(t.num); }
    tabs[k] = t;
    box.appendChild(t);
  });
  return { box, tabs };
}
// リストのカード: サイト・連載の状態・「⋯」・作品名・読んだところ
function tmCard(title, site, label, read) {
  const card = el('div', 'tm-card');
  const head = el('div', 'tm-card-head');
  const s = el('span', 'tm-site'); s.style.setProperty('--site', 'var(--' + site + ')');
  s.append(el('i', 'tm-dot'), document.createTextNode(label));
  const more = tmIcon('more', 'tm-more');
  head.append(s, el('span', 'tm-tag', '連載中'), more);
  const prog = el('div', 'tm-prog'); const fill = el('i'); fill.style.width = read + '%'; prog.appendChild(fill);
  const row = el('div', 'tm-prog-row'); row.append(el('span', '', '読みかけ'), el('span', '', read + '%'));
  card.append(head, el('div', 'tm-work', title), row, prog);
  return { card, more };
}
// リストの先頭の「続きから読む」の大きなカード
function tmHero(title, label) {
  const hero = el('div', 'tm-hero');
  const k = el('div', 'tm-hero-kicker'); const dot = el('i', 'tm-dot'); dot.style.background = '#fff';
  k.append(dot, document.createTextNode('続きから読む ・ ' + label));
  const prog = el('div', 'tm-prog'); const fill = el('i'); fill.style.width = '42%'; prog.appendChild(fill);
  const play = tmIcon('play', 'tm-play');
  hero.append(k, el('div', 'tm-work', title), prog, play);
  return hero;
}
// サイトのランキングの 1 行: 順位・作品名・作者・「＋ 後で読む」
function tmRankRow(n, title, author) {
  const row = el('div', 'tm-row');
  const text = el('div', 'tm-row-text');
  text.append(el('div', 'tm-work', title), el('div', 'tm-author', author));
  const btn = el('span', 'tm-add', '＋ 後で読む');
  row.append(el('b', 'tm-rank' + (n > 1 ? ' r' + n : ''), String(n)), text, btn);
  return { row, btn };
}

const TUT_MOCKS = {
  // 1 枚目: アプリの画面。上のタブバーに 3 つのサイトが弾んで並び、リストの「続きから読む」が浮かぶ
  welcome(sc) {
    const app = tmAppBar(); app.book.badge.hidden = true;
    const scr = el('div', 'tm-screen tm-fade');
    const hero = tmHero(TM_WORKS[0], 'なろう');
    scr.append(tmHead().head, tmTabs('later', { update: 4, later: 12, fav: 5 }).box, hero);
    sc.stage.append(app.bar, scr);
    const springs = app.chips.map(() => spring(0, 300, 14)), hs = spring(0, 300, 20);
    const play = () => {
      app.chips.forEach((c, i) => sc.put(springs[i], 0, tmScale(c)));
      sc.put(hs, 0, tmRise(hero, 16));
      app.chips.forEach((c, i) => sc.at(250 + i * 150, () => sc.move(springs[i], 1, tmScale(c))));
      sc.at(850, () => sc.move(hs, 1, tmRise(hero, 16)));
      sc.loop(4200, play);
    };
    play();
  },

  // 2 枚目: サイトのランキングで「＋ 後で読む」を押すと「追加済み」になり、丸が本のマークへ飛んで、数が増える
  later(sc) {
    const app = tmAppBar();
    const scr = el('div', 'tm-screen tm-fade');
    const rows = [[TM_WORKS[1], 'しずく'], [TM_WORKS[2], '冬木 灯'], [TM_WORKS[3], '深山 ゆう']].map(([t, a], i) => tmRankRow(i + 1, t, a));
    scr.append(el('div', 'tm-page-title', 'ランキング'), ...rows.map((r) => r.row));
    const fly = el('i', 'tm-fly');
    sc.stage.append(app.bar, scr, fly);
    const finger = tutFinger(sc), bs = spring(1, 420, 14), fs = spring(0, 150, 20);
    const press = rows.map(() => spring(1, 420, 18));
    const paintFly = (a, b) => (v) => {
      const t = tmClamp(v);
      fly.style.opacity = (t < 0.9 ? 1 : Math.max(0, (1 - t) / 0.1)).toFixed(3);
      fly.style.transform = 'translate(' + (a.x + (b.x - a.x) * t).toFixed(1) + 'px,' + (a.y + (b.y - a.y) * t - 26 * Math.sin(Math.PI * t)).toFixed(1) + 'px) scale(' + (1 - 0.35 * t).toFixed(3) + ')';
    };
    const center = (n) => { const p = tmPos(sc, n); return { x: p.x + p.w / 2, y: p.y + p.h / 2 }; };
    const play = () => {
      rows.forEach((r) => { r.btn.textContent = '＋ 後で読む'; r.btn.classList.remove('on'); });
      app.book.badge.textContent = '0';
      fly.style.opacity = '0';
      finger.place({ x: sc.root.clientWidth * 0.62, y: sc.root.clientHeight + 20 });
      finger.show();
      [0, 1].forEach((i) => {
        const r = rows[i], t = 400 + i * 1300;
        sc.at(t, () => finger.go(sc.point(r.btn)));
        sc.at(t + 550, () => {
          finger.tap();
          sc.put(press[i], 0.9, tmScale(r.btn)); sc.move(press[i], 1, tmScale(r.btn));
          r.btn.textContent = '✓ リストに追加済み'; r.btn.classList.add('on');
          const paint = paintFly(center(r.btn), center(app.book.box));
          sc.put(fs, 0, paint); sc.move(fs, 1, paint);
        });
        sc.at(t + 1000, () => tmBump(sc, app.book.badge, bs, i + 1));
      });
      sc.at(3100, () => finger.hide());
      sc.loop(4800, play);
    };
    play();
  },

  // 3 枚目: リストのカードを押すと続きから開き (トースト)、「⋯」を押すと下からシートが出て、目次などを選べる
  card(sc) {
    const scr = el('div', 'tm-screen full tm-fade');
    const c = tmCard(TM_WORKS[0], 'narou', 'なろう', 30);
    const next = tmCard(TM_WORKS[1], 'kakuyomu', 'カクヨム', 64);
    next.card.style.marginTop = '6px';
    scr.append(tmTabs('later', { update: 4, later: 12, fav: 5 }).box, c.card, next.card);
    const toast = el('div', 'tm-toast');
    toast.append(svgNode('play'), document.createTextNode('13 話から開きます'));
    const scrim = el('div', 'tm-scrim');
    const menu = el('div', 'tm-menu');
    const site = el('div', 'tm-site'); site.style.setProperty('--site', 'var(--narou)');
    site.append(el('i', 'tm-dot'), document.createTextNode('なろう ・ 後で読む'));
    const items = [['toc', '目次'], ['play', '1 話から読む'], ['download', 'オフラインに保存']].map(([ic, t]) => {
      const it = el('div', 'tm-menu-item'); it.append(svgNode(ic), el('span', '', t)); return it;
    });
    const tiles = el('div', 'tm-menu-items'); tiles.append(...items);
    menu.append(el('div', 'tm-grip'), el('div', 'tm-work', TM_WORKS[0]), site, tiles);
    sc.stage.append(scr, toast, scrim, menu);
    const finger = tutFinger(sc);
    const press = spring(1, 420, 22), ts = spring(0, 300, 23), ms = spring(0, 260, 24);
    const paintToast = (v) => { toast.style.opacity = tmClamp(v).toFixed(3); toast.style.transform = 'translate(-50%,' + ((1 - v) * 10).toFixed(1) + 'px)'; };
    const paintMenu = (v) => {
      menu.style.transform = 'translateY(' + ((1 - v) * 105).toFixed(1) + '%)';
      menu.style.opacity = tmClamp(v * 3).toFixed(3);
      scrim.style.opacity = tmClamp(v).toFixed(3);
    };
    const play = () => {
      sc.put(ts, 0, paintToast); sc.put(ms, 0, paintMenu); sc.put(press, 1, tmScale(c.card));
      finger.place({ x: sc.root.clientWidth * 0.45, y: sc.root.clientHeight + 20 });
      finger.show();
      sc.at(350, () => { const p = sc.point(c.card); finger.go({ x: p.x - 30, y: p.y + 4 }); });
      sc.at(950, () => { finger.tap(); sc.move(press, 0.96, tmScale(c.card)); sc.at(130, () => sc.move(press, 1, tmScale(c.card))); sc.move(ts, 1, paintToast); });
      sc.at(2200, () => { sc.move(ts, 0, paintToast); finger.go(sc.point(c.more)); });
      sc.at(2800, () => {
        finger.tap(); sc.move(ms, 1, paintMenu);
        items.forEach((it, i) => { it.style.opacity = '0'; sc.at(120 + i * 60, () => { it.style.opacity = ''; }); });
      });
      sc.at(3300, () => finger.hide());
      if (!sc.reduce) sc.at(5400, () => sc.move(ms, 0, paintMenu)); // 動きを減らす設定では、開いたシートを見せたままにする
      sc.loop(6200, play);
    };
    play();
  },

  // 4 枚目: 「更新を確認」を押すと、新しい話のある作品が「更新」タブに並び、タブの数が増える
  update(sc) {
    const scr = el('div', 'tm-screen full');
    const h = tmHead();
    const t = tmTabs('update', { update: 0, later: 12, fav: 5 });
    const num = t.tabs.update.num;
    const rows = [['narou', TM_WORKS[2], '+2 話'], ['hameln', TM_WORKS[3], '+1 話'], ['kakuyomu', TM_WORKS[1], '+5 話']].map(([k, title, n]) => {
      const row = el('div', 'tm-urow');
      const dot = el('i', 'tm-dot'); dot.style.setProperty('--site', 'var(--' + k + ')');
      row.append(dot, el('span', 'tm-work', title), el('span', 'tm-new', n));
      return row;
    });
    scr.append(h.head, t.box, ...rows);
    sc.stage.appendChild(scr);
    const finger = tutFinger(sc);
    const spin = spring(0, 120, 16), bs = spring(1, 420, 14), bp = spring(1, 420, 18);
    const rs = rows.map(() => spring(0, 300, 14));
    const paintSpin = (v) => { h.ico.style.transform = 'rotate(' + v.toFixed(1) + 'deg)'; };
    const play = () => {
      num.textContent = '0';
      sc.put(spin, 0, paintSpin);
      rows.forEach((r, i) => sc.put(rs[i], 0, tmRise(r, 12)));
      finger.place({ x: sc.root.clientWidth * 0.7, y: sc.root.clientHeight + 20 });
      finger.show();
      sc.at(350, () => finger.go(sc.point(h.btn)));
      sc.at(950, () => { finger.tap(); sc.put(bp, 0.92, tmScale(h.btn)); sc.move(bp, 1, tmScale(h.btn)); sc.move(spin, 360, paintSpin); });
      sc.at(1300, () => finger.hide());
      rows.forEach((r, i) => sc.at(1500 + i * 200, () => { sc.move(rs[i], 1, tmRise(r, 12)); tmBump(sc, num, bs, i + 1); }));
      sc.loop(4800, play);
    };
    play();
  },

  // 5 枚目: 選んだタブバーの置き場所と表示方法を、端末の画面の模型で動かして見せる (選び直すと、tutorial.html が場面を作り直す)
  bar(sc) {
    const st = NH.load().settings || {};
    const pos = NH.barOnSide(st.barPos) ? st.barPos : 'top';
    const mode = NH.barModeOf(st);
    const frame = el('div', 'tm-phone tm-pos-' + pos);
    const status = el('div', 'tm-status'); status.append(el('span', '', '9:41'), el('i'));
    const bar = el('div', 'tm-tabbar');
    const book = tmIcon('book', 'tm-ico');
    const chips = TM_SITES.map(([k, label]) => tmChip(k, pos === 'top' ? label : label.slice(0, 1)));
    if (pos === 'top') { const end = el('span', 'tm-appbar-end'); end.appendChild(book); bar.append(...chips, end); } // 実際の上のタブバーと同じく、本のマークは右端
    else bar.append(book, ...chips);
    const view = el('div', 'tm-view');
    const content = el('div');
    content.append(el('div', 'tm-ep', '第 13 話 旅立ちの朝'), tmLines([96, 88, 92, 70, 94, 84, 90, 62, 88, 80, 92, 74]));
    view.appendChild(content);
    frame.append(view, bar, status);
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
        const r = frame.getBoundingClientRect(), a = sc.root.getBoundingClientRect();
        const edgeX = pos === 'left' ? r.left - a.left + 6 : r.right - a.left - 6;
        const midY = r.top - a.top + r.height / 2 + 6;
        finger.place({ x: edgeX, y: midY });
        sc.at(400, () => finger.show());
        sc.at(800, () => { finger.go({ x: edgeX + (pos === 'left' ? 70 : -70), y: midY }); sc.move(shown, 1, paintBar); });
        sc.at(1500, () => finger.hide());
        if (sc.reduce) return; // 動きを減らす設定では、表示したタブバーを見せたままにする
        sc.at(2800, () => { finger.place({ x: r.left - a.left + r.width / 2, y: midY + 14 }); finger.show(); });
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
      sc.at(600, () => { sc.move(scroll, 46, paintScroll); if (hides) sc.move(shown, 0, paintBar); });
      sc.at(2200, () => { sc.move(scroll, 0, paintScroll); if (hides) sc.move(shown, 1, paintBar); });
      sc.loop(3800, play);
    };
    play();
  },

  // 6 枚目: 画面の下の案内が手順を進め、押す場所を輪で示す (サイト → 「＋ 後で読む」→ 本のマーク → カード)
  guide(sc) {
    const app = tmAppBar(); app.book.badge.hidden = true;
    const scr = el('div', 'tm-screen');
    const list = el('div', 'tm-layer');
    const c = tmCard(TM_WORKS[1], 'narou', 'なろう', 0);
    c.card.style.marginTop = '8px';
    list.append(c.card); // 案内の帯と、押す場所の輪が重ならないように、カードだけにする
    const rank = el('div', 'tm-layer');
    const row = tmRankRow(1, TM_WORKS[1], 'しずく');
    rank.append(el('div', 'tm-page-title', 'ランキング'), row.row);
    scr.append(list, rank);
    const ring = el('i', 'tm-ring');
    const gbar = el('div', 'tm-guide');
    const badge = el('span', 'tm-gbadge'), text = el('span', 'tm-gtext');
    gbar.append(badge, text, el('span', 'tm-gstop', 'やめる'));
    sc.stage.append(app.bar, scr, ring, gbar);
    const steps = [
      ['ランキングを開く', list, app.chips[0]],
      ['「＋ 後で読む」を 2 つ押す', rank, row.btn],
      ['リストを開く', rank, app.book.box],
      ['作品を開く', list, c.card],
    ];
    const bs = spring(1, 420, 14), tx = spring(1, 300, 23), rs = spring(0, 300, 16), ls = spring(1, 300, 26);
    const paintText = tmRise(text, 8);
    const paintRing = (v) => { ring.style.opacity = tmClamp(v).toFixed(3); ring.style.transform = 'scale(' + (1.25 - 0.25 * v).toFixed(3) + ')'; };
    let shownLayer = list;
    const show = (i) => {
      const [label, layer, target] = steps[i];
      badge.textContent = (i + 1) + ' / ' + steps.length;
      sc.put(bs, 1.35, tmScale(badge)); sc.move(bs, 1, tmScale(badge));
      text.textContent = label;
      sc.put(tx, 0, paintText); sc.move(tx, 1, paintText);
      if (layer !== shownLayer) { // 画面を切り替える (前の画面を消し、次の画面を浮かべる)
        const from = shownLayer; shownLayer = layer;
        const paint = (v) => { from.style.opacity = tmClamp(1 - v).toFixed(3); layer.style.opacity = tmClamp(v).toFixed(3); };
        sc.put(ls, 0, paint); sc.move(ls, 1, paint);
      }
      const p = tmPos(sc, target), pad = 3;
      Object.assign(ring.style, { left: (p.x - pad) + 'px', top: (p.y - pad) + 'px', width: (p.w + pad * 2) + 'px', height: (p.h + pad * 2) + 'px', borderRadius: Math.min(12, (p.h + pad * 2) / 2) + 'px' });
      sc.put(rs, 0, paintRing); sc.at(180, () => sc.move(rs, 1, paintRing));
    };
    const play = () => {
      shownLayer = list; list.style.opacity = '1'; rank.style.opacity = '0';
      steps.forEach((_, i) => sc.at(i * 1400, () => show(i)));
      sc.loop(steps.length * 1400 + 900, play);
    };
    play();
  },
};

// 本文の代わりの灰色の線 (幅を % で)
function tmLines(widths) {
  const box = el('div', 'tm-lines');
  widths.forEach((w) => { const i = el('i', 'tm-line'); i.style.width = w + '%'; box.appendChild(i); });
  return box;
}
