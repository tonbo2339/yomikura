// ---- データの管理: バックアップ ----
// ファイルの形と項目は core/backup.js の NH.BACKUP_PARTS / NH.backupJson
const BACKUP = NH.BACKUP_PARTS;
const BACKUP_COUNT = {
  settings: (d) => Object.keys(d.settings || {}).length + ' 項目',
  list: (d) => (d.readLater || []).length + ' 作品',
  progress: (d) => Object.keys(d.progress || {}).length + ' 作品',
  history: (d) => (d.history || []).length + ' 作品',
  favorites: (d) => (d.favorites || []).length + ' 作品',
  mute: (d) => { const m = NH.muteOf(d), b = NH.blockOf(d); return (m.words.length + m.tags.length + m.authors.length) + ' 件' + (NH.hasBlock(d) ? '・ブロック ' + (b.works.length + b.words.length + b.authors.length) + ' 件' : ''); },
};
const exportSel = new Set(BACKUP.map((b) => b[0]));
// 今日の日付を YYYYMMDD の文字にする (ファイル名用)
const dayStamp = () => { const t = new Date(); return t.getFullYear() + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0'); };
// 書き出す項目の一覧を描く (種類ごとのスイッチと件数。書き出すボタンの有効・無効も決める)
function paintExport() {
  const d = load(), box = $('exportList');
  box.innerHTML = '';
  BACKUP.forEach(([k, label]) => {
    box.appendChild(switchRow(label, exportSel.has(k), (on) => { on ? exportSel.add(k) : exportSel.delete(k); paintExport(); }, BACKUP_COUNT[k](d)));
  });
  $('exportOne').disabled = $('exportMany').disabled = !exportSel.size || !(window.NHStore && NHStore.exportFiles);
}
// 書き出す 1 ファイル分 ({name, text}) を作る
const backupFile = (keys, name) => ({ name, text: NH.backupJson(load(), keys, CURRENT) });
// 書き出す項目のうち、選ばれているものを BACKUP の順で返す
const chosen = () => BACKUP.map((b) => b[0]).filter((k) => exportSel.has(k));
// 「1 つのファイルで書き出す」: 選んだ項目を 1 つのファイルにまとめる
$('exportOne').onclick = () => {
  const keys = chosen(); if (!keys.length) return;
  const label = keys.length === BACKUP.length ? 'all' : keys.join('-');
  NHStore.exportFiles('one', JSON.stringify([backupFile(keys, NH.BACKUP_APP + '-' + label + '-' + dayStamp() + '.json')]));
};
// 「項目ごとに書き出す」: 選んだ項目を、項目ごとに別のファイルにする
$('exportMany').onclick = () => {
  const keys = chosen(); if (!keys.length) return;
  NHStore.exportFiles('many', JSON.stringify(keys.map((k) => backupFile([k], NH.BACKUP_APP + '-' + k + '-' + dayStamp() + '.json'))));
};
// 書き出しの結果をアプリから受け、メッセージを出す
window.nhBackupResult = (json) => { const r = JSON.parse(json); snack(r.message); };
// 「読み込む」: アプリのファイル選択を開く (古い版では案内だけ出す)
$('importBtn').onclick = () => { if (window.NHStore && NHStore.importFiles) NHStore.importFiles(); else snack('このバージョンでは読み込めません'); };

// 読み込み: 選んだファイル (複数可) の中身を調べ、入っている項目を確認してから置き換える
window.nhImport = (json) => {
  const parts = {}; let bad = 0;
  JSON.parse(json).forEach((text) => {
    let o = null;
    try { o = JSON.parse(text); } catch (e) { /* 壊れたファイル */ }
    if (!o || !NH.isBackupApp(o.app) || !o.parts || typeof o.parts !== 'object') { bad++; return; }
    BACKUP.forEach(([k, , , type]) => {
      const v = o.parts[k];
      if (type === 'array' ? Array.isArray(v) : (v && typeof v === 'object' && !Array.isArray(v))) parts[k] = v;
    });
  });
  // 読めた項目だけを残し、確認に出す名前と件数を作る
  const keys = BACKUP.map((b) => b[0]).filter((k) => parts[k] !== undefined);
  if (!keys.length) { snack(bad ? APP_NAME + ' のバックアップではありません' : '読み込める項目がありませんでした'); return; }
  const names = keys.map((k) => BACKUP.find((b) => b[0] === k)[1]).join('・');
  const asData = Object.fromEntries(BACKUP.map(([k, , key]) => [key, parts[k]])); // 数え方 (BACKUP_COUNT) は保存データの形で数える
  const detail = keys.map((k) => BACKUP.find((b) => b[0] === k)[1] + ' ' + BACKUP_COUNT[k](asData)).join('、');
  ask(names + 'を、バックアップの内容 (' + detail + ') に置き換えます。いまの内容は消えますが、設定の「復元ポイント」から戻せます。' + (bad ? '\n読み込めないファイルが ' + bad + ' 個ありました。' : ''), '置き換える', () => {
    // 置き換える前に、いまの中身を復元ポイント (読み込みの前) に残す (settings/snapshots.js から戻せる)
    const kept = !!(window.NHStore && NHStore.takeSnapshot && NHStore.takeSnapshot('import'));
    NH.update((d) => {
      keys.forEach((k) => {
        const b = BACKUP.find((x) => x[0] === k);
        let v = parts[k];
        // 項目ごとに、保存データの形に合わない要素を除く
        if (k === 'list') v = v.filter((x) => x && typeof x === 'object' && typeof x.key === 'string');
        if (k === 'history') v = v.filter((x) => x && typeof x === 'object');
        if (k === 'favorites') v = v.filter((x) => x && typeof x === 'object' && typeof x.key === 'string');
        if (k === 'settings') v = NH.restoredSettings(v); // 初回の画面をもう一度出さない・アイコンの「後で」の予約は戻さない
        d[b[2]] = v;
      });
    }, { force: true }); // 保存データが読めなくなっていても、バックアップで置き換えられるように (読めなかった中身は unreadableCopy に残る)
    flashNext(names + 'を読み込みました' + (kept ? '' : ' (読み込む前の復元ポイントを作成できませんでした)'));
    location.replace('settings.html'); // 設定をメモリに持っているので、読み直す
  });
};
