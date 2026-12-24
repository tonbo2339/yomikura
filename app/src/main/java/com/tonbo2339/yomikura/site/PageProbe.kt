package com.tonbo2339.yomikura

import android.content.Context
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONTokener

/**
 * 画面に出さない WebView で、ページを 1 つずつ開いて、結果 (コード・転送先・HTML) を返す。作品の判別 (HamelnRating・R18Subs) の取得に使う。
 * アプリ自身の通信 (HttpURLConnection) は、サイトの Cloudflare にボットとして止められる (403 + cf-mitigated: challenge) ので、
 * 巡回 (Collector) と同じ WebView で開く。Cookie は CookieManager で画面と共通 (年齢確認を通った Cookie が使われる)。
 * 読むのは HTML だけなので、ページの部分 (画像・広告・スクリプトなど) の通信は全部止める。アプリの閲覧履歴の記録 (NovelClient) も通らない。
 * stopHosts のホストへの移動 (転送) は、開く前に止めて、そのホスト名を [Result.redirectedTo] で返す (そのドメインの中身は読まない)。
 * メインスレッドで使う。onResult もメインスレッドで呼ばれる。使い終わったら [destroy]。
 */
class PageProbe(ctx: Context, private val stopHosts: Set<String> = emptySet()) {
    /** 画面 (Activity) を持ち続けないよう、アプリの Context だけを持つ (WebView もこれで作る。画面を閉じたあとも、次の作品の間まで残るため) */
    private val ctx: Context = ctx.applicationContext
    /**
     * status: 取れたページのコード (エラーでなければ 200。WebView は成功のコードを教えない)。開けなかった・時間切れは 0。
     * redirectedTo: stopHosts のどれかへ移ろうとしたら、そのホスト名 (止めたので、html は空)。
     */
    data class Result(val status: Int, val redirectedTo: String?, val html: String)

    private val main = MainThread.handler
    private var web: WebView? = null
    private var callback: ((Result) -> Unit)? = null
    @Volatile private var status = 200
    @Volatile private var redirectedTo: String? = null
    // 時間切れのときは読み込みを止める (遅れて届く onPageFinished・エラーが、次の作品の結果に混ざらないように)
    private val timeout = Runnable { web?.stopLoading(); finish(Result(0, null, "")) }

    /** url を開いて、結果を onResult へ 1 回だけ返す。25 秒たっても終わらなければ時間切れ (status 0)。 */
    fun load(url: String, onResult: (Result) -> Unit) {
        status = 200
        redirectedTo = null
        callback = onResult
        val v = web ?: try { create().also { web = it } } catch (e: Exception) {
            // WebView を作れない (Android System WebView の更新の途中など)。落ちずに、時間切れと同じ結果 (status 0) を返す
            Diag.e(TAG, "webview unavailable", e)
            main.post { finish(Result(0, null, "")) }
            return
        }
        main.postDelayed(timeout, TIMEOUT_MS)
        v.stopLoading() // 前のページの読み込みが残っていれば止める
        v.loadUrl(url)
    }

    /** 時間切れの処理を外し、WebView を片付ける。このあとは使えない。 */
    fun destroy() {
        main.removeCallbacks(timeout)
        callback = null
        web?.apply { stopLoading(); destroy() }
        web = null
    }

    /** 結果を 1 回だけ返す。完了と時間切れのどちらが先でも、あとから来たものは無視する。 */
    private fun finish(r: Result) {
        val cb = callback ?: return
        callback = null
        main.removeCallbacks(timeout)
        try { cb(r) } catch (e: Exception) { Diag.e(TAG, "result", e) }
    }

    /** stopHosts への移動を止めたとき、そのホストを控えて結果を返す (読み込みのコールバックの外で行う) */
    private fun stopBy(host: String) {
        redirectedTo = host
        main.post { finish(Result(status, host, "")) }
    }

    /** 画面に出さない WebView を作る。画像は読まず、ページの部分の通信は止める。 */
    private fun create(): WebView = WebView(ctx).apply {
        settings.javaScriptEnabled = true // evaluateJavascript で HTML を読むため
        settings.loadsImagesAutomatically = false
        webViewClient = object : WebViewClient() {
            /** 主フレーム以外は空で返し、stopHosts への読み込みは止める。 */
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (!request.isForMainFrame) return AppAssets.empty() // ページの部分は取りに行かない
                NetLog.page("probe", request)
                val host = request.url.host.orEmpty()
                if (host in stopHosts) { stopBy(host); return AppAssets.empty() }
                return null
            }

            // 転送 (サーバーの 302 など) も、ここを通る
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = request.url.host.orEmpty()
                if (host in stopHosts) { stopBy(host); return true }
                return false
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                NetLog.webError("probe", request, response.statusCode, response.responseHeaders)
                if (request.isForMainFrame) status = response.statusCode
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) main.post { finish(Result(0, null, "")) }
            }

            /**
             * 表示用のプロセスが落ちた (開いたページが落とした)。true を返さないとアプリごと終わる (セキュリティ監査 2026-12-13)。
             * 落ちた WebView はもう使えないので捨て、次の load で作り直す。結果は時間切れと同じ (status 0)
             */
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                Diag.w(TAG, "render process gone (crashed=${detail.didCrash()})")
                main.post {
                    if (web === view) { web = null; view.destroy() }
                    finish(Result(0, null, ""))
                }
                return true
            }

            /** 読み込みが終わったら、転送先を確かめて、HTML を取って結果を返す。 */
            override fun onPageFinished(view: WebView, url: String?) {
                if (callback == null || redirectedTo != null) return
                // 転送を開く前に止められなかったときの保険: 最後の URL が stopHosts なら、読まずに「そこへ移った」と返す
                val landed = android.net.Uri.parse(url.orEmpty()).host.orEmpty()
                if (landed in stopHosts) { redirectedTo = landed; finish(Result(status, landed, "")); return }
                view.evaluateJavascript("document.documentElement.outerHTML.slice(0, $MAX_HTML)") { raw ->
                    val html = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull().orEmpty()
                    finish(Result(status, null, html))
                }
            }
        }
    }

    companion object {
        private const val TAG = "Yomikura.probe"
        private const val TIMEOUT_MS = 25_000L
        private const val MAX_HTML = 200_000
    }
}
