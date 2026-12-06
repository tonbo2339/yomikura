package com.tonbo2339.yomikura

import android.view.View
import com.tonbo2339.yomikura.SiteConfig.HAMELN_MENU
import com.tonbo2339.yomikura.SiteConfig.KAKUYOMU_MENU
import com.tonbo2339.yomikura.SiteConfig.NAROU_MENU
import com.tonbo2339.yomikura.SiteConfig.NAROU_MYPAGE
import com.tonbo2339.yomikura.SiteConfig.R18_BOOKMARK_PLAIN
import com.tonbo2339.yomikura.SiteConfig.RANKING_SLOT

/**
 * サイトのタブを押したときのメニュー (トップページ / ランキング / 作品検索 / しおり・ブックマーク / マイページ) の項目と表示。
 * 項目の元は SiteConfig。ここは、設定のランキングの行き先への差し替えと、R18 のまとめ方、表示だけを持つ。
 */
class SiteMenus(private val theme: BarTheme, private val cfg: AppSettings, private val navigate: (String) -> Unit) {

    /** サイトのメニュー: 「ランキング」は設定の行き先へ差し替える。項目はどのサイトも同じ。 */
    fun forSite(key: String): List<MenuItem> {
        val base = when (key) {
            "hameln" -> HAMELN_MENU
            "kakuyomu" -> KAKUYOMU_MENU
            else -> NAROU_MENU
        }
        return base.map { if (it.url == RANKING_SLOT) MenuItem(it.kind, it.label, cfg.siteRanking(key)) else it }
    }

    /**
     * R18 のメニュー。サイト名のタブ (1 サイト) と、「なろう」の素早い 2 回タップ (表示中の R18 全部) で同じ項目を出す。
     * 複数サイトのときは「サイト名 + 項目名」で、項目ごとにまとめて並べる。しおり・ブックマークとマイページはなろうと共通。
     */
    fun r18(sites: List<SiteConfig.Site>): List<MenuItem> {
        val multi = sites.size > 1
        fun named(s: SiteConfig.Site, item: String) = if (multi) "${s.label} $item" else item
        return sites.map { MenuItem(MenuKind.HOME, named(it, "トップページ"), it.top) } +
            sites.map { MenuItem(MenuKind.RANKING, named(it, "ランキング"), cfg.siteRanking(it.key)) } +
            sites.map { MenuItem(MenuKind.SEARCH, named(it, "作品検索"), r18Search(it.key)) } +
            // ブックマーク・マイページは、R18 の 3 サイトで 1 つずつ (サイトでの呼び名どおり「X」を付けて、なろうのものと区別する)
            listOf(MenuItem(MenuKind.BOOKMARK, "Xブックマーク", R18_BOOKMARK_PLAIN),
                MenuItem(MenuKind.MYPAGE, "Xマイページ", NAROU_MYPAGE))
    }

    /** ノクターンなどの作品検索 (トップは /top/top/ なので、ホストから作る)。 */
    private fun r18Search(key: String) = "https://$key.syosetu.com/search/search/"

    /** メニューを出す: 記号付きの項目を並べ、選んだ URL を開く。 */
    fun show(anchor: View, entries: List<MenuItem>) {
        val items = entries.map { e -> MainMenu.Action(iconOf(e.kind), e.label) { navigate(e.url) } }
        // 3 サイト分まとめた R18 の一覧は、名前が長いので広めに
        theme.menu().show(anchor, top = emptyList(), groups = listOf(items), alignEnd = false, widthDp = if (entries.size > 5) 320 else 260)
    }

    /** 項目の種類から記号を選ぶ (「ノクターン ランキング」のように項目名が変わっても、種類で決まる)。 */
    private fun iconOf(kind: MenuKind): Int = when (kind) {
        MenuKind.HOME -> R.drawable.ic_home
        MenuKind.RANKING -> R.drawable.ic_trophy
        MenuKind.SEARCH -> R.drawable.ic_search
        MenuKind.MYPAGE -> R.drawable.ic_person
        MenuKind.BOOKMARK -> R.drawable.ic_book // しおり・ブックマーク・フォロー中の小説
    }

    /** 1 回タップで通常のメニュー、素早く 2 回タップで別のメニュー (2 回目を待つぶん少し遅れて開く)。2 回目のメニューが無ければ待たない。 */
    inner class DoubleTap(
        private val hasSecond: Boolean,
        private val second: () -> List<MenuItem>,
        private val first: () -> List<MenuItem>,
    ) : View.OnClickListener {
        private var pending: Runnable? = null

        override fun onClick(v: View) {
            pending?.let {
                v.removeCallbacks(it)
                pending = null
                show(v, second())
                return
            }
            if (!hasSecond) return show(v, first())
            val open = Runnable { pending = null; show(v, first()) }
            pending = open
            v.postDelayed(open, DOUBLE_TAP_MS)
        }
    }

    private companion object { const val DOUBLE_TAP_MS = 320L }
}
