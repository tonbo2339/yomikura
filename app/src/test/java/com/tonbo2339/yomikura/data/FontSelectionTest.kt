package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// FontSelection: フォントの選択の値から、追加したフォントの id を取り出す判定を検査する
class FontSelectionTest {
    // カスタムフォントの値 (custom:<id>) だけ id を返し、それ以外は null
    @Test
    fun idOfReturnsTheIdOnlyForCustomFonts() {
        assertEquals("0123456789ab", FontSelection.idOf("custom:0123456789ab"))
        for (v in listOf("site", "gothic", "mincho", "", null, "custom:", "custom:XYZ", "custom:0123456789AB", "custom:0123456789abc", "custom:../../x", "xcustom:0123456789ab")) {
            assertNull(v, FontSelection.idOf(v))
        }
    }
}
