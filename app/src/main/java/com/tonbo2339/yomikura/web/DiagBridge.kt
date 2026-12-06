package com.tonbo2339.yomikura

import android.webkit.JavascriptInterface

/**
 * JS から使う窓口 (NHDiag)。診断情報 (Diagnostics) を見せる・コピーする・エラーの記録を消す。アプリ内ページからだけ受け付ける (GuardedBridge.forApp)。
 * 診断情報は、不具合の報告に貼る文。作品名・URL・ログイン情報は含まない (DiagReport)。外へは送らず、コピーするだけ。
 */
class DiagBridge(host: PageAccess) : GuardedBridge<PageAccess>(host) {
    /** 開発用の操作 (Edition.DEBUG_TOOLS の版の、アプリ内ページからだけ)。ほかの版では denied を返す */
    private inline fun <T> forDebug(denied: T, block: () -> T): T = forApp(denied) { if (Edition.DEBUG_TOOLS) block() else denied }

    /** いまの診断情報 (画面で中身を見せるため)。アプリ内ページでなければ空 */
    @JavascriptInterface
    fun report(): String = forApp("") { Diagnostics.report(ctx) }

    /** 診断情報をクリップボードにコピーする。コピーできたら true */
    @JavascriptInterface
    fun copy(): Boolean = forApp(false) {
        val text = Diagnostics.report(ctx)
        onUi { Clip.copy(ctx, "診断情報", text) }
        true
    }

    // ---- 開発用ログ (Edition.DEBUG_TOOLS の版だけ。DevLog。この版で使えないときは、空・0 を返す) ----

    /** 分類の一覧 (JSON の配列 `[{"id","label","key"}]`。key = 分類ごとのスイッチの設定名。null = いつも残す) */
    @JavascriptInterface
    fun devLogCategories(): String = forApp("[]") {
        org.json.JSONArray().also { arr ->
            DevLog.Category.values().forEach { arr.put(org.json.JSONObject().put("id", it.id).put("label", it.label).put("key", it.key ?: org.json.JSONObject.NULL)) }
        }.toString()
    }

    /** ログの行数 */
    @JavascriptInterface
    fun devLogLines(): Int = forApp(0) { DevLog.lineCount() }

    /** ログの大きさ (バイト) */
    @JavascriptInterface
    fun devLogBytes(): Long = forApp(0L) { DevLog.sizeBytes() }

    /** ログの中身。categoriesCsv = 分類の id をカンマでつないだ文 (空なら全部)。query = 含む言葉。limit = 新しい方の行数 (0 なら全部) */
    @JavascriptInterface
    fun devLogText(categoriesCsv: String, query: String, limit: Int): String = forApp("") {
        val cats = categoriesCsv.split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        DevLog.text(cats, query, limit)
    }

    /** ログを Download フォルダへ書き出す。できたらファイル名、できなければ空 */
    @JavascriptInterface
    fun exportDevLog(): String = forApp("") { DevLog.export(ctx).orEmpty() }

    /** ログを消す */
    @JavascriptInterface
    fun clearDevLog() = forApp(Unit) { DevLog.clear() }

    /** 「一色のまま残っていた表示」の画像の枚数 */
    @JavascriptInterface
    fun shotCount(): Int = forApp(0) { DevLog.shotCount(ctx) }

    /** その画像を Download フォルダへ書き出す。書き出した枚数 */
    @JavascriptInterface
    fun exportShots(): Int = forApp(0) { DevLog.exportShots(ctx) }

    /** その画像を消す */
    @JavascriptInterface
    fun clearShots() = forApp(Unit) { DevLog.clearShots(ctx) }

    // ---- いまの状態・開発用の操作 (Edition.DEBUG_TOOLS の版だけ。ほかの版では、何もしない) ----

    /** いまの状態 (休止・前回の確認・次のアラーム・保存キュー・年齢確認) の JSON */
    @JavascriptInterface
    fun devState(): String = forDebug("{}") { DevState.toJson(ctx) }

    /** 休止を 1 件解除する */
    @JavascriptInterface
    fun clearRest(site: String) = forDebug(Unit) { SiteRest.clear(ctx, site) }

    /** 裏での確認を、アラームを待たずに 1 回動かす (サイトへアクセスする。押したときだけ) */
    @JavascriptInterface
    fun runBgCheckNow() = forDebug(Unit) {
        DevLog.eventOf(DevLog.Category.CHECK, "bg run now (debug button)")
        BgCheck.startNow(ctx)
    }

    /** エラーの記録を消す */
    @JavascriptInterface
    fun clearLog() = forApp(Unit) { Diag.clear() }
}
