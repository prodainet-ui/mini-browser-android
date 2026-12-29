package kz.marzhan.browser;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URISyntaxException;

/**
 * Сайт, установленный как приложение: открывается со значка на главном экране,
 * во весь экран без адресной строки и вкладок, отдельной карточкой в списке недавних.
 * Вход на сайт общий с Glassbrowser (те же cookie).
 */
public class WebAppActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 42;

    private WebView web;
    private FrameLayout root;
    private Store store;
    private String startUrl;
    private String appName;
    private Bitmap appIcon;
    private String cookieScript = "";
    private ValueCallback<Uri[]> fileCallback;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private String darkScript = "";

    /** Светлая или тёмная тема — как выбрано в Glassbrowser («Как в системе», «Светлая», «Тёмная»). */
    @Override
    protected void attachBaseContext(Context base) {
        String theme = Store.theme(base);
        if ("system".equals(theme)) {
            super.attachBaseContext(base);
            return;
        }
        Configuration config = new Configuration(base.getResources().getConfiguration());
        config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK)
                | ("dark".equals(theme) ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        super.attachBaseContext(base.createConfigurationContext(config));
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Цветовая тема браузера (палитра): цвет строки состояния, пока сайт не задал свой
        int pi = java.util.Arrays.asList(MainActivity.PALETTE_IDS).indexOf(Store.palette(this));
        if (pi > 0) getTheme().applyStyle(MainActivity.PALETTE_STYLES[pi], true);
        super.onCreate(savedInstanceState);
        Intent intent = getIntent();
        Uri data = intent.getData();
        startUrl = data == null ? null : data.toString();
        if (startUrl == null || !(startUrl.startsWith("http://") || startUrl.startsWith("https://"))) {
            finish();
            return;
        }
        appName = intent.getStringExtra(SiteApps.EXTRA_NAME);
        if (appName == null || appName.isEmpty()) appName = SiteApps.hostOf(startUrl);
        appIcon = SiteApps.savedIcon(this, intent.getStringExtra(SiteApps.EXTRA_ID));

        store = new Store(this);
        AdBlock.load(this);
        cookieScript = readAsset("start/cookie-reject.js");
        darkScript = readAsset("start/dark-sites.js");

        int bg = dark() ? 0xFF202124 : Color.WHITE;
        int bar = themeColor(R.attr.gbBar, bg);
        getWindow().setStatusBarColor(themeColor(R.attr.gbStatusBar, bar));
        getWindow().setNavigationBarColor(themeColor(R.attr.gbNavBar, bar));
        updateTaskDescription(bar);

        root = new FrameLayout(this);
        root.setBackgroundColor(bg);
        web = new GlassWebView(this);   // принимает картинки с клавиатуры
        useProfile(intent.getStringExtra(SiteApps.EXTRA_PROFILE));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false);       // ссылки «в новом окне» открываются здесь же
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false);
        // Как в Glassbrowser: без «; wv», иначе некоторые сайты (вход Google) не пускают
        s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")").replaceAll("Version/\\d+(\\.\\d+)* ", ""));
        cookieManager().setAcceptThirdPartyCookies(web, true);
        if (dark()) web.setBackgroundColor(bg);
        // «Затемнять сайты» (Android 13+) — как в браузере
        if (Build.VERSION.SDK_INT >= 33) s.setAlgorithmicDarkeningAllowed(store.darkenSites());

        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        // Файлы скачивает Glassbrowser: там список загрузок и уведомления
        web.setDownloadListener((url, ua, disposition, mime, length) -> openInBrowser(url));

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(startUrl);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Снова нажали значок — сайт уже открыт, просто показываем его
    }

    @Override
    protected void onPause() {
        super.onPause();
        cookieManager().flush();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (customView != null) { exitFullscreen(); return; }
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        super.onBackPressed();
    }

    /** Окно выбора файлов; если подходящего приложения нет — стандартное окно WebView. */
    private void startFileChooser(WebChromeClient.FileChooserParams params) {
        try {
            startActivityForResult(FileChooser.intent(params), FILE_CHOOSER_REQUEST);
        } catch (ActivityNotFoundException e) {
            startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(FileChooser.result(resultCode, data));
            fileCallback = null;
        }
    }

    private String webProfile;   // профиль WebView, из которого установлен сайт (null — основной)

    /** Входы на сайты того профиля Glassbrowser, из которого сайт установили (если профиль ещё есть). */
    private void useProfile(String id) {
        if (id == null || Profiles.DEFAULT.equals(id) || !Profiles.supported()) return;
        if (Profiles.find(Profiles.list(this), id) == null) return;   // профиль удалён — откроется в основном
        webProfile = "p_" + id;
        androidx.webkit.ProfileStore.getInstance().getOrCreateProfile(webProfile);
        androidx.webkit.WebViewCompat.setProfile(web, webProfile);
    }

    private CookieManager cookieManager() {
        return webProfile != null
                ? androidx.webkit.ProfileStore.getInstance().getOrCreateProfile(webProfile).getCookieManager()
                : CookieManager.getInstance();
    }

    /** «Тёмные сайты» — как во вкладках браузера (с исключениями для отдельных сайтов). */
    private void applyDark(WebView view, String url, boolean recheck) {
        if (darkScript.isEmpty() || store == null || url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
        if (!store.darkPages() || store.darkOff().contains(SiteApps.hostOf(url))) return;
        view.evaluateJavascript(darkScript + "\n;window.__gbDark(true," + recheck + ");", null);
    }

    private int themeColor(int attr, int fallback) {
        TypedValue v = new TypedValue();
        if (!getTheme().resolveAttribute(attr, v, true)) return fallback;
        return v.resourceId != 0 ? getColor(v.resourceId) : v.data;
    }

    private boolean dark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressWarnings("deprecation")
    private void updateTaskDescription(int color) {
        try {
            setTaskDescription(new ActivityManager.TaskDescription(appName, appIcon, color | 0xFF000000));
        } catch (Exception ignored) {
        }
    }



    @SuppressWarnings("deprecation")
    private void setBarsHidden(boolean hidden) {
        WindowInsetsController c = insets();
        if (c == null) {
            getWindow().getDecorView().setSystemUiVisibility(hidden
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    : View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
        if (hidden) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            c.show(WindowInsets.Type.systemBars());
        }
    }

    /** Управление системными панелями есть с Android 11; на Android 10 панели просто остаются как есть. */
    private WindowInsetsController insets() {
        return Build.VERSION.SDK_INT >= 30 ? getWindow().getInsetsController() : null;
    }

    private void openInBrowser(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setClass(this, MainActivity.class));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Не удалось открыть Glassbrowser", Toast.LENGTH_SHORT).show();
        }
    }

    /** Ссылки вида tel:, mailto:, intent:// открываем в своих приложениях. */
    private void openExternal(String url) {
        try {
            Intent intent;
            if (url.startsWith("intent:")) {
                intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    String fallback = intent.getStringExtra("browser_fallback_url");
                    if (fallback != null && (fallback.startsWith("http://") || fallback.startsWith("https://")) && web != null) {
                        web.loadUrl(fallback);
                    } else {
                        Toast.makeText(this, "Нет приложения, чтобы открыть эту ссылку", Toast.LENGTH_SHORT).show();
                    }
                }
                return;
            }
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (URISyntaxException | ActivityNotFoundException e) {
            Toast.makeText(this, "Нет приложения, чтобы открыть эту ссылку", Toast.LENGTH_SHORT).show();
        }
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private class Client extends WebViewClient {
        private String pageHost;

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            if (scheme == null) return false;
            switch (scheme.toLowerCase()) {
                case "http": case "https": case "about": case "data": case "javascript":
                    return false;
                default:
                    openExternal(request.getUrl().toString());
                    return true;
            }
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            pageHost = SiteApps.hostOf(url);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (store == null || !store.adblock() || request.isForMainFrame()) return null;
            String page = pageHost;
            if (page == null || store.adAllowed().contains(page)) return null;
            if (!AdBlock.blocks(request.getUrl().getHost())) return null;
            return new WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
        }

        // Страница начала рисоваться — затемняем сразу, чтобы не мелькала белым
        @Override
        public void onPageCommitVisible(WebView view, String url) {
            applyDark(view, url, false);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
            if (store.cookieReject() && !cookieScript.isEmpty()) view.evaluateJavascript(cookieScript, null);
            applyDark(view, url, true);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startFileChooser(params);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                Toast.makeText(WebAppActivity.this, "Не найдено приложение для выбора файлов", Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }

        // Полноэкранное видео
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) { callback.onCustomViewHidden(); return; }
            customView = view;
            customViewCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            setBarsHidden(true);
        }

        @Override
        public void onHideCustomView() {
            exitFullscreen();
        }
    }

    private void exitFullscreen() {
        if (customView == null) return;
        root.removeView(customView);
        customView = null;
        setBarsHidden(false);
        if (customViewCallback != null) customViewCallback.onCustomViewHidden();
        customViewCallback = null;
    }
}
