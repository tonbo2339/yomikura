// 各サイトのページの作り (CSS のセレクター) をここに集めた。サイトが作りを変えて、隠れるはずのものが出た / 出るはずのものが消えた
// ときは、まずこのファイルだけを直す。ロジックは含めない (early.js = 描画前に CSS を入れる、ui.js = 畳む欄のボタン、各アダプター = 一覧の読み取り)。
//
//  hide   = 常に隠すもの (アプリ宣伝など)。CSS のルールそのもの (末尾の {display:none!important} まで書く)
//  bars   = ヘッダー・フッター (とその分の余白)。読書ページ (episode) のときだけ隠し、ほかのページ (トップ・一覧・作品の目次・作者ページ) では出す。
//           書き方は hide と同じ。ページ内の移動 (カクヨム) でも、移るたびに early.js が切り替える
//  dark   = ダークテーマのときだけ効かせる CSS (@media (prefers-color-scheme:dark) まで書く。サイトの色が暗い地で読みにくいときの上書き)
//  fit    = サイトの固定の部品が、アプリの部品 (下の絞り込み .nh-filter など) と重なるときや、アプリの文字の大きさ (端末の設定) で
//           はみ出すときに、直す CSS (ルールそのもの。いつも効かせる)
//  stick  = 画面の上に固定・追従する部品 (ヘッダー・タブ) のセレクター。ページが状態バーの下に潜った分だけ下げる (ui/ui-stick.js。
//           「状態バーを残して広げる」で上のタブバーを隠すと、ページが画面の一番上まで上がり、ヘッダーの上の段が時計の後ろに隠れるため)
//  episode = 読書ページ (話ページ) の pathname
//  body   = 本文。box = 文字サイズの対象、text = フォント・行間・文字色 (背景色。site/readbg.js) の対象。ページの地・白い面・その上の文字は、セレクターを持たず ui/ui-readbg.js が判定する
//  still  = 終わらない CSS アニメーションを止める要素 (セレクター。画面の外の見えないスピナーなど。WebView が一色のまま残る件の対処)
//  fold   = 話ページの下で普段は畳む欄 (開閉のボタンは ui.js)。comments = 感想・レビュー、recommend = おすすめ、links = 作者ページ・共有など、
//           reactions = ポイント・リアクション (なろうのポイント ★・顔文字)
//           (空文字なら、そのサイトには無い / 畳む必要が無い)。設定 foldComments / foldRecommend / foldLinks / foldReactions で切り替わる
//
// ブラウザの DevTools (CDP) で確かめるときは、実機の WebView の UA で開くこと (特に R18 は UA で作りが変わる)。
window.NH_SITES = {
  // ハーメルン: 感想の一覧はページの中に出ない (「感想を書く」などのリンクだけ) ので fold.comments は無い。
  // 最終話だけ、下に「読者層が似ている作品」(おすすめ。#ss の中の ul.entry > li.id5) と、#ss の外 (ページ末尾の body 直下) に「この作品が紹介された捜索」(同じ ul.entry > li.id5) が付く。目次ページの話の一覧も同じ ul.entry なので、li.id5 で絞らないと一覧まで畳まれる。話ページの下の Xで読了報告・アプリでシェア・感想を書く・評価する・推薦する は、
  // id もクラスも無い div なので、中のリンク (a.tweetbtn / a.sharebtn / a.linkbutton) を持つ #ss 直下の div で指定する
  hameln: {
    hide: '',
    bars: '#header,#footer,#nav2+br{display:none!important}',
    // ダークテーマ: 上のメニューの帯はベージュのグラデーション (自動ダークは反転しない) に白い字で弱い → 濃い灰色に。トップの告知の見出しも明るく
    // 2026-11-17 (検索ページを実機で測った。いずれも 2.3〜4.5:1 で足りなかった。暗い地は自動ダークに反転されずそのまま出る):
    // 案内文字 (#757575 → 3.5:1)、検索ボタンの白い虫めがね (明るい灰色 #aaa の地 → 2.3:1)、「▼絞り込み」「▼除外設定」の白字 (#777 の地 → 4.49:1)
    dark: '@media (prefers-color-scheme:dark){#header ul.nl{background:#2c2c30!important}.section.emphasis h2{color:#ffd98a!important}' +
      '::placeholder{color:#c4c4c4!important}#search_button button{background:#4a4a4a!important}.filtercontent_trigger,.excludecontent_trigger{background:#5c5c5c!important}}',
    episode: /^\/novel\/\d+\/\d+\.html/,
    // 作品のトップ。短編 (と 1 話だけの作品) は、ここに本文が出る。本文の囲みがあれば、話ページと同じ扱い (early.js)。連載の目次には本文の囲みが無い
    workRoot: /^\/novel\/\d+\/?$/,
    body: { box: '#honbun,#maegaki,#atogaki', text: '#honbun,#honbun p,#maegaki,#maegaki p,#atogaki,#atogaki p' },
    fold: { comments: '', recommend: '#ss > ul.entry:has(> li.id5),body > ul.entry:has(> li.id5)', links: '#ss > div:has(> a.tweetbtn),#ss > div:has(> a.sharebtn),#ss > div:has(> a.linkbutton)' },
  },

  // カクヨム: 話ページの下 (#episodeFooter) は「次のエピソード」と応援ボタンがあるので残し、その中の「アプリで次のエピソードを読む」だけ隠す。
  // クラス名はハッシュ付きなので、前方一致 ([class*=]) で拾う。応援コメントはもともとボタンの奥に畳まれているので fold.comments は無い
  // (話ページの下 #episodeFooter の id は安定している)
  kakuyomu: {
    hide:
      '#contentMain-readNextEpisodeWithApp,' +
      // ビューワー設定のパネルは、操作設定の欄だけ残す。文字サイズ・背景色・フォント・組み方向は、アプリの表示の設定 (TT。ui/ui-viewer.js) が持つので隠す
      '.widget-displaySetting,[class*="widget-displaySetting-fontFamily"],.js-episode-setting-tab-cont ul>li:first-child,' +
      // トップの告知バナー
      '#banners,' +
      // 公式アプリへの誘導 (「アプリで開く」)
      '[class*="OpenInAppLink_"],[class*="_openInAppLink"],#episodeFooter-readWithApp{display:none!important}',
    bars:
      '#worksEpisodesEpisodeHeader,[class*="GlobalHeader_"],[class*="GlobalFooter_globalFooter"],' +
      '[class*="CompactMediaGlobalHeader_"]{display:none!important}' +
      // 固定ヘッダーの高さ分に取ってあった上の余白を詰める (話ページは本文の枠 #contentMain が 50px あけている)
      '[class*="DefaultTemplate_fixed"],[class*="SubHeaderSpacer_"],#page-works-episodes-episode #contentMain{padding-top:0!important}',
    // 画面の外にあるスピナー (サイドパネルの中。無限に回る) のアニメーションを止める。回り続けると、画面を消して点け直したときに
    // WebView が一色のまま描き直さないことがある (DEV-NOTES の「一色 (真っ黒) になる件」)
    still: '.ui-loading-large-beige',
    // ダークテーマ: ロゴの画像 (透過 PNG。黒い字) が黒い地に沈むので、明るさだけ反転する (10th の水色は hue-rotate で保つ)
    // 2026-11-17: トップの「注目の作品」の見出し (キャッチコピー EyeCatch_catchphrase) は、作者が作品ごとに色を指定していて (style 属性)、暗い青緑 (#007079) は黒い地で 3.2:1 だった
    // → 明るい水色 (#7fdde0。黒い地で 12:1) に固定する (!important は style 属性に勝つ。暗い色は自動ダークが反転しないので、明るい色を指定する)
    dark: '@media (prefers-color-scheme:dark){img[src*="KakuyomuLogo"]{filter:invert(1) hue-rotate(180deg)!important}[class*="EyeCatch_catchphrase"],.widget-workBox-catchphrase-title a{color:#7fdde0!important}' +
      // ランキングなどの作者名 (EyeCatch_author) は、作者が作品ごとに指定した色 (#42b8c1 など) を受け継ぐが、自動ダークが暗く塗り直して 2.3:1 になる
      // → 受け継いだ色に白を 55% 混ぜて明るくする (作者ごとの色合いは残る)
      '[class*="EyeCatch_author"] a{color:color-mix(in srgb,currentColor 45%,#fff)!important}' +
      // 検索などのページのヘッダーのロゴは SVG で、文字の塗りが黒 (#000 か指定なし) のまま黒い地に沈んでいた (1.1:1)。青 (#2792ca) と白 (#fff) 以外の塗りを白にする
      '[class*="Logo_kakuyomuLogo"] :is(path,rect,polygon,circle):not([fill="#2792ca"]):not([fill="#ffffff"]){fill:#fff!important}}',
    // 検索ページの下の「週間ランキング・表示多め」(QuickAction。画面の下から 48px に固定) が、下の絞り込みに重なるので、その上へ上げる
    // (アプリのお知らせと同じ高さ。ui-style.js の html.nh-has-filter の行)
    // 画面の上のお知らせの箱 (ModelessMessageBox。「フォローしました」など) は、空の間は top:-48px で画面の上の外に置いてある。
    // 端末の文字を大きくすると箱が 48px より高くなり、はみ出た下の端 (1.3 倍で約 13px) が、ページの一番上に濃い帯として残る → 隠れている間 (aria-hidden) は見せない
    fit: 'html.nh-has-filter [class*="QuickAction_quickAction"]{bottom:calc(var(--nh-edge) + 50px)!important}' +
      '[class*="ModelessMessageBox_modelessMessage__"][aria-hidden="true"]{visibility:hidden!important}',
    // 上に固定のヘッダー (fixed)・作品ページのタブ (sticky。ヘッダーの下 79px)・レビューなどのページの「‹ 作品名」の帯 (fixed)
    stick: '[class*="CompactMediaGlobalHeader_compact__"],[class*="_workId__tab__"],[class*="WorkNavigationSticky_workNavigationSticky__"]',
    episode: /^\/works\/\d+\/episodes\/\d+/,
    body: { box: '.widget-episodeBody', text: '.widget-episodeBody,.widget-episodeBody p' },
    // 最新話 (最終話) は下に「関連小説」(#episodeFooter-related)・作者・作品情報・アプリ宣伝 (#episodeFooter-readWithApp。常に隠す) が増える。
    // 「次の更新予定」は残す
    // links = 応援の囲み (#episodeFooter-cheerSection: 応援する・応援コメント・共有のアイコン・こっそり誤字報告。応援コメントの一覧もこの中)、
    //         作者の欄 (#episodeFooter-author) と作品情報 (#episodeFooter-work。作品名・@作者名・フォロー・ギフト・★で称える・タグ)、書籍の告知 (#episodeFooter-lastPublishedMediaMix。「好評発売中」・書影・出版社)、
    //         ログインしていないときの「新規登録で充実の読書を」の囲み (#episodeFooter-signupMessage)
    fold: { comments: '', recommend: '#contentMain-relatedWork,#episodeFooter-related', links: '#episodeFooter-cheerSection,#episodeFooter-author,#episodeFooter-work,#episodeFooter-lastPublishedMediaMix,#episodeFooter-signupMessage' },
  },

  // なろう (R18 の novel18 も同じ作り): アプリ宣伝は常に隠し、ヘッダー / フッター (bars) は話ページだけ隠す。話ページの header.c-menu には「表示調整」
  // 「ブックマーク追加」など読むための機能があるので残し、サイトナビだけの c-follow-header を消す。
  // fold: comments = 感想の一覧 (.p-new-impression)・感想フォーム (#impression)・イチオシレビュー (#review。最終話だけ)、
  //       recommend = おすすめ (.p-recommend)、links = 作者マイページ・縦書き PDF・誤字報告・情報提供 (.c-under-nav) と共有 (.c-sns)。
  //       残すもの: ポイントの欄・リアクション・ブックマーク・前へ / 目次 / 次へ
  narou: {
    // 「表示調整」のパネルは、挿絵の表示とメニューバーの追従だけ残す。配色・行間・文字サイズは、アプリの表示の設定 (TT。ui/ui-viewer.js) が持つので隠す (子の 2〜7 番目 = その 3 項目の見出しと中身)
    hide: 'a[href*="onelink.me"],[class*="c-applink"],.c-novel-attention,.p-adjust-layout__controller>:nth-child(n+2):nth-child(-n+7){display:none!important}',
    bars: '.l-header,nav.c-follow-header,.l-footer{display:none!important}',
    // ダークテーマ (アプリが WebView を自動で暗くするとき) のリンクの色。サイトのオレンジ (#de4900) は暗い地で読みにくい (コントラスト 約 4.8)。
    // 自動ダークモードは色の明るさを反転して描くが、明るいオレンジは (255,154,92) のまま出る (2026-11-16 に実機で確認) → 明るいオレンジを指定する。
    // 本文のリンク (.l-content の中) だけ。ヘッダー・フッター・メニューの白い字は変えない
    // 2026-11-17: ボタン (.c-button) の文字までオレンジにしてしまい、オレンジ地に薄いオレンジで読めなかった → ボタンは除く。
    // サイト側の細かい指定 (.pager a の暗い緑・アニメ化リンクの暗い赤など) に負けないよう !important。検索ページは旧い作り (#trad。.l-content が無い) なので両方。ノクターン等 (noc / mnlt / mid のトップ) もさらに別の作りで、暗い金色のリンクのクラスを個別に挙げる。
    // 暗い茶色のロゴ画像 (透過 PNG) は白に、茶色の帯は濃い灰色に、主ボタンは明るい地 + 黒い字にして、黒い地とのコントラストをはっきりさせる (色にこだわらない)
    dark: '@media (prefers-color-scheme:dark){.l-content a:not([class*="button"]):not([class*="btn"]),#trad a:not([class*="button"]):not([class*="btn"]),:is(.link_list,.top_mainkeyword,.top_keyword,.top_listlink,.top_banner,.upper,#copyright,#xblog,#r_navilist,dl.ranking,.page_bar,.novellist,.header_info) a{color:#ff9a5c!important}' +
      // ミッドナイトのトップの「ミッドナイトノベルズとは？」の帯。薄い灰色の地が反転されず、文字だけ明るくなって読めなかった
      '.header_info{background:#2c2c30!important}' +
      '.p-header__logo img{filter:brightness(0) invert(1)!important}' +
      // ムーンライトのロゴは、明るい地に淡い色の文字の画像 (白い箱で浮く)。色相を保って明るさだけ反転し、暗くなった文字を brightness で起こす (2.2 は実機で見て決めた)
      'img[src*="mnltk_logo"]{filter:invert(1) hue-rotate(180deg) brightness(2.2)!important}' +
      '.p-main-nav{background:#2c2c30!important}' +
      // 検索ページの折りたたみ (開いた見出し)。地が薄い水色のまま、文字だけ明るくなって読めなかった
      '.search_toggle.select{background:#1f4a6e!important;color:#fff!important}' +
      '.c-button--primary{background:#ffd0a8!important;color:#111!important}' +
      // 2026-11-19: トップの「人気キーワード」などの縁だけのボタン (.c-button--outline) の文字は、元のオレンジ (#de4900) のまま自動ダークが変えず、黒い地で約 4.4:1 (他のリンクより暗い)。リンクと同じ明るいオレンジにする (地は透明で、縁の色はそのまま)
      '.c-button--outline{color:#ff9a5c!important}' +
      // 2026-11-17 (実機で画素を測って決めた。いずれも元は 2.8〜3.9:1 で AA の 4.5:1 に足りなかった):
      // トップのお知らせの「重要なお知らせ」の札 (明るい赤の地に白い字 2.8:1) → 地を暗い赤にする (白い字で 6.5:1)。
      // 文字を黒にする方法は使えない: 自動ダークが暗い文字色を明るく反転して、白に戻ってしまう (実機で確認)。暗い地は反転されずそのまま出る
      '.c-label--news-13{background:#b32525!important}' +
      // ランキングの「ランキング一覧」の帯 (a ではないのでリンクの色が効かず、暗いオレンジ 3.8:1) → 明るいオレンジ (6.5:1)
      '.c-control__bar{color:#ff9a5c!important}' +
      // 検索の入力欄の薄い案内文字 (3.6:1) → 明るい灰色 (6.4:1)
      '::placeholder{color:#c4c4c4!important}' +
      // 検索ボタン (青い地に白い字 3.9:1) → 青を濃くする (5.7:1)
      '.btn-search{background:#1a6aa8!important}' +
      // 検索のジャンル等の青い札 (白い字 2.6〜4.1:1) とヘルプ・ページ下の青緑の帯 (白い字 2.4:1) → 地を濃くする。ヘッダーの青緑の文字は明るくする
      '.btn-radius1,.btn-radius1+label,.btn-allgenre_select{background:#1a6aa8!important}' +
      '.btn-allgenre_reject{background:#4a5f6e!important}' +
      '.p-up-footer__pagetop a,.p-up-footer__foot{background:#0d6572!important}' +
      '.p-header__toolbutton{color:#6fdcee!important}' +
      // ノクターン等のトップの「ランキング」ボタン (薄い黄色の地が暗くなり、文字は暗いオレンジ #b94907 のまま 3.2:1) → 明るいオレンジ (10:1 以上)
      '.beginner li.ranking a{color:#ffb070!important}}',
    // 一覧のページ (トップ・ランキング・検索) の、上に追従するヘッダー (ロゴの段 + メニューの段)
    stick: '.l-header--sticky',
    episode: /^\/n\w+\/\d+\/?$/,
    // 作品のページ (連載の目次・短編の本文。URL は同じ形)。短編 (本文の囲みがある) は、話ページと同じ扱い (early.js)
    workRoot: /^\/n\w+\/?$/,
    body: { box: '.p-novel__text', text: '.p-novel__text,.p-novel__text p' },
    // comments には、感想の下の「▲ページの上部へ」(#view_upline) と、小説の下・感想の上に出る作者のお知らせ (.p-rankingtag。「新連載を始めました」など) も入れる
    // (畳んだら、一緒に消える)。前書き・後書きは本文の一部なので畳まない
    // reactions = 「ポイントを入れて作者を応援しよう」(#novel_hyouka) と顔文字のリアクション (#nav-reaction)
    fold: { comments: '.p-rankingtag,.p-new-impression,#impression,#review,#view_upline,.c-announce--note:has(a[href*="/login/"]),.c-novel-feedback-form--disapproval', recommend: '.p-recommend', links: '.c-under-nav,.c-sns', reactions: '#novel_hyouka,#nav-reaction' },
    // ノクターン / ムーンライト / ミッドナイト (ランキング・検索・トップ) は古い作りのスマホ版 (oldHost)。読書ページではないので、ヘッダー・フッターは隠さない
    oldHost: /^(noc|mnlt|mid)\.syosetu\.com$/,
  },
};

// 畳む欄の種類の表 (key = fold のキー、flag = 設定の項目 (既定オン)、label = 開閉のボタンの名前)。early.js (畳む CSS) と ui.js (開閉のボタン) が共通で使う。
// 設定画面の項目 (settings/page-fold.html) と、畳んでいる数の数え方 (settings/repaint.js) は、同じ flag を使う
window.NH_FOLDS = [
  { key: 'comments', flag: 'foldComments', label: '感想・レビュー' },
  { key: 'recommend', flag: 'foldRecommend', label: 'おすすめ・関連作品' },
  { key: 'links', flag: 'foldLinks', label: '作者・共有・リンク' },
  { key: 'reactions', flag: 'foldReactions', label: 'ポイント・リアクション' },
];

// 一覧 (ランキング・検索) の作品の囲みを探す (ui-list.js) ときの、サイトの作りに依存するセレクター。
//  frame = ページの骨組み (ここより外へはさかのぼらない)。なろうは l-xxx クラス、ほかは id や container 系のクラス
//          (class の Layout はカクヨムが作品の中でも使うので見ない)
//  tagLinks = タグ検索へのリンクの形 (アダプターが tagsOf を持たないサイトの既定)
window.NH_LIST_SELECTORS = {
  frame: 'main, body, [id*="container" i], [id*="contents" i], [id*="main" i], [class^="l-"], [class*=" l-"], [class*="container" i]',
  tagLinks: 'a[href*="word="], a[href*="/tags/"]',
};

// 取ってきた一覧のページ (ランキング・検索。画面に出していないので、ui-list.js のように大きさで囲みを探せない) の、1 作品の囲みとあらすじ。
// スマホ版の作り (アプリの WebView が受け取るもの。2026-11-30 に実機で確かめた)。カクヨムは埋め込みデータを読む (kakuyomu.js の worksOf) ので無い。
//  box   = 1 作品の囲み (なろう: ランキング .p-ranklist-item・検索 .smpnovel_list、ハーメルン: ランキング・検索 .search_box)
//  story = 囲みの中のあらすじ (畳まれた欄の中にある)
window.NH_LIST_ITEMS = {
  narou: { box: '.p-ranklist-item, .smpnovel_list', story: '.p-ranklist-item__synopsis, .smpnovel_ex' },
  hameln: { box: '.search_box', story: '.toggle_container > p:first-child' },
};

// ホスト名からサイトのキー (narou / hameln / kakuyomu。対応外は '') を決める。early.js・sitecheck.js・ui-fold.js が共通で使う (判定を 1 か所にするため)。
// なろうは syosetu.com そのものと、そのサブドメイン (ncode / novel18 など)。ハーメルンは syosetu.org と R18 の h.syosetu.org
window.NH_siteKeyOf = (host) => {
  const h = String(host || '');
  return h === 'syosetu.org' || h === 'h.syosetu.org' ? 'hameln' : h === 'kakuyomu.jp' ? 'kakuyomu' : h === 'syosetu.com' || h.endsWith('.syosetu.com') ? 'narou' : '';
};

