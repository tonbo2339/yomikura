package com.tonbo2339.yomikura

import android.content.Context
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileInputStream

/** アプリ内ページ (https://yomikura.local/…) と注入 JS の中身を、assets と保存した挿絵から作る。 */
object AppAssets {
    /** assets 内のファイルを文字列として読む。 */
    fun readAsset(ctx: Context, path: String): String =
        ctx.assets.open(path).bufferedReader().use { it.readText() }

    /** 版ごとの設定を JS (sites.js など) に渡す。sites.js より先に置く */
    val editionJs: String
        get() = "window.NH_EDITION=" + JSONObject()
            .put("r18OptIn", Edition.R18_OPT_IN).put("appName", BuildConfig.APP_NAME).put("backupApp", Edition.BACKUP_APP).put("backupApps", org.json.JSONArray(Edition.BACKUP_ACCEPTS)).put("publicRepo", Edition.PUBLIC_REPO).put("updateRepo", Edition.UPDATE_REPO).put("debugTools", Edition.DEBUG_TOOLS) + ";\n"

    /** JS の一覧 (assets/js/scripts.json)。 */
    private fun manifest(ctx: Context) = JSONObject(readAsset(ctx, ScriptManifest.FILE))

    /** group の JS を順に読んで、1 つの文字列にする (ファイルの間に `;` を入れて、前のファイルの書き終わりに影響されないようにする)。 */
    private fun joinScripts(ctx: Context, group: String): String =
        ScriptManifest.resolve(manifest(ctx), group).joinToString("\n;\n") { readAsset(ctx, "js/$it") }

    /** group の JS を 1 つの文字列にしたもの (版だけの裏の処理が、サイトのページ以外で core などを使うため) */
    fun groupScripts(ctx: Context, group: String): String = joinScripts(ctx, group)

    /** サイトのページに注入する JS (画面の WebView と、裏での確認の WebView で共通)。版だけの JS (Edition.extraSiteScripts) があれば後ろに足す */
    fun siteScripts(ctx: Context): String = editionJs + joinScripts(ctx, "site") +
        Edition.extraSiteScripts(ctx).let { if (it.isEmpty()) "" else "\n;\n$it" }

    /** ページの描画前に入れる JS (ヘッダー・フッターを隠す CSS など。サイトごとのセレクターと、それを使う early)。 */
    fun earlyScripts(ctx: Context): String = NHData.tokenJs + editionJs + joinScripts(ctx, "early")

    /** 本文の無い応答 (指定のステータス) を作る。 */
    private fun empty(status: Int, reason: String) =
        WebResourceResponse("text/plain", "utf-8", status, reason, emptyMap(), ByteArrayInputStream(ByteArray(0)))

    fun forbidden() = empty(403, "Forbidden")

    /** 止めた通信へ返す、本文の無い応答 (ステータスを付けない。画面に出さない WebView の部品の通信・広告など)。毎回作る (中身の流れは使い回せない) */
    fun empty() = WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))

    /** NSFW モード中に、リンクのタップ以外 (アプリ自身の読み込みなど) で R18 のページを開こうとしたときの画面。通信はしない。目立たないよう、ほぼ空白 */
    fun nsfwBlockedPage(): WebResourceResponse {
        // 通信していないページ (サイトの URL のまま) なので、アプリ内ページへは飛べない。理由と、戻る・設定の場所だけ出す
        val html = "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
            "<meta name=color-scheme content='light dark'>" +
            "<body style='font:16px/1.7 sans-serif;margin:0;padding:48px 24px;text-align:center'>" +
            "<p style='font-weight:700;font-size:18px;margin:0 0 8px'>" + Edition.R18_OFF_WHY + "開きません</p>" +
            "<p style='opacity:.7;font-size:14px;margin:0 0 24px'>設定の「NSFW モード」で切り替えられます。</p>" +
            "<button onclick='history.back()' style='font:inherit;padding:10px 28px;border-radius:12px;border:1px solid currentColor;background:none;color:inherit'>前のページへ戻る</button>"
        return WebResourceResponse("text/html", "utf-8", 200, "OK", emptyMap(), ByteArrayInputStream(html.toByteArray()))
    }

    /** 保存した挿絵を返す。path は <サイト>/<ID>/<名前>。ファイルが無い・名前が違うときは 404 */
    fun offlineImage(offline: OfflineStore, path: String): WebResourceResponse {
        val parts = path.split('/')
        val file = if (parts.size == 3) offline.imageFile(parts[0], parts[1], parts[2]) else null
        val mime = OfflineStore.mimeOf(parts.getOrElse(2) { "" })
        if (file == null || mime == null) return empty(404, "Not Found")
        // 確かめたあとに消されることもある (保存した作品を消した、など)。ここで例外を出すとアプリが落ちるので、404 にする
        val input = try { FileInputStream(file) } catch (e: java.io.IOException) { return empty(404, "Not Found") }
        return WebResourceResponse(mime, null, input)
    }

    /**
     * 自分で入れたフォントを返す。id は /font/<id> の <id>。無い・形が違うときは 404。
     * サイトのページ (別の origin) の @font-face からも読まれるので、CORS を許す (フォントは CORS が要る)。ただし許すのは [allowOrigin]
     * (要求元の Origin が対応サイトかアプリ内ページのときだけ。NovelClient が決める) だけで、* にはしない
     * (* だと、対応サイトの上の広告の iframe が fetch でフォントの中身を読めてしまう。セキュリティ監査 2026-12-13)
     */
    fun customFont(fonts: CustomFonts, id: String, allowOrigin: String?): WebResourceResponse {
        val file = fonts.file(id)
        val mime = fonts.mimeOf(id)
        if (file == null || mime == null) return empty(404, "Not Found")
        val input = try { FileInputStream(file) } catch (e: java.io.IOException) { return empty(404, "Not Found") }
        val headers = if (allowOrigin != null) mapOf("Access-Control-Allow-Origin" to allowOrigin, "Vary" to "Origin") else mapOf("Vary" to "Origin")
        return WebResourceResponse(mime, null, 200, "OK", headers, input)
    }

    /** アプリ内ページの HTML のパスか (/ だけのときはリストのページ) */
    fun isPagePath(path: String): Boolean = path.trimStart('/').ifEmpty { "list.html" }.endsWith(".html")

    /**
     * `<!--#include 名前-->` を assets/web/<名前> の中身に、`<!--#scripts 名前-->` を assets/js/scripts.json のグループの <script> の並びに置き換える (Includes / ScriptManifest。サブフォルダ・入れ子も可)。
     * 設定画面は settings/ の下のページごとのファイルを読み込んで組み立てる。版によってだけある画面・処理の差し込み口は、その版にファイルが無ければ空
     */
    private fun expandIncludes(ctx: Context, html: String): String =
        ScriptManifest.expand(Includes.expand(html, { name -> readAsset(ctx, "web/$name") }), manifest(ctx))

    /** 組み立てたページ (差し込みを展開したもの) を、合言葉を入れる所 (最初の <head> の直後) で 2 つに分けた UTF-8。
     *  <head> が無いページは rest = null (合言葉を入れない)。
     *  assets はアプリを入れ直すまで変わらないので、1 回組み立てたら使い回す (毎回は数十 ms かかる) */
    private class Page(val head: ByteArray, val rest: ByteArray?)
    private val pages = java.util.concurrent.ConcurrentHashMap<String, Page>()
    private fun page(ctx: Context, file: String): Page = pages.getOrPut(file) {
        val html = expandIncludes(ctx, readAsset(ctx, file))
        val at = html.indexOf("<head>")
        if (at < 0) Page(html.toByteArray(), null)
        else (at + "<head>".length).let { Page(html.substring(0, it).toByteArray(), html.substring(it).toByteArray()) }
    }

    /** ページの中身に、合言葉 (保存データの窓口に添えるもの) と版の設定を、ほかのスクリプトより先に入れて流す */
    private fun pageStream(p: Page): java.io.InputStream {
        val rest = p.rest ?: return ByteArrayInputStream(p.head)
        val token = "<script>${NHData.appTokenJs}$editionJs</script>".toByteArray()
        return java.io.SequenceInputStream(java.util.Collections.enumeration(listOf(ByteArrayInputStream(p.head), ByteArrayInputStream(token), ByteArrayInputStream(rest))))
    }

    /** ページを組み立てる部品 (assets/web のサブフォルダのうち、js/ と icons/ 以外) か。部品は <!--#include--> でだけ読む。 */
    internal fun isIncludeOnly(path: String): Boolean = '/' in path && !path.startsWith("js/") && !path.startsWith("icons/")

    /** アプリ内ページ。path は https://yomikura.local/ 以降 (/js/ 以下は assets/js、それ以外は assets/web)。 */
    fun appAsset(ctx: Context, path: String): WebResourceResponse {
        // 拡張子から Content-Type を決める (知らない拡張子は octet-stream)
        val mime = when (path.substringAfterLast('.', "")) {
            "html" -> "text/html"
            "svg" -> "image/svg+xml"
            "js" -> "application/javascript"
            "css" -> "text/css"
            else -> "application/octet-stream"
        }
        // 不正なパスは例外にして、下の catch で 404 にする
        return try {
            if (".." in path) throw IllegalArgumentException(path)
            // settings/ list/ など、ページを組み立てる部品のフォルダは include でだけ読む (直接は開かせない)。直接開けるのは assets/js と icons/ だけ
            if (isIncludeOnly(path)) throw IllegalArgumentException(path)
            val file = if (path.startsWith("js/")) path else "web/$path"
            if (mime == "text/html") {
                // 最初のページを描く前に、ログインの控え (logins) を最新にする。ページの読み込み完了を待つと、最初の 1 回だけ古い (無い) 控えで描かれる
                LoginCookies.sync(ctx)
                // ページの JS (core/base.js) が保存データの窓口に添える合言葉を、ほかのスクリプトより先に置く。
                // どのページの iframe にも埋め込ませない (frame-ancestors。アプリ内ページは主フレームだけで開く)
                return WebResourceResponse(mime, "utf-8", 200, "OK", mapOf("Content-Security-Policy" to "frame-ancestors 'none'"), pageStream(page(ctx, file)))
            }
            WebResourceResponse(mime, "utf-8", ctx.assets.open(file))
        } catch (e: Exception) {
            empty(404, "Not Found")
        }
    }
}
