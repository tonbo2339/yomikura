// ---- 確認のアクションシート: ask() / closeConfirm() は app.js ----
// 履歴の保存の上限を変える。いまの履歴から消える分があれば、先に確かめる (消した分は戻せない)
function setHistoryLimit(key, n) {
  n = Number(n);
  // 消える分の数を先に数える (消す前に確かめる)
  const gone = NH.pruneHistory({ history: (load().history || []).slice(), settings: Object.assign({}, S, { [key]: n }) });
  const apply = () => { S[key] = n; commit(); NH.update((d) => NH.pruneHistory(d)); paint(); };
  if (gone > 0) ask('閲覧履歴が ' + gone + ' 作品消えます。消えた分は戻せません。', '変更して削除', apply); else apply();
}
