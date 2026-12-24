package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Test

// BackNav: 戻るで何歩戻るか (エラー画面と、読み込み直して並んだ同じ URL を飛ばす) を検査する
class BackNavTest {
    private val list = "https://yomikura.local/list.html"
    private val ep4 = "https://ncode.syosetu.com/n1234ab/4/"
    private val ep5 = "https://ncode.syosetu.com/n1234ab/5/"
    private val err = "https://yomikura.local/error.html?u=https%3A%2F%2Fncode.syosetu.com%2Fn1234ab%2F5%2F&m=x"

    @Test
    fun ordinaryPageGoesBackOneStep() {
        assertEquals(1, BackNav.steps(listOf(list, ep4, ep5), 2))
    }

    // エラー画面からは、失敗したページを飛ばして 2 歩
    @Test
    fun errorPageSkipsTheFailedPage() {
        assertEquals(2, BackNav.steps(listOf(list, ep4, ep5, err), 3))
    }

    // 「もう一度読み込む」で、失敗したときの記録と同じ URL が並んだら、それも飛ばす
    @Test
    fun reloadedDuplicateIsSkipped() {
        assertEquals(2, BackNav.steps(listOf(list, ep4, ep5, ep5), 3))
    }

    // アプリ内ページは、同じ URL のまま履歴に積む (設定の中のページ・リストのシート・選択メニュー) ので、1 歩だけ戻る。
    // 飛ばすと、リストのシートを「戻る」で閉じたときにアプリが終わる (v1.4.11〜1.4.13 の不具合)
    @Test
    fun appPagesPushTheSameUrl() {
        val settings = "https://yomikura.local/settings.html"
        assertEquals(1, BackNav.steps(listOf(list, list), 1))
        assertEquals(1, BackNav.steps(listOf(list, settings, settings), 2))
        assertEquals(1, BackNav.steps(listOf(list, settings, settings, settings), 3))
    }

    // 飛ばした先が無い (ほかのアプリのリンクで開いて失敗した直後など) か、履歴の先頭なら 0 (= アプリを閉じる)
    @Test
    fun nothingBeforeMeansZero() {
        assertEquals(0, BackNav.steps(listOf(ep5, err), 1))
        assertEquals(0, BackNav.steps(listOf(ep5, ep5), 1))
        assertEquals(0, BackNav.steps(listOf(list), 0))
        assertEquals(0, BackNav.steps(emptyList(), -1))
    }

    // 進む側の履歴 (いまより後ろ) は見ない。URL が分からない記録は、ふつうに 1 歩
    @Test
    fun forwardEntriesAndUnknownUrlsAreIgnored() {
        assertEquals(1, BackNav.steps(listOf(list, ep4, ep5, ep5), 2))
        assertEquals(1, BackNav.steps(listOf(list, null), 1))
        assertEquals(1, BackNav.steps(listOf(null, null), 1))
    }
}
