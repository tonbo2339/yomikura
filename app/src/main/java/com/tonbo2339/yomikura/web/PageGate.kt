package com.tonbo2339.yomikura

/**
 * いま WebView に出ているページの信頼の状態 (TrustGate)。JS のスレッドから見るので、ページの開始時に控えておく。
 * アプリ内ページ (app) は端末の操作や保存データの窓口を使える。
 * 対応サイトの https かアプリ内ページ (trusted) のときだけ、保存データ (NHStore.get / set) とオフライン保存の書き込みを受け付ける
 * (サイトのリンクから別のサイトへ移ったとき、そのサイトのスクリプトにリストや閲覧履歴を読ませないため)。
 *
 * 決まり (セキュリティ監査 2026-12-13): 窓口 (addJavascriptInterface) は、どの文書から呼ばれたかを知れない。
 * 主フレームの移動が始まってから (shouldInterceptRequest)、新しい文書が確定した知らせ (onPageStarted) が画面のスレッドに届くまでの間は、
 * 前の文書と次の文書のどちらが呼んでいるか分からない。そこで、この間の扱いは両方の低いほう (TrustGate.Page.meet) にし、
 * **扱いを上げるのは確定 ([commit]) のときだけ**にする。WebView.url は移動中の行き先を返すことがあるので、それだけで上げない。
 */
class PageGate {
    @Volatile var page = TrustGate.Page.NONE
        private set

    /**
     * いまのページの URL の目安 (確定前の行き先・履歴の書き換えも反映する)。信頼の判定には使わない
     * (認証アプリの「登録済みか」の答えを絞るのにだけ使う。コードを渡す判定は [totpUrl])。信用しないページへ移る間は空
     */
    @Volatile var url = ""
        private set

    /** この画面でページの読み込みが一度でも始まったか (onPageStarted)。まだなら、最初のページの通信のときに page を決める (NovelClient.shouldInterceptRequest) */
    @Volatile var started = false

    /** 最後に確定した (onPageStarted が届いた) ページの扱いと URL。移動をやめたとき・ダウンロードのときに戻す先 */
    @Volatile private var committedPage = TrustGate.Page.NONE
    @Volatile var committedUrl = ""
        private set

    /** 主フレームの移動が始まったが、まだ確定の知らせが届いていない (この間は前と次のどちらの文書が呼ぶか分からない) */
    @Volatile var pending = false
        private set

    val app: Boolean get() = page.app
    val trusted: Boolean get() = page.trusted
    /** 保存キューの画面 (ここでは上部の保存の帯を出さない) */
    val queue: Boolean get() = page.queue
    val settings: Boolean get() = page.settings
    /** オフライン保存の読書画面 (offline.html?ep=) */
    val reader: Boolean get() = page.reader

    /**
     * 認証アプリのコードを渡す判定 (TotpPages) に使う URL。確定したページの URL だけで、移動の途中は空
     * (前のページのスクリプトが、移動先のログイン画面の扱いでコードを受け取らないため)。履歴の書き換え (pushState) では変わらない
     * (同じサイトの別のページが、ログイン画面のパスに書き換えてコードを受け取らないため)
     */
    val totpUrl: String get() = if (pending) "" else committedUrl

    /**
     * 信用しないページへ移るために閉じてから、そのページが始まる (onPageStarted) か移動をやめる ([restore]) までの間か。
     * この間は、URL の目安 ([url]) を、遅れて届いた知らせで書き戻さない
     */
    @Volatile var closedForNavigation = false
        private set

    /** 新しいページが確定した (onPageStarted)。扱いを上げてよいのは、ここだけ。 */
    fun commit(url: String?) {
        val p = TrustGate.classify(url)
        page = p
        committedPage = p
        committedUrl = url.orEmpty()
        this.url = url.orEmpty()
        pending = false
        closedForNavigation = false
    }

    /**
     * 起動して最初のページ (まだ onPageStarted が一度も届いていない)。最初のページの JS が onPageStarted より先に動くことがあるので、
     * その通信の時点で扱いを先に決める。確定ではないので、認証アプリのコード ([totpUrl]) はまだ渡さない
     */
    fun firstLoad(url: String?) {
        page = TrustGate.classify(url)
        this.url = url.orEmpty()
    }

    /** 主フレームの移動が始まる (shouldInterceptRequest。転送の 1 回ごとにも呼ばれる)。確定の知らせが届くまで [pending] にする。 */
    fun begin(url: String?) {
        pending = true
        if (!closedForNavigation) this.url = url.orEmpty()
    }

    /** 履歴の書き換え (pushState) などで URL だけが変わった。目安の [url] だけを変え、扱いと [totpUrl] は変えない。 */
    fun navigating(url: String?) {
        if (!closedForNavigation) this.url = url.orEmpty()
    }

    /**
     * 移動をやめて今のページに留まった (リンクを止めた・ダウンロードになった)。確定したページの扱いに戻すが、
     * いま見えている URL ([visibleUrl] = WebView.url) の扱いとの低いほうにする
     * (WebView.url は、loadUrl の移動中は行き先を返す。確定の知らせが遅れているときは、確定したページが古い。どちらか一方では上げすぎる)
     */
    fun restore(visibleUrl: String?) {
        page = committedPage.meet(TrustGate.classify(visibleUrl))
        url = committedUrl
        closedForNavigation = false
        if (visibleUrl.orEmpty() == committedUrl) pending = false
    }

    /** ページの読み込みが終わった (onPageFinished) ときの URL で、扱いを下げる (上げはしない。遅れて届いた前の文書の知らせかもしれないため)。変わったら true */
    fun lower(url: String?): Boolean {
        val next = page.meet(TrustGate.classify(url))
        if (next == page) return false
        page = next
        return true
    }

    /**
     * アプリ内ページから対応サイトへ移るとき (読み込みの前。NovelClient.shouldInterceptRequest)。移動先の扱い (対応サイト = 保存データは使える・アプリ内ページだけの窓口は使えない) に先に下げる。
     * onPageStarted は画面のスレッドに遅れて届くので、それまでの間に新しいページの JS が、アプリ内ページの扱いで窓口を使えないようにする
     */
    fun leaveApp(url: String?) {
        page = page.meet(TrustGate.classify(url))
        this.url = url.orEmpty()
        closedForNavigation = true
    }

    /** 窓口を閉じる (信用しないページへ移るとき)。 */
    fun close() {
        page = TrustGate.Page.NONE
        url = ""
        closedForNavigation = true
    }
}
