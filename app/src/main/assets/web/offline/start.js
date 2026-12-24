// offline.html: どの画面を開くかの判断
if (!NH.off.available()) {
  root.append(el('div', 'empty', 'この画面はアプリ内でのみ使えます'));
} else if (!wkey) {
  library();
  // 裏で保存している間・戻ってきたときに、一覧 (話数・容量・新しく保存した作品) を描き直す。スクロールの位置は保つ
  const repaint = () => { const y = window.scrollY; library(); window.scrollTo(0, y); };
  let lastSig = '';
  // 描き直すのは、保存する作品が変わった・保存が終わったときだけ (描くのが重い版もあるので、1 話ごとには描かない)
  const liveSig = () => { const q = NH.off.queueLive() || {}; return q.running ? String(q.key || '') : ''; };
  setInterval(() => {
    if (document.hidden) return;
    const sig = liveSig();
    if (sig !== lastSig) { const wasRunning = !!lastSig; lastSig = sig; if (wasRunning) repaint(); } // 前の作品の保存が終わったとき
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) repaint(); });
} else if (NH.nsfwHidesKey(load(), wkey)) {
  // NSFW モードがオンの間は、R18 の作品を直接指されても開かない (通知の「保存しました」・ほかのアプリの Intent・履歴の「戻る」から来る。
  // 一覧 (library.js) と保存キューでは隠している)。一覧を出して、理由を知らせる
  library();
  snack('NSFW モードがオンなので開きません');
} else if (q.get('ep') != null) reader(wkey, q.get('ep'));
else work(wkey);
EXT.onOpen();
showFlash();
