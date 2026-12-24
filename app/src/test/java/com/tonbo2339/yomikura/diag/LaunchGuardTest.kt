package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// LaunchGuard: 立ち上がる前に終わった起動を数え、続いたら安全な起動にする決まりを検査する
class LaunchGuardTest {
    // 前回の印が無ければ (立ち上がった・ふつうに閉じた) 数え直す
    @Test
    fun resetsWhenPreviousLaunchWasReady() {
        assertEquals(0, LaunchGuard.nextFails(pending = false, fails = 5))
    }

    // 前回の印が残っていれば、1 つ増やす
    @Test
    fun countsLaunchesThatNeverBecameReady() {
        assertEquals(1, LaunchGuard.nextFails(pending = true, fails = 0))
        assertEquals(3, LaunchGuard.nextFails(pending = true, fails = 2))
        assertEquals(1, LaunchGuard.nextFails(pending = true, fails = -4)) // 壊れた値は 0 とみなす
    }

    // 1 回だけなら、ふつうに起動する。SAFE_AFTER 回続いたら安全な起動
    @Test
    fun safeStartAfterRepeatedFailures() {
        var fails = 0
        fails = LaunchGuard.nextFails(true, fails)
        assertFalse(LaunchGuard.isSafe(fails))
        repeat(LaunchGuard.SAFE_AFTER - 1) { fails = LaunchGuard.nextFails(true, fails) }
        assertTrue(LaunchGuard.isSafe(fails))
        assertFalse(LaunchGuard.isSafe(LaunchGuard.nextFails(false, fails)))
    }
}
