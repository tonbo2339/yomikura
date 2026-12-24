package com.tonbo2339.yomikura

import kotlin.concurrent.thread

/**
 * 裏のスレッドで処理を動かす共通の入口 (スレッドに名前を付ける。診断で見分けるため)。画面への反映は MainThread / runOnUiThread へ。
 * 裏のスレッドの例外は、捕まえないとアプリごと落ちる (起動のたびに通る処理なら、起動できなくなる) ので、ここで捕まえて記録する。
 */
fun runBackground(name: String, block: () -> Unit) {
    thread(name = name) {
        try { block() } catch (e: Exception) { Diag.e("Yomikura.bg", "$name failed", e) }
    }
}

/**
 * 失敗しても先へ進んでよい処理 (起動のときのショートカットの登録・アイコンの切り替えなど) を動かす。
 * 例外は記録するだけで、呼び出し側へ投げない (1 つの処理の失敗で、画面の立ち上げ全体が止まらないように)。成功したら true
 */
inline fun optionalStep(name: String, block: () -> Unit): Boolean = try {
    block()
    true
} catch (e: Exception) {
    Diag.e("Yomikura.step", "$name failed", e)
    false
}
