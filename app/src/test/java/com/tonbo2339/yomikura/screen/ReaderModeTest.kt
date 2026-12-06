package com.tonbo2339.yomikura

import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// ReaderMode: 保存した作品の縦書きの読書ページかの判定を検査する (設定 vertical がオン && offline.html の話 = ep= つき)
class ReaderModeTest {
    private val on = JSONObject().put("vertical", true)
    private val off = JSONObject().put("vertical", false)

    @Test
    fun verticalOfflineEpisodeIsDetected() {
        assertTrue(ReaderMode.offlineVertical(on, "https://yomikura.local/offline.html?w=a&ep=3"))
    }

    // 目次 (ep が無い)・設定オフ・別のページ・URL なし・名前が ep で終わるだけの引数 (rep=)・アプリの外のページは対象外
    @Test
    fun othersAreNotVerticalReader() {
        assertFalse(ReaderMode.offlineVertical(on, "https://yomikura.local/offline.html?w=a"))
        assertFalse(ReaderMode.offlineVertical(on, "https://yomikura.local/offline.html?w=a&rep=3"))
        assertFalse(ReaderMode.offlineVertical(on, "https://example.com/offline.html?ep=3"))
        assertFalse(ReaderMode.offlineVertical(off, "https://yomikura.local/offline.html?w=a&ep=3"))
        assertFalse(ReaderMode.offlineVertical(on, "https://yomikura.local/list.html"))
        assertFalse(ReaderMode.offlineVertical(on, null))
        assertFalse(ReaderMode.offlineVertical(JSONObject(), "https://yomikura.local/offline.html?w=a&ep=3"))
    }
}
