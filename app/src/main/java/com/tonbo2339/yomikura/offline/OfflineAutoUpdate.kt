package com.tonbo2339.yomikura

import android.content.Context
import org.json.JSONObject
import java.io.File

/**
 * オフライン保存の自動更新: 更新の確認で新しい話が出た作品のうち、端末に保存してある作品を、保存キューに入れる
 * (保存を始めるとき、作品の目次を 1 ページ読んで、保存していない話だけを取る。従量課金の回線では始めない)。
 * 設定 offlineAutoUpdate (既定オフ) がオンのときだけ。更新の確認の結果 (collectLog) の keys = 新しい話が出た作品のキー (サイト:ID)。
 */
object OfflineAutoUpdate {
    private const val TAG = "Yomikura.offline"

    /** 結果 (collectLog の JSON) から、キューに入れる作品 (サイト, ID) を選ぶ。保存済みの作品だけ。R18 は NSFW モード中は除く。形が違えば空 */
    fun candidates(logJson: String, hasSaved: (String, String) -> Boolean, nsfwOn: Boolean): List<Pair<String, String>> {
        val log = logJson.toJsonOrNull() ?: return emptyList()
        val out = LinkedHashSet<Pair<String, String>>()
        for (site in log.keys()) {
            val keys = log.optJSONObject(site)?.optJSONArray("keys") ?: continue
            for (i in 0 until keys.length()) {
                val key = keys.optString(i)
                val at = key.indexOf(':')
                if (at <= 0) continue
                val s = key.substring(0, at)
                val id = key.substring(at + 1)
                if (!SaveQueue.isSafe(s) || !SaveQueue.isSafe(id)) continue
                if (s == "narou18" && nsfwOn) continue
                if (hasSaved(s, id)) out += s to id
            }
        }
        return out.toList()
    }

    /** 更新の確認が終わったとき (Collector から)。ファイルを読み書きするので、裏のスレッドで呼ぶ */
    fun onCollected(ctx: Context, logJson: String) {
        try {
            if (!NHData.settings(ctx).optBoolean("offlineAutoUpdate", false)) return
            // 端末の空きが少ないときは、自動では保存しない (聞けないので見送る)。手で保存するときは、始める前に聞く (ui/ui-save.js)
            val free = StorageSpace.freeBytes(ctx)
            if (free in 0 until StorageSpace.LOW_BYTES) {
                DevLog.eventOf(DevLog.Category.OFFLINE, "auto update skipped", "reason" to "low space", "freeMB" to free / 1_000_000)
                return
            }
            // 保存先の置き場と、保存キュー (サービスと同じファイル) を開く
            val store = OfflineStore(File(ctx.filesDir, "offline"))
            val queue = SaveQueue(File(ctx.filesDir, SaveQueue.FILE_NAME))
            val list = candidates(logJson, store::hasMeta, NHData.nsfwOn(NHData.settings(ctx))) // ここではあるかだけ見る (目録は下で 1 回だけ読む)
            var added = 0
            // 保存済みの作品だけを、自動更新の作業としてキューに入れる (目次は保存を始めるときに読む)
            for ((site, id) in list) {
                val meta = store.meta(site, id).toJsonOrNull() ?: continue
                val url = meta.optString("url")
                if (SiteUrls.safeNavUrl(url) == null) continue
                if (NHData.nsfwOn(NHData.settings(ctx)) && SiteUrls.isR18Url(url)) continue // NSFW モード中は、R18 の作品を自動で更新しない (ハーメルンの R18 も)
                val job = SaveQueue.Job(
                    site = site, id = id, title = meta.optString("title", id), url = url, eps = emptyList(),
                    total = meta.optInt("total"), refresh = true, addedAt = System.currentTimeMillis(),
                    images = meta.optBoolean("images", true), // 前回「文字だけ」で保存した作品は、更新でも挿絵を取らない
                )
                if (queue.add(job) > 0) added++
            }
            // 始められなかったとき (アプリが前に出ていないなど) は、キューに残り、次にアプリを開いたときに続きから進む
            if (added > 0) OfflineService.start(ctx)
        } catch (e: Exception) {
            Diag.w(TAG, "auto update", e)
        }
    }
}
