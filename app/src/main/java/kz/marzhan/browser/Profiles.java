package kz.marzhan.browser;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Профили: у каждого свои входы на сайты (cookie и хранилище WebView), закладки, история, вкладки и панель инструментов.
 * Основной профиль хранит всё там же, где и раньше, поэтому прежние данные остаются в нём.
 * Нужна новая версия Android System WebView (функция MULTI_PROFILE); без неё профили недоступны.
 */
final class Profiles {
    static final String DEFAULT = "default";
    static final int MAX = 20;
    static final int[] COLORS = {0xFF1A73E8, 0xFFD93025, 0xFFE8A600, 0xFF188038, 0xFFD01884, 0xFF9334E6, 0xFF007B83, 0xFFFA7B17, 0xFF5F6368};
    static final String[] COLOR_NAMES = {"Синий", "Красный", "Жёлтый", "Зелёный", "Розовый", "Фиолетовый", "Бирюзовый", "Оранжевый", "Серый"};
    /** Настройки, которые у каждого профиля свои (у основного — прежние файлы). */
    private static final String[] PROFILE_PREFS = {"mb", "pins", "groups", "split", "toolbar"};

    static final class Profile {
        String id;
        String name;
        int color;

        String initial() {
            for (int i = 0; i < name.length(); i++) {
                int cp = name.codePointAt(i);
                if (Character.isLetterOrDigit(cp)) return new String(Character.toChars(cp)).toUpperCase();
            }
            return "?";
        }
    }

    private Profiles() { }

    static boolean supported() {
        try {
            return WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        } catch (Throwable e) {
            return false;
        }
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("profiles", Context.MODE_PRIVATE);
    }

    static List<Profile> list(Context c) {
        List<Profile> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(c).getString("list", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Profile p = new Profile();
                p.id = o.optString("id", "");
                p.name = o.optString("name", "Профиль");
                p.color = o.optInt("color", COLORS[0]);
                if (!p.id.matches("[a-z0-9]{1,24}") || find(out, p.id) != null) continue;
                out.add(p);
            }
        } catch (Exception ignored) { }
        if (find(out, DEFAULT) == null) {
            Profile p = new Profile();
            p.id = DEFAULT;
            p.name = "Основной";
            p.color = COLORS[0];
            out.add(0, p);
        }
        return out;
    }

    static Profile find(List<Profile> list, String id) {
        for (Profile p : list) if (p.id.equals(id)) return p;
        return null;
    }

    private static void save(Context c, List<Profile> list) {
        JSONArray a = new JSONArray();
        for (Profile p : list) {
            try {
                a.put(new JSONObject().put("id", p.id).put("name", p.name).put("color", p.color));
            } catch (Exception ignored) { }
        }
        prefs(c).edit().putString("list", a.toString()).commit();
    }

    /** Открытый профиль. Без поддержки профилей в WebView — всегда основной. */
    static String current(Context c) {
        if (!supported()) return DEFAULT;
        String id = prefs(c).getString("current", DEFAULT);
        return find(list(c), id) != null ? id : DEFAULT;
    }

    static Profile currentProfile(Context c) {
        return find(list(c), current(c));
    }

    static void setCurrent(Context c, String id) {
        prefs(c).edit().putString("current", id).commit();   // commit: сразу после этого окно пересоздаётся
    }

    /** Показывать ли окно выбора профиля при запуске (по умолчанию — да). */
    static boolean pickerOn(Context c) {
        return prefs(c).getBoolean("picker", true);
    }

    static void setPickerOn(Context c, boolean on) {
        prefs(c).edit().putBoolean("picker", on).apply();
    }

    /** Окно выбора нужно, когда профилей два и больше и галочка «Показывать при запуске» включена. */
    static boolean pickerNeeded(Context c) {
        return supported() && pickerOn(c) && list(c).size() > 1;
    }

    /** Имя файла настроек для открытого профиля: у основного — прежнее. */
    static String prefsName(Context c, String base) {
        return prefsNameFor(current(c), base);
    }

    /** Имя файла настроек для профиля с этим id. */
    static String prefsNameFor(String id, String base) {
        return DEFAULT.equals(id) ? base : base + "_p_" + id;
    }

    /** Имя профиля WebView или null для основного (он использует обычный профиль WebView). */
    static String webProfile(Context c) {
        String id = current(c);
        return DEFAULT.equals(id) ? null : "p_" + id;
    }

    static String clean(String name) {
        String n = name == null ? "" : name.trim().replaceAll("\\s+", " ");
        return n.length() > 30 ? n.substring(0, 30) : n;
    }

    static String add(Context c, String name, int color) {
        List<Profile> list = list(c);
        name = clean(name);
        if (name.isEmpty() || list.size() >= MAX) return null;
        java.util.Set<String> trash = trash(c);
        java.util.Random r = new java.util.Random();
        String id;
        do id = Long.toString(Math.abs(r.nextLong()), 36).substring(0, 8);
        while (find(list, id) != null || trash.contains(id) || DEFAULT.equals(id));
        Profile p = new Profile();
        p.id = id;
        p.name = name;
        p.color = color;
        list.add(p);
        save(c, list);
        return id;
    }

    static void update(Context c, String id, String name, int color) {
        List<Profile> list = list(c);
        Profile p = find(list, id);
        name = clean(name);
        if (p == null || name.isEmpty()) return;
        p.name = name;
        p.color = color;
        save(c, list);
    }

    /** Удаляет профиль вместе с его входами на сайты, закладками и историей. Основной и открытый — нельзя. */
    static boolean delete(Context c, String id) {
        if (DEFAULT.equals(id) || id.equals(current(c))) return false;
        List<Profile> list = list(c);
        Profile p = find(list, id);
        if (p == null) return false;
        list.remove(p);
        save(c, list);
        if (!wipe(c, id)) {   // WebView ещё держит профиль — сотрём при следующем запуске
            java.util.Set<String> trash = trash(c);
            trash.add(id);
            prefs(c).edit().putStringSet("trash", trash).commit();
        }
        return true;
    }

    private static java.util.Set<String> trash(Context c) {
        return new java.util.HashSet<>(prefs(c).getStringSet("trash", new java.util.HashSet<>()));
    }

    private static boolean wipe(Context c, String id) {
        for (String base : PROFILE_PREFS) c.deleteSharedPreferences(base + "_p_" + id);
        if (!supported()) return true;
        try {
            ProfileStore store = ProfileStore.getInstance();
            if (store.getProfile("p_" + id) != null) store.deleteProfile("p_" + id);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Дочищает профили, которые не удалось стереть сразу. Вызывать до создания вкладок. */
    static void emptyTrash(Context c) {
        java.util.Set<String> trash = trash(c);
        if (trash.isEmpty()) return;
        String current = current(c);
        java.util.Set<String> left = new java.util.HashSet<>();
        for (String id : trash) if (id.equals(current) || !wipe(c, id)) left.add(id);
        prefs(c).edit().putStringSet("trash", left).commit();
    }
}
