package com.tonbo2339.yomikura

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Politeness・SiteRest: サイトへのアクセスの間隔の乱数と、サイトを休ませる (休止) 判定を検査する
class PolitenessTest {
    // 待ち時間は 1.5 秒から 3 秒未満の範囲に収まる (範囲外の乱数でも同じ)
    @Test
    fun pauseIsBetweenOneAndAHalfAndThreeSeconds() {
        assertEquals(1500L, Politeness.pauseMs(0.0))
        assertTrue(Politeness.pauseMs(0.5) in 2200L..2300L)
        assertTrue(Politeness.pauseMs(0.999999) < 3000L)
        for (r in listOf(-5.0, 7.0, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY)) assertTrue(Politeness.pauseMs(r) in 1500L..2999L) // 範囲外の乱数でも、短くならない
    }

    // 休止は、自動の確認なら 60 分、手動の確認なら 10 分続く
    @Test
    fun restLastsAnHourForAutoAndTenMinutesForManual() {
        val rest = JSONObject("""{"narou": 1000000}""")
        val min = 60_000L
        assertTrue(SiteRest.isResting(rest, "narou", auto = true, now = 1000000 + 59 * min))
        assertFalse(SiteRest.isResting(rest, "narou", auto = true, now = 1000000 + 60 * min))
        assertTrue(SiteRest.isResting(rest, "narou", auto = false, now = 1000000 + 9 * min))
        assertFalse(SiteRest.isResting(rest, "narou", auto = false, now = 1000000 + 10 * min))
    }

    // 別のサイト・休止の記録が無い・記録が 0 のときは、休んでいない扱い
    @Test
    fun otherSitesAndMissingRecordsAreNotResting() {
        val rest = JSONObject("""{"narou": 1000000}""")
        assertFalse(SiteRest.isResting(rest, "hameln", auto = true, now = 1000001))
        assertFalse(SiteRest.isResting(null, "narou", auto = true, now = 1000001))
        assertFalse(SiteRest.isResting(JSONObject("""{"narou": 0}"""), "narou", auto = true, now = 1))
    }
}
