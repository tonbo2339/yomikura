package com.tonbo2339.yomikura

import android.content.Context
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

/**
 * 保存データ (NHData) を失わないための守り。控えの置き場 ([SnapshotStore]) を、いつ・どう使うかを決める。
 *
 * - 起動して最初に保存データを使うとき ([onFirstUse]。NHData が 1 回だけ呼ぶ): 保存データが消えていた・読めないなら、
 *   いちばん新しい控え (今の状態を写した定期作成・更新の前を優先。SnapshotStore.recoveryOrder) から戻す。アプリを更新した最初の起動なら、更新の前の中身を控える。
 *   SharedPreferences は、ファイルが読めないと何も言わずに空として扱い、次の書き込みで上書きしてしまうため
 *   (読めない中身を守る NH.unreadable は、項目ごと無くなったときには働かない)
 * - 書き込みの前 ([beforeWrite]): リスト・お気に入り・履歴が一度に大きく減るなら、減る前の中身を控える (不具合・巡回の誤りで消えても戻せるように)
 * - アプリが裏に回ったとき・裏の確認のあと ([autoSoon]): AUTO_EVERY_MS に 1 回まで控える
 * - すべてのデータを削除するとき ([beforeWipe]): 控えも消し、消した時刻を残す (消したはずのデータを、控えから戻さないように)
 *
 * 控えの処理の失敗は、保存データの読み書きを止めない (呼び出し側の NHData が捕まえる)。
 * 消した時刻・戻したことのお知らせ・前回のバージョンは、保存データとは別のファイル (PREFS) に置く (保存データのファイルが壊れても残るように)。
 */
object DataSafety {
    private const val PREFS = "data_safety"
    private const val KEY_WIPED_AT = "wipedAt"
    private const val KEY_VERSION = "versionCode"
    private const val KEY_RECOVERED_FROM = "recoveredFrom"
    private const val KEY_RECOVERED_UNREADABLE = "recoveredUnreadable"
    /** 保存データを古い中身で置き換えた時刻 (読み込み・控えから戻す・起動のときの自動の復元)。版ごとの連携が、置き換えのあとの扱いを変えるのに使う */
    private const val KEY_REPLACED_AT = "replacedAt"
    /** 自動の控えの間隔 */
    const val AUTO_EVERY_MS = 30 * 60_000L
    private const val TAG = "Yomikura.safety"

    @Volatile private var storeRef: SnapshotStore? = null
    /** すべてのデータを削除した回数 (このプロセスの中)。自動の控えを書く途中で削除されたら、書いた控えを消すため */
    private val wipeGen = AtomicInteger()

    /** 控えの置き場 (プロセスの中で 1 つ) */
    fun store(ctx: Context): SnapshotStore = storeRef ?: synchronized(this) {
        storeRef ?: SnapshotStore(File(ctx.applicationContext.filesDir, "snapshots")).also { storeRef = it }
    }

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * 起動して最初に保存データ raw を使うとき (NHData の lock の中で 1 回だけ)。控えから戻すなら、戻す中身を返す (戻さないなら null)。
     * 戻すのは、消えていた (空) か、JSON として読めない (JSONException) ときだけ。ほかの失敗 (メモリ不足など) では戻さない (まともなデータを上書きしないように)。
     * 空でも、すべてのデータを削除したあとの控え (消した時刻より前) からは戻さない
     */
    fun onFirstUse(ctx: Context, raw: String): String? {
        val st = store(ctx)
        val p = prefs(ctx)
        val readable = raw.isNotEmpty() && try { JSONObject(raw); true } catch (e: JSONException) { false }
        var restored: String? = null
        if (!readable) {
            if (raw.isNotEmpty()) st.keepUnreadable(raw)
            st.newestReadable(after = p.getLong(KEY_WIPED_AT, 0L))?.let { (snap, text) ->
                restored = text
                p.edit().putLong(KEY_RECOVERED_FROM, snap.at).putBoolean(KEY_RECOVERED_UNREADABLE, raw.isNotEmpty()).putLong(KEY_REPLACED_AT, System.currentTimeMillis()).commit()
                Diag.w(TAG, "data ${if (raw.isEmpty()) "missing" else "unreadable"}; restored ${snap.name}")
            }
        }
        // アプリを更新した最初の起動 (この仕組みが入った最初の起動も): 更新の前の中身を控える (新しいバージョンの移し替え・不具合で壊れても戻せるように)
        if (p.getInt(KEY_VERSION, -1) != BuildConfig.VERSION_CODE) {
            if (readable) st.take(SnapshotStore.REASON_UPDATE, raw)
            p.edit().putInt(KEY_VERSION, BuildConfig.VERSION_CODE).apply()
        }
        return restored
    }

    /** 保存データを cur から next に書き換える前 (NHData の lock の中)。リスト・お気に入り・履歴が一度に大きく減るなら、cur を控える */
    fun beforeWrite(ctx: Context, cur: String, next: String) {
        // 読む位置の保存などで数秒ごとに書くので、ふだんは解析しない: 作品の数 ("key": の数) が大きく減ったと見込めるときだけ数える。
        // 今の中身は、ふつう前の書き込みの next と同じ文字列 (同じオブジェクト) なので、前に数えた数を使う (大きなデータで、書くたびに 2 回数えないように)
        if (next.isEmpty()) return
        val curKeys = if (cur === lastNext) lastNextKeys else SnapshotStore.keyCount(cur)
        val nextKeys = SnapshotStore.keyCount(next)
        lastNext = next
        lastNextKeys = nextKeys
        if (curKeys - nextKeys < SnapshotStore.SHRINK_MIN_DROP) return
        val before = countsOf(cur) ?: return
        val after = countsOf(next) ?: return
        if (!SnapshotStore.shrunk(before, after)) return
        store(ctx).take(SnapshotStore.REASON_SHRINK, cur)?.let { Diag.w(TAG, "large removal; kept ${it.name}") }
    }
    /** 前の書き込みの中身と、その作品の数 (beforeWrite だけが、NHData の lock の中で使う。中身は保存データと同じオブジェクトなので、余分なメモリは使わない) */
    private var lastNext: String? = null
    private var lastNextKeys = 0

    /** 控えの設定ファイルの読み込みを、先に始めておく (起動の最初の点検で、保存データの読み込みと並べて読むため) */
    fun warm(ctx: Context) {
        prefs(ctx)
    }

    /** すべてのデータを削除する前 (NHData の lock の中): 消した時刻を先に残し (commit)、控えを消す */
    fun beforeWipe(ctx: Context) {
        wipeGen.incrementAndGet()
        prefs(ctx).edit().putLong(KEY_WIPED_AT, System.currentTimeMillis()).remove(KEY_RECOVERED_FROM).commit()
        store(ctx).clear()
    }

    /**
     * 自動の控え (定期作成) を、裏で取る。アプリが裏に回ったとき・裏の確認のあと。
     * 前の定期作成から AUTO_EVERY_MS たっているか、そのあとに変える前の控え (読み込み・戻す・大きく減る) が取られていれば
     * (大きく変わったので、変えたあとの今の状態を早めに残す。消えたデータを自動で戻すときは、今の状態の控えを優先するため)
     */
    fun autoSoon(ctx: Context) {
        val app = ctx.applicationContext
        // 画面を離れたときと裏の確認のあとが重なっても、同時には 1 つだけ (両方が「たった」と見て、同じ中身を 2 つ控えないように)
        if (!autoRunning.compareAndSet(false, true)) return
        try { startAuto(app) } catch (t: Throwable) { autoRunning.set(false) } // スレッドを作れなかったときも、次から取れるように
    }
    private val autoRunning = java.util.concurrent.atomic.AtomicBoolean(false)

    private fun startAuto(app: Context) {
        runBackground("Yomikura-snapshot") {
            try {
                val st = store(app)
                val since = System.currentTimeMillis() - st.lastAt(SnapshotStore.REASON_AUTO)
                if (since in 0 until AUTO_EVERY_MS && !st.changedSinceLast(SnapshotStore.REASON_AUTO)) return@runBackground
                val gen = wipeGen.get()
                val snap = st.take(SnapshotStore.REASON_AUTO, NHData.get(app)) ?: return@runBackground
                if (wipeGen.get() != gen) st.delete(snap) // 読んだあとに、すべてのデータが削除された: 消したはずの中身を残さない
            } finally {
                autoRunning.set(false)
            }
        }
    }

    // ---- 設定の画面から (StoreBridge。アプリ内ページだけ) ----

    /** 画面から取れる控えの理由 (読み込みの前・控えから戻す前) */
    val SCREEN_REASONS = setOf(SnapshotStore.REASON_IMPORT, SnapshotStore.REASON_RESTORE)

    /** 控えの一覧 (新しい順): [{name, at, reason, list, fav, hist}] */
    fun listJson(ctx: Context): String = JSONArray().apply {
        store(ctx).list().forEach { s ->
            put(JSONObject().put("name", s.name).put("at", s.at).put("reason", s.reason).put("list", s.list).put("fav", s.fav).put("hist", s.hist))
        }
    }.toString()

    /** 控え name の中身 (JSON)。無い・読めないなら空 */
    fun dataOf(ctx: Context, name: String): String {
        val st = store(ctx)
        return st.find(name)?.let { st.read(it) } ?: ""
    }

    /** いまの保存データを、理由 reason (SCREEN_REASONS) で控える。控えたら true */
    fun takeNow(ctx: Context, reason: String): Boolean {
        if (reason !in SCREEN_REASONS) return false
        // 読み込み・戻すの前: 控えが取れなくても置き換えは続くので、置き換えた時刻は先に残す
        if (reason == SnapshotStore.REASON_IMPORT || reason == SnapshotStore.REASON_RESTORE) prefs(ctx).edit().putLong(KEY_REPLACED_AT, System.currentTimeMillis()).commit()
        return store(ctx).take(reason, NHData.get(ctx)) != null
    }

    /** 保存データを古い中身で置き換えた (か、置き換えようとした) 最後の時刻 (無ければ 0) */
    fun replacedAt(ctx: Context): Long = prefs(ctx).getLong(KEY_REPLACED_AT, 0L)

    /** すべてのデータを削除した最後の時刻 (無ければ 0) */
    fun wipedAt(ctx: Context): Long = prefs(ctx).getLong(KEY_WIPED_AT, 0L)

    /** 控えを全部消す (設定の画面の「削除」。読めなかった保存データの写しは残す) */
    fun deleteAll(ctx: Context) = store(ctx).clearSnapshots()

    /**
     * 控えから戻したことのお知らせ (1 回だけ。出したら消す)。戻していなければ null。
     * 戻すのは裏のジョブが先のこともあるので、画面を開いたときに出す
     */
    fun takeRecoveredNotice(ctx: Context): String? {
        val p = prefs(ctx)
        val from = p.getLong(KEY_RECOVERED_FROM, 0L).takeIf { it > 0L } ?: return null
        val unreadable = p.getBoolean(KEY_RECOVERED_UNREADABLE, false)
        p.edit().remove(KEY_RECOVERED_FROM).remove(KEY_RECOVERED_UNREADABLE).apply()
        return recoveredNotice(from, unreadable)
    }

    /** お知らせの文 */
    fun recoveredNotice(from: Long, unreadable: Boolean): String {
        val c = java.util.Calendar.getInstance().apply { timeInMillis = from }
        // リストの「前回の確認 12/6 00:37」・設定の一覧 (snapshots.js) と同じ形。数字は端末の言語に関係なく 0〜9 で
        val time = String.format(
            java.util.Locale.ROOT, "%d/%d %02d:%02d",
            c.get(java.util.Calendar.MONTH) + 1, c.get(java.util.Calendar.DAY_OF_MONTH),
            c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE),
        )
        return (if (unreadable) "保存データを読み込めなかったため" else "保存データが見つからなかったため") +
            "、$time の復元ポイントから戻しました。それより後の変更は含まれていません。"
    }

    /** お知らせの見出し */
    const val RECOVERED_TITLE = "保存データを戻しました"

    /** 保存データの中の数 (JSON として読めなければ null) */
    private fun countsOf(raw: String): SnapshotStore.Counts? =
        try { SnapshotStore.countsOf(JSONObject(raw)) } catch (e: JSONException) { null }
}
