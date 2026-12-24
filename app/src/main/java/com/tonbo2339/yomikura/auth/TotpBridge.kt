package com.tonbo2339.yomikura

import android.webkit.JavascriptInterface

/**
 * JS から使う窓口 (NHTotp)。なろうのログインで、認証アプリのコードを自動で入れるのに使う。
 * 秘密鍵そのものは JS に返さない (返すのは「登録済みか」と、いまのコードだけ)。
 * JS からは名前と引数の数で呼ばれるので、メソッドの名前と形は変えない。
 *
 * addJavascriptInterface はページの iframe (広告・解析など) からも見えるので、サイトのページからは、ページ本体だけが持つ合言葉 (NHData.token) を添えた呼び出しだけ受け付ける。
 * そのうえで、渡すものはページの URL でも絞る:
 *  - [has]: アプリ内ページ (合言葉なし) か、なろうのページ (登録済みかだけ。目安の URL = PageGate.url で足りる)
 *  - [code]: なろうの 2 段階認証の入力画面のときだけコードを返す ([TotpPages.isLoginInput])
 *  - [save]: アプリ内ページか、なろうの認証アプリの設定画面 ([TotpPages.canRegisterFrom])
 *  [code]・[save] は、確定したページの URL (PageAccess.totpUrlNow) だけで判定する。移動の途中の行き先や履歴の書き換え (pushState) の URL を使うと、
 *  前のページ・同じサイトの別のページのスクリプトに、ログイン画面の扱いでコードを渡してしまう (セキュリティ監査 2026-12-13)
 *  - [clear]: アプリ内ページだけ
 */
class TotpBridge(host: PageAccess) : GuardedBridge<PageAccess>(host) {
    private val vault by lazy { TotpVault(ctx) }

    /** 認証アプリの鍵が登録済みか (ページに合った範囲だけ答える) */
    @JavascriptInterface
    fun has(t: String?): Boolean = (host.appPageNow || (trusted(t) && TotpPages.isNarou(host.pageUrlNow))) && vault.has()

    /** いまのコード (なろうの 2 段階認証の入力画面のときだけ。ほかのページでは空) */
    @JavascriptInterface
    fun code(t: String?): String = if (trusted(t) && TotpPages.isLoginInput(host.totpUrlNow)) vault.code().orEmpty() else ""

    /** 鍵を登録する (登録してよい画面からだけ)。登録できたら true */
    @JavascriptInterface
    fun save(key: String?, t: String?): Boolean =
        (host.appPageNow || trusted(t)) && TotpPages.canRegisterFrom(host.totpUrlNow, host.appPageNow) && vault.save(key)

    /** 登録した鍵を消す (アプリ内ページだけ) */
    @JavascriptInterface
    fun clear(): Boolean = forApp(false) { vault.clear(); true }
}
