package com.tonbo2339.yomikura

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * 画面の WebView の WebViewClient: 通信の振り分け (アプリ内ページ・NSFW モード・止める通信の判定 HostFilter)、移動の可否、エラー画面、ページの開始 / 終了で窓口 (PageGate) と注入 JS を切り替える。
 * 画面を動かす部分 (バー・読み上げ・再起動など) は [Host] を通して頼む。
 */
class NovelClient(
    private val ctx: Context,
    private val gate: PageGate,
    private val cfg: AppSettings,
    private val hostFilter: HostFilter,
    private val offline: OfflineStore,
    private val fonts: CustomFonts,
    /** 対応サイトのページに注入する JS (AppAssets.siteScripts) */
    private val injectedJs: String,
    private val events: Host,
) : WebViewClient() {

    /** 画面 (MainActivity) に頼む操作。実際の動きは画面側で行う。 */
    interface Host {
        /** NSFW モード中に R18 へのリンクを押された (遷移はしない。下に小さく知らせる) */
        fun onR18LinkBlocked()
        /** 新しいページが始まった (ページ側の状態を直す: ページ内検索・読み上げを閉じ、バーを出す) */
        fun onPageStarted()
        /** ページの種類 (アプリ内ページか・保存キューか・設定か) が変わった: 帯とボタンを直す */
        fun onPageKindChanged()
        /** 読み込み直さない移動 (カクヨムの話から話へ) でパスが変わった */
        fun onPathChanged()
        /** WebView の表示用プロセスが落ちた。lastUrl = 落ちたときに開いていたページ */
        fun onRenderProcessGone(lastUrl: String?)
        /** ページの読み込みが終わった (最後に開いたページの控え・ログインの写し) */
        fun onPageFinished(url: String?)
    }

    /** 読み込み直さない移動 (カクヨムの話から話へ) では onPageStarted が呼ばれないので、パスが変わったら知らせる */
    private var historyPath: String? = null

    /** 読み込むリソースの振り分け。アプリ内ページ・保存した挿絵・フォントは自分で返し、NSFW モード中の R18 へは通信しない。 */
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        NetLog.page("view", request)
        val host = request.url.host
        val main = request.isForMainFrame
        // 起動して最初のページは、onPageStarted (画面のスレッド) より先にページの JS が動くことがある (インストール直後など、画面のスレッドが混んでいるとき)。
        // そのままだと窓口が「信頼しないページ」として空を返し、リストが空で描かれる。まだ前のページが無いうちだけ、最初のページの URL で先に決める
        if (!gate.started && main) gate.firstLoad(request.url.toString())
        // 信用しないページへ移るときは、読み込みの前 (転送の 1 回ごとにも呼ばれる) に、ここで窓口を閉じる。
        // onPageStarted は画面のスレッドに遅れて届くので、それまでの間に新しいページの JS が、前のページ (アプリ内ページなど) の扱いで窓口を使えてしまうため。
        // 開くのはここではしない (開くのは onPageStarted。読み込まれなかった移動で、窓口が開いたままにならないように)
        if (gate.started && main) gate.begin(request.url.toString()) // 確定 (onPageStarted) までは「移動の途中」(認証アプリのコードを渡さない・注入しない。PageGate.pending)
        if (gate.started && main && !TrustGate.classify(request.url.toString()).trusted) gate.close()
        // アプリ内ページから対応サイトへ移るときも、読み込みの前に「アプリ内ページだけの窓口」(全データの削除など) を外す (理由は上と同じ。PageGate.leaveApp)
        else if (gate.started && main && host != TrustGate.APP_HOST && gate.app) gate.leaveApp(request.url.toString())
        // アプリ内ページ (https://yomikura.local/xxx) は assets/web から、/js/xxx は assets/js から返す
        if (host == TrustGate.APP_HOST) {
            // アプリ内ページは GET だけ。ほかのサイトのフォームの送信 (POST) は shouldOverrideUrlLoading を通らないので、ここで断る
            // (アプリ内ページへは、アプリ内ページか対応サイトのページからだけ移れる、の決まりをすり抜けないように)
            if (main && request.method != "GET") return AppAssets.forbidden()
            val path = request.url.path.orEmpty()
            // アプリ内ページ (HTML。合言葉が入る) は主フレームにだけ返す (対応サイトの上の広告などの iframe に読み込ませない)
            if (!main && AppAssets.isPagePath(path)) return AppAssets.forbidden()
            // 保存した挿絵 (読む画面が /offline-img/<サイト>/<ID>/<名前> で指す)。アプリ内ページからだけ
            // (サイトのページが <img> で保存した作品の有無を探れないようにする)
            if (path.startsWith("/offline-img/")) {
                return if (gate.app) AppAssets.offlineImage(offline, path.removePrefix("/offline-img/")) else AppAssets.forbidden()
            }
            // 自分で入れたフォント。対応サイトのページの @font-face からも読まれる (信用しないページには返さない)。
            // サイトのページには、端末ごとの id を見せない (ページの広告・解析の JS から見える): サイトは /font/current (いま選んでいるフォント)、id で読めるのはアプリ内ページだけ
            if (path.startsWith("/font/")) {
                if (!gate.trusted) return AppAssets.forbidden()
                val name = path.removePrefix("/font/")
                val id = when {
                    name == "current" -> FontSelection.idOf(cfg.settings().optString("font")).orEmpty()
                    gate.app -> name
                    else -> ""
                }
                return AppAssets.customFont(fonts, id, corsOrigin(request))
            }
            return AppAssets.appAsset(ctx, path.trimStart('/').ifEmpty { "list.html" })
        }
        // NSFW モード: R18 のサイトへは一切アクセスしない (ページも画像も通信しない)
        if (cfg.nsfwOn() && SiteUrls.isR18Url(request.url.toString())) {
            Log.d(TAG, "nsfw blocked $host")
            return if (main) AppAssets.nsfwBlockedPage() else AppAssets.forbidden()
        }
        if (hostFilter.shouldBlock(host)) {
            Log.d(TAG, "blocked $host")
            return AppAssets.empty()
        }
        return null
    }

    /**
     * フォントの CORS で許す要求元 (Origin ヘッダー)。対応サイトの https かアプリ内ページのときだけ、その origin を返す。
     * それ以外 (広告の iframe・Origin なし・"null") は null (CORS を許さない = fetch で中身を読ませない)
     */
    private fun corsOrigin(request: WebResourceRequest): String? =
        request.requestHeaders.entries.firstOrNull { it.key.equals("Origin", ignoreCase = true) }?.value
            ?.takeIf { TrustGate.classify(it).trusted }

    /** ページ内のリンクで移動するとき、止めるかどうかを決める。止めたら true (今のページに留まる) */
    // intent:// などの外部スキームは無視する
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val scheme = request.url.scheme
        if (scheme != "http" && scheme != "https") return cancelled(view, request)
        // アプリ内ページ (端末の操作の窓口を持つ) へは、アプリ内ページか対応サイトのページからだけ移れる (ほかのサイトのリンクから開かせない)
        if (request.url.host == TrustGate.APP_HOST && !gate.trusted) return cancelled(view, request)
        // NSFW モード: R18 へのリンクは遷移せず、今のページに留まって下に小さく知らせる (専用の画面は出さない)
        if (cfg.nsfwOn() && SiteUrls.isR18Url(request.url.toString())) {
            events.onR18LinkBlocked()
            return cancelled(view, request)
        }
        // 対応サイト以外 (広告の転送先・本文中の外部リンク) へ、タップして移るときは、既定のブラウザで開く (読んでいる画面を広告に置き換えない)。
        // タップによらない移動 (サイトの転送・ページの JS) は今まで通り。アプリ内ページ・対応サイトは上で信頼済み
        if (cfg.externalLinksInBrowser() && request.isForMainFrame && request.hasGesture() && !TrustGate.classify(request.url.toString()).trusted &&
            !SiteUrls.isSupportedHost(request.url.host.orEmpty().lowercase())) {
            openExternal(request.url)
            return cancelled(view, request)
        }
        return false
    }

    /** 対応サイト以外のリンクを既定のブラウザで開く。開けなければ案内を出す。 */
    private fun openExternal(url: Uri) {
        try {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            Messages.show(ctx, "ブラウザを開けませんでした")
        }
    }

    /**
     * 移動をやめた (今のページに留まる)。shouldInterceptRequest で、信用しない移動先のために先に閉じた窓口を、
     * 今のページの扱いに戻す (戻さないと、今のページで読書位置などが書けなくなる)。true を返す。
     * WebView.url だけで戻さない (loadUrl の移動中は行き先を返すので、今のページにアプリ内ページの扱いを渡してしまう。PageGate.restore)
     */
    private fun cancelled(view: WebView, request: WebResourceRequest): Boolean {
        if (request.isForMainFrame) gate.restore(view.url)
        return true
    }

    /** 読み込み失敗の通知。中断 (ERR_ABORTED) 以外は、アプリのエラー画面 (showError) に替える。 */
    // 読み込みに失敗したとき (電波が無い・タイムアウトなど): 英語のエラー画面の代わりに、アプリの画面を出す
    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) Log.d(TAG, "error ${error.errorCode} ${error.description} ${request.url}")
        if (!request.isForMainFrame || request.url.host == TrustGate.APP_HOST) return
        val why = error.description?.toString().orEmpty()
        // 読み込み中に別のページへ移ったとき・ダウンロードなど (失敗ではない)。
        // 窓口はここでは戻さない (次の移動が先に窓口を閉じていたら、開け直してしまうため。ダウンロードは setDownloadListener が戻す)
        if ("ERR_ABORTED" in why) return
        showError(view, request.url.toString(), why)
    }

    // 本文の無い HTTP のエラー (広告の転送先など) は onReceivedError が呼ばれず、Chromium のエラー画面のまま残る。
    // 状態の番号だけ覚えておき、終わったページがそのエラー画面なら (onPageFinished)、アプリの画面に替える
    private var lastHttpError: Pair<String, Int>? = null

    /** HTTP のエラー応答を記録する (メイン フレームのものは lastHttpError に控える)。 */
    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
        NetLog.webError("view", request, response.statusCode, response.responseHeaders)
        if (request.isForMainFrame) lastHttpError = request.url.toString() to response.statusCode
    }

    // onReceivedError がアプリのエラー画面を出したページ。onPageFinished の置き換えで、理由なしにもう一度出さない
    private var shownErrorFor: String? = null

    /** アプリのエラー画面 (error.html) を、読めなかった URL と理由つきで開く。 */
    private fun showError(view: WebView, url: String, why: String) {
        shownErrorFor = url
        view.loadUrl("https://${TrustGate.APP_HOST}/error.html?u=${Uri.encode(url)}&m=${Uri.encode(why)}")
    }

    /** WebView の表示用プロセスが落ちたことを画面へ知らせる。アプリ自体は落とさない (true を返す)。 */
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        Diag.w(TAG, "render process gone (crashed=${detail.didCrash()})")
        events.onRenderProcessGone(view.url)
        return true
    }

    /** 新しいページが始まったとき、ページの扱いを決め直して画面へ知らせる。 */
    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        Log.d(TAG, "page $url")
        gate.commit(url)
        gate.started = true
        if (url != null && Uri.parse(url).host != TrustGate.APP_HOST) shownErrorFor = null // 新しく読み込む (「もう一度読み込む」も) ので、置き換えの判定をやり直す
        events.onPageStarted()
    }

    /** 履歴の書き換え (pushState など) で URL が変わったとき、パスが変わったら画面へ知らせる。 */
    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
        gate.navigating(url) // 履歴の書き換え (pushState) で URL が変わるとき
        val path = url?.let { Uri.parse(it).let { u -> "${u.host}${u.path}" } }
        if (path != historyPath) {
            historyPath = path
            events.onPathChanged()
        }
    }

    /** ページの読み込みが終わったとき。読めなかったページはエラー画面に替え、対応サイトのページには合言葉と注入 JS を入れる。 */
    override fun onPageFinished(view: WebView, url: String?) {
        // エラー画面のとき、url は chrome-error://… のことがある (読み込めなかった URL は view.url に残る)
        view.evaluateJavascript("location.protocol") { p ->
            val failed = view.url
            if (p != "\"chrome-error:\"" || failed == null || failed == shownErrorFor || !failed.startsWith("https://") || Uri.parse(failed).host == TrustGate.APP_HOST) return@evaluateJavascript
            Log.d(TAG, "error page for $failed (finished $url)")
            showError(view, failed, lastHttpError?.takeIf { it.first == failed }?.let { "HTTP ${it.second}" }.orEmpty())
        }
        // 合言葉と画面の部品は、対応サイトの https のページにだけ入れる (アプリ内ページは core/ と app.js を自分で読み込むので入れない)。
        // 次のページへの移動の途中 (PageGate.pending) なら、扱いも注入も触らない: これは前の文書の遅れて届いた知らせかもしれず、
        // いま WebView にある文書は、もう次の (信用しない) 文書かもしれない (そこに合言葉を入れない)
        if (!gate.pending) {
            // 終わったときの URL で、扱いを下げる (上げるのは onPageStarted の確定だけ。PageGate.lower)
            if (gate.lower(url)) events.onPageKindChanged()
            gate.navigating(url) // 転送の先の URL で揃える (目安の URL)
            // 終わったページと、いま WebView にあるページの両方が対応サイトのときだけ入れる。注入 JS の合言葉は、実行する文書の上でも
            // 「最上位のフレーム・対応サイトの https」をもう一度確かめてから入る (NHData.tokenJs)
            if (TrustGate.classify(url).injectable && TrustGate.classify(view.url).injectable) view.evaluateJavascript(injectedJs, null)
        }
        events.onPageFinished(url)
    }

    private companion object { const val TAG = "Yomikura" }
}
