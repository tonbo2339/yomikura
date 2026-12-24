package com.tonbo2339.yomikura

import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

/**
 * JS の窓口 (StoreBridge = NHStore、OfflineBridge = NHOffline など) が画面 (MainActivity) に頼む操作。
 * 窓口は JS のスレッドから呼ばれるので、画面に触るものは窓口の側で runOnUiThread してから呼ぶ (「UI」と書いたもの)。
 * 窓口ごとに必要なものだけを小さな interface に分けてある (PageAccess・JsEmitter・StoreHost・OfflineHost・UpdateHost)。BridgeHost は、MainActivity が実装する全部入り。
 */
interface BridgeHost : StoreHost, OfflineHost

/** 画面と、いま出ているページの状態を読む (どの窓口も使う。GuardedBridge の判定の元)。 */
interface PageAccess {
    val activity: AppCompatActivity
    /** いま出ているのがアプリ内ページか (どのスレッドからでも読める) */
    val appPageNow: Boolean
    /** いま出ているのが対応サイトの https かアプリ内ページか (TrustGate.Page.trusted) */
    val trustedPageNow: Boolean
    /** いま出ているページの URL の目安 (どのスレッドからでも読める。移動先・履歴の書き換えも反映する。信用しないページへ移る間は空) */
    val pageUrlNow: String
    /** 確定したページの URL (移動の途中は空。履歴の書き換えでは変わらない)。認証アプリのコードや鍵の登録のように、ページ単位で渡すものの判定に使う (PageGate.totpUrl) */
    val totpUrlNow: String
    /** UI: WebView の今の URL がアプリ内ページか */
    fun onAppPage(): Boolean
}

/** 画面の状態を読み、アプリ内ページの JS も動かす (ListFill・LogoutFlow が使う)。 */
interface PageJs : PageAccess, JsEmitter

/** アプリ内ページの JS を実行する・関数を呼ぶ。 */
interface JsEmitter {
    /** どのスレッドからでも: アプリ内ページの JS を実行する (画面が無い・アプリ内ページでなければ何もしない) */
    fun evalJs(script: String)
    /** どのスレッドからでも: window.<fn>(JSON の文字列) を呼ぶ */
    fun emitJs(fn: String, json: JSONObject)
}

/** アプリの更新 (UpdateFlow が使う)。 */
interface UpdateHost : PageJs {
    val updater: Updater
    /** 新しい版の印 (⋮ / 歯車の点) の状態 */
    val updateNotice: UpdateNotice
    /** UI: WebView の User-Agent */
    fun userAgent(): String
    /** UI */
    fun launchInstaller(apk: java.io.File)
}

/** オフライン保存の窓口 (OfflineBridge = NHOffline) が頼む操作。 */
interface OfflineHost : PageAccess {
    /** 保存の待ち行列が変わったことを知らせる */
    fun queueChanged()
    /** どのスレッドからでも: 保存のサービスを始める */
    fun startSaving()
    /** UI: 読書画面の上部バーの出し入れ */
    fun readerBar(hide: Boolean)
    /** UI: サイトの話ページ (縦書き) の上部バーの出し入れ。保存した作品の読書画面 ([readerBar]) と同じ動き */
    fun siteReaderBar(hide: Boolean)
}

/** 保存データ・端末の操作の窓口 (StoreBridge = NHStore)、フォント (FontBridge) が頼む操作。 */
interface StoreHost : UpdateHost {
    val collectingNow: Boolean
    val collectProgressText: String
    val launcherIcon: LauncherIcon
    /** NSFW モードが入っているか */
    fun nsfwOn(): Boolean
    /** UI: 更新の確認を始める (手動) */
    fun collectNow()
    /** 起動時に最初に開く URL */
    fun startUrl(): String
    /** UI */
    fun finishLaterBack(result: String)
    /** どのスレッドからでも: このページが、利用者が「後で読む」に追加すると選んだ作品か (1 回だけ true。LinkOpener.takeLater) */
    fun takeLater(url: String): Boolean
    /** UI */
    fun openSystemSettings(kind: String)
    /** UI: 通知の許可を求める */
    fun requestNotifyPermission()
    /** UI */
    fun clearWebCache()
    /** UI: 保存データとオフライン保存を消して初回の画面へ */
    fun wipeAll()
    /** UI: 書き出し先の画面を出す (mode = one / many) */
    fun startExport(mode: String, files: List<Pair<String, String>>)
    /** UI */
    fun startImport()
    /** UI */
    fun onDataChanged()
    /** UI。画面の WebView のページの JS が、保存データを書いた (裏の処理の書き込みでは呼ばない。版ごとの追加の処理の合図) */
    fun onPageWrote() {}
}

/**
 * JS の窓口に共通の「誰からの呼び出しを受け付けるか」の判定と、画面のスレッドへの切り替え。
 * 窓口ごとに同じ `if (host.appPageNow) … else …` / `runOnUiThread { if (!host.onAppPage()) return … }` を書かず、ここを通す。
 *  - アプリ内ページだけ (端末の操作・設定・一覧): [forApp] / [onUiForApp]
 *  - 合言葉を持つ、対応サイトかアプリ内ページ (保存データ・オフライン保存の書き込み): [trusted]
 */
abstract class GuardedBridge<H : PageAccess>(protected val host: H) {
    protected val ctx get() = host.activity

    /** 合言葉 (NHData.token) を持つページ本体からで、対応サイトかアプリ内ページのとき */
    protected fun trusted(token: String?) = host.trustedPageNow && token == NHData.token

    /** アプリ内ページからのときだけ block の結果を返し、そうでなければ denied を返す (どのスレッドからでも) */
    protected inline fun <T> forApp(denied: T, block: () -> T): T = if (host.appPageNow) block() else denied

    /** 画面のスレッドで block を行う。 */
    protected fun onUi(block: () -> Unit) = ctx.runOnUiThread(block)

    /** 画面のスレッドで、そのとき WebView に出ているのがアプリ内ページなら block を行う (開いたあとにサイトのページへ移っていたら何もしない)。 */
    protected fun onUiForApp(block: () -> Unit) = ctx.runOnUiThread { if (host.onAppPage()) block() }
}
