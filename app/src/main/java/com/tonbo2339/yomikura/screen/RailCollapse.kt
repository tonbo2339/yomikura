package com.tonbo2339.yomikura

import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import kotlin.math.max
import kotlin.math.min

/**
 * 左右のタブバーを、名前の出る広い形と、色の点だけの細い形で切り替える (DesignBookmark の Sidebar collapse を参考に作り直したもの)。
 * バネの値は元と同じ: 幅 260/24・矢印の向き 300/22・名前の透け 300/26。名前は、開くときは上から順に (0.06 秒 + 0.04 秒ずつ遅れて)、畳むときは一斉に消える。
 * 幅の反映は [onWidth] (px) に任せる。畳んだかどうかの保存は [save]。ここは動きの計算だけで、バーの作りには触れない。
 */
class RailCollapse(
    private val dp: Float,
    private val reduced: Boolean,
    private val onWidth: (Float) -> Unit,
    private val save: (Boolean) -> Unit,
) {
    /** 1 = 広い、0 = 細い (跳ね返りで、少し外へはみ出す) */
    private val w = Spring(1f, 260f, 24f, reduced)
    private val r = Spring(0f, 300f, 22f, reduced)
    private class Label(val view: TextView, val dot: View?, val s: Spring)
    private var labels = listOf<Label>()
    private var arrow: View? = null
    private var side = 1f // 左のバーは 1、右のバーは -1 (名前が動く向き・矢印の向きが逆になる)
    private val handler = Handler(Looper.getMainLooper()) // 自分専用 (removeCallbacksAndMessages(null) でまとめて取り消すので、MainThread.handler を使わない)
    private val loop = SpringLoop(
        frame = { dt -> w.step(dt); r.step(dt); labels.forEach { it.s.step(dt) } },
        render = { paint() },
        done = { w.settled && r.settled && labels.all { it.s.settled } },
    )

    var collapsed = false
        private set

    /** 幅 (px)。frac = 1 で広い・0 で細い */
    fun widthPx(frac: Float): Float = (COLLAPSED_DP + (FULL_DP - COLLAPSED_DP) * frac) * dp

    /** バーを作り直したとき: 新しい矢印と、タブ (名前・点を持つ View) を受け取り、保存された状態へすぐ合わせる (動かさない) */
    fun attach(arrowView: View, tabs: List<View>, leftSide: Boolean, isCollapsed: Boolean) {
        handler.removeCallbacksAndMessages(null)
        arrow = arrowView
        side = if (leftSide) 1f else -1f
        collapsed = isCollapsed
        labels = tabs.mapNotNull { t ->
            val tv = t.findViewWithTag<View>(SiteTabs.RAIL_LABEL_TAG) as? TextView ?: return@mapNotNull null
            Label(tv, t.findViewWithTag(SiteTabs.RAIL_DOT_TAG), Spring(if (isCollapsed) 0f else 1f, 300f, 26f, reduced))
        }
        val f = if (isCollapsed) 0f else 1f
        w.x = f; w.t = f; w.v = 0f
        r.x = 1f - f; r.t = 1f - f; r.v = 0f
        labels.forEach { it.s.t = it.s.x; it.s.v = 0f }
        paint()
    }

    /** 畳む / 広げる (押したとき)。状態を保存して、バネで動かす */
    fun toggle() {
        collapsed = !collapsed
        save(collapsed)
        handler.removeCallbacksAndMessages(null)
        w.t = if (collapsed) 0f else 1f
        r.t = if (collapsed) 1f else 0f
        labels.forEachIndexed { i, l ->
            if (collapsed) l.s.t = 0f
            else handler.postDelayed({ if (!collapsed) { l.s.t = 1f; loop.start() } }, (60 + i * 40).toLong())
        }
        loop.start()
    }

    /** いまの動きの値を、バーの幅・矢印の向き・名前と点の見た目に反映する */
    private fun paint() {
        onWidth(widthPx(w.x))
        arrow?.rotation = 180f * r.x + if (side > 0) 0f else 180f
        val dotScale = 1f + .6f * (1f - min(1f, max(0f, w.x))) // 畳むと、名前の代わりに色の点を少し大きくする
        labels.forEach { l ->
            val o = min(1f, max(0f, l.s.x))
            l.view.alpha = o
            l.view.translationX = (1f - o) * -10f * dp * side
            // 見えなくなった名前は場所も取らない (点だけのタブになる)。開き始めたら戻す
            l.view.visibility = if (o <= .001f && l.s.t == 0f) View.GONE else View.VISIBLE
            l.dot?.let { it.scaleX = dotScale; it.scaleY = dotScale }
        }
    }

    companion object {
        const val FULL_DP = 76f      // 広い形の幅 (TopBar の railPx の初めの値もこれ)
        const val COLLAPSED_DP = 52f // 細い形の幅 (ボタン 44dp が入る)
    }
}
