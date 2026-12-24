package com.tonbo2339.yomikura

import android.content.Context

/**
 * 起動中に落ちるのが続いたら、次は「安全な起動」にする (起動するたびに落ちて、アプリを開けなくなるのを防ぐ)。
 *
 * 画面 (MainActivity) を作り始めたら「起動中」の印と、この起動の番号を立て (commit。すぐ落ちても残るように)、立ち上がったら外す
 * (最初のページを開き終えた・作ってから OK_AFTER_MS たった・画面が見えなくなった・ふつうに閉じた。落ちたときは、どれも通らない)。
 * 次に作り始めたとき、印が残っていれば、前回は立ち上がる前に終わった (落ちた) ことになる。それが SAFE_AFTER 回続いたら安全な起動。
 * 印を外すのは、自分の番号の起動だけ (表示が落ちて作り直すとき、古い画面の後片付けは新しい画面が立てたあとに来るので、新しい印を消さないように)。
 * 安全な起動では、前回のページ・ほかのアプリから渡されたページを開かずにリストを開き、起動のときの付け足しの処理を省く (MainActivity)。
 * 裏のジョブ (BgCheckJob・OfflineService) は数えない (画面を作るときだけ印を立てる)。
 * 印は保存データとは別のファイルに置く (保存データのファイルが壊れても数えられるように)。
 */
object LaunchGuard {
    private const val PREFS = "launch_guard"
    private const val KEY_PENDING = "pending"
    private const val KEY_FAILS = "fails"
    private const val KEY_ID = "launch"
    /** 続けて何回、立ち上がる前に終わったら安全な起動にするか */
    const val SAFE_AFTER = 2
    /** 作ってからこれだけたてば、立ち上がったことにする (最初のページの読み込みが遅い・届かないとき) */
    const val OK_AFTER_MS = 5_000L

    /** 始めた起動。id = この起動の番号 ([ok] に渡す)・safe = 安全な起動にするか */
    class Launch(val id: Long, val safe: Boolean)

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** 画面を作り始めた */
    fun begin(ctx: Context): Launch {
        val p = prefs(ctx)
        val fails = nextFails(p.getBoolean(KEY_PENDING, false), p.getInt(KEY_FAILS, 0))
        val id = p.getLong(KEY_ID, 0L) + 1
        p.edit().putBoolean(KEY_PENDING, true).putInt(KEY_FAILS, fails).putLong(KEY_ID, id).commit()
        return Launch(id, isSafe(fails))
    }

    /** 番号 id の起動が立ち上がった (または、ふつうに閉じた)。それがいまの起動なら、印を外して数え直す */
    fun ok(ctx: Context, id: Long) {
        val p = prefs(ctx)
        if (p.getLong(KEY_ID, 0L) != id) return // あとから始めた起動がある: その印は、その起動が外す
        if (p.getBoolean(KEY_PENDING, false) || p.getInt(KEY_FAILS, 0) != 0) {
            p.edit().putBoolean(KEY_PENDING, false).putInt(KEY_FAILS, 0).apply()
        }
    }

    /** 続けて立ち上がらなかった回数の次の値 (前回の印が残っていれば 1 つ増やす。Android に依存しない = 単体テスト用) */
    fun nextFails(pending: Boolean, fails: Int): Int = if (pending) fails.coerceAtLeast(0) + 1 else 0

    /** 安全な起動にするか */
    fun isSafe(fails: Int): Boolean = fails >= SAFE_AFTER
}
