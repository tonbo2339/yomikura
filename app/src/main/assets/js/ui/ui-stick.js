// Yomikura サイトの画面 (stick): 状態バーの下に潜った、上に追従する部品 (サイトのヘッダー・タブ) を、潜った分だけ下げる。
// 「状態バーを残して広げる」で上のタブバーをスクロールで隠すと、ページが画面の一番上まで上がり、ヘッダーの上の段 (ロゴ・ボタン) が時計の後ろに隠れていた。
// アプリ (StatusTuck.kt) が、ページが状態バーの下に潜っている量 (CSS の px) を window.nhStatusTop(px) で知らせる。
// このスクリプトより先に知らせが来たときは window.__nhStatusTop に置いてあるので、読み込んだときにそれを使う。
// 下げる部品はサイトごとのセレクター (sites.js の stick)。下げ始めるときに元の top を測り、潜った量を足した値を style に書く (0 に戻ったら元の書き方に戻す)。
window.NH.define('stick', function (NH) {
  const site = (window.NH_SITES || {})[window.NH_siteKeyOf(location.hostname)];
  const sel = (site && site.stick) || '';
  // いま下げている部品 → 下げる前の { top: 計算した top (px), inline: style に書いてあった top, prio: その !important }。
  // 下げていない間は覚えない (サイトが top を変えることがある (画面の回転など) ので、下げ始めるたびに測り直す)
  const moved = new Map();

  // 部品を元の書き方に戻す
  function restore(b, el) {
    if (b.inline) el.style.setProperty('top', b.inline, b.prio);
    else el.style.removeProperty('top');
  }

  // 潜った量 px (0 以上の整数) に合わせて、部品を下げる / 戻す
  function apply(px) {
    // ページの中の移動 (カクヨム) で作り直されて外れた部品は、もう触らない
    for (const el of moved.keys()) if (!el.isConnected) moved.delete(el);
    if (px <= 0) { moved.forEach(restore); moved.clear(); return; }
    document.querySelectorAll(sel).forEach((el) => {
      let b = moved.get(el);
      if (!b) {
        const cs = getComputedStyle(el);
        // 固定・追従していない部品 (同じセレクターでも、ページによっては流れの中に置く作り。カクヨムのレビューのページのヘッダー) は動かさない
        if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
        const top = parseFloat(cs.top);
        if (!Number.isFinite(top)) return; // top が auto (下に付く部品など) は動かさない
        b = { top, inline: el.style.getPropertyValue('top'), prio: el.style.getPropertyPriority('top') };
        moved.set(el, b);
      }
      el.style.setProperty('top', (b.top + px) + 'px', 'important');
    });
  }

  const take = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
  window.nhStatusTop = (v) => { if (sel) apply(take(v)); };
  if ('__nhStatusTop' in window) {
    const v = window.__nhStatusTop;
    try { delete window.__nhStatusTop; } catch (e) { window.__nhStatusTop = undefined; }
    window.nhStatusTop(v);
  }
});
