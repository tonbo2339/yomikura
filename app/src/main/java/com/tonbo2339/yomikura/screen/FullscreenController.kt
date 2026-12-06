package com.tonbo2339.yomikura

import android.os.Build
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.TextClock
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * 全画面 (settings.fullscreen)・状態バーを残して広げる (statusOverlay)・全画面の時計と、その後ろのぼかしの帯 (clockScrim)。
 * 状態バー・切り欠きの余白の取り方は、ここだけが決める。縦書きの読書ページ・アプリ内ページでは切り欠きを避ける (ReaderMode・PageGate を見る)。
 *
 * - rootView: 画面の根 (まだ作られていなければ null)。余白 (insets) を取り直すときに使う
 * - setTopInset: 上のバー・左右のバーを、切り欠きと時計の下へ下げる量 (px) を渡す先
 */
class FullscreenController(
    private val activity: AppCompatActivity,
    private val cfg: AppSettings,
    private val theme: BarTheme,
    private val gate: PageGate,
    private val mode: ReaderMode,
    private val rootView: () -> View?,
    private val setTopInset: (Int) -> Unit,
) {
    /** 全画面に関わる設定を最後に反映したときの組み合わせ (変わったときだけ、ウィンドウの属性と余白をやり直す) */
    private var key = ""
    private var clock: TextClock? = null
    private var clockScrim: View? = null

    /** 時計の後ろのぼかしを敷くか。カメラが上にあるとき (insets の切り欠きの上端が 0 より大きい) だけ。上にないなら、時計の分の空きを取る */
    private var clockOverPage = false

    /** 状態バーを残して広げるときの、状態バーの高さ (px。root の insets から)。ぼかしの帯・検索バーの位置の元 */
    var statusScrimPx = 0
        private set

    /** 時計とぼかしの帯を、画面の一番上の層 [parent] に重ねる (画面を作るときに 1 回) */
    fun attach(parent: FrameLayout) {
        val scrim = View(activity).apply { visibility = View.GONE; isClickable = false }
        parent.addView(scrim, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, (56 * theme.dp).toInt(), Gravity.TOP))
        val c = TextClock(activity).apply { format24Hour = "H:mm"; format12Hour = "H:mm"; textSize = 13f; setTextColor(theme.pal.subtext); visibility = View.GONE }
        parent.addView(c, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END).apply {
            topMargin = (6 * theme.dp).toInt(); marginEnd = (20 * theme.dp).toInt()
        })
        clockScrim = scrim
        clock = c
    }

    /**
     * 全画面にせず、状態バー (時計・電池・通知) を残したまま、ページをその下まで広げるか (設定 statusOverlay)。サイトのページだけ
     * (アプリの画面は、見出しが状態バーに被るので広げない)。縦書きで読むページも、設定に関わらず広げない
     * (縦書きは 1 行目が画面の上端から始まるので、状態バー (カメラの有無に関わらず) の下に置かないと、文字が隠れて読めない)。広げるときは、状態バーの後ろに、ぼかしの帯 (clockScrim) を敷く
     */
    fun statusOverlayOn() = cfg.statusOverlay() && !gate.app && !mode.isVertical()

    /**
     * 全画面で、切り欠き (カメラ) の余白にも内容を広げるか。設定は「無視」でも、次のページでは避ける:
     * 縦書きの読書ページ (縦書きは右上から読み始めるので、カメラや時計に一行目が重なる)、アプリ内のページ (設定・リストなど。文字や見出しがカメラに被る。上のバーが無い左右のバーのときも)
     */
    fun cutoutIgnored() = cfg.fullscreen() && cfg.fullscreenCutout() == "ignore" && !mode.isVertical() && !gate.app

    /** 全画面 (settings.fullscreen): 状態バーとナビゲーションバーを隠し、端からスワイプで一時的に出す。ほかの設定の変わり・復帰・ウィンドウの焦点が戻ったときに呼ぶ */
    fun apply(force: Boolean = false) {
        // 設定を 1 つ変えるたびに呼ばれるので、全画面に関わる設定が変わったときだけ、ウィンドウの属性と余白をやり直す
        // (毎回やり直すと、画面が何度もレイアウトし直されて、ちらつく)。force = システムバーが戻ったときの、隠し直しだけ
        val newKey = "${cfg.fullscreen()}|${cutoutIgnored()}|${cfg.fullscreenClock()}|${statusOverlayOn()}"
        val changed = newKey != key
        if (!changed && !force) return
        val window = activity.window
        val c = WindowCompat.getInsetsController(window, window.decorView)
        if (cfg.fullscreen()) {
            c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            c.hide(WindowInsetsCompat.Type.systemBars())
        } else if (changed) {
            c.show(WindowInsetsCompat.Type.systemBars())
        }
        if (!changed) return
        key = newKey
        // 全画面で「切り欠きを無視」のときは、切り欠きの余白にも内容を広げる。それ以外は、切り欠きを避ける
        val edgeToEdge = cutoutIgnored()
        if (Build.VERSION.SDK_INT >= 28) {
            val lp = window.attributes
            lp.layoutInDisplayCutoutMode = when {
                !edgeToEdge -> android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                Build.VERSION.SDK_INT >= 30 -> android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else -> android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
            window.attributes = lp
        }
        rootView()?.let { ViewCompat.requestApplyInsets(it) } // 時計の分の余白を取り直す。取り直しの中で updateClock が呼ばれる
        updateClock()
    }

    /**
     * 画面の根の余白 (insets) の決め方。全画面で「切り欠きを無視」のときは、切り欠きの余白にも内容を広げる。時計を出すときは、時計の分の細い余白だけ取る。
     * 「避ける」と全画面でないときは、切り欠きを避ける。キーボード (ime) の分も足す: Android 15 以降 (targetSdk 35 以上) は画面の端まで描く作りが強制され、
     * adjustResize ではもう縮まないので、入れないと、設定の入力欄 (検索など) がキーボードの下に隠れる。
     */
    fun applyInsets(v: View, insets: WindowInsetsCompat): WindowInsetsCompat {
        val edgeToEdge = cutoutIgnored()
        val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or (if (edgeToEdge) 0 else WindowInsetsCompat.Type.displayCutout()))
        val cutoutTop = insets.getInsets(WindowInsetsCompat.Type.displayCutout()).top
        // 時計を出すとき、時計の分の細い余白を上に取る (ページに被らないように) のは、切り欠きを避けるときと、カメラが上にないとき (設定に関わらず)。
        // カメラが上にあって切り欠きを無視するときは、ページを時計の下まで広げ、時計の後ろに、ぼかしのグラデーション (clockScrim) を敷く
        val clockOn = cfg.fullscreen() && cfg.fullscreenClock()
        val coverPage = edgeToEdge && cutoutTop > 0
        val clockRoom = if (clockOn && !coverPage) (CLOCK_ROOM_DP * theme.dp).toInt() else 0
        // 状態バーを残して広げるとき: ページは画面の一番上から始め、バーだけを状態バーの下へ下げる (状態バーの高さ = 状態バーと切り欠きの大きいほう)
        val statusOverlay = statusOverlayOn()
        val statusTop = if (statusOverlay) insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()).top else 0
        statusScrimPx = statusTop
        v.setPadding(b.left, if (statusOverlay) 0 else maxOf(b.top, clockRoom), b.right, b.bottom)
        clockOverPage = clockOn && coverPage
        // ページが画面の一番上まで広がるとき (全画面で切り欠きを無視) は、バーだけをカメラ (切り欠き) と時計の下へ下げる
        val clockTop = if (clockOverPage) (CLOCK_ROOM_DP * theme.dp).toInt() else 0
        setTopInset(when { statusOverlay -> statusTop; coverPage -> maxOf(cutoutTop, clockTop); else -> 0 })
        updateClock()
        return insets
    }

    /** 時計は、全画面で、時計を出す設定のときだけ。余白が無い端末は、時計の分の細い余白を取る (root の insets)。テーマが変わったときも色を直す */
    fun updateClock() {
        clockScrim?.let { scrim ->
            val rgb = theme.pal.bg and 0xFFFFFF
            val over = statusOverlayOn() && statusScrimPx > 0
            // 状態バーを残すときは、状態バーの高さ + 少しのぼかし。時計のときは、これまでどおりの高さ
            val h = if (over) statusScrimPx + (STATUS_FADE_DP * theme.dp).toInt() else (56 * theme.dp).toInt()
            scrim.background = android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(rgb or 0xE6000000.toInt(), rgb or 0x80000000.toInt(), rgb),
            )
            scrim.visibility = if ((cfg.fullscreenClock() && clockOverPage) || over) View.VISIBLE else View.GONE
            (scrim.layoutParams as? FrameLayout.LayoutParams)?.let { lp -> if (lp.height != h) { lp.height = h; scrim.layoutParams = lp } }
        }
        val clock = clock ?: return
        if (rootView() == null) return
        clock.setTextColor(theme.pal.subtext)
        (clock.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
            val start = cfg.fullscreenClockSide() == "start"
            val g = Gravity.TOP or (if (start) Gravity.START else Gravity.END)
            // 画面の角が丸い (または欠けている) 端末では、角の丸みの内側へ寄せる (API 31 以上で、角の半径が分かる)
            val dp = theme.dp
            var radius = 0
            if (Build.VERSION.SDK_INT >= 31) {
                val ins = activity.window.decorView.rootWindowInsets
                val corner = ins?.getRoundedCorner(if (start) android.view.RoundedCorner.POSITION_TOP_LEFT else android.view.RoundedCorner.POSITION_TOP_RIGHT)
                radius = corner?.radius ?: 0
            }
            val side = maxOf((20 * dp).toInt(), (radius * 0.9).toInt())
            val top = maxOf((6 * dp).toInt(), (radius * 0.28).toInt())
            if (lp.gravity != g || lp.topMargin != top || (if (start) lp.marginStart else lp.marginEnd) != side) {
                lp.gravity = g; lp.topMargin = top
                lp.marginStart = if (start) side else 0; lp.marginEnd = if (start) 0 else side
                clock.layoutParams = lp
            }
        }
        clock.post { clock.visibility = if (cfg.fullscreen() && cfg.fullscreenClock()) View.VISIBLE else View.GONE }
    }

    private companion object {
        /** 全画面で時計を出すときに、上に最低限取る余白 (dp)。切り欠きの余白が小さい・無い端末用 */
        const val CLOCK_ROOM_DP = 26
        const val STATUS_FADE_DP = 20 // 状態バーを残すとき、状態バーの下で文字が薄く消えていく幅
    }
}
