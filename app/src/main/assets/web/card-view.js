// アプリ内ページ共通: 作品カードの中身 (見た目 A〜E)。
// リストのカード (list/card.js) と、設定の見本 (settings/card-style.js) が、同じ部品で描く。読み具合の部品 (stateView・cvProgress) は、保存した作品の一覧 (offline/library.js) も使う。
// 見た目の違いは、ここの並びと card-view.css だけ。押したときの動き (開く・選択・ドラッグ) は list/card.js が付ける。
//
// 作品の情報 m (すべて文字や数。DOM は持たない):
//   site (点の色のクラス) / siteName / status (serial・complete・short) / statusName / tags[] / title / memo
//   view = { main, note, pct }  ← stateView (このファイル) の形。pct は 0〜1 か null (まだ読んでいない)
//   fav = undefined (☆ を出さない) | true | false / onFav(ボタン) / onMore() / moreKey (シートを閉じたあと戻すフォーカスの目印)
//   saved = true なら、サイト名の行にオフライン保存済みのアイコンを付ける
//   preview = true なら、押せないボタンの形だけ (設定の見本)
const CARD_STYLES = ['a', 'b', 'c', 'd', 'e']; // 以前あった F (半透明) は消した。保存された 'f' は cardStyleOf で A になる
const cardStyleOf = (v) => (CARD_STYLES.includes(v) ? v : 'a');
// 一覧を 1 枚の面にまとめて、行を区切り線で分ける見た目 (カードを入れる .cv-group が要る)
const cardGrouped = (style) => style === 'd' || style === 'e';

// 0〜1 の割合を「12%」の形の文字にする (小数点以下は切り捨て)
const pctText = (x) => Math.floor(x * 100) + '%'; // 99.6% を 100% と出さない (読み終えていないのに 100% にしない)
const cvNum = (p) => (p == null ? 0 : Math.floor(p * 100));

// 読み具合の表示 (リストのカード・上のカード・保存した作品の一覧で共通)。NH.readState から、主な文 (main)・添える文 (note)・割合 (pct: 0〜1 | null) を作る
//   連載: 「12 / 120 話」と作品全体の割合 (履歴の話数の書き方と同じ)。短編: 「短編」と、その話の割合
function stateView(st) {
  if (st.short) { // 「短編」の印は連載状態の欄 (カードの印・上のカードの添え書き) に出る。ここは読んだ状態だけ
    if (!st.started) return { main: 'まだ読んでいません', note: '', pct: null };
    return { main: st.epPct >= 1 ? '読了' : '読みかけ', note: '', pct: st.epPct };
  }
  const tot = st.total ? st.total + ' 話' : '';
  if (!st.started) return tot ? { main: tot, note: 'まだ読んでいません', pct: null } : { main: 'まだ読んでいません', note: '', pct: null }; // 0% の棒は出さない (読んでいないことは文で分かる)
  if (st.finished) return { main: tot ? tot + ' 読了' : '最新話まで読了', note: st.complete ? '' : '新しい話を待っています', pct: 1 }; // 完結した作品は、新しい話を待たない
  const main = st.ep && st.total ? st.ep + ' / ' + st.total + ' 話' : st.ep ? st.ep + ' 話' : tot || '読みかけ';
  // 全話数が分からないときは、その話の中の割合を添える (作品全体の割合は出せない)
  const note = st.fromSite ? 'サイトのしおりから' : st.workPct == null && st.epPct > 0 ? 'この話 ' + pctText(st.epPct) : '';
  return { main, note, pct: st.workPct };
}
// 読み具合の欄: 文と割合の行、その下に進みの棒 (リストのカードの A・上のカード・保存した作品の一覧で使う)
function cvProgress(v, cls) {
  const box = el('div', cls || 'pg');
  const row = el('div', 'pg-row');
  row.appendChild(el('span', 'pg-main', v.main));
  if (v.note) row.appendChild(el('span', 'pg-note', v.note));
  if (v.pct != null) row.appendChild(el('span', 'pg-pct', pctText(v.pct)));
  box.appendChild(row);
  if (v.pct != null) box.appendChild(cvBar(v.pct, 'pg-bar')); // 割合があるときだけ、進みの棒を作る
  return box;
}
// 進みの棒 (role=progressbar)。p が null のときは空の棒 (cls に z を足す)
function cvBar(p, cls) {
  const bar = el('div', cls + (cvNum(p) ? '' : ' z')); const fill = el('i'); fill.style.width = (p == null ? 0 : Math.round(p * 1000) / 10) + '%';
  bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', '読んだ割合');
  bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(cvNum(p)));
  bar.appendChild(fill);
  return bar;
}
// 丸い進み (中に % の数字)
function cvRing(p) {
  const n = cvNum(p);
  const r = el('div', 'cv-ring'); r.setAttribute('role', 'img'); r.setAttribute('aria-label', '読んだ割合 ' + n + '%');
  r.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="t" cx="22" cy="22" r="18"/>' + (n ? '<circle class="a" cx="22" cy="22" r="18" stroke-dasharray="' + (n * 1.131).toFixed(1) + ' 113.1"/>' : '') + '</svg>';
  r.appendChild(el('b', '', String(n)));
  return r;
}
// 右上の ☆ (お気に入りを使うとき) と ⋯
function cvTools(m) {
  const t = el('span', 'cv-tools');
  const btn = (name, label, fn, cls) => {
    if (!m.preview) return iconBtn(name, label, fn, cls);
    const s = el('span', 'icon-btn ' + cls); s.innerHTML = svg(name); return s; // 見本は押せない (button の中に button を入れない)
  };
  if (m.fav !== undefined) {
    const b = btn(m.fav ? 'starOn' : 'star', m.fav ? 'お気に入りから外す' : 'お気に入りに追加', () => { if (m.onFav) m.onFav(b); }, 'cv-fav' + (m.fav ? ' faved' : ''));
    t.appendChild(b);
  }
  const more = btn('more', 'メニュー', () => { if (m.onMore) m.onMore(); }, 'cv-more');
  if (m.moreKey) more.dataset.key = m.moreKey;
  t.appendChild(more);
  return t;
}
const cvSite = (m) => { const s = el('span', 'cv-site'); s.append(el('span', 'dot ' + m.site), document.createTextNode(m.siteName)); return s; };
// オフライン保存済みのアイコン (押せない。読み上げは名前だけ)。保存していなければ null
const cvSaved = (m) => {
  if (!m.saved) return null;
  const s = el('span', 'cv-saved'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'オフライン保存済み');
  s.appendChild(svgNode('saved'));
  return s;
};
// 要素の並びの最後に、オフライン保存済みのアイコンを足す (保存していなければ何もしない)
const withSaved = (box, m) => { const s = cvSaved(m); if (s) box.appendChild(s); return box; };
const cvTitle = (m) => el('div', 'title', m.title);
// 題名の前半だけ (「〜」より前)。1 行の見た目 (D) で、題名の後ろの副題を省く
const cvHead = (m) => m.title.split(/[〜～]/).map((s) => s.trim()).find(Boolean) || m.title;

// 見た目ごとの中身。返すのは、カードに足す要素の並び
const CARD_PARTS = {
  // A: 上の列に点・サイト・連載状態・タグと ☆ ⋯。題名、メモ、読み具合と進みの棒
  a(m) {
    const meta = el('div', 'cv-meta');
    meta.appendChild(cvSite(m));
    withSaved(meta, m); // サイト名のすぐ後ろに保存済みのアイコン
    if (m.statusName) meta.appendChild(el('span', 'badge st ' + m.status, m.statusName));
    m.tags.forEach((t) => meta.appendChild(el('span', 'badge tag', t)));
    const top = el('div', 'cv-top'); top.append(meta, cvTools(m));
    const main = el('div', 'cv-main'); main.append(top, cvTitle(m));
    if (m.memo) main.appendChild(el('div', 'memo', m.memo));
    main.appendChild(cvProgress(m.view));
    return [main];
  },
  // B: 題名とサイト・話数、メモ。下の行に連載状態・タグと、丸い進み
  b(m) {
    const tx = el('div', 'tx'); tx.append(cvTitle(m), withSaved(el('div', 'sub', [m.siteName, m.view.main].filter(Boolean).join('・')), m));
    const top = el('div', 'cv-top'); top.append(tx, cvTools(m));
    const chips = el('div', 'cv-chips');
    [m.statusName, ...m.tags].filter(Boolean).forEach((t) => chips.appendChild(el('span', 'cv-chip', t)));
    const row = el('div', 'cv-rowc'); row.append(chips, cvRing(m.view.pct));
    return m.memo ? [top, el('div', 'memo', m.memo), row] : [top, row];
  },
  // C: サイト・連載状態と ☆ ⋯、題名、進みの線と話数・% (線で囲んだ平らなカード)
  c(m) {
    const hd = el('div', 'cv-hd');
    hd.append(el('span', 'dot ' + m.site), el('span', 't', [m.siteName, m.statusName].filter(Boolean).join('・')));
    withSaved(hd, m).append(el('span', 'sp'), cvTools(m));
    const pl = el('div', 'cv-pl'); pl.append(el('b', '', m.view.main), el('span', '', m.view.pct == null ? '' : pctText(m.view.pct)));
    const prog = el('div'); prog.append(cvBar(m.view.pct, 'cv-bar'), pl);
    return [hd, el('div', 'title', m.title), prog];
  },
  // D: 1 行目に題名の前半、2 行目に話数・連載状態・サイト。左に丸い進み、右に ☆ ⋯
  d(m) {
    const tx = el('div', 'tx');
    const title = el('div', 'title', cvHead(m)); title.title = m.title;
    const sub = el('div', 'sub'); sub.appendChild(el('span', 'dot ' + m.site));
    sub.appendChild(el('span', 'clamp1', [m.view.main, m.statusName, m.siteName].filter(Boolean).join('・')));
    tx.append(title, withSaved(sub, m));
    return [cvRing(m.view.pct), tx, cvTools(m)];
  },
  // E: メールの一覧のような、題名と % の行、話数、サイト・連載状態、メモ
  e(m) {
    const tx = el('div', 'tx');
    const l1 = el('div', 'l1'); l1.append(cvTitle(m), el('span', 'when', m.view.pct == null ? '' : pctText(m.view.pct)));
    tx.append(l1, el('div', 'l2', m.view.main), withSaved(el('div', 'l3', [m.siteName, m.statusName].filter(Boolean).join('・')), m));
    if (m.memo) tx.appendChild(el('div', 'l3', m.memo));
    return [tx, cvTools(m)];
  },
};
const cardParts = (style, m) => CARD_PARTS[cardStyleOf(style)](m);
