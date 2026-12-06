package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// BarScrollRules・EdgeReveal・TouchDelta・StartGate: 上下のバーの追従、画面の端からの出現、指の動きの扱いを検査する
class BarScrollRulesTest {
    // アプリ内のページ・オフ・読み上げ中は、バーを固定して動かさない
    @Test fun lockedWhenAppPageOrOffOrSpeaking() {
        assertFalse(BarScrollRules.locked(appPage = false, hideOnScroll = true, speaking = false))
        assertTrue(BarScrollRules.locked(true, true, false))
        assertTrue(BarScrollRules.locked(false, false, false))
        assertTrue(BarScrollRules.locked(false, true, true))
    }

    // スクロールに追従するのは、通常の上バーのページだけ
    @Test fun followsOnlyOnPlainTopBarPages() {
        assertTrue(BarScrollRules.follows(false, false, false, false, true, false))
        assertFalse(BarScrollRules.follows(true, false, false, false, true, false))
        assertFalse(BarScrollRules.follows(false, true, false, false, true, false))
        assertFalse(BarScrollRules.follows(false, false, true, false, true, false))
        assertFalse(BarScrollRules.follows(false, false, false, true, true, false))
        assertFalse(BarScrollRules.follows(false, false, false, false, false, false))
        assertFalse(BarScrollRules.follows(false, false, false, false, true, true))
    }

    // 表示の高さは小数を許し、0 から最大の高さの間に収める
    @Test fun shownHeightIsFractionalAndClamped() {
        assertEquals(100.5f, BarScrollRules.shownHeight(100f, 0.5f, 200f), 0f)
        assertEquals(0f, BarScrollRules.shownHeight(10f, -50f, 200f), 0f)
        assertEquals(200f, BarScrollRules.shownHeight(190f, 50f, 200f), 0f)
    }

    // 指の本数が変わっても、置き直しの飛びを動きとして数えない
    @Test fun touchDeltaIsRebasedWhenFingerCountChanges() {
        val t = TouchDelta()
        t.down(500f)
        assertEquals(-10f, t.move(490f, 1), 0f)
        // 2 本目を置いた: 1 本目の位置のまま。差は 0
        assertEquals(0f, t.move(490f, 2), 0f)
        // 1 本目を離し、残った指 (離れた位置) だけになった: 飛びを動きにしない
        assertEquals(0f, t.move(900f, 1), 0f)
        assertEquals(5f, t.move(905f, 1), 0f)
    }

    // 指を置き直したら、動きの数えを最初からやり直す
    @Test fun touchDeltaResetsOnDown() {
        val t = TouchDelta()
        t.down(100f); t.move(150f, 2)
        t.down(300f)
        assertEquals(1f, t.move(301f, 1), 0f)
    }

    // 一定の距離が動くまで開始を待ち、向きが変わったら数え直す
    @Test fun startGateWaitsAndKeepsDirection() {
        val g = StartGate(6f)
        assertNull(g.feed(2f))
        assertNull(g.feed(2f))
        assertEquals(6f, g.feed(2f)!!, 0f)
        assertNull(g.feed(-3f))
        assertNull(g.feed(3f)) // 向きが変わると数え直す
        assertEquals(-7f, g.feed(-7f)!!, 0f)
    }

    // reset() で、数えた距離を捨てる
    @Test fun startGateResets() {
        val g = StartGate(6f)
        g.feed(5f); g.reset()
        assertNull(g.feed(5f))
    }

    // 画面の端の帯の中にあるか、指が出現の距離に届いたかを判定する
    @Test fun edgeZoneAndReach() {
        val dp = 1f
        assertTrue(EdgeReveal.inZone("left", 10f, 500f, 1000, 0, 64f * dp))
        assertFalse(EdgeReveal.inZone("left", 80f, 500f, 1000, 0, 64f))
        assertTrue(EdgeReveal.inZone("right", 990f, 500f, 1000, 0, 64f))
        assertTrue(EdgeReveal.inZone("top", 500f, 100f, 1000, 60, 64f))
        assertFalse(EdgeReveal.inZone("top", 500f, 200f, 1000, 60, 64f))
        assertTrue(EdgeReveal.reached("left", 40f, 5f, 28f))
        assertFalse(EdgeReveal.reached("left", -40f, 5f, 28f))
        assertTrue(EdgeReveal.reached("right", -40f, 5f, 28f))
        assertTrue(EdgeReveal.reached("top", 5f, 40f, 28f))
        assertFalse(EdgeReveal.reached("top", 50f, 40f, 28f)) // 横ぶれのほうが大きい
    }
}
