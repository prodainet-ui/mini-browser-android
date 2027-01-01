package kz.marzhan.browser;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Защита от адресов с буквами-двойниками: «gооgle.com», где «о» русская, выглядит как google.com.
 * Адрес переводим из вида xn--… в обычные буквы, делим по точкам и смотрим каждую часть отдельно:
 * • в одной части смешаны разные алфавиты (кириллица и латиница, греческие и латинские…) — подозрительно;
 * • часть целиком из русских букв, похожих на латинские («сор» = «cop»), в зоне вроде .com — подозрительно.
 * «пример.com» — нормальный адрес: кириллица и латиница в разных частях.
 * Те же правила в версии для Windows: desktop/homoglyph.js. Без Android-классов, чтобы проверять тестами.
 */
final class Homoglyph {
    private Homoglyph() {}

    static final String MIXED = "mixed", LOOKALIKE = "lookalike";

    /** Результат проверки. marks — номера символов (по кодовым точкам) в unicode, которые стоит выделить. */
    static final class Warning {
        final String reason, host, unicode, label, looksLike;
        final List<String> scripts;
        final int[] marks;

        Warning(String reason, String host, String unicode, String label, List<String> scripts, String looksLike, int[] marks) {
            this.reason = reason; this.host = host; this.unicode = unicode; this.label = label;
            this.scripts = scripts; this.looksLike = looksLike; this.marks = marks;
        }
    }

    // Смесь с латиницей, обычная для китайского, японского и корейского: её не считаем подозрительной
    private static final List<Set<String>> CJK_MIXES = Arrays.asList(
            new HashSet<>(Arrays.asList("Latin", "Han", "Hiragana", "Katakana")),
            new HashSet<>(Arrays.asList("Latin", "Han", "Hangul")),
            new HashSet<>(Arrays.asList("Latin", "Han", "Bopomofo")));

    // Буквы, которые выглядят как латинские
    private static final Map<Integer, Character> LOOKALIKE_MAP = new HashMap<>();
    static {
        String from = "асԁеԍһіјӏорԛѕԝхуүпгαορνικυχ";
        String to   = "acdeghijlopqswxyynraopvikux";
        for (int i = 0; i < from.length(); i++) LOOKALIKE_MAP.put((int) from.charAt(i), to.charAt(i));
    }

    // Зоны, где адрес целиком на кириллице — обычное дело
    private static final Set<String> CYRILLIC_TLDS = new HashSet<>(Arrays.asList(
            "ru", "su", "by", "ua", "kz", "bg", "rs", "mk", "kg", "tj", "mn", "uz", "moscow"));

    // Известные сайты: имя из одних двойников, похожее на них, подозрительно в любой зоне
    private static final Set<String> KNOWN = new HashSet<>(Arrays.asList(
            "google", "gmail", "youtube", "apple", "icloud", "paypal", "facebook", "instagram", "whatsapp",
            "telegram", "microsoft", "outlook", "live", "office", "amazon", "netflix", "github", "twitter", "tiktok", "discord",
            "steam", "steampowered", "roblox", "epicgames", "yandex", "mail", "vk", "kaspi", "halykbank", "homebank", "egov",
            "sber", "sberbank", "tinkoff", "binance", "wildberries", "ozon", "olx", "avito", "openai", "chatgpt", "claude"));

    private static final Map<String, String> SCRIPT_NAMES = new HashMap<>();
    static {
        SCRIPT_NAMES.put("Latin", "латиница");
        SCRIPT_NAMES.put("Cyrillic", "кириллица");
        SCRIPT_NAMES.put("Greek", "греческие буквы");
        SCRIPT_NAMES.put("Armenian", "армянские буквы");
        SCRIPT_NAMES.put("Georgian", "грузинские буквы");
        SCRIPT_NAMES.put("Cherokee", "буквы чероки");
        SCRIPT_NAMES.put("Arabic", "арабские буквы");
        SCRIPT_NAMES.put("Hebrew", "буквы иврита");
    }

    /** Письменность символа или null для цифр, дефиса и прочих общих знаков. */
    static String scriptOf(int cp) {
        Character.UnicodeScript s;
        try { s = Character.UnicodeScript.of(cp); } catch (IllegalArgumentException e) { return null; }
        switch (s) {
            case COMMON: case INHERITED: case UNKNOWN: return null;
            case LATIN: return "Latin";
            case CYRILLIC: return "Cyrillic";
            case GREEK: return "Greek";
            case HAN: return "Han";
            case HIRAGANA: return "Hiragana";
            case KATAKANA: return "Katakana";
            case HANGUL: return "Hangul";
            case BOPOMOFO: return "Bopomofo";
            case ARMENIAN: return "Armenian";
            case GEORGIAN: return "Georgian";
            case CHEROKEE: return "Cherokee";
            case ARABIC: return "Arabic";
            case HEBREW: return "Hebrew";
            default: return s.name();
        }
    }

    private static boolean isIp(String host) {
        return host.matches("\\d{1,3}(\\.\\d{1,3}){3}") || host.contains(":");
    }

    /** Похожее имя латиницей, если каждую не латинскую букву можно заменить двойником; иначе null. */
    static String skeleton(String label) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < label.length(); ) {
            int cp = label.codePointAt(i);
            i += Character.charCount(cp);
            String s = scriptOf(cp);
            if (s == null || "Latin".equals(s)) out.appendCodePoint(cp);
            else if (LOOKALIKE_MAP.containsKey(cp)) out.append(LOOKALIKE_MAP.get(cp));
            else return null;
        }
        return out.toString();
    }

    /** Часть адреса из вида xn--… в обычные буквы (RFC 3492). Если не разобрать — null. */
    static String decodePunycode(String label) {
        if (!label.startsWith("xn--")) return label;
        String in = label.substring(4);
        final int base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
        int n = 128, bias = 72, i = 0;
        StringBuilder out = new StringBuilder();
        int d = in.lastIndexOf('-');
        if (d > 0) {
            for (int j = 0; j < d; j++) {
                char c = in.charAt(j);
                if (c >= 128) return null;
                out.append(c);
            }
        }
        List<Integer> cps = new ArrayList<>();
        for (int j = 0; j < out.length(); j++) cps.add((int) out.charAt(j));
        int pos = d > 0 ? d + 1 : 0;
        while (pos < in.length()) {
            int oldi = i, w = 1;
            for (int k = base; ; k += base) {
                if (pos >= in.length()) return null;
                char c = in.charAt(pos++);
                int digit = c >= '0' && c <= '9' ? c - 22 : c >= 'a' && c <= 'z' ? c - 'a' : c >= 'A' && c <= 'Z' ? c - 'A' : -1;
                if (digit < 0) return null;
                if (digit > (Integer.MAX_VALUE - i) / w) return null;
                i += digit * w;
                int t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
                if (digit < t) break;
                if (w > Integer.MAX_VALUE / (base - t)) return null;
                w *= base - t;
            }
            int len = cps.size() + 1;
            int delta = oldi == 0 ? (i - oldi) / damp : (i - oldi) / 2;
            delta += delta / len;
            int k = 0;
            while (delta > ((base - tMin) * tMax) / 2) { delta /= base - tMin; k += base; }
            bias = k + (base - tMin + 1) * delta / (delta + skew);
            if (i / len > Integer.MAX_VALUE - n) return null;
            n += i / len;
            i %= len;
            if (n > 0x10FFFF) return null;
            cps.add(i, n);
            i++;
        }
        StringBuilder res = new StringBuilder();
        for (int cp : cps) res.appendCodePoint(cp);
        return res.toString();
    }

    private static int cpLength(String s) { return s.codePointCount(0, s.length()); }

    /** Проверка имени сайта. null — всё в порядке. */
    static Warning checkHost(String host) {
        if (host == null) return null;
        host = host.trim().toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (host.isEmpty() || isIp(host) || !host.contains(".")) return null;

        String[] ascii = host.split("\\.", -1);
        String[] labels = new String[ascii.length];
        for (int i = 0; i < ascii.length; i++) {
            String u = decodePunycode(ascii[i]);
            labels[i] = u == null ? ascii[i] : u.toLowerCase(Locale.ROOT);   // не разобрать — оставляем как есть
        }
        String unicode = String.join(".", labels);
        String tld = labels[labels.length - 1];
        boolean tldCyrillic = CYRILLIC_TLDS.contains(tld) || hasScript(tld, "Cyrillic");
        boolean tldGreek = "gr".equals(tld) || hasScript(tld, "Greek");

        for (int li = 0; li < labels.length; li++) {
            String label = labels[li];
            Map<String, Integer> counts = new LinkedHashMap<>();
            for (int i = 0; i < label.length(); ) {
                int cp = label.codePointAt(i);
                i += Character.charCount(cp);
                String s = scriptOf(cp);
                if (s != null) counts.merge(s, 1, Integer::sum);
            }
            List<String> scripts = new ArrayList<>(counts.keySet());
            String reason = null;
            if (scripts.size() > 1) {
                boolean cjk = false;
                for (Set<String> mix : CJK_MIXES) if (mix.containsAll(scripts)) cjk = true;
                if (!cjk) reason = MIXED;
            } else if (li < labels.length - 1 && scripts.size() == 1
                    && ("Cyrillic".equals(scripts.get(0)) || "Greek".equals(scripts.get(0)))) {
                String sk = skeleton(label);
                boolean foreignZone = "Cyrillic".equals(scripts.get(0)) ? !tldCyrillic : !tldGreek;
                if (sk != null && sk.matches(".*[a-z].*") && (KNOWN.contains(sk) || foreignZone)) reason = LOOKALIKE;
            }
            if (reason == null) continue;

            // Похожий адрес латиницей, если все буквы заменяются двойниками
            StringBuilder alike = new StringBuilder();
            boolean all = true;
            for (int i = 0; i < labels.length; i++) {
                String sk = skeleton(labels[i]);
                if (sk == null) { all = false; break; }
                if (i > 0) alike.append('.');
                alike.append(sk);
            }
            String looksLike = all && !alike.toString().equals(unicode) ? alike.toString() : null;

            // Выделяем буквы алфавита, которого в этой части меньше (или все не латинские)
            String main;
            if (LOOKALIKE.equals(reason) || scripts.contains("Latin")) main = "Latin";
            else {
                main = scripts.get(0);
                for (String s : scripts) if (counts.get(s) > counts.get(main)) main = s;
            }
            List<Integer> marks = new ArrayList<>();
            int pos = 0;
            for (int i = 0; i < li; i++) pos += cpLength(labels[i]) + 1;
            for (int i = 0; i < label.length(); ) {
                int cp = label.codePointAt(i);
                i += Character.charCount(cp);
                String s = scriptOf(cp);
                if (s != null && !s.equals(main)) marks.add(pos);
                pos++;
            }
            int[] m = new int[marks.size()];
            for (int i = 0; i < m.length; i++) m[i] = marks.get(i);
            return new Warning(reason, host, unicode, label, scripts, looksLike, m);
        }
        return null;
    }

    private static boolean hasScript(String s, String script) {
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            i += Character.charCount(cp);
            if (script.equals(scriptOf(cp))) return true;
        }
        return false;
    }

    /** Проверка адреса страницы: только http и https, путь не смотрим. */
    static Warning checkUrl(String url) {
        if (url == null) return null;
        String lower = url.toLowerCase(Locale.ROOT);
        int start = lower.startsWith("https://") ? 8 : lower.startsWith("http://") ? 7 : -1;
        if (start < 0) return null;
        int end = start;
        while (end < url.length() && "/?#".indexOf(url.charAt(end)) < 0) end++;
        String authority = url.substring(start, end);
        int at = authority.lastIndexOf('@');
        if (at >= 0) authority = authority.substring(at + 1);
        if (authority.startsWith("[")) return null;   // IPv6
        int colon = authority.indexOf(':');
        if (colon >= 0) authority = authority.substring(0, colon);
        return checkHost(authority);
    }

    /** Текст предупреждения по-русски. */
    static String describe(Warning w) {
        if (w == null) return "";
        if (LOOKALIKE.equals(w.reason)) {
            return "Адрес написан русскими буквами, похожими на латинские"
                    + (w.looksLike != null ? ", и выглядит как " + w.looksLike : "") + ".";
        }
        Set<String> names = new java.util.LinkedHashSet<>();
        for (String s : w.scripts) names.add(SCRIPT_NAMES.containsKey(s) ? SCRIPT_NAMES.get(s) : "другие буквы");
        return "В одной части адреса смешаны " + String.join(" и ", names)
                + (w.looksLike != null ? ": он выглядит как " + w.looksLike : "") + ".";
    }
}
