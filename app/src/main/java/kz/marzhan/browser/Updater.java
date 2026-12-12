package kz.marzhan.browser;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Проверка обновлений через GitHub Releases: если вышла версия новее установленной,
 * предлагает скачать APK и сразу открывает окно установки.
 */
final class Updater {
    private static final String API =
            "https://api.github.com/repos/prodainet-ui/mini-browser-android/releases/latest";
    private static final long DAY = 24 * 60 * 60 * 1000L;

    private final Activity activity;
    private final SharedPreferences prefs;
    private long downloadId = -1;
    private BroadcastReceiver receiver;

    Updater(Activity activity) {
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("mb", Context.MODE_PRIVATE);
    }

    private static final class Release {
        int build;
        String version, apkUrl, notes;
    }

    /** @param manual true — пользователь сам нажал «Проверить обновления» */
    void check(boolean manual) {
        if (!manual && System.currentTimeMillis() - prefs.getLong("updateChecked", 0) < DAY) return;
        Executors.newSingleThreadExecutor().execute(() -> {
            Release r = null;
            try {
                r = fetch();
            } catch (Exception ignored) {
            }
            final Release release = r;
            activity.runOnUiThread(() -> onChecked(release, manual));
        });
    }

    private static Release fetch() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(API).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "Glassbrowser-Android");
        String body;
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            body = new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
        JSONObject json = new JSONObject(body);
        Matcher m = Pattern.compile("^v1\\.0\\.(\\d+)$").matcher(json.optString("tag_name"));
        if (!m.find()) return null;
        Release r = new Release();
        r.build = Integer.parseInt(m.group(1));
        r.version = "1.0." + r.build;
        JSONArray assets = json.optJSONArray("assets");
        for (int i = 0; assets != null && i < assets.length(); i++) {
            JSONObject a = assets.optJSONObject(i);
            if (a != null && a.optString("name").endsWith(".apk")) r.apkUrl = a.optString("browser_download_url");
        }
        Matcher notes = Pattern.compile("Что нового:\\s*(.+)").matcher(json.optString("body"));
        r.notes = notes.find() ? notes.group(1).trim() : null;
        return r.apkUrl == null ? null : r;
    }

    private int installedBuild() {
        try {
            return (int) activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).getLongVersionCode();
        } catch (Exception e) {
            return Integer.MAX_VALUE;
        }
    }

    private void onChecked(Release r, boolean manual) {
        if (activity.isFinishing()) return;
        if (r == null) {
            if (manual) toast("Не удалось проверить обновления. Проверьте подключение к интернету.");
            return;
        }
        prefs.edit().putLong("updateChecked", System.currentTimeMillis()).apply();
        if (r.build <= installedBuild()) {
            if (manual) toast("У вас последняя версия Glassbrowser");
            return;
        }
        if (!manual && r.version.equals(prefs.getString("updateSkipped", ""))) return;

        String message = "Доступна новая версия " + r.version + "."
                + (r.notes != null ? "\n\nЧто нового: " + r.notes : "")
                + "\n\nВкладки и закладки сохранятся.";
        new AlertDialog.Builder(activity)
                .setTitle("Обновление Glassbrowser")
                .setMessage(message)
                .setPositiveButton("Скачать и установить", (d, w) -> download(r))
                .setNegativeButton("Позже", null)
                .setNeutralButton("Пропустить версию", (d, w) ->
                        prefs.edit().putString("updateSkipped", r.version).apply())
                .show();
    }

    private void download(Release r) {
        try {
            String name = "Glassbrowser-" + r.version + ".apk";
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(r.apkUrl))
                    .setTitle("Glassbrowser " + r.version)
                    .setDescription("Загрузка обновления")
                    .setMimeType("application/vnd.android.package-archive")
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            downloadId = dm.enqueue(req);
            listenForDownload(dm);
            toast("Загружается обновление " + r.version + "…");
        } catch (Exception e) {
            toast("Не удалось начать загрузку обновления");
        }
    }

    private void listenForDownload(DownloadManager dm) {
        unregister();
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -2) != downloadId) return;
                unregister();
                Uri apk = dm.getUriForDownloadedFile(downloadId);
                if (apk == null) {
                    toast("Обновление не загрузилось. Попробуйте ещё раз.");
                    return;
                }
                Intent install = new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(apk, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    activity.startActivity(install);
                } catch (ActivityNotFoundException e) {
                    toast("Откройте загруженный файл из уведомления, чтобы установить");
                }
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        else activity.registerReceiver(receiver, filter);
    }

    void unregister() {
        if (receiver == null) return;
        try {
            activity.unregisterReceiver(receiver);
        } catch (IllegalArgumentException ignored) {
        }
        receiver = null;
    }

    private void toast(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }
}
