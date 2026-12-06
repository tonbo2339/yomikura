package com.tonbo2339.yomikura

import android.view.Choreographer
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sqrt

/**
 * バネ 1 本 (DesignBookmark の motion.js と同じ式)。x = いまの値、t = 行き先、k = 硬さ、c = 減衰。
 * [reduced] のとき (端末のアニメーション倍率が 0) は、減衰を臨界 (2√k) にして、跳ねさせない。
 */
class Spring(var x: Float, private var k: Float, c: Float, private val reduced: Boolean = false) {
    var v = 0f
    var t = x
    private var c = if (reduced) critical(k) else c

    /** バネの硬さ (k) と減衰 (c) を変える。reduced のときは臨界減衰にする。 */
    fun tune(k: Float, c: Float) { this.k = k; this.c = if (reduced) critical(k) else c }
    /** dt 秒だけ進める (速度と位置を更新する) */
    fun step(dt: Float) { v += (-k * (x - t) - c * v) * dt; x += v * dt }
    /** 動かさずに、その値に置く (行き先もそこにして、止める) */
    fun snap(to: Float) { x = to; t = to; v = 0f }
    val settled get() = abs(x - t) < .002f && abs(v) < .002f

    companion object {
        /** 跳ねない減衰 (臨界減衰 = 2√k)。閉じるときなど、行き過ぎさせたくない動きに使う */
        fun critical(k: Float) = 2f * sqrt(k)
    }
}

/**
 * 画面の更新に合わせて [frame] (4 回に分けた経過時間) と [render] を呼ぶ 1 本のループ。[done] が true になったら止まる。
 * 動いている間に [start] をもう一度呼んでも、ループは 1 本のまま。主スレッドから使う。
 */
class SpringLoop(private val frame: (Float) -> Unit, private val render: () -> Unit, private val done: () -> Boolean) {
    private var running = false
    private var last = 0L
    private val cb = object : Choreographer.FrameCallback {
        /** 画面の 1 コマごとに、バネを 4 回に分けて進めて描く。止まったらループを終える。 */
        override fun doFrame(frameTimeNanos: Long) {
            val dt = if (last == 0L) 1f / 60 else min((frameTimeNanos - last) / 1e9f, 1f / 30)
            last = frameTimeNanos
            repeat(4) { frame(dt / 4) }
            render()
            if (done()) running = false else Choreographer.getInstance().postFrameCallback(this)
        }
    }

    /** ループを始める (動いている間にもう一度呼んでも、1 本のまま) */
    fun start() {
        if (running) return
        running = true
        last = 0L
        Choreographer.getInstance().postFrameCallback(cb)
    }
}
