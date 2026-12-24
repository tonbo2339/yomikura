package com.tonbo2339.yomikura

import android.view.View
import android.view.ViewTreeObserver
import android.webkit.WebView

/**
 * 「状態バーを残して広げる」(statusOverlay) で、ページ (WebView) が状態バーの下に潜っている量を、ページの JS (ui/ui-stick.js の nhStatusTop) へ知らせる。
 * ページの JS が、サイトの上に追従する部品 (ヘッダー・タブ。sites.js の stick) を、その分だけ下げる
 * (上のタブバーをスクロールで隠すと、ページが画面の一番上まで上がり、ヘッダーの上の段が時計の後ろに隠れていた)。
 * バーの動き (HeaderScroll) には手を入れず、描く前 (OnPreDraw) に毎回 WebView の位置を見て、量が変わったときだけ送る
 * (バーが動く間だけ変わる。止まっている間は送らない)。
 *
 * - windowView: 画面の根 (描く前の知らせを受ける)
 * - statusPx: 状態バーの高さ (px)。ページを状態バーの下まで広げていないとき (全画面・アプリ内ページ・縦書きなど) は 0
 */
class StatusTuck(
    private val windowView: View,
    private val webView: () -> WebView?,
    private val statusPx: () -> Int,
    private val dp: Float,
) {
    /** 最後に送った量 (CSS の px)。-1 = この文書にはまだ送っていない */
    private var sent = -1
    private val loc = IntArray(2)
    private val listener = ViewTreeObserver.OnPreDrawListener { check(); true }

    fun attach() = windowView.viewTreeObserver.addOnPreDrawListener(listener)

    fun detach() {
        val o = windowView.viewTreeObserver
        if (o.isAlive) o.removeOnPreDrawListener(listener)
    }

    /** 新しい文書を読み終えた: 前の文書へ送った量は届いていないので、いまの量を送り直す (左右のバーなど、潜った量が変わらないときのため) */
    fun resend() {
        sent = -1
        check()
    }

    private fun check() {
        val w = webView() ?: return
        val status = statusPx()
        // 広げていないときは、位置を測らない (毎フレーム呼ばれるので、要らない仕事をしない)
        val top = if (status > 0 && w.isAttachedToWindow) { w.getLocationInWindow(loc); loc[1] } else null
        val css = overlapCss(status, top, dp)
        if (css == sent) return
        sent = css
        // ページの JS がまだ無ければ (読み込みの途中)、値を置いておき、ui-stick.js が読み込んだときに使う
        w.evaluateJavascript("(window.nhStatusTop||function(v){window.__nhStatusTop=v})($css)", null)
    }

    companion object {
        /**
         * 潜っている量 (CSS の px)。status = 状態バーの高さ (px。広げていなければ 0)、webTop = WebView の上端の、ウィンドウの中の位置 (px。測れなければ null)。
         * 状態バーより下から始まっていれば 0
         */
        fun overlapCss(status: Int, webTop: Int?, dp: Float): Int {
            if (status <= 0 || webTop == null || dp <= 0f) return 0
            return Math.round(maxOf(0, status - webTop) / dp)
        }
    }
}
