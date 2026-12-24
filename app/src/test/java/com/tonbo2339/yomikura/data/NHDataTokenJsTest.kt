package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 合言葉を入れる JS の形 (NHData.siteOnly・tokenJs・appTokenJs)。動き (iframe・ほかのホスト・メソッドの差し替えで入らないこと) は
 * JS のテスト token-guard.test.mjs が、同じ文字列を実際に動かして確かめる (片方を変えたら両方直す)。
 */
class NHDataTokenJsTest {
    private val expected = "(function(){var h=location.hostname,t=function(s){var n=h.length-s.length,i=0;if(n<1)return false;" +
        "for(;i<s.length;i++)if(h[n+i]!==s[i])return false;return true};" +
        "if(window.top===window&&location.protocol===\"https:\"&&(h===\"syosetu.com\"||t(\".syosetu.com\")||h===\"syosetu.org\"||t(\".syosetu.org\")||h===\"kakuyomu.jp\"||t(\".kakuyomu.jp\")))window.__nhT=\"TOKEN\";})();\n"

    @Test fun `siteOnly は token-guard のテストと同じ JS を作る`() {
        assertEquals(expected, NHData.siteOnly("window.__nhT=\"TOKEN\";"))
    }

    @Test fun `サイトの合言葉は確かめの中にだけあり、ページが差し替えられるメソッドを使わない`() {
        val js = NHData.tokenJs
        assertTrue(js.startsWith("(function(){"))
        assertTrue(js.contains("window.top===window"))
        assertTrue(js.contains(NHData.token))
        for (m in listOf(".endsWith(", ".includes(", ".indexOf(", ".test(", ".slice(", ".substring(", "RegExp", ".call(", ".apply(")) {
            assertFalse(m, js.contains(m))
        }
    }

    @Test fun `NSFW モードは本物の true と false だけを読み、文字列は既定値 (JS の nsfwOn と同じ)`() {
        assertTrue(NHData.nsfwOn(org.json.JSONObject().put("nsfw", true)))
        assertFalse(NHData.nsfwOn(org.json.JSONObject().put("nsfw", false)))
        assertEquals(Edition.R18_OPT_IN, NHData.nsfwOn(org.json.JSONObject().put("nsfw", "false")))
        assertEquals(Edition.R18_OPT_IN, NHData.nsfwOn(org.json.JSONObject()))
        assertEquals(Edition.R18_OPT_IN, NHData.nsfwOn(null))
    }

    @Test fun `アプリ内ページの合言葉は、最上位のフレームのアプリ内ページだけ`() {
        val js = NHData.appTokenJs
        assertTrue(js.startsWith("if(window.top===window&&location.protocol===\"https:\"&&location.hostname===\"yomikura.local\")"))
        assertTrue(js.contains(NHData.token))
    }
}
