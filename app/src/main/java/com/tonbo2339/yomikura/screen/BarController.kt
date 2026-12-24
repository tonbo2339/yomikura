package com.tonbo2339.yomikura

import android.content.Context
import android.graphics.Rect
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * 上のバー・左右のバー (TopBar) の置き場所と出し入れ。画面の組み立て (MainActivity.buildLayout) が作った部品を [attach] で受け取り、
 * 次のことをここで決める:
 *  - バーの置き場所 (settings.barPos: 上・左・右) に合わせた、根 (root) の中の並べ方 ([arrangeBar])。左右のバーを重ねて出すときの縦の位置 ([placeRail])
 *  - 出し入れ: スクロールで隠す (上のバーだけ)・端からスワイプで出す (左右。barEdge)・縦書きのとき本文に重ねる ([applyBarOverlay])・読書画面と縦書きの話ページの隠し方
 *  - 端の目印 (BarHandle)・OS の「戻る」ジェスチャーから外す範囲・ページ内検索のバーの位置・ページの CSS 変数 --nh-top-inset
 * 設定の読み取りは AppSettings、縦書きの状態は ReaderMode、全画面の余白は FullscreenController に任せる。
 */
class BarController(
    private val activity: AppCompatActivity,
    private val cfg: AppSettings,
    private val theme: BarTheme,
    private val gate: PageGate,
    private val mode: ReaderMode,
    private val fullscreen: FullscreenController,
    /** 読み上げ中か (読み上げ中は段落に合わせてページが動くので、バーを隠さない) */
    private val speaking: () -> Boolean,
    private val webView: () -> WebView,
) {
    private lateinit var topBar: TopBar
    private lateinit var root: LinearLayout
    /** 上部バー (または左右のバー) 以外: ヘッダーの保存の帯 + ページの本体。バーの位置で、root の中の並びが変わる */
    private lateinit var column: LinearLayout
    /** ページ (WebView) とその上の部品の箱。左右のバーを重ねて出すときは、この中に入れる */
    private lateinit var contentFrame: FrameLayout
    private lateinit var findBar: FindBar
    /** バーを隠している間、バーのある端に出す細い目印 (「ここからスワイプ」) */
    private lateinit var handle: BarHandle
    private lateinit var edgeReveal: EdgeReveal
    private var attached = false

    /** 左右のバーを重ねて出すときの、ページの箱とバーを入れる重ね箱 */
    private val host by lazy { FrameLayout(activity) }

    /** 「端からスワイプで表示」(settings.barEdge)。触りのたびに読まないよう、控えを持つ (refreshEdge で更新) */
    var edgeOn = false
        private set
    private var lastExclusion: List<Rect> = emptyList()
    private var exclusionRegistered = false
    private var railPlaceHooked = false

    /** 上部バーを作ったときの「表示するサイト」などの設定。変わったらバーを作り直す */
    private var signature = cfg.barSignature()

    /** 本文に重ねている上のバーの高さ (px。重ねていない・隠れているときは 0)。検索バーと本文の位置の元 */
    private var barOverPx = 0

    /**
     * ページが状態バーの下に潜った量を知らせるとき (StatusTuck) の、状態バーの高さ (px)。上のタブバーをスクロールで隠すときだけ。
     * 左右のバー・「端からスワイプで表示」のときは、ページがいつも状態バーの下から始まる作りなので 0
     * (知らせると、ページの先頭でもサイトのヘッダーが下がって本文に重なる)。描く前に毎回呼ばれるので、広げていなければ先に 0 を返す
     */
    fun statusTuckPx(): Int {
        val px = fullscreen.statusScrimPx
        return if (px > 0 && attached && topBar.onTop && !edgeOn) px else 0
    }

    /** 画面の組み立て (buildLayout) が作った部品を受け取る。これ以降、バーの操作ができる */
    fun attach(topBar: TopBar, root: LinearLayout, column: LinearLayout, contentFrame: FrameLayout, findBar: FindBar, handle: BarHandle, edgeReveal: EdgeReveal) {
        this.topBar = topBar
        this.root = root
        this.column = column
        this.contentFrame = contentFrame
        this.findBar = findBar
        this.handle = handle
        this.edgeReveal = edgeReveal
        attached = true
    }

    /** 設定の barEdge を読み直す (保存データが変わったとき・起動のとき) */
    fun refreshEdge() { edgeOn = cfg.barEdge() }

    // ---- ページの変わり・保存の帯 ----

    /** 上部の保存の帯を、キューとサービスの様子に合わせて直す */
    fun refreshSaveStrip() {
        if (attached) topBar.saveStrip.refresh(gate.queue)
    }

    /** ページの種類が変わった: 保存の帯と、上部バーの左右のボタンを今の画面に合わせる */
    fun refreshPageChrome() {
        refreshSaveStrip()
        topBar.updateButtons()
        if (edgeOn) applyEdgeMode()
    }

    /**
     * 新しいページが始まった (縦書きの見込みは ReaderMode.onPageStarted が立てたあと)。縦書きなら上のバーを本文に重ねる。
     * 新しいページは、バーを出した状態で始める。ただし縦書きで読むページ (サイトの話ページ・保存した作品。ページ移動・直接開いたときも) は、隠した状態で始める
     * (出すのは、本文のタップと、戻す向きのスクロールだけ)。保存した作品は、「スクロールで隠す」のときだけ (「常に表示」なら、バーは出したまま)。
     * 「端からスワイプで表示」のときは、いつも隠した状態で始める
     */
    fun onPageStarted(url: String?, giveUpAfterMs: Long) {
        lastInsetCss = "" // 新しい文書には、前の文書に送った値は届いていない (履歴から戻ったページが、古い余白のままにならないように)
        applyBarOverlay()
        val hideAtStart = topBar.onTop && !edgeOn && cfg.hideBarOnScroll() && (mode.expectVertical || mode.offlineVertical())
        if (hideAtStart) { topBar.hideNow(); updateHandle(); pushTopInset() }
        else if (!edgeOn && (topBar.hidden || topBar.partlyHidden)) topBar.showNow().also { updateHandle() } // 途中で止まったバーも出し直す
        if (mode.expectVertical) webView().postDelayed({ giveUpExpectVertical(url) }, giveUpAfterMs)
    }

    /** 縦書きの見込みで始めたページが、縦書きにならなかったとき (確認画面・読み込みの失敗など): 見込みを取り消して、ふつうの扱い (バーを出す・重ねない・切り欠きを避ける) に戻す */
    private fun giveUpExpectVertical(url: String?) {
        if (!mode.giveUpExpect(url)) return
        fullscreen.apply()
        applyBarOverlay()
        if (!edgeOn && topBar.hidden) topBar.showNow().also { updateHandle() } // 縦書きにならないページで、バーが出せなくならないように
        pushTopInset()
    }

    // ---- 設定の変わり・画面の変わり ----

    /**
     * 保存データが変わったとき (barEdge を読み直したあと): 端の目印・縦書きの重ね・左右のバーの縦の位置・戻るジェスチャーから外す範囲を、いまの設定に合わせる。
     * 「スクロールで隠す」をオフにしたら、すぐ出す。読書画面では、本文のバーに合わせて隠しているので、読書位置の保存のたびに出し直さない
     */
    fun syncWithSettings() {
        applyBarOverlay()
        updateHandle()
        placeRail() // ボタンを動かしたあとは、バーもそのボタンの高さへ
        updateGestureExclusion() // 目印の高さを動かしたら、戻るジェスチャーから外す範囲も、その高さへ
        if (topBar.hidden && (!cfg.hideBarOnScroll() || !topBar.onTop) && !edgeOn && !gate.reader && !mode.siteBarHidden) topBar.showNow().also { updateHandle() }
    }

    /** 上のバーの並び・置き場所の設定が変わっていたら、バーと左右のバーを作り直す。作り直したら true */
    fun rebuildIfSettingsChanged(): Boolean {
        val bar = cfg.barSignature()
        if (bar == signature) return false
        signature = bar
        topBar.fill()
        arrangeBar()
        topBar.applyColors(root, activity.window, gate.queue) // 左右のバーの境目の線の色も、作り直したあとに塗る
        findBar.applyColors(theme.pal.bg, theme.pal.text, theme.pal.subtext) // バーの背景色を変えたとき
        applyEdgeMode()
        return true
    }

    /** テーマ・回転・窓の大きさが変わったとき: バー・検索バーを塗り直し、置き直す (画面は作り直さない) */
    fun onConfigurationChanged() {
        if (!attached) return
        // 縦書き・保存した本文の画面で、ページが隠しているバー。作り直すと出てしまう (fill の showNow) が、ページの JS は隠したつもりのままなので、あとで隠し直す
        val hiddenByPage = topBar.onTop && topBar.hidden && (gate.reader || mode.siteBarHidden)
        topBar.scroll.onResized() // 回転・窓の大きさの変更 (分割画面・折りたたみも、作り直さずにここへ来る)
        topBar.applyColors(root, activity.window, gate.queue)
        topBar.fill()
        if (topBar.overlayRail && topBar.railCompact != cfg.railCompact(activity.resources.configuration.smallestScreenWidthDp)) arrangeBar() // 折りたたみの開閉で、左右のバーの縦の長さ (自動) が変わる
        applyBarOverlay() // 本文に重ねたバーの地の色も、テーマに合わせる
        pushTopInset()
        updateHandle() // 画面の高さが変わると、小さなボタンの縦の位置 (px) も置き直す
        // 隠し直すのは、作り直したバーの高さが決まってから (縮めて隠していたバーは、いま測ると 0 で、隠せない。段の数が変わったときも、新しい高さで隠す)
        if (hiddenByPage) root.post {
            if (!attached || !(gate.reader || mode.siteBarHidden)) return@post // 待つ間に、別のページへ移った
            topBar.hideNow()
            pushTopInset()
            updateHandle()
        }
        findBar.applyColors(theme.pal.bg, theme.pal.text, theme.pal.subtext) // ページ内検索のバーも塗り直す
    }

    /** 画面を閉じるとき: スクロールの動きを止める */
    fun cancel() {
        if (attached) topBar.scroll.cancel()
    }

    // ---- 並べ方 ----

    /** バーの位置 (settings.barPos: 上・左・右) に合わせて、root の中身を並べる。上なら縦に [column] だけ、左右なら横に縦のバーと [column] を並べる */
    fun arrangeBar() {
        root.removeAllViews()
        host.removeAllViews()
        // 並べ替えるたびに、前の置き場所から外す
        for (v in listOf<View>(column, topBar.railBox)) (v.parent as? ViewGroup)?.removeView(v)
        val pos = cfg.barPos()
        val overlay = pos != "top" && cfg.barEdge() // 左右のバーを隠しておく設定のときは、ページの上に半透明で重ねる (出し入れでページの幅が変わらない)
        root.orientation = if (pos == "top" || overlay) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        val side = if (pos == "left") Gravity.START else Gravity.END
        if (!overlay) topBar.railCompact = false
        when {
            pos == "top" -> root.addView(column, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            overlay -> {
                // ページの箱と、その上に重ねるバーを、1 つの重ね箱 (host) に入れる (バーはページの幅を変えない)
                host.addView(column, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
                // 縦の長さ: スマホはボタンの分だけ (縦の中ほどに置く)。タブレットなどは画面いっぱい (settings.railHeight)
                val compact = cfg.railCompact(activity.resources.configuration.smallestScreenWidthDp)
                topBar.railCompact = compact
                // ボタンの分だけのときは、ページの上に浮かぶ小さなカードにして、目印のボタンの高さに合わせて置く ([placeRail])
                val lp = FrameLayout.LayoutParams(WRAP_CONTENT, if (compact) WRAP_CONTENT else MATCH_PARENT, if (compact) side or Gravity.TOP else side)
                if (compact) { val m = (8 * theme.dp).toInt(); lp.marginStart = m; lp.marginEnd = m; lp.topMargin = m }
                host.addView(topBar.railBox, lp)
                if (!railPlaceHooked) {
                    railPlaceHooked = true
                    host.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> placeRail() }
                    topBar.railBox.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> placeRail() }
                }
                topBar.railBox.post { placeRail() }
                root.addView(host, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            }
            pos == "left" -> { root.addView(topBar.railBox, LinearLayout.LayoutParams(WRAP_CONTENT, MATCH_PARENT)); root.addView(column, LinearLayout.LayoutParams(0, MATCH_PARENT, 1f)) }
            else -> { root.addView(column, LinearLayout.LayoutParams(0, MATCH_PARENT, 1f)); root.addView(topBar.railBox, LinearLayout.LayoutParams(WRAP_CONTENT, MATCH_PARENT)) }
        }
        if (exclusionRegistered) return
        exclusionRegistered = true
        root.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> updateGestureExclusion() }
    }

    /**
     * 左右のバーの側の画面の端は、OS の「戻る」ジェスチャーと重なるので、目印 (棒・小さなボタン) の高さを中心に、OS が認める 200dp までをジェスチャーから外し、
     * 端からのスワイプを受け取れるようにする。目印の縦の位置 (settings.barButtonPos) が変わったときも呼ぶ。計算は HandleLayout。
     */
    private fun updateGestureExclusion() {
        if (!attached || root.height == 0) return
        val length = (HandleLayout.lengthDp(cfg.barHidden() == "button") * theme.dp).toInt()
        val rootLoc = IntArray(2).also { root.getLocationInWindow(it) }
        val contentLoc = IntArray(2).also { contentFrame.getLocationInWindow(it) }
        val centerY = (contentLoc[1] - rootLoc[1]) + HandleLayout.top(cfg.barButtonPos(), contentFrame.height, length) + length / 2
        val zone = HandleLayout.exclusion(cfg.barPos(), root.width, root.height, centerY, theme.dp)
        val rects = listOfNotNull(zone?.let { Rect(it.left, it.top, it.right, it.bottom) })
        if (rects != lastExclusion) { lastExclusion = rects; ViewCompat.setSystemGestureExclusionRects(root, rects) }
    }

    /** ボタンの分だけの左右のバー (浮かぶカード) の縦の位置を、目印 (棒・小さなボタン) の高さに合わせる。画面の外へはみ出さない */
    private fun placeRail() {
        if (!attached) return
        val rail = topBar.railBox
        val lp = rail.layoutParams as? FrameLayout.LayoutParams ?: return
        if (!topBar.railCompact || !topBar.overlayRail) { if (rail.translationY != 0f) rail.translationY = 0f; return } // 画面いっぱい・ふつうに並べるときは、前の縦のずれを戻す
        val total = host.height
        val h = rail.height
        val m = lp.topMargin // 上の余白は固定 (8dp)。縦の位置は translationY で動かす (余白で動かすと、画面の高さが変わったとき、置く所が無くなって高さ 0 に測られ、戻れなくなる)
        if (total == 0 || h == 0) return
        val size = (HandleLayout.lengthDp(cfg.barHidden() == "button") * theme.dp).toInt() // 目印 (小さなボタン 44dp・棒 64dp) の長さ
        // 目印は、ページの箱 (contentFrame。上の保存の帯の下) の高さで置かれる。重ね箱 (host) との上端のずれ分を足して、同じ高さに合わせる
        val hostLoc = IntArray(2).also { host.getLocationInWindow(it) }
        val contentLoc = IntArray(2).also { contentFrame.getLocationInWindow(it) }
        val center = (contentLoc[1] - hostLoc[1]) + HandleLayout.top(cfg.barButtonPos(), contentFrame.height, size) + size / 2
        // 全画面で切り欠きを無視するときは、ページが画面の上端まで広がるので、カメラ・時計の下より上へは置かない
        val minTop = m + topBar.topInsetPx
        val top = (center - h / 2).coerceIn(minTop, maxOf(minTop, total - h - m))
        val ty = (top - m).toFloat()
        if (rail.translationY != ty) rail.translationY = ty
    }

    // ---- 縦書きの重ね・検索バー・ページへの知らせ ----

    /**
     * 縦書きで読んでいる間 (上のバーで、端から出す設定でないとき) は、上のバーを本文に重ねて出し入れする。
     * バーが出入りしても本文 (WebView) の大きさが変わらないので、縦書きの文字の長さが変わらない。ページの種類・設定が変わるたびに呼ぶ
     */
    fun applyBarOverlay() {
        if (!attached) return
        // 「常に表示」のバーは出したまま (動かないので、重ねる必要がない。本文はバーの下から始まる)。「スクロールで隠す」のときだけ重ねる
        val on = mode.isVertical() && topBar.onTop && !edgeOn && cfg.hideBarOnScroll()
        // 横書きでは、バーの高さを毎フレーム縮めると WebView も毎フレーム変わって、ガクガクする。本文の大きさを変えずにずらす (HeaderScroll.setPush)
        val push = !on && topBar.onTop && !edgeOn && cfg.hideBarOnScroll() && !gate.app
        // ずらす方式を先に切り替える (setPush は本文の箱の大きさを元に戻すので、重ねる方式を先に作ると、作った形を壊してしまう)
        topBar.scroll.setPush(if (push) contentFrame else null, if (push) column else null)
        topBar.scroll.setOverlay(if (on) contentFrame else null, if (on) column else null, theme.pal.bg)
        pushTopInset()
    }

    /**
     * ページ内検索のバーは、本文の箱の上端にあるので、重ねた上のバーの下へ下げる (そのままだと、バーに隠れる)。
     * 検索バーが出ている間は、本文 (WebView) も検索バーの下へ下げる (重ねたままだと、縦書きの 1 行目の頭や、一致した文字が、検索バーに隠れる)
     */
    fun layoutFindArea() {
        if (!attached) return
        val web = webView()
        // 重ねない上のバーが縮んで隠れると、本文の箱の上端が画面の一番上になる。状態バーを残す設定では、ページが状態バーの下まで広がるので、
        // 検索バーが状態バーに潜らないよう (薄く見えて、押せない)、足りない分だけ下げる (バーの高さが変わるたびに呼ぶ)
        val headerH = if (topBar.header.visibility == View.GONE) 0 else topBar.header.height
        val top = if (topBar.scroll.overlaying) barOverPx else maxOf(barOverPx, fullscreen.statusScrimPx - headerH)
        (findBar.view.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
            if (lp.topMargin != top) { lp.topMargin = top; findBar.view.layoutParams = lp }
        }
        val want = if (findBar.isShowing) top + (FindBar.HEIGHT_DP * theme.dp).toInt() else 0
        (web.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
            if (lp.topMargin != want) { lp.topMargin = want; web.layoutParams = lp }
        }
    }

    /**
     * 重ねている上のバーの高さを、ページの CSS 変数 --nh-top-inset へ知らせる。ページ自身の上の列 (カクヨムの目次・ハンバーガー、保存した作品の上の帯) を、
     * バーの下へ下げるため (バーが出ている間だけ。隠れている間・重ねていないときは 0)。ページが変わると変数は消えるので、バーを出し入れするたびに送る
     */
    private var lastInsetCss = "" // 最後に送った --nh-top-inset の値
    private fun pushTopInset() {
        if (!attached) return
        val px = if (topBar.scroll.overlaying && !topBar.hidden) topBar.header.height else 0
        barOverPx = px
        layoutFindArea()
        val css = if (px > 0) "${Math.round(px / theme.dp)}px" else "0px"
        // 0 を続けて送らない (横書きでは毎回 0。<html> の変数を書くと、長いページ全体のスタイルを計算し直させる)。
        // 新しいページでは変数が無く、CSS の既定 (var(--nh-top-inset, 0px)) が 0 なので、送らなくても同じ
        val repeatZero = css == "0px" && lastInsetCss == "0px"
        lastInsetCss = css
        if (repeatZero) return
        webView().evaluateJavascript("document.documentElement&&document.documentElement.style.setProperty('--nh-top-inset','$css')", null)
    }

    // ---- 出し入れ ----

    /**
     * 「端からスワイプで表示」(settings.barEdge) の状態を、いまの画面に合わせる。オンなら、サイトのページもアプリ内のページ (リスト・設定) も隠しておく
     * (目印の棒かボタン・端のスワイプで出せる)。ページを開いた・バーの設定が変わったときに呼ぶ (高さが決まってから隠せるよう post する)
     */
    fun applyEdgeMode() {
        root.post { if (edgeOn) topBar.hideNow() else if (topBar.hidden) topBar.showNow(); updateHandle() }
    }

    /** バーを出す / 隠す (アニメーションつき) と、端の目印の更新 */
    fun setBar(shown: Boolean) {
        if (!shown && MainMenu.opened > 0) return // メニューを開いている間は、バーを隠さない
        if (shown) placeRail() // ボタンをドラッグして動かした位置は、保存データの変更の知らせを通らないので、出すたびに、ボタンの高さへ置き直す
        topBar.setShown(shown)
        updateHandle()
        pushTopInset()
    }

    /** 端の目印 (BarHandle) を、いまの設定とバーの状態に合わせる。左右のバーは、スクロールで隠れたときも目印を出す */
    fun updateHandle() {
        if (!attached) return
        handle.update()
        hintHiddenBar()
    }

    /**
     * 「端から表示」で、サイトのページでバーを隠したとき、初回だけ、出し方を知らせる (隠れていて、気づきにくいため)。
     * 小さなボタンのときは「押す・なぞって動かせる」、棒のときは「端からスワイプ」。一度出したら、もう出さない
     */
    private fun hintHiddenBar() {
        if (!edgeOn || !topBar.hidden || gate.app || handle.view.visibility != View.VISIBLE) return
        val prefs = activity.getSharedPreferences("hints", Context.MODE_PRIVATE)
        if (prefs.getBoolean("hiddenBar", false)) return
        prefs.edit().putBoolean("hiddenBar", true).apply()
        val button = cfg.barHidden() == "button"
        Messages.show(activity, if (button) "端の小さなボタンを押すと、タブバーが表示されます。ボタンは上下にドラッグして動かせます" else "端から内側へスワイプすると、タブバーが表示されます")
    }

    /** 画面のタッチ: 隠したバーは端からのスワイプで出し、出ているバーはページを触ったとき (端から出す設定) に引っ込める */
    fun onTouch(ev: MotionEvent) {
        if (!attached) return
        val pullable = (edgeOn || !topBar.onTop) && cfg.barSwipe()
        if (topBar.hidden) {
            if (pullable) {
                val top = ViewCompat.getRootWindowInsets(root)?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())?.top ?: 0
                edgeReveal.onTouch(ev, cfg.barPos(), activity.window.decorView.width, top, true)
            }
        } else if (edgeOn && ev.actionMasked == MotionEvent.ACTION_DOWN && topBar.overlayRail) {
            // 時間では引っ込めない。バーの外 (ページ) を触ったときと、下へスクロールしたときに引っ込める (ページへの操作はそのまま通す)
            val r = Rect()
            val inBar = topBar.railBox.getGlobalVisibleRect(r) && r.contains(ev.x.toInt(), ev.y.toInt())
            if (!inBar) setBar(false)
        }
    }

    // ---- スクロール ----

    /** いま、スクロールに合わせて上のバーを動かす画面か (onWebScroll が HeaderScroll に渡す条件と同じ) */
    fun followsScroll() =
        BarScrollRules.follows(gate.reader, mode.siteBarHidden, mode.expectVertical, edgeOn, topBar.onTop, scrollLocked())

    /** スクロールに合わせて上のバーを動かさない条件 (アプリ内の画面・設定がオフ・読み上げ中) */
    private fun scrollLocked() = BarScrollRules.locked(gate.app, cfg.hideBarOnScroll(), speaking())

    /** 指の動きは、WebView に渡す前に、上のバーへ先に使わせる (HeaderScroll.onTouch) */
    fun onContentTouch(ev: MotionEvent) {
        if (attached) topBar.scroll.onTouch(ev, followsScroll())
    }

    /** WebView がスクロールしたとき: 画面の種類と設定に合わせて、上のバー・左右のバーの出し入れを振り分ける */
    fun onWebScroll(scrollY: Int, oldY: Int) {
        if (!attached) return
        if (gate.reader) return // 読書画面の出し入れは reader.js (readerBar) が決める
        // 縦書きの話ページでバーを隠している間 (ui-vertical.js が決める): 本文は横にスクロールし、WebView の縦のスクロール量は 0 のまま。
        // そのまま HeaderScroll に渡すと「縦が 0 以下 = 先頭 = バーを出す」となり、どちらへ動かしても出てきてしまう
        if (mode.siteBarHidden || mode.expectVertical) return
        if (edgeOn) { // 端から出したバーは、ページを下へ動かし始めたら隠す
            if (!topBar.hidden && !speaking() && scrollY - oldY > 16 * theme.dp) setBar(false) // 読み上げ中は段落に合わせてページが動くので、隠さない (⋮ の「読み上げを止める」を押せるように)
            return
        }
        if (!topBar.onTop) { // 左右のバー (端から出す設定でないとき): いつも出す (左右では「スクロールで隠す」を選べない。隠したいときは「端から表示」)
            if (topBar.hidden) setBar(true)
            return
        }
        // 読み上げ中は段落に合わせてページが動き続けるので、バーを隠さない (⋮ の「読み上げを止める」を押せるように)
        topBar.scroll.onScroll(scrollY, oldY, locked = scrollLocked())
    }

    // ---- ページの JS から頼まれる出し入れ ----

    /** サイトの話ページ (縦書き) で、上部バーを隠す / 出す。保存した作品の読書画面と同じ動き (「スクロールで隠す」のときだけ隠す。「常に表示」なら出したまま)。左右のバー・端から出す設定のときは、何もしない */
    fun siteReaderBar(hide: Boolean) {
        if (mode.confirmSiteVertical()) { fullscreen.apply(); applyBarOverlay() } // 縦書きの話ページ。見込みは、ページが縦書きにしたと知らせてきた時点で確定に替わる。保存した作品の縦書きと同じく、切り欠きを避け、上のバーを本文に重ねる
        if (edgeOn || !topBar.onTop) return
        val real = hide && cfg.hideBarOnScroll() // 「常に表示」なら、ページが隠すと頼んでも、隠さない
        mode.siteBarHidden = real // 縦書きで隠している間は、保存データが変わっても (読書位置の保存など)、出し直さない (syncWithSettings)
        setBar(!real)
    }

    /** 読書画面で、上のバーを隠す / 出す (設定で「スクロールで隠す」がオフなら隠さない) */
    fun readerBar(hide: Boolean) {
        if (edgeOn) return // 隠すか出すかは、端からのスワイプが決める
        if (!hide && !topBar.onTop) return // 左右のバーは、上へスクロールしても勝手に出さない (出すのは、端のスワイプか目印)
        // 「常に表示」なら、縦書きでも隠さない (本文のバーだけを重ねて出し入れする。画面の高さが変わらず、縦書きが組み直されない)。左右のバー (端から出さないとき) は、いつも出す
        if (!hide) setBar(true) else if (gate.reader && cfg.hideBarOnScroll() && topBar.onTop) setBar(false)
    }
}
