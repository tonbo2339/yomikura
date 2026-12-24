package com.tonbo2339.yomikura

import java.net.URI

/**
 * 対応サイトの URL の判定。画面 (MainActivity) から切り離した、Android に依存しない計算 (単体テストで動かせる)。
 * ホストとパスは java.net.URI で読み、読めない URL (WebView がそのまま開く `|` `{` `^` などを含むもの) は自分で切り出す ([split])。
 */
object SiteUrls {
    /** ほかのアプリから受け取る URL のホスト (サブドメインも含む)。マニフェストの intent-filter と揃える */
    private val SUPPORTED_HOSTS = listOf("syosetu.com", "syosetu.org", "kakuyomu.jp")
    // URL に使える ASCII 文字だけ (共有テキストの「」や全角の句読点を URL に含めない)
    private val URL_IN_TEXT = Regex("""https?://[A-Za-z0-9\-._~:/?#\[\]@!$&()*+,;=%]+""")
    private val NCODE_PATH = Regex("^/n\\d{4}[a-z]+(/|$)")
    private val HAMELN_PATH = Regex("^/novel/\\d+")
    private val KAKUYOMU_PATH = Regex("^/works/\\d+")
    private val NCODE_EPISODE = Regex("^/n\\d{4}[a-z]+/\\d+/?$")
    private val HAMELN_EPISODE = Regex("^/novel/\\d+/\\d+\\.html$")
    private val KAKUYOMU_EPISODE = Regex("^/works/\\d+/episodes/\\d+")

    /** URL のホスト (小文字・末尾の点なし)。読めなければ空 */
    fun hostOf(url: String?): String = split(url).first
    /** URL のパス。読めなければ空 */
    fun pathOf(url: String?): String = split(url).second

    /**
     * URL → (ホスト, パス)。java.net.URI で読めないとき (`|` などを含む) は、自分で切り出す。
     * 読めないまま「どこでもない」にすると、WebView は開くのに NSFW モードの R18 の判定 (isR18Url) だけがすり抜けるため
     */
    private fun split(url: String?): Pair<String, String> {
        val u = url ?: return "" to ""
        try {
            val uri = URI(u)
            uri.host?.let { return normHost(it) to uri.path.orEmpty() }
        } catch (e: Exception) {
            // 下で自分で切り出す
        }
        val i = u.indexOf("://")
        if (i <= 0) return "" to ""
        val rest = u.substring(i + 3).replace('\\', '/') // WebView は https の URL の \ を / と同じに扱う
        val authority = rest.substringBefore('/').substringBefore('?').substringBefore('#')
        val path = rest.substring(authority.length).substringBefore('?').substringBefore('#')
        return normHost(authority.substringAfterLast('@').substringBefore(':')) to (if (path.startsWith("/")) path else "")
    }

    /**
     * ホストを、WebView (Chromium) が実際につなぐ形に揃える: パーセントエンコードを解き (noc%2Esyosetu.com → noc.syosetu.com)、
     * IDN の変換で全角の英字なども ASCII にし (ｎｏｃ → noc)、小文字にして末尾の . を外す。
     * 揃えないと、NSFW モードの R18 の判定 (isR18Url) だけがすり抜ける (セキュリティ監査 2026-12-13)
     */
    private fun normHost(host: String): String {
        val decoded = if ('%' in host) try { java.net.URLDecoder.decode(host.replace("+", "%2B"), "UTF-8") } catch (e: Exception) { host } else host
        val ascii = try { java.net.IDN.toASCII(decoded, java.net.IDN.ALLOW_UNASSIGNED) } catch (e: Exception) { decoded }
        return ascii.lowercase().removeSuffix(".")
    }
    /** URL のクエリから name の値を取る (読めなければ空) */
    private fun queryParam(url: String, name: String): String =
        try { URI(url).rawQuery.orEmpty().split('&').firstOrNull { it.substringBefore('=') == name }?.substringAfter('=', "").orEmpty() } catch (e: Exception) { "" }

    /**
     * ページの描画前に CSS や JS を差し込む対象の origin (WebView の addDocumentStartJavaScript の書き方。ホストの前に「*.」が付いたものはサブドメインも含み、
     * 付かないものはそのホストだけ)。対応サイトのホストを漏れなく入れる (漏れると、そのサイトでは広告やバーを描画前に隠せない)
     */
    val INJECT_ORIGINS = setOf("https://*.syosetu.com", "https://syosetu.com", "https://syosetu.org", "https://h.syosetu.org", "https://kakuyomu.jp")

    /** origin の書き方 (https:// のあとのホストが、「*.」付きか、そのままか) が、このホストに当てはまるか */
    fun originMatches(origin: String, host: String): Boolean {
        val pattern = origin.removePrefix("https://")
        return if (pattern.startsWith("*.")) host.endsWith(pattern.removePrefix("*")) else host == pattern
    }

    /** R18 のサイトのホスト (ノクターン・ムーンライト・ミッドナイト・R18 の作品と感想・R18 の作者ページ・ハーメルンの R18)。NSFW モードで通信を止める対象 */
    internal val R18_HOSTS = setOf("noc.syosetu.com", "mnlt.syosetu.com", "mid.syosetu.com", "novel18.syosetu.com", "novelcom18.syosetu.com", "h.syosetu.org", "xmypage.syosetu.com")

    /** R18 のサイトの URL か (R18 のブックマーク /favnovelmain18/ も含む)。 */
    fun isR18Url(url: String?): Boolean {
        val host = hostOf(url)
        // パスは大文字小文字を区別せずに比べる (形を変えたパスで、R18 のブックマーク一覧・年齢確認をすり抜けないように)
        val path = pathOf(url).lowercase()
        return host in R18_HOSTS || (host == "syosetu.com" && path.startsWith("/favnovelmain18")) ||
            (host == "nl.syosetu.com" && path.startsWith("/redirect/ageauth")) // R18 の年齢確認の入口 (R18 の作者ページ xmypage も含め、NSFW オンでは行かない)
    }

    /** R18 の作品 (リストに入れるための最小限の情報)。サイトへアクセスしなくても URL だけで作れる範囲。 */
    data class R18Work(val site: String, val id: String, val url: String, val sub: String?)

    private val NCODE_ID = Regex("^/(n\\d{4}[a-z]+)")
    private val HAMELN_ID = Regex("^/novel/(\\d+)")

    /** R18 の作品の URL (なろう系の R18・ハーメルンの R18) から、リストに入れる情報を作る。作品の URL でなければ null。 */
    fun r18WorkOf(url: String?): R18Work? {
        if (!isR18Url(url)) return null
        val host = hostOf(url)
        val path = pathOf(url)
        if (host == "h.syosetu.org") {
            val id = HAMELN_ID.find(path)?.groupValues?.get(1) ?: return null
            return R18Work("hameln", id, "https://syosetu.org/novel/$id/", null)
        }
        val id = NCODE_ID.find(path)?.groupValues?.get(1) ?: return null
        val sub = host.removeSuffix(".syosetu.com").takeIf { it in setOf("noc", "mnlt", "mid") }
        return R18Work("narou18", id, "https://novel18.syosetu.com/$id/", sub)
    }

    /** 対応サイト (サブドメインも含む) のホストか。 */
    fun isSupportedHost(host: String) = SUPPORTED_HOSTS.any { host == it || host.endsWith(".$it") }

    /**
     * JS の式: 変数 [h] (location.hostname) が対応サイトのホストか ([isSupportedHost] と同じ決まり)。合言葉を入れる前の確かめ (NHData.siteOnly) に使う。
     * ページの JS が細工できないよう、文字列・配列のメソッド (endsWith・includes など。プロトタイプを差し替えられる) は使わず、=== と、
     * 後ろの一致を調べる関数 [tail] (NHData.siteOnly の中で添字だけで比べる) で書く。ホストは ASCII の定数なので、そのまま引用符で囲む
     */
    fun hostCheckJs(h: String, tail: String): String =
        SUPPORTED_HOSTS.joinToString("||") { "$h===\"$it\"||$tail(\".$it\")" }

    /** 作品のページ (作品トップ・話ページ) の URL か。ランキングや検索などは false。 */
    fun isWorkUrl(url: String?): Boolean {
        val path = pathOf(url)
        return when (hostOf(url)) {
            "ncode.syosetu.com", "novel18.syosetu.com" -> NCODE_PATH.containsMatchIn(path)
            "syosetu.org", "h.syosetu.org" -> HAMELN_PATH.containsMatchIn(path)
            "kakuyomu.jp" -> KAKUYOMU_PATH.containsMatchIn(path)
            else -> false
        }
    }

    /**
     * 話ページ (本文のページ) の URL か。作品トップ・目次・ランキングは false。縦書きで開くページかを、開く前に URL で見分けるのに使う
     * (ページ側の判定は ui.js の cur.episode。なろう /n1234ab/5/、ハーメルン /novel/123/5.html、カクヨム /works/123/episodes/456)
     */
    fun isEpisodeUrl(url: String?): Boolean {
        val path = pathOf(url)
        return when (hostOf(url)) {
            "ncode.syosetu.com", "novel18.syosetu.com" -> NCODE_EPISODE.containsMatchIn(path)
            "syosetu.org", "h.syosetu.org" -> HAMELN_EPISODE.containsMatchIn(path)
            "kakuyomu.jp" -> KAKUYOMU_EPISODE.containsMatchIn(path)
            else -> false
        }
    }

    /** URL → サイトのキー (narou / hameln / kakuyomu / noc / mnlt / mid)。どのサイトでもなければ null。 */
    fun siteKeyOf(url: String?): String? {
        val host = hostOf(url)
        return when {
            host == "noc.syosetu.com" -> "noc"
            host == "mnlt.syosetu.com" -> "mnlt"
            host == "mid.syosetu.com" -> "mid"
            host == "novel18.syosetu.com" -> null
            host == "syosetu.com" || host.endsWith(".syosetu.com") -> "narou"
            host == "syosetu.org" || host.endsWith(".syosetu.org") -> "hameln"
            host == "kakuyomu.jp" -> "kakuyomu"
            else -> null
        }
    }

    /** そのサイトのランキングのページか (なろう系は /rank/ 以下、ハーメルンは ?mode=rank*、カクヨムは /rankings)。 */
    fun isRankingPage(key: String, url: String?): Boolean {
        val host = hostOf(url)
        val path = pathOf(url)
        return when (key) {
            "narou" -> host == "yomou.syosetu.com" && path.startsWith("/rank/")
            "noc", "mnlt", "mid" -> host == "$key.syosetu.com" && path.startsWith("/rank/")
            "hameln" -> host == "syosetu.org" && url != null && queryParam(url, "mode").startsWith("rank")
            "kakuyomu" -> host == "kakuyomu.jp" && path.startsWith("/rankings")
            else -> false
        }
    }

    /** 共有されたテキストの中の最初の URL (末尾の句読点は除く)。無ければ null。 */
    fun firstUrlIn(text: String): String? = URL_IN_TEXT.find(text)?.value?.trimEnd('.', ',', ')', '!', '?')

    /**
     * 対応サイトの URL なら https にそろえて返す。それ以外は null。
     * スキームは http / https (大文字小文字は問わない) だけ受け付ける: `javascript://syosetu.com/%0Aalert(1)` のように
     * ホストだけ対応サイトに見せた URL が WebView の loadUrl に届かないようにするため。
     */
    fun toSupportedLink(raw: String): String? {
        val scheme = raw.substringBefore(':', "").lowercase()
        if (scheme != "http" && scheme != "https") return null
        if (!raw.regionMatches(scheme.length, "://", 0, 3)) return null
        if (!isSupportedHost(hostOf(raw))) return null
        return "https" + raw.substring(scheme.length)
    }

    /**
     * WebView で開いてよい URL か (保存データ・設定・ほかのアプリなど、外から来た URL を loadUrl に渡す前の共通の確認)。
     * https で、ホストがあり、空白や制御文字を含まないものだけ通す。`javascript:` `data:` `file:` `intent:` などは null。
     * (`javascript://yomou.syosetu.com/%0A…` のように、ホストだけ対応サイトに見せた URL も、スキームで落とす)
     */
    fun safeNavUrl(raw: String?): String? {
        if (raw == null || !raw.startsWith("https://", ignoreCase = true)) return null
        if (raw.any { it <= ' ' || it == '\u007f' }) return null
        // ホストは自分で切り出す (java.net.URI は `|` などを含む URL を読めず、開ける URL まで落としてしまうため)
        val authority = raw.substring(8).substringBefore('/').substringBefore('?').substringBefore('#')
        val host = authority.substringAfterLast('@').substringBefore(':')
        return if (host.isEmpty()) null else raw
    }

    /** URL のクエリに name があるか (値が空でもよい)。 */
    fun hasQueryParam(url: String?, name: String): Boolean =
        try { URI(url ?: "").rawQuery.orEmpty().split('&').any { it.substringBefore('=') == name } } catch (e: Exception) { false }

    /** URL のスキーム (小文字)。読めなければ空。 */
    fun schemeOf(url: String?): String = try { URI(url ?: "").scheme.orEmpty().lowercase() } catch (e: Exception) { "" }
}
