package dev.sloty67.casino

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.browser.customtabs.CustomTabsIntent

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var showingOffline = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.builtInZoomControls = false
        webView.settings.displayZoomControls = false

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.webChromeClient = WebChromeClient()
        webView.setDownloadListener { url, _, _, _, _ -> openExternal(url) }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                val uri = runCatching { Uri.parse(url) }.getOrNull()
                if (uri?.host == "casino.sloty67.workers.dev" && uri.path?.startsWith("/auth/start") == true) {
                    val target = uri.buildUpon().appendQueryParameter("app", "1").build()
                    try {
                        CustomTabsIntent.Builder().build().launchUrl(this@MainActivity, target)
                    } catch (e: Exception) {
                        openExternal(target.toString())
                    }
                    return true
                }
                if (isAllowed(url)) return false
                openExternal(url)
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                // Persist cookies right away: Chromium batches cookie writes and
                // a swipe from recents can kill the process before the fresh
                // mc_session lands on disk, leaving a stale login cookie behind.
                flushCookies()
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                if (url != null && isAllowed(url)) showingOffline = false
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame) showOffline(view)
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                if (request.isForMainFrame && errorResponse.statusCode >= 500) showOffline(view)
            }
        }

        webView.loadUrl(intentUrl(intent) ?: HOME_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intentUrl(intent)?.let { webView.loadUrl(it) }
    }

    override fun onPause() {
        super.onPause()
        flushCookies()
    }

    override fun onStop() {
        super.onStop()
        flushCookies()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            val url = webView.url ?: return
            if (url.contains("/auth/start") || url.endsWith("casino.sloty67.workers.dev/")) webView.reload()
        }
    }

    private fun intentUrl(intent: Intent?): String? {
        val data = intent?.data ?: return null
        if (data.scheme == "sloty67") {
            val code = data.getQueryParameter("code") ?: return null
            val state = data.getQueryParameter("state") ?: return null
            return "https://casino.sloty67.workers.dev/api/auth/code?code=" + Uri.encode(code) + "&state=" + Uri.encode(state)
        }
        val url = data.toString()
        return url.takeIf { isAllowed(it) }
    }

    @Deprecated("Deprecated in API level 33")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        flushCookies()
        webView.destroy()
        super.onDestroy()
    }

    private fun flushCookies() {
        runCatching { CookieManager.getInstance().flush() }
    }

    private fun isAllowed(url: String): Boolean {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
        if (uri.scheme != "https") return false
        return uri.host == "casino.sloty67.workers.dev" || uri.host == "id.narez.xyz"
    }

    private fun showOffline(view: WebView) {
        if (showingOffline) return
        showingOffline = true
        view.loadUrl("file:///android_asset/offline.html")
    }

    private fun openExternal(url: String) {
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    private companion object {
        const val HOME_URL = "https://casino.sloty67.workers.dev/"
    }
}
