package com.tonbo2339.yomikura

/**
 * 外部のリンクの作品を「後で読む」に追加する、1 回限りの予約。利用者がシート (LinkOpener.open) で「追加して…」を選んだときに置き、
 * リンク先のページの JS (ui.js の #nh-later) が NHStore.takeLater で受け取れたときだけ追加する。
 * 外のページやほかのアプリが #nh-later を付けた URL を開いただけでは追加しない (セキュリティ監査 2026-12-13)。
 * 窓口は JS のスレッド、置くのは画面のスレッドなので、読み書きは synchronized。Android に依存しない (単体テストで動かせる)
 */
class LaterRequest(private val now: () -> Long = System::currentTimeMillis) {
    private var key: String? = null
    private var at = 0L

    /** 追加すると選んだ作品の URL を控える (前の予約は捨てる) */
    @Synchronized fun put(url: String) {
        key = keyOf(url)
        at = now()
    }

    /** このページの URL が予約した作品なら true を返し、予約を消す (1 回だけ)。古い予約 ([TTL_MS] より前) は使わない */
    @Synchronized fun take(url: String): Boolean {
        val k = key ?: return false
        if (now() - at > TTL_MS) { key = null; return false }
        if (k != keyOf(url)) return false
        key = null
        return true
    }

    companion object {
        /** 予約の有効な時間 (リンク先のページが読み込まれるまで) */
        const val TTL_MS = 120_000L

        /**
         * 比べる形: ホストとパス (末尾の / とクエリ・# は見ない。サイトの転送で付け外しされることがあるため)。
         * 同じ作品の番号を使うホストは 1 つにまとめる: なろうは R18 の作品を ncode → novel18 へ、そうでない作品を novel18 → ncode へ 301 で転送する
         * (2026-12-18 に確かめた。まとめないと、共有された R18 の作品のリンクが「後で読む」に黙って入らない)。ハーメルンの R18 (h.syosetu.org) も
         * 作品の番号は syosetu.org と同じ (SiteUrls.r18WorkOf)。作品コードの大文字・小文字も区別しない
         */
        fun keyOf(url: String): String {
            val host = SiteUrls.hostOf(url).let { HOST_ALIAS[it] ?: it }
            return host + SiteUrls.pathOf(url).trimEnd('/').lowercase()
        }

        private val HOST_ALIAS = mapOf("novel18.syosetu.com" to "ncode.syosetu.com", "h.syosetu.org" to "syosetu.org")
    }
}
