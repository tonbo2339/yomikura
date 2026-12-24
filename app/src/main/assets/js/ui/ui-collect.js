// 更新の巡回取得 (サイト上で動く)。画面に出さない WebView (Collector.kt) が、なろうのブックマークから順に各サイトの一覧を開く。
// サイトごとに、そのサイト上で取得して取り込み (設定で非表示のサイトは飛ばす)、終わったら結果を NHStore.bgDone で返す。
//   #nh-collect-bg = 裏での確認 (BgCheckJob)、#nh-collect-fg = アプリの「更新」ボタン、#nh-collect-fg-auto = 起動時の自動確認
// ctx = ui.js の共通の部品 {adapter, challenge (確認画面か)}。巡回のページなら処理して true、そうでなければ false を返す (true のとき ui.js は何も出さない)。
window.NH_UI_COLLECT = function (ctx) {
  const { adapter, challenge } = ctx;
  const SEQ = NH.COLLECT_ORDER; // 巡回の順 (core/collect-rules.js)
  // 巡回は、画面に出さない巡回の WebView (Collector.kt。窓口に bgDone がある) の中だけ。画面の WebView で #nh-collect-… の付いた URL を開いても動かさない
  const inCollector = typeof (window.NHStore || {}).bgDone === 'function';
  const hashM = inCollector && location.hash.match(/^#nh-collect-(bg|fg|fg-auto)$/);
  // 一覧のページ、または一覧を開いたらログイン (2 段階認証を含む) のページへ転送されたとき (adapter.onLoginPage)。後者は何も取れないので、すぐ「ログイン切れ」として次へ進む
  const onLoginPage = !!(adapter.onLoginPage && adapter.onLoginPage(location));
  if (!(hashM && adapter.collectUpdates && adapter.onCollectPage && (adapter.onCollectPage(location) || onLoginPage))) return false;
  const mode = hashM[1];
  const auto = mode !== 'fg'; // 自動 (起動時 / 裏): 止められたサイトの休止を長めにする
  const bg = mode === 'bg'; // アプリを開いていないときの確認 (lastCollectFg を付けない)
  // このサイトの確認に失敗した: 結果 (collectLog) に残す (結果の表示・通知に「確認できなかった」と出す)
  const logErr = (id, err) => NH.update((d) => { d.collectLog = d.collectLog || {}; d.collectLog[id] = { err }; });
  // このページ自体が普通に開けたなら、止められてはいない (確認画面を通過した場合を含む)
  if (!challenge) NH.update((d) => { if (d.rest) delete d.rest[adapter.id]; });
  const d0 = NH.load();
  const usable = SEQ.filter((id) => NH.collectActive(d0, id) && NH.adapters.some((a) => a.id === id && a.collectUpdates));
  // 直前に止められた (Cloudflare の確認など) サイトは、しばらく取りに行かない
  // デバッグのスイッチ (設定 forceManualCheck。デバッグ用の機能がある版だけ = NH_EDITION.debugTools。Kotlin の AppSettings.forceManualCheck) がオンのときの手動 (fg) は、休止を見ずに確認する。確認画面が出たら、下の challenge の流れで人間に通してもらう
  const forceManual = !!(window.NH_EDITION || {}).debugTools && !!(d0.settings || {}).forceManualCheck && mode === 'fg';
  const resting = forceManual ? [] : usable.filter((id) => NH.isResting(d0, id, auto));
  const enabled = usable.filter((id) => !resting.includes(id));
  // ログインのページへ転送されたとき、そのページがどのサイトの一覧から転送されたかは、ページの場所 (ホスト) からは決まらない
  // (なろうと R18 のブックマークは、同じ syosetu.com のログインへ転送される)。直前にこの巡回が移った先 (collectNext) を、転送元のサイトとする。
  // 今回の巡回より前の古い印 (中断した巡回の残り) は使わない
  const nx = d0.collectNext;
  const loginFor = onLoginPage && nx && nx.at >= (d0.collectStartAt || 0) && enabled.includes(nx.id) ? nx.id : null;
  const selfId = loginFor || adapter.id; // この WebView が確認しているサイト
  const here = enabled.includes(selfId);
  // 確認画面で止まったこのページを画面に出して通してもらうとき、次のサイトからの巡回は別の WebView が続けている (Collector の split)。
  // その場合、この WebView は自分のサイトだけで終わり (次へ進まない)、結果もまっさらにしない (続きの WebView の結果を消さない)
  const split = !!NH.collectCall('isSplit');
  // 次のサイトの選び方は NH.nextCollectId (collect-rules.js)。同じホスト (なろうと R18) へ、別の WebView が同時にアクセスしないようにしている
  const nextIdOf = (opt) => NH.nextCollectId(SEQ, enabled, selfId, opt);
  // 次のサイトの巡回の URL (巡回のモードを #nh-collect- に付ける)
  const urlOf = (id) => NH.adapters.find((a) => a.id === id).collectUrl + '#nh-collect-' + mode;
  // 巡回は、休んでいない最初の対象サイトから始まる (SiteConfig.collectStartUrl。休んでいるサイトは開きもしない)。そのサイトが結果をまっさらにする
  if (selfId === enabled[0] && !split) {
    // この実行の中で止められて休止になったサイト (確認画面・アクセス制限。先のサイトが休止にしたあと、次のサイトのページがここへ来る) は、
    // その結果 (challenge など) を残す。実行の前から休んでいたサイトだけを rest と書く (実行の始まり = collectStartAt。CollectCooldown.markStarted)
    const prev = d0.collectLog || {};
    const started = d0.collectStartAt || 0;
    NH.update((d) => { d.collectLog = {}; delete d.collectNext; });
    resting.forEach((id) => {
      const stoppedNow = prev[id] && ((d0.rest || {})[id] || 0) >= started;
      if (stoppedNow) NH.update((d) => { d.collectLog = d.collectLog || {}; d.collectLog[id] = prev[id]; });
      else logErr(id, 'rest');
    });
  }

  // 巡回のページは履歴に残さない (replace)
  // 次のサイトへ移る (なければ巡回を終えて、結果を Kotlin へ返す)
  const go = (delay) => setTimeout(() => {
    const nextId = nextIdOf({ split }); // 止まったあとの続きなら、同じホストのサイトだけ (なろう → R18)
    if (nextId) {
      NH.update((d) => { d.collectNext = { id: nextId, at: Date.now() }; }); // 次のページがログインへ転送されたとき、どのサイトの一覧だったかを知るため
      location.replace(urlOf(nextId));
      return;
    }
    // lastCollectFg = アプリの画面で確認した時刻 (直後の裏での確認は通知しない)
    NH.update((d) => { d.lastCollect = Date.now(); if (!bg) d.lastCollectFg = d.lastCollect; delete d.collectNext; });
    NH.collectCall('bgDone', JSON.stringify(NH.load().collectLog || {}));
  }, delay);

  // このページのサイトが巡回の対象外なら、すぐ次へ
  if (!here) { go(0); return true; }
  // 確認の進み具合 (リスト画面の「1 / 4」): 対象のサイトの何番目か
  NH.collectCall('progress', String(enabled.indexOf(selfId) + 1), String(enabled.length));
  // ログイン (2 段階認証を含む) のページへ転送された: 一覧を読めないので、止まって待たず (90 秒で諦めるのを待たず)、ログイン切れと残して次のサイトへ
  if (onLoginPage) {
    logErr(selfId, 'login'); // 転送元のサイトのログイン切れとして残す (なろう R18 のログインが、なろうのログイン切れにならないように)
    go(2500);
    return true;
  }
  // 確認画面のままなら少し待つ (自然に通過すれば読み込み直されて、ここは消える)。まだ止まっているなら、このサイトは休止して、
  // アプリに知らせる。アプリが画面に出して通してもらうと答えた (hold) ら、この WebView はそのまま待ち (通れば読み込み直されて、続きを取得する)、
  // 次のサイトからはアプリが別の WebView で続ける。答えが無い (裏の確認など) ときは、ここで諦めて次へ進む
  if (challenge) {
    logErr(adapter.id, 'challenge');
    NH.markRest(adapter.id);
    setTimeout(() => {
      const nextId = nextIdOf({ held: true }); // 別の WebView が続ける開始先。止まったサイトと同じホストは飛ばす (通ったあと、この WebView が続ける)
      const hold = NH.collectCall('challenge', adapter.id, nextId ? urlOf(nextId) : '') === 'hold';
      if (!hold) go(0);
    }, 15000);
    return true;
  }
  // 開発用ログ (Kotlin の DevLog。デバッグ用の機能がある版で、「ログを取る」と分類「確認」がオンのときだけ残る。無い版・巡回の外では何もしない)
  const devLog = (message, fields) => { try { NH.collectCall('devLog', String(message), String(fields || '')); } catch (e) { /* ログが取れなくても巡回は続ける */ } };
  devLog('collect start', 'site=' + adapter.id + ' mode=' + mode + ' enabled=' + enabled.join(',') + ' resting=' + resting.join(','));
  // 一覧を取得して取り込み、成功・失敗で次の処理を分ける
  adapter.collectUpdates().then(
    (r) => {
      const st = r.stat || {};
      devLog('collect fetched', 'site=' + adapter.id + ' ok=' + r.ok + ' items=' + (r.items || []).length + ' truncated=' + !!r.truncated + ' pages=' + (st.pages == null ? '-' : st.pages)
        + ' lis=' + (st.lis == null ? '-' : st.lis) + ' unparsed=' + (st.unparsed == null ? '-' : st.unparsed) + ' allRead=' + (st.allRead == null ? '-' : st.allRead) + ' head=' + (st.head || '-').replace(/ /g, '_'));
      // 一覧が読めなかった (ログイン切れなど): このサイトを「ログイン切れ」として残して次へ
      if (!r.ok) {
        logErr(adapter.id, 'login');
        return go(2500);
      }
      // 「後で読む」に置いた作品は数えない (未読の更新には出さない)
      const { added, updates, fresh, freshKeys, trace } = NH.mergeUpdates(adapter.id, r.items);
      // 取り込みの書き込みを 8 回とも断られた (保存できなかった): 新着として結果・通知に出さず、このサイトは「確認できなかった」と残して次へ進む
      if (NH.updateGaveUp) {
        devLog('collect merge gave up', 'site=' + adapter.id);
        logErr(adapter.id, 'error');
        return go(2500);
      }
      devLog('collect merged', 'site=' + adapter.id + ' updates=' + updates + ' added=' + added + ' fresh=' + fresh.length);
      // ログ用に、作品の ID から題名 (先頭 16 字) を引けるようにする
      const titleOf = Object.fromEntries(r.items.map((u) => [adapter.id + ':' + u.id, String(u.title || '').slice(0, 16)]));
      (trace || []).slice(0, 80).forEach((line) => devLog('collect item', line.replace(/^(\S+)/, (k) => k + ' [' + (titleOf[k] || '') + ']')));
      if ((trace || []).length > 80) devLog('collect item', 'ほか ' + (trace.length - 80) + ' 件 (省略)');
      // このサイトの結果 (件数・新着) を collectLog に残す
      NH.update((d) => {
        d.collectLog = d.collectLog || {};
        d.collectLog[adapter.id] = { n: updates, added, fresh, keys: freshKeys }; // keys = 新しい話が出た作品 (保存済みなら Kotlin の OfflineAutoUpdate が追加で保存する)
      });
      go(1500 + Math.random() * 1000); // サイトからサイトへ移るときも間をあける
    },
    (e) => {
      const blocked = e && e.message === NH.CHALLENGE;
      if (blocked) NH.markRest(adapter.id); // アクセス制限: これ以上は取りに行かない
      logErr(adapter.id, blocked ? 'blocked' : 'error');
      go(2500);
    }
  );
  return true;
};
