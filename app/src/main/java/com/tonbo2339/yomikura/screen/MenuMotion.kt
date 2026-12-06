package com.tonbo2339.yomikura

/**
 * メニュー ([MainMenu]) の動きの計算。アプリ内ページの選択メニュー (web/spring-dropdown.js) と同じ動き・同じバネの値:
 * 高さ 300/23・メニューの透け 400/34・行 300/24・ハイライトの縁 620/36 (残る側 200/20)・ハイライトの透け 400/32。
 * 行は上から順に遅れて落ちてきて (0.05 秒 + 0.045 秒ずつ)、閉じるときは下から順にしまう (0.02 秒ずつ)。待ち時間は、この中の時計 ([step] で進める) で数える。
 * reduced (端末のアニメーションの倍率が 0) のときは、跳ねさせず、行を遅らせず、落とさない。
 * Android の部品に触らない (単体テストで動かせる)。長さの単位は呼ぶ側が決める (ハイライトの位置は px、[rowShift] は dp)。
 */
class MenuMotion(val rowCount: Int, private val reduced: Boolean) {
    /** 開いた高さの割合 (0 = 閉じている、1 = 全部。跳ね返りで少し超える) */
    val height = Spring(0f, 300f, 23f, reduced)
    /** メニュー全体の濃さ */
    val opacity = Spring(0f, 400f, 34f, reduced)
    /** 行ごとの登場 (0 → 1) */
    val rows = List(rowCount) { Spring(0f, 300f, 24f, reduced) }
    /** ハイライトの上下の縁と濃さ */
    val hlTop = Spring(0f, 620f, 36f, reduced)
    val hlBottom = Spring(0f, 620f, 36f, reduced)
    val hlOpacity = Spring(0f, 400f, 32f, reduced)

    var isOpen = false
        private set
    /** ハイライトが乗っている行 (-1 = どれでもない) */
    var hovered = -1
        private set

    private var clock = 0f
    /** 行ごとの予定: due = 動かし始める時刻 (時計の秒)、pending = まだ待っているか、goal = そのときの行き先 */
    private val due = FloatArray(rowCount)
    private val pending = BooleanArray(rowCount)
    private var goal = 0f

    /** 開く: 高さと濃さを動かし、行は上から順に落とす */
    fun open() {
        isOpen = true
        height.t = 1f
        opacity.t = 1f
        schedule(1f) { openDelay(it, reduced) }
    }

    /** 閉じる: 高さと濃さを戻し、行は下から順にしまう。ハイライトも消す */
    fun close() {
        isOpen = false
        height.t = 0f
        opacity.t = 0f
        unhover()
        schedule(0f) { closeDelay(it, rowCount, reduced) }
    }

    /** 前の予定を捨てて、行ごとの待ち時間を決め直す */
    private fun schedule(to: Float, delay: (Int) -> Float) {
        clock = 0f
        goal = to
        for (i in 0 until rowCount) { due[i] = delay(i); pending[i] = true }
    }

    /** dt 秒ぶん進める: 時計を進め、時刻の来た行を動かし始め、バネを全部進める */
    fun step(dt: Float) {
        clock += dt
        for (i in 0 until rowCount) if (pending[i] && due[i] <= clock) { pending[i] = false; rows[i].t = goal }
        height.step(dt); opacity.step(dt)
        hlTop.step(dt); hlBottom.step(dt); hlOpacity.step(dt)
        rows.forEach { it.step(dt) }
    }

    /**
     * ハイライトを i 番目の行 (上端 top・下端 bottom) へ動かす。どの行にも乗っていなかったときは、滑らせずにそこへ置く。
     * 行の間を動くときは、進む側の縁を硬く、残る側の縁をやわらかくして、ハイライトが伸びてから縮むようにする。
     */
    fun hover(i: Int, top: Float, bottom: Float) {
        if (i == hovered) return
        if (hovered < 0) {
            hlTop.snap(top); hlBottom.snap(bottom)
        } else {
            val down = i > hovered
            (if (down) hlBottom else hlTop).tune(620f, 36f)
            (if (down) hlTop else hlBottom).tune(200f, 20f)
            hlTop.t = top; hlBottom.t = bottom
        }
        hovered = i
        hlOpacity.t = 1f
    }

    /** ハイライトを消す (指が行から外れた・離した) */
    fun unhover() {
        hovered = -1
        hlOpacity.t = 0f
    }

    /** 動きが全部終わったか (待っている行が無く、どのバネも止まった) */
    val settled: Boolean
        get() = pending.none { it } && height.settled && opacity.settled &&
            hlTop.settled && hlBottom.settled && hlOpacity.settled && rows.all { it.settled }

    /** 閉じる動きで、もう見えなくなったか (窓を閉じてよい) */
    val gone: Boolean get() = !isOpen && opacity.x <= GONE

    /** 見せる高さの割合 (0〜1。跳ね返りの行き過ぎは切る) */
    fun reveal(): Float = height.x.coerceIn(0f, 1f)

    /** 横の伸び (閉じているとき 0.92、開くと 1。跳ね返りで少しだけ超える) */
    fun scaleX(): Float = 0.92f + 0.08f * height.x.coerceIn(0f, 1.06f)

    fun alpha(): Float = opacity.x.coerceIn(0f, 1f)

    fun rowAlpha(i: Int): Float = rows[i].x.coerceIn(0f, 1f)

    /** 行を上へずらす量 (dp。0 で定位置。落ちてきて、少し行き過ぎて戻る) */
    fun rowShift(i: Int): Float = if (reduced) 0f else (rows[i].x - 1f) * RISE_DP

    fun highlightAlpha(): Float = hlOpacity.x.coerceIn(0f, 1f) * alpha()

    /**
     * ハイライトの上下の端。lo = 最初の行の上端、hi = 最後の行の下端、minHeight = 高さの下限。
     * 縁が行き過ぎても、最初の行の上・最後の行の下へは出さず、つぶれもしない。
     */
    fun highlight(lo: Float, hi: Float, minHeight: Float): Pair<Float, Float> {
        val top = minOf(hlTop.x, hlBottom.x - minHeight).coerceIn(lo, maxOf(lo, hi - minHeight))
        val bottom = hlBottom.x.coerceIn(top + minHeight, maxOf(top + minHeight, hi))
        return top to bottom
    }

    companion object {
        /** 行が落ちてくる距離 (dp) */
        const val RISE_DP = 14f
        /** 閉じるとき、ここまで薄くなったら見えないものとする */
        const val GONE = 0.01f

        /** 開くとき、i 番目の行が動き始めるまでの秒数 (上から順に) */
        fun openDelay(i: Int, reduced: Boolean = false): Float = if (reduced) 0f else 0.05f + i * 0.045f

        /** 閉じるとき、n 行のうち i 番目の行が動き始めるまでの秒数 (下から順に) */
        fun closeDelay(i: Int, n: Int, reduced: Boolean = false): Float = if (reduced) 0f else (n - 1 - i) * 0.02f
    }
}
