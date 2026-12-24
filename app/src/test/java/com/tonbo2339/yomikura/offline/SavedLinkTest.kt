package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 「保存しました」の通知から開く、保存した作品の画面の URL ([SavedLink]) */
class SavedLinkTest {
    @Test
    fun roundTrip() {
        for (key in listOf("narou:n1234ab", "narou18:n9999zz", "hameln:123456", "kakuyomu:11054822667965110108")) {
            val data = SavedLink.data(key)!!
            assertEquals("https://${TrustGate.APP_HOST}/offline.html?w=" + key.replace(":", "%3A"), SavedLink.pageUrl(data))
        }
    }

    @Test
    fun rejectsOtherShapes() {
        // 作品のキーの形でないもの (外のアプリが送ってきた Intent など) は、URL にしない
        assertNull(SavedLink.data("narou"))
        assertNull(SavedLink.data("narou:n1/../x"))
        assertNull(SavedLink.data("Narou:n1"))
        assertNull(SavedLink.pageUrl(null))
        assertNull(SavedLink.pageUrl("narou:n1234ab")) // 頭が無い
        assertNull(SavedLink.pageUrl("https://example.com/"))
        assertNull(SavedLink.pageUrl("yomikura-saved:narou:n1&src=pc"))
        assertNull(SavedLink.pageUrl("yomikura-saved:narou:n1#x"))
        assertNull(SavedLink.pageUrl("yomikura-saved:"))
    }
}
