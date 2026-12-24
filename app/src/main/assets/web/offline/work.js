// offline.html: 作品の目次
// ---- 作品の目次 ----
// 作品の目次を描く (続きから・最初からのボタン、保存した話の一覧、戻ったときのスクロール位置の復元)
async function work(key) {
  const { site, id } = NH.splitKey(key);
  let meta;
  try { meta = await source.meta(site, id); } catch (e) { return showError(e.message); }
  if (!meta) return toLibrary();
  const eps = meta.eps || [];
  const d = load();
  const p = (d.progress || {})[key];
  root.innerHTML = '';
  root.appendChild(backNav());
  const head = el('header', 'page-head');
  const hd = el('div'); hd.append(el('h1', '', meta.title), el('div', 'sub', NH.siteLabel(meta) + ' ・ ' + eps.length + (meta.total ? ' / ' + meta.total : '') + ' 話を' + (SRC ? EXT.srcLabel : '') + '保存'));
  head.appendChild(hd); root.appendChild(head);
  head.querySelector('h1').style.fontSize = '24px';

  // 続きから: 読書位置の話が保存してあればそこ、読了なら次の話、無ければ最初 (リストの「オフラインで読む」と同じ = NH.savedResumeIndex)
  const cur = p ? eps.findIndex((e) => e.ep === p.ep) : -1;
  const start = NH.savedResumeIndex(eps, p);
  const row = el('div', 'actions-row');
  if (eps.length) {
    const rd = el('button', 'btn primary', p && cur >= 0 ? '続きから読む' : '最初から読む');
    rd.onclick = () => { rememberTocY(key); location.href = withUp(here(key, eps[start].ep), 'toc'); };
    row.appendChild(rd);
  }
  if (!SRC) { // 外の作品は、読むのと消すだけ (保存し直すのは端末の作品で)
    const more = el('button', 'btn tonal', '追加・更新を保存');
    more.onclick = () => openUrl(meta.url + '#nh-save');
    const del = el('button', 'btn danger', '削除');
    del.onclick = () => ask('「' + meta.title + '」を削除', '削除', () => { NH.off.remove(site, id); toLibrary(); }, 'この作品の保存データを端末から消します。');
    row.append(more);
    EXT.tocButtons(site, id, meta.title).forEach((b) => row.appendChild(b));
    row.appendChild(del);
  } else {
    EXT.remoteTocButtons(site, id, meta.title).forEach((b) => row.appendChild(b));
  }
  root.appendChild(row);

  // 保存した話の一覧。読書位置の話には、読了か読んだ割合を出す。
  // 読書位置の話より前の話と、読み終えた読書位置の話は、読んだ話として薄くする (読書位置の話が保存に無ければ、どれも薄くしない)
  const g = addGroup(root, '保存した話');
  eps.forEach((e, i) => {
    const c = el('button', 'cell ep' + (cur >= 0 && (i < cur || (i === cur && p.done)) ? ' read' : ''));
    const t = (e.title || '').normalize('NFKC').trim();
    c.append(el('span', 'text ep-title', !t ? (i + 1) + ' 話' : /^\d+$/.test(t) ? t + ' 話' : e.title)); // 題名が番号だけ (「２」) の作品は「2 話」
    if (p && p.ep === e.ep) c.appendChild(el('span', 'state', p.done ? '読了' : Math.round(p.y * 100) + '%'));
    c.onclick = () => { rememberTocY(key); location.href = withUp(here(key, e.ep), 'toc'); };
    g.appendChild(c);
  });
  // 本文から戻ったときは、出ていった位置へ (描き終えたあとでないと、高さが足りず動けない)
  const y = takeTocY(key);
  if (y > 0) { window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); }
}
