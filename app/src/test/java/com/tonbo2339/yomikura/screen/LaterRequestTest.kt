package com.tonbo2339.yomikura

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 「後で読む」の 1 回限りの予約 (LaterRequest): 利用者が選んだ作品のページだけが、1 回だけ受け取れる。 */
class LaterRequestTest {
    private var t = 1_000L
    private val work = "https://ncode.syosetu.com/n1234ab/"

    @Test fun `予約が無ければ、#nh-later を付けて開いただけでは追加しない`() {
        assertFalse(LaterRequest { t }.take(work))
    }

    @Test fun `選んだ作品のページは 1 回だけ受け取れる`() {
        val r = LaterRequest { t }
        r.put("$work#nh-later")
        assertTrue(r.take("https://ncode.syosetu.com/n1234ab")) // 末尾の / の付け外し
        assertFalse(r.take(work)) // 2 回目は無い
    }

    @Test fun `別の作品のページは受け取れず、予約は残る`() {
        val r = LaterRequest { t }
        r.put(work)
        assertFalse(r.take("https://ncode.syosetu.com/n9999zz/"))
        assertTrue(r.take(work))
    }

    @Test fun `なろうの ncode と novel18 の転送 (R18 の作品) を超えても受け取れる`() {
        val r = LaterRequest { t }
        r.put("https://ncode.syosetu.com/n2985nd/")
        assertTrue(r.take("https://novel18.syosetu.com/n2985nd/"))
        r.put("https://novel18.syosetu.com/n9669bk/1/")
        assertTrue(r.take("https://ncode.syosetu.com/n9669bk/1/"))
    }

    @Test fun `ハーメルンの R18 のホストと、作品コードの大文字も同じ作品として受け取れる`() {
        val r = LaterRequest { t }
        r.put("https://h.syosetu.org/novel/123/")
        assertTrue(r.take("https://syosetu.org/novel/123/"))
        r.put("https://ncode.syosetu.com/N1234AB/")
        assertTrue(r.take(work))
    }

    @Test fun `ほかのホストの同じパスは受け取れない`() {
        val r = LaterRequest { t }
        r.put(work)
        assertFalse(r.take("https://novelcom.syosetu.com/n1234ab/"))
        assertFalse(r.take("https://kakuyomu.jp/n1234ab/"))
    }

    @Test fun `古い予約は使わない`() {
        val r = LaterRequest { t }
        r.put(work)
        t += LaterRequest.TTL_MS + 1
        assertFalse(r.take(work))
    }
}
