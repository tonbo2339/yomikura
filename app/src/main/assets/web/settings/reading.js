// ---- 読書の補助 (音量キー・自動スクロール・読み上げ。Kotlin の ReadingAids / reader.js が設定 volumeKeys / autoScrollSpeed / ttsRate を読む) ----
const AUTO_SPEED = { min: 1, max: 10, def: 4 };   // 自動スクロールの速さの段階 (reader.js の SPEEDS と同じ 10 段階)
const TTS_RATE = { min: 5, max: 20, def: 10 };    // 読み上げの速さ (0.1 刻みの整数。10 = 標準の 1.0 倍。保存は 1.0 のような倍率)
// 値を範囲の中に収める (数でなければ既定の値)
const clampTo = (r, v) => Math.min(r.max, Math.max(r.min, Math.round(Number.isFinite(v) ? v : r.def)));
// 自動スクロールの速さ (1〜10。保存が無ければ既定)
const autoSpeedNow = () => clampTo(AUTO_SPEED, S.autoScrollSpeed == null ? AUTO_SPEED.def : Number(S.autoScrollSpeed));
// 読み上げの速さ (5〜20。保存は倍率なので、10 倍して扱う)
const ttsRateNow = () => clampTo(TTS_RATE, S.ttsRate == null ? TTS_RATE.def : Number(S.ttsRate) * 10);
// 読み上げのタイマー (分。0 = なし)。読み上げを始めてから、この時間がたつと止まる (Kotlin の ReadingAids が設定 ttsTimer を読む)
const TTS_TIMERS = [[0, 'なし'], [15, '15 分'], [30, '30 分'], [60, '60 分'], [90, '90 分']];
// 読書の補助の値を画面に描く (読み上げのタイマー・速さ・自動スクロールの速さ)
function paintReading() {
  pickList($('ttsTimerList'), TTS_TIMERS, Number(S.ttsTimer) || 0, (m) => { S.ttsTimer = m; commit(); });
  autoSpeedSlider.set(autoSpeedNow());
  $('autoSpeedV').textContent = autoSpeedNow() + ' / ' + AUTO_SPEED.max;
  ttsRateSlider.set(ttsRateNow());
  $('ttsRateV').textContent = ttsRateText(ttsRateNow());
}
// 読み上げの速さの文 (10 → 「1.0 倍」)
const ttsRateText = (n) => (n / 10).toFixed(1) + ' 倍';
// 自動スクロールの速さのスライダー (動かしている間も、値を直して保存を予約する)
const autoSpeedSlider = settingSlider('autoSpeed', {
  min: AUTO_SPEED.min, max: AUTO_SPEED.max, step: 1, value: autoSpeedNow(), label: '自動スクロールの速さ',
  format: (n) => AUTO_SPEED.max + ' 段階の ' + n, drop: String, ticks: { minor: 1, major: [1, 4, 7, 10], text: String },
  onInput: (n) => { S.autoScrollSpeed = clampTo(AUTO_SPEED, n); commitSoon(); },
});
// 読み上げの速さのスライダー
const ttsRateSlider = settingSlider('ttsRate', {
  min: TTS_RATE.min, max: TTS_RATE.max, step: 1, value: ttsRateNow(), label: '読み上げの速さ',
  format: ttsRateText, drop: (n) => (n / 10).toFixed(1), ticks: { minor: 1, major: [5, 10, 15, 20], text: ttsRateText },
  onInput: (n) => { S.ttsRate = clampTo(TTS_RATE, n) / 10; commitSoon(); },
});
// +/− ボタン: 速さ・読み上げの速さを 1 段階ずつ変える
$$('.stepper[data-k]').forEach((b) => (b.onclick = () => {
  const d = Number(b.dataset.d);
  if (b.dataset.k === 'autoScrollSpeed') S.autoScrollSpeed = clampTo(AUTO_SPEED, autoSpeedNow() + d);
  else S.ttsRate = clampTo(TTS_RATE, ttsRateNow() + d) / 10;
  commitSoon();
}));
