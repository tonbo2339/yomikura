package com.tonbo2339.yomikura

import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat

/**
 * 画面 (MainActivity) を作れなかったときに出す、WebView を使わない画面。
 * WebView は、端末の「Android System WebView」の更新の途中や、無効にされているときに作れない (作ると例外になり、アプリごと落ちる)。
 * 落ちる代わりにここへ移り、「再試行」で画面を作り直す。保存データには触らない。
 */
class StartupErrorActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 状態バーの文字の色を背景に合わせる (明るい背景で白い文字になり、時刻などが見えなかった)
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = !night
        val pad = dp(24)
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(pad, pad, pad, pad)
            addView(TextView(context).apply {
                text = TITLE
                setTextAppearance(android.R.style.TextAppearance_Material_Title) // 濃い色・太め (標準の TextView は薄い灰色)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
                gravity = Gravity.CENTER
            })
            addView(TextView(context).apply {
                text = MESSAGE
                setTextAppearance(android.R.style.TextAppearance_Material_Body1)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
                gravity = Gravity.CENTER
                setPadding(0, dp(12), 0, dp(20))
            })
            addView(Button(context).apply {
                text = RETRY
                setOnClickListener { retry() }
            })
        })
    }

    /** 画面を作り直す (MainActivity は singleTask なので、残っていればそれが前に出る) */
    private fun retry() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val TITLE = "ブラウザ機能 (WebView) が使えません"
        const val MESSAGE = "端末の「Android System WebView」が更新中、または無効になっている可能性があります。更新中の場合は少し待ってから、無効になっている場合は端末の設定で有効にしてから、もう一度お試しください。"
        const val RETRY = "もう一度試す"

        /** この画面へ移る (呼び出し側は、このあと自分を閉じる) */
        fun open(ctx: Context) {
            ctx.startActivity(Intent(ctx, StartupErrorActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}
