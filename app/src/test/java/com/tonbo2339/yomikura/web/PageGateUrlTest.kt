package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * PageGate の決まり: 扱いを上げるのは確定 (commit = onPageStarted) だけで、移動の途中は前と次の低いほう。
 * 認証アプリのコードを渡す判定 (totpUrl) は、確定したページの URL だけ (移動の途中・履歴の書き換えでは渡さない)。
 * (セキュリティ監査 2026-12-13 の指摘: ダウンロード・移動の取りやめ・遅れた onPageFinished・pushState で扱いが上がっていた)
 */
class PageGateUrlTest {
    private val input = "https://syosetu.com/user2stepauth/totpinput/authtoken/AbC/"
    private val other = "https://kakuyomu.jp/"
    private val list = "https://yomikura.local/list.html"
    private val offSite = "https://example.com/"

    @Test fun `commit で信頼とURLが決まり、移動が始まると認証アプリのコードは渡さない`() {
        val g = PageGate()
        g.commit(input)
        assertTrue(TotpPages.isLoginInput(g.totpUrl))
        g.begin(other) // 信頼するほかのサイトへ移る途中: どちらの文書が呼んでいるか分からない
        assertTrue(g.pending)
        assertEquals("", g.totpUrl)
        assertEquals(other, g.url) // 目安の URL は先に進む
        assertTrue(g.page.trusted) // 信頼の扱い (保存データ) は、確定までそのまま
    }

    @Test fun `ログイン画面へ移る途中の前のページには、コードを渡さない`() {
        val g = PageGate()
        g.commit(other)
        g.begin(input) // カクヨムのページがなろうのログイン画面へ移る (確定の前は、カクヨムの文書がまだ動いている)
        assertEquals("", g.totpUrl)
        g.commit(input) // 確定したら渡す
        assertTrue(TotpPages.isLoginInput(g.totpUrl))
    }

    @Test fun `履歴の書き換え (pushState) では、認証アプリのコードを渡す URL は変わらない`() {
        val g = PageGate()
        g.commit("https://syosetu.com/")
        g.navigating(input) // 同じサイトの別のページが、ログイン画面のパスに書き換える
        assertEquals(input, g.url)
        assertFalse(TotpPages.isLoginInput(g.totpUrl))
    }

    @Test fun `信用しないページへ移る間は URL が空で、navigating では開け直さない`() {
        val g = PageGate()
        g.commit(input)
        g.begin(offSite)
        g.close()
        assertEquals("", g.url)
        g.navigating(input) // 閉じたあとの遅れた知らせ
        assertEquals("", g.url)
        assertFalse(g.trusted)
        g.commit(other) // 新しいページが確定したら、また決まる
        assertEquals(other, g.url)
        assertFalse(g.closedForNavigation)
        assertFalse(g.pending)
    }

    @Test fun `null の URL は空にする`() {
        val g = PageGate()
        g.commit(input)
        g.navigating(null)
        assertEquals("", g.url)
        g.commit(null)
        assertEquals("", g.totpUrl)
        assertFalse(g.trusted)
    }

    @Test fun `アプリ内ページから対応サイトへ移るときは、読み込みの前にアプリ内ページの扱いを外す`() {
        val g = PageGate()
        g.commit(list)
        assertTrue(g.app)
        g.begin(other)
        g.leaveApp(other)
        assertFalse(g.app) // 全データの削除などは、もう使えない
        assertTrue(g.trusted) // 保存データ (読書位置など) は対応サイトとして使える
        assertEquals(other, g.url)
        assertTrue(g.closedForNavigation)
        g.commit(other)
        assertFalse(g.closedForNavigation)
    }

    @Test fun `アプリ内ページを読み込む途中のダウンロード・取りやめで、今のサイトのページにアプリの扱いを渡さない`() {
        // 指摘 F-07750cd313: loadUrl(アプリ内ページ) の途中、WebView.url は行き先のアプリ内ページを返す
        val g = PageGate()
        g.commit(other)
        g.begin(list)
        g.restore(list) // ダウンロードのリスナー・移動の取りやめが、WebView.url (= 行き先) で戻そうとする
        assertFalse(g.app)
        assertTrue(g.trusted) // 今のページ (カクヨム) の扱いには戻る (読書位置は書ける)
        assertTrue(g.pending) // 見えている URL が確定したページと違うので、移動の途中のまま
    }

    @Test fun `確定の知らせが遅れていても、取りやめで前のアプリ内ページの扱いに上げない`() {
        // 新しい (信用しない) 文書がすでに確定しているのに、onPageStarted がまだ届いていない間の取りやめ
        val g = PageGate()
        g.commit(list)
        g.begin(offSite)
        g.close()
        g.restore(offSite) // WebView.url はもう新しい文書
        assertFalse(g.app)
        assertFalse(g.trusted)
    }

    @Test fun `今のページのままの取りやめなら、そのページの扱いに戻り、移動の途中も終わる`() {
        val g = PageGate()
        g.commit(list)
        g.begin(offSite)
        g.close()
        g.restore(list) // 止めたリンク (信用しないページ): WebView.url は今のアプリ内ページのまま
        assertTrue(g.app)
        assertFalse(g.pending)
        assertEquals(list, g.url)
    }

    @Test fun `onPageFinished の URL では扱いを下げるだけで、上げない`() {
        val g = PageGate()
        g.commit(other)
        assertFalse(g.lower(list)) // 前のアプリ内ページの遅れた知らせでも、アプリの扱いにしない
        assertFalse(g.app)
        assertTrue(g.trusted)
        assertTrue(g.lower(offSite)) // 転送で信用しないサイトに着いていたら下げる
        assertFalse(g.trusted)
    }

    @Test fun `最初のページは確定の前に扱いを決めるが、認証アプリのコードはまだ渡さない`() {
        val g = PageGate()
        g.firstLoad(input)
        assertTrue(g.trusted)
        assertEquals("", g.totpUrl)
        g.commit(input)
        assertTrue(TotpPages.isLoginInput(g.totpUrl))
    }
}
