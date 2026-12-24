package com.tonbo2339.yomikura

import androidx.appcompat.app.AppCompatActivity
import com.tonbo2339.yomikura.SiteConfig.COLLECT_PAGES
import com.tonbo2339.yomikura.SiteConfig.LIST_URL
import com.tonbo2339.yomikura.SiteConfig.LOGIN_PAGES

/**
 * 更新の確認を、画面を切り替えずに行う (CollectSession の WebView で巡回) 画面側の進行役: 始める・止める・進み具合・結果のお知らせ。
 * 確認画面 (Cloudflare など) で止まったサイトは、全画面で出して通してもらうか尋ねる。巡回そのものは CollectSession / Collector、
 * 結果の文とボタンの決め方は CollectSummary、手動の 10 分制限は CollectCooldown。画面の操作は [Ui] を通す。
 */
private const val WEBVIEW_UNAVAILABLE = "ブラウザ機能 (WebView) が使えないため、更新を確認できませんでした"

class CollectController(
    private val activity: AppCompatActivity,
    private val cfg: AppSettings,
    private val hostFilter: HostFilter,
    private val ui: Ui,
    private val theme: BarTheme,
) {
    /** 確認が画面に頼む操作。実装は画面側 (MainActivity) で行う。 */
    interface Ui {
        /** 下に短いお知らせを出す (action があればボタンを付ける) */
        fun snack(text: String, action: Pair<String, () -> Unit>? = null)
        /** URL を画面で開く */
        fun navigate(url: String)
        /** アプリ内ページが出ているか (UI スレッドから) */
        fun onAppPage(): Boolean
        /** ページの JS を、画面の WebView でそのまま実行する */
        fun eval(script: String)
        /** 確認で保存データが変わった: リストのバッジを直す */
        fun listCountChanged()
    }

    /** 画面に出さない更新の確認 (「更新」ボタン / 起動時の自動確認)。確認中だけある (確認画面で待っているサイトがあれば、終わったあとも残る) */
    private var session: CollectSession? = null
    /** 確認画面で止まったサイトを、全画面で出して通してもらう画面と、その前の問いかけ */
    private val challengeScreen by lazy { ChallengeScreen(activity) }
    private var prompt: AppDialog? = null
    /** prompt がどのサイトの問いかけか */
    private var promptSite: String? = null
    /** 確認画面を通して終わったサイトの「完了しました」(次の結果の知らせに付ける) */
    private var doneNote: String? = null

    @Volatile var running = false
        private set
    /** 確認の進み具合 (「2 / 4」)。リストを後から開いたときにも出せるように持っておく */
    @Volatile var progress = ""
        private set

    /** 更新の確認を始める。auto = 起動時の自動確認: 何も無ければ黙っている。 */
    fun start(auto: Boolean) {
        // この画面の確認か、裏での確認 (BgCheckJob) が進んでいる間は始めない
        if (Collector.crawling()) {
            DevLog.eventOf(DevLog.Category.CHECK, "app skip", "reason" to "already checking", "auto" to auto)
            if (!auto) ui.snack("更新を確認しています…")
            return
        }
        // この版だけの裏の巡回が、サイトを読んでいる間も始めない (同じサイトへ 2 つの WebView から続けてアクセスしない)
        if (Edition.extraCrawling()) {
            DevLog.eventOf(DevLog.Category.CHECK, "app skip", "reason" to "extra crawling", "auto" to auto)
            if (!auto) ui.snack("ほかの処理がサイトを読み込んでいます。少し待ってから、もう一度お試しください")
            return
        }
        // 回線が無いときは始めない (読み込みに失敗し続けて、止まるまで「確認中」のままになり、待ち時間も数えてしまう)
        if (!Connectivity.hasNetwork(activity)) {
            DevLog.eventOf(DevLog.Category.CHECK, "app skip", "reason" to "no network", "auto" to auto)
            if (!auto) ui.snack("通信できないため、更新を確認できません")
            return
        }
        // 手動の確認は、前回の確認 (途中で止まったものも) から 10 分は始めない (サイトへ続けてアクセスしないため)。デバッグのスイッチ (forceManualCheck) がオンなら除く
        val force = cfg.forceManualCheck()
        if (!auto && !force) {
            val wait = CollectCooldown.remainingMs(CollectCooldown.lastOf(cfg.data()), System.currentTimeMillis())
            if (wait > 0) {
                DevLog.eventOf(DevLog.Category.CHECK, "app skip", "reason" to "cooldown", "waitMin" to CollectCooldown.remainingMinutes(wait), "auto" to auto)
                ui.snack("続けて確認できるのは、前回から ${CollectCooldown.MINUTES} 分後です (あと ${CollectCooldown.remainingMinutes(wait)} 分)")
                return
            }
        }
        val startUrl = SiteConfig.collectStartUrl(cfg.data(), if (auto) "fg-auto" else "fg", forceManual = force)
        if (startUrl == null) {
            DevLog.eventOf(DevLog.Category.CHECK, "app skip", "reason" to "no site to check (or all resting)", "auto" to auto)
            if (!auto) {
                // 対象のサイトはあるが、どれもアクセスを止められて休んでいる (SiteRest)
                ui.snack(when {
                    SiteConfig.collectAnyActive(cfg.data()) -> "アクセスが制限されたサイトは、しばらく確認を休んでいます。少し待ってからお試しください"
                    SiteConfig.collectAny(cfg.data()) -> "確認するサイトにログインしていません。設定の「ログイン」からログインしてください"
                    else -> "更新を確認するサイトがありません。設定の「作品の更新確認」で選べます"
                })
            }
            return
        }
        stop() // 前回、確認画面で待ったまま残っているもの
        DevLog.eventOf(DevLog.Category.CHECK, "app start", "auto" to auto, "force" to force)
        session = try { newSession(startUrl, auto) } catch (e: Exception) {
            // WebView を作れない (Android System WebView の更新の途中など)。落ちずに知らせる (確認していないので、手動の 10 分制限も始めない)
            Diag.e("Yomikura.collect", "collect unavailable", e)
            if (!auto) ui.snack(WEBVIEW_UNAVAILABLE)
            return
        }
        CollectCooldown.markStarted(activity)
        setRunning(true)
    }

    /** 画面での確認のまとまりを作って動かす (WebView を作れなければ例外) */
    private fun newSession(startUrl: String, auto: Boolean): CollectSession =
        CollectSession(
            activity, hostFilter, startUrl,
            onProgress = { i, n ->
                progress = "$i / $n"
                if (running) ui.eval("window.nhProgress && nhProgress($i,$n)")
            },
            onChallenge = ::askChallenge,
            onHeldEnd = { site, ok -> closeChallenge(site, ok) },
        ) { log ->
            setRunning(false)
            val r = log?.let { BgCheck.parse(it) }
            DevLog.eventOf(DevLog.Category.CHECK, "app done", "auto" to auto, "finished" to (log != null), "fresh" to r?.fresh?.size, "errors" to r?.errors?.joinToString(",")?.ifEmpty { null })
            showResult(log, auto)
        }

    /** 画面での確認を全部やめる。WebView を壊す前に、それを出している画面と問いかけを閉じる */
    fun stop() {
        doneNote = null
        dismissPrompt()
        challengeScreen.dismiss()
        session?.cancel()
        session = null
        if (running) setRunning(false) // やめた確認は、終わりの知らせ (onDone) が来ない。戻さないと、リストの更新ボタンが「確認中」のまま押せなくなる
    }

    /** 裏の確認 (アプリを開く前から動いていた分) で確認画面が出たとき: サイトを開いて通してもらうよう問いかける */
    fun offerOpenSite(site: String) =
        promptChallenge(site, "サイトを開いて確認を済ませてください。そのあと、もう一度更新を確認してください。", "開く") { ui.navigate(COLLECT_PAGES[site] ?: LIST_URL) }

    /** 確認中の表示: リスト画面の更新アイコンを回す (終わったら描き直す)。 */
    private fun setRunning(on: Boolean) {
        val changed = running != on
        running = on
        if (!on) progress = ""
        if (changed) ui.eval("window.nhCollecting && nhCollecting($on)")
    }

    /**
     * サイトが確認画面で止まった: 画面に出して通してもらうか尋ねる。ほかのサイトの確認は、そのまま続いている。
     * 通れば、その WebView が続きを取得して、結果が加わる。
     */
    private fun askChallenge(site: String, held: Collector) =
        promptChallenge(site, "確認画面を開いて確認を済ませてください。ほかのサイトの確認は続けています。", "確認画面を開く") { showChallenge(site, held) }

    /** 待っている Collector の WebView を全画面で出す (もう終わっていれば、その旨を知らせる) */
    private fun showChallenge(site: String, held: Collector) {
        val web = held.view ?: return ui.snack("確認画面はすでに終わっています")
        challengeScreen.show(site, BgCheck.siteName(site) + "の確認画面", web)
    }

    /** 「(サイト) で確認画面が出ました」の問いかけ。前の問いかけは閉じる */
    private fun promptChallenge(site: String, message: String, positive: String, onPositive: () -> Unit) {
        if (activity.isFinishing || activity.isDestroyed) return
        prompt?.dismiss()
        // 読書中などアプリ内ページでないときは、読みの邪魔にならないよう、ほかのお知らせと同じ下の表示にする
        if (!ui.onAppPage()) {
            ui.snack("${BgCheck.siteName(site)}で確認画面が出ました。$message", positive to onPositive)
            return
        }
        promptSite = site
        prompt = AppDialog(activity, theme)
            .title("${BgCheck.siteName(site)}で確認画面が出ました")
            .message(message)
            .button(positive, BottomSheet.Style.PRIMARY, onPositive)
            .button("あとで")
            .show()
    }

    /** 確認画面で待っていたサイトの巡回が終わった (通った / 時間切れ): そのサイトの問いかけと画面を閉じる (ほかのサイトのものは残す) */
    private fun closeChallenge(site: String, ok: Boolean) {
        if (ok) doneNote = BgCheck.siteName(site) + "の確認が完了しました"
        if (promptSite == site) dismissPrompt()
        challengeScreen.dismiss(site)
    }

    /** 問いかけを閉じて、覚えていたサイトも消す */
    private fun dismissPrompt() {
        prompt?.dismiss()
        prompt = null
        promptSite = null
    }

    /** 確認の結果を出す: 「N 作品の更新をリストに追加しました」「新しい話のある作品はありませんでした」と、確認できなかったサイト。 */
    private fun showResult(log: String?, auto: Boolean) {
        ui.listCountChanged()
        if (log == null) {
            // 「もう一度」は出さない: 止まった確認も 10 分の待ちに数える (CollectCooldown.lastOf) ので、すぐには押せないため
            if (!auto) ui.snack("更新を確認できませんでした (ページが進みませんでした)。" +
                if (cfg.forceManualCheck()) "もう一度お試しください" else "${CollectCooldown.MINUTES} 分ほどたってから、もう一度お試しください")
            return
        }
        // 文とボタンは CollectSummary が決める。開く先の URL はここで決める
        val sum = CollectSummary.of(BgCheck.parse(log), auto, ui.onAppPage()) ?: return
        val action: Pair<String, () -> Unit>? = when (val act = sum.action) {
            is CollectSummary.Action.OpenSite -> "開く" to {
                // 確認画面で待っている WebView があればそれを出す。無ければ (時間切れなど) サイトのページを開く
                val held = session?.heldFor(act.site)
                if (held != null) showChallenge(act.site, held) else ui.navigate(COLLECT_PAGES[act.site] ?: LIST_URL)
            }
            is CollectSummary.Action.Login -> "ログイン" to { ui.navigate(LOGIN_PAGES[act.site] ?: LIST_URL) }
            CollectSummary.Action.List -> "リスト" to { ui.navigate(LIST_URL) }
            null -> null
        }
        // 確認画面を通して取得まで終わったサイトがあれば、結果の前に「完了しました」を付ける
        val note = doneNote?.let { it + "\n" }.orEmpty()
        doneNote = null
        ui.snack(note + sum.text, action)
    }
}
