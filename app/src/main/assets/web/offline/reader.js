// offline.html: 本文の画面 (読む・表示の設定)
// ---- 本文 ----
// 書体の表は site/fonts.js (NH_FONTS)。自分で入れたフォントの一覧は NHFonts (アプリ側)
const READER_FONTS = [['site', '標準'], ['gothic', 'ゴシック'], ['mincho', '明朝']];
// 読む画面で選べる書体の一覧 (標準・ゴシック・明朝と、入れたフォント) を作る
function readerFonts() {
  let custom = [];
  try { custom = JSON.parse(window.NHFonts ? NHFonts.list() : '[]'); } catch (e) { /* 入れたフォントなし */ }
  return READER_FONTS.concat(custom.map((f) => [NH_FONTS.valueOf(f.id), f.name]));
}
// 入れたフォントの @font-face (読む画面の中で 1 つだけ。話を移るたびに作り直さない)
function setFontFace(font) {
  let st = document.getElementById('nhFontFace');
  if (!st) { st = el('style'); st.id = 'nhFontFace'; document.head.appendChild(st); }
  st.textContent = NH_FONTS.face(font);
}
// 読書位置を保存データ d に書く (NH.update の fn の中で呼ぶ)。p = {url, ep, no, y, done, next}。
// chars = この話を初めて最後まで読んだときの本文の文字数 (読書の統計に 1 話として数える。サイトの ui-readpos.js と同じ単位)。数えないときは null
function putReadPos(d, key, p, chars) {
  d.progress = d.progress || {};
  const prev = d.progress[key]; // 同じ話なら、カクヨムの目次の番号 (no) を引き継ぐ (サイトで読んだときに控えたもの)
  const no = prev && prev.ep === p.ep && prev.no ? prev.no : p.no;
  d.progress[key] = { url: p.url, ep: p.ep, no, y: p.y, done: p.done, next: p.next, at: Date.now() };
  NH.noteHistoryPos(d, key); // 履歴の行にも、読み具合と何話目かを写す (サイトの話ページと共通)
  if (chars != null) NH.noteRead(d, key, chars); // 記録するかどうか (設定 stats) は NH.noteRead が見る
  NH.pruneProgress(d);
}
// 本文の画面を描く (保存した話を読み、書式・縦書き・読書位置の記録・バーの出し入れを組み立てる)
async function reader(key, ep) {
  const { site, id } = NH.splitKey(key);
  let meta, rec, i;
  try {
    meta = await source.meta(site, id);
    i = ((meta && meta.eps) || []).findIndex((e) => e.ep === ep);
    rec = i >= 0 ? await source.episode(site, id, ep) : null;
  } catch (e) { return showError(e.message); }
  const eps = (meta && meta.eps) || [];
  if (!rec) return i >= 0 ? showError('この話のデータを読めませんでした。保存し直してください') : go(here(key)); // 目録にある話のファイルが無い・壊れている
  // 閲覧履歴に記録する (サイトの話ページと同じ: 履歴の先頭へ・読んだ時刻。ランチャーの「続きから読む」もこれを見る)。
  // 作品名は履歴にあるものを優先する (保存したときの作品名は古いことがある)。短編 (話番号 '0') は、サイトの短編と同じく話を持たない
  const known = (load().history || []).find((x) => x.key === key);
  const short = ep === '0';
  NH.recordVisit({ site, id, episode: short ? null : ep }, (known && known.title) || meta.title, rec.url, short);
  document.body.classList.add('reading');
  document.documentElement.style.background = 'var(--surface)';
  const S = settings();
  const vertical = !!S.vertical;
  const prev = eps[i - 1], next = eps[i + 1];
  const toEp = (e) => go(withUp(here(key, e.ep), UP)); // 前後の話へ (置き換えるので、1 つ下にある画面は変わらない)

  root.innerHTML = '';
  // 上のバー (目次・表示の設定) と下のバー (前後の話・話数) を作る
  const top = el('div', 'rbar top');
  const bk = iconBtn('back', '目次', () => toToc(key));
  const st = iconBtn('text', '表示の設定', openSettings);
  top.append(bk, el('div', 'name', meta.title), st);
  const bottom = el('div', 'rbar bottom');
  const pv = iconBtn('prev', '前の話', () => toEp(prev)); pv.disabled = !prev;
  const nx = iconBtn('next', '次の話', () => toEp(next)); nx.disabled = !next;
  const pos = el('div', 'pos', (i + 1) + ' / ' + eps.length);
  bottom.append(pv, pos, nx);

  // 本文を作る (保存した html を、安全な要素だけにしてから入れる)
  const article = el('div'); article.id = 'text';
  article.innerHTML = NH.cleanHtml(rec.html); // 保存した物でも、表示の前にもう一度安全な要素だけにする
  const chars = NH.readChars(article.textContent); // 読書の統計用の文字数 (挿絵の代わりの文字・書式の部品を足す前に数える)
  // 挿絵: 保存した名前 (img/<名前>) を、アプリの配信の場所に書き換える。取れていなければ文字で知らせる
  article.querySelectorAll('img[src^="img/"]').forEach((img) => {
    img.src = NH.APP_ORIGIN + '/offline-img/' + site + '/' + id + '/' + img.getAttribute('src').slice(4);
    img.onerror = () => img.replaceWith(el('span', 'img-missing', '[挿絵が見つかりません]'));
  });
  article.classList.toggle('no-img', !NH.flagOf(S, 'offlineImages')); // 挿絵の表示 (既定は表示)
  const h = el('h2', '', rec.title);
  // 本文の端のナビゲーション (なろうの話ページの、上と下にある「前の話・目次・次の話」と同じ): 横書きは本文の上と下、縦書きは右の端 (読み始め) と左の端 (読み終わり)
  const endBtn = (label, run, off) => { const b = el('button', 'endbtn', label); if (off) b.disabled = true; else b.onclick = run; return b; };
  const toc = () => endBtn('目次', () => toToc(key));
  // 本文の端のナビゲーションの欄を作る (ボタンを並べる)
  // 1 話だけの作品 (短編) は、前後の話が無いので欄ごと出さない (サイトの縦書き ui-vertical.js の短編と同じ)。目次へは上のバーから戻れる
  const endNav = (...btns) => { if (eps.length < 2) return ''; const d = el('div', 'endnav'); d.append(...btns); return d; };
  // 文字の大きさ・行間・書体を、本文に入れる css の文字にまとめる
  // 保存データの値は、数値にして範囲を確かめてから css の文字につなぐ (バックアップの読み込みなどで、文字列が入っていることがある。
  // そのままつなぐと、本文の箱のスタイルに別の指定を足せてしまう。行間の範囲は設定のスライダーと同じ 1.2〜3.0)
  const size = Number(S.size);
  const fs = 17 * ((size > 0 ? size : 100) / 100);
  const lhNum = Number(S.lh);
  const lh = lhNum >= 1.2 && lhNum <= 3 ? lhNum : 1.9;
  setFontFace(S.font);
  const css = 'font-size:' + fs + 'px;line-height:' + lh + ';' + (NH_FONTS.family(S.font) ? 'font-family:' + NH_FONTS.family(S.font) + ';' : '');
  // 縦書きと横書きで、本文を入れる箱の組み立てを分けて行う (縦書きは右から左へ進む)
  let scroller;
  if (vertical) {
    scroller = el('div'); scroller.id = 'vwrap';
    const inner = el('div'); inner.id = 'inner'; inner.style.cssText = css;
    // 縦書きは右から左へ進む: 右の端に「前の話」、左の端 (読み終わり) に「次の話」
    inner.append(endNav(endBtn('前の話', () => toEp(prev), !prev), toc()), h, article, endNav(toc(), endBtn('次の話', () => toEp(next), !next)));
    scroller.appendChild(inner);
    root.append(top, scroller, bottom);
  } else {
    const page = el('div'); page.id = 'page'; page.style.cssText = css;
    const horizNav = () => endNav(endBtn('‹ 前の話', () => toEp(prev), !prev), toc(), endBtn('次の話 ›', () => toEp(next), !next));
    page.append(horizNav(), h, article, horizNav());
    root.append(top, page, bottom);
  }
  RICH.apply(article); // 書式 (色・>>N の吹き出し。richtext.js)。色を読むので、画面に付けたあとで
  if (vertical) { NH.uprightRuns(article); NH.uprightRuns(h); } // 見出し (「第 12 話」など) の数字・英字も立てる

  // 読書位置: 本文の進み具合 (0〜1)。縦書きは右から左へ進む (scrollLeft は 0 から負へ)
  // 1 画面に収まる短い話は、動かせないので「最後まで見た」(max が 0) として 1 にする
  const metrics = () => vertical
    ? { pos: -scroller.scrollLeft, max: scroller.scrollWidth - scroller.clientWidth }
    : { pos: window.scrollY, max: document.documentElement.scrollHeight - window.innerHeight };
  // 進み具合 y (0〜1) の位置へ本文を動かす
  const seek = (y) => { const m = metrics(); if (vertical) scroller.scrollLeft = -y * m.max; else window.scrollTo(0, y * m.max); };
  // 現在の進み具合 (0〜1) を求める。動かせない短い話は、最後まで見たものとして 1 にする
  const ratio = (m) => (m.max <= 8 ? 1 : Math.max(0, Math.min(1, m.pos / m.max)));
  let armed = false, timer = 0;
  const saved = (load().progress || {})[key];
  let lastY = saved && saved.ep === ep ? saved.y : null, lastDone = saved && saved.ep === ep ? !!saved.done : null; // 最後に書いた位置 (変わっていなければ書き直さない)
  let doneSticky = !!(saved && saved.ep === ep && saved.done); // 同じ話では、一度読み終えたら外さない (読み返しで上へ戻っても、読みかけに戻さない。サイトの ui-readpos.js と同じ)
  // この話は、開いているあいだ 1 回だけ、読書の統計に数える。前に最後まで読んだ話 (サイトで読んだ話も含む) を開き直したときは、もう一度数えない (サイトの ui-readpos.js と同じ)
  const firstRead = NH.readOnce(doneSticky);
  // 一部の話だけ保存した作品では、順番は保存した中でのもの (2 話目しか無いのに「1 / 2」と出て紛らわしいので「保存 1 / 2」)
  const partial = !!meta.total && eps.length < meta.total;
  // 「次の話」の行き先。保存した次の話が、目次の次の話とは限らない (一部だけ保存・飛びがある) ので、そのときは作品のページへ。null (= 読了) にしない
  const contiguous = !next || !/^(narou|hameln)/.test(site) || Number(next.ep) === Number(ep) + 1; // なろう・ハーメルンの番号は、目次の位置
  const nextUrl = next && contiguous ? next.url : (partial || next ? meta.url : null);
  // 読書位置を保存する (変わっていなければ書かない。画面の下の進み具合の表示も更新する)
  const write = () => {
    if (!armed) return;
    const m = metrics();
    const y = ratio(m);
    const done = y >= 0.98 || doneSticky;
    if (done) doneSticky = true;
    pos.textContent = (partial ? '保存分 ' : '') + (i + 1) + ' / ' + eps.length + ' ・ ' + Math.round(y * 100) + '%';
    if (lastY !== null && Math.abs(y - lastY) < 0.005 && done === lastDone) return;
    lastY = y; lastDone = done;
    const read = firstRead(done); // 最後まで読んだ (初めて)
    // 全話を保存していれば、目次の位置が話の番号
    NH.update((d) => putReadPos(d, key, { url: rec.url, ep, no: meta.total && eps.length === meta.total ? i + 1 : undefined, y, done, next: nextUrl }, read ? chars : null));
  };
  const target = vertical ? scroller : window;
  // 進む向きへ動かすと上部バーを隠し、戻すと出す (サイトのページと同じ)。進む = 縦書きは左へ、横書きは下へ
  let lastPos = metrics().pos, acc = 0, barHidden = false, mute = 0;
  // 上部バーの出し入れをまとめて行う (隠すかどうか・スクロール判定の初期化・一時的な無視)
  const setBar = (h) => { barHidden = h; acc = 0; mute = Date.now() + 450; document.body.classList.toggle('bars-hidden', h); NH.off.readerBar(h); }; // バーの出入りで画面の広さが変わり、スクロールの知らせが出るので、しばらく無視する
  // 縦書きは、Kindle のように、本文を画面いっぱいに置いて、バーは本文の上に半透明で重ねる (本文の広さは変わらないので、文字は動かない。
  // 上のタブバーも本文に重ねる = アプリ側 BarController.applyBarOverlay)。出すのは本文のタップだけ (戻す向きでは出さない。サイトの縦書きと同じ)。出ているバーは、進む向きで隠す。
  // 横書きは、タブバーの設定に関わらず、サイトのページと同じ動き: 開いたときは出しておき、進むと隠し、戻すと出す (先頭と最後でも出す)。
  // 上のタブバーも同時に出し入れする (「スクロールで隠す」のときだけ。「常に表示」なら出したまま = BarController.readerBar)
  const overlay = vertical;
  document.body.classList.toggle('bars-overlay', overlay);
  document.body.classList.toggle('bars-opaque', NH.flagOf(S, 'readerBarOpaque', false)); // バーを不透明にする設定 (重ねるとき = 縦書きだけ効く)
  // スクロールの向きに合わせて上部バーを隠す・出す
  const barScroll = () => {
    const m = metrics(), p = m.pos, dy = p - lastPos; lastPos = p;
    if (Date.now() < mute || !armed) return; // 前回の位置へ戻している間 (指で動かし始める前) の動きでは、出し入れしない (開いたときに出したバーを、戻す動きで隠さない)
    if (overlay) { // 縦書き: 進む向き (左へ = pos が増える) に動かすと隠す。戻す向きでは出さない
      if (dy > 0) { acc = Math.max(0, acc) + dy; if (!barHidden && acc > 24) setBar(true); }
      else if (dy < 0) acc = Math.min(0, acc) + dy;
      return;
    }
    if (p <= 0) { acc = 0; if (barHidden) setBar(false); return; }
    if (m.max > 8 && m.max - p < 6) { // 最後まで来たら出す (前後の話へ行けるように)。バーが出ると画面が縮むので、出し終えてから、もう一度最後まで進める
      acc = 0;
      if (barHidden) { setBar(false); setTimeout(() => seek(1), 520); }
      return;
    }
    if (dy > 0) { acc = Math.max(0, acc) + dy; if (!barHidden && acc > 24 && p > 56) setBar(true); }
    else if (dy < 0) { acc = Math.min(0, acc) + dy; if (barHidden && acc < -16) setBar(false); }
  };
  target.addEventListener('scroll', () => { barScroll(); clearTimeout(timer); timer = setTimeout(write, 600); }, { passive: true });
  // 本文のタップで、バーを出し入れする (リンク・ボタンのタップは除く)
  target.addEventListener('click', (e) => { if (!e.target.closest('a,button,.rbar,.endbtn')) setBar(!barHidden); });
  if (overlay) { // 始めはバーを隠して、本文だけを見せる。アプリ側がまだ読書ページと認識していないことがあるので、少し待って、もう一度頼む
    setBar(true);
    setTimeout(() => { if (barHidden) { mute = Date.now() + 450; NH.off.readerBar(true); } }, 700);
    // 初回だけ、バーの出し方を知らせる (本文だけが出ていて、気づきにくいため)。一度出したら、もう出さない
    if (!NH.flagOf(S, "readerTapHintShown", false)) setTimeout(() => { snack("本文をタップすると、バーが出ます (もう一度タップで隠れます)"); setSetting("readerTapHintShown", true); }, 1800);
  }
  // 画面を離れるとき・隠すときに、読書位置を保存する
  window.addEventListener('pagehide', write);
  document.addEventListener('visibilitychange', () => { if (document.hidden) write(); });
  ['touchstart', 'wheel'].forEach((ev) => target.addEventListener(ev, () => { armed = true; }, { passive: true }));

  // 前回の位置へ戻す (利用者が動かし始めたら、戻す処理は止める)。
  // 自分で入れたフォント (数 MB) と挿絵は、読み込み終わると配置が変わる。終わってからもう一度戻し、位置の保存はそのあとで始める
  // (先に保存すると、ずれた位置で前回の位置を上書きし、開き直すたびにずれていった)。長く待ちすぎないよう 3 秒まで
  const settled = Promise.race([
    Promise.all([
      document.fonts ? document.fonts.ready : null,
      ...[...document.querySelectorAll('img')].map((im) => (im.complete ? null : new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); }))),
    ]),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  if (saved && saved.ep === ep && !saved.done && saved.y > 0.005) {
    [0, 200, 600].forEach((ms) => setTimeout(() => { if (!armed) seek(saved.y); }, ms));
    settled.then(() => { if (!armed) seek(saved.y); });
    setTimeout(() => { if (!armed) snack('前回の位置から再開'); }, 300);
  }
  // 読み終えた話を開き直しただけでは、位置を書き換えない (読了が外れる)
  Promise.all([settled, new Promise((r) => setTimeout(r, 1200))]).then(() => setTimeout(() => { armed = true; if (!(saved && saved.ep === ep && saved.done)) write(); }, 200));

  // 表示の設定 (本文の文字は、サイトを読むときの設定と共通)
  function openSettings() {
    const sh = $('sheet'); sh.innerHTML = '';
    sh.append(el('div', 'grip'), el('h2', '', '表示'));
    const g = el('div', 'group');
    // 数値を − と ＋ で増減する行を作る (範囲内に収めて設定へ保存する)
    const stepper = (label, k, def, min, max, stepBy, fmt) => {
      const r = el('div', 'setrow');
      const val = el('span', 'val');
      const cur = () => { const v = Number(settings()[k]); return v >= min ? v : def; }; // 設定の画面の「標準」(行間 0)・未設定・数でない値は既定の値として扱う (文字の "120" も数にする。＋が文字のつなぎにならないように)
      const paint = () => (val.textContent = fmt(cur()));
      const mk = (txt, dir) => { const b = el('button', 'step', txt); b.setAttribute('aria-label', label + (dir < 0 ? (k === 'lh' ? 'を狭く' : 'を小さく') : (k === 'lh' ? 'を広く' : 'を大きく'))); b.onclick = () => { setSetting(k, Math.round(Math.max(min, Math.min(max, cur() + dir * stepBy)) * 100) / 100); paint(); }; return b; };
      r.append(el('span', 'lbl', label), mk('−', -1), val, mk('＋', 1)); paint();
      return r;
    };
    const vr = el('label', 'setrow');
    const sw = el('input', 'switch'); sw.type = 'checkbox'; sw.checked = vertical;
    sw.onchange = () => setSetting('vertical', sw.checked);
    vr.append(el('span', 'lbl', '縦書き'), sw);
    const fr = el('div', 'setrow');
    const fonts = readerFonts();
    if (fonts.length <= READER_FONTS.length) {
      const seg = el('div', 'seg');
      fonts.forEach(([v, t]) => {
        const b = el('button', (S.font || 'site') === v ? 'on' : '', t);
        b.onclick = () => { setSetting('font', v); seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
        seg.appendChild(b);
      });
      fr.append(el('span', 'lbl', 'フォント'), seg);
    } else {
      // 入れたフォントがあるときは、並べきれないので選ぶ形にする
      // メニューは、ばねで開く部品 (web/spring-dropdown.js)。シートは中身を切り抜くので、シートの上端から下に収める (入りきらない分は、メニューの中をスクロールする)
      const cur = S.font || 'site';
      const dd = el('div', 'cell-dd');
      springDropdown(dd, {
        items: fonts.map(([v, t]) => ({ key: v, label: t })),
        selectedKey: fonts.some(([v]) => v === cur) ? cur : fonts[0][0], // 今の値が一覧に無いとき (入れたフォントを消したあと) は、最初の項目を見せる (前の <select> と同じ)
        label: 'フォント',
        align: 'right',
        bounds: () => ({ top: sh.getBoundingClientRect().top }),
        onPick: (it) => setSetting('font', it.key),
      });
      fr.append(el('span', 'lbl', 'フォント'), dd);
    }
    const ir = el('label', 'setrow');
    const isw = el('input', 'switch'); isw.type = 'checkbox'; isw.checked = NH.flagOf(S, 'offlineImages');
    isw.onchange = () => setSetting('offlineImages', isw.checked);
    ir.append(el('span', 'lbl', '挿絵を表示する'), isw);
    g.append(vr, fr, stepper('文字サイズ', 'size', 100, 80, 250, 10, (v) => v + '%'), stepper('行間', 'lh', 1.9, 1.2, 3, 0.1, (v) => v.toFixed(1)), ir);
    sh.append(g, el('p', 'hint', '閉じると反映されます'));
    sheetShow(sh, '表示', () => { sheetHide(sh); location.reload(); });
  }
}
