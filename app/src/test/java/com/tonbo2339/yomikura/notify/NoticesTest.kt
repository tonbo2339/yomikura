package com.tonbo2339.yomikura

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// Notices.canPost: 通知を出せるかの判断 (Android 13 以降の許可と、端末の設定のアプリの通知のオン・オフ) を検査する
class NoticesTest {
    @Test
    fun 端末の設定でアプリの通知がオフなら12以下でも出せない() {
        assertFalse(Notices.canPost(30, granted = true, appEnabled = false))
        assertFalse(Notices.canPost(26, granted = true, appEnabled = false))
        assertTrue(Notices.canPost(30, granted = true, appEnabled = true))
    }

    @Test
    fun 許可は13以降だけ見る() {
        assertTrue(Notices.canPost(32, granted = false, appEnabled = true))  // 12 以下に実行時の許可は無い
        assertFalse(Notices.canPost(33, granted = false, appEnabled = true))
        assertTrue(Notices.canPost(35, granted = true, appEnabled = true))
        assertFalse(Notices.canPost(35, granted = true, appEnabled = false))
    }
}
