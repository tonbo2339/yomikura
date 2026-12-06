package com.tonbo2339.yomikura

import android.net.Uri
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * 画面に出さない WebView (更新の確認 = Collector・オフライン保存 = OfflineService) の共通の client。
 * どちらもトークン (合言葉) と保存の窓口を持つので、安全のための決まりをここ 1 か所にまとめる (直すときに片方だけ直し忘れないように):
 *  - 対応サイトの https 以外のページは開かせない (主フレームの通信は空で返して onOffSite、リンク・転送は止める)
 *  - 止める通信 (HostFilter = 広告など) は空で返す
 *  - 表示用プロセスが落ちても、アプリは落とさない (onCrash)
 *  - 読み込みが終わったら (または見張り PageReady が先に入れたら) inject を 1 回呼ぶ
 * 呼び出し側は、JS を入れる (inject) と、読み込みの失敗への対応 (onReceivedError) だけを書く。
 * label = 通信の記録 (NetLog) の分類、ready = 見張り (WebView を作ったあとに決まるので、関数で渡す)
 */
abstract class HeadlessClient(
    private val tag: String,
    private val label: String,
    private val blocker: HostFilter,
    private val ready: () -> PageReady?,
) : WebViewClient() {
    /** 対応サイトの https 以外の主フレームの通信を止めた (WebView の別のスレッドから呼ばれる。片付けは画面のスレッドで) */
    protected abstract fun onOffSite(view: WebView, url: Uri)
    /** 表示用プロセスが落ちた (画面のスレッドで片付ける) */
    protected abstract fun onCrash(view: WebView)
    /** 読み込みが終わったページに、JS を入れる (onPageFinished か、見張り PageReady から) */
    abstract fun inject(view: WebView, url: String?)

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) =
        NetLog.webError(label, request, response.statusCode, response.responseHeaders)

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        NetLog.page(label, request)
        if (request.isForMainFrame && !allowed(request.url)) {
            Diag.w(tag, "off-site request: ${request.url.scheme}://${request.url.host}") // どの URL で止まったかを残す (原因の切り分け用)
            onOffSite(view, request.url)
            return AppAssets.empty()
        }
        return if (blocker.shouldBlock(request.url.host)) AppAssets.empty() else null
    }

    // 対応サイト以外へは行かせない。対応サイト内の https への移動 (リダイレクトなど) は通す
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !allowed(request.url)

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        Diag.w(tag, "render process gone")
        onCrash(view)
        return true
    }

    override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) { ready()?.started(url) }

    override fun onPageFinished(view: WebView, url: String?) {
        if (ready()?.finished(url) == true) return // 見張り (PageReady) がもう入れた
        inject(view, url)
    }

    companion object {
        /** 対応サイトの https のページか (トークンと保存の窓口を渡してよいページ) */
        fun allowed(url: Uri): Boolean = url.scheme == "https" && SiteUrls.isSupportedHost(url.host.orEmpty())
        fun allowed(url: String?): Boolean = allowed(Uri.parse(url.orEmpty()))
    }
}
