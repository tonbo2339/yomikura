package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// MenuMotion: メニューの開閉・行の順番待ち・ハイライトの動きの計算を検査する (値は web/spring-dropdown.js と同じ)
class MenuMotionTest {
    /** sec 秒ぶん、1/240 秒刻みで進める */
    private fun MenuMotion.run(sec: Float) { repeat((sec * 240).toInt()) { step(1f / 240f) } }

    // 開くとき: 行は上から順に、0.05 秒 + 0.045 秒ずつ遅れて動き始める
    @Test fun openDelayStaggersFromTheTop() {
        assertEquals(0.05f, MenuMotion.openDelay(0), 1e-6f)
        assertEquals(0.095f, MenuMotion.openDelay(1), 1e-6f)
        assertEquals(0.23f, MenuMotion.openDelay(4), 1e-6f)
    }

    // 閉じるとき: 行は下から順に、0.02 秒ずつ遅れてしまう
    @Test fun closeDelayStaggersFromTheBottom() {
        assertEquals(0f, MenuMotion.closeDelay(4, 5), 1e-6f)
        assertEquals(0.02f, MenuMotion.closeDelay(3, 5), 1e-6f)
        assertEquals(0.08f, MenuMotion.closeDelay(0, 5), 1e-6f)
    }

    // アニメーションの倍率が 0 のときは、行を遅らせない
    @Test fun reducedHasNoDelay() {
        assertEquals(0f, MenuMotion.openDelay(3, reduced = true), 0f)
        assertEquals(0f, MenuMotion.closeDelay(0, 5, reduced = true), 0f)
    }

    // 開いた直後は、まだどの行も動かない。時刻が来た行から順に動き始める
    @Test fun rowsStartInOrder() {
        val m = MenuMotion(3, false)
        m.open()
        m.run(0.04f)
        assertTrue(m.rows.all { it.t == 0f })
        assertTrue(m.height.x > 0f) // 高さは、すぐ開き始める
        m.run(0.02f) // 0.06 秒: 1 行目だけ
        assertEquals(listOf(1f, 0f, 0f), m.rows.map { it.t })
        m.run(0.05f) // 0.11 秒: 2 行目まで
        assertEquals(listOf(1f, 1f, 0f), m.rows.map { it.t })
        assertFalse(m.settled)
        m.run(3f)
        assertTrue(m.settled)
        assertEquals(1f, m.reveal(), 0f)
        assertEquals(1f, m.rowAlpha(2), 0.01f)
        assertEquals(0f, m.rowShift(2), 0.05f)
    }

    // 行は上から落ちてくる (始めは 14dp 上)。倍率 0 のときは落とさない
    @Test fun rowsDropFromAbove() {
        val m = MenuMotion(2, false).apply { open() }
        assertEquals(-14f, m.rowShift(0), 1e-4f)
        assertEquals(0f, MenuMotion(2, true).apply { open() }.rowShift(0), 0f)
    }

    // 高さ (300/23) は少し行き過ぎるが、見せる割合は 1 で切り、横の伸びは 1.06 ぶんまで
    @Test fun heightOvershootIsClamped() {
        val m = MenuMotion(1, false).apply { open() }
        var maxH = 0f
        var maxScale = 0f
        repeat(480) { m.step(1f / 240f); maxH = maxOf(maxH, m.height.x); maxScale = maxOf(maxScale, m.scaleX()); assertTrue(m.reveal() <= 1f) }
        assertTrue(maxH > 1.01f)
        assertTrue(maxScale > 1f && maxScale <= 0.92f + 0.08f * 1.06f + 1e-6f)
        assertEquals(0.92f, MenuMotion(1, false).scaleX(), 1e-6f)
    }

    // 倍率 0 のときは、高さも行き過ぎない
    @Test fun reducedDoesNotBounce() {
        val m = MenuMotion(2, true).apply { open() }
        repeat(720) { m.step(1f / 240f); assertTrue(m.height.x <= 1.001f); assertTrue(m.rows[1].x <= 1.001f) }
        assertTrue(m.settled)
    }

    // 閉じる: 下の行から先にしまい、薄くなりきったら「見えない」になる (窓を閉じてよい)
    @Test fun closeHidesFromTheBottomAndEnds() {
        val m = MenuMotion(3, false).apply { open(); run(3f) }
        m.hover(1, 100f, 148f)
        m.close()
        assertFalse(m.isOpen)
        assertFalse(m.gone)
        assertEquals(-1, m.hovered)
        assertEquals(0f, m.hlOpacity.t, 0f)
        m.run(0.01f)
        assertEquals(listOf(1f, 1f, 0f), m.rows.map { it.t }) // 最後の行だけ、すぐ動く
        m.run(1f)
        assertEquals(listOf(0f, 0f, 0f), m.rows.map { it.t })
        assertTrue(m.gone)
    }

    // 閉じる途中でもう一度開くと、前の予定は捨てて、開く順に決め直す
    @Test fun reopenDiscardsTheClosingSchedule() {
        val m = MenuMotion(2, false).apply { open(); run(1f); close(); open() }
        m.run(0.03f)
        assertEquals(listOf(1f, 1f), m.rows.map { it.t }) // まだ、どの行も「しまう」になっていない
        assertTrue(m.isOpen)
    }

    // ハイライト: 最初は滑らせずに置く。行の間を動くときは、進む側の縁が先に着き、残る側の縁が遅れる (伸びる)
    @Test fun highlightStretchesTowardsTheMove() {
        val m = MenuMotion(3, false).apply { open() }
        m.hover(0, 0f, 48f)
        assertEquals(0f, m.hlTop.x, 0f)
        assertEquals(48f, m.hlBottom.x, 0f)
        assertEquals(1f, m.hlOpacity.t, 0f)
        m.hover(1, 48f, 96f) // 下へ: 下の縁が硬い
        m.run(0.08f)
        val bottomDone = (m.hlBottom.x - 48f) / 48f
        val topDone = (m.hlTop.x - 0f) / 48f
        assertTrue(bottomDone > topDone + 0.2f)
        assertTrue(m.hlBottom.x - m.hlTop.x > 48f) // 伸びている
        m.run(3f)
        m.hover(0, 0f, 48f) // 上へ: 上の縁が硬い
        m.run(0.08f)
        assertTrue((48f - m.hlTop.x) / 48f > (96f - m.hlBottom.x) / 48f + 0.2f)
    }

    // 同じ行をもう一度指しても、何も変えない。行から外れると消える (次に乗るときは、また置く)
    @Test fun hoverSameRowAndUnhover() {
        val m = MenuMotion(2, false).apply { open() }
        m.hover(0, 0f, 48f)
        m.hover(0, 10f, 58f)
        assertEquals(0f, m.hlTop.t, 0f)
        m.unhover()
        assertEquals(-1, m.hovered)
        assertEquals(0f, m.hlOpacity.t, 0f)
        m.hover(1, 48f, 96f)
        assertEquals(48f, m.hlTop.x, 0f)
    }

    // ハイライトの端: 縁が行き過ぎても、最初の行の上・最後の行の下へ出さず、高さの下限を守る
    @Test fun highlightStaysInsideTheRows() {
        val m = MenuMotion(2, false)
        m.hlTop.snap(-10f); m.hlBottom.snap(40f)
        assertEquals(0f to 40f, m.highlight(0f, 96f, 16f))
        m.hlTop.snap(60f); m.hlBottom.snap(120f)
        assertEquals(60f to 96f, m.highlight(0f, 96f, 16f))
        m.hlTop.snap(50f); m.hlBottom.snap(52f) // つぶれそう: 下限の 16 を保つ
        val (t, b) = m.highlight(0f, 96f, 16f)
        assertEquals(16f, b - t, 1e-4f)
        m.hlTop.snap(95f); m.hlBottom.snap(96f) // 下の端でも、下限を保って中に収める
        assertEquals(80f to 96f, m.highlight(0f, 96f, 16f))
    }

    // ハイライトの濃さは、メニュー全体の濃さを掛けたもの
    @Test fun highlightFadesWithTheMenu() {
        val m = MenuMotion(1, false)
        m.hlOpacity.snap(1f)
        assertEquals(0f, m.highlightAlpha(), 0f) // メニューがまだ透明
        m.opacity.snap(0.5f)
        assertEquals(0.5f, m.highlightAlpha(), 1e-6f)
    }
}
