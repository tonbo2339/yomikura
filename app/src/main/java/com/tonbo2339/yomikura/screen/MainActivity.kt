package com.tonbo2339.yomikura

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.Gravity
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.view.ViewCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.tonbo2339.yomikura.SiteConfig.LIST_URL
import com.tonbo2339.yomikura.SiteConfig.WELCOME_URL
import org.json.JSONObject

/**
 * アプリの唯一の画面。WebView (サイトのページ・アプリ内ページ) と上部バーを載せ、部品をつなぐ役目だけを持つ。
 * 部品ごとの仕事は次のとおり (ここに処理を足さず、該当する部品へ):
 *  - 保存データの読み取り: AppSettings / 起動ページ: StartPage / 外から来たリンク: LinkOpener
 *  - 上部バー: TopBar (タブ SiteTabs・メニュー SiteMenus / PageMenu・保存の帯 SaveStrip・スクロール連動 HeaderScroll) / 読み込みの線: LoadBar / お知らせ: Snack
 *  - WebView の通信と窓口の信頼: NovelClient / PageGate / TrustGate / JS の窓口: StoreBridge / OfflineBridge
 *  - 更新の確認: CollectController / 読書の補助: ReadingAids / 落ちたあとの開き直し: RenderCrash
 */
class MainActivity : AppCompatActivity(), BridgeHost {

    private lateinit var webView: WebView
    private lateinit var root: LinearLayout
    private lateinit var topBar: TopBar
    private lateinit var findBar: FindBar
    private lateinit var hostFilter: HostFilter
    private lateinit var injectedJs: String
    /** 版によってだけある連携 (アプリを開いたときに、時期なら自動で送る) */
    private lateinit var extras: ExtraHooks

    private val prefs by lazy { getSharedPreferences(Edition.PREFS_NAME, Context.MODE_PRIVATE) }
    private val cfg by lazy { AppSettings(this) }
    private val theme by lazy { BarTheme(this).also { t -> t.bgOverride = { cfg.barBg() } } }
    private val gate = PageGate()
    /** 縦書きで読む画面か (サイトの話ページ・保存した作品)。全画面・上のバーの判断に使う */
    private val mode by lazy { ReaderMode(cfg, gate) { webView.url } }
    /** 全画面・状態バーを残して広げる・全画面の時計 */
    private val fullscreen by lazy {
        FullscreenController(this, cfg, theme, gate, mode, { if (::root.isInitialized) root else null }, { px -> if (::topBar.isInitialized) topBar.setTopInset(px) })
    }
    /** 上のバー・左右のバーの置き場所と出し入れ (画面の組み立ては buildLayout) */
    private val bars by lazy { BarController(this, cfg, theme, gate, mode, fullscreen, { aids.speaking }, { webView }) }
    /** ページが状態バーの下に潜った量を、ページへ知らせる (上のタブバーを隠したとき、サイトの追従するヘッダーを時計の後ろから下げる) */
    private val tuck by lazy { StatusTuck(window.decorView, { if (::webView.isInitialized) webView else null }, bars::statusTuckPx, theme.dp) }
    private val snack by lazy { Snack(this, theme.dp) }
    private val loadBar by lazy { LoadBar(this) }
    private val offline by lazy { OfflineStore(java.io.File(filesDir, "offline")) }
    private val saveQueue by lazy { SaveQueue(java.io.File(filesDir, SaveQueue.FILE_NAME)) }
    private val startPage by lazy { StartPage(cfg, prefs, this) }
    private val renderCrash by lazy { RenderCrash(prefs) }
    private val menus by lazy { SiteMenus(theme, cfg, ::navigate) }
    private val ranking by lazy { RankingTarget(this, cfg, { webView }, ::onDataChanged) }
    private val pageActions by lazy { PageActions(this, { webView }, theme) }
    /** 読書の補助 (読み上げ・自動スクロール・音量キー)。読み上げは、画面を離れる・別のページへ移るときに止める */
    private val aids by lazy { ReadingAids(this, { webView }, cfg::settings, { !gate.app && SiteUrls.isWorkUrl(webView.url) }) }
    private val pageMenu by lazy { PageMenu(this, theme, cfg, { webView }, aids, pageActions, ranking, { findBar.show() }, ::navigate) }
    private val links by lazy { LinkOpener(this, theme, cfg, prefs, { webView }, startPage::url, ::navigate, { topBar.updateListCount() }) }
    private val collect by lazy { CollectController(this, cfg, hostFilter, collectUi, theme) }
    /** バックアップのファイルへの書き出し・読み込み (設定の「データの管理」)。registerForActivityResult のため、onCreate より前に作る */
    private val backupFiles = BackupFiles(this, ::evalJs, ::emitJs)
    /** 自分で入れたフォント (設定の「本文の見た目」)。ファイルを選ぶ画面も registerForActivityResult なので、ここで作る */
    private val fonts by lazy { CustomFonts(java.io.File(filesDir, "fonts")) }
    private val fontFiles = FontFiles(this, { fonts }, ::emitJs)

    override val updater: Updater by lazy { Updater(this, Edition.UPDATE_REPO, Edition.UPDATE_NEEDS_LOGIN) }
    override val updateNotice: UpdateNotice by lazy { UpdateNotice(prefs) }
    override val launcherIcon: LauncherIcon by lazy { LauncherIcon(this) }
    override val activity: AppCompatActivity get() = this
    override val appPageNow: Boolean get() = gate.app
    override val trustedPageNow: Boolean get() = gate.trusted
    override val pageUrlNow: String get() = gate.url
    override val totpUrlNow: String get() = gate.totpUrl
    override val collectingNow: Boolean get() = collect.running
    override val collectProgressText: String get() = collect.progress

    private var currentTheme = "auto"
    /** 裏での確認の設定 (変わったらアラームを掛け直す) */
    private var bgSignature = ""
    /** onDataChanged で最後に反映した設定 (JSON の文字列)。同じなら設定まわりの反映を省く (最初は null = 必ず反映) */
    private var lastSettingsSig: String? = null

    /** 画面の外 (裏の確認・保存のサービス) で保存データが変わった: バッジなどを直し、開いているリストにも描き直してもらう。BgCheck.onDataChanged に登録する (自分のものだけ外すため保持する) */
    private val bgListener: () -> Unit = {
        onDataChanged()
        if (onAppPage()) webView.evaluateJavascript("window.nhDataChanged && nhDataChanged()", null)
    }
    /** 裏での確認で確認画面が出たときの知らせ先 (onDestroy で、自分が登録したものだけ外す) */
    private val bgChallengeListener: (String) -> Unit = { collect.offerOpenSite(it) }

    private val collectUi = object : CollectController.Ui {
        override fun snack(text: String, action: Pair<String, () -> Unit>?) = Messages.show(this@MainActivity, text, action)
        override fun navigate(url: String) = this@MainActivity.navigate(url)
        override fun onAppPage() = this@MainActivity.onAppPage()
        override fun eval(script: String) = webView.evaluateJavascript(script, null)
        override fun listCountChanged() = topBar.updateListCount()
    }

    /** WebView の動き (NovelClient) から、画面の部品を動かす。 */
    private val clientHost = object : NovelClient.Host {
        override fun onR18LinkBlocked() = Messages.show(this@MainActivity, Edition.R18_OFF_WHY + "開きません")
        override fun onPageStarted() {
            if (findBar.isShowing) findBar.hide()
            aids.stopReading() // ページが変わったら、読み上げは止める
            val url = webView.url
            mode.onPageStarted(url)
            bars.refreshPageChrome()
            fullscreen.apply() // 縦書きの読書ページでは、切り欠きを避ける
            bars.onPageStarted(url, EXPECT_VERTICAL_MS) // 縦書きなら上のバーを本文に重ね、バーの出し方 (隠して始める・出して始める) を決める
        }
        override fun onPageKindChanged() = bars.refreshPageChrome()
        override fun onPathChanged() = aids.stopReading()
        override fun onRenderProcessGone(lastUrl: String?) {
            // 続けて落ちるとき (15 秒以内) は、同じページを開き直さず、起動ページから始める (RenderCrash)
            renderCrash.record(lastUrl)
            runOnUiThread {
                Messages.show(this@MainActivity, "表示が止まったので、開き直します", outlives = true)
                finish()
                startActivity(Intent(this@MainActivity, MainActivity::class.java))
            }
        }
        override fun onPageFinished(url: String?) {
            markLaunchOk() // 最初のページを開き終えた = 立ち上がった (LaunchGuard)
            startPage.recordLast(url)
            aids.onPageFinished() // 次の話へ自動で進んだあとなら、続けて読み上げる (設定 autoNextEpisode)
            fullscreen.apply()
            tuck.resend() // 新しい文書に、状態バーの下に潜った量を送り直す
            LoginCookies.sync(this@MainActivity) // サイトでログイン・ログアウトしたあとの状態を写す
        }
    }

    // ---- 起動・終了 ----

    // 保存済みのテーマは、画面の部品 (Resources) を作る前に適用する。マニフェストで uiMode の変化を自分で受けている (configChanges) ので、
    // onCreate で決めても起動時の画面には効かない (システムがダークで、設定がライトのとき暗いまま出ていた)
    /** 起動の直前: 入れ直し後の設定の復元と、保存済みのテーマの適用 */
    override fun attachBaseContext(newBase: Context) {
        // 起動中に落ちるのが続いていたら、安全な起動にする (LaunchGuard)。ほかの処理より先に「起動中」の印を立てる
        try {
            val launch = LaunchGuard.begin(newBase)
            launchId = launch.id
            safeStart = launch.safe
        } catch (e: Exception) { /* 数えられなくても、ふつうに起動する */ }
        // 入れ直した直後 (保存データが空) なら、Android のバックアップから戻った設定の写しを使う (SettingsBackup)
        optionalStep("settings restore") { SettingsBackup.restoreIfEmpty(newBase) }
        currentTheme = try { AppSettings(newBase).settings().optString("theme", "auto") } catch (e: Exception) { "auto" }
        applyTheme(currentTheme)
        super.attachBaseContext(newBase)
    }

    /** 画面を作る: 診断・ショートカット・フォントの確認のあと、WebView と部品を組み立て、最初のページを開く */
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        Diag.init(this) // エラーの記録 (診断情報に載せる)
        super.onCreate(savedInstanceState)
        if (safeStart) Diag.w(TAG, "safe start: the last launches ended before they were ready")
        backupFiles.restore(savedInstanceState)
        // 起動のときの付け足しの処理は、失敗しても先へ進む (optionalStep)。安全な起動では省く (どれかが落ちる原因かもしれないため)
        if (!safeStart) {
            optionalStep("launcher icon") { launcherIcon.applyPending() } // 「後で」で覚えたランチャーアイコンを、この起動で適用する
            // ランチャーの長押しのショートカット (続きから読む・リストを開く)。アイコンを切り替えたあとに出す
            // (ショートカットは、その時に有効な別名に付き、別名を無効にすると消えるため)
            runBackground("Yomikura-shortcuts") { Shortcuts.publish(this) }
        }

        optionalStep("font repair") { FontSelection.repair(this, fonts) } // 設定にあるフォントが端末に無ければ (入れ直したあと) サイト標準に戻す。ページを開く前に
        hostFilter = Edition.hostFilter(this)
        injectedJs = NHData.tokenJs + AppAssets.siteScripts(this)

        // WebView と、時計・ぼかしの部品を作ってから、画面の中身 (buildLayout) を組み立てる。
        // WebView を作れない (Android System WebView の更新の途中・無効にされている) ときは、落ちずに専用の画面へ移る
        webView = try {
            if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
            createWebView()
        } catch (e: Throwable) {
            Diag.e(TAG, "webview unavailable", e)
            StartupErrorActivity.open(this)
            finish()
            return
        }
        bars.refreshEdge()
        fullscreen.apply()
        bars.updateHandle()
        bgSignature = cfg.bgSignature()
        setContentView(FrameLayout(this).also { w ->
            w.addView(buildLayout(), FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            fullscreen.attach(w) // 時計と、その後ろのぼかしの帯 (ページの一番上の層)
        })
        tuck.attach()
        // 裏での確認: 書き換えを画面 (バッジ・上部バー) に反映し、アラームを掛け直す (アプリの更新後など)
        BgCheck.onDataChanged = bgListener
        BgCheck.onChallenge = bgChallengeListener
        optionalStep("alarm reschedule") { BgCheck.reschedule(this) }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (findBar.isShowing) findBar.hide() else closePageSheet { closed -> if (!closed) goBackInWeb() }
            }
        })
        // 保存データが消えていた・読めなかったので、自動の控えから戻した (DataSafety)。戻したのが裏のジョブでも、ここで知らせる
        val recovered = try { DataSafety.takeRecoveredNotice(this) } catch (e: Exception) { null }
        // 同じファイルの「変更点を見た」の記録も一緒に消えているので、変更点のダイアログは出さない (戻したお知らせと 2 つ重ねない)
        if (recovered != null) optionalStep("release notes seen") { ReleaseNotes.markSeen(prefs) }
        openFirstPage(savedInstanceState)
        // データに関わる大事なお知らせなので、すぐ消える帯ではなく、閉じるまで残るダイアログで出す
        if (recovered != null) optionalStep("recovered notice") {
            AppDialog(this, theme).title(DataSafety.RECOVERED_TITLE).message(recovered).button("閉じる", BottomSheet.Style.PRIMARY).show()
        }
        // 最初のページを開き終えたら (onPageFinished)、届かなくても一定時間たてば、立ち上がったことにする (LaunchGuard)
        MainThread.handler.postDelayed(launchReady, LaunchGuard.OK_AFTER_MS)
    }

    /** 安全な起動か (前回までの起動が、続けて立ち上がる前に終わった。LaunchGuard) */
    private var safeStart = false
    /** この画面の起動の番号 (LaunchGuard。印を外すのは自分の起動だけ) */
    private var launchId = 0L
    /** 立ち上がった (LaunchGuard の「起動中」の印を外した) か */
    private var launchOk = false
    private val launchReady = Runnable { markLaunchOk() }

    /** 立ち上がった: LaunchGuard の「起動中」の印を外す (1 回だけ) */
    private fun markLaunchOk() {
        if (launchOk) return
        launchOk = true
        MainThread.handler.removeCallbacks(launchReady)
        optionalStep("launch ok") { LaunchGuard.ok(this, launchId) }
    }

    /** WebView と窓口 (NHStore・NHDiag・NHOffline)、描画前に入れる JS を用意する。 */
    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            addJavascriptInterface(StoreBridge(this@MainActivity), "NHStore")
            addJavascriptInterface(DiagBridge(this@MainActivity), "NHDiag")
            addJavascriptInterface(TotpBridge(this@MainActivity), "NHTotp")
            addJavascriptInterface(FontBridge(this@MainActivity, fonts, fontFiles), "NHFonts")
            addJavascriptInterface(OfflineBridge(this@MainActivity, offline, saveQueue), "NHOffline")
            // 版によってだけある連携 (Edition.installExtras)。公開版は何もしない
            extras = Edition.installExtras(this@MainActivity, this, offline, ::emitJs, { gate.trusted }) { gate.app }
            webViewClient = NovelClient(this@MainActivity, gate, cfg, hostFilter, offline, fonts, injectedJs, clientHost)
            // ダウンロードになるリンク (アプリでは保存しない): ページは移らないので、窓口を今のページの扱いに戻す (NovelClient.cancelled と同じ)
            // WebView.url だけで戻さない (loadUrl の移動中は行き先を返すので、今のページにアプリ内ページの扱いを渡してしまう。PageGate.restore)
            setDownloadListener { _, _, _, _, _ -> gate.restore(url) }
            // WebChromeClient が無いと、サイトの確認ダイアログ (「本当に削除しますか？」など) が出ない。進み具合も受け取る
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView, newProgress: Int) =
                    loadBar.update(newProgress, show = !gate.app && cfg.showLoadBar()) // アプリ内の画面 (リスト・設定など) は一瞬で開くので、サイトのページだけ
            }
            setOnScrollChangeListener { _, _, scrollY, _, oldY -> bars.onWebScroll(scrollY, oldY) }
        }
        guardServiceWorkers()
        // ダークテーマのときは、ダーク未対応のサイトも自動で暗くする
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(web.settings, true)
        }
        applyTextZoom(web)
        // ヘッダー / フッターを隠す CSS は、ちらつかないようページ描画前に入れる
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            val origins = SiteUrls.INJECT_ORIGINS
            WebViewCompat.addDocumentStartJavaScript(
                web, AppAssets.earlyScripts(this), origins
            )
            // ページの読み込み完了 (onPageFinished) が遅れることがあり、そのままだと画面の部品の注入も遅れる。
            // そこで DOM が読めた時点でも注入する (onPageFinished の注入と二重になっても、注入 JS 側の仕組みで二重にならない)
            if (Edition.INJECT_AT_DOM_READY) {
                WebViewCompat.addDocumentStartJavaScript(
                    web,
                    "(function(){var run=function(){" + injectedJs + "\n};" +
                        "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();})();",
                    origins
                )
            }
        }
        return web
    }

    /**
     * サイトの Service Worker の通信にも、画面の WebView と同じ遮断 (NSFW モード中の R18・止める通信) を掛ける。
     * Service Worker の通信は WebViewClient.shouldInterceptRequest を通らないため (プロセス全体に効く。セキュリティ監査 2026-12-13)
     */
    private fun guardServiceWorkers() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) return
        ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = when {
                cfg.nsfwOn() && SiteUrls.isR18Url(request.url.toString()) -> AppAssets.forbidden()
                hostFilter.shouldBlock(request.url.host) -> AppAssets.empty()
                else -> null
            }
        })
    }

    /**
     * 最初に開くページを決める。優先順: ほかのアプリから渡された URL > 落ちる前のページ > 前回の画面の復元 > 初回の画面 > 起動ページ。
     * (リンクの扱いの細かい決まりは LinkOpener.atStart)
     */
    private fun openFirstPage(saved: Bundle?) {
        if (safeStart) return openSafeFirstPage()
        val linked = links.atStart(intent, saved)
        val welcome = startPage.needsWelcome()
        // 初期値が違う旧版から入れ替えたときは、NSFW モードをオフのまま引き継ぐ (一度だけ)。
        // 必ず初回判定 (needsWelcome。保存データが空かを見る) のあと: 先に印を書くと、新規インストールで初回画面が出なくなる
        optionalStep("nsfw migration") {
            if (Edition.KEEP_R18_ON_UPGRADE && NHData.obj(this).optInt("nsfwMigrated") != 1) NHData.update(this) { NHData.migrateNsfwDefault(it) }
        }
        // WebView のプロセスが落ちて作り直したとき (NovelClient.onRenderProcessGone): 落ちる前に開いていたページを開き直す
        val crashedAt = renderCrash.take()
        if (linked != null) {
            links.open(linked.url, coldStart = true, direct = linked.direct)
        } else if (crashedAt != null) {
            navigate(crashedAt)
        } else if (saved != null && webView.restoreState(saved) != null) {
            // 前の画面を戻した (戻せる履歴が無かったとき = まだ何も開いていなかったときは、下の起動ページへ。白い画面のままにしない)
        } else if (welcome) {
            navigate(WELCOME_URL) // 初めての起動: 使うサイトを選んでもらう (選び終わると起動ページへ進む)
            ReleaseNotes.markSeen(prefs) // 使い始めたばかりなので、変更点は出さない (次の起動でも出さない)
        } else {
            navigate(startPage.url())
            // 起動時の自動チェック: 起動ページを開いたまま、画面に出さずに確認する。ログインしているサイトだけが対象なので、
            // 先にログインの控え (logins) を最新にする (無いと、ログインしていない初回の起動でも確認が始まってしまう)
            LoginCookies.sync(this)
            val ac = cfg.autoCheck()
            DevLog.eventOf(DevLog.Category.CHECK, "launch auto-check", "due" to ac.due, "enabled" to ac.enabled, "sites" to ac.anySite, "sinceMin" to ac.sinceMin, "hours" to ac.hours)
            if (ac.due) collect.start(auto = true)
            // アプリを更新したあとの最初の起動なら、この版の変更点を 1 回だけ出す (リンクから開いた起動などでは出さず、次のふつうの起動に回す)
            optionalStep("release notes") { ReleaseNotes.takeOnce(this, prefs)?.let { ReleaseNotesDialog.show(this, theme, it) } }
        }
    }

    /**
     * 安全な起動の最初のページ (LaunchGuard)。前回のページ・ほかのアプリから渡されたページ・前の画面の復元は使わず
     * (そのどれかが落ちる原因かもしれないため)、リスト (初めてなら初回の画面) を開く。自動の確認・変更点の表示も省く
     */
    private fun openSafeFirstPage() {
        renderCrash.take() // 落ちる前のページは開き直さない (次の起動にも残さない)
        navigate(if (startPage.needsWelcome()) WELCOME_URL else LIST_URL)
        // 帯 (Messages) は、リストを開いたときのほかのお知らせに上書きされて見えないことがあるので、ダイアログで出す (めったに出ない)
        AppDialog(this, theme).title(SAFE_START_TITLE).message(SAFE_START_NOTE).button("閉じる", BottomSheet.Style.PRIMARY).show()
    }

    /**
     * 画面を消す・別のアプリから戻ったとき、WebView が背景の色だけの一色のままになることがある (触ると直る)。カクヨムの話ページで起き、なろう・ハーメルンでは出ない。
     * 原因 (Pixel 9 の実機で確かめた。DEV-NOTES の「一色 (真っ黒) になる件」): カクヨムのページは終わらない CSS アニメーション (見えないスピナー) を持つ。
     * 画面を消すと Android が描画の入れ物 (GPU) を捨てて、復帰で作り直すが、Chromium の描画役 (cc) は「見た目が変わっていない」と見て、作り直した入れ物に新しい画面を送らない。
     * 直し方: ページ全体の見た目を一瞬だけ変えて、全面の再描画を強いる。ページの長さに関係なく、スクロールの通知も出さない (20 回中 0 回。何もしないと 9 回)。
     * 効かなかった方法 (同じ実機): View の invalidate / requestLayout・レイヤーの種類の切り替え・WebView.onPause/onResume (どれも Android の側だけの操作で、Chromium に届かない)。
     * 元に戻すのを同じ処理の中で行うと、描画から見て何も変わらず効かないので、数コマあとにする。
     * 根の側の対処は、見えないスピナーの回転を止めること (site/sites.js の kakuyomu.still を early.js が差し込む。ゆすりを切っても 0 回)。
     * これは、ほかのサイトの終わらないアニメーションにも効く保険として残す。
     */
    private fun nudgeRepaint() {
        webView.post {
            webView.evaluateJavascript(
                "(function(){var d=document.documentElement;if(!d)return;var p=d.style.opacity;d.style.opacity='0.999';setTimeout(function(){d.style.opacity=p},$NUDGE_RETURN_MS)})()",
                null,
            )
        }
    }

    /** 文字の大きさ: 設定でオフなら、Android の「文字サイズ」の設定にかかわらず標準の大きさ (100%) にする */
    private fun applyTextZoom(web: WebView) {
        val scale = resources.configuration.fontScale
        // WebView の既定の倍率は、端末の文字サイズそのもの (0.85 倍なら 85)。合わせないときだけ 100 に固定する
        web.settings.textZoom = if (cfg.followSystemTextSize() && scale > 0f) Math.round(scale * 100f) else 100
    }

    /** 最後に画面を離れた時刻 (開発用ログの「復帰」に、離れていた長さを添える) */
    private var pausedAt = 0L

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) fullscreen.apply(force = true) // 通知やメニューを出したあとなど、システムバーが戻ってしまったとき、また隠す
    }

    /** 画面に戻ったとき: 文字の大きさ・描画の補正・保存の再開・バッジの更新・更新の確認をする */
    override fun onResume() {
        super.onResume()
        applyTextZoom(webView)
        val repaint = cfg.repaintOnResume()
        DevLog.eventOf(DevLog.Category.SCREEN, "resume", "pausedSec" to if (pausedAt > 0L) (System.currentTimeMillis() - pausedAt) / 1000L else null, "repaint" to repaint, "host" to webView.url?.let { android.net.Uri.parse(it).host })
        if (repaint) nudgeRepaint()
        RenderProbe.check(this, webView, "resume+1.5s", 1_500L) // 表示が一色のまま残っていないか (真っ黒の件)。開発用ログがオンのときだけ
        RenderProbe.check(this, webView, "resume+6s", 6_000L)
        BgCheck.foreground = true
        OfflineStatus.onChange = { runOnUiThread { bars.refreshSaveStrip() } }
        OfflineService.resumeIfPending(this, saveQueue) // 途中で止まった保存を続きから
        bars.refreshSaveStrip()
        topBar.updateListCount() // 裏での確認で増えた分をバッジに出す
        topBar.updateButtons() // 設定でカードを見た・印をオフにした直後の、新しい版の点
        evalJs(PLAN_CHANGED) // 端末の通知の設定から戻ったとき、設定画面の通知の案内を出し直す
        optionalStep("update notice") { checkUpdateNotice() }
        optionalStep("extras") { extras.autoIfDue() } // 連携先へ送る: 前回から設定の間隔がたっていれば送る
    }

    /** 画面を離れるとき: 設定の写しを保存して、前景の状態を戻す */
    override fun onPause() {
        super.onPause()
        SettingsBackup.save(this) // Android のバックアップの対象は設定の写しだけ。裏に回るときに写す
        pausedAt = System.currentTimeMillis()
        DevLog.eventOf(DevLog.Category.SCREEN, "pause")
        BgCheck.foreground = false
        OfflineStatus.onChange = null
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        DevLog.eventOf(DevLog.Category.SCREEN, "trimMemory", "level" to level)
    }

    /** 画面が見えなくなったとき: 読み上げは続けるが、通知を出せないときは止める */
    override fun onStop() {
        super.onStop()
        DevLog.eventOf(DevLog.Category.SCREEN, "stop")
        markLaunchOk() // 画面が見えなくなった = 起動中に落ちたのではない (最近使ったアプリから閉じる前にも通る。LaunchGuard)
        if (::extras.isInitialized) optionalStep("extras background") { extras.onBackground() } // 連携先へ、今の状態を送っておく
        DataSafety.autoSoon(this) // 保存データの自動の控え (前の控えから 30 分たっていれば。裏で)
        // 画面を離れても読み上げは続ける (前景サービスの通知・ロック画面から止められる)。通知を出せないとき (許可が無い) は、止められなくなるので止める
        if (!Notices.allowed(this)) aids.stopReading()
    }

    /** 画面を閉じるとき: 登録した知らせ・裏の処理を外し、WebView を壊す */
    override fun onDestroy() {
        markLaunchOk() // ふつうに閉じた (落ちたのではない。画面の作り直しも含む)。LaunchGuard の「起動中」の印を外す
        // WebView を作れずに閉じたとき (onCreate の途中で StartupErrorActivity へ移った): 部品は作っていないので、片付けるものは無い
        if (!::webView.isInitialized) { super.onDestroy(); return }
        Messages.detach(snack)
        MainMenu.dismissOpen() // 開いたままのメニューの窓を残さない (static に持つので、Activity ごと残ってしまう)
        collect.stop()
        bars.cancel()
        tuck.detach() // 壊した WebView へ送らない
        links.dismissSheet()
        aids.shutdown()
        if (BgCheck.onDataChanged === bgListener) BgCheck.onDataChanged = null
        if (BgCheck.onChallenge === bgChallengeListener) BgCheck.onChallenge = null
        if (::extras.isInitialized) extras.onDestroy()
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    /** 起動中にほかのアプリから URL を渡された (singleTask)。 */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        links.onNewIntent(intent)
    }

    /** 画面の状態を保存する (WebView の履歴と、バックアップの途中の状態) */
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
        backupFiles.save(outState)
    }

    /** キーを受けたら、先に読書の補助 (音量キーのページ送り) に渡し、残りを通常どおり処理する */
    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean = aids.onKey(event) || super.dispatchKeyEvent(event) // 音量キーでページを送る (設定 volumeKeys)

    /** 権限の答えが来たとき: 通知の許可なら、保存の状態をページに知らせる */
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_NOTIFY) evalJs(PLAN_CHANGED)
    }

    // テーマ (ライト / ダーク) が変わった: manifest の configChanges に uiMode があるので、作り直さずここで塗り直す
    /** 設定 (ライト / ダーク・回転・窓の大きさ) が変わったとき: 作り直さず、バー・時計・検索バーを塗り直す */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        MainMenu.dismissOpen()
        bars.onConfigurationChanged() // バー・検索バーの塗り直しと置き直し
        if (::topBar.isInitialized) fullscreen.updateClock() // 時計と、その後ろのグラデーションの色も、テーマに合わせる
    }

    // ---- 画面 ----

    /**
     * 上部バー + WebView。カメラや各バーに被らないよう inset を適用する。
     * キーボード (ime) の分も足す: Android 15 以降 (targetSdk 35 以上) は画面の端まで描く作りが強制され、adjustResize ではもう縮まないので、
     * 入れないと、設定の入力欄 (検索など) などがキーボードの下に隠れる。キーボードが出ているあいだは、下の余白がキーボードの高さになる
     */
    private fun buildLayout(): LinearLayout {
        root = LinearLayout(this)
        ViewCompat.setOnApplyWindowInsetsListener(root, fullscreen::applyInsets)
        // 上部バー → WebView の箱 (content) → 重ねる部品 (検索・読み込みの線・お知らせ・目印) の順に組む
        topBar = TopBar(this, theme, cfg, saveQueue, menus, ::navigate, { webView.reload() }, pageMenu::show, { gate.app }, { gate.settings }, { updateNotice.dotVisible(cfg.updateNotice(), BuildConfig.VERSION_NAME) })
        topBar.fill()
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        column.addView(topBar.header, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        // WebView の上に、ページ内検索・読み込みの線・下から出るお知らせのバーを重ねる
        val dp = theme.dp
        val content = object : FrameLayout(this) {
            // 指の動きは、WebView に渡す前に、上のバーへ先に使わせる (HeaderScroll.onTouch)
            override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
                bars.onContentTouch(ev)
                return super.dispatchTouchEvent(ev)
            }
        }

        content.addView(webView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        findBar = FindBar(this, webView, theme.pal.bg, theme.pal.text, theme.pal.subtext, dp)
        content.addView(findBar.view, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))
        findBar.onToggle = bars::layoutFindArea
        topBar.header.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> bars.layoutFindArea() } // 上のバーの出し入れで、検索バーの位置も合わせる
        content.addView(loadBar.view, FrameLayout.LayoutParams(MATCH_PARENT, maxOf(2, (2 * dp).toInt()), Gravity.TOP))
        Messages.attach(snack)
        content.addView(snack.view, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM).apply {
            val m = (12 * dp).toInt(); setMargins(m, 0, m, m)
        })
        val handle = BarHandle(this, theme, cfg, content, { topBar.hidden && (bars.edgeOn || !topBar.onTop) }) { bars.setBar(true) }
        content.addView(handle.view, FrameLayout.LayoutParams(1, 1))
        column.addView(content, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        val edgeReveal = EdgeReveal(dp) {
            if (bars.edgeOn || !topBar.onTop) bars.setBar(true) // 戻すのは、ページを触ったとき・下へスクロールしたとき (時間では戻さない)
        }
        bars.attach(topBar, root, column, content, findBar, handle, edgeReveal)
        bars.arrangeBar()
        bars.applyEdgeMode()
        topBar.applyColors(root, window, gate.queue)
        return root
    }

    /** 通知の許可の説明ダイアログを出している間 (続けて保存が始まっても、二重に出さない) */
    private var notifyDialogShowing = false

    /** 画面のタッチ: 隠したバーは端からのスワイプで出し、出ているバーはページを触ったとき (端から出す設定) に引っ込める (BarController) */
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        bars.onTouch(ev)

        return super.dispatchTouchEvent(ev)
    }
    /** アプリを開いたとき (前回の確認から半日以上たっていたら)、裏で新しい版を確認し、あれば ⋮ / 歯車に点を出す (UpdateNotice)。debug 版は更新できないので確認しない */
    private fun checkUpdateNotice() {
        if (BuildConfig.DEBUG) return
        val now = System.currentTimeMillis()
        if (!updateNotice.dueToCheck(cfg.updateNotice(), now)) return
        updateNotice.markTried(now) // 結果が出なくても、しばらくは試み直さない (画面に戻るたびに通信しない)
        val ua = userAgent()
        runBackground("Yomikura-update-notice") {
            val r = try { updater.check(ua, BuildConfig.VERSION_NAME) } catch (e: Exception) { return@runBackground } // 通信の失敗は、しばらくたってから開いたときにやり直す
            updateNotice.record(r.state, r.latest, now)
            runOnUiThread { if (::topBar.isInitialized) topBar.updateButtons() }
        }
    }

    /**
     * 戻る。エラー画面や、読み込み直して同じ URL が並んだ所は飛ばす (何歩戻るかは BackNav)。
     * 戻れないとき (ほかのアプリのリンクで開いた直後など) は、アプリを閉じる。
     */
    private fun goBackInWeb() {
        if (!BackNav.back(webView)) finish()
    }

    /**
     * 「戻る」の前に: 開いているページに、アプリのシート (サイトの「表示の設定」・ミュート = ui.js、アプリ内ページの確認・メニュー = app.js の nhBack) が
     * 開いていれば閉じる。done に、閉じたかを渡す。ページが重くて答えが来ないときは、待たずに戻る
     */
    private fun closePageSheet(done: (Boolean) -> Unit) {
        if (!gate.trusted) return done(false) // 対応サイトとアプリ内ページだけ (ほかのページに、「戻る」を止めさせない)
        var answered = false
        val answer = { closed: Boolean -> if (!answered && !isDestroyed) { answered = true; done(closed) } }
        val noAnswer = Runnable { answer(false) }
        MainThread.handler.postDelayed(noAnswer, BACK_ASK_MAX_MS)
        webView.evaluateJavascript("!!(window.nhBack && nhBack())") { r -> MainThread.handler.removeCallbacks(noAnswer); answer(r == "true") }
    }

    /**
     * WebView でページを開く。この画面から開くページは、すべてここを通す。
     * 保存データ・設定・ほかのアプリから来た URL も混ざるので、SiteUrls.safeNavUrl で https のものだけ開き、
     * `javascript:` などはアプリの画面の権限で動いてしまわないよう、開かずにリストへ行く。
     */
    private fun navigate(url: String) {
        val safe = SiteUrls.safeNavUrl(url)
        if (safe == null) {
            Diag.w(TAG, "blocked url: ${url.take(60)}")
            webView.loadUrl(LIST_URL)
            return
        }
        webView.loadUrl(safe)
    }

    /** テーマ (auto / light / dark) をアプリ全体に適用する。ダークのときはサイトも自動で暗くなる。 */
    private fun applyTheme(mode: String) {
        AppCompatDelegate.setDefaultNightMode(
            when (mode) {
                "dark" -> AppCompatDelegate.MODE_NIGHT_YES
                "light" -> AppCompatDelegate.MODE_NIGHT_NO
                else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
            }
        )
    }

    // ---- JS の窓口 (StoreBridge / OfflineBridge) から頼まれる操作 ----

    override fun nsfwOn(): Boolean = cfg.nsfwOn()
    override fun startUrl(): String = startPage.url()
    override fun collectNow() = collect.start(auto = false)
    override fun userAgent(): String = webView.settings.userAgentString
    override fun finishLaterBack(result: String) = links.finishLaterBack(result)
    override fun takeLater(url: String) = links.takeLater(url)
    override fun clearWebCache() = webView.clearCache(true)
    override fun launchInstaller(apk: java.io.File) = SystemActions.launchInstaller(this, apk)
    override fun openSystemSettings(kind: String) = SystemActions.openSettings(this, kind)
    override fun startExport(mode: String, files: List<Pair<String, String>>) = backupFiles.startExport(mode, files)
    override fun startImport() = backupFiles.startImport()

    /** いま WebView に出ているのがアプリ内ページ (yomikura.local) か (UI スレッドから)。サイトのページから端末側の操作をさせないため。 */
    // WebView.url ではなく確定した扱い (gate) で見る (loadUrl の移動中、WebView.url は行き先のアプリ内ページを返す)
    override fun onAppPage(): Boolean = gate.app

    /** 通知の許可を OS に求める (結果は onRequestPermissionsResult に届く) */
    override fun requestNotifyPermission() {
        requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFY)
    }

    /**
     * 通知の許可 (Android 13 以降) を求めてから、保存のサービスを始める。どのスレッドから呼んでもよい。
     * 裏に回っていて前景サービスを始められないとき (Android 12 以降) は、キューは順番待ちのまま残して、お知らせだけ出す。
     */
    override fun startSaving() = runOnUiThread {
        if (Build.VERSION.SDK_INT >= 33 && !Notices.permissionGranted(this)) {
            // 初回だけ、OS の許可の画面の前に、何のための許可かを説明する (保存はそのまま始める)
            val prefs = getSharedPreferences("notify_ask", MODE_PRIVATE)
            if (notifyDialogShowing) {
                // 説明を出している間に、続けて保存が始まっても、OS の許可の画面を重ねない
            } else if (!prefs.getBoolean("explained", false)) {
                notifyDialogShowing = true
                AppDialog(this, theme)
                    .title("通知の許可")
                    .message("保存の進み具合 (何話まで保存したか) を通知で表示するため、許可をお願いします。許可しなくても保存できますが、アプリを閉じている間の進み具合は見えません。")
                    .button("許可する", BottomSheet.Style.PRIMARY) { requestNotifyPermission() }
                    .button("今はしない")
                    .onDismiss { notifyDialogShowing = false; prefs.edit().putBoolean("explained", true).apply() } // 答えたとき (外を押して閉じたときも) 済みにする
                    .show()
            } else requestNotifyPermission()
        }
        if (!OfflineService.start(this)) Messages.show(this, "保存を始められませんでした。アプリを開いた状態で、保存キューからもう一度始めてください")
    }

    /** キューが書き換わった (JS の窓口から)。上部の保存の帯を直す */
    override fun queueChanged() = runOnUiThread { bars.refreshSaveStrip() }

    /** 保存データ (リスト・設定・履歴・読書位置など) とオフライン保存をすべて消し、初回の画面に戻る。ログイン情報は消さない。 */
    override fun wipeAll() {
        // 更新の確認の途中なら、画面の分も裏の分も止める (続けると、消したあとの空の保存データに、見つけた作品を書き足す)
        collect.stop()
        BgCheck.stopJob(this)
        NHData.wipe(this) // 自動の控えも消える
        SettingsBackup.clear(this) // 設定の写しも消す (残すと、消したあとの再起動や入れ直しで設定が戻る)
        runCatching { TotpVault(this).clear() } // なろうの 2 段階認証の鍵も消す (保存データとは別の保管庫なので、ここで消さないと残る)
        runCatching { fonts.clear() } // 入れたフォントも消す (設定の font は保存データと一緒に消えるので、ファイルだけ残さない)
        // オフライン保存も消す。ファイルが多いと時間がかかるので、ファイルを消すのは裏のスレッドで (画面を止めない)
        saveQueue.clearAll()
        OfflineService.send(this, OfflineService.ACTION_STOP)
        queueChanged()
        // 保存のサービスが止まるまでの書き込みは、キューを空にしてあるので断られる (OfflineStore.guarded)。消すだけでよい
        runBackground("Yomikura-main-bg") { runCatching { offline.deleteAll() } }
        startPage.markNeedsWelcome()
        links.forgetExternal()
        ListFill.forgetHints(this)
        onDataChanged()
        navigate(WELCOME_URL)
    }

    /** サイトの話ページ (縦書き) で、上部バーを隠す / 出す (ui/ui-vertical.js が頼む)。動きは BarController */
    override fun siteReaderBar(hide: Boolean) = bars.siteReaderBar(hide)

    /** 読書画面で、上のバーを隠す / 出す (reader.js が頼む)。動きは BarController */
    override fun readerBar(hide: Boolean) = bars.readerBar(hide)

    /**
     * アプリ内ページの JS を実行する。画面が終わっている・アプリ内ページでなくなっている (サイトのページへ移った) ときは何もしない
     * (アプリ内ページ向けの結果を、サイトのページの同名の関数に渡さないため)。どのスレッドからでも呼べる。
     */
    override fun evalJs(script: String) {
        runOnUiThread {
            if (isDestroyed || !gate.app) return@runOnUiThread
            webView.evaluateJavascript(script, null)
        }
    }

    /** 開いている画面の window.<fn>(JSON の文字列) を呼ぶ (無ければ何もしない)。どのスレッドからでも呼べる。 */
    override fun emitJs(fn: String, json: JSONObject) {
        evalJs("window.$fn&&$fn(${JSONObject.quote(json.toString())})")
    }

    /** 保存データが変わったとき: バッジ、上部バー (表示サイト)、テーマを反映する。 */
    // 画面のページの JS が書いた: アプリ内ページの書き込みだけ、版ごとの追加の処理に知らせる (読書中のサイトのページは数秒ごとに書くので知らせない)
    override fun onPageWrote() {
        if (onAppPage() && ::extras.isInitialized) optionalStep("extras page wrote") { extras.onAppPageWrote() }
    }

    override fun onDataChanged() {
        topBar.updateListCount() // リストの件数 (設定の外の readLater)。ほかは設定だけを見る
        // 読む位置・履歴の保存 (読書中は数秒ごと) では設定は変わらない。そのときは、バー・全画面・時計の作り直しや JS の呼び出しをしない
        val settingsSig = cfg.settings().toString()
        if (settingsSig == lastSettingsSig) return
        lastSettingsSig = settingsSig
        applyTextZoom(webView) // 設定の「端末の文字サイズに合わせる」を、すぐ効かせる
        bars.refreshEdge()
        fullscreen.apply()
        fullscreen.updateClock() // 時計を置く側 (左右) を変えたときも反映する (apply は、全画面・切り欠き・時計の有無が変わったときしか、やり直さない)
        bars.syncWithSettings()
        // 裏での確認の設定が変わったら、アラームを掛け直し、開いているリストの計画の表示も直す
        val bg = cfg.bgSignature()
        if (bg != bgSignature) {
            bgSignature = bg
            BgCheck.reschedule(this)
            evalJs(PLAN_CHANGED)
        }
        // 上のバーの並び・置き場所が変わったら、バーと左右のバーを作り直す
        if (bars.rebuildIfSettingsChanged()) fullscreen.updateClock()
        // テーマが変わったら、アプリ全体に適用し、開いているページ (主に設定画面) も読み直す
        val themeMode = cfg.settings().optString("theme", "auto")
        if (themeMode != currentTheme) {
            currentTheme = themeMode
            applyTheme(themeMode)
            // 開いているページ (主に設定画面) にもすぐ反映する
            webView.postDelayed({ webView.reload() }, 300)
        }
    }

    private companion object {
        const val TAG = "Yomikura"
        /** 裏での確認の予定・通知の許可が変わったことを、設定の画面へ知らせる JS */
        const val PLAN_CHANGED = "window.nhPlanChanged && nhPlanChanged()"
        /** 「戻る」で、シートが開いているかをページに聞くとき、答えを待つ長さ */
        const val BACK_ASK_MAX_MS = 300L
        /** 安全な起動 (LaunchGuard) のお知らせ */
        const val SAFE_START_TITLE = "リストを開きました"
        val SAFE_START_NOTE = "起動中にアプリが ${LaunchGuard.SAFE_AFTER} 回続けて終了したため、前回開いていたページではなく、リストを開きました。"
        const val REQ_NOTIFY = 1

        const val EXPECT_VERTICAL_MS = 8000L // 縦書きの見込みで開いたページが、縦書きにならないままこの時間たったら、ふつうの扱いに戻す

        /** 復帰時にページの見た目を一瞬変えて戻すまでの時間 (ミリ秒。数コマ分。短いと、変えたことが描画に出ない) */
        const val NUDGE_RETURN_MS = 80
    }
}
