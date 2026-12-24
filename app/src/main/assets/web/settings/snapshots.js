// ---- データの管理: 復元ポイント (保存データの自動の控え。いつ控えるか・何を残すかは Kotlin の DataSafety / SnapshotStore) ----
// 画面での名前は「復元ポイント」(手で書き出す「バックアップ」と区別する。Gemini と決めた)。コードの中では「控え」(snapshot) と呼ぶ
const CAN_SNAP = !!(window.NHStore && NHStore.snapshots);
// 控えの理由の表示名 (SnapshotStore.REASON_*)
const SNAP_REASONS = { auto: '定期作成', update: 'アプリの更新の前', import: 'バックアップの読み込みの前', shrink: 'データが半分以下に減る前', restore: '復元ポイントから戻す前' };
// 控えの一覧 (新しい順)。読めなければ空
function snapshotList() {
  if (!CAN_SNAP) return [];
  try { const a = JSON.parse(NHStore.snapshots()); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
// 控えの日時 (リストの「前回の確認 12/6 00:37」と同じ形)
const snapWhen = (at) => { const t = new Date(at); return (t.getMonth() + 1) + '/' + t.getDate() + ' ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
// 控えの中の数
const snapCounts = (s) => 'リスト ' + s.list + '・お気に入り ' + s.fav + '・閲覧履歴 ' + s.hist;
// 控えの一覧を描く (行を押すと、その控えに戻す)
function paintSnapshots() {
  const box = $('snapshotList'), list = snapshotList();
  box.textContent = '';
  $('deleteSnapshots').hidden = !list.length;
  if (!list.length) { box.appendChild(el('div', 'cell', '復元ポイントはまだありません')); return; }
  list.forEach((s) => {
    const b = el('button', 'cell'), t = el('span', 'text', snapWhen(s.at) + ' ' + (SNAP_REASONS[s.reason] || s.reason));
    t.appendChild(el('small', '', snapCounts(s)));
    b.appendChild(t);
    b.onclick = () => restoreSnapshot(s);
    box.appendChild(b);
  });
}
// 保存データ d の中身を、全部 o に置き換える (d を書き換えるだけ。NH.update の中で使う)。設定は fixSettings で整える (o に無ければ空から)
function replaceData(d, o, fixSettings) {
  Object.keys(d).forEach((k) => { delete d[k]; });
  const s = o.settings && typeof o.settings === 'object' && !Array.isArray(o.settings) ? o.settings : {};
  Object.assign(d, o, { settings: fixSettings(s) });
}
// 控え s に戻す: 確認してから、いまの内容を控え (戻す前)、保存データ全体を控えの中身に置き換える
function restoreSnapshot(s) {
  ask(snapWhen(s.at) + ' の復元ポイント (' + snapCounts(s) + ') に戻します。', '戻す', () => {
    let o = null;
    try { o = JSON.parse(NHStore.snapshotData(s.name)); } catch (e) { /* 読めない */ }
    if (!NH.isObj(o)) { snack('この復元ポイントを読み込めませんでした'); paintSnapshots(); return; }
    // いまの内容も控える (戻したのを、もう一度戻せるように)。取れなくても (空き容量が無いなど) 戻すが、そのことを知らせる
    const kept = NHStore.takeSnapshot('restore');
    // 設定はバックアップの読み込みと同じに整える (初回の画面をもう一度出さない・アイコンの「後で」の予約は戻さない)
    NH.update((d) => replaceData(d, o, NH.restoredSettings), { force: true }); // いまの保存データが読めなくても、置き換えられるように
    if (NH.updateGaveUp) { snack('戻せませんでした。もう一度お試しください'); return; }
    flashNext(snapWhen(s.at) + ' の復元ポイントに戻しました' + (kept ? '' : ' (戻す前の復元ポイントを作成できませんでした)'));
    location.replace('settings.html'); // 設定をメモリに持っているので、読み直す
  }, '現在のリスト・設定・閲覧履歴などは、その時点の内容に置き換わります。戻す前の内容は「' + SNAP_REASONS.restore + '」として残ります。');
}
// 「すべての復元ポイントを削除」: 確認してから全部消す
$('deleteSnapshots').onclick = () => ask('すべての復元ポイントを削除します。リスト・設定などのいまの内容は消えません。', '削除', () => {
  if (CAN_SNAP && NHStore.deleteSnapshots()) snack('すべての復元ポイントを削除しました');
  paintSnapshots();
});
ON_SHOW.snapshots = paintSnapshots;
