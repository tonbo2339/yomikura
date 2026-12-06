// list.html: 一覧の描画
// ---- 描画 ----
// 一覧全体を描き直す。タブ・絞り込み・並べ替え・上のカード・作品のカード・ヒントを、保存データから組み立て直す。
// 一覧を作り直すので、カード (やその中のボタン) にあったフォーカスは、作り直した同じ作品の同じ部品へ戻す
// (キーボード・TalkBack で操作している途中に、裏のデータの変更で描き直されても、読み上げの位置がページの先頭へ飛ばないように)
// 指の操作 (スワイプ・持ち上げ) の途中は、終わるまで待つ (指の下のカードを作り直すと、指が宙に浮く。gesture.js)
function render() {
  if (NHGesture.busy()) { NHGesture.whenIdle(render); return; }
  const a = document.activeElement;
  const keep = a && a.dataset && a.dataset.key && $('active').contains(a) ? { key: a.dataset.key, move: a.dataset.move || '', cls: a.className } : null;
  renderList();
  if (!keep || (document.activeElement && document.activeElement !== document.body)) return;
  const b = [...$('active').querySelectorAll('[data-key]')].find((x) => x.dataset.key === keep.key && (x.dataset.move || '') === keep.move && x.className === keep.cls);
  if (b) b.focus({ preventScroll: true });
}
function renderList() {
  const d = load();
  paintCheckRow(d);
  const shown = d.readLater.filter((x) => !NH.nsfwHides(d, x)); // NSFW モードがオンなら R18 の作品は出さない (データは消さない)
  const cnt = { update: shown.filter((x) => kindOf(x) === 'update').length, later: shown.filter((x) => kindOf(x) === 'later').length };
  const favOn = NH.favOn(d); // 設定「お気に入りを使う」がオフなら、タブも ★ も出さない
  if (!['update', 'later', 'fav', 'history'].includes(ui.tab) || (ui.tab === 'fav' && !favOn)) ui.tab = cnt.update ? 'update' : 'later';
  // 開いたとき (最初の 1 回だけ): 前回選んだタブが空で、もう一方に作品があるなら、そちらを開く (見えない作品に気づけるように)
  if (!ui.tabChecked) {
    ui.tabChecked = true;
    const other = ui.tab === 'update' ? 'later' : 'update';
    if (ui.tab !== 'history' && ui.tab !== 'fav' && !cnt[ui.tab] && cnt[other]) ui.tab = other;
  }
  // 更新を確認するサイトが 1 つも無いとき、またはその (対象の) どのサイトにもログインしていないときは、
  // 更新アイコンと、(更新の作品が無ければ)「未読の更新」の欄を出さない (ログインの有無は d.logins。Kotlin が写している)
  const canCollect = NH.collectAnyActive(d);
  $('checkRow').hidden = !canCollect;
  $('collect').hidden = !canCollect;
  const showUpdateTab = canCollect || cnt.update > 0;
  if (!showUpdateTab && ui.tab === 'update') ui.tab = 'later';

  // タブ
  const tabs = $('tabs'); tabs.innerHTML = '';
  [['update', '更新'], ['later', '後で読む'], ['fav', 'お気に入り'], ['history', '履歴']].filter(([k]) => (k !== 'update' || showUpdateTab) && (k !== 'fav' || favOn)).forEach(([k, label]) => {
    const b = setPressed(el('button', ui.tab === k ? 'on' : '', label), ui.tab === k);
    b.dataset.tab = k;
    if (k === 'fav') b.appendChild(el('span', 'n', String(NH.favsOf(d).filter((f) => !NH.nsfwHides(d, f)).length)));
    else if (k !== 'history') b.appendChild(el('span', 'n', String(cnt[k]))); // 履歴は増える一方で数に意味がないので出さない
    b.onclick = () => tabGo(k); // 中身を横に滑らせて切り替える (list/tabswipe.js)
    tabs.appendChild(b);
  });
  tabIndicator(tabs); // 選びの印を、今のタブ (動いている途中なら、その続き) に描く (list/tabswipe.js)

  // お気に入り・履歴のタブは専用の描画に任せ、ここから下の作品の一覧は作らない
  if (ui.tab === 'fav') { $('sortRow').hidden = true; syncSelect(null); return renderFav(d); }
  if (ui.tab === 'history') { $('sortRow').hidden = true; syncSelect(null); return renderHistory(d); } // 並べ替えは作品の一覧だけ
  // 絞り込み (このタブにある分だけ)。検索中も、いまのタブの中だけを探す
  const terms = queryTerms();
  const tabItems = shown.filter((x) => kindOf(x) === ui.tab);
  const inTab = tabItems.filter((x) => matchQuery(x, terms));
  // 絞り込みの選択肢は、検索で絞る前の、このタブの作品から求める (検索の言葉に合う作品が無い間に、サイト・連載状態・ジャンルの絞り込みが外れて、検索をやめても戻らないため)
  const sites = [...new Set(tabItems.map(NH.siteKey))]; // R18 はノクターンなどに分ける
  const stats = STATUS_CHIPS.filter(([k]) => tabItems.some((x) => x.status === k)); // 連載状態が分かっている作品があるものだけ
  const tags = [...new Set(tabItems.flatMap(NH.tagsOf))];
  if (ui.site && !sites.includes(ui.site)) ui.site = '';
  if (ui.status && !stats.some(([k]) => k === ui.status)) ui.status = '';
  if (ui.tag && !tags.includes(ui.tag)) ui.tag = '';
  const fl = $('filters'); fl.innerHTML = '';
  if (sites.length > 1 || tags.length || stats.length) {
    const f = chipAdder(fl);
    f('すべて', !ui.site && !ui.tag && !ui.status, () => { ui.site = ''; ui.tag = ''; ui.status = ''; render(); });
    stats.forEach(([k, label]) => f(label, ui.status === k, () => { ui.status = ui.status === k ? '' : k; render(); }));
    if (sites.length > 1) sites.forEach((s) => f(NH.siteLabel({ site: s }), ui.site === s, () => { ui.site = ui.site === s ? '' : s; render(); }, s));
    tags.forEach((t) => f('# ' + t, ui.tag === t, () => { ui.tag = ui.tag === t ? '' : t; render(); }));
  }
  fl.hidden = !fl.childElementCount;

  // 並べ替えを適用して、いまのタブ・絞り込みに合う作品だけを並べる
  const mode = sortMode(d);
  const visible = sortItems(inTab.filter((x) => (!ui.site || NH.siteKey(x) === ui.site) && (!ui.tag || NH.tagsOf(x).includes(ui.tag)) && (!ui.status || x.status === ui.status)), mode);
  // 並べ替えの欄 (選ぶと設定に覚える)
  const sel = $('sortSel');
  if (!sel.dataset.ready) {
    sel.dataset.ready = '1';
    SORTS.forEach(([k, label]) => sel.appendChild(el('option', '', label)).value = k);
    sel.addEventListener('change', () => { NH.setSetting('listSort', sel.value); render(); });
  }
  sel.value = mode;
  syncSelect(visible);
  $('sortRow').hidden = inTab.length < 2; // 並べる作品が 2 つ以上あるときだけ
  // 上のカードと作品の一覧の置き場を、空にして作り直す準備をする
  const hero = $('hero'); hero.innerHTML = '';
  const root = $('active'); root.innerHTML = '';

  // 作品が無いときは、検索・絞り込み・タブの理由に合った空の画面を出す
  if (!visible.length) {
    if (terms.length && !inTab.length) {
      const b = el('button', 'btn', '検索をやめる'); b.onclick = () => closeSearch();
      root.appendChild(emptyState('search', '「' + ui.q.trim() + '」に一致する作品がありません', '別の言葉や、サイト名・連載状態でも探せます', b));
    } else if (inTab.length) {
      root.appendChild(emptyState('search', '条件に合う作品がありません', '絞り込みを解除してください'));
    } else if (ui.tab === 'update') {
      const b = el('button', 'btn primary', '更新を確認'); b.onclick = collect; // (この欄が出るのは更新を確認できるときだけ)
      root.appendChild(emptyState('inbox', 'しおりの作品の更新はありません', 'ブックマーク・しおり・フォローから未読を取り込みます', b));
    } else {
      root.appendChild(emptyState('book', '「後で読む」リストは空です', 'ランキングや検索結果の「＋ 後で読む」で追加できます'));
    }
  } else {
    // 上のカードは「さっきまで読んでいた作品の続き」。読んだ形跡が無ければ、リストの先頭 (次に読む)。
    // 絞り込み中は、絞り込んだ中から選ぶ (絞り込みなしなら、どちらのタブの作品でもよい)
    // 検索中は、結果を見やすくするため上のカードは出さない
    if (!terms.length) {
      const resume = NH.flag(d, 'heroResume'); // 設定: さっきまで読んでいた作品を出す
      const pick = (resume ? lastRead(d, isNarrowed() ? visible : shown) : null) || visible[0];
      hero.appendChild(heroCard(d, pick, visible.filter((x) => x !== pick).length, visible));
    }
    // カードの見た目 (設定 → リスト)。D・E は一覧を 1 枚の面にまとめるので、グループの箱に入れる (ヒントは箱の外)
    const style = cardStyleOf((d.settings || {}).listCard);
    const into = cardGrouped(style) ? root.appendChild(el('div', 'cv-group')) : root;
    visible.forEach((it) => into.appendChild(card(d, it, visible)));
  }
  ui.visible = visible;

  // ヒントは 1 画面に 1 枚だけ (カードが積み重ならないように、「わかった」を押すと、次にこのタブを開いたとき次のヒントが出る): 足し方 → スワイプ・長押し (作品があるとき) → 更新タブの出し方 (ログイン前のとき)
  if (ui.tab === 'later') {
    const next = ['list-later', visible.length ? 'list-gestures' : '', showUpdateTab ? '' : 'list-login'].find((id) => id && NH.hintDue(id));
    if (next) showHint(root, next);
  } else if (ui.tab === 'update') showHint(root, 'list-update');
  $('qCount').textContent = terms.length ? visible.length + ' 件' : '';
  paintSelect(); // カードを作り直したあとにも、選んだ作品のチェックを付ける (syncSelect の時点では、まだ古いカード)
}
