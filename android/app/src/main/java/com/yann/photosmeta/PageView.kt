package com.yann.photosmeta

import android.content.Context
import android.view.View
import android.webkit.WebView

/**
 * The app's page. Android freezes a page (JavaScript, workers' answers) one to five minutes after its window is hidden,
 * whatever the notification or the battery settings: while an analysis runs, the page keeps being told that it is visible.
 */
class PageView(ctx: Context) : WebView(ctx) {
    private var real = View.VISIBLE

    override fun onWindowVisibilityChanged(visibility: Int) {
        real = visibility
        super.onWindowVisibilityChanged(if (AnalysisService.working) View.VISIBLE else visibility)
    }

    /** The analysis has ended: the page of an app left meanwhile is hidden as usual. */
    fun release() { if (real != View.VISIBLE) super.onWindowVisibilityChanged(real) }
}
