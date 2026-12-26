package kz.marzhan.browser;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Закладки, история и открытые вкладки (свои у каждого профиля) и общие настройки приложения. */
final class Store {
    private static final int MAX_HISTORY = 1000;

    /** Общие настройки: тема, блокировка рекламы и т. д. */
    private final SharedPreferences prefs;
    /** Данные открытого профиля: закладки, история, вкладки. У основного профиля это тот же файл «mb». */
    private final SharedPreferences data;
    final JSONArray history;
    final JSONArray bookmarks;

    Store(Context context) {
        prefs = context.getSharedPreferences("mb", Context.MODE_PRIVATE);
        data = context.getSharedPreferences(Profiles.prefsName(context, "mb"), Context.MODE_PRIVATE);
        history = load("history");
        bookmarks = load("bookmarks");
    }

    private JSONArray load(String key) {
        try {
            return new JSONArray(data.getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    void save() {
        data.edit()
                .putString("history", history.toString())
                .putString("bookmarks", bookmarks.toString())
                .apply();
    }

    static JSONObject entry(String url, String title) {
        JSONObject o = new JSONObject();
        try {
            o.put("url", url);
            o.put("title", title == null || title.isEmpty() ? url : title);
            o.put("time", System.currentTimeMillis());
        } catch (JSONException ignored) {
        }
        return o;
    }

    // ───── История ─────

    void addHistory(String url, String title) {
        int n = history.length();
        JSONObject last = n > 0 ? history.optJSONObject(n - 1) : null;
        if (last != null && url.equals(last.optString("url"))) {
            try {
                last.put("time", System.currentTimeMillis());
                if (title != null && !title.isEmpty()) last.put("title", title);
            } catch (JSONException ignored) {
            }
        } else {
            history.put(entry(url, title));
        }
        while (history.length() > MAX_HISTORY) history.remove(0);
    }

    void updateHistoryTitle(String url, String title) {
        int n = history.length();
        JSONObject last = n > 0 ? history.optJSONObject(n - 1) : null;
        if (last != null && url.equals(last.optString("url")) && title != null && !title.isEmpty()) {
            try {
                last.put("title", title);
            } catch (JSONException ignored) {
            }
        }
    }

    /** Последние уникальные адреса, сначала новые. */
    List<JSONObject> recentHistory(int limit) {
        List<JSONObject> out = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = history.length() - 1; i >= 0 && out.size() < limit; i--) {
            JSONObject h = history.optJSONObject(i);
            if (h == null || !seen.add(h.optString("url"))) continue;
            out.add(h);
        }
        return out;
    }

    void clearHistory() {
        while (history.length() > 0) history.remove(0);
        save();
    }

    /** Самые посещаемые сайты — для плиток начальной страницы. */
    JSONArray topSites() {
        Map<String, long[]> stats = new HashMap<>(); // host -> [count, lastTime]
        Map<String, String> origins = new HashMap<>();
        for (int i = 0; i < history.length(); i++) {
            JSONObject h = history.optJSONObject(i);
            if (h == null) continue;
            Uri u = Uri.parse(h.optString("url"));
            String scheme = u.getScheme();
            String host = u.getHost();
            if (host == null || !("http".equals(scheme) || "https".equals(scheme))) continue;
            long[] s = stats.get(host);
            if (s == null) {
                s = new long[]{0, 0};
                stats.put(host, s);
                origins.put(host, scheme + "://" + u.getEncodedAuthority() + "/");
            }
            s[0]++;
            s[1] = Math.max(s[1], h.optLong("time"));
        }
        List<Map.Entry<String, long[]>> list = new ArrayList<>(stats.entrySet());
        list.sort((a, b) -> a.getValue()[0] != b.getValue()[0]
                ? Long.compare(b.getValue()[0], a.getValue()[0])
                : Long.compare(b.getValue()[1], a.getValue()[1]));
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.size() && i < 12; i++) {
            String host = list.get(i).getKey();
            JSONObject o = new JSONObject();
            try {
                o.put("url", origins.get(host));
                o.put("title", host.startsWith("www.") ? host.substring(4) : host);
            } catch (JSONException ignored) {
            }
            out.put(o);
        }
        return out;
    }

    // ───── Закладки ─────

    int bookmarkIndex(String url) {
        for (int i = 0; i < bookmarks.length(); i++) {
            JSONObject b = bookmarks.optJSONObject(i);
            if (b != null && url.equals(b.optString("url"))) return i;
        }
        return -1;
    }

    /** @return true, если закладка добавлена, false — если удалена. */
    boolean toggleBookmark(String url, String title) {
        int i = bookmarkIndex(url);
        if (i >= 0) bookmarks.remove(i);
        else bookmarks.put(entry(url, title));
        save();
        return i < 0;
    }

    void removeBookmark(int index) {
        bookmarks.remove(index);
        save();
    }

    // ───── Вкладки и настройки ─────

    void saveSession(List<String> urls, int active) {
        data.edit()
                .putString("session", new JSONArray(urls).toString())
                .putInt("sessionActive", active)
                .apply();
    }

    List<String> loadSession() {
        List<String> out = new ArrayList<>();
        JSONArray a = load("session");
        for (int i = 0; i < a.length(); i++) {
            String u = a.optString(i, "");
            if (!u.isEmpty()) out.add(u);
        }
        return out;
    }

    int sessionActive() {
        return data.getInt("sessionActive", 0);
    }

    /** system | light | dark */
    static String theme(Context context) {
        return context.getSharedPreferences("mb", Context.MODE_PRIVATE).getString("theme", "system");
    }

    void setTheme(String theme) {
        prefs.edit().putString("theme", theme).commit(); // commit: сразу после этого окно пересоздаётся
    }

    /** default | emerald | ocean | sunset | rose | graphite */
    static String palette(Context context) {
        return context.getSharedPreferences("mb", Context.MODE_PRIVATE).getString("palette", "default");
    }

    void setPalette(String palette) {
        prefs.edit().putString("palette", palette).commit(); // commit: сразу после этого окно пересоздаётся
    }

    boolean darkenSites() {
        return prefs.getBoolean("darkenSites", false);
    }

    void setDarkenSites(boolean on) {
        prefs.edit().putBoolean("darkenSites", on).apply();
    }

    /** Тёмные сайты: светлые страницы перекрашиваются в тёмные в любой теме и на любой версии Android. */
    boolean darkPages() {
        return prefs.getBoolean("darkPages", false);
    }

    void setDarkPages(boolean on) {
        prefs.edit().putBoolean("darkPages", on).apply();
    }

    /** Сайты, которые не затемняются. */
    java.util.Set<String> darkOff() {
        return new java.util.HashSet<>(prefs.getStringSet("darkOff", new java.util.HashSet<>()));
    }

    void setDarkOff(java.util.Set<String> hosts) {
        prefs.edit().putStringSet("darkOff", new java.util.HashSet<>(hosts)).apply();
    }

    boolean adblock() {
        return prefs.getBoolean("adblock", true);
    }

    void setAdblock(boolean on) {
        prefs.edit().putBoolean("adblock", on).apply();
    }

    boolean cookieReject() {
        return prefs.getBoolean("cookieReject", true);
    }

    void setCookieReject(boolean on) {
        prefs.edit().putBoolean("cookieReject", on).apply();
    }

    /** Сайты, на которых реклама разрешена. */
    java.util.Set<String> adAllowed() {
        return new java.util.HashSet<>(prefs.getStringSet("adAllow", new java.util.HashSet<>()));
    }

    void setAdAllowed(java.util.Set<String> hosts) {
        prefs.edit().putStringSet("adAllow", new java.util.HashSet<>(hosts)).apply();
    }

    boolean performance() {
        return prefs.getBoolean("performance", false);
    }

    void setPerformance(boolean on) {
        prefs.edit().putBoolean("performance", on).apply();
    }

    // ───── Режим чтения: размер текста, шрифт и фон ─────

    int readerSize() {
        return prefs.getInt("readerSize", 18);
    }

    String readerFont() {
        return prefs.getString("readerFont", "serif");
    }

    String readerBg() {
        return prefs.getString("readerBg", "auto");
    }

    void setReader(int size, String font, String bg) {
        prefs.edit().putInt("readerSize", size).putString("readerFont", font).putString("readerBg", bg).apply();
    }

    // ───── Чтение вслух: скорость ─────

    float speakRate() {
        return prefs.getFloat("speakRate", 1f);
    }

    void setSpeakRate(float rate) {
        prefs.edit().putFloat("speakRate", rate).apply();
    }

    // ───── Панель инструментов (своя у каждого профиля) ─────

    String toolbar(Context context) {
        return context.getSharedPreferences(Profiles.prefsName(context, "toolbar"), Context.MODE_PRIVATE).getString("layout", "");
    }

    void setToolbar(Context context, String layout) {
        context.getSharedPreferences(Profiles.prefsName(context, "toolbar"), Context.MODE_PRIVATE).edit().putString("layout", layout).apply();
    }

    boolean desktopMode() {
        return prefs.getBoolean("desktopMode", false);
    }

    void setDesktopMode(boolean on) {
        prefs.edit().putBoolean("desktopMode", on).apply();
    }
}
