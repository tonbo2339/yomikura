// ---- ミュートとブロック (完全に出さない) の追加欄: 種類 (キーワード・タグ / 作者) を選んで入力する。作りは共通 ----
const addKind = { mute: 'words', block: 'words' }; // 欄 → 選んでいる種類
// 追加欄 1 つ分を結ぶ (種類のボタン・入力欄・追加ボタン・Enter)。id は欄の名前 (mute / block)
function setupAddForm(id, addFn, what) {
  $$('#' + id + 'Kind button').forEach((b) => (b.onclick = () => {
    addKind[id] = b.dataset.v;
    $(id + 'Input').placeholder = { words: '例: 追放', tags: 'タグ (完全一致)', authors: '作者名 (完全一致)' }[addKind[id]];
    paintMute();
  }));
  // 入力を追加して、入力欄を空に戻す (空なら何もしない)
  const submit = () => {
    const v = $(id + 'Input').value.trim();
    if (!v) return;
    addFn(addKind[id], v); $(id + 'Input').value = ''; paint(); snack('「' + v + '」を' + what + 'しました');
  };
  $(id + 'Add').onclick = submit;
  $(id + 'Input').addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') submit(); });
}
setupAddForm('mute', NH.addMute, 'ミュート');
setupAddForm('block', NH.addBlock, 'ブロック');
