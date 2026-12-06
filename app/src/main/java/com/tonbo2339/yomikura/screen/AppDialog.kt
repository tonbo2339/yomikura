package com.tonbo2339.yomikura

import android.annotation.SuppressLint
import android.app.Dialog
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.Window
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

/**
 * アプリ共通のダイアログ (画面の中央に出る角丸のカード)。見た目は下から出るシート ([BottomSheet]) とそろえる: 配色は [BarTheme]、ボタンの種類は [BottomSheet.Style]。
 * 出るとき・閉じるときはバネで動く (少し小さい所から、浮き上がりながら出る)。端末の「アニメーションの倍率」が 0 のときは動かさない。
 *
 * 使い方: `AppDialog(activity, theme).title("…").message("…").button("許可する", Style.PRIMARY) { … }.button("今はしない").show()`
 * - ボタンは大事な順に 3 つまで足す。横に並ぶときは大事なものが右、入りきらないとき (文字が大きいなど) は縦に積んで大事なものが上。
 * - ボタンを押すと、閉じ始めてから onClick を呼ぶ。外側のタップと戻るでも閉じる ([cancelable] で止められる)。
 * - [onDismiss] は、どの閉じ方でも、閉じ終わったときに 1 回呼ぶ (画面ごと壊れて閉じたときだけは呼ばない)。
 * - 長い本文は、カードの中でスクロールする (カードは画面の高さに収まる)。
 */
class AppDialog(private val activity: AppCompatActivity, private val theme: BarTheme) {
    private class Btn(val label: CharSequence, val style: BottomSheet.Style, val onClick: () -> Unit)

    private val dp = theme.dp
    private val pal = theme.sheetColors()
    private var title: CharSequence? = null
    private var content: View? = null
    private val buttons = mutableListOf<Btn>()
    private var cancelable = true
    private var onDismiss: (() -> Unit)? = null

    private var window: Win? = null
    private var card: View? = null
    private var closing = false
    /** 出ている度合い (0 = 閉じている、1 = 出ている)。大きさ・濃さ・位置は AppDialogLayout.pose が決める */
    private val spring = Spring(0f, OPEN_K, OPEN_C)
    private val loop = SpringLoop(frame = { dt -> spring.step(dt) }, render = ::applyPose, done = ::frameDone)
    /** 画面 (Activity) が壊れるときは、動きを待たずに閉じる (ウィンドウを残さない)。答えたわけではないので、onDismiss は呼ばない */
    private val lifecycleObserver = LifecycleEventObserver { _, e ->
        if (e == Lifecycle.Event.ON_DESTROY) { window?.setOnDismissListener(null); finish() }
    }

    /** dp の数字を px にする */
    private fun px(v: Int) = (v * dp).toInt()

    fun title(text: CharSequence) = apply { title = text }

    /** 本文 (文)。長いときはスクロールする */
    fun message(text: CharSequence) = view(bodyText().apply { this.text = text })

    /** 本文を、呼ぶ側が作った部品にする (長いときはスクロールする)。文なら [bodyText] で作ると、色と大きさがそろう */
    fun view(v: View) = apply { content = v }

    /** ボタンを足す (大事な順に 3 つまで)。押すとダイアログを閉じて、onClick を呼ぶ */
    fun button(label: CharSequence, style: BottomSheet.Style = BottomSheet.Style.PLAIN, onClick: () -> Unit = {}) = apply {
        check(buttons.size < MAX_BUTTONS) { "ボタンは $MAX_BUTTONS つまで" }
        buttons.add(Btn(label, style, onClick))
    }

    /** false にすると、外側のタップと戻るでは閉じない (既定は閉じる) */
    fun cancelable(on: Boolean) = apply { cancelable = on }

    /** 閉じ終わったときに呼ぶ (ボタン・外側のタップ・戻る・[dismiss] のどれでも) */
    fun onDismiss(f: () -> Unit) = apply { onDismiss = f }

    /** 本文用の文字の部品 (色・大きさ・行間をダイアログに合わせたもの)。書式つきの文や等幅にしたいときは、これを直して [view] に渡す */
    fun bodyText() = TextView(activity).apply {
        textSize = 15f
        setTextColor(pal.text)
        setLineSpacing(0f, 1.3f)
    }

    val isShowing: Boolean get() = window != null

    /** ダイアログを出す (画面が閉じているとき・もう出しているときは何もしない) */
    fun show() = apply {
        if (window != null || activity.isFinishing || activity.isDestroyed) return@apply
        val cardView = buildCard()
        val root = FrameLayout(activity).apply {
            // 外側のタップで閉じる。読み上げ (TalkBack) には、押せる部品として出さない (中身だけ読ませる)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            isSoundEffectsEnabled = false
            clipChildren = false
            clipToPadding = false
            setOnClickListener { if (cancelable) close() }
            addView(cardView, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.CENTER).apply {
                setMargins(px(MARGIN), px(MARGIN), px(MARGIN), px(MARGIN))
            })
        }
        // 状態バー・ナビゲーションバー・切り欠き・キーボードに重ならないよう、その分だけ内側に寄せる
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            insets
        }
        val w = Win().also { window = it }
        card = cardView
        closing = false
        w.requestWindowFeature(Window.FEATURE_NO_TITLE)
        w.setContentView(root)
        w.setCancelable(cancelable)
        title?.let { w.setTitle(it) } // 読み上げが、ダイアログが出たときに題を読む
        w.setOnDismissListener { onDismiss?.invoke() }
        w.window?.apply {
            // 窓は画面いっぱいの透明にして、カードだけを見せる。後ろを暗くするのは OS に任せる (状態バーの上まで暗くなる)
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(MATCH_PARENT, MATCH_PARENT)
            addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            setDimAmount(if (theme.isNight) DIM_NIGHT else DIM_DAY)
            setWindowAnimations(0) // 出入りの動きは、自分のバネで付ける (OS の動きと重ねない)
        }
        activity.lifecycle.addObserver(lifecycleObserver)
        if (theme.animationsOn) {
            spring.snap(0f)
            spring.tune(OPEN_K, OPEN_C)
            spring.t = 1f
            applyPose()
            loop.start()
        } else {
            spring.snap(1f)
            applyPose()
        }
        w.show()
    }

    /** ダイアログを閉じる (バネで消える)。閉じている途中にもう一度呼ぶと、動きを待たずに閉じる */
    fun dismiss() {
        if (closing) finish() else close()
    }

    /** 閉じ始める: バネで消してから、窓を閉じる。動かさないとき (倍率 0・画面が閉じる途中) は、すぐ閉じる */
    private fun close() {
        val w = window ?: return
        if (closing) return
        closing = true
        if (!theme.animationsOn || activity.isFinishing || activity.isDestroyed || card?.isAttachedToWindow != true) { finish(); return }
        w.window?.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND) // 後ろの暗さは、カードと一緒に消し始める
        spring.tune(CLOSE_K, Spring.critical(CLOSE_K)) // 閉じるときは跳ねさせない
        spring.t = 0f
        loop.start()
    }

    /** 窓を実際に閉じる (onDismiss はここから呼ばれる) */
    private fun finish() {
        val w = window ?: return
        window = null
        card = null // 動きのループは、次のフレームで自分から止まる (frameDone)
        activity.lifecycle.removeObserver(lifecycleObserver)
        runCatching { w.finish() } // 画面が先に壊れていると、窓はもう外れている
    }

    /** 動きを終えてよいか (フレームごとに呼ばれる)。閉じる動きが終わったら、ここで窓を閉じる */
    private fun frameDone(): Boolean {
        if (window == null) return true
        if (activity.isDestroyed) { finish(); return true }
        if (closing) {
            if (spring.x <= CLOSE_END) { finish(); return true }
            return false
        }
        if (!spring.settled) return false
        spring.snap(1f)
        applyPose()
        return true
    }

    private fun applyPose() {
        val c = card ?: return
        val p = AppDialogLayout.pose(spring.x)
        c.scaleX = p.scale
        c.scaleY = p.scale
        c.alpha = p.alpha
        c.translationY = p.rise * RISE * dp
    }

    /** カード: 題・本文 (長ければスクロール)・ボタン。幅は MAX_WIDTH まで、高さは画面に収まるまで */
    @SuppressLint("ClickableViewAccessibility")
    private fun buildCard(): View {
        val maxWidth = px(MAX_WIDTH)
        return object : LinearLayout(activity) {
            // 広い画面 (タブレット・横向き) では、幅を広げすぎない
            override fun onMeasure(widthSpec: Int, heightSpec: Int) {
                val w = if (MeasureSpec.getSize(widthSpec) > maxWidth) MeasureSpec.makeMeasureSpec(maxWidth, MeasureSpec.getMode(widthSpec)) else widthSpec
                super.onMeasure(w, heightSpec)
            }
        }.apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(20), px(20), px(20), px(16))
            background = GradientDrawable().apply { setColor(pal.bg); cornerRadius = RADIUS * dp }
            elevation = 12 * dp
            // カードの中のタップは、外側のタップ (閉じる) にしない
            setOnTouchListener { _, _ -> true }
            title?.let { t ->
                addView(TextView(activity).apply {
                    text = t
                    textSize = 18f
                    typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
                    setTextColor(pal.text)
                    ViewCompat.setAccessibilityHeading(this, true)
                }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            }
            content?.let { v ->
                (v.parent as? ViewGroup)?.removeView(v)
                // 高さが足りないときは、ここだけが縮んでスクロールする (weight 付きの部品は、はみ出した分だけ縮む)
                addView(ScrollView(activity).apply {
                    isVerticalFadingEdgeEnabled = true
                    setFadingEdgeLength(px(16))
                    addView(v, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
                }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1f).apply { if (title != null) topMargin = px(10) })
            }
            if (buttons.isNotEmpty()) {
                addView(ButtonBar(buttons.map(::buttonView)), LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = px(16) })
            }
        }
    }

    /** ボタン 1 つ (色と角丸は BottomSheet のボタンと同じ)。押すと縮んでバネで戻る */
    private fun buttonView(b: Btn): View {
        val shape = { c: Int -> GradientDrawable().apply { setColor(c); cornerRadius = BUTTON_RADIUS * dp } }
        // 読み上げで「ボタン」と読まれるようにする
        return object : TextView(activity) {
            override fun getAccessibilityClassName(): CharSequence = Button::class.java.name
        }.apply {
            text = b.label
            textSize = 15f
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            gravity = Gravity.CENTER
            setTextColor(b.style.fg(BarTheme.ACCENT, pal.text))
            minimumHeight = px(48)
            setPadding(px(14), px(10), px(14), px(10))
            background = theme.ripple(shape(Color.WHITE), shape(b.style.fill(BarTheme.ACCENT)))
            isClickable = true
            isFocusable = true
            theme.springPress(this, 0.96f)
            setOnClickListener {
                if (closing) return@setOnClickListener // 閉じている途中の 2 度押しは受けない
                close()
                b.onClick()
            }
        }
    }

    /**
     * ボタンの並び。横に同じ幅で並べられるときは横 (大事なものが右)、入りきらないときは縦に積む (大事なものが上)。
     * 並べ方は幅で決まるので、画面の向きや文字の大きさが変わっても、測り直すたびに決め直す (判断は AppDialogLayout.fitsInRow)。
     */
    private inner class ButtonBar(private val views: List<View>) : ViewGroup(activity) {
        private val gap = px(8)
        private var row = true

        init { views.forEach { addView(it) } }

        override fun onMeasure(widthSpec: Int, heightSpec: Int) {
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            val want = views.map { it.measure(free, free); it.measuredWidth }
            val width = if (MeasureSpec.getMode(widthSpec) == MeasureSpec.UNSPECIFIED) want.sum() + gap * (views.size - 1) else MeasureSpec.getSize(widthSpec)
            row = AppDialogLayout.fitsInRow(want, width, gap)
            val height: Int
            if (row) {
                val cell = MeasureSpec.makeMeasureSpec(AppDialogLayout.cellWidth(views.size, width, gap), MeasureSpec.EXACTLY)
                views.forEach { it.measure(cell, free) }
                height = views.maxOf { it.measuredHeight }
                // 高さは、いちばん高いボタンにそろえる
                views.forEach { it.measure(cell, MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)) }
            } else {
                val full = MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY)
                views.forEach { it.measure(full, free) }
                height = views.sumOf { it.measuredHeight } + gap * (views.size - 1)
            }
            setMeasuredDimension(width, height)
        }

        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            if (row) {
                // 足した順 (大事な順) の逆に、左から置く
                var x = 0
                views.asReversed().forEach { v -> v.layout(x, 0, x + v.measuredWidth, v.measuredHeight); x += v.measuredWidth + gap }
            } else {
                var y = 0
                views.forEach { v -> v.layout(0, y, v.measuredWidth, y + v.measuredHeight); y += v.measuredHeight + gap }
            }
        }
    }

    /** ダイアログの窓。どこから dismiss されても (戻る・OS)、バネで消してから閉じる */
    private inner class Win : Dialog(activity) {
        override fun dismiss() = this@AppDialog.dismiss()
        fun finish() = super.dismiss()
    }

    private companion object {
        const val MAX_BUTTONS = 3
        /** カードの角丸 (BottomSheet と同じ)・ボタンの角丸 (BottomSheet のボタンと同じ) */
        const val RADIUS = 16
        const val BUTTON_RADIUS = 14
        /** カードの幅の上限・画面の端との間 (dp) */
        const val MAX_WIDTH = 440
        const val MARGIN = 24
        /** 出るときに浮き上がる距離 (dp) */
        const val RISE = 14
        /** 後ろの暗さ */
        const val DIM_DAY = 0.4f
        const val DIM_NIGHT = 0.55f
        /** 出るときのバネ (アプリ内ページのパネル・シートと同じ 260 / 24。少しだけ行き過ぎて戻る) */
        const val OPEN_K = 260f
        const val OPEN_C = 24f
        /** 閉じるときのバネの硬さ (跳ねさせない)。ここまで消えたら窓を閉じる */
        const val CLOSE_K = 420f
        const val CLOSE_END = 0.03f
    }
}

/** ダイアログの見た目の計算 (Android の部品に触らないので、単体テストできる) */
object AppDialogLayout {
    /** カードの姿: scale = 大きさ、alpha = 濃さ、rise = 下にずらす割合 (1 = いちばん下、0 = 定位置。行き過ぎると少し負になる) */
    data class Pose(val scale: Float, val alpha: Float, val rise: Float)

    /** 閉じているときの大きさ */
    const val START_SCALE = 0.92f

    /** 出ている度合い p (0 = 閉じている、1 = 出ている。バネなので 1 を少し超える) から、カードの姿を決める */
    fun pose(p: Float) = Pose(
        scale = START_SCALE + (1f - START_SCALE) * p,
        alpha = p.coerceIn(0f, 1f),
        rise = 1f - p,
    )

    /** 横に同じ幅で並べたときの、ボタン 1 つの幅 (n = ボタンの数、width = 並べる幅、gap = ボタンの間) */
    fun cellWidth(n: Int, width: Int, gap: Int): Int = if (n <= 0) 0 else maxOf(0, (width - gap * (n - 1)) / n)

    /** ボタンを横に同じ幅で並べられるか (want = それぞれが 1 行で収まるのに必要な幅)。1 つでも入りきらなければ、縦に積む */
    fun fitsInRow(want: List<Int>, width: Int, gap: Int): Boolean {
        val cell = cellWidth(want.size, width, gap)
        return want.all { it <= cell }
    }
}
