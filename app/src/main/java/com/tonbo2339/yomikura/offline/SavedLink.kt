package com.tonbo2339.yomikura

/**
 * 「保存しました」の通知から、保存した作品の画面 (offline.html?w=作品) を開くための、作品のキー (site:id) の受け渡し。
 * 通知の Intent の data に載せる。MainActivity はほかのアプリからも Intent を受けるので、受け取ったキーは形を確かめてから URL にする。
 */
object SavedLink {
    /** Intent の data の頭 (アプリの中だけで使う形) */
    private const val PREFIX = "yomikura-saved:"
    /** 作品のキーの形 (サイト名 : 作品の ID。保存キューの SaveQueue.Job.key と同じ) */
    private val KEY = Regex("^[a-z0-9]{1,16}:[A-Za-z0-9_-]{1,64}$")

    /** 作品のキーを、通知の Intent の data にする文字列にする。形が違えば null (そのときは通知から保存キューを開く) */
    fun data(key: String): String? = if (KEY.matches(key)) PREFIX + key else null

    /** 通知の Intent の data から、保存した作品の画面の URL を作る。形が違えば null */
    fun pageUrl(data: String?): String? {
        if (data == null || !data.startsWith(PREFIX)) return null
        val key = data.removePrefix(PREFIX)
        if (!KEY.matches(key)) return null
        return "https://${TrustGate.APP_HOST}/offline.html?w=" + key.replace(":", "%3A") // JS の encodeURIComponent と同じ書き方 (NH.savedUrl)
    }
}
