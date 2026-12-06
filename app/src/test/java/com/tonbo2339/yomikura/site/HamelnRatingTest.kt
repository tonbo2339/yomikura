package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** ハーメルンの小説情報のタグ行から R-18 を判別する (HamelnRating.isR18)。 */
class HamelnRatingTest {
    // テスト用: ハーメルンの小説情報のページ (タグの行と掲載開始の行) を作る
    private fun page(tags: String) = "<table><tr><th>タグ</th><td>$tags</td></tr><tr><th>掲載開始</th><td>2026年</td></tr></table>"

    @Test fun R18のタグがあればtrue() {
        assertEquals(true, HamelnRating.isR18(page("R-18 ガールズラブ オリ主 短編集")))
    }

    @Test fun R15やタグ無しはfalse() {
        assertEquals(false, HamelnRating.isR18(page("R-15 オリ主 残酷な描写")))
        assertEquals(false, HamelnRating.isR18(page("オリ主 恋愛 R-18文字列の一部ではない")))
    }

    @Test fun タグ行が無ければ判別できない() {
        assertNull(HamelnRating.isR18("<html><body>何もない</body></html>"))
    }

    @Test fun 開いた結果の判断() {
        val r18 = page("R-18 ガールズラブ")
        assertEquals(null to true, HamelnRating.judge(403, null, "")) // Cloudflare の確認など: 止める
        assertEquals(null to true, HamelnRating.judge(429, null, ""))
        assertEquals(null to true, HamelnRating.judge(503, null, ""))
        assertEquals(true to false, HamelnRating.judge(200, "h.syosetu.org", "")) // R18 のドメインへ転送された: 中身は読まずに R-18
        assertEquals(true to false, HamelnRating.judge(200, null, r18))
        assertEquals(false to false, HamelnRating.judge(200, null, page("R-15 オリ主")))
        assertEquals(null to false, HamelnRating.judge(0, null, "")) // 開けなかった・時間切れ: 判別できない (止めない)
        assertEquals(null to false, HamelnRating.judge(404, null, r18)) // エラーのページの中身は読まない
    }
}
