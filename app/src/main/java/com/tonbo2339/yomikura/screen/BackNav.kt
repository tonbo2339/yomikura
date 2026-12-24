package com.tonbo2339.yomikura

import android.webkit.WebView

/**
 * 戻るボタンとメニューの「戻る」で、WebView の履歴を何歩戻るか。
 * - アプリのエラー画面 (error.html) からは、失敗したページ (1 つ前) を飛ばして 2 歩戻る
 *   (失敗したページへ戻ると、もう一度失敗してエラー画面に戻り、いつまでも前のページへ戻れないため)
 * - サイトのページで、1 つ前が今と同じ URL なら、それも飛ばす (エラー画面の「もう一度読み込む」は失敗したページを開き直すので、
 *   失敗したときの記録と同じ URL が 2 つ並ぶ。1 歩だと、同じページがもう一度出るだけになる)。
 *   アプリ内ページでは飛ばさない: 設定の中のページ・リストのシート・選択メニューは、同じ URL のまま pushState で履歴に積む
 *   (飛ばすと、シートを閉じるつもりの「戻る」でアプリが閉じる)。端末の中から読むので、読み込みの失敗で並ぶことも無い
 * 戻れないとき (飛ばした先が無い。ほかのアプリのリンクで開いた直後など) は 0。戻るボタンはアプリを閉じ、メニューは押せなくする。
 */
object BackNav {
    private const val APP_PAGES = "https://${TrustGate.APP_HOST}/"
    private const val ERROR_PAGE = "${APP_PAGES}error.html"

    /** 何歩戻るか。urls = 履歴の URL (古い順)、index = いまの位置。Android に依存しない (単体テスト用) */
    fun steps(urls: List<String?>, index: Int): Int {
        val cur = urls.getOrNull(index)
        val skip = cur != null && (cur.startsWith(ERROR_PAGE) || isReloaded(cur, urls.getOrNull(index - 1)))
        val n = if (skip) 2 else 1
        return if (index - n >= 0) n else 0
    }

    /** エラー画面の「もう一度読み込む」で、失敗したときの記録の次に並んだページか */
    private fun isReloaded(cur: String, previous: String?) = previous == cur && !cur.startsWith(APP_PAGES)

    /** web の履歴で、何歩戻るか (0 = 戻れない) */
    fun steps(web: WebView): Int {
        val list = web.copyBackForwardList()
        return steps((0 until list.size).map { list.getItemAtIndex(it)?.url }, list.currentIndex)
    }

    /** 戻る。戻れなければ何もせず false */
    fun back(web: WebView): Boolean {
        val n = steps(web)
        if (n > 0) web.goBackOrForward(-n)
        return n > 0
    }
}
