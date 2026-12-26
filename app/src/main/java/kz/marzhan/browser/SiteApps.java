package kz.marzhan.browser;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executors;

/**
 * «Установить как приложение»: значок сайта на главном экране. Нажатие открывает сайт
 * в {@link WebAppActivity} — во весь экран, без адресной строки и вкладок.
 * Убрать значок можно как любой другой: зажать его и выбрать «Удалить».
 */
final class SiteApps {
    static final String EXTRA_ID = "kz.marzhan.browser.SITE_ID";
    static final String EXTRA_NAME = "kz.marzhan.browser.SITE_NAME";
    static final String EXTRA_PROFILE = "kz.marzhan.browser.SITE_PROFILE";
    private static final int ICON_PX = 432;   // адаптивный значок 108 dp × 4

    private SiteApps() {
    }

    // Значки, которые указал сам сайт: <link rel=icon>, apple-touch-icon и ссылка на манифест.
    private static final String PAGE_INFO_JS = "(function(){var icons=[];"
            + "document.querySelectorAll('link[rel][href]').forEach(function(l){"
            + "var rel=(l.getAttribute('rel')||'').toLowerCase();"
            + "if(!/(^|\\s)(icon|apple-touch-icon|apple-touch-icon-precomposed)(\\s|$)/.test(rel))return;"
            + "var size=0;(l.getAttribute('sizes')||'').split(/\\s+/).forEach(function(s){"
            + "var m=/^(\\d+)x\\d+$/i.exec(s);if(m)size=Math.max(size,+m[1]);});"
            + "if(!size)size=rel.indexOf('apple-touch')>=0?180:32;icons.push({href:l.href,size:size});});"
            + "var mf=document.querySelector('link[rel=\"manifest\"][href]');"
            + "var meta=function(s){var e=document.querySelector(s);return e?e.content||'':'';};"
            + "return JSON.stringify({icons:icons,manifest:mf?mf.href:'',"
            + "appName:meta('meta[name=\"application-name\"]')||meta('meta[name=\"apple-mobile-web-app-title\"]'),"
            + "themeColor:meta('meta[name=\"theme-color\"]')});})()";

    static void install(Activity activity, WebView view, String title, Bitmap favicon) {
        String url = view.getUrl();
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
        ShortcutManager sm = activity.getSystemService(ShortcutManager.class);
        if (sm == null || !sm.isRequestPinShortcutSupported()) {
            Toast.makeText(activity, "Этот главный экран не поддерживает значки сайтов", Toast.LENGTH_LONG).show();
            return;
        }
        String host = hostOf(url);
        String fromTitle = title == null || title.trim().isEmpty() ? host : title.trim();
        final String startName = fromTitle.length() > 40 ? fromTitle.substring(0, 40).trim() : fromTitle;

        // Окно: значок, название и кнопка «Добавить»
        float dp = activity.getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = (int) (20 * dp);
        box.setPadding(pad, (int) (8 * dp), pad, 0);
        ImageView preview = new ImageView(activity);
        int size = (int) (72 * dp);
        box.addView(preview, new LinearLayout.LayoutParams(size, size));
        TextView hostView = new TextView(activity);
        hostView.setText(host);
        hostView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        hostView.setGravity(Gravity.CENTER);
        hostView.setPadding(0, (int) (6 * dp), 0, (int) (10 * dp));
        box.addView(hostView);
        EditText name = new EditText(activity);
        name.setSingleLine(true);
        name.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        name.setHint("Название");
        name.setText(startName);
        name.setSelectAllOnFocus(true);
        box.addView(name, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        TextView hint = new TextView(activity);
        hint.setText("Сайт откроется во весь экран, без адресной строки и вкладок.");
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        hint.setPadding(0, (int) (8 * dp), 0, 0);
        box.addView(hint);

        final Bitmap[] icon = {makeIcon(favicon, startName, null)};
        preview.setImageBitmap(icon[0]);
        final boolean[] edited = {false};
        name.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { if (name.hasFocus()) edited[0] = true; }
            @Override public void afterTextChanged(android.text.Editable s) { }
        });

        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("Установить как приложение")
                .setView(box)
                .setNegativeButton("Отмена", null)
                .setPositiveButton("Добавить", (d, w) -> {
                    String n = name.getText().toString().trim();
                    if (n.isEmpty()) n = host;
                    pin(activity, sm, url, n, icon[0]);
                })
                .create();
        dialog.show();

        // Ищем чёткий значок сайта в фоне и подменяем картинку, когда он найдётся
        String ua = view.getSettings().getUserAgentString();
        // Вход на сайт — в открытом профиле браузера
        String webProfile = Profiles.webProfile(activity);
        CookieManager cm = webProfile != null && Profiles.supported()
                ? androidx.webkit.ProfileStore.getInstance().getOrCreateProfile(webProfile).getCookieManager()
                : CookieManager.getInstance();
        String cookies = cm.getCookie(url);
        Handler main = new Handler(Looper.getMainLooper());
        view.evaluateJavascript(PAGE_INFO_JS, json -> Executors.newSingleThreadExecutor().execute(() -> {
            String[] better = new String[1];
            Bitmap found = findIcon(unquote(json), url, ua, cookies, better);
            String theme = themeColor(unquote(json));
            Bitmap result = found != null || theme != null ? makeIcon(found != null ? found : favicon, startName, theme) : null;
            main.post(() -> {
                if (!dialog.isShowing()) return;
                if (result != null) { icon[0] = result; preview.setImageBitmap(result); }
                if (better[0] != null && !edited[0]) name.setText(better[0]);
            });
        }));
    }

    private static void pin(Activity activity, ShortcutManager sm, String url, String name, Bitmap icon) {
        String id = randomId();
        try {
            File dir = new File(activity.getFilesDir(), "site-apps");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            try (FileOutputStream out = new FileOutputStream(new File(dir, id + ".png"))) {
                icon.compress(Bitmap.CompressFormat.PNG, 100, out);
            }
        } catch (Exception ignored) {
            // без сохранённой картинки в списке недавних будет значок Glassbrowser
        }
        Intent intent = new Intent(activity, WebAppActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse(url))
                .putExtra(EXTRA_ID, id)
                .putExtra(EXTRA_NAME, name)
                .putExtra(EXTRA_PROFILE, Profiles.current(activity));   // открывается в профиле, где установлен
        ShortcutInfo info = new ShortcutInfo.Builder(activity, "site-" + id)
                .setShortLabel(name)
                .setLongLabel(name)
                .setIcon(Icon.createWithAdaptiveBitmap(icon))
                .setIntent(intent)
                .build();
        try {
            sm.requestPinShortcut(info, null);
            Toast.makeText(activity, "Подтвердите добавление значка «" + name + "» на главный экран", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(activity, "Не удалось добавить значок", Toast.LENGTH_LONG).show();
        }
    }

    static Bitmap savedIcon(Activity activity, String id) {
        if (id == null || !id.matches("[a-f0-9]{12}")) return null;
        File f = new File(new File(activity.getFilesDir(), "site-apps"), id + ".png");
        return f.exists() ? BitmapFactory.decodeFile(f.getAbsolutePath()) : null;
    }

    // ───────────── Значок ─────────────

    private static class Candidate {
        final String href;
        final int size;

        Candidate(String href, int size) {
            this.href = href;
            this.size = size;
        }
    }

    /** Самый чёткий значок из страницы и манифеста сайта (или null). better[0] — короткое имя из манифеста. */
    private static Bitmap findIcon(String json, String pageUrl, String ua, String cookies, String[] better) {
        List<Candidate> list = new ArrayList<>();
        try {
            JSONObject info = new JSONObject(json);
            JSONArray icons = info.optJSONArray("icons");
            for (int i = 0; icons != null && i < icons.length(); i++) {
                JSONObject o = icons.optJSONObject(i);
                if (o != null) list.add(new Candidate(o.optString("href"), o.optInt("size", 32)));
            }
            String manifest = info.optString("manifest");
            if (manifest.startsWith("http")) {
                byte[] bytes = fetch(manifest, ua, sameHost(manifest, pageUrl) ? cookies : null, 512 * 1024);
                if (bytes != null) {
                    JSONObject m = new JSONObject(new String(bytes, "UTF-8"));
                    String shortName = m.optString("short_name", m.optString("name", "")).trim();
                    if (!shortName.isEmpty() && shortName.length() <= 30) better[0] = shortName;
                    JSONArray mi = m.optJSONArray("icons");
                    for (int i = 0; mi != null && i < mi.length(); i++) {
                        JSONObject o = mi.optJSONObject(i);
                        if (o == null || o.optString("purpose").contains("monochrome")) continue;
                        int s = 0;
                        for (String part : o.optString("sizes").split("\\s+")) {
                            int x = part.indexOf('x');
                            if (x > 0) try { s = Math.max(s, Integer.parseInt(part.substring(0, x))); } catch (NumberFormatException ignored) { }
                        }
                        list.add(new Candidate(new URL(new URL(manifest), o.optString("src")).toString(), s > 0 ? s : 192));
                    }
                }
            }
            if (better[0] == null) {
                String appName = info.optString("appName").trim();
                if (!appName.isEmpty() && appName.length() <= 30) better[0] = appName;
            }
        } catch (Exception ignored) {
        }
        try {
            list.add(new Candidate(new URL(new URL(pageUrl), "/apple-touch-icon.png").toString(), 100));
        } catch (Exception ignored) {
        }
        list.sort((a, b) -> b.size - a.size);
        Bitmap best = null;
        Set<String> seen = new HashSet<>();
        for (Candidate c : list) {
            if (!c.href.startsWith("http") || !seen.add(c.href)) continue;
            byte[] bytes = fetch(c.href, ua, sameHost(c.href, pageUrl) ? cookies : null, 2 * 1024 * 1024);
            if (bytes == null) continue;
            Bitmap b = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);   // PNG, JPEG, WebP, GIF, ICO
            if (b == null) continue;
            if (best == null || Math.min(b.getWidth(), b.getHeight()) > Math.min(best.getWidth(), best.getHeight())) best = b;
            if (Math.min(best.getWidth(), best.getHeight()) >= 96) break;
        }
        return best;
    }

    private static String themeColor(String json) {
        try {
            String c = new JSONObject(json).optString("themeColor").trim();
            if (c.matches("#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}")) return c;
        } catch (Exception ignored) {
        }
        return null;
    }

    /**
     * Квадратная картинка 432×432 для адаптивного значка: видна только середина (примерно 2/3),
     * поэтому значок сайта рисуется в ней. Без значка — плитка с первой буквой названия.
     */
    static Bitmap makeIcon(Bitmap site, String name, String themeColor) {
        Bitmap out = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        if (site != null && site.getWidth() > 0 && site.getHeight() > 0) {
            c.drawColor(Color.WHITE);
            int min = Math.min(site.getWidth(), site.getHeight());
            float area = min >= 96 ? 264f : 160f;   // маленький значок не растягиваем сильно, чтобы не расплылся
            float k = area / Math.max(site.getWidth(), site.getHeight());
            float w = site.getWidth() * k, h = site.getHeight() * k;
            c.drawBitmap(site, null, new RectF((ICON_PX - w) / 2f, (ICON_PX - h) / 2f, (ICON_PX + w) / 2f, (ICON_PX + h) / 2f), p);
            return out;
        }
        int color;
        try {
            color = themeColor != null ? Color.parseColor(themeColor) : letterColor(name);
        } catch (IllegalArgumentException e) {
            color = letterColor(name);
        }
        c.drawColor(color);
        p.setColor(Color.WHITE);
        p.setTextSize(170);
        p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        p.setTextAlign(Paint.Align.CENTER);
        String letter = name == null || name.trim().isEmpty() ? "?" : name.trim().substring(0, 1).toUpperCase();
        Paint.FontMetrics fm = p.getFontMetrics();
        c.drawText(letter, ICON_PX / 2f, ICON_PX / 2f - (fm.ascent + fm.descent) / 2f, p);
        return out;
    }

    private static int letterColor(String seed) {
        int[] colors = {0xFF1A73E8, 0xFF188038, 0xFFD93025, 0xFFE37400, 0xFF9334E6, 0xFF007B83, 0xFFC5221F, 0xFF3C4043};
        return colors[Math.abs((seed == null ? "" : seed).hashCode()) % colors.length];
    }

    // ───────────── Сеть ─────────────

    private static byte[] fetch(String url, String ua, String cookies, int max) {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(url).openConnection();
            con.setConnectTimeout(8000);
            con.setReadTimeout(8000);
            con.setInstanceFollowRedirects(cookies == null);   // куки не уходят на другой сайт при переадресации
            if (ua != null) con.setRequestProperty("User-Agent", ua);
            // Куки только для того же сайта, что и страница (значки иногда закрыты входом)
            if (cookies != null) con.setRequestProperty("Cookie", cookies);
            if (con.getResponseCode() != 200) return null;
            try (InputStream in = con.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n, total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > max) return null;
                    out.write(buf, 0, n);
                }
                return out.toByteArray();
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (con != null) con.disconnect();
        }
    }

    private static boolean sameHost(String a, String b) {
        String ha = Uri.parse(a).getHost(), hb = Uri.parse(b).getHost();
        return ha != null && ha.equalsIgnoreCase(hb);
    }

    static String hostOf(String url) {
        try {
            String h = Uri.parse(url).getHost();
            return h == null ? "" : h.replaceFirst("^www\\.", "");
        } catch (Exception e) {
            return "";
        }
    }

    private static String unquote(String js) {
        if (js == null || js.equals("null")) return "{}";
        try {
            return new JSONArray("[" + js + "]").getString(0);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static String randomId() {
        byte[] b = new byte[6];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x));
        return sb.toString();
    }
}
