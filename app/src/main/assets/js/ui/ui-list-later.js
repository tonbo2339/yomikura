// ランキング・検索の一覧の「＋ 後で読む」ボタン (サイト上の画面。ui-list.js が呼ぶ)。
// 同じ作品が 1 ページに何度も出る (ノクターンのランキングトップの日間・週間・月間など) ので、押したら同じ作品のボタンを全部そろえる。
// リストへの追加・削除の規則は core/list-model.js (NH.toggleLater など)。ここは、ボタンの見た目と、押したあとのお知らせ・元に戻すだけ。
// ctx = {mk, onChip (クリックの定型: 押しても下のリンクは反応させない), burst (押したときの動き。ui-list-burst.js)}。戻り値: {create, refresh}
window.NH_UI_LIST_LATER = function (ctx) {
  const { mk, onChip, burst } = ctx;
  const btnsOf = new Map(); // 作品のキー → [ボタン]
  // ボタンの印と文字を、on (追加済み) に合わせて描く
  const paintBtn = (btn, on) => {
    if (on) burst.label(btn, '✓', 'リストに追加済み'); else burst.label(btn, '＋', '後で読む');
    btn.classList.toggle('on', on);
  };
  // key の作品のボタンを全部 on / off の見た目にする (画面から外れたボタンは飛ばす)
  const paintKey = (key, on) => (btnsOf.get(key) || []).forEach((b) => { if (b.isConnected) paintBtn(b, on); });
  // 「後で読む」にある作品だけ「追加済み」にする (「更新」の作品は押すと「後で読む」へ移す)
  const isOn = (d, work) => NH.inLater(d, work);
  // 作品のボタン全部の見た目を、リストの状態に合わせる
  const refresh = (work) => paintKey(NH.workKey(work), isOn(NH.load(), work));
  // 押した直後に、同じ作品のボタンの印を動かす (押したことが手応えとして分かるように。最初の表示や元の状態への描き直しでは動かさない)。on = 追加 / 移す
  const pop = (key, on) => (btnsOf.get(key) || []).forEach((b) => { if (b.isConnected) burst.play(b, on); });

  // ボタンを押した: リストに足す / 外す。外したときは「元に戻す」を出す (メモ・タグなどもそのまま戻す)
  function toggle(work, entry, title) {
    let r = null; // NH.update がやり直したときのために、fn の中で決め直す。書かなかったときは null のまま
    NH.update((d) => { r = NH.toggleLater(d, work, title, entry.status); });
    // 保存データを読めなかった / 保存できなかったときは、変更を出さない
    if (!r) { NH.toast('保存データを読めないため、変更できませんでした'); return; }
    if (NH.updateGaveUp) { NH.toast('保存できませんでした。もう一度お試しください'); return; }
    // 外したときは「元に戻す」を出す (メモ・タグなどもそのまま戻す)
    const undo = r.removed && { label: '元に戻す', fn: () => {
      NH.update((d) => NH.restoreItem(d, r.removed));
      if (NH.updateGaveUp) NH.toast('保存できませんでした。もう一度お試しください'); // 戻せなかったときは、そう知らせる (ボタンは保存データのとおりに描く)
      refresh(work);
    } };
    NH.toast(r.result === 'moved' ? '「後で読む」に移しました' : r.result === 'added' ? '「後で読む」に追加しました' : 'リストから外しました', undo || undefined);
    refresh(work);
    pop(NH.workKey(work), !!isOn(NH.load(), work));
  }

  // 1 作品ぶんのボタンを作る。on = 「追加済み」と出すか。同じ作品のボタンとして控える
  function create(work, entry, title, on) {
    const btn = mk('button', 'nh-chip');
    onChip(btn, () => toggle(work, entry, title));
    btnsOf.set(entry.key, (btnsOf.get(entry.key) || []).filter((b) => b.isConnected).concat(btn));
    paintBtn(btn, on);
    return btn;
  }

  return { create, refresh };
};
