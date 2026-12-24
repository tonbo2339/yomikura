package com.tonbo2339.yomikura

/**
 * 版 (flavor) ごとに中身が違う機能の窓口。共通のコードはここだけを見て、版の違いを知らない。
 * 実体は版ごとの `Edition` (その版のフォルダ src/<版> に、同じ名前で置く)。
 */

/** 通信先のホストを止めるか。公開版は何も止めない */
fun interface HostFilter {
    /** host を通信させないなら true */
    fun shouldBlock(host: String?): Boolean
}

/** 版によってだけある連携。公開版は何もしない */
interface ExtraHooks {
    /** 画面を開いたとき、時期なら連携先へ送る */
    fun autoIfDue()

    /** 画面が裏に回るとき (連携先へ、今の状態を送っておく)。既定は何もしない */
    fun onBackground() {}
    /** アプリ内ページの JS が保存データを書いたあと (リスト・お気に入り・ミュートの操作など。読書位置を書くサイトのページでは呼ばない)。既定は何もしない */
    fun onAppPageWrote() {}

    /** 画面を閉じるとき (画面への知らせの受け口を外す。閉じた画面を残さないため)。既定は何もしない */
    fun onDestroy() {}
}
