package com.tonbo2339.yomikura

import com.tonbo2339.yomikura.SnapshotStore.Companion.DAY_MS
import com.tonbo2339.yomikura.SnapshotStore.Companion.REASON_AUTO
import com.tonbo2339.yomikura.SnapshotStore.Companion.REASON_IMPORT
import com.tonbo2339.yomikura.SnapshotStore.Companion.REASON_RESTORE
import com.tonbo2339.yomikura.SnapshotStore.Companion.REASON_SHRINK
import com.tonbo2339.yomikura.SnapshotStore.Companion.REASON_UPDATE
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

// SnapshotStore: 保存データの自動の控え (書き方・読み方・残す決まり・続けて取らない決まり) を検査する
class SnapshotStoreTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private val start = 1_800_000_000_000L
    private var t = start
    private val dir get() = File(tmp.root, "snapshots")
    // 日の区切りは UTC で固定 (端末の時間帯に左右されないように)
    private fun store() = SnapshotStore(dir, { t }, { Math.floorDiv(it, DAY_MS) })

    /** リスト n 件・お気に入り f 件・履歴 h 件の保存データ */
    private fun data(n: Int, f: Int = 0, h: Int = 0): String {
        fun works(k: Int, p: String) = JSONArray().apply { repeat(k) { put(JSONObject().put("key", "narou:$p$it").put("title", "作品 $it")) } }
        return JSONObject().put("readLater", works(n, "n")).put("favorites", works(f, "f")).put("history", works(h, "h"))
            .put("settings", JSONObject().put("theme", "dark")).toString()
    }

    // 控えは gzip で書かれ、名前から数を読み取れ、読み出すと同じ中身に戻る
    @Test
    fun takesReadsAndListsSnapshots() {
        val s = store()
        val raw = data(3, 2, 7)
        val snap = s.take(REASON_AUTO, raw)!!
        assertEquals(listOf(3, 2, 7), listOf(snap.list, snap.fav, snap.hist))
        assertEquals(REASON_AUTO, snap.reason)
        assertEquals(t, snap.at)
        assertEquals(raw, s.read(snap))
        assertEquals(listOf(snap), s.list())
        assertEquals(0x1f, snap.file.readBytes()[0].toInt() and 0xff) // gzip の印
    }

    // JSON のオブジェクトとして読めない中身・空は控えない (まともな控えを押し出さないように)
    @Test
    fun refusesUnreadableData() {
        val s = store()
        assertNull(s.take(REASON_AUTO, ""))
        assertNull(s.take(REASON_AUTO, "{\"readLater\":[{\"key\""))
        assertNull(s.take(REASON_AUTO, "[1,2]"))
        assertTrue(s.list().isEmpty())
    }

    // 大きく減ったときの控えは、24 時間の中では続けて取らない (最初の = 減る前の控えを残す)。読み込みの前は、続けても毎回取る (2 回目の前の内容も戻せると知らせているため)
    @Test
    fun quietReasonsAreNotRepeatedWithinADay() {
        val s = store()
        assertNotNull(s.take(REASON_SHRINK, data(100)))
        t += 60_000
        assertNull(s.take(REASON_SHRINK, data(40)))
        assertNotNull(s.take(REASON_IMPORT, data(40))) // 理由が違えば取る
        t += 60_000
        assertNotNull(s.take(REASON_IMPORT, data(41)))
        assertNotNull(s.take(REASON_UPDATE, data(40))) // 更新の前は続けても取る
        assertNotNull(s.take(REASON_UPDATE, data(40)))
        t += DAY_MS
        assertNotNull(s.take(REASON_SHRINK, data(15)))
        assertEquals(listOf(100, 15), s.list().filter { it.reason == REASON_SHRINK }.map { it.list }.sortedDescending())
    }

    // 自動の控え: 新しい 3 つと、7 日の中の日ごとに最新の 1 つを残し、それより古い物は消す
    @Test
    fun keepsRecentAutosAndOnePerDay() {
        val s = store()
        repeat(10) { day ->
            repeat(3) { k -> // 1 日に 3 回
                t = start + day * DAY_MS + k * 3_600_000L
                s.take(REASON_AUTO, data(day))
            }
        }
        val kept = s.list()
        val now = t
        // 最新の 3 つ (いちばん新しい日の 3 回) + 7 日の中の、ほかの日 (6 日) の最新
        assertEquals(3 + 6, kept.size)
        assertTrue(kept.all { now - it.at < SnapshotStore.AUTO_DAYS * DAY_MS })
        assertEquals(kept.size, kept.map { it.at }.toSet().size)
    }

    // ほかの理由: 理由ごとに新しい 2 つと、いちばん作品の多い物を残す。30 日より古い物は消す
    @Test
    fun keepsLargestEventSnapshotDuringABurst() {
        val now = start + 40 * DAY_MS
        fun snap(at: Long, reason: String, list: Int) = SnapshotStore.Snap(File(dir, SnapshotStore.nameOf(at, reason, SnapshotStore.Counts(list, 0, 0))), at, reason, list, 0, 0)
        val big = snap(now - 5 * DAY_MS, REASON_SHRINK, 100)
        val mid = snap(now - 3 * DAY_MS, REASON_SHRINK, 40)
        val small = snap(now - 2 * DAY_MS, REASON_SHRINK, 15)
        val tiny = snap(now - 1 * DAY_MS, REASON_SHRINK, 5)
        val old = snap(now - 35 * DAY_MS, REASON_RESTORE, 500)
        val auto = snap(now - 1_000, REASON_AUTO, 5)
        val kept = SnapshotStore.keep(listOf(big, mid, small, tiny, old, auto), now) { Math.floorDiv(it, DAY_MS) }
        assertEquals(setOf(auto, tiny, small, big), kept)
    }

    // いちばん新しい控えは、古くても必ず残す (長く開かなかったあとでも、戻せる物が 1 つ残るように)
    @Test
    fun alwaysKeepsTheNewestSnapshot() {
        val now = start + 100 * DAY_MS
        val f = File(dir, SnapshotStore.nameOf(start, REASON_UPDATE, SnapshotStore.Counts(1, 0, 0)))
        val only = SnapshotStore.Snap(f, start, REASON_UPDATE, 1, 0, 0)
        assertEquals(setOf(only), SnapshotStore.keep(listOf(only), now))
    }

    // 端末の時計が過去に戻っても (電池切れで時計がずれた起動など)、それまでの控えは消さない。新しく取った控えは残せる分だけ
    @Test
    fun clockGoingBackDoesNotDeleteEarlierSnapshots() {
        val s = store()
        repeat(4) { day ->
            t = start + day * DAY_MS
            s.take(REASON_AUTO, data(10 + day))
        }
        s.take(REASON_SHRINK, data(50))
        val before = s.list().map { it.name }.toSet()
        t = start - 3_000L * DAY_MS // 8 年ほど前
        repeat(5) { k ->
            t += 60_000L
            assertNotNull(s.take(REASON_AUTO, data(k)))
        }
        val names = s.list().map { it.name }.toSet()
        assertTrue(names.containsAll(before))
    }

    // 控えの数は上限まで (新しい順に残す)
    @Test
    fun capsTheNumberOfSnapshots() {
        val reasons = (1..30).map { "r${('a' + it % 26)}${('a' + it / 26)}" } // 30 種類の理由 (それぞれ 1 つ)
        val all = reasons.mapIndexed { i, r ->
            val at = start + i * 1_000L
            SnapshotStore.Snap(File(dir, SnapshotStore.nameOf(at, r, SnapshotStore.Counts(1, 0, 0))), at, r, 1, 0, 0)
        }
        val kept = SnapshotStore.keep(all, start + 60_000L)
        assertEquals(SnapshotStore.MAX_FILES, kept.size)
        assertTrue(kept.containsAll(all.takeLast(SnapshotStore.MAX_FILES)))
    }

    // 読める控えのうち、いちばん新しい物を返す (壊れた控えは飛ばす)。after (すべて削除した時刻) より古い控えは使わない
    @Test
    fun newestReadableSkipsBrokenSnapshotsAndHonoursAfter() {
        val s = store()
        val good = s.take(REASON_AUTO, data(4))!!
        t += 60_000
        val broken = s.take(REASON_UPDATE, data(9))!!
        broken.file.writeBytes(byteArrayOf(0x1f, 0x8b.toByte(), 1, 2, 3)) // 中身が壊れた
        val (snap, text) = s.newestReadable()!!
        assertEquals(good, snap)
        assertEquals(data(4), text)
        assertNull(s.newestReadable(after = good.at))
    }

    // 書きかけの一時ファイルは、一覧を作るときに消える。控えの名前でないファイルは数えない
    @Test
    fun sweepsLeftoverTempFiles() {
        val s = store()
        s.take(REASON_AUTO, data(1))
        val leftover = File(dir, "123-auto-1-0-0.json.gz.tmp").also { it.writeText("x") }
        File(dir, "notes.txt").writeText("x")
        assertEquals(1, s.list().size)
        assertFalse(leftover.exists())
    }

    // 読めなかった保存データの写しは、新しい 2 つだけ残し、同じ中身は重ねて書かない
    @Test
    fun keepsTwoUnreadableCopies() {
        val s = store()
        s.keepUnreadable("{broken-1")
        t += 1
        s.keepUnreadable("{broken-1")
        assertEquals(1, s.unreadableFiles().size)
        t += 1; s.keepUnreadable("{broken-2")
        t += 1; s.keepUnreadable("{broken-3")
        assertEquals(listOf("{broken-3", "{broken-2"), s.unreadableFiles().map { it.readText() })
        assertTrue(s.list().isEmpty()) // 写しは控えの一覧に出ない
    }

    // すべて削除: 控えも写しも消える
    @Test
    fun clearRemovesEverything() {
        val s = store()
        s.take(REASON_AUTO, data(1))
        s.keepUnreadable("{x")
        s.clear()
        assertTrue(s.list().isEmpty())
        assertTrue(s.unreadableFiles().isEmpty())
    }

    // 消えたデータを自動で戻すときは、今の状態を写した控え (定期作成・更新の前) を、変える前の控え (戻す前など) より先に使う
    @Test
    fun recoveryPrefersCurrentStateSnapshots() {
        val s = store()
        s.take(REASON_AUTO, data(53))
        t += 60_000
        s.take(REASON_SHRINK, data(53))
        t += 60_000
        s.take(REASON_RESTORE, data(10)) // 戻す前 (10 件) → このあと 53 件に戻した
        assertEquals(REASON_AUTO, s.newestReadable()!!.first.reason)
        assertEquals(data(53), s.newestReadable()!!.second)
        // 今の状態の控えが無ければ、変える前の控えの新しい順
        val only = SnapshotStore(File(tmp.root, "other"), { t }, { Math.floorDiv(it, DAY_MS) })
        only.take(REASON_IMPORT, data(3))
        t += 1
        only.take(REASON_RESTORE, data(4))
        assertEquals(REASON_RESTORE, only.newestReadable()!!.first.reason)
    }

    // 定期作成のあとに変える前の控えが取られたら、間隔を待たずに定期作成を取り直す (変えたあとの今の状態を残す)
    @Test
    fun detectsChangesSinceTheLastAutoSnapshot() {
        val s = store()
        assertTrue(s.changedSinceLast(REASON_AUTO)) // まだ 1 つも無い
        s.take(REASON_AUTO, data(5))
        assertFalse(s.changedSinceLast(REASON_AUTO))
        t += 1_000
        s.take(REASON_UPDATE, data(5))
        assertFalse(s.changedSinceLast(REASON_AUTO)) // 更新の前は今の状態なので、取り直さない
        t += 1_000
        s.take(REASON_RESTORE, data(5))
        assertTrue(s.changedSinceLast(REASON_AUTO))
    }

    // 「すべての復元ポイントを削除」は控えだけを消し、読めなかった保存データの写しは残す
    @Test
    fun clearSnapshotsKeepsUnreadableCopies() {
        val s = store()
        s.take(REASON_AUTO, data(1))
        s.keepUnreadable("{x")
        s.clearSnapshots()
        assertTrue(s.list().isEmpty())
        assertEquals(1, s.unreadableFiles().size)
    }

    // 作品の数の目安 ("key": の数) は、解析せずに数える。JSON.stringify・org.json のどちらの書き方でも同じ数
    @Test
    fun countsWorkKeysWithoutParsing() {
        assertEquals(3 + 2 + 7, SnapshotStore.keyCount(data(3, 2, 7)))
        assertEquals(0, SnapshotStore.keyCount(""))
        assertEquals(2, SnapshotStore.keyCount("""{"readLater":[{"key":"a"},{"key":"b","keys":[]}]}"""))
        // 小さいリストを全部消すときも、下調べを通る (5 件 → 0 件は 5 減る)
        assertTrue(SnapshotStore.keyCount(data(5)) - SnapshotStore.keyCount(data(0)) >= SnapshotStore.SHRINK_MIN_DROP)
    }

    // 大きく減った = 5 件以上あったものが半分以下になった (リスト・お気に入り・履歴のどれか)
    @Test
    fun detectsLargeRemovals() {
        fun c(l: Int, f: Int = 0, h: Int = 0) = SnapshotStore.Counts(l, f, h)
        assertTrue(SnapshotStore.shrunk(c(10), c(5)))
        assertTrue(SnapshotStore.shrunk(c(5), c(0)))
        assertTrue(SnapshotStore.shrunk(c(0, 0, 300), c(0, 0, 0)))
        assertFalse(SnapshotStore.shrunk(c(10), c(6)))
        assertFalse(SnapshotStore.shrunk(c(4), c(0))) // 少ないときは数えない
        assertFalse(SnapshotStore.shrunk(c(10), c(20)))
    }
}
