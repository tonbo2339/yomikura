// ランキング・検索の一覧の「☆ お気に入り」ボタン (サイト上の画面。ui-list.js が呼ぶ)。同じ作品が 1 ページに何度も出るので、押したら同じ作品のボタンを全部そろえる。
// お気に入りへの追加・削除の規則は core/favorites.js (NH.toggleFav)。ここは、ボタンの見た目と、押したあとのお知らせ・元に戻すだけ。
// ctx = {mk, onChip (クリックの定型: 押しても下のリンクは反応させない), burst (押したときの動き。ui-list-burst.js)}。戻り値: {create}
window.NH_UI_LIST_FAV = function (ctx) {
  const { mk, onChip, burst } = ctx;
  const btnsOf = new Map(); // 作品のキー → [ボタン]
  // ボタンの印 (★ / ☆) と aria-pressed を、on に合わせて描く
  const paintBtn = (btn, on) => {
    burst.label(btn, on ? '★' : '☆', 'お気に入り');
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  };
  // 同じ作品のボタンを全部、on に合わせる
  const paintKey = (key, on) => (btnsOf.get(key) || []).forEach((b) => { if (b.isConnected) paintBtn(b, on); });

  // お気に入りに足す / 外す (押したとき)。外したときは「元に戻す」を出す
  function toggle(work, entry, title) {
    let r = null; // NH.update がやり直しても、最後に決めた結果を使う。書かなかったときは null のまま
    NH.update((d) => { r = NH.toggleFav(d, work, title, entry.status); });
    // 保存データを読めなかった / 保存できなかったときは、変更を出さない
    if (!r) { NH.toast('保存データを読めないため、変更できませんでした'); return; }
    if (NH.updateGaveUp) { NH.toast('保存できませんでした。もう一度お試しください'); return; }
    // 外したときは「元に戻す」を出す
    const undo = r.removed && { label: '元に戻す', fn: () => {
      NH.update((d) => NH.restoreFav(d, r.removed));
      if (NH.updateGaveUp) { NH.toast('保存できませんでした。もう一度お試しください'); return; } // 戻せなかったときは ★ を付けない
      paintKey(entry.key, true);
    } };
    NH.toast(r.result === 'removed' ? 'お気に入りから外しました' : 'お気に入りに追加しました', undo || undefined);
    paintKey(entry.key, r.result !== 'removed');
    // 押した作品のボタン全部で、動きを再生する
    (btnsOf.get(entry.key) || []).forEach((b) => { if (b.isConnected) burst.play(b, r.result !== 'removed'); });
  }

  // 1 作品ぶんのボタン。on = 「お気に入り済み」と出すか
  function create(work, entry, title, on) {
    const btn = mk('button', 'nh-chip nh-chip-fav');
    onChip(btn, () => toggle(work, entry, title));
    btnsOf.set(entry.key, (btnsOf.get(entry.key) || []).filter((b) => b.isConnected).concat(btn));
    paintBtn(btn, on);
    return btn;
  }
  return { create };
};
