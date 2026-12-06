package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// RenderStats: 描画結果のピクセルから、一色か・黒いか・文字があるかを判定する統計を検査する
class RenderStatsTest {
    // テスト用: 指定の色で塗った n 個のピクセルを作る
    private fun solid(argb: Int, n: Int = 100) = IntArray(n) { argb }

    // 純粋な黒は一色で、黒の割合は 100%
    @Test
    fun pureBlackIsFlatAndBlack() {
        val s = RenderStats.analyze(solid(0xFF000000.toInt()))
        assertEquals(0, s.avgLuma)
        assertEquals(100, s.blackPct)
        assertEquals(1, s.colors)
        assertTrue(s.flat)
    }

    // 文字の無い暗いテーマの背景は一色だが、黒とは数えない (真っ黒の判定を誤らない)
    @Test
    fun darkThemeBackgroundWithoutTextIsFlatButNotBlack() {
        val s = RenderStats.analyze(solid(0xFF121212.toInt()))
        assertTrue(s.flat)
        assertEquals(0, s.blackPct) // 暗い灰色 (ほぼ黒ではない)
    }

    // 文字があるページは一色ではなく、色の種類も複数と数える
    @Test
    fun aPageWithTextIsNotFlat() {
        val px = IntArray(100) { if (it % 5 == 0) 0xFFE0E0E0.toInt() else 0xFF121212.toInt() } // 暗い背景に明るい文字
        val s = RenderStats.analyze(px)
        assertFalse(s.flat)
        assertTrue(s.stddev > 20)
        assertEquals(2, s.colors)
    }

    // 空の入力は、描画できていない (真っ黒) として扱う
    @Test
    fun emptyInputIsTreatedAsBlack() {
        val s = RenderStats.analyze(IntArray(0))
        assertEquals(100, s.blackPct)
        assertTrue(s.flat)
    }

    // fields() は、各数値を名前付きで返す (診断情報に出す形)
    @Test
    fun fieldsListTheNumbers() {
        val f = RenderStats.analyze(solid(0xFFFFFFFF.toInt())).fields().toMap()
        assertEquals(255, f["avgLuma"])
        assertEquals(true, f["flat"])
    }
}
