package kz.marzhan.browser;

import android.content.Context;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;

/**
 * Блокировка рекламы и трекеров по списку доменов (assets/adblock/hosts.txt).
 * Полный список (StevenBlack hosts: реклама, трекеры, вредоносные сайты) подкладывается
 * при сборке APK; в репозитории лежит короткий запасной список.
 */
final class AdBlock {
    private static volatile Set<String> domains = new HashSet<>();
    private static volatile boolean loading;

    private AdBlock() {
    }

    static void load(Context context) {
        if (loading || !domains.isEmpty()) return;
        loading = true;
        Context app = context.getApplicationContext();
        Executors.newSingleThreadExecutor().execute(() -> {
            Set<String> set = new HashSet<>(160_000);
            try (BufferedReader r = new BufferedReader(new InputStreamReader(
                    app.getAssets().open("adblock/hosts.txt"), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    line = line.trim();
                    if (!line.isEmpty() && line.charAt(0) != '#') set.add(line.toLowerCase());
                }
            } catch (Exception ignored) {
            }
            domains = set;
            loading = false;
        });
    }

    static int size() {
        return domains.size();
    }

    /** Блокировать ли запрос к этому хосту: проверяем сам хост и все родительские домены. */
    static boolean blocks(String host) {
        Set<String> set = domains;
        if (host == null || set.isEmpty()) return false;
        String h = host.toLowerCase();
        while (true) {
            if (set.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0 || h.indexOf('.', dot + 1) < 0) return false;   // дошли до домена второго уровня
            h = h.substring(dot + 1);
        }
    }
}
