package com.tonbo2339.yomikura

import org.json.JSONObject

/**
 * いま縦書きで読む画面か、の状態。サイトの話ページ (縦書きの見込み・確定) と、保存した作品の読書ページ (設定 vertical) の 3 つを 1 か所で持つ。
 * 全画面 (FullscreenController)・上のバー (BarController) が、「縦書きなら切り欠きを避ける・バーを重ねる」の判断に使う。
 *
 * - expectVertical: 縦書きの見込みで始めたページ。縦書きにならなかったとき (確認画面・読み込みの失敗など) は、一定時間のあと [giveUpExpect] で戻す
 * - siteVerticalPage: ページが縦書きにして知らせてきた (JS の siteBar の呼び出し)。ページが変わるまで
 * - siteBarHidden: 縦書きの話ページで上部バーを隠している間 (ui/ui-vertical.js が頼む)。ページが変わったら戻す
 */
class ReaderMode(private val cfg: AppSettings, private val gate: PageGate, private val currentUrl: () -> String?) {
    var expectVertical = false
        private set
    var siteVerticalPage = false
        private set
    var siteBarHidden = false

    /** いま縦書きで読んでいるか: 保存した作品の縦書き・サイトの話ページの縦書き (見込みも含む) */
    fun isVertical(): Boolean = siteVerticalPage || expectVertical || offlineVertical()

    /** 保存した作品の読書ページ (offline.html の話。目次は ep が無い。TrustGate の reader と同じ) を、縦書きで開いているか */
    fun offlineVertical(): Boolean = offlineVertical(cfg.settings(), currentUrl())

    /** 新しいページが始まった: 前のページの状態を捨て、縦書きの見込みを立て直す (見込みは、設定 siteVertical と URL が話ページのとき) */
    fun onPageStarted(url: String?) {
        siteBarHidden = false
        siteVerticalPage = false
        expectVertical = !gate.app && cfg.settings().optBoolean("siteVertical") && SiteUrls.isEpisodeUrl(url)
    }

    /** 縦書きの見込みを取り消す。取り消したら true (呼ぶ側が、全画面・バーの重ねを戻す)。確定した・もう別のページなら何もしない */
    fun giveUpExpect(url: String?): Boolean {
        if (!expectVertical || siteVerticalPage || currentUrl() != url) return false
        expectVertical = false
        return true
    }

    /** ページが縦書きにしたと知らせてきた: 見込みを確定に替える。初めての知らせなら true */
    fun confirmSiteVertical(): Boolean {
        if (siteVerticalPage) return false
        siteVerticalPage = true
        expectVertical = false
        return true
    }

    companion object {
        /** 設定 vertical がオンで、URL がアプリの offline.html の話 (ep つき) か。判定は TrustGate の reader と同じ。Android に依存しない (単体テスト用) */
        fun offlineVertical(settings: JSONObject, url: String?): Boolean =
            settings.optBoolean("vertical") && TrustGate.classify(url).reader
    }
}
