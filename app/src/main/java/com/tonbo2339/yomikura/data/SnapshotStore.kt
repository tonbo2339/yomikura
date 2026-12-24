package com.tonbo2339.yomikura

import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.TimeZone
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * 保存データ (NHData の JSON) の自動の控え。フォルダーに 1 つずつ gzip で置く (filesDir/snapshots。いつ・どこで取るかは DataSafety)。
 * Android に依存しない (単体テスト用)。同じフォルダーには、プロセスの中で 1 つだけ作る (DataSafety.store)。
 *
 * - ファイル名 = `<時刻>-<理由>-<リストの数>-<お気に入りの数>-<履歴の数>.json.gz` (一覧を出すのに中身を開かなくて済むように)
 * - 書くときは一時ファイルに書いて fsync してから名前を変える (書きかけで落ちても、前の控えが壊れない)。残った一時ファイルは一覧のときに消す
 * - 控えるのは、JSON のオブジェクトとして読める中身だけ (壊れた中身で、まともな控えを押し出さないように)
 * - 古い控えは [keep] の決まりで消す。新しい控えを書けたあとにだけ消す (書けなかったときに、控えが減らないように)
 * - 読めなかった保存データの写し (`unreadable-<時刻>.txt`) も、ここに置く ([keepUnreadable])
 */
class SnapshotStore(
    private val dir: File,
    private val now: () -> Long = System::currentTimeMillis,
    private val dayOf: (Long) -> Long = ::localDay,
) {
    /** 1 つの控え。list・fav・hist = 中のリスト・お気に入り・履歴の数 */
    data class Snap(val file: File, val at: Long, val reason: String, val list: Int, val fav: Int, val hist: Int) {
        /** 控えの名前 (窓口で控えを選ぶときに使う) */
        val name: String get() = file.name
        /** 大きさの目安 (リスト + お気に入り。同じ理由の控えのうち、どれを残すかに使う) */
        val works: Int get() = list + fav
    }

    /** 保存データの中の数 (リスト・お気に入り・履歴) */
    data class Counts(val list: Int, val fav: Int, val hist: Int)

    /** 控えの一覧 (新しい順)。書きかけの一時ファイルは消す */
    @Synchronized
    fun list(): List<Snap> {
        val files = dir.listFiles() ?: return emptyList()
        files.filter { it.name.endsWith(TMP) }.forEach { it.delete() }
        return files.mapNotNull { parse(it) }.sortedByDescending { it.at }
    }

    /** 理由 reason のいちばん新しい控えの時刻 (無ければ 0) */
    @Synchronized
    fun lastAt(reason: String): Long = list().firstOrNull { it.reason == reason }?.at ?: 0L

    /**
     * raw (保存データの JSON) を、理由 reason で控える。控えた物を返す。
     * 控えない (null): JSON のオブジェクトとして読めない・続けて取らない理由 ([QUIET]) で直前に取ってある・書けなかった
     */
    @Synchronized
    fun take(reason: String, raw: String): Snap? {
        val o = try { JSONObject(raw) } catch (e: JSONException) { return null }
        val existing = list()
        val t = now()
        if (quiet(reason, existing, t)) return null
        val c = countsOf(o)
        var at = t
        var f: File
        do { f = File(dir, nameOf(at, reason, c)); at++ } while (f.exists())
        try { writeAtomic(f, gzip(raw)) } catch (e: IOException) { return null }
        val snap = parse(f) ?: return null
        prune(existing + snap, t)
        return snap
    }

    /** 控えの中身 (JSON)。読めない・壊れているなら null */
    @Synchronized
    fun read(s: Snap): String? = try {
        val text = GZIPInputStream(s.file.inputStream()).use { it.readBytes() }.toString(Charsets.UTF_8)
        JSONObject(text)
        text
    } catch (e: IOException) {
        null
    } catch (e: JSONException) {
        null
    }

    /**
     * 消えたデータを自動で戻すときの控えと、その中身。時刻 after より新しい控えを [recoveryOrder] の順に試し、最初に読めた物
     * (今の状態を写した控えを先に。読めない控えは飛ばして次を見る)
     */
    @Synchronized
    fun newestReadable(after: Long = 0L): Pair<Snap, String>? {
        for (s in recoveryOrder(list())) {
            if (s.at <= after) continue
            read(s)?.let { return s to it }
        }
        return null
    }

    /** 理由 reason の控えのあと、ほかの理由 (変える前の控え) が取られたか。定期作成を、間隔を待たずに取り直すかに使う */
    @Synchronized
    fun changedSinceLast(reason: String): Boolean = changedSince(list(), reason)

    /** 名前 name の控え (無ければ null) */
    @Synchronized
    fun find(name: String): Snap? = list().firstOrNull { it.name == name }

    /** 控えを 1 つ消す */
    @Synchronized
    fun delete(s: Snap) { s.file.delete() }

    /** 控えと、読めなかった保存データの写しを、すべて消す (すべてのデータを削除するとき) */
    @Synchronized
    fun clear() {
        dir.listFiles()?.forEach { it.delete() }
    }

    /** 控えだけを消す (設定の「すべての復元ポイントを削除」。読めなかった保存データの写しは、取り出せるように残す) */
    @Synchronized
    fun clearSnapshots() {
        list().forEach { it.file.delete() }
    }

    /**
     * 読めなかった保存データ raw の写しを残す (あとで取り出せるように。中身は見ずにそのまま)。
     * 新しい UNREADABLE_KEEP 個だけ残す。いちばん新しい写しと同じ中身なら、書かない
     */
    @Synchronized
    fun keepUnreadable(raw: String) {
        if (raw.isEmpty()) return
        val bytes = raw.toByteArray(Charsets.UTF_8)
        val old = unreadableFiles()
        val newest = old.firstOrNull()
        if (newest != null && newest.length() == bytes.size.toLong() && runCatching { newest.readBytes().contentEquals(bytes) }.getOrDefault(false)) return
        try { writeAtomic(File(dir, "$UNREADABLE_PREFIX${now()}.txt"), bytes) } catch (e: IOException) { return }
        unreadableFiles().drop(UNREADABLE_KEEP).forEach { it.delete() }
    }

    /** 読めなかった保存データの写し (新しい順) */
    fun unreadableFiles(): List<File> =
        (dir.listFiles() ?: emptyArray()).filter { UNREADABLE.matches(it.name) }
            .sortedByDescending { UNREADABLE.find(it.name)!!.groupValues[1].toLong() }

    /** 決まり ([keep]) に入らない控えを消す */
    private fun prune(all: List<Snap>, t: Long) {
        val kept = keep(all, t, dayOf)
        all.filter { it !in kept }.forEach { it.file.delete() }
    }

    /** 一時ファイルに書いて fsync してから、名前を変える */
    private fun writeAtomic(dst: File, bytes: ByteArray) {
        if (!dir.isDirectory && !dir.mkdirs()) throw IOException("cannot create ${dir.name}")
        val tmp = File(dir, dst.name + TMP)
        try {
            FileOutputStream(tmp).use { it.write(bytes); it.fd.sync() }
            if (!tmp.renameTo(dst)) throw IOException("rename failed")
        } catch (e: IOException) {
            tmp.delete()
            throw e
        }
    }

    companion object {
        const val REASON_AUTO = "auto"       // アプリが裏に回ったとき・裏の確認のあと (DataSafety.AUTO_EVERY_MS に 1 回まで)
        const val REASON_UPDATE = "update"   // アプリを更新した最初の起動 (更新の前の中身)
        const val REASON_IMPORT = "import"   // バックアップを読み込む前
        const val REASON_SHRINK = "shrink"   // リスト・お気に入り・履歴が一度に大きく減る書き込みの前
        const val REASON_RESTORE = "restore" // 控えから戻す前

        const val DAY_MS = 86_400_000L
        /** いつでも残す、新しい自動の控えの数 */
        const val AUTO_RECENT = 3
        /** 自動の控えを 1 日 1 つずつ残す日数 */
        const val AUTO_DAYS = 7
        /** 自動のほかの控えを、理由ごとに残す新しい物の数 (ほかに、同じ理由でいちばん作品の多い物も残す) */
        const val EVENT_PER_REASON = 2
        /** 自動のほかの控えを残す日数 */
        const val EVENT_DAYS = 30
        /** 控えの数の上限 (新しい順に残す) */
        const val MAX_FILES = 24
        /**
         * 続けて取らない理由: 同じ理由の控えがこの時間の中にあれば、新しく取らない (続けて減っていくとき、最初の = まともな控えを押し出さないように)。
         * 読み込みの前 (import) は入れない: 1 日に 2 回読み込んだとき、2 回目の前の内容も戻せると知らせているため (古い方は「いちばん作品の多い物」で残る)
         */
        val QUIET = setOf(REASON_SHRINK)
        const val QUIET_MS = DAY_MS
        /** 読めなかった保存データの写しを残す数 */
        const val UNREADABLE_KEEP = 2

        private const val TMP = ".tmp"
        private const val UNREADABLE_PREFIX = "unreadable-"
        private val NAME = Regex("""^(\d+)-([a-z]+)-(\d+)-(\d+)-(\d+)\.json\.gz$""")
        private val UNREADABLE = Regex("""^unreadable-(\d+)\.txt$""")

        /** 控えのファイル名 */
        fun nameOf(at: Long, reason: String, c: Counts) = "$at-$reason-${c.list}-${c.fav}-${c.hist}.json.gz"

        /** ファイル名から控えを読み取る (控えの名前でなければ null) */
        fun parse(f: File): Snap? {
            val m = NAME.find(f.name) ?: return null
            val (at, reason, list, fav, hist) = m.destructured
            return Snap(f, at.toLongOrNull() ?: return null, reason, list.toIntOrNull() ?: 0, fav.toIntOrNull() ?: 0, hist.toIntOrNull() ?: 0)
        }

        /** 保存データの中の数 */
        fun countsOf(o: JSONObject) = Counts(
            o.optJSONArray("readLater")?.length() ?: 0,
            o.optJSONArray("favorites")?.length() ?: 0,
            o.optJSONArray("history")?.length() ?: 0,
        )

        /** before → after で、リスト・お気に入り・履歴のどれかが大きく減ったか (SHRINK_MIN 件以上あったものが、半分以下になった) */
        fun shrunk(before: Counts, after: Counts): Boolean {
            fun drop(b: Int, a: Int) = b >= SHRINK_MIN && a * 2 <= b
            return drop(before.list, after.list) || drop(before.fav, after.fav) || drop(before.hist, after.hist)
        }
        /** 大きく減ったとみなす、減る前の最少の数 */
        const val SHRINK_MIN = 5
        /** 大きく減ったとみなせる、最少の減った数 (SHRINK_MIN 件 → その半分以下) */
        const val SHRINK_MIN_DROP = SHRINK_MIN - SHRINK_MIN / 2

        /**
         * 保存データの中の作品の数の目安 (`"key":` の数。リスト・お気に入り・履歴・ブロックの作品が持つ)。解析せずに数える (書き込みのたびに使うので軽く)。
         * JS の JSON.stringify も org.json も、`"key":` の間に空白を入れない
         */
        fun keyCount(raw: String): Int {
            var n = 0
            var i = raw.indexOf(KEY_MARK)
            while (i >= 0) { n++; i = raw.indexOf(KEY_MARK, i + KEY_MARK.length) }
            return n
        }
        private const val KEY_MARK = "\"key\":"

        /**
         * その時点の今の状態を写した理由 (定期作成・更新の前)。ほかの理由 (読み込み・戻す・大きく減る) は「変える前」の状態で、
         * そのあと利用者が変えた (戻した・読み込んだ・消した) ので、消えたデータを自動で戻すときは後回しにする
         */
        val CURRENT_STATE = setOf(REASON_AUTO, REASON_UPDATE)

        /** 自動で戻すときに試す順 (今の状態の控えの新しい順 → ほかの控えの新しい順) */
        fun recoveryOrder(snaps: List<Snap>): List<Snap> {
            val sorted = snaps.sortedByDescending { it.at }
            return sorted.filter { it.reason in CURRENT_STATE } + sorted.filter { it.reason !in CURRENT_STATE }
        }

        /** 理由 reason のいちばん新しい控えのあとに、変える前の控え (CURRENT_STATE でない理由) があるか */
        fun changedSince(snaps: List<Snap>, reason: String): Boolean {
            val last = snaps.filter { it.reason == reason }.maxOfOrNull { it.at } ?: return true
            return snaps.any { it.reason !in CURRENT_STATE && it.at > last }
        }

        /** 理由 reason の控えを、いま (t) 取らないか (続けて取らない理由で、同じ理由の控えが QUIET_MS の中にある) */
        fun quiet(reason: String, existing: List<Snap>, t: Long): Boolean =
            reason in QUIET && existing.any { it.reason == reason && t - it.at in 0 until QUIET_MS }

        /**
         * 残す控え。
         * - 自動の控え: 新しい AUTO_RECENT 個と、AUTO_DAYS 日の中の、日ごとにいちばん新しい物
         * - ほかの理由: EVENT_DAYS 日の中の、理由ごとに新しい EVENT_PER_REASON 個と、いちばん作品の多い物 (減っていく途中の控えだけが残らないように)
         * - いちばん新しい控えは、古くても必ず残す (長く開かなかったあとでも、戻せる物が 1 つは残るように)
         * - 全部で MAX_FILES 個まで (新しい順)
         */
        fun keep(all: List<Snap>, t: Long, dayOf: (Long) -> Long = ::localDay): Set<Snap> {
            val sorted = all.sortedByDescending { it.at }
            val kept = LinkedHashSet<Snap>()
            sorted.firstOrNull()?.let { kept += it }
            val autos = sorted.filter { it.reason == REASON_AUTO }
            kept += autos.take(AUTO_RECENT)
            autos.filter { t - it.at < AUTO_DAYS * DAY_MS }.groupBy { dayOf(it.at) }.values.forEach { kept += it.first() }
            sorted.filter { it.reason != REASON_AUTO && t - it.at < EVENT_DAYS * DAY_MS }.groupBy { it.reason }.values.forEach { same ->
                kept += same.take(EVENT_PER_REASON)
                same.maxByOrNull { it.works }?.let { kept += it } // 同じ数なら新しい方 (並びが新しい順なので、最初に見つかった物)
            }
            return sorted.filter { it in kept }.take(MAX_FILES).toSet()
        }

        /** 端末の時間帯での日 (1970-01-01 からの日数) */
        fun localDay(at: Long): Long = Math.floorDiv(at + TimeZone.getDefault().getOffset(at), DAY_MS)

        /** 文字を gzip にする */
        private fun gzip(text: String): ByteArray {
            val out = ByteArrayOutputStream()
            GZIPOutputStream(out).use { it.write(text.toByteArray(Charsets.UTF_8)) }
            return out.toByteArray()
        }
    }
}
