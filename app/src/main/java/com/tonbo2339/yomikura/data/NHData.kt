package com.tonbo2339.yomikura

import android.content.Context
import org.json.JSONObject
import java.util.UUID

/**
 * 保存データ (SharedPreferences の 1 つの JSON) の書き込み口。アプリの画面・画面外の巡回 (Collector)・Kotlin のどこから書くときも、ここを通す。
 *
 * 書き込むたびに版 (version) を 1 つ進める。JS の NH.update は「読んだときの版のままなら書く (setIf)、変わっていたら読み直してやり直す」
 * ので、画面の WebView と巡回の WebView が同時に書いても、片方の書き込みが消えない。
 *
 * token: JS の窓口 (NHStore / NHOffline) に添える合言葉。ページ本体 (メインフレーム) にだけ渡すので、
 * ページに埋め込まれた広告などの iframe は、窓口が見えても保存データを読み書きできない。プロセスごとに作り直す。
 */
object NHData {
    const val KEY = "data"
    /** 以前のバージョンが、読めなかった保存データの写しを置いていた項目 (いまは控えのフォルダーに置く。最初に使うときに移す) */
    private const val KEY_UNREADABLE_OLD = "data_unreadable"
    private const val TAG = "Yomikura.data"
    /** 起動して最初の点検が、これより長くかかったら診断情報に残す */
    private const val SLOW_CHECK_MS = 100L
    val token: String = UUID.randomUUID().toString()
    private val lock = Any()
    @Volatile var version = 0L
        private set
    /** 版を教えないときの値 (本物の版にはならないので、この値での書き込み setIf は必ず断られる) */
    const val NO_VERSION = -1L
    /** 起動して最初に使うときの点検 (ensureChecked) を済ませたか。点検が終わってから立てる (途中で立てると、ほかのスレッドが戻す前の空を読んでしまう) */
    @Volatile private var checked = false
    /** 点検の途中か (lock を持つスレッドだけが見る。点検の中から読み書きが呼ばれても、点検をやり直さないため) */
    private var checking = false

    /** 保存データを入れた SharedPreferences */
    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(Edition.PREFS_NAME, Context.MODE_PRIVATE)

    /** 保存データの生の文字列 (JSON)。無ければ空 */
    fun get(ctx: Context): String {
        ensureChecked(ctx)
        return prefs(ctx).getString(KEY, "") ?: ""
    }

    /**
     * 起動して最初に使うとき (読み書きのどれでも) に 1 回だけ、保存データを点検する (DataSafety.onFirstUse):
     * 消えていた・読めないなら自動の控えから戻し、アプリを更新した最初の起動なら更新の前の中身を控える。
     * 点検の失敗は、読み書きを止めない (記録だけ)
     */
    private fun ensureChecked(ctx: Context) {
        if (checked) return
        synchronized(lock) {
            if (checked || checking) return
            checking = true
            val started = android.os.SystemClock.elapsedRealtime()
            try {
                DataSafety.warm(ctx) // 下の保存データの読み込み (大きいと数百 ms) と並べて、控えの設定ファイルを読み始める
                val p = prefs(ctx)
                p.getString(KEY_UNREADABLE_OLD, null)?.let { old ->
                    DataSafety.store(ctx).keepUnreadable(old)
                    p.edit().remove(KEY_UNREADABLE_OLD).apply()
                }
                val raw = p.getString(KEY, "").orEmpty()
                val loaded = android.os.SystemClock.elapsedRealtime() // ここまで = SharedPreferences のファイルの読み込み (点検が無くても要る)
                DataSafety.onFirstUse(ctx, raw)?.let { restored ->
                    p.edit().putString(KEY, restored).commit()
                    version++
                }
                // 起動のたびに主スレッドで通ることがあるので、かかった時間を残す (遅いときは診断情報にも)
                val now = android.os.SystemClock.elapsedRealtime()
                val msg = "data check ${now - loaded}ms (load ${loaded - started}ms, ${raw.length} chars, ${Thread.currentThread().name})"
                if (now - loaded >= SLOW_CHECK_MS) Diag.w(TAG, msg) else android.util.Log.i(TAG, msg)
            } catch (t: Throwable) {
                runCatching { Diag.e(TAG, "data check failed", t) }
            } finally {
                checking = false
                checked = true
            }
        }
    }

    /** 保存データを解析して返す (読むだけ。書き換えても保存されない) */
    fun obj(ctx: Context): JSONObject = get(ctx).toJsonOrEmpty()

    /**
     * apply() で書いたまま、まだファイルに書けていない分を書き終えるまで待つ (このあとすぐプロセスを止めるときに呼ぶ)。
     * 空の commit() は、先に頼んだ書き込みが終わってから返る。
     */
    fun flush(ctx: Context) {
        prefs(ctx).edit().commit()
    }

    /**
     * 書き込みの共通の処理 (lock の中から呼ぶ)。書く前に、いまの中身を守る:
     * 読めない形 (途中で切れているなど。全体を読むと重いので前後の { } だけ見る) なら写しを残し、
     * リスト・お気に入り・履歴が一度に大きく減るなら控えを取る (DataSafety.beforeWrite)。守りの失敗は、書き込みを止めない。版を 1 つ進める
     */
    private fun write(ctx: Context, json: String) {
        val p = prefs(ctx)
        val cur = p.getString(KEY, "").orEmpty()
        try {
            val t = cur.trim()
            if (t.isNotEmpty() && !(t.startsWith("{") && t.endsWith("}"))) {
                DataSafety.store(ctx).keepUnreadable(cur) // 読めないデータは JS からは空に見えるので、そのまま書くと全部が消えてしまうため
                Diag.w(TAG, "stored data unreadable; kept a copy")
            }
            DataSafety.beforeWrite(ctx, cur, json)
        } catch (t: Throwable) {
            runCatching { Diag.e(TAG, "guard before write failed", t) }
        }
        p.edit().putString(KEY, json).apply()
        version++
    }

    /**
     * 保存データ全体を書く。版を 1 つ進める。
     * 空は書かない (すべて消すのは [wipe] だけ。JS の窓口の不具合などで空が来ても、保存データと自動の控えを消さないように)
     */
    fun set(ctx: Context, json: String): Unit = synchronized(lock) {
        if (json.isEmpty()) { runCatching { Diag.w(TAG, "empty write refused") }; return }
        ensureChecked(ctx)
        write(ctx, json)
    }

    /** 版が expected のままなら書いて true。ほかが先に書いていたら書かずに false。 */
    fun setIf(ctx: Context, json: String, expected: Long): Boolean = synchronized(lock) {
        ensureChecked(ctx)
        if (version != expected) return false
        if (json.isEmpty()) return false // すべて消すのは wipe だけ (版付きの書き込みでは消さない)
        write(ctx, json)
        true
    }

    /** Kotlin から書き換える: 読み込み → fn → 書き込みを、ほかの書き込みと重ならないように行う。 */
    fun update(ctx: Context, fn: (JSONObject) -> Unit): Unit = synchronized(lock) {
        val raw = get(ctx)
        val o = if (raw.isBlank()) JSONObject() else try { JSONObject(raw) } catch (e: Exception) {
            // 読めない保存データには書かない (空のデータに足して書くと、全部が消えてしまう)。中身は写しに残す
            runCatching { DataSafety.store(ctx).keepUnreadable(raw) }
            runCatching { Diag.w(TAG, "stored data unreadable; update skipped") }
            return@synchronized
        }
        fn(o)
        write(ctx, o.toString())
    }

    /**
     * すべての保存データを消す (設定の「すべてのデータを削除」)。自動の控えも、先に消す
     * (先に保存データを消すと、控えを消す前に落ちたとき、次の起動で消したはずのデータが控えから戻ってしまうため)
     */
    fun wipe(ctx: Context): Unit = synchronized(lock) {
        ensureChecked(ctx)
        try { DataSafety.beforeWipe(ctx) } catch (t: Throwable) { runCatching { Diag.e(TAG, "wipe snapshots failed", t) } }
        prefs(ctx).edit().putString(KEY, "").commit()
        version++
    }

    /**
     * 初期値が違う旧版 (NSFW モードの初期値がオフだった版) から入れ替えた保存データを、成人向けが使えるまま引き継ぐ。
     * すでに設定 (settings) がある保存データで nsfw が未設定なら、nsfw = false (オフ) を書く。新規のデータ (settings が無い) は触らず、初期値のまま。
     * 一度だけ行う (nsfwMigrated)。変えたときは true。
     */
    fun migrateNsfwDefault(o: JSONObject): Boolean {
        if (o.optInt("nsfwMigrated") == 1) return false
        o.optJSONObject("settings")?.let { if (!it.has("nsfw")) it.put("nsfw", false) }
        o.put("nsfwMigrated", 1)
        return true
    }

    /** 保存データ (いまの全体) の設定 (settings)。無ければ空。読むだけ。 */
    fun settings(ctx: Context): JSONObject = settingsOf(obj(ctx))

    /** 保存データ data の設定 (settings)。無ければ空 (読むだけ。書き換えても保存されない)。 */
    fun settingsOf(data: JSONObject): JSONObject = data.optJSONObject("settings") ?: JSONObject()

    /** 保存データ data の設定 (settings)。無ければ作って data に入れる (NHData.update の中で書き換えるとき)。 */
    fun settingsForWrite(data: JSONObject): JSONObject = data.optJSONObject("settings") ?: JSONObject().also { data.put("settings", it) }

    /** NSFW モード (R18 のサイトへ一切アクセスしない) か。設定に無いときの既定は版で決まる (Edition.R18_OPT_IN)。JS の NH.nsfwOn と同じ */
    // 本物の true / false だけを読む (optBoolean は文字列の "false" も読むが、JS の NH.nsfwOn は読まない。読み方を揃える)
    fun nsfwOn(settings: JSONObject?): Boolean = (settings?.opt("nsfw") as? Boolean) ?: Edition.R18_OPT_IN

    /**
     * サイトのページに入れる JS の先頭に付ける、合言葉の受け渡し (core/base.js / early.js が読んで消す)。
     * 実行する文書の上で「最上位のフレーム・https・対応サイトのホスト」を確かめてから入れる ([siteOnly])。
     * 文書の開始時の JS (addDocumentStartJavaScript) は origin が合うすべてのフレーム (広告の iframe も) で動き、
     * onPageFinished の注入は遅れて届くと移った先の文書で動くため (セキュリティ監査 2026-12-13)
     */
    val tokenJs: String get() = siteOnly("window.__nhT=${JSONObject.quote(token)};")

    /** アプリ内ページ (https://yomikura.local/) に入れる合言葉。最上位のフレームのアプリ内ページだけで入れる (AppAssets.pageStream)。 */
    val appTokenJs: String get() =
        "if(window.top===window&&location.protocol===\"https:\"&&location.hostname===\"${TrustGate.APP_HOST}\")window.__nhT=${JSONObject.quote(token)};\n"

    /**
     * [assign] (window.〜 = 値 の文) を、対応サイトの https の最上位のフレームでだけ実行する JS。
     * ページの JS が細工できないものだけで確かめる: window.top・location (どちらも差し替えられない) と、=== と、文字列の添字・length。
     * 文字列・配列のメソッドや正規表現は、ページがプロトタイプを差し替えて確かめをすり抜けられるので使わない。値は関数の中にだけあり、ページからは見えない
     */
    fun siteOnly(assign: String): String =
        "(function(){var h=location.hostname,t=function(s){var n=h.length-s.length,i=0;if(n<1)return false;" +
            "for(;i<s.length;i++)if(h[n+i]!==s[i])return false;return true};" +
            "if(window.top===window&&location.protocol===\"https:\"&&(${SiteUrls.hostCheckJs("h", "t")}))$assign})();\n"
}
