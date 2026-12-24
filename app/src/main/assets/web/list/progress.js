// list.html: 読書位置と読み具合の表示・作品を開く先
// ---- 読書位置と読み具合 ----
const progressOf = NH.progressOf; // 更新取得のあとに読んでいなければ使わない
// (読み具合の文 stateView・割合の文字 pctText・読み具合と進みの棒の部品 cvProgress は card-view.js。保存した作品の一覧と共通)
// 読み具合の欄: 文と割合の行、その下に進みの棒
const progressBlock = (st, cls) => cvProgress(stateView(st), cls);
// 連載の作品で「続きから」と「目次」を選ぶボタン (短編は目次が無いので出さない)
function goButtons(d, it, list, st) {
  const row = el('div', 'go');
  const resume = el('button', 'go-btn primary');
  resume.innerHTML = svg('play');
  // 押したときに開く先と合わせる (1 話目の URL が分からないサイトは、作品のページを開くので「読みはじめる」)
  const label = st.started ? (st.finished ? '最新話を開く' : '続きから') : NH.firstEpUrl(it.site, it.id) ? '1 話から読む' : '読みはじめる';
  resume.appendChild(el('span', '', label));
  resume.onclick = (e) => { e.stopPropagation(); openWork(d, it, list); };
  const toc = el('button', 'go-btn');
  toc.innerHTML = svg('toc');
  toc.appendChild(el('span', '', '目次'));
  toc.onclick = (e) => { e.stopPropagation(); openWork(d, it, list, true); };
  row.append(resume, toc);
  return row;
}

// 絞り込み (サイト・タグ・連載状態) か検索をしているか
const isNarrowed = () => !!(ui.site || ui.tag || ui.status || queryTerms().length);

// 作品を開く。絞り込み・検索中か、自分で並べた順以外で並べているなら、いま並んでいる順を控えて、読了のあとはその続きを次の作品にする
// (どちらでもなければ控えを消す。次の作品はリストの順になる)
// toc = 目次 (作品のトップ) を開く。まだ読み始めていない連載は 1 話目から (1 話目の URL が分かるサイトだけ)
function openWork(d, it, list, toc) {
  keepReadSeq(d, list);
  openUrl(toc ? tocTarget(it) : startTarget(d, it) || openTarget(d, it));
}
// 読んだあとの「次の作品」の並びを控える (絞り込み・検索中か、自分で並べた順以外のときだけ。そうでなければ消す)
function keepReadSeq(d, list) {
  const keep = (isNarrowed() || sortMode(d) !== 'manual') && list;
  NH.update((x) => NH.setReadSeq(x, keep ? list.map((y) => y.key) : null));
}
// 1 話目から読む (⋯ のメニュー。1 話目の URL が分かるサイトだけ)
function openFirst(d, it, list) {
  keepReadSeq(d, list);
  openUrl(NH.firstEpUrl(it.site, it.id, it.url));
}
function startTarget(d, it) {
  const st = NH.readState(d, it);
  if (st.started || st.short || navigator.onLine === false) return null;
  return NH.firstEpUrl(it.site, it.id, it.url);
}
// 目次の開く先。通信できないとき、オフライン保存のある作品は保存した目次
function tocTarget(it) {
  const online = NH.workUrl(it.site, it.id, it.url) || it.url;
  if (navigator.onLine !== false || !NH.off.available() || !NH.off.meta(it.site, it.id)) return online;
  return NH.savedUrl(it.key);
}

// 開く先。通信できないとき、オフライン保存のある作品は保存した本文で開く (続きの話が保存してあればそこから。core/offline-api.js の NH.savedResumeUrl)。
// ⋯ のメニューの「オフラインで読む」は、通信できるときも NH.savedResumeUrl を開く
function openTarget(d, it) {
  const online = resumeUrl(d, it);
  if (navigator.onLine !== false || !NH.off.available()) return online;
  return NH.savedResumeUrl(d, it.key) || online;
}
// お気に入り・履歴の作品を開く先: リストにあれば「続きから」、無ければ読んだ話か作品の URL (x = {key, site, id, url?, siteUrl?})。
// 通信できないときは、リストのカードと同じく、オフライン保存のある作品は保存した本文で開く (openTarget)
function workOpenUrl(d, x) {
  const it = d.readLater.find((y) => y.key === x.key);
  if (it) return openTarget(d, it);
  const { site, id } = NH.splitKey(x.key);
  return openTarget(d, { key: x.key, site, id, url: x.url || x.siteUrl || NH.workUrl(site, id) });
}
