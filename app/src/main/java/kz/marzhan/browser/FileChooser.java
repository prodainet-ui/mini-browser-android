package kz.marzhan.browser;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Выбор файлов для {@code <input type="file">} — кнопки «+», «Прикрепить», «Загрузить фото» на сайтах.
 *
 * Стандартный {@code FileChooserParams.createIntent()} берёт только первый тип из accept
 * (а если там расширение вроде «.pdf» — телефон не понимает, что показывать), не разрешает
 * выбрать несколько файлов, а {@code parseResult()} теряет выбор, когда галерея возвращает
 * файлы списком (ClipData). Здесь всё это учтено.
 */
final class FileChooser {
    private FileChooser() {}

    /** Окно выбора файлов с учётом всех типов из accept и выбора нескольких файлов. */
    static Intent intent(WebChromeClient.FileChooserParams params) {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        String[] mimes = mimeTypes(params.getAcceptTypes());
        if (mimes.length == 1) {
            i.setType(mimes[0]);
        } else {
            i.setType("*/*");
            if (mimes.length > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
        }
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        return i;
    }

    /**
     * Типы файлов из атрибута accept: «image/*», «image/png», «.jpg» → MIME-типы.
     * Пустой массив — подходят любые файлы.
     */
    static String[] mimeTypes(String[] accept) {
        Set<String> out = new LinkedHashSet<>();
        if (accept != null) {
            for (String entry : accept) {
                if (entry == null) continue;
                // WebView обычно уже делит accept по запятым, но на всякий случай делим ещё раз
                for (String raw : entry.split(",")) {
                    String t = raw.trim().toLowerCase(Locale.ROOT);
                    if (t.isEmpty()) continue;
                    if (t.equals("*/*") || t.equals("*")) return new String[0];
                    if (t.startsWith(".")) {
                        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.substring(1));
                        if (m != null) out.add(m);
                        else return new String[0]; // неизвестное расширение — лучше показать все файлы
                    } else if (t.indexOf('/') > 0) {
                        out.add(t);
                    }
                }
            }
        }
        return out.toArray(new String[0]);
    }

    /** Выбранные файлы: один (getData) или несколько (ClipData). null — ничего не выбрано. */
    static Uri[] result(int resultCode, Intent data) {
        if (resultCode != Activity.RESULT_OK || data == null) return null;
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int k = 0; k < clip.getItemCount(); k++) {
                Uri u = clip.getItemAt(k).getUri();
                if (u != null) uris.add(u);
            }
        }
        if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        return uris.isEmpty() ? null : uris.toArray(new Uri[0]);
    }
}
