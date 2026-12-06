package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Spring: 画面側のバネ (web/spring.js と同じ式) の進み方を検査する
class SpringTest {
    /** 60fps・1 フレームを 4 分割 (SpringLoop と同じ) で、止まるまで (最大 sec 秒) 進めて、途中のいちばん大きい値を返す */
    private fun run(s: Spring, sec: Float = 3f): Float {
        var max = s.x
        var t = 0f
        while (t < sec && !s.settled) {
            repeat(4) { s.step(1f / 240f) }
            max = maxOf(max, s.x)
            t += 1f / 60f
        }
        return max
    }

    // 1 回の刻みは、spring.js の springStep と同じ (速さを先に更新し、その速さで位置を進める)
    @Test fun stepMatchesWebFormula() {
        val s = Spring(0f, 260f, 24f).apply { t = 1f }
        s.step(0.01f)
        assertEquals(2.6f, s.v, 1e-5f)     // v = (-260 * (0 - 1) - 24 * 0) * 0.01
        assertEquals(0.026f, s.x, 1e-6f)   // x = v * 0.01
    }

    // 行き先に着いて止まる
    @Test fun settlesAtTarget() {
        val s = Spring(0f, 260f, 24f).apply { t = 1f }
        assertFalse(s.settled)
        run(s)
        assertTrue(s.settled)
        assertEquals(1f, s.x, 0.002f)
    }

    // パネル用の 260 / 24 は、少しだけ行き過ぎて戻る (大きくは跳ねない)
    @Test fun softSpringOvershootsALittle() {
        val max = run(Spring(0f, 260f, 24f).apply { t = 1f })
        assertTrue(max > 1.005f)
        assertTrue(max < 1.1f)
    }

    // 臨界減衰 (2√k) は行き過ぎない。reduced (アニメーションの倍率 0) のバネも、同じく跳ねない
    @Test fun criticalDampingDoesNotOvershoot() {
        assertEquals(40f, Spring.critical(400f), 1e-4f)
        assertTrue(run(Spring(0f, 420f, Spring.critical(420f)).apply { t = 1f }) <= 1.001f)
        assertTrue(run(Spring(0f, 300f, 23f, reduced = true).apply { t = 1f }) <= 1.001f)
    }

    // snap は動かさずに置き、tune は位置と速さを変えない
    @Test fun snapAndTune() {
        val s = Spring(0f, 260f, 24f).apply { t = 1f }
        s.step(1f / 60f)
        val (x, v) = s.x to s.v
        s.tune(620f, 36f)
        assertEquals(x, s.x, 0f)
        assertEquals(v, s.v, 0f)
        s.snap(3f)
        assertEquals(3f, s.x, 0f)
        assertEquals(3f, s.t, 0f)
        assertEquals(0f, s.v, 0f)
        assertTrue(s.settled)
    }
}
