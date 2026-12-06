package com.tonbo2339.yomikura

import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import androidx.core.graphics.ColorUtils

/**
 * 画面側 (上部バー・メニュー・シート・お知らせ) の見た目の決まり: 配色 (ライト / ダーク)・サイトの色・寸法の単位・押したときの形。
 * 色や形は、ここだけを直せば全部に効く。ほかの部品は BarTheme を受け取って、色を直接持たない。
 * 上部バーは暖かみのある黒 + 緑のアクセント。iOS のナビゲーションバー風に、ライトは明るい地 + 細い区切り線、ダークは黒系。サイトは色の点で見分ける。
 */
class BarTheme(private val ctx: Context) {

    data class Palette(val bg: Int, val divider: Int, val text: Int, val subtext: Int, val ripple: Int)

    /** dp → px の倍率 */
    val dp: Float by lazy { ctx.resources.displayMetrics.density }

    /** 端末のダークテーマか (アプリの設定 theme を含めて、いまの構成で判定する) */
    val isNight: Boolean
        get() = (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    /** 設定で選んだバーの背景色 (settings.barBg)。選んでいなければ null (テーマの既定)。MainActivity が設定から読む関数を入れる */
    var bgOverride: () -> Int? = { null }

    /** バーの地色が暗いか (状態バーの文字色・アイコンの色を決める)。背景色を選んでいればその明るさで、なければテーマで決める */
    val barDark: Boolean
        get() = bgOverride()?.let { ColorUtils.calculateLuminance(it) < 0.5 } ?: isNight

    val pal: Palette
        get() {
            val o = bgOverride() ?: return if (isNight) DARK else LIGHT
            // 選んだ地色に合わせて、文字・区切り線・押したときの色を、明るさで決める (暗い地は明るい文字、明るい地は暗い文字)
            val dark = ColorUtils.calculateLuminance(o) < 0.5
            val text = if (dark) DARK.text else LIGHT.text
            return Palette(
                o or 0xFF000000.toInt(),
                ColorUtils.blendARGB(o or 0xFF000000.toInt(), text, 0.2f) or 0xFF000000.toInt(),
                text,
                if (dark) DARK.subtext else LIGHT.subtext,
                if (dark) DARK.ripple else LIGHT.ripple,
            )
        }

    /** 押したときのリップル (mask の形に収まる)。 */
    fun ripple(mask: GradientDrawable, content: GradientDrawable? = null) =
        RippleDrawable(ColorStateList.valueOf(pal.ripple), content, mask)

    /** 端末の「アニメーションの倍率」が 0 でないか (0 のときは、バネの動きを出さない・跳ねさせない) */
    val animationsOn: Boolean
        get() = android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f

    /**
     * 押したとき縮み、離すとバネで戻る動きを v に付ける (DesignBookmark の Rubber dock を参考)。タップは邪魔しない (touch は消費しない)。
     * 端末の「アニメーションの倍率」が 0 のときは付けない。
     */
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    fun springPress(v: android.view.View, pressed: Float = 0.92f) {
        if (!animationsOn) return
        val spring = android.view.animation.OvershootInterpolator(3f)
        v.setOnTouchListener { view, e ->
            when (e.actionMasked) {
                android.view.MotionEvent.ACTION_DOWN -> view.animate().scaleX(pressed).scaleY(pressed).setDuration(80).setInterpolator(null).start()
                android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL ->
                    view.animate().scaleX(1f).scaleY(1f).setDuration(380).setInterpolator(spring).start()
            }
            false
        }
    }

    /** 角を丸めた一色の形 (丸いボタン・色の点・バッジ)。 */
    fun pill(color: Int) = GradientDrawable().apply { setColor(color); cornerRadius = 999 * dp }

    /** 下から出る選択のシートの配色。 */
    fun sheetColors() = BottomSheet.Colors(pal.bg, pal.divider, pal.text, pal.subtext, pal.ripple)

    /** メニュー (⋮・サイトのタブ) を、いまの配色で作る。 */
    fun menu(): MainMenu = pal.let { MainMenu(ctx, dp, it.bg, it.text, it.subtext, it.divider, it.ripple, reduced = !animationsOn) }

    companion object {
        private val LIGHT = Palette(0xFFF9F9F9.toInt(), 0xFFC6C6C8.toInt(), 0xFF1C1C1E.toInt(), 0x993C3C43.toInt(), 0x1F000000)
        private val DARK = Palette(0xFF1C1C1E.toInt(), 0xFF38383A.toInt(), 0xFFF2F2F7.toInt(), 0x99EBEBF5.toInt(), 0x33FFFFFF)

        /** 緑のアクセント (読み込みの線・バッジ・保存中・ボタン) */
        const val ACCENT = 0xFF2F8F5B.toInt()
        /** 保存の帯: 待ち・一時停止 */
        const val SAVE_WAIT = 0xFFE0A030.toInt()
        /** 保存の帯: 確認が必要 */
        const val SAVE_ALERT = 0xFFD04A3A.toInt()
        /** タブの背景をサイトの色で塗るときの濃さ (アルファ) */
        const val TINT_ALPHA = 0x2E000000

        /** サイトの色 (タブの点・シートの見出し)。設定で選んだ色が無いときの既定。 */
        const val NAROU = 0xFF4A8FE0.toInt()
        const val R18 = 0xFFD9529A.toInt()
        const val HAMELN = 0xFFE07B3C.toInt()
        const val KAKUYOMU = 0xFF22B3A4.toInt()

        /** サイトのキー → 既定の色 (R18 の 3 サイトは共通) */
        fun siteColor(key: String): Int = when (key) {
            "narou" -> NAROU
            "hameln" -> HAMELN
            "kakuyomu" -> KAKUYOMU
            else -> R18
        }
    }
}
