// list.html: 作品の操作シート (メモ・ジャンル・並び替え・削除・保存など)
// ---- 操作シート ----
// 作品の操作シートを開き、メモ・タグ・並べ替え・オフライン・削除などのボタンを組み立てる
function openSheet(key) {
  const d = load();
  const it = d.readLater.find((x) => x.key === key);
  if (!it) return;
  const sh = $('sheet'); sh.innerHTML = '';
  ui.sheetKey = key;
  ui.sheetVer = dataVersion(); // 閉じたとき、保存データが変わっていなければ描き直さない
  sh.appendChild(el('div', 'grip'));
  sh.appendChild(el('h2', '', NH.titleOf(it)));
  const sub = el('div', 'sheet-sub');
  sub.append(el('span', 'dot ' + it.site), document.createTextNode(NH.siteLabel(it) + ' ・ ' + (kindOf(it) === 'update' ? '更新' : '後で読む')));
  sh.appendChild(sub);

  const acts = el('div', 'actions');
  // 操作の前に書きかけのメモとジャンルを保存する (後にすると「元に戻す」の表示が消えるため先に)
  // 操作ボタン 1 つを作る。押したらシートを閉じてから fn を実行する
  const act = (icon, label, fn, into = acts) => {
    const b = el('button', 'action'); b.innerHTML = svg(icon); b.appendChild(el('span', '', label));
    b.onclick = () => { closeSheet(true); fn(); };
    into.appendChild(b);
  };
  // 作品を開く操作 (カードを押すと続きから開くので、目次と 1 話からはここに置く。短編は目次も 1 話目も無い)
  const st = NH.readState(d, it);
  const firstUrl = !st.short && NH.firstEpUrl(it.site, it.id, it.url);
  if (!st.short) {
    const go = el('div', 'actions');
    act('toc', '目次', () => openWork(d, it, ui.visible, true), go);
    if (firstUrl) act('play', '1 話から読む', () => openFirst(d, it, ui.visible), go);
    sh.appendChild(go);
  }
  if (sortMode(d) === 'manual') { act('top', '先頭へ', () => toTop(key)); act('bottom', '末尾へ', () => toBottom(key)); } // ほかの並べ替えでは、動かしても表示が変わらないので出さない
  act('swap', kindOf(it) === 'update' ? '後で読むへ' : '更新へ', () => switchKind(key));
  const itemWork = { site: it.site, id: it.id, url: it.url };
  const faved = NH.isFav(d, itemWork);
  if (NH.favOn(d)) act(faved ? 'starOn' : 'star', faved ? 'お気に入りから外す' : 'お気に入りに追加', () => favToggle(itemWork, it.title, it.status));
  sh.appendChild(acts);

  // オフライン保存: 保存してあれば「オフラインで読む」、無ければ「オフラインに保存」。どちらも追加・更新の保存ができる
  const workUrl = NH.workUrl(it.site, it.id, it.url);
  if (NH.off.available() && workUrl) {
    // 話が 1 つも無い (保存が途中で止まった・空の) ときは、読むボタンを出さず「オフラインに保存」にする
    const savedEps = ((NH.off.meta(it.site, it.id) || {}).eps || []).length;
    const row = el('div', 'actions');
    // 読むは、カードを押したとき (続きから) と同じく、保存した本文の続きの話を開く (保存した目次は、読む画面の「目次」から)
    if (savedEps) act('book', 'オフラインで読む (' + savedEps + ' 話)', () => (location.href = NH.savedResumeUrl(d, key) || NH.savedUrl(key)), row);
    act('download', savedEps ? '追加・更新を保存' : 'オフラインに保存', () => openUrl(workUrl + '#nh-save'), row);
    sh.appendChild(row);
  }

  sh.appendChild(el('div', 'field-label', 'メモ'));
  const ta = el('textarea'); ta.placeholder = '気になった点、おすすめされた理由など'; ta.value = it.memo || '';
  sh.appendChild(ta);
  sh.appendChild(el('div', 'field-label', 'ジャンル・タグ'));
  // タグの入力欄 (list/taginput.js)。チップで出て、区切りで増え、× で消える
  const ti = tagInput(NH.tagsOf(it), 'tagList');
  sh.appendChild(ti.el);
  const row = el('div', 'tag-row');
  const tagsNow = () => ti.get();
  const paintChips = () => row.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', ti.has(x.textContent)));
  PRESET_TAGS.forEach((t) => {
    const b = el('button', 'chip' + (ti.has(t) ? ' on' : ''), t);
    // 押すたびに、そのタグを入れる / 外す (ほかのタグはそのまま)
    b.onclick = () => ti.toggle(t);
    row.appendChild(b);
  });
  ti.onchange = paintChips;
  sh.appendChild(row);

  const dr = el('div', 'sheet-actions');
  const del = el('button', 'btn danger', '削除'); del.onclick = () => { remove(key); closeSheet(); };
  const ok = el('button', 'btn primary', '保存');
  ok.onclick = () => closeSheet(true);
  dr.append(del, ok);
  sh.appendChild(dr);
  // まとめて削除する選択モードへ (この作品を選んだ状態で始める)
  if (ui.visible.length > 1) {
    const many = el('button', 'btn block sheet-many', '複数の作品を選んで削除');
    // シートは履歴を戻して閉じる (closeSheet)。戻り終えてから始める (先に始めると、履歴のスクロールの復元で、合わせた位置がずれる)
    many.onclick = () => {
      const start = () => requestAnimationFrame(() => beginSelect(key));
      if (history.state && history.state.nhSheet) addEventListener('popstate', start, { once: true }); else start();
      closeSheet(true);
    };
    sh.appendChild(many);
  }

  // 外側のタップや「戻る」で閉じたときも、メモとジャンルは保存する
  ui.sheetSave = () => {
    const tag = tagsNow().join(' ');
    const memo = ta.value.trim();
    const memoChanged = memo !== (it.memo || '');
    const tagChanged = tag !== NH.tagsOf(it).join(' ');
    // 触った項目だけ書く (開いている間に裏の更新で変わった、もう一方の項目を古い値で上書きしない)
    if (memoChanged || tagChanged) patch(key, (x) => { if (memoChanged) x.memo = memo; if (tagChanged) x.tag = tag; });
  };
  sheetShow(sh, NH.titleOf(it), () => closeSheet(true));
  history.pushState({ nhSheet: true }, ''); // Android の「戻る」でシートだけ閉じるため
}
// シートを閉じる。履歴に積んだ分を戻し、popstate で実際に隠す
function closeSheet(saveEdits) {
  if (saveEdits && ui.sheetSave) ui.sheetSave();
  ui.sheetSave = null;
  if (history.state && history.state.nhSheet) history.back(); else hideSheet();
}
// 保存データの版 (書くたびに進む)。窓口が無い (ブラウザでの確認など) ときは null = 分からない
const dataVersion = () => (window.NHStore && NHStore.version ? NHStore.version() : null);
// シートを実際に隠す (書きかけのメモ・タグを保存し、一覧を描き直して、開いたカードへフォーカスを戻す)
// 開いている間に保存データが変わっていなければ (見ただけで閉じた)、一覧は描き直さない (描き直しは 15〜40ms かかる)
function hideSheet() {
  if (ui.sheetKey == null && !$('sheet').classList.contains('show')) return; // シートを開いていない (ほかの理由の popstate) ときは、描き直さない
  if (ui.sheetSave) { ui.sheetSave(); ui.sheetSave = null; }
  const key = ui.sheetKey; ui.sheetKey = null;
  const v = dataVersion();
  sheetHide($('sheet'));
  if (v == null || v !== ui.sheetVer) render();
  // render() で一覧を作り直すので、シートを開いたカードのメニューボタンへフォーカスを戻す (カードが無くなっていれば戻さない)
  if (key && document.activeElement === document.body) {
    const b = [...$('active').querySelectorAll('[data-key]')].find((x) => x.dataset.key === key);
    if (b) b.focus({ preventScroll: true });
  }
}
// Android の「戻る」などで履歴が戻ったとき、開いているシートを隠す
window.addEventListener('popstate', hideSheet);
