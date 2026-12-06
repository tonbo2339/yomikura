package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// TabLayout: タブの名前を、幅に合わせて 1 行か 2 行に割る処理を検査する
class TabLayoutTest {
    // 1 文字 = sp と同じ幅
    private val measure = { s: String, sp: Float -> s.length * sp }

    // 小さい仮名 (ー など) が 2 行目の頭に来ないように割る
    @Test
    fun splitAvoidsSmallCharAtLineHead() {
        assertEquals(listOf("ムーン", "ライト"), TabLayout.split("ムーンライト"))
        assertEquals(listOf("ノク", "ターン"), TabLayout.split("ノクターン")) // 2 行目が「ー」で始まらないよう前へずらす
        assertEquals(listOf("あ", ""), TabLayout.split("あ"))
    }

    // 短いラベルは、文字の大きさを変えずに 1 行に収める
    @Test
    fun shortLabelsStayOnOneLine() {
        val (sp, texts) = TabLayout.oneRowText(listOf("なろう", "カクヨム"), 100f, measure)
        assertEquals(13f, sp, 0.001f)
        assertEquals(listOf("なろう", "カクヨム"), texts)
    }

    // 長いラベルは、文字を小さくして 2 行に折り返す
    @Test
    fun longLabelsWrapToTwoLines() {
        // 8 文字が 9sp でも入らない幅 (room 50) → 2 行
        val (sp, texts) = TabLayout.oneRowText(listOf("なろう", "ミッドナイトです"), 50f, measure)
        assertTrue(sp in 8f..12f)
        assertTrue(texts[1].contains("\n"))
    }
}
