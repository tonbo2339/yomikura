// ---- スライダー (ゼリーのスライダー。部品は js/ui/jelly-slider.js = 話ページの「表示の設定」と同じもの) ----
// バネの計算とループは、アプリ内ページ共通の spring.js を渡す (止まればループから外れる)
const SPRING_ENGINE = { reduce: SPRING_REDUCE, spring, tune: springTune, step: springStep, settled: springSettled, run: springRun };
// id の場所にスライダーを作る。opts は NH_JELLY.create と同じ ({min, max, step, value, label, format, drop, ticks, onInput})。
// 値を外から変えるとき (− ・＋ のボタン、描き直し) は、戻り値の set(v) を呼ぶ (動かしている間・同じ値なら何もしない)
function settingSlider(id, opts) {
  const host = $(id);
  const group = host.closest('.group');
  if (group) group.classList.add('has-jelly'); // しずくが上へはみ出せるように (style.css)
  return NH_JELLY.create(host, Object.assign({ engine: SPRING_ENGINE }, opts));
}
