// ---- 裏での確認と通知 (時刻の計算・アラーム・通知は BgCheck.kt) ----
const BG_DEFAULT = { on: false, mode: 'interval', hours: 3, quietOn: true, quietFrom: '00:00', quietTo: '07:00', times: ['07:30', '21:00'], days: [0, 1, 2, 3, 4, 5, 6] };
const BG_HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
// 設定の写し (配列も複製)。BG_DEFAULT や NH.load() の保存データの配列は共有物なので、書き換えない。変えるときは bgSet
const bgConf = () => {
  const c = Object.assign({}, BG_DEFAULT, S.bgCheck);
  c.times = (Array.isArray(c.times) ? c.times : BG_DEFAULT.times).slice();
  c.days = (Array.isArray(c.days) ? c.days : BG_DEFAULT.days).slice();
  return c;
};
// 確認の設定の一部を変えて保存する (patch は変えたい項目だけ)
function bgSet(patch) { S.bgCheck = Object.assign(bgConf(), patch); commit(); }
// 次の確認の予定を Kotlin から読む (失敗したら null)
const bgPlan = () => { try { return JSON.parse(NHStore.bgPlan()); } catch (e) { return null; } };
// 時刻のボタンを作る (今の時刻を見せる。押すと、ドラム式の選択のシートが開き、「決定」で変わったら onChange に HH:MM を渡す)
// label = 読み上げ用の名前。シートの見出しと、描き直したあとにフォーカスを戻す手がかり (data-time-key) にも使う
const timeInput = (value, label, onChange) => {
  const t = el('button', 'bg-time', value); t.type = 'button';
  t.dataset.timeKey = label;
  t.setAttribute('aria-label', label + ' ' + value);
  t.setAttribute('aria-haspopup', 'dialog');
  t.onclick = () => { try { t.focus({ preventScroll: true }); } catch (e) { /* フォーカスできない */ } pickTime(label, value, onChange); }; // 閉じたあとの戻し先を、このボタンにする
  return t;
};
// 時刻を選ぶシートを開く (24 時間。時と分のドラム = web/wheel-picker.js)。title = 見出し、value = 今の HH:MM、onPick(HH:MM) = 「決定」で時刻が変わったとき
function pickTime(title, value, onPick) {
  const sh = $('confirm');
  sh.innerHTML = '';
  const host = el('div');
  const wheels = wheelPicker(host, { columns: wheelTimeColumns(), value: wheelTimeValue(value), label: title });
  const close = () => { wheels.destroy(); closeConfirm(); }; // 閉じると、フォーカスは開いたボタンへ戻る (app.js の sheetHide)
  const cancel = el('button', 'btn block', 'キャンセル'); cancel.onclick = close;
  const ok = el('button', 'btn primary block', '決定');
  ok.onclick = () => { const v = wheelTimeText(wheels.value()); close(); if (v !== value) onPick(v); };
  const row = el('div', 'wp-actions'); row.append(cancel, ok);
  sh.append(el('div', 'grip'), el('div', 'wp-title', title), host, row);
  sheetShow(sh, title, close);
}
// 裏での確認の画面を描く (オン・間隔か時刻・時間帯・曜日・次の予定)
function paintBg() {
  const c = bgConf();
  $('bgOn').checked = !!c.on;
  $('bgBox').hidden = !c.on;
  // ログインしているサイトが無いときは、押せなくして理由を出す (サイトを 1 つも選んでいないときは、bgNone が説明する)。
  // オンのまま全部のサイトからログアウトしたときは、オフにだけはできるようにする (オンのまま変えられなくならないように)
  const need = !activeAny();
  $('bgToggleGroup').inert = need && !c.on;
  $('bgBox').inert = need;
  const collectAny = NH.collectAny({ settings: S });
  $('bgNone').hidden = collectAny;
  $('bgNeedLogin').hidden = !need || !collectAny;
  // 間隔で確認するか、時刻で確認するかによって、下の設定の並びを切り替える
  // 描き直すと時刻のボタンも作り直すので、フォーカスがあったら、同じ時刻のボタンへ戻す (時刻を決めた直後・予定が変わったとき。読み上げの位置を失わないように)
  const focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.timeKey : null;
  const box = $('bgRules'); box.innerHTML = '';
  box.appendChild(segRow([['interval', '間隔で'], ['times', '時刻で']], c.mode, (k) => bgSet({ mode: k })));
  if (c.mode === 'interval') {
    box.appendChild(selectRow('間隔', BG_HOURS.map((h) => [h, h + ' 時間ごと']), c.hours, (v) => bgSet({ hours: Number(v) })));
    box.appendChild(switchRow('確認しない時間帯', c.quietOn, (on) => bgSet({ quietOn: on })));
    if (c.quietOn) {
      const r = el('div', 'cell bg-range');
      r.append(timeInput(c.quietFrom, '確認しない時間帯の開始', (v) => bgSet({ quietFrom: v })), el('span', '', 'から'), timeInput(c.quietTo, '確認しない時間帯の終了', (v) => bgSet({ quietTo: v })), el('span', '', 'まで'));
      r.style.cssText = 'gap:8px;justify-content:center'; box.appendChild(r);
    }
  } else {
    c.times.forEach((t, i) => {
      const r = el('div', 'cell'); r.appendChild(el('span', 'text', '時刻 ' + (i + 1)));
      r.appendChild(timeInput(t, '時刻 ' + (i + 1), (v) => {
        // 確認の時刻どうしは 30 分以上あける (サイトへのアクセスを控えるため)。断ったときは、ボタンの時刻は元のまま
        if (!NH.timeSlotOk(c.times, i, v)) { snack('確認の時刻は、ほかの時刻と ' + NH.BG_MIN_GAP + ' 分以上あけてください'); return; }
        bgSet({ times: c.times.map((x, j) => (j === i ? v : x)) });
      }));
      if (c.times.length > 1) { const d = el('button', 'bg-del', '削除'); d.setAttribute('aria-label', '時刻 ' + (i + 1) + ' を削除'); d.onclick = () => bgSet({ times: c.times.filter((_, j) => j !== i) }); r.appendChild(d); }
      box.appendChild(r);
    });
    const add = el('button', 'cell accent'); add.appendChild(el('span', 'text', '＋ 時刻を追加'));
    add.onclick = () => {
      const t = NH.freeTimeSlot(c.times); // ほかの時刻と 30 分以上あいている最初の時刻
      if (!t) return snack('追加できる時刻がありません');
      bgSet({ times: [...c.times, t] });
    };
    box.appendChild(add);
  }
  if (focusKey) {
    const again = [...box.querySelectorAll('.bg-time')].find((b) => b.dataset.timeKey === focusKey);
    if (again) again.focus({ preventScroll: true });
  }
  // 曜日のボタンを作る (確認する曜日は押した状態)
  const days = $('bgDays'); days.innerHTML = '';
  WEEK.forEach((w, i) => {
    const b = setPressed(el('button', c.days.includes(i) ? 'on' : '', w), c.days.includes(i));
    b.setAttribute('aria-label', w + '曜日');
    b.onclick = () => bgSet({ days: c.days.includes(i) ? c.days.filter((x) => x !== i) : [...c.days, i].sort() });
    days.appendChild(b);
  });
  // 次の確認の予定と、通知が許可されていないときの注意を出す
  const p = bgPlan();
  $('bgSlots').textContent = p && p.slots.length ? p.slots.join(' / ') : 'ありません';
  $('bgNext').textContent = p && p.next ? new Date(p.next).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : !c.days.length ? '曜日を選んでください' : '—';
  $('bgNotifyWarn').hidden = !p || p.notify;
}
// 予定 (次の確認) と通知の許可は、アプリ側で決まったあとにここが呼ばれる
window.nhPlanChanged = () => { if (curPage === 'bg') paintBg(); }; // 画面を開くときに読み直すので、開いていなければ何もしない
// 裏での確認のスイッチ: オンにしたら、通知の許可を求める
$('bgOn').onchange = (e) => {
  bgSet({ on: e.target.checked });
  if (e.target.checked && window.NHStore && NHStore.requestNotify) NHStore.requestNotify();
};
// 通知の許可を求める (通知が出せないときの案内の行から)
$('bgNotifyAsk').onclick = () => { if (window.NHStore && NHStore.requestNotify) NHStore.requestNotify(); };
