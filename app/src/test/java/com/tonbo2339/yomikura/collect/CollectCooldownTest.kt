package com.tonbo2339.yomikura

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

// CollectCooldown: 手動の「もう一度」の待ち時間と、自動の確認の時期の判定を検査する
class CollectCooldownTest {
    private val min = 60_000L

    // 前回の確認から 10 分は待つ。10 分たったら押せる
    @Test
    fun waitsTenMinutesAfterTheLastCheck() {
        val last = 1_000_000L
        assertEquals(10 * min, CollectCooldown.remainingMs(last, last))
        assertEquals(3 * min, CollectCooldown.remainingMs(last, last + 7 * min))
        assertEquals(0L, CollectCooldown.remainingMs(last, last + 10 * min))
        assertEquals(0L, CollectCooldown.remainingMs(last, last + 60 * min))
    }

    // 確認したことが無い・時計が戻って前回が未来になった、ときは待たない
    @Test
    fun noWaitWithoutAValidLastCheck() {
        assertEquals(0L, CollectCooldown.remainingMs(0L, 5_000L))
        assertEquals(0L, CollectCooldown.remainingMs(10 * min, 5 * min))
    }

    // 前回の確認は、終わった時刻と始めた時刻の新しい方 (途中で止まった確認も数え、「もう一度」で続けてアクセスしない)
    @Test
    fun lastCheckCountsRunsThatNeverFinished() {
        assertEquals(0L, CollectCooldown.lastOf(JSONObject()))
        assertEquals(5L, CollectCooldown.lastOf(JSONObject("""{"lastCollect":5}""")))
        assertEquals(9L, CollectCooldown.lastOf(JSONObject("""{"lastCollect":5,"collectStartAt":9}""")))
        assertEquals(9L, CollectCooldown.lastOf(JSONObject("""{"lastCollect":9,"collectStartAt":5}""")))
    }

    // 「あと N 分」は切り上げ
    @Test
    fun minutesAreRoundedUp() {
        assertEquals(0, CollectCooldown.remainingMinutes(0L))
        assertEquals(1, CollectCooldown.remainingMinutes(1L))
        assertEquals(1, CollectCooldown.remainingMinutes(min))
        assertEquals(7, CollectCooldown.remainingMinutes(6 * min + 1))
    }

    @Test
    fun autoDueCountsTheStartOfAStalledCheck() {
        val hour = 3_600_000L
        val now = 100 * hour
        // 終わった時刻だけなら、1 時間以上前 = 時期
        assertEquals(true, CollectCooldown.autoDue(now - 2 * hour, 1, now))
        // 途中で止まった確認は lastCollect を書かず、始めた時刻だけが新しい: lastOf がそちらを選び、時期ではない
        val data = org.json.JSONObject().put("lastCollect", now - 2 * hour).put("collectStartAt", now - 60_000L)
        assertEquals(false, CollectCooldown.autoDue(CollectCooldown.lastOf(data), 1, now))
        assertEquals(true, CollectCooldown.autoDue(0L, 3, now)) // 一度も確認していない
        assertEquals(false, CollectCooldown.autoDue(now - hour, 1, now)) // ちょうど 1 時間: まだ
    }

    @Test
    fun clockMovedBackDoesNotBlockChecks() {
        val hour = 3_600_000L
        val now = 100 * hour
        // 端末の時計が戻り、前回の確認が未来の時刻になった: ずっと前に確認したものとして扱い、確認を止めない
        assertEquals(true, CollectCooldown.autoDue(now + 5 * hour, 1, now))
        assertEquals(Long.MAX_VALUE, CollectCooldown.elapsedMs(now + 1, now))
        assertEquals(60_000L, CollectCooldown.elapsedMs(now - 60_000L, now))
    }
}
