package kz.marzhan.browser;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.BackgroundColorSpan;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Полоса «Возможно, поддельный сайт» над страницей: буквы-двойники в адресе (правила — в Homoglyph). */
final class SpoofBar {
    final LinearLayout view;
    private final TextView label;
    private final int warn;
    private String shownKey = "";

    SpoofBar(Activity a, int bg, int text, Runnable onLeave, Runnable onClose) {
        float d = a.getResources().getDisplayMetrics().density;
        double bgLum = (0.299 * ((bg >> 16) & 255) + 0.587 * ((bg >> 8) & 255) + 0.114 * (bg & 255)) / 255;
        warn = bgLum < 0.5 ? 0xFFF28B82 : 0xFFD93025;   // на тёмной теме — светлее

        view = new LinearLayout(a);
        view.setOrientation(LinearLayout.HORIZONTAL);
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setPadding(Math.round(14 * d), Math.round(8 * d), Math.round(4 * d), Math.round(8 * d));
        view.setBackgroundColor(blend(warn, bg, 0.14f));

        label = new TextView(a);
        label.setTextColor(text);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        view.addView(label, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button leave = new Button(a);
        leave.setAllCaps(false);
        leave.setText("Уйти");
        leave.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        leave.setTextColor(bgLum < 0.5 ? 0xFF202124 : 0xFFFFFFFF);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(warn);
        pill.setCornerRadius(18 * d);
        leave.setBackground(pill);
        leave.setMinHeight(0);
        leave.setMinimumHeight(0);
        leave.setMinWidth(0);
        leave.setMinimumWidth(0);
        leave.setPadding(Math.round(14 * d), 0, Math.round(14 * d), 0);
        leave.setOnClickListener(v -> onLeave.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, Math.round(36 * d));
        lp.setMarginStart(Math.round(8 * d));
        view.addView(leave, lp);

        ImageButton close = new ImageButton(a);
        close.setImageResource(R.drawable.ic_close);
        close.setBackgroundResource(R.drawable.round_ripple);
        close.setContentDescription("Скрыть для этого сайта");
        close.setOnClickListener(v -> onClose.run());
        view.addView(close, new LinearLayout.LayoutParams(Math.round(40 * d), Math.round(40 * d)));

        view.setVisibility(View.GONE);
    }

    /** Показать предупреждение (или спрятать полосу, если w == null). */
    void show(Homoglyph.Warning w) {
        view.setVisibility(w == null ? View.GONE : View.VISIBLE);
        String key = w == null ? "" : w.unicode + "|" + w.reason;
        if (w == null || key.equals(shownKey)) return;
        shownKey = key;

        SpannableStringBuilder s = new SpannableStringBuilder("Возможно, поддельный сайт: ");
        int hostStart = s.length();
        s.append(w.unicode);
        int hostEnd = s.length();
        s.append('.');
        s.setSpan(new StyleSpan(Typeface.BOLD), 0, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        int markColor = (warn & 0x00FFFFFF) | 0x55000000;
        for (int cp : w.marks) {
            try {
                int from = w.unicode.offsetByCodePoints(0, cp);
                int to = w.unicode.offsetByCodePoints(from, 1);
                if (hostStart + to <= hostEnd)
                    s.setSpan(new BackgroundColorSpan(markColor), hostStart + from, hostStart + to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            } catch (IndexOutOfBoundsException ignored) { /* номер вне адреса */ }
        }
        s.append(' ').append(Homoglyph.describe(w)).append(" Не вводите здесь пароль и данные карты.");
        label.setText(s);
    }

    private static int blend(int fg, int bg, float k) {
        int r = Math.round(((fg >> 16) & 255) * k + ((bg >> 16) & 255) * (1 - k));
        int g = Math.round(((fg >> 8) & 255) * k + ((bg >> 8) & 255) * (1 - k));
        int b = Math.round((fg & 255) * k + (bg & 255) * (1 - k));
        return 0xFF000000 | (r << 16) | (g << 8) | b;
    }
}
