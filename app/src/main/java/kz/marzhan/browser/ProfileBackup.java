package kz.marzhan.browser;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Экспорт и импорт профилей одним файлом .json: имя, цвет, закладки, панель инструментов и, по желанию, история.
 * Входы на сайты (cookie), пароли и открытые вкладки в файл не попадают: он не зашифрован.
 * Импорт всегда создаёт новые профили и не меняет существующие.
 */
final class ProfileBackup {
    static final String FORMAT = "glassbrowser-profiles";
    static final int VERSION = 1;
    static final int MAX_BYTES = 20 * 1024 * 1024;
    private static final int MAX_BOOKMARKS = 20000;
    private static final int MAX_HISTORY = 1000;

    private ProfileBackup() { }

    // ───── Экспорт ─────

    static String export(Context c, List<Profiles.Profile> profiles, boolean withHistory) throws JSONException {
        JSONArray list = new JSONArray();
        for (Profiles.Profile p : profiles) {
            SharedPreferences data = c.getSharedPreferences(Profiles.prefsNameFor(p.id, "mb"), Context.MODE_PRIVATE);
            JSONObject o = new JSONObject();
            o.put("name", p.name);
            o.put("color", String.format(Locale.ROOT, "#%06X", p.color & 0xFFFFFF));
            o.put("bookmarks", entries(array(data.getString("bookmarks", "[]")), MAX_BOOKMARKS, true));
            if (withHistory) o.put("history", entries(array(data.getString("history", "[]")), MAX_HISTORY, false));
            o.put("androidToolbar", c.getSharedPreferences(Profiles.prefsNameFor(p.id, "toolbar"), Context.MODE_PRIVATE).getString("layout", ""));
            list.put(o);
        }
        return new JSONObject().put("format", FORMAT).put("version", VERSION).put("profiles", list).toString(2);
    }

    // ───── Импорт ─────

    /** Проверяет файл и возвращает очищенный список профилей. */
    static List<JSONObject> parse(String text) throws JSONException {
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        JSONObject root = new JSONObject(text);
        if (!FORMAT.equals(root.optString("format"))) throw new JSONException("format");
        if (root.optInt("version", 0) != VERSION) throw new JSONException("version");
        JSONArray list = root.getJSONArray("profiles");
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            String name = Profiles.clean(o.optString("name", ""));
            JSONObject p = new JSONObject();
            p.put("name", name.isEmpty() ? "Профиль" : name);
            p.put("color", color(o.optString("color", "")));
            p.put("bookmarks", entries(o.optJSONArray("bookmarks"), MAX_BOOKMARKS, true));
            p.put("history", entries(o.optJSONArray("history"), MAX_HISTORY, false));
            p.put("androidToolbar", o.optString("androidToolbar", ""));
            out.add(p);
        }
        if (out.isEmpty()) throw new JSONException("empty");
        return out;
    }

    /** Создаёт новый профиль из проверенных данных. Возвращает его имя или null, если профилей уже слишком много. */
    static String create(Context c, JSONObject p) {
        Set<String> names = new HashSet<>();
        for (Profiles.Profile old : Profiles.list(c)) names.add(old.name);
        String name = uniqueName(p.optString("name"), names);
        String id = Profiles.add(c, name, p.optInt("color", Profiles.COLORS[0]));
        if (id == null) return null;
        c.getSharedPreferences(Profiles.prefsNameFor(id, "mb"), Context.MODE_PRIVATE).edit()
                .putString("bookmarks", String.valueOf(p.optJSONArray("bookmarks")))
                .putString("history", String.valueOf(p.optJSONArray("history")))
                .commit();
        c.getSharedPreferences(Profiles.prefsNameFor(id, "toolbar"), Context.MODE_PRIVATE).edit()
                .putString("layout", p.optString("androidToolbar")).commit();
        return name;
    }

    static String uniqueName(String name, Set<String> taken) {
        if (!taken.contains(name)) return name;
        for (int i = 2; ; i++) {
            String suffix = " (" + i + ")";
            String base = name.length() + suffix.length() > 30 ? name.substring(0, 30 - suffix.length()).trim() : name;
            if (!taken.contains(base + suffix)) return base + suffix;
        }
    }

    static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > MAX_BYTES) throw new IOException("too big");
        }
        return out.toString("UTF-8");
    }

    // ───── Проверка данных ─────

    /** Оставляет только обычные сайты: ссылки javascript:, file: и подобные из чужого файла не принимаются. */
    static JSONArray entries(JSONArray in, int max, boolean unique) throws JSONException {
        JSONArray out = new JSONArray();
        if (in == null) return out;
        Set<String> seen = new HashSet<>();
        // если записей слишком много, остаются последние (самые новые)
        for (int i = Math.max(0, in.length() - max); i < in.length(); i++) {
            JSONObject e = in.optJSONObject(i);
            if (e == null) continue;
            String url = e.optString("url", "").trim();
            String low = url.toLowerCase(Locale.ROOT);
            if (!low.startsWith("http://") && !low.startsWith("https://")) continue;
            if (unique && !seen.add(url)) continue;
            String title = e.optString("title", "");
            out.put(new JSONObject().put("url", url).put("title", title.isEmpty() ? url : title).put("time", e.optLong("time", 0)));
        }
        return out;
    }

    private static int color(String hex) {
        if (hex.matches("#[0-9a-fA-F]{6}")) return 0xFF000000 | Integer.parseInt(hex.substring(1), 16);
        return Profiles.COLORS[0];
    }

    private static JSONArray array(String s) {
        try {
            return new JSONArray(s);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}
