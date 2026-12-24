package com.tonbo2339.yomikura

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/**
 * 本文の読み上げ (Android の音声合成)。ページの JS が段落に分けた本文 (reader.js の nhTtsParagraphs) を受け取り、順に読む。
 * 読み始める段落ごとに、ページの JS (nhTtsMark) で色をつけて画面に出す。読み終わる・止める・エラーで onState(false)。
 *
 * - 日本語の声が無い端末では、始められない (理由を返す)。声は端末の設定 (音声合成の出力) のものを使う
 * - 別のページへ移る・アプリを閉じるときは、呼ぶ側 (MainActivity) が stop / shutdown する。画面を消しても読み続けられる (前景サービス ReadAloudService が支える)
 * - 一時停止は、音声合成を止めて、いまの段から読み直す (音声合成には途中の一時停止が無いため)
 * - run = ページの JS を実行する (画面のスレッドで)。onState(読んでいるか) は画面のスレッドで呼ぶ (post)
 */
class ReadAloud(
    private val ctx: Context,
    private val run: (String) -> Unit,
    private val post: (() -> Unit) -> Unit,
    private val onState: (Boolean) -> Unit,
    private val onProblem: (String) -> Unit,
    /** 一時停止したか・再開したか (画面のスレッドで呼ぶ) */
    private val onPaused: (Boolean) -> Unit = { },
    /** 最後の段まで読み終わった (止めた・エラーではない)。画面のスレッドで、読んでいない状態 (onState(false)) にする直前に呼ぶ。次の話へ続けるかを決めるのに使う */
    private val onEnded: () -> Unit = { },
) {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var pending: Pair<List<TtsChunker.Chunk>, Float>? = null
    @Volatile private var chunks: List<TtsChunker.Chunk> = emptyList() // 音声合成の知らせ (別のスレッド) からも読む
    @Volatile private var gen = 0 // 読み始めるたびに増やす。止めた前の読み上げの終了通知を、今のものと取り違えない
    private val speakingFlag = java.util.concurrent.atomic.AtomicBoolean(false)
    val speaking: Boolean get() = speakingFlag.get()

    /** 読んでいる段の番号 (chunks の中)。一時停止のあと、ここから読み直す */
    @Volatile private var cursor = 0
    @Volatile private var lastRate = 1f
    @Volatile var paused = false
        private set

    /** 読み始める。始められないときは理由 (画面に出す文) を返す。rate = 速さ (1.0 が標準) */
    fun start(paragraphs: List<String>, rate: Float): String? {
        // 前に使えなかったときも、押されたらもう一度準備から試す (あとから日本語の声を入れた、など。fail で tts を片付けてある)。使えなければ onProblem で知らせる
        val list = TtsChunker.chunk(paragraphs)
        if (list.isEmpty()) return "読み上げられる本文がありません"
        stop()
        if (tts == null) {
            pending = list to rate
            tts = TextToSpeech(ctx.applicationContext) { status -> post { onInit(status) } }
        } else if (ready) {
            speak(list, rate)
        } else {
            pending = list to rate // 準備の途中。準備ができたら読み始める
        }
        return null
    }

    /** 音声合成の準備ができたとき: 日本語の声を設定し、発話の知らせを受ける。使えなければ理由を知らせて終える */
    private fun onInit(status: Int) {
        val t = tts ?: return
        if (status != TextToSpeech.SUCCESS) { fail("音声合成を使えませんでした (Android の設定の「音声合成の出力」を確かめてください)"); return }
        // 日本語の声があるか確かめる (無ければ、端末の設定で入れてもらう)
        val r = t.setLanguage(Locale.JAPANESE)
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
            fail("日本語の音声データがありません (Android の設定の「音声合成の出力」で、日本語の音声データをインストールしてください)"); return
        }
        // 段の始まり・終わり・失敗の知らせを受けて、色と読み上げの状態を直す (知らせは音声合成のスレッドから来る)
        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                val i = indexOf(utteranceId) ?: return
                val c = chunks.getOrNull(i) ?: return
                cursor = i
                // 同じ段落の続きなら、色を付け直さない
                if (i == 0 || chunks.getOrNull(i - 1)?.para != c.para) post { run("window.nhTtsMark && nhTtsMark(${c.para})") }
            }
            override fun onDone(utteranceId: String?) {
                if (indexOf(utteranceId) == chunks.size - 1) finish(natural = true)
            }
            @Suppress("OVERRIDE_DEPRECATION") // 非推奨だが abstract なので実装が必須 (errorCode 付きの新形式は任意)
            override fun onError(utteranceId: String?) {
                if (indexOf(utteranceId) == null) return
                tts?.stop() // 途中の段で失敗したとき、続きの段を話し続けないように (画面は「読んでいない」になるため)
                finish()
            }
        })
        ready = true
        pending?.let { (list, rate) -> pending = null; speak(list, rate) }
    }

    /** 段の列を順に音声合成へ渡して、読み始める。発話 id に世代 (gen) と段の番号を付ける */
    private fun speak(list: List<TtsChunker.Chunk>, rate: Float) {
        val t = tts ?: return
        chunks = list
        gen++
        cursor = 0
        lastRate = rate
        paused = false
        t.setSpeechRate(rate.coerceIn(0.5f, 3.0f))
        speakingFlag.set(true)
        post { onState(true) }
        list.forEachIndexed { i, c -> t.speak(c.text, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "g$gen-c$i") }
    }

    /** 今の読み上げの発話 id から段の番号を取り出す。前の読み上げのものなら null */
    private fun indexOf(utteranceId: String?): Int? {
        val id = utteranceId ?: return null
        if (!id.startsWith("g$gen-c")) return null
        return id.removePrefix("g$gen-c").toIntOrNull()
    }

    /** 使えないとき: 音声合成を片付け、理由を onProblem で知らせて、読み上げを終える */
    private fun fail(message: String) {
        pending = null
        tts?.shutdown(); tts = null; ready = false
        post { onProblem(message) }
        finish()
    }

    /** 読み終わった・止めた・エラー: 色を消して、読んでいない状態に */
    private fun finish(natural: Boolean = false) {
        paused = false
        if (!speakingFlag.compareAndSet(true, false)) return // 読み終わりとエラーが重なっても、1 回だけ
        post { run("window.nhTtsMark && nhTtsMark(-1)"); if (natural) onEnded(); onState(false) }
    }

    /** 一時停止する (読んでいなければ何もしない)。止めた前の発話の終了通知は、世代 (gen) を進めて無視する */
    fun pause() {
        if (!speakingFlag.get() || paused) return
        paused = true
        gen++
        tts?.stop()
        post { onPaused(true) }
    }

    /** 一時停止から、いま読んでいた段の先頭から読み直す */
    fun resume() {
        if (!speakingFlag.get() || !paused) return
        val rest = chunks.drop(cursor)
        if (rest.isEmpty()) { finish(); return }
        speak(rest, lastRate)
        post { onPaused(false) }
    }

    /** 読み上げを止める (待っている段も捨てる)。色も消す */
    fun stop() {
        pending = null
        tts?.stop()
        finish()
    }

    /** アプリを閉じるとき */
    fun shutdown() {
        stop()
        tts?.shutdown()
        tts = null
        ready = false
    }
}
