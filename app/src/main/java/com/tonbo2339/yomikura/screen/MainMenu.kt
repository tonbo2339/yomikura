package com.tonbo2339.yomikura

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.TextView

/**
 * 上部バー右端の「⋮」から開くメニュー。Chrome / Edge のように、上段に記号付きのボタン (戻る・進む・先頭へ・末尾へ)、
 * 下段に記号付きの項目を並べる。使えない項目は薄く出し、押しても何も起きない。
 * いまメニューが開いているか (開いている間は、端から出したバーを隠さない) は [opened] で分かる。
 *
 * 動きは、アプリ内ページの選択メニュー (web/spring-dropdown.js) と同じ: 高さがバネで開き、行が上から順に落ちてくる。
 * 押している行にはハイライトが乗り、指を行の間で動かすと、伸びながら付いてくる (離した行を選ぶ)。閉じるときも、バネでしまってから窓を閉じる。
 * 動きの計算は [MenuMotion]。reduced = 端末のアニメーションの倍率が 0 (跳ねさせない・行を遅らせない)。
 */
class MainMenu(
    private val ctx: Context,
    private val dp: Float,
    private val bg: Int,
    private val fg: Int,
    private val sub: Int,
    private val line: Int,
    private val ripple: Int,
    private val reduced: Boolean = false,
) {
    /** 1 つの操作。icon = 記号 (drawable)、enabled = 今使えるか */
    class Action(val icon: Int, val label: String, val enabled: Boolean = true, val run: () -> Unit)

    /** 順に落ちてくる 1 行。divider = この行の上の区切り線 (行と一緒に現れる)、action = 下段の項目のとき、その操作 (上段の記号の行は null) */
    private class Entry(val view: View, val divider: View?, val action: Action?)

    private var popup: Popup? = null

    companion object {
        /** 窓が残っているメニュー (開いているもの・閉じる動きの途中のもの) */
        private val live = mutableSetOf<Popup>()
        /** 開いているメニューの数 (閉じ始めたものは数えない) */
        val opened: Int get() = live.count { !it.closing }
        /** 開いているメニューを、動きを待たずに閉じる (回転・窓の大きさの変更で、押したボタンの位置が動くので。画面を壊すときも、窓を残さない) */
        fun dismissOpen() { live.toList().forEach { it.dismissNow() } }
    }

    /** dp の数字を px にする */
    private fun px(v: Int) = (v * dp).toInt()

    /** 記号の色を配色にそろえ、使えない項目は薄くする */
    private fun tint(icon: ImageView, enabled: Boolean) {
        icon.imageTintList = ColorStateList.valueOf(fg)
        icon.alpha = if (enabled) 1f else 0.35f
    }

    /** 押したらメニューを閉じてから動作する。使えない項目は押せないようにする */
    private fun press(view: View, a: Action) {
        view.isEnabled = a.enabled
        if (a.enabled) view.setOnClickListener { popup?.dismiss(); a.run() }
        view.background = RippleDrawable(ColorStateList.valueOf(ripple), null, ColorDrawable(0xFFFFFFFF.toInt()))
    }

    /** 上段: 記号を大きく、下に短い名前。均等に並べる。 */
    private fun topRow(actions: List<Action>): View {
        val row = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; setPadding(px(4), px(6), px(4), px(6)) }
        actions.forEach { a ->
            val cell = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(0, px(6), 0, px(6)) }
            val icon = ImageView(ctx).apply { setImageResource(a.icon); tint(this, a.enabled) }
            cell.addView(icon, LinearLayout.LayoutParams(px(26), px(26)))
            cell.addView(TextView(ctx).apply {
                text = a.label
                // 5 つを横に並べるので、端末の文字を大きくしても、幅に収まる大きさで止める (「再読み込み」が途中で折れて、行の高さがそろわなくなる)
                setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11f * ctx.resources.configuration.fontScale.coerceAtMost(1.05f))
                maxLines = 1
                setTextColor(if (a.enabled) fg else sub)
                alpha = if (a.enabled) 1f else 0.5f
                gravity = Gravity.CENTER
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = px(2) })
            press(cell, a)
            row.addView(cell, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
        return row
    }

    /** 下段: 記号 + 名前。指で押したときの見た目はハイライト ([MenuList]) が受け持つ (ripple は、キーボードのフォーカスと押下のときだけ出る) */
    private fun listItem(a: Action): View {
        val row = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(px(16), 0, px(16), 0) }
        val icon = ImageView(ctx).apply { setImageResource(a.icon); tint(this, a.enabled) }
        row.addView(icon, LinearLayout.LayoutParams(px(22), px(22)))
        row.addView(TextView(ctx).apply {
            text = a.label
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTextColor(if (a.enabled) fg else sub)
            alpha = if (a.enabled) 1f else 0.5f
        }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginStart = px(16) })
        press(row, a)
        return row.also { it.minimumHeight = px(48) }
    }

    /** 区切り線 (1dp の半分ほどの細さ) */
    private fun divider() = View(ctx).apply { setBackgroundColor(line) }

    /**
     * anchor の下に出す。top = 上段の記号ボタン (空なら出さない)、groups = 下段 (グループごとに区切り線を入れる)。
     * alignEnd = anchor の右端にそろえる (右端のボタン用)。false なら左端にそろえる (左側のタブ用)。
     */
    fun show(anchor: View, top: List<Action>, groups: List<List<Action>>, alignEnd: Boolean = true, widthDp: Int = 310) {
        // 中身は縦の 1 本: 上段 (あれば) が先頭、下段はグループごとに区切り線で分ける
        val entries = mutableListOf<Entry>()
        val content = MenuList()
        if (top.isNotEmpty()) topRow(top).let { content.addView(it); entries += Entry(it, null, null) }
        groups.forEachIndexed { i, g ->
            var div: View? = null
            if (top.isNotEmpty() || i > 0) div = divider().also { content.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, maxOf(1, px(1) / 2))) }
            g.forEach { a ->
                val row = listItem(a)
                content.addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
                entries += Entry(row, div, a)
                div = null
            }
        }
        val wpx = px(widthDp)
        content.measure(View.MeasureSpec.makeMeasureSpec(wpx, View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED)
        // 収まるかどうかは、画面ではなく、押したボタンのあるウィンドウの広さで見る (分割画面・フリーフォームでは、ウィンドウは画面の一部)。座標もウィンドウの中のもの
        val root = anchor.rootView
        val winW = root.width.takeIf { it > 0 } ?: ctx.resources.displayMetrics.widthPixels
        val winH = root.height.takeIf { it > 0 } ?: ctx.resources.displayMetrics.heightPixels
        // 画面の高さより長いとき (スマホの横向きなど) は、縦に動かせるようにして、最後の項目も押せるようにする
        val limit = winH - px(48)
        val scrolls = content.measuredHeight > limit
        val h = minOf(content.measuredHeight, limit)
        val body: View = if (scrolls) android.widget.ScrollView(ctx).apply { addView(content) } else content
        // 背景・影・角丸は Panel が持つ (高さを開く動きに合わせて、背景と影も伸びるように。PopupWindow の背景は使わない)
        val panel = Panel().apply { addView(body, FrameLayout.LayoutParams(MATCH_PARENT, if (scrolls) MATCH_PARENT else WRAP_CONTENT)) }
        val motion = MenuMotion(entries.size, reduced)
        content.bind(entries, motion)
        val w = Popup(panel, content, entries, motion, wpx, if (scrolls) h else WRAP_CONTENT)
        w.elevation = 12 * dp
        w.isOutsideTouchable = true
        w.animationStyle = 0 // 出入りの動きは、自分のバネで付ける (OS の動きと重ねない)
        popup = w
        live += w

        // 外を押して閉じたときの位置を覚えておく (閉じたあと、そこにあるバーのボタンを押したことにする。OutsideTap)
        var outside: Pair<Float, Float>? = null
        // 外の押下は、ACTION_OUTSIDE か、メニューの外の座標の ACTION_DOWN で届く (実機では、後者で届いた)
        w.setTouchInterceptor { v, ev ->
            val out = ev.x < 0 || ev.y < 0 || ev.x >= v.width || ev.y >= v.height
            if (ev.actionMasked == MotionEvent.ACTION_OUTSIDE || (ev.actionMasked == MotionEvent.ACTION_DOWN && out)) outside = ev.rawX to ev.rawY
            false
        }
        // 閉じ始めたとき (窓は、閉じる動きが終わるまで残る): 外の押下を、その位置のボタンへ渡す
        w.onClose = {
            outside?.let { (x, y) -> OutsideTap.press(anchor, x, y) }
        }
        val loc = IntArray(2).also { anchor.getLocationInWindow(it) }
        if (anchor.tag == SiteTabs.RAIL_TAG) {
            // 左右のバーのタブ: バーの横に出す (バーの上に重ねると、ほかのボタンや押したタブ自身が隠れて、別のタブを押せない・同じタブで閉じられない)
            val (x, y) = MenuPlacement.beside(loc[0], loc[1], anchor.width, anchor.height, wpx, h, winW, winH, px(8))
            panel.up = y < loc[1] // タブの上端より上へ伸びるときは、下から上へ開く
            w.showAtLocation(root, Gravity.TOP or Gravity.START, x, y)
            w.open()
            return
        }
        // 下に収まるときは、ふつうに押したボタンの下へ。画面の下の方 (左右のバーの ⋮ など) で下に収まらないときや、横にはみ出すときは、
        // ボタンの横・上へずらして、全部が画面に入る位置に出す
        // 下に収まるかで出し方を分ける (下 / 横へずらす / 上へ伸ばす)
        val fitsBelow = winH - (loc[1] + anchor.height) >= h
        val x0 = if (alignEnd) loc[0] + anchor.width - wpx else loc[0]
        val fitsSide = x0 >= 0 && x0 + wpx <= winW
        val m = px(8)
        panel.up = !fitsBelow // 上へ伸ばすときは、下から上へ開く
        if (fitsBelow && fitsSide) {
            w.showAsDropDown(anchor, 0, 0, if (alignEnd) Gravity.END else Gravity.START)
        } else if (fitsBelow) {
            // 下には収まるが、横にはみ出す (上のバーの右寄りのタブなど): ボタンの下のまま、横だけ画面に収まる所へ寄せる
            // (下の「ボタンの左隣へ」へ回すと、左端まで飛んでしまい、押したタブの下から離れる)
            w.showAtLocation(root, Gravity.TOP or Gravity.START, x0.coerceIn(m, maxOf(m, winW - wpx - m)), loc[1] + anchor.height)
        } else {
            var x = x0
            if (x < m) x = loc[0] + anchor.width                      // 左へはみ出す: ボタンの右隣へ
            if (x + wpx > winW - m) x = loc[0] - wpx        // 右へはみ出す: ボタンの左隣へ
            x = x.coerceIn(m, maxOf(m, winW - wpx - m))
            var y = loc[1] + anchor.height - h // 下に収まらないので、ボタンの下端にそろえて上へ伸ばす
            y = y.coerceIn(m, maxOf(m, winH - h - m))
            w.showAtLocation(root, Gravity.TOP or Gravity.START, x, y)
        }
        w.open()
    }

    /**
     * メニューの窓。開く・閉じる動きを進めて、見た目 (Panel・行・ハイライト) に反映する。
     * [dismiss] (項目を押した・外を押した・戻る) は、バネでしまってから窓を閉じる。閉じ始めた時点で [onClose] を呼び、窓は押下を受けなくする
     * (閉じる動きの間も、下のバーのボタンをすぐ押せるように)。
     */
    private inner class Popup(
        private val panel: Panel,
        private val list: MenuList,
        private val entries: List<Entry>,
        private val motion: MenuMotion,
        width: Int,
        height: Int,
    ) : PopupWindow(panel, width, height, true) {
        var onClose: (() -> Unit)? = null
        var closing = false
            private set
        private val loop = SpringLoop(frame = motion::step, render = ::paint, done = ::frameDone)

        /** 開く動きを始める (窓を出したあとに呼ぶ) */
        fun open() {
            motion.open()
            paint()
            loop.start()
        }

        /** ハイライトが動いた: 動きのループを回す (閉じる動きの途中は、もう回っている) */
        fun wake() { if (!closing) loop.start() }

        override fun dismiss() = close(animated = true)

        /** 動きを待たずに閉じる */
        fun dismissNow() = close(animated = false)

        private fun close(animated: Boolean) {
            if (!closing) {
                closing = true
                onClose?.invoke()
                if (animated && isShowing && panel.isAttachedToWindow) {
                    // 閉じる動きの間は、押下もフォーカスも受けない (下の画面へ通す)
                    isTouchable = false
                    isFocusable = false
                    update()
                    motion.close()
                    loop.start()
                    return
                }
            } else if (animated) return // もう閉じる動きの途中
            remove()
        }

        /** 窓を実際に閉じる */
        private fun remove() {
            live -= this
            try { super.dismiss() } catch (e: RuntimeException) { /* 画面が先に壊れていると、窓はもう外れている */ }
        }

        /** 動きを終えてよいか (フレームごとに呼ばれる)。閉じる動きで見えなくなったら、ここで窓を閉じる */
        private fun frameDone(): Boolean {
            if (!closing) return motion.settled
            if (!motion.gone) return isShowing.not()
            remove()
            return true
        }

        /** バネの現在値を、見た目へ反映する */
        private fun paint() {
            panel.alpha = motion.alpha()
            panel.scaleX = motion.scaleX()
            panel.reveal = motion.reveal()
            entries.forEachIndexed { i, e ->
                val a = motion.rowAlpha(i)
                e.view.alpha = a
                e.view.translationY = motion.rowShift(i) * dp
                e.divider?.alpha = a
            }
            list.invalidate() // ハイライト
        }
    }

    /**
     * メニューの地 (背景・枠線・角丸・影)。高さを開く動き ([reveal] = 見せる割合) に合わせて、背景と影を伸ばし、中身をその形で切り抜く。
     * up = 下から上へ開く (ボタンの上へ伸びるメニュー)。影は PopupWindow が、この View に付ける (elevation)。
     */
    private inner class Panel : FrameLayout(ctx) {
        var up = false
        var reveal = 0f
            set(v) { if (field != v) { field = v; invalidate(); invalidateOutline() } }
        private val radius = 14 * dp
        private val shape = GradientDrawable().apply { setColor(bg); cornerRadius = radius; setStroke(maxOf(1, px(1) / 2), line) }
        private val area = Rect()

        init {
            setWillNotDraw(false)
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(visibleArea(), radius) }
            }
        }

        /** いま見せている範囲 (高さ 0 にはしない: 形が空だと、切り抜きが効かなくなる) */
        private fun visibleArea(): Rect {
            val h = maxOf(1, (height * reveal).toInt())
            if (up) area.set(0, height - h, width, height) else area.set(0, 0, width, h)
            return area
        }

        override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
            super.onSizeChanged(w, h, oldw, oldh)
            invalidateOutline()
        }

        override fun onDraw(canvas: Canvas) {
            shape.bounds = visibleArea()
            shape.draw(canvas)
        }
    }

    /**
     * 中身の縦の並び。下段の行の後ろにハイライトを描き、指の動きを受ける: 押した行にハイライトを乗せ、指が別の行へ動けば付いていき、離した行を選ぶ。
     * 行そのものの「押した」(setOnClickListener) は残してあるので、読み上げ (TalkBack) とキーボードでは、これまでどおり選べる。
     * 長くてスクロールするメニューでは、指を縦に動かすとスクロールになり、ハイライトは消える (ScrollView が取り上げて、取り消しが届く)。
     */
    private inner class MenuList : LinearLayout(ctx) {
        private var rows = emptyList<Entry>() // 下段の行だけ
        private var motion: MenuMotion? = null
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        /** ハイライトの色 (アクセントを薄くしたもの。BottomSheet の控えめなボタンと同じ) */
        private val color = BottomSheet.Style.TONAL.fill(BarTheme.ACCENT)
        private val inset = 6 * dp
        private val radius = 10 * dp
        private val minHl = 16 * dp

        init { orientation = VERTICAL }

        fun bind(entries: List<Entry>, m: MenuMotion) {
            rows = entries.filter { it.action != null }
            motion = m
        }

        override fun dispatchDraw(canvas: Canvas) {
            val m = motion
            if (m != null && rows.isNotEmpty()) {
                val a = m.highlightAlpha()
                if (a > 0.003f) {
                    val (t, b) = m.highlight(rows.first().view.top.toFloat(), rows.last().view.bottom.toFloat(), minHl)
                    paint.color = color
                    paint.alpha = ((color ushr 24) * a).toInt()
                    canvas.drawRoundRect(inset, t, width - inset, b, radius, radius, paint)
                }
            }
            super.dispatchDraw(canvas)
        }

        /** (x, y) にある下段の行の番号 (無ければ -1) */
        private fun rowAt(x: Float, y: Float): Int =
            if (x < 0 || x >= width) -1 else rows.indexOfFirst { y >= it.view.top && y < it.view.bottom }

        /** 指の下の行へハイライトを動かす (使えない行・行の外では消す) */
        private fun point(i: Int) {
            val m = motion ?: return
            val e = rows.getOrNull(i)
            if (e?.action?.enabled == true) m.hover(i, e.view.top.toFloat(), e.view.bottom.toFloat()) else m.unhover()
            popup?.wake()
        }

        // 下段の行で始まった押下は、行に渡さず、ここで受ける (上段の記号のボタンは、そのまま自分で受ける)
        override fun onInterceptTouchEvent(ev: MotionEvent) = ev.actionMasked == MotionEvent.ACTION_DOWN && rowAt(ev.x, ev.y) >= 0

        @SuppressLint("ClickableViewAccessibility") // 選ぶのは行の performClick (読み上げ・キーボードは、行を直接押す)
        override fun onTouchEvent(ev: MotionEvent): Boolean {
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> point(rowAt(ev.x, ev.y))
                MotionEvent.ACTION_UP -> {
                    val e = rows.getOrNull(rowAt(ev.x, ev.y))
                    if (e?.action?.enabled == true) e.view.performClick() else point(-1)
                }
                MotionEvent.ACTION_CANCEL -> point(-1)
            }
            return true
        }
    }
}
