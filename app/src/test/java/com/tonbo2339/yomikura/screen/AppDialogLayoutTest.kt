package com.tonbo2339.yomikura

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// AppDialogLayout: ダイアログのボタンの並べ方 (横 / 縦) と、出入りの姿の計算を検査する
class AppDialogLayoutTest {
    // 横に同じ幅で並べたときの 1 つの幅: 間 (gap) を引いて、数で割る
    @Test fun cellWidthSplitsEvenly() {
        assertEquals(300, AppDialogLayout.cellWidth(1, 300, 8))
        assertEquals(146, AppDialogLayout.cellWidth(2, 300, 8))
        assertEquals(94, AppDialogLayout.cellWidth(3, 300, 8))
        assertEquals(0, AppDialogLayout.cellWidth(0, 300, 8))
        assertEquals(0, AppDialogLayout.cellWidth(3, 10, 8)) // 間だけで幅を超えても、負にしない
    }

    // どのボタンも 1 つ分の幅に収まれば、横に並べる
    @Test fun rowWhenEveryButtonFits() {
        assertTrue(AppDialogLayout.fitsInRow(listOf(120, 146), 300, 8))
        assertTrue(AppDialogLayout.fitsInRow(listOf(300), 300, 8))
        assertTrue(AppDialogLayout.fitsInRow(emptyList(), 300, 8))
    }

    // 1 つでも入りきらなければ (文字が大きい・名前が長い)、縦に積む。合計の幅では決めない
    @Test fun stackWhenAnyButtonDoesNotFit() {
        assertFalse(AppDialogLayout.fitsInRow(listOf(60, 147), 300, 8))
        assertFalse(AppDialogLayout.fitsInRow(listOf(90, 90, 95), 300, 8))
        assertFalse(AppDialogLayout.fitsInRow(listOf(301), 300, 8))
    }

    // 出入りの姿: 閉じているときは少し小さく・透明・下、出ているときは等倍・不透明・定位置
    @Test fun poseAtTheEnds() {
        val closed = AppDialogLayout.pose(0f)
        assertEquals(0.92f, closed.scale, 1e-6f)
        assertEquals(0f, closed.alpha, 0f)
        assertEquals(1f, closed.rise, 0f)
        val open = AppDialogLayout.pose(1f)
        assertEquals(1f, open.scale, 1e-6f)
        assertEquals(1f, open.alpha, 0f)
        assertEquals(0f, open.rise, 0f)
    }

    // バネが行き過ぎたとき: 大きさと位置は少し行き過ぎてよいが、濃さは 0〜1 に収める
    @Test fun poseClampsOnlyAlpha() {
        val over = AppDialogLayout.pose(1.05f)
        assertTrue(over.scale > 1f)
        assertTrue(over.rise < 0f)
        assertEquals(1f, over.alpha, 0f)
        assertEquals(0f, AppDialogLayout.pose(-0.1f).alpha, 0f)
    }
}
