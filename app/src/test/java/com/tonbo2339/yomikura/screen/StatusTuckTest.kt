package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Test

// StatusTuck: ページ (WebView) が状態バーの下に潜っている量 (CSS の px) の計算を検査する
class StatusTuckTest {
    // バーを隠してページが画面の一番上まで上がると、状態バーの高さの分だけ潜る (px を dp で割って CSS の px に)
    @Test
    fun fullyUnderTheStatusBar() {
        assertEquals(68, StatusTuck.overlapCss(204, 0, 3f))
    }

    // バーが動いている途中は、まだ潜っている分だけ
    @Test
    fun partlyUnder() {
        assertEquals(40, StatusTuck.overlapCss(204, 84, 3f))
    }

    // バーが出ていて、ページが状態バーより下から始まるときは 0 (負にしない)
    @Test
    fun belowTheStatusBarIsZero() {
        assertEquals(0, StatusTuck.overlapCss(204, 204, 3f))
        assertEquals(0, StatusTuck.overlapCss(204, 500, 3f))
    }

    // 広げていない (状態バーの高さ 0)・位置が測れない・dp が不正なときは 0
    @Test
    fun nothingToReport() {
        assertEquals(0, StatusTuck.overlapCss(0, 0, 3f))
        assertEquals(0, StatusTuck.overlapCss(204, null, 3f))
        assertEquals(0, StatusTuck.overlapCss(204, 0, 0f))
    }
}
