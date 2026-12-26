package kz.marzhan.browser;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebHistoryItem;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * «Открыть в другом браузере»: страница уходит в браузер, который выбран на телефоне по умолчанию
 * (или в список браузеров, если по умолчанию стоит сам Glassbrowser).
 * Google не пускает в аккаунт из встроенных браузеров («Не удалось войти в аккаунт», «disallowed_useragent»).
 * Эту проверку мы не обходим: только замечаем такую страницу и показываем полосу с кнопкой.
 */
final class OtherBrowser {
    private OtherBrowser() { }

    private static final String ACCOUNTS_HOST = "accounts.google.com";

    // Запасная проверка по тексту — на случай, если Google сменит адрес страницы. Только на accounts.google.com.
    private static final String CHECK_JS = "(function(){var t=(document.body&&document.body.innerText||'').slice(0,4000);"
            + "return /Возможно, этот браузер или приложение небезопасны|This browser or app may not be secure"
            + "|Couldn['’]t sign you in|disallowed_useragent/i.test(t);})()";

    static boolean isWeb(String url) {
        return url != null && (url.startsWith("https://") || url.startsWith("http://"));
    }

    private static boolean onAccounts(String url) {
        if (!isWeb(url)) return false;
        return ACCOUNTS_HOST.equalsIgnoreCase(Uri.parse(url).getHost());
    }

    /** Адрес самой страницы отказа Google: accounts.google.com/…/rejected… */
    static boolean isGoogleBlockUrl(String url) {
        if (url == null || !url.startsWith("https://") || !onAccounts(url)) return false;
        String path = Uri.parse(url).getPath();
        return path != null && path.toLowerCase().contains("rejected");
    }

    /** Проверяет, показывает ли страница отказ Google. Ответ приходит в главный поток. */
    static void detect(WebView view, String url, ValueCallback<Boolean> result) {
        if (isGoogleBlockUrl(url)) { result.onReceiveValue(true); return; }
        if (!onAccounts(url)) { result.onReceiveValue(false); return; }
        view.evaluateJavascript(CHECK_JS, v -> result.onReceiveValue("true".equals(v)));
    }

    /**
     * Куда вести со страницы отказа: туда, куда шли.
     * 1) параметр continue, если он ведёт на сам сайт; 2) последняя страница вкладки до входа в Google;
     * 3) обычная страница входа Google.
     */
    static String blockTarget(WebView view) {
        String url = view.getUrl();
        if (isWeb(url)) {
            String cont = null;
            try { cont = Uri.parse(url).getQueryParameter("continue"); } catch (RuntimeException ignored) { }
            if (isWeb(cont) && !onAccounts(cont)) return cont;
        }
        WebBackForwardList list = view.copyBackForwardList();
        for (int i = list.getCurrentIndex() - 1; i >= 0; i--) {
            WebHistoryItem item = list.getItemAtIndex(i);
            String u = item == null ? null : item.getUrl();
            if (isWeb(u) && !onAccounts(u)) return u;
        }
        return "https://" + ACCOUNTS_HOST + "/";
    }

    /** Открывает адрес в другом браузере. Только http(s). */
    static void open(Activity a, String url) {
        if (!isWeb(url)) return;
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        view.addCategory(Intent.CATEGORY_BROWSABLE);
        view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PackageManager pm = a.getPackageManager();
        String own = a.getPackageName();
        // Браузер по умолчанию — если это не мы и не окно выбора системы
        ResolveInfo def = pm.resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY);
        String defPkg = def != null && def.activityInfo != null ? def.activityInfo.packageName : null;
        List<ResolveInfo> all = pm.queryIntentActivities(view, PackageManager.MATCH_ALL);
        List<ComponentName> ownComponents = new ArrayList<>();
        boolean other = false;
        for (ResolveInfo r : all) {
            if (r.activityInfo == null) continue;
            if (own.equals(r.activityInfo.packageName)) ownComponents.add(new ComponentName(own, r.activityInfo.name));
            else other = true;
        }
        if (!other) {
            Toast.makeText(a, "На телефоне нет другого браузера — установите Chrome или другой", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            boolean defIsOther = defPkg != null && !defPkg.equals(own) && !"android".equals(defPkg)
                    && all.stream().anyMatch(r -> r.activityInfo != null && defPkg.equals(r.activityInfo.packageName));
            if (defIsOther) {
                view.setPackage(defPkg);
                a.startActivity(view);
            } else {
                Intent chooser = Intent.createChooser(view, "Открыть в другом браузере");
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, ownComponents.toArray(new ComponentName[0]));
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                a.startActivity(chooser);
            }
        } catch (ActivityNotFoundException e) {
            Toast.makeText(a, "Не удалось открыть другой браузер", Toast.LENGTH_SHORT).show();
        }
    }

    /** Полоса над страницей: «Google не пускает в аккаунт…» и кнопка «Открыть в другом браузере». */
    static View makeBar(Activity a, int bg, int text, int accent, Runnable onOpen, Runnable onClose) {
        float d = a.getResources().getDisplayMetrics().density;
        LinearLayout bar = new LinearLayout(a);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(Math.round(14 * d), Math.round(8 * d), Math.round(4 * d), Math.round(8 * d));
        bar.setBackgroundColor(blend(accent, bg, 0.12f));

        SpannableStringBuilder s = new SpannableStringBuilder("Google не пускает в аккаунт из Glassbrowser.");
        s.setSpan(new StyleSpan(Typeface.BOLD), 0, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        s.append(" Войдите в обычном браузере.");
        TextView label = new TextView(a);
        label.setText(s);
        label.setTextColor(text);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        bar.addView(label, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button open = new Button(a);
        open.setAllCaps(false);
        open.setText("Открыть в другом браузере");
        open.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        double lum = (0.299 * ((accent >> 16) & 255) + 0.587 * ((accent >> 8) & 255) + 0.114 * (accent & 255)) / 255;
        open.setTextColor(lum > 0.6 ? 0xFF202124 : 0xFFFFFFFF);   // на светлом акценте (тёмная тема) — тёмный текст
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(accent);
        pill.setCornerRadius(18 * d);
        open.setBackground(pill);
        open.setMinHeight(0);
        open.setMinimumHeight(0);
        open.setPadding(Math.round(12 * d), 0, Math.round(12 * d), 0);
        open.setOnClickListener(v -> onOpen.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, Math.round(36 * d));
        lp.setMarginStart(Math.round(8 * d));
        bar.addView(open, lp);

        ImageButton close = new ImageButton(a);
        close.setImageResource(R.drawable.ic_close);
        close.setBackgroundResource(R.drawable.round_ripple);
        close.setContentDescription("Скрыть");
        close.setOnClickListener(v -> onClose.run());
        bar.addView(close, new LinearLayout.LayoutParams(Math.round(40 * d), Math.round(40 * d)));

        bar.setVisibility(View.GONE);
        return bar;
    }

    private static int blend(int fg, int bg, float k) {
        int r = Math.round(((fg >> 16) & 255) * k + ((bg >> 16) & 255) * (1 - k));
        int g = Math.round(((fg >> 8) & 255) * k + ((bg >> 8) & 255) * (1 - k));
        int b = Math.round((fg & 255) * k + (bg & 255) * (1 - k));
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }
}
