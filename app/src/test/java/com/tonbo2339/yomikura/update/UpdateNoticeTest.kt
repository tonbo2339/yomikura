package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// UpdateNotice.Logic: 新しい版の通知の点の表示と、確認の間隔 (半日に 1 回まで) の判定を検査する
class UpdateNoticeTest {
    // テスト用: 1 時間をミリ秒で表す
    private val hour = 60L * 60 * 1000

    @Test
    fun 覚えた版が今の版より新しいときだけ入れられる版になる() {
        assertEquals("1.3.7", UpdateNotice.Logic.pending("1.3.7", "1.3.6"))
        assertEquals("", UpdateNotice.Logic.pending("1.3.6", "1.3.6")) // 更新したあと (同じ版)
        assertEquals("", UpdateNotice.Logic.pending("1.3.5", "1.3.6"))
        assertEquals("", UpdateNotice.Logic.pending("", "1.3.6"))
    }

    @Test
    fun 点は新しい版を見つけてまだ見せていないときだけ出る() {
        assertTrue(UpdateNotice.Logic.dotVisible(true, "1.3.7", "", "1.3.6"))
        assertFalse(UpdateNotice.Logic.dotVisible(true, "1.3.7", "1.3.7", "1.3.6")) // 見せた
        assertTrue(UpdateNotice.Logic.dotVisible(true, "1.3.8", "1.3.7", "1.3.6"))  // 次の新しい版は、また 1 回出る
        assertFalse(UpdateNotice.Logic.dotVisible(false, "1.3.7", "", "1.3.6"))     // 印をオフ
        assertFalse(UpdateNotice.Logic.dotVisible(true, "", "", "1.3.6"))
        assertFalse(UpdateNotice.Logic.dotVisible(true, "1.3.6", "", "1.3.6"))      // 更新を済ませた
    }

    @Test
    fun 確認は半日に1回まで_オフのときはしない() {
        assertTrue(UpdateNotice.Logic.due(true, 0L, 100 * hour))
        assertFalse(UpdateNotice.Logic.due(true, 100 * hour, 105 * hour))
        assertTrue(UpdateNotice.Logic.due(true, 100 * hour, 112 * hour))
        assertTrue(UpdateNotice.Logic.due(true, 100 * hour, 90 * hour)) // 時計が戻っていたら、やり直す
        assertFalse(UpdateNotice.Logic.due(false, 0L, 100 * hour))
    }

    @Test
    fun 結果が出なかったあとは1時間たつまで試み直さない() {
        assertFalse(UpdateNotice.Logic.due(true, 0L, 100 * hour, 100 * hour + 1))   // 試みた直後
        assertFalse(UpdateNotice.Logic.due(true, 0L, 100 * hour, 100 * hour + 59 * 60_000L))
        assertTrue(UpdateNotice.Logic.due(true, 0L, 100 * hour, 101 * hour))
        assertTrue(UpdateNotice.Logic.due(true, 0L, 100 * hour, 90 * hour))       // 時計が戻っていたら、やり直す
        assertFalse(UpdateNotice.Logic.due(true, 100 * hour, 0L, 105 * hour))      // 確認できていれば、半日の間隔のまま
    }

    @Test
    fun ログインが必要や通信の失敗でも_戻るたびには確認しない() {
        val n = UpdateNotice(FakePrefs())
        val t0 = 100 * hour
        assertTrue(n.dueToCheck(true, t0))
        n.markTried(t0)
        n.record("login", "", t0)                      // 結果が出なかった (checkedAt は進まない)
        assertFalse(n.dueToCheck(true, t0 + 60_000L))   // 画面に戻っただけでは、また通信しない
        assertTrue(n.dueToCheck(true, t0 + hour))
        n.markTried(t0 + hour)
        n.record("latest", "1.0.0", t0 + hour)         // 確認できたら、半日あける
        assertFalse(n.dueToCheck(true, t0 + 3 * hour))
        assertTrue(n.dueToCheck(true, t0 + 13 * hour))
    }
}

/** テスト用: メモリだけに持つ SharedPreferences (UpdateNotice が使う読み書きだけ) */
private class FakePrefs : android.content.SharedPreferences {
    private val map = HashMap<String, Any?>()
    override fun getAll(): MutableMap<String, *> = HashMap(map)
    override fun getString(key: String, defValue: String?): String? = map[key] as String? ?: defValue
    override fun getStringSet(key: String, defValues: MutableSet<String>?): MutableSet<String>? = defValues
    override fun getInt(key: String, defValue: Int): Int = map[key] as Int? ?: defValue
    override fun getLong(key: String, defValue: Long): Long = map[key] as Long? ?: defValue
    override fun getFloat(key: String, defValue: Float): Float = map[key] as Float? ?: defValue
    override fun getBoolean(key: String, defValue: Boolean): Boolean = map[key] as Boolean? ?: defValue
    override fun contains(key: String): Boolean = key in map
    override fun registerOnSharedPreferenceChangeListener(l: android.content.SharedPreferences.OnSharedPreferenceChangeListener?) {}
    override fun unregisterOnSharedPreferenceChangeListener(l: android.content.SharedPreferences.OnSharedPreferenceChangeListener?) {}
    override fun edit(): android.content.SharedPreferences.Editor = Editor()

    /** 書いたその場で map に入れる (apply・commit は何もしない) */
    private inner class Editor : android.content.SharedPreferences.Editor {
        private fun put(key: String, value: Any?): Editor { map[key] = value; return this }
        override fun putString(key: String, value: String?) = put(key, value)
        override fun putStringSet(key: String, values: MutableSet<String>?) = put(key, values)
        override fun putInt(key: String, value: Int) = put(key, value)
        override fun putLong(key: String, value: Long) = put(key, value)
        override fun putFloat(key: String, value: Float) = put(key, value)
        override fun putBoolean(key: String, value: Boolean) = put(key, value)
        override fun remove(key: String): Editor { map.remove(key); return this }
        override fun clear(): Editor { map.clear(); return this }
        override fun commit() = true
        override fun apply() {}
    }
}
