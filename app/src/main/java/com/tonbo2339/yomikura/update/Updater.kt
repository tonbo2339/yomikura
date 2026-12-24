package com.tonbo2339.yomikura

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.atomic.AtomicBoolean

/**
 * アプリの更新: GitHub のリリースから、新しいバージョンの APK を探してダウンロードする。
 *
 * 非公開のリポジトリ (needsLogin) なら、アプリ内の WebView で github.com にログインしておく (その Cookie を借りる)。公開のリポジトリはログイン不要で、Cookie も送らない。
 *  - 最新: https://github.com/<repo>/releases/latest がタグのページへ転送される (未ログインなら 404 かログイン画面)
 *  - APK:  https://github.com/<repo>/releases/expanded_assets/<tag> の HTML にある /releases/download/ のリンク
 * Cookie を付けるのは github.com へのリクエストだけ。転送先 (署名付き URL) には付けない。
 * 通信は呼び出し側のスレッドで行う (UI スレッドでは呼ばない)。
 */
class Updater(private val context: Context, private val repo: String, private val needsLogin: Boolean) {

    /** 確認の結果。state = latest (最新) / available (更新あり) / login (ログインが必要) / error */
    data class Check(val state: String, val latest: String = "", val message: String = "")

    /** 最後の確認で見つかった APK の URL。インストールはこの URL だけを使う (画面側から URL を受け取らない)。 */
    @Volatile
    private var apkUrl: String? = null

    /** 確認で APK が見つかっているか (アプリを閉じると消える。画面側の覚えている結果より短命)。 */
    val hasApk: Boolean get() = apkUrl != null

    /** ダウンロード中か (二重に始めると、同じファイルへ同時に書いて壊れるので、1 本ずつにする) */
    private val downloading = AtomicBoolean(false)

    /** 接続を開く (転送は自分でたどる)。github.com へのときだけ、必要ならログインの Cookie を付ける */
    private fun open(url: String, userAgent: String): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.instanceFollowRedirects = false
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        c.setRequestProperty("User-Agent", userAgent)
        if (needsLogin && URL(url).host == "github.com") {
            Edition.githubCookie()?.let { c.setRequestProperty("Cookie", it) }
        }
        return c
    }

    /** 最新のリリースを確かめる。新しければ APK の場所を覚える (ダウンロードはしない) */
    // 前に見つけた APK の場所は、最新と分かったときだけ消す (起動時のお知らせの確認が、インストールを押した直後に裏で走ると、見つけてあった場所が消えて失敗していた)
    fun check(userAgent: String, current: String): Check {
        val c = open("https://github.com/$repo/releases/latest", userAgent)
        val (code, location) = try { // 途中で例外 (時間切れなど) が出ても、接続は必ず閉じる
            val startedAt = System.currentTimeMillis()
            val status = c.responseCode
            NetLog.native(c, "https://github.com/$repo/releases/latest", startedAt, needsLogin)
            status to c.getHeaderField("Location").orEmpty()
        } finally {
            c.disconnect()
        }
        earlyResult(code, location, needsLogin)?.let { return it }
        val tag = Regex("/releases/tag/([^/?#]+)").find(location)?.groupValues?.get(1)?.let { URLDecoder.decode(it, "UTF-8") }
            ?: return Check("error", message = "公開されたリリースがありません")
        val latest = tag.removePrefix("v")
        if (!isNewer(latest, current)) { apkUrl = null; return Check("latest", latest) }

        val a = open("https://github.com/$repo/releases/expanded_assets/$tag", userAgent)
        a.setRequestProperty("Accept", "text/html")
        val html = try {
            if (a.responseCode != 200) return Check("error", latest, "リリースの内容を読めませんでした")
            a.inputStream.bufferedReader().use { it.readText() }
        } finally {
            a.disconnect()
        }
        val href = Regex("href=\"([^\"]*/releases/download/[^\"]+\\.apk)\"").find(html)?.groupValues?.get(1)
            ?: return Check("error", latest, "リリースに APK がありません")
        val url = (if (href.startsWith("/")) "https://github.com$href" else href).replace("&amp;", "&")
        if (!isExpectedApkUrl(url, repo)) return Check("error", latest, "APK の場所が想定と違います")
        apkUrl = url
        return Check("available", latest)
    }

    /** 見つかった APK を cache/update/ に保存する。進み具合 (0〜100) を onProgress に伝える。 */
    fun download(userAgent: String, onProgress: (Int) -> Unit): File {
        if (!downloading.compareAndSet(false, true)) throw IllegalStateException("すでにダウンロード中です")
        try {
            return downloadOnce(userAgent, onProgress)
        } finally {
            downloading.set(false)
        }
    }

    /** APK を 1 回ダウンロードする。転送は許した先だけをたどり、Cookie は付けない */
    private fun downloadOnce(userAgent: String, onProgress: (Int) -> Unit): File {
        var url = apkUrl ?: throw IllegalStateException("先に更新を確認してください")
        val dir = File(context.cacheDir, "update").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val out = File(dir, "Yomikura-update.apk")

        // 転送先 (署名付き URL) は github.com 以外なので、Cookie を付けずに順にたどる
        repeat(6) {
            val c = open(url, userAgent)
            try { // 読み込みの失敗・転送先が無いなど、どの例外でも接続は必ず閉じる
                val code = c.responseCode
                if (code in 300..399) {
                    val next = URL(URL(url), c.getHeaderField("Location") ?: throw IllegalStateException("転送先がありません")).toString()
                    if (!isAllowedRedirect(next)) {
                        throw IllegalStateException("想定外の場所へ転送されました")
                    }
                    url = next
                    return@repeat
                }
                if (code != 200) throw IllegalStateException("ダウンロードできませんでした ($code)")
                val total = c.contentLengthLong
                var done = 0L
                var last = -1
                c.inputStream.use { input ->
                    out.outputStream().use { o ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            o.write(buf, 0, n)
                            done += n
                            val pct = if (total > 0) (done * 100 / total).toInt() else 0
                            if (pct != last) { last = pct; onProgress(pct) }
                        }
                    }
                }
                if (total > 0 && done != total) throw IllegalStateException("ダウンロードが途中で切れました")
                return out
            } finally {
                c.disconnect()
            }
        }
        throw IllegalStateException("転送が多すぎます")
    }

    /** ダウンロードした APK が、このアプリの更新として入れられるものか。問題があればその説明、無ければ null。 */
    fun verify(apk: File): String? {
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else @Suppress("DEPRECATION") PackageManager.GET_SIGNATURES
        // ファイルの APK は、Android 9〜12 では GET_SIGNATURES を付けないと証明書を読まない (signingInfo が null になる)。両方を付けて頼む
        @Suppress("DEPRECATION")
        val archiveFlags = flags or PackageManager.GET_SIGNATURES
        val info = pm.getPackageArchiveInfo(apk.path, archiveFlags) ?: return "ダウンロードしたファイルを読めませんでした"
        if (info.packageName != context.packageName) return "別のアプリのファイルです"
        val installed = pm.getPackageInfo(context.packageName, flags)
        if (PackageInfoCompat.getLongVersionCode(info) <= PackageInfoCompat.getLongVersionCode(installed)) return "ダウンロードしたファイルは、今のアプリより新しいバージョンではありません"
        val mine = signers(installed)
        val theirs = signers(info)
        if (mine.isEmpty() || theirs.isEmpty()) return "署名を確認できませんでした"
        if (mine.none { it in theirs }) return "署名が今のアプリと違うため更新できません。テスト用 (debug) のアプリが入っているときは、一度アンインストールしてからインストールしてください"
        return null
    }

    /**
     * パッケージの署名 (証明書) の一覧を、比べられる文字列にする。
     * Android 9 以降は signingInfo を使い、取れないとき (9〜12 のファイルの APK) だけ、古い signatures に戻る (pickSigners)。
     * どちらも空なら空を返す (verify は、空なら更新を断る)
     */
    @Suppress("DEPRECATION")
    private fun signers(info: android.content.pm.PackageInfo): List<String> {
        val modern = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.signingInfo?.apkContentsSigners?.map { it.toCharsString() } else null
        return pickSigners(modern, info.signatures?.map { it.toCharsString() })
    }

    companion object {
        /** 署名の一覧を選ぶ: 新しい形 (signingInfo) に中身があればそれ、無ければ古い形 (signatures)。どちらも無ければ空 */
        fun pickSigners(modern: List<String>?, legacy: List<String>?): List<String> =
            modern?.takeIf { it.isNotEmpty() } ?: legacy.orEmpty()

        /**
         * 最新のリリースを尋ねた応答 (HTTP の状態と転送先) から、タグを読むまでもなく決まる結果。タグへの転送なら null (先へ進む)。
         * 非公開のリポジトリ (needsLogin) は、ログインしていないと 404 かログイン画面への転送 = login。
         * 公開のリポジトリの 404 は、ログインの問題ではなく、リリースがまだ無い (またはリポジトリが無い)
         */
        fun earlyResult(code: Int, location: String, needsLogin: Boolean): Check? = when {
            needsLogin && (code == 404 || (code in 300..399 && "/login" in location)) -> Check("login")
            code == 404 -> Check("error", message = "公開されたリリースがありません")
            code !in 300..399 -> Check("error", message = "GitHub が応答しませんでした ($code)")
            else -> null
        }

        /** リリースのページから読んだ APK の URL が、このリポジトリのリリースの配布先 (https://github.com/<repo>/releases/download/…) か */
        fun isExpectedApkUrl(url: String, repo: String): Boolean {
            val u = try { URL(url) } catch (e: Exception) { return false }
            return u.protocol == "https" && u.host == "github.com" && u.path.startsWith("/$repo/releases/download/", ignoreCase = true)
        }

        /** ダウンロードの転送先として許す URL か (https の github.com と、*.githubusercontent.com だけ) */
        fun isAllowedRedirect(next: String): Boolean {
            if (!next.startsWith("https://")) return false
            val host = try { URL(next).host } catch (e: Exception) { return false }
            return host == "github.com" || host.endsWith(".githubusercontent.com")
        }

        /**
         * latest が current より新しいか (「0.10.2」のように数字を . でつないだ形)。
         * 「1.2.3-beta」のような後ろの印 (プレリリース) は、同じ数字の正式版より古い。「+build」以降は無視する。
         */
        fun isNewer(latest: String, current: String): Boolean {
            val (a, pa) = split(latest)
            val (b, pb) = split(current)
            for (i in 0 until maxOf(a.size, b.size)) {
                val x = a.getOrElse(i) { 0 }
                val y = b.getOrElse(i) { 0 }
                if (x != y) return x > y
            }
            return when {
                pa == pb -> false
                pa == null -> true      // latest が正式版
                pb == null -> false     // current が正式版
                else -> comparePre(pa, pb) > 0
            }
        }

        /** 版の番号を、数字の並びと、後ろの印 (プレリリース。無ければ null) に分ける */
        private fun split(v: String): Pair<List<Int>, String?> {
            val noBuild = v.substringBefore('+')
            val core = noBuild.substringBefore('-')
            val pre = if ('-' in noBuild) noBuild.substringAfter('-') else null
            return core.split('.').map { it.toIntOrNull() ?: 0 } to pre
        }

        /** プレリリースの印を比べる (数字の部分は数として比べる)。a が新しければ正、古ければ負 */
        private fun comparePre(a: String, b: String): Int {
            val x = a.split('.')
            val y = b.split('.')
            for (i in 0 until minOf(x.size, y.size)) {
                val m = x[i].toIntOrNull()
                val n = y[i].toIntOrNull()
                val c = when {
                    m != null && n != null -> m.compareTo(n)
                    m != null -> -1 // 数字は文字より小さい
                    n != null -> 1
                    else -> x[i].compareTo(y[i])
                }
                if (c != 0) return c
            }
            return x.size.compareTo(y.size)
        }
    }
}
