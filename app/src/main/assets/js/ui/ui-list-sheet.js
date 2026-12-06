// ミュート・ブロックの追加シート (作品 / 作者 / タグ / キーワード。サイト上の画面。ui-list.js が呼ぶ)。
// 上の切り替えで、ミュート (隠す・薄く。一時的に表示もできる) とブロック (完全に出さない) を選ぶ。作品ごとはブロックだけ。
// ctx = {mk, refreshView (一覧とリンクの表示を直す)}。戻り値: openMuteSheet(entry) (entry = 一覧の作品 {key, title, author, tags})
window.NH_UI_LIST_SHEET = function (ctx) {
  const { mk, refreshView } = ctx;
  // 作品のミュート・ブロックのシートを開く (一覧の作品ごと。押したときに呼ぶ)
  return function openMuteSheet(entry) {
    const scrim = mk('div', 'nh-scrim');
    const sheet = mk('div', 'nh-sheet');
    const close = () => { scrim.remove(); sheet.remove(); };
    scrim.addEventListener('click', close);
    let mode = 'mute';
    let typed = ''; // 書きかけのキーワード (ミュート / ブロックを切り替えて描き直しても消さない)
    // ミュート / ブロックを追加して、一覧を直す (ブロックには「元に戻す」を付ける)
    const add = (kind, value, label) => {
      close();
      if (mode === 'mute') {
        NH.addMute(kind, value);
        refreshView();
        NH.toast(label + 'をミュートしました');
      } else {
        NH.addBlock(kind, value);
        refreshView();
        NH.toast(label + 'をブロックしました', { label: '元に戻す', fn: () => { NH.removeBlock(kind, kind === 'works' ? value.key : value); refreshView(); } });
      }
    };
    // シートの中身を作り直す (ミュート / ブロックの切り替えで描き直す)
    const paint = () => {
      sheet.textContent = '';
      const verb = mode === 'mute' ? 'ミュート' : 'ブロック';
      sheet.appendChild(mk('div', 'nh-sheet-title', entry.title || ''));
      const seg = mk('div', 'nh-sheet-seg');
      [['mute', 'ミュート'], ['block', 'ブロック']].forEach(([k, label]) => {
        const b = mk('button', k === mode ? 'on' : '', label);
        b.addEventListener('click', () => { mode = k; paint(); });
        seg.appendChild(b);
      });
      sheet.append(seg, mk('div', 'nh-sheet-note', mode === 'mute'
        ? '一致した作品を隠すか薄く表示します。画面下のボタンで一時的に表示できます'
        : '一致した作品を一切表示しません。ランキング・検索のほか、おすすめや作者の作品一覧からも消えます'));
      // 作品・作者の行 (ブロックは作品ごと。作者はミュートかブロック)
      const g = mk('div', 'nh-sheet-group');
      if (mode === 'block') {
        const b = mk('button', 'nh-sheet-row', 'この作品をブロック');
        const ttl = entry.title || ''; const short = ttl.length > 20 ? ttl.slice(0, 20) + '…' : ttl; // お知らせが長くなりすぎないように
        b.addEventListener('click', () => add('works', { key: entry.key, title: entry.title }, '「' + short + '」'));
        g.appendChild(b);
      }
      if (entry.author) {
        const b = mk('button', 'nh-sheet-row', '作者「' + entry.author + '」を' + verb);
        b.addEventListener('click', () => add('authors', entry.author, '作者「' + entry.author + '」'));
        g.appendChild(b);
      }
      if (g.childElementCount) sheet.appendChild(g);
      // タグの一覧 (先頭 12 件まで)
      if (entry.tags.length) {
        sheet.appendChild(mk('div', 'nh-sheet-label', 'タグを' + verb));
        const tags = mk('div', 'nh-sheet-tags');
        entry.tags.slice(0, 12).forEach((t) => {
          const b = mk('button', 'nh-sheet-tag', '# ' + t);
          b.addEventListener('click', () => add(mode === 'mute' ? 'tags' : 'words', t, 'タグ「' + t + '」')); // ミュートはタグだけに効く種類 (題名は隠さない)。ブロックにはタグの種類が無いので、キーワードとして入れる
          tags.appendChild(b);
        });
        sheet.appendChild(tags);
      }
      sheet.appendChild(mk('div', 'nh-sheet-label', 'キーワードを' + verb + ' (タイトル・タグに含まれていれば一致)'));
      const form = mk('div', 'nh-sheet-form');
      const input = mk('input'); input.type = 'text'; input.placeholder = '例: 追放'; input.value = typed;
      input.setAttribute('aria-label', 'キーワード'); // 案内文字 (placeholder) だけでは、読み上げで欄の名前にならない
      input.enterKeyHint = 'done';
      const ok = mk('button', 'nh-sheet-add', '追加');
      const submit = () => { const v = input.value.trim(); if (v) add('words', v, '「' + v + '」'); };
      input.addEventListener('input', () => { typed = input.value; });
      // 変換中の Enter は確定にしない (日本語入力の確定と区別する)
      input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') submit(); });
      ok.addEventListener('click', submit);
      form.append(input, ok);
      sheet.appendChild(form);
      // ミュート・ブロックの設定画面へ
      const manage = mk('button', 'nh-sheet-row nh-sheet-link', 'ミュート・ブロックの一覧と設定');
      manage.addEventListener('click', () => (location.href = NH.SETTINGS_URL + '?page=mute'));
      const cancel = mk('button', 'nh-sheet-row nh-sheet-cancel', 'キャンセル');
      cancel.addEventListener('click', close);
      sheet.append(manage, cancel);
    };
    paint();
    document.documentElement.append(scrim, sheet);
  };
};
