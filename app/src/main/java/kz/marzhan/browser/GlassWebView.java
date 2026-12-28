package kz.marzhan.browser;

import android.content.ClipDescription;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputConnectionWrapper;
import android.view.inputmethod.InputContentInfo;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * WebView, в поле которого можно вставить картинку с клавиатуры: из буфера обмена Gboard,
 * стикер или GIF. Chrome и обычный WebView на такое отвечают «вставка изображений не поддерживается».
 *
 * Клавиатура отдаёт картинку через commitContent; мы читаем её и передаём странице
 * как обычную вставку (событие paste с файлом) — так её принимают чаты и редакторы.
 * Если сайт вставку файлов не обрабатывает, но поле редактируемое, картинка вставляется в текст.
 */
public class GlassWebView extends WebView {
    /** Больше не передаём: строка base64 в JavaScript становится слишком тяжёлой. */
    static final int MAX_BYTES = 15 * 1024 * 1024;

    private static final String[] IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp", "image/*"};

    public GlassWebView(Context context) {
        super(context);
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection ic = super.onCreateInputConnection(outAttrs);
        if (ic == null) return null;   // фокус не в поле ввода
        Set<String> types = new LinkedHashSet<>();
        if (outAttrs.contentMimeTypes != null) for (String t : outAttrs.contentMimeTypes) types.add(t);
        for (String t : IMAGE_TYPES) types.add(t);
        outAttrs.contentMimeTypes = types.toArray(new String[0]);
        return new InputConnectionWrapper(ic, false) {
            @Override
            public boolean commitContent(InputContentInfo info, int flags, Bundle opts) {
                if (info == null || !isImage(info.getDescription())) return super.commitContent(info, flags, opts);
                try {
                    if ((flags & InputConnection.INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0) info.requestPermission();
                } catch (Exception e) {
                    return false;
                }
                new Thread(() -> deliver(info), "keyboard-image").start();
                return true;
            }
        };
    }

    private static boolean isImage(ClipDescription d) {
        if (d == null) return false;
        for (int i = 0; i < d.getMimeTypeCount(); i++) {
            if (d.getMimeType(i).toLowerCase().startsWith("image/")) return true;
        }
        return false;
    }

    /** Читает картинку (в фоне) и вставляет её на страницу (в главном потоке). */
    private void deliver(InputContentInfo info) {
        byte[] bytes = null;
        String mime = null;
        try {
            Uri uri = info.getContentUri();
            mime = getContext().getContentResolver().getType(uri);
            if (mime == null || !mime.startsWith("image/")) mime = firstImageType(info.getDescription());
            bytes = read(uri);
        } catch (Exception ignored) {
            // не удалось прочитать — сообщим ниже
        } finally {
            try { info.releasePermission(); } catch (Exception ignored) { /* разрешения могло и не быть */ }
        }
        final byte[] data = bytes;
        final String type = mime == null ? "image/png" : mime;
        post(() -> {
            if (data == null) { toast("Не удалось вставить картинку"); return; }
            if (data.length > MAX_BYTES) { toast("Картинка слишком большая для вставки — прикрепите её кнопкой на сайте"); return; }
            evaluateJavascript(pasteScript(data, type), result -> {
                if (result == null || !result.contains("ok"))
                    toast("Этот сайт не принимает картинки вставкой — прикрепите её кнопкой на сайте");
            });
        });
    }

    private static String firstImageType(ClipDescription d) {
        if (d != null) {
            for (int i = 0; i < d.getMimeTypeCount(); i++) {
                String t = d.getMimeType(i).toLowerCase();
                if (t.startsWith("image/") && !t.equals("image/*")) return t;
            }
        }
        return "image/png";
    }

    private byte[] read(Uri uri) throws Exception {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_BYTES) break;   // дальше не читаем, покажем сообщение
            }
            return out.toByteArray();
        }
    }

    /** Скрипт для страницы: событие paste с файлом, иначе — вставка в редактируемое поле. */
    static String pasteScript(byte[] data, String mime) {
        String ext = mime.substring(mime.indexOf('/') + 1).replaceAll("[^a-z0-9]", "");
        if (ext.isEmpty() || ext.equals("jpeg")) ext = "jpg";
        String b64 = Base64.encodeToString(data, Base64.NO_WRAP);
        return "(function(b64,mime,name){try{"
                + "var bin=atob(b64),arr=new Uint8Array(bin.length);"
                + "for(var i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);"
                + "var file=new File([arr],name,{type:mime});"
                + "var t=document.activeElement||document.body;"
                // поле внутри iframe того же сайта
                + "while(t&&t.tagName==='IFRAME'){try{var d=t.contentDocument;if(!d)break;t=d.activeElement||d.body;}catch(e){break;}}"
                + "var dt=new DataTransfer();dt.items.add(file);"
                + "var ev=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true,composed:true});"
                + "if(!t.dispatchEvent(ev))return 'ok';"
                + "if(t.isContentEditable){var doc=t.ownerDocument;"
                + "if(doc.execCommand('insertImage',false,URL.createObjectURL(file)))return 'ok';}"
                + "return 'none';"
                + "}catch(e){return 'error';}})("
                + JSONObject.quote(b64) + "," + JSONObject.quote(mime) + "," + JSONObject.quote("image." + ext) + ")";
    }

    private void toast(String text) {
        Toast.makeText(getContext(), text, Toast.LENGTH_LONG).show();
    }
}
