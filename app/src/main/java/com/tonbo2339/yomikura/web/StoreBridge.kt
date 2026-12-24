package com.tonbo2339.yomikura

import android.os.Build
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * JS から使う窓口 (NHStore)。保存データはサイト (origin) をまたいで共有するので、JSON 文字列をそのまま SharedPreferences に置く。
 * 端末の操作や更新など、サイトのページから使わせたくないものはアプリ内ページからだけ受け付ける。
 * JS からは名前と引数の数で呼ばれるので、メソッドの名前と形は変えない。
 *
 * ここは「誰から受け付けるか」の確認と JS との受け渡しだけ。中身の処理は役割ごとのクラスにある:
 * 更新 = UpdateFlow / ログアウト = LogoutFlow / R18 の判別 = ListFill / 確認の進行 = host (MainActivity → CollectController)。
 */
class StoreBridge(host: StoreHost) : GuardedBridge<StoreHost>(host) {
    private val update = UpdateFlow(host)
    private val logout = LogoutFlow(host)
    private val listFill = ListFill(host)

    // ---- 保存データ: 合言葉 (NHData.token) を持つページ本体からだけ。対応サイトかアプリ内ページのときだけ (trustedPageNow) ----

    /** 保存データの JSON を返す。合言葉が正しく、対応サイトかアプリ内ページのときだけ (違えば空)。 */
    @JavascriptInterface
    fun get(t: String?): String = if (trusted(t)) NHData.get(ctx) else ""

    /** 保存データの版番号 (対応サイトかアプリ内ページのときだけ。違えば [NHData.NO_VERSION])。 */
    // 0 を返さない: 0 は、起動してからまだ書いていないときの本物の版。信頼される前のページが空の中身と 0 を受け取り、信頼されたあとに
    // setIf(空の中身, 0) を呼ぶと、版が合ってしまい、保存データ全部を空で上書きできた
    @JavascriptInterface
    fun version(): Long = if (host.trustedPageNow) NHData.version else NHData.NO_VERSION

    /** 保存データを書き、画面へ知らせる。合言葉が違えば何もしない。 */
    @JavascriptInterface
    fun set(json: String, t: String?) {
        if (!trusted(t)) return
        NHData.set(ctx, json)
        onUi { host.onDataChanged(); host.onPageWrote() }
    }

    /** 版が v のままなら書いて true (NH.update が使う)。ほかが先に書いていたら false (読み直してやり直す)。 */
    @JavascriptInterface
    fun setIf(json: String, v: Long, t: String?): Boolean {
        if (!trusted(t)) return false
        val done = NHData.setIf(ctx, json, v)
        if (done) onUi { host.onDataChanged(); host.onPageWrote() }
        return done
    }

    // ---- 更新の確認 ----

    /** 更新の確認を始める (リスト画面の更新ボタン)。アプリ内ページからだけ受け付ける。 */
    @JavascriptInterface
    fun collectNow() = onUiForApp { host.collectNow() }

    /** 手動の「更新を確認」を押せるまで、あと何ミリ秒か (0 = 押せる。CollectCooldown)。リストのボタンの表示に使う。アプリ内ページだけ */
    @JavascriptInterface
    fun collectWaitMs(): Long = forApp(0L) {
        val v = NHData.version // 先に版を読む (読んでいる間に書かれたら、次の呼び出しで読み直す)
        val b = waitBase?.takeIf { it.version == v }
            ?: NHData.obj(ctx).let { d -> WaitBase(v, CollectCooldown.lastOf(d), AppSettings.forceManualCheck(NHData.settingsOf(d))) }.also { waitBase = it }
        if (b.force) 0L else CollectCooldown.remainingMs(b.last, System.currentTimeMillis())
    }
    // 待ち時間の元 (前回の確認の時刻・待ちを無視するか)。保存データ全体の解析は数 ms かかり、リストを描くたびに呼ばれるので、版が変わったときだけ読む
    private class WaitBase(val version: Long, val last: Long, val force: Boolean)
    @Volatile private var waitBase: WaitBase? = null

    /** 更新を確認中か (リスト画面を開いたときに、更新ボタンを回すか決める)。アプリ内ページだけ */
    @JavascriptInterface
    fun collecting(): Boolean = host.appPageNow && host.collectingNow

    /** 確認の進み具合 (「2 / 4」)。確認していなければ空。アプリ内ページだけ */
    @JavascriptInterface
    fun progressNow(): String = forApp("") { host.collectProgressText }

    /** 起動時の自動チェックが終わったあとに開くページ。アプリ内ページだけ */
    @JavascriptInterface
    fun startUrl(): String = forApp("") { host.startUrl() }

    /** 裏での確認の予定 (BgCheck.plan)。設定画面に出す。アプリ内ページだけ */
    @JavascriptInterface
    fun bgPlan(): String = forApp("") { BgCheck.plan(ctx) }

    /**
     * 通知の許可を求める (Android 13 以降)。結果は画面の nhPlanChanged() で知らせる。アプリ内ページからだけ受け付ける。
     * 許可はあるのに端末の設定でアプリの通知がオフのとき (12 以下も) は、許可の画面では直せないので、通知の設定の画面を開く
     */
    @JavascriptInterface
    fun requestNotify() = onUiForApp {
        when {
            Build.VERSION.SDK_INT >= 33 && !Notices.permissionGranted(ctx) -> host.requestNotifyPermission()
            !Notices.allowed(ctx) -> Notices.openSettings(ctx)
        }
    }

    // ---- リストの作品の情報の補い (R18) ----

    /**
     * ハーメルンの作品が R-18 かを、小説情報のページを読んで判別する (HamelnRating)。分かったら作品の r18 を書き、リスト画面を描き直す。
     * NSFW モード中は R18 のドメインへ行くおそれがあるので、通信しない。アプリ内ページからだけ。
     */
    @JavascriptInterface
    fun fillHamelnR18(idsJson: String) = onUiForApp {
        if (host.nsfwOn()) return@onUiForApp
        ListFill.parseIds(idsJson)?.let { listFill.hamelnR18(it) }
    }

    /**
     * サイトが分からない R18 の作品 (ids: JSON の配列) を、作品ページを読んで判別する (R18Subs)。
     * 分かったらリストと閲覧履歴の同じ作品に sub を書き、終わったらリスト画面に知らせる (nhSubsFilled)。アプリ内ページからだけ。
     */
    @JavascriptInterface
    fun fillR18Subs(idsJson: String) = onUiForApp {
        if (host.nsfwOn()) return@onUiForApp // NSFW モード中は R18 の作品ページを読みに行かない
        ListFill.parseIds(idsJson)?.let { listFill.r18Subs(it) }
    }

    /** 外部のリンクの作品を「後で読む」に追加したあと、読んでいた作品に戻る (openLink で選んだときだけ動く)。対応サイトのページから。 */
    @JavascriptInterface
    fun laterBack(result: String, t: String?) {
        if (!trusted(t)) return
        onUi { host.finishLaterBack(result) }
    }

    /**
     * このページ (url) の作品を「後で読む」に追加してよいか。利用者が外部のリンクのシートで「追加して…」を選んだ、その作品のページだけ (1 回だけ true)。
     * 外のページが #nh-later を付けて開いただけでは追加させない。対応サイトのページから
     */
    @JavascriptInterface
    fun takeLater(url: String?, t: String?): Boolean = trusted(t) && url != null && host.takeLater(url)

    // ---- ログイン・ログアウト (アプリ内ページだけ) ----

    /**
     * アプリ内の WebView で GitHub にログインしているか。ログイン済みならユーザー名 (分からなければ "yes")、未ログインなら ""。
     * サイトのページから読まれないよう、アプリ内ページからだけ答える。
     */
    @JavascriptInterface
    fun githubUser(): String = forApp("") { Edition.githubUser() }

    /**
     * 各サイトにログインしているか (Cookie の有無で見る。ログイン切れまでは分からない)。{"narou":true,"hameln":false,"kakuyomu":false}。
     * アプリ内ページからだけ答える。
     */
    @JavascriptInterface
    fun siteLogins(): String = forApp(JSONObject().toString()) {
        val r = LoginCookies.state()
        LoginCookies.sync(ctx, r) // 設定が表示するのと同じ状態を、巡回も使う
        r.toString()
    }

    /** そのサイト (narou は R18 も共通) のログイン用 Cookie を消す。アプリ内ページからだけ。 */
    @JavascriptInterface
    fun logoutSite(site: String): Boolean = forApp(false) { LoginCookies.expire(site) }

    /** サイトの公式のログアウトを裏で行い、そのあとアプリの Cookie も消す (LogoutFlow)。結果は画面の nhLogoutResult へ。 */
    @JavascriptInterface
    fun logoutOfficial(site: String) {
        if (!host.appPageNow || site !in LoginCookies.SITES) return
        logout.logout(site)
    }

    /** 次のログアウトを受け付けるまでの秒数 (0 = すぐできる、-1 = いま動いている)。設定のログインの画面が、ボタンを押せるかを決める */
    @JavascriptInterface
    fun logoutWait(site: String): Int = forApp(0) { OfficialLogout.waitSeconds(site) }

    /** ログイン情報 (Cookie) をすべて消す。Cloudflare の確認を通した印 (cf_clearance) は残す。GitHub のログインも消える。 */
    @JavascriptInterface
    fun clearLogins(): Boolean = forApp(false) { LoginCookies.clearAll(); true }

    // ---- 端末・データの操作 (アプリ内ページだけ) ----

    /** Android の設定画面を開く (links = 対応リンク)。アプリ内ページからだけ受け付ける。 */
    @JavascriptInterface
    fun openSystem(kind: String) = onUiForApp { host.openSystemSettings(kind) }

    /** ページの一時ファイル (キャッシュ) を消す。ログインや保存データは消えない。 */
    @JavascriptInterface
    fun clearWebCache(): Boolean = forApp(false) { onUiForApp { host.clearWebCache() }; true } // 画面のスレッドでも確かめ直す (別のページへ移る途中で、窓口の扱いがまだ前のページのままのことがある)

    /**
     * 保存データ (リスト・設定・履歴・読書位置など) とオフライン保存をすべて消し、初回の画面に戻る。ログイン情報は消さない。
     * アプリ内ページからだけ。
     */
    @JavascriptInterface
    fun wipeAll(): Boolean = forApp(false) { onUiForApp { host.wipeAll() }; true } // 画面のスレッドでも確かめ直す (clearWebCache と同じ)

    /**
     * バックアップを書き出す。mode = "one" (1 ファイル。files の先頭) / "many" (フォルダを選んで全部)。
     * files = [{name, text}]。保存先の画面を出し、結果は nhBackupResult(JSON) で返す。アプリ内ページからだけ。
     */
    @JavascriptInterface
    fun exportFiles(mode: String, filesJson: String) = onUiForApp {
        val files = try {
            val arr = JSONArray(filesJson)
            List(arr.length()) { arr.getJSONObject(it).let { o -> o.getString("name") to o.getString("text") } }
        } catch (e: org.json.JSONException) {
            return@onUiForApp
        }
        if (files.isNotEmpty()) host.startExport(mode, files)
    }

    /** バックアップのファイルを選んで読み込む (複数可)。中身は画面の nhImport(JSON の配列) に渡す。アプリ内ページからだけ。 */
    @JavascriptInterface
    fun importFiles() = onUiForApp { host.startImport() }

    // ---- 保存データの自動の控え (DataSafety。アプリ内ページだけ。設定の画面が使う) ----

    /** 控えの一覧 (新しい順。[{name, at, reason, list, fav, hist}]) */
    @JavascriptInterface
    fun snapshots(): String = forApp("[]") { guarded("[]") { DataSafety.listJson(ctx) } }

    /** 控え name の中身 (JSON)。無い・読めないなら空 */
    @JavascriptInterface
    fun snapshotData(name: String): String = forApp("") { guarded("") { DataSafety.dataOf(ctx, name) } }

    /** いまの保存データを控える (reason = import: 読み込みの前 / restore: 控えから戻す前)。戻せる控えがあれば true */
    @JavascriptInterface
    fun takeSnapshot(reason: String): Boolean = forApp(false) { guarded(false) { DataSafety.takeNow(ctx, reason) } }

    /** 控えを全部消す */
    @JavascriptInterface
    fun deleteSnapshots(): Boolean = forApp(false) { guarded(false) { DataSafety.deleteAll(ctx); true } }

    /** 窓口の中の例外はアプリを落とすので、記録して既定の値を返す */
    private inline fun <T> guarded(fallback: T, block: () -> T): T = try { block() } catch (e: Exception) {
        Diag.e("Yomikura.store", "bridge failed", e)
        fallback
    }

    // ---- アプリの情報・更新・アイコン (アプリ内ページだけ) ----

    /** アプリのバージョン (設定画面の一番下に出す)。 */
    @JavascriptInterface
    fun appVersion(): String = forApp("") { BuildConfig.VERSION_NAME }

    /** この版の変更点 (ReleaseNotes.toJson の形)。設定の「アプリの更新」に出す。アプリ内ページだけ */
    @JavascriptInterface
    fun releaseNotes(): String = forApp("[]") { ReleaseNotes.toJson(ReleaseNotes.read(ctx)) }


    /** アプリの更新に GitHub のログインが要るか (非公開のリポジトリから更新する版では要る。Edition が決める)。 */
    @JavascriptInterface
    fun updateNeedsLogin(): Boolean = host.appPageNow && Edition.UPDATE_NEEDS_LOGIN

    /** ⋮ メニューの項目と、出すかどうか (MenuItems.toJson)。設定画面がスイッチを並べるのに使う。 */
    @JavascriptInterface
    fun menuItems(): String = forApp("[]") { MenuItems.toJson(NHData.settingsOf(NHData.obj(ctx))).toString() }

    /** アプリを開いたときの確認で見つけていた、入れられる新しい版 (無ければ空)。設定の「アプリの更新」が、通信せずにカードを出すのに使う */
    @JavascriptInterface
    fun pendingUpdate(): String = forApp("") { host.updateNotice.pending(BuildConfig.VERSION_NAME) }

    /** 設定の画面で、この版のカードを見せた (⋮ / 歯車の点を消す。次の新しい版が出たら、また出る) */
    @JavascriptInterface
    fun updateSeen(version: String): Boolean = forApp(false) { host.updateNotice.markSeen(version); true }

    /** アプリの更新を確認する (UpdateFlow)。結果は画面の nhUpdate(JSON) へ返す。 */
    @JavascriptInterface
    fun checkUpdate() = onUiForApp { update.check() }

    /** 最後に確認で見つけた新しい版をダウンロードして、インストールを始める (UpdateFlow)。 */
    @JavascriptInterface
    fun installUpdate() = onUiForApp { update.install() }

    /** 今のランチャーアイコン (LauncherIcon のキー)。 */
    @JavascriptInterface
    fun launcherIcon(): String = forApp("") { host.launcherIcon.current() }

    /** ランチャーアイコンを切り替える。now = true なら今すぐ (アプリを再起動)、false なら次に起動したとき。アプリ内ページからだけ受け付ける。 */
    @JavascriptInterface
    fun setLauncherIcon(key: String, now: Boolean) = onUiForApp {
        if (!now) host.launcherIcon.queue(key)
        // 今すぐ: 成功するとアプリが終わる。戻ってきたときは失敗なので、黙らずに知らせる
        else if (!host.launcherIcon.set(key, restartNow = true)) Messages.show(ctx, "アイコンを変えられませんでした")
    }
}
