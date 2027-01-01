package kz.marzhan.browser;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.SystemClock;
import android.util.Rational;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.webkit.ConsoleMessage;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.OutputStream;
import java.net.URISyntaxException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    static final String START_URL = "file:///android_asset/start/start.html";
    static final String SEARCH = "https://www.google.com/search?q=";
    static final int FILE_CHOOSER_REQUEST = 1;
    static final int EXPORT_PROFILES_REQUEST = 2;
    static final int IMPORT_PROFILES_REQUEST = 3;

    static final class Tab {
        WebView view;
        String title = "Новая вкладка";
        Bitmap favicon;
        int progress = 100;
        String pendingUrl;   // вкладка из прошлой сессии или выгруженная, загрузится при открытии
        boolean closed;
        long lastActive = System.currentTimeMillis();
        boolean incognito;
        volatile String pageHost;     // сайт открытой страницы — для блокировки рекламы
        volatile int blocked;         // сколько запросов заблокировано на странице
        boolean reader;               // открыт режим чтения
        boolean readerable;           // страница похожа на статью — показываем кнопку режима чтения
        String readerPage;            // адрес страницы (без #), для которой проверялась статья
        boolean speaking;             // страница читается вслух (или стоит на паузе)
        boolean pinned;               // закреплена: стоит в начале списка и не закрывается случайно
        boolean muted;                // звук вкладки выключен
        boolean audible;              // на странице играет видео или звук
        String pageLang = "";         // язык страницы (атрибут lang) — для кнопки перевода
        boolean darkApplied;          // страница перекрашена в тёмную
        int groupId;                  // группа вкладок (0 — без группы)
        boolean googleBlock;          // Google отказал во входе («этот браузер небезопасен») — показываем полосу
    }

    /** Группа вкладок: цветная подпись в списке вкладок, вкладки группы стоят подряд. */
    static final class Group {
        int id;
        String name = "";
        int color;
        boolean collapsed;
    }

    static final String[] GROUP_COLOR_NAMES = {"Синий", "Красный", "Жёлтый", "Зелёный", "Розовый", "Фиолетовый", "Бирюзовый", "Оранжевый", "Серый"};
    static final int[] GROUP_COLORS = {0xFF1A73E8, 0xFFD93025, 0xFFE8A600, 0xFF188038, 0xFFD01884, 0xFF9334E6, 0xFF007B83, 0xFFFA7B17, 0xFF5F6368};
    private final java.util.LinkedHashMap<Integer, Group> groups = new java.util.LinkedHashMap<>();
    private int nextGroupId = 1;

    static final String INCOGNITO_PROFILE = "incognito";
    private volatile boolean adblockOn = true;
    private volatile java.util.Set<String> adAllowed = new java.util.HashSet<>();
    private String cookieScript = "";
    private String darkScript = "";

    private final List<Tab> tabs = new ArrayList<>();
    private Tab current;
    private Store store;
    private Updater updater;
    private boolean switchingProfile;   // окно пересоздаётся в другом профиле: вкладки уже сохранены
    private boolean picking;            // при запуске показано окно выбора профиля, вкладки ещё не созданы
    private String webProfile;          // профиль WebView открытого профиля браузера (null — основной)
    private final java.util.Set<String> toolbarHidden = new java.util.HashSet<>();

    private EditText address;
    private ProgressBar progress;
    private FrameLayout webContainer;
    private LinearLayout tabsOverlay;
    private LinearLayout tabsList;
    private TextView tabsTitle;
    private TextView tabCount;
    private ImageButton backBtn, forwardBtn, reloadBtn, readerBtn, splitBtn, translateBtn;
    private View findBar;
    private View googleBar;     // «Google не пускает в аккаунт» + «Открыть в другом браузере»
    private SpoofBar spoofBar;  // «Возможно, поддельный сайт»: буквы-двойники в адресе
    private final java.util.Set<String> spoofHidden = new java.util.HashSet<>();   // где предупреждение скрыли (до закрытия)
    private EditText findInput;
    private TextView findCount;

    private ValueCallback<Uri[]> fileCallback;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private String defaultUserAgent;

    // ───────────────────────────── Запуск ─────────────────────────────

    // ───── Тема оформления: подменяем ночной режим для окна приложения ─────

    @Override
    protected void attachBaseContext(Context base) {
        String theme = Store.theme(base);
        if ("system".equals(theme)) {
            super.attachBaseContext(base);
            return;
        }
        Configuration config = new Configuration(base.getResources().getConfiguration());
        config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK)
                | ("dark".equals(theme) ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        super.attachBaseContext(base.createConfigurationContext(config));
    }

    private boolean isDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    private boolean startedDark;

    /** Система сменила тему (например, вечером) — перестраиваем окно, если выбрано «Как в системе». */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (picking) { showStartPicker(); return; }   // повернули экран: карточки перестраиваются
        if (splitShown() && pipTab == null) showPages();   // повернули экран: страницы встают рядом или одна над другой
        if (!"system".equals(Store.theme(this))) return;
        boolean dark = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (dark != startedDark) recreate();
    }

    // ───── Цветовая тема: оттенок панелей и цвет выделения (поверх светлой или тёмной темы) ─────

    static final String[] PALETTE_IDS = {"default", "emerald", "ocean", "sunset", "rose", "graphite", "aero",
            "newyear", "miami", "summer", "autumn", "spring", "space"};
    static final String[] PALETTE_NAMES = {"Стандартная", "Изумруд", "Океан", "Закат", "Роза", "Графит", "Frutiger Aero",
            "Новогодний", "Miami city", "Летний", "Осенний", "Весенний", "Космос"};
    /** Сколько первых палитр — «обычные» (Стандартная … Графит); остальные во вкладке «Стиль» идут под «Особые». */
    static final int REGULAR_PALETTES = 6;
    static final int[] PALETTE_STYLES = {0, R.style.Palette_Emerald, R.style.Palette_Ocean,
            R.style.Palette_Sunset, R.style.Palette_Rose, R.style.Palette_Graphite, R.style.Palette_Aero,
            R.style.Palette_Newyear, R.style.Palette_Miami, R.style.Palette_Summer,
            R.style.Palette_Autumn, R.style.Palette_Spring, R.style.Palette_Space};

    /** Накладывает выбранную палитру на тему окна. Вызывается до создания интерфейса. */
    private void applyPalette() {
        int i = java.util.Arrays.asList(PALETTE_IDS).indexOf(Store.palette(this));
        if (i > 0) getTheme().applyStyle(PALETTE_STYLES[i], true);
    }

    /** Цвет из текущей темы (с учётом палитры). */
    private int themeColor(int attr) {
        TypedValue v = new TypedValue();
        getTheme().resolveAttribute(attr, v, true);
        return v.resourceId != 0 ? getColor(v.resourceId) : v.data;
    }

    /** Цвет из темы, а если палитра его не задаёт — запасной. */
    private int themeColorOr(int attr, int fallback) {
        TypedValue v = new TypedValue();
        if (!getTheme().resolveAttribute(attr, v, true)) return fallback;
        return v.resourceId != 0 ? getColor(v.resourceId) : v.data;
    }

    /** Текст, подсказки и значки панелей в цветах темы. У Frutiger Aero — тёмно-синие вместо серых. */
    private void applyThemeColors() {
        int text = themeColor(R.attr.gbText);
        int muted = themeColor(R.attr.gbMuted);
        int icon = themeColor(R.attr.gbIcon);
        for (int id : new int[]{R.id.address, R.id.findInput}) {
            TextView field = findViewById(id);
            field.setTextColor(text);
            field.setHintTextColor(muted);
        }
        ((TextView) findViewById(R.id.findCount)).setTextColor(muted);
        ((TextView) findViewById(R.id.tabsTitle)).setTextColor(text);
        // Белая надпись на аква-кнопке светлой Aero — с тёмной тенью, как на Windows
        if ("aero".equals(Store.palette(this)) && !isDark()) {
            ((TextView) findViewById(R.id.newTabFromList)).setShadowLayer(dp(2), 0, dp(1), 0x660A4A7A);
        }
        if (icon == getColor(R.color.icon)) return; // обычные значки остаются как в разметке
        tintIcons(findViewById(android.R.id.content), ColorStateList.valueOf(icon));
        TextView count = findViewById(R.id.tabCount);
        count.setTextColor(icon);
        Drawable frame = count.getBackground().mutate();
        if (frame instanceof GradientDrawable) ((GradientDrawable) frame).setStroke(dp(2), icon);
    }

    /** Перекрашивает значки всех кнопок внутри v (и тех, что сменят картинку позже). */
    private static void tintIcons(View v, ColorStateList tint) {
        if (v instanceof ImageButton) {
            ((ImageButton) v).setImageTintList(tint);
        } else if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) tintIcons(g.getChildAt(i), tint);
        }
    }

    /** Ресурс (например, фон-drawable) из текущей темы (с учётом палитры). */
    private int themeRes(int attr) {
        TypedValue v = new TypedValue();
        getTheme().resolveAttribute(attr, v, true);
        return v.resourceId;
    }

    /** Тот же цвет, но полупрозрачный — для «матового стекла» списка вкладок. */
    private static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | (alpha << 24);
    }

    // ───── Вкладка «Стиль»: режим, цветовая тема и затемнение сайтов в одном окне ─────

    static final String[] THEME_IDS = {"system", "light", "dark"};
    static final String[] THEME_NAMES = {"Как в системе", "Светлая", "Тёмная"};
    /** Цвет акцента каждой палитры — для кружков в списке тем (светлый и тёмный вариант). */
    static final int[] PALETTE_ACCENT_LIGHT = {0xFF1A73E8, 0xFF0B8043, 0xFF00788A, 0xFFC4480A, 0xFFC8105A, 0xFF2A3038, 0xFF1A8FD8,
            0xFFC62828, 0xFFD81B78, 0xFFE8650A, 0xFFC4501A, 0xFFD1477A, 0xFF5B4CDB};
    static final int[] PALETTE_ACCENT_DARK = {0xFF8AB4F8, 0xFF5EE08C, 0xFF4FDCF2, 0xFFFF9D57, 0xFFFF7FAE, 0xFFD6DCE4, 0xFF5CCBFF,
            0xFFFF7A7A, 0xFFFF4FA3, 0xFFFFB74D, 0xFFFFB26B, 0xFFFF8FB8, 0xFFA493FF};

    private void showStyle() {
        final String[] chosen = {Store.theme(this), Store.palette(this)};
        final boolean[] darken = {store.darkenSites()};

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(22), dp(4), dp(22), dp(8));

        root.addView(styleHeading("Режим"));
        RadioGroup modes = new RadioGroup(this);
        for (int i = 0; i < THEME_IDS.length; i++) {
            RadioButton rb = styleOption(THEME_NAMES[i], 0);
            modes.addView(rb);
            if (THEME_IDS[i].equals(chosen[0])) rb.setChecked(true);
            final String id = THEME_IDS[i];
            rb.setOnCheckedChangeListener((b, on) -> { if (on) chosen[0] = id; });
        }
        root.addView(modes);

        root.addView(styleHeading("Цветовая тема"));
        RadioGroup palettes = new RadioGroup(this);
        int[] accents = isDark() ? PALETTE_ACCENT_DARK : PALETTE_ACCENT_LIGHT;
        for (int i = 0; i < PALETTE_IDS.length; i++) {
            // Две группы: обычные цвета (первые REGULAR_PALETTES) и особые темы после них
            if (i == 0) palettes.addView(styleSubheading("Обычные"));
            if (i == REGULAR_PALETTES) palettes.addView(styleSubheading("Особые"));
            RadioButton rb = styleOption(PALETTE_NAMES[i], accents[i]);
            palettes.addView(rb);
            if (PALETTE_IDS[i].equals(chosen[1])) rb.setChecked(true);
            final String id = PALETTE_IDS[i];
            rb.setOnCheckedChangeListener((b, on) -> { if (on) chosen[1] = id; });
        }
        root.addView(palettes);

        if (Build.VERSION.SDK_INT >= 33) {
            root.addView(styleHeading("Сайты"));
            Switch sw = new Switch(this);
            sw.setText("Затемнять все сайты в тёмной теме");
            sw.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            sw.setMinHeight(dp(48));
            sw.setChecked(darken[0]);
            sw.setOnCheckedChangeListener((b, on) -> darken[0] = on);
            root.addView(sw);
        }

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        new AlertDialog.Builder(this)
                .setTitle("Стиль")
                .setView(scroll)
                .setPositiveButton("Готово", (d, w) -> {
                    if (darken[0] != store.darkenSites()) toggleDarkenSites();
                    boolean themeChanged = !chosen[0].equals(Store.theme(this));
                    boolean paletteChanged = !chosen[1].equals(Store.palette(this));
                    if (themeChanged) store.setTheme(chosen[0]);
                    if (paletteChanged) store.setPalette(chosen[1]);
                    if (themeChanged || paletteChanged) recreate(); // вкладки сохранятся и откроются снова
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    /** Подзаголовок группы тем внутри «Цветовой темы»: мельче и спокойнее основного заголовка. */
    private TextView styleSubheading(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(themeColor(R.attr.gbMuted));
        t.setPadding(0, dp(10), 0, dp(2));
        return t;
    }

    private TextView styleHeading(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setTextColor(themeColor(R.attr.gbAccent));
        t.setPadding(0, dp(16), 0, dp(4));
        return t;
    }

    /** Пункт выбора; dotColor ≠ 0 — слева кружок с цветом акцента палитры. */
    private RadioButton styleOption(String text, int dotColor) {
        RadioButton rb = new RadioButton(this);
        rb.setId(View.generateViewId());
        rb.setText(text);
        rb.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        rb.setMinHeight(dp(44));
        if (dotColor != 0) {
            GradientDrawable dot = new GradientDrawable();
            dot.setShape(GradientDrawable.OVAL);
            dot.setColor(dotColor);
            dot.setStroke(dp(1), 0x33000000);
            dot.setSize(dp(18), dp(18));
            rb.setCompoundDrawablesRelativeWithIntrinsicBounds(null, null, dot, null);
            rb.setCompoundDrawablePadding(dp(12));
        }
        return rb;
    }

    private void toggleDarkenSites() {
        boolean on = !store.darkenSites();
        store.setDarkenSites(on);
        for (Tab t : tabs) applyDarkening(t.view);
        if (current != null && current.pendingUrl == null) current.view.reload();
        toast(on ? "Сайты будут затемняться в тёмной теме" : "Сайты отображаются как есть");
    }

    /** Android 13+: затемнять сайты без собственной тёмной версии. */
    private void applyDarkening(WebView wv) {
        if (Build.VERSION.SDK_INT >= 33) wv.getSettings().setAlgorithmicDarkeningAllowed(store.darkenSites());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        applyPalette();
        super.onCreate(savedInstanceState);
        startedDark = isDark();
        int bar = themeColor(R.attr.gbBar);
        getWindow().setStatusBarColor(themeColorOr(R.attr.gbStatusBar, bar));
        getWindow().setNavigationBarColor(themeColorOr(R.attr.gbNavBar, bar));
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(bar));
        setContentView(R.layout.activity_main);
        applyThemeColors();
        // Запуск со значка, профилей два и больше — сначала окно выбора профиля, как в Chrome.
        // Ссылки из других приложений, сайты-приложения и пересоздание окна открываются сразу.
        Intent start = getIntent();
        if (savedInstanceState == null && start != null && Intent.ACTION_MAIN.equals(start.getAction())
                && start.getData() == null && Profiles.pickerNeeded(this)) {
            picking = true;
            showStartPicker();
            return;
        }
        Profiles.emptyTrash(this);       // до создания вкладок: стираем профили, которые не удалось удалить сразу
        webProfile = Profiles.webProfile(this);
        store = new Store(this);
        adblockOn = store.adblock();
        adAllowed = store.adAllowed();
        AdBlock.load(this);
        try (java.io.InputStream in = getAssets().open("start/cookie-reject.js")) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            cookieScript = out.toString("UTF-8");
        } catch (Exception ignored) {
        }
        darkScript = readAsset("start/dark-sites.js");
        deleteIncognitoProfile();

        address = findViewById(R.id.address);
        progress = findViewById(R.id.progress);
        webContainer = findViewById(R.id.webContainer);
        tabsOverlay = findViewById(R.id.tabsOverlay);
        tabsList = findViewById(R.id.tabsList);
        tabsTitle = findViewById(R.id.tabsTitle);
        tabCount = findViewById(R.id.tabCount);
        backBtn = findViewById(R.id.back);
        forwardBtn = findViewById(R.id.forward);
        reloadBtn = findViewById(R.id.reload);
        readerBtn = findViewById(R.id.readerBtn);
        splitBtn = findViewById(R.id.splitBtn);
        translateBtn = findViewById(R.id.translateBtn);
        findBar = findViewById(R.id.findBar);
        findInput = findViewById(R.id.findInput);
        findCount = findViewById(R.id.findCount);
        googleBar = OtherBrowser.makeBar(this, themeColor(R.attr.gbBar), themeColor(R.attr.gbText), themeColor(R.attr.gbAccent),
                () -> openElsewhere(current),
                () -> { if (current != null) { current.googleBlock = false; updateGoogleBar(); } });
        View webFrame = (View) webContainer.getParent();
        ViewGroup webParent = (ViewGroup) webFrame.getParent();
        webParent.addView(googleBar, webParent.indexOfChild(webFrame),
                new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        spoofBar = new SpoofBar(this, themeColor(R.attr.gbBar), themeColor(R.attr.gbText), this::leaveSpoof, () -> {
            Homoglyph.Warning w = current == null ? null : Homoglyph.checkUrl(displayUrl(current));
            if (w != null) spoofHidden.add(w.host);
            updateSpoofBar();
        });
        webParent.addView(spoofBar.view, webParent.indexOfChild(webFrame),
                new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        applyToolbar();

        address.setOnEditorActionListener((v, actionId, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                    && event.getAction() == KeyEvent.ACTION_DOWN;
            if (actionId == EditorInfo.IME_ACTION_GO || enter) {
                navigate(address.getText().toString());
                return true;
            }
            return false;
        });
        address.setOnFocusChangeListener((v, hasFocus) -> {
            if (hasFocus) address.post(address::selectAll);
            else updateUi();
        });

        backBtn.setOnClickListener(v -> { if (current != null && current.view.canGoBack()) current.view.goBack(); });
        forwardBtn.setOnClickListener(v -> { if (current != null && current.view.canGoForward()) current.view.goForward(); });
        reloadBtn.setOnClickListener(v -> {
            if (current == null) return;
            if (current.progress < 100) current.view.stopLoading();
            else current.view.reload();
        });
        readerBtn.setOnClickListener(v -> toggleReader());
        splitBtn.setOnClickListener(v -> toggleSplit());
        translateBtn.setOnClickListener(v -> toggleTranslate());
        findViewById(R.id.home).setOnClickListener(v -> { if (current != null) load(current, START_URL); });
        findViewById(R.id.tabsButton).setOnClickListener(v -> showTabs());
        findViewById(R.id.menu).setOnClickListener(this::showMenu);
        findViewById(R.id.closeTabs).setOnClickListener(v -> hideTabs());
        findViewById(R.id.newTabFromList).setOnClickListener(v -> { hideTabs(); newTab(START_URL, true); });

        findInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable s) {
                if (current == null) return;
                if (s.length() == 0) { current.view.clearMatches(); findCount.setText(""); }
                else current.view.findAllAsync(s.toString());
            }
        });
        findViewById(R.id.findNext).setOnClickListener(v -> { if (current != null) current.view.findNext(true); });
        findViewById(R.id.findPrev).setOnClickListener(v -> { if (current != null) current.view.findNext(false); });
        findViewById(R.id.findClose).setOnClickListener(v -> closeFind());

        // Восстанавливаем вкладки прошлого сеанса
        List<String> saved = store.loadSession();
        if (saved.isEmpty()) {
            newTab(START_URL, true);
        } else {
            int active = Math.min(Math.max(store.sessionActive(), 0), saved.size() - 1);
            for (String saveUrl : saved) {
                String u = "start".equals(saveUrl) ? START_URL : saveUrl;
                Tab t = new Tab();
                t.view = createWebView(t);
                t.pendingUrl = u;
                if (!START_URL.equals(u)) t.title = u;
                tabs.add(t);
            }
            for (String p : getSharedPreferences(Profiles.prefsName(this, "pins"), MODE_PRIVATE).getString("list", "").split(",")) {
                try {
                    int i = Integer.parseInt(p.trim());
                    if (i >= 0 && i < tabs.size()) tabs.get(i).pinned = true;
                } catch (NumberFormatException ignored) { }
            }
            SharedPreferences gp = getSharedPreferences(Profiles.prefsName(this, "groups"), MODE_PRIVATE);
            try {
                JSONArray ga = new JSONArray(gp.getString("groups", "[]"));
                for (int k = 0; k < ga.length(); k++) {
                    JSONObject o = ga.getJSONObject(k);
                    Group g = new Group();
                    g.id = o.getInt("id");
                    g.name = o.optString("name", "");
                    g.color = o.optInt("color", GROUP_COLORS[0]);
                    g.collapsed = o.optBoolean("collapsed", false);
                    if (g.id > 0) { groups.put(g.id, g); nextGroupId = Math.max(nextGroupId, g.id + 1); }
                }
            } catch (org.json.JSONException ignored) { }
            String[] tg = gp.getString("tabs", "").split(",");
            for (int k = 0; k < tg.length && k < tabs.size(); k++) {
                try {
                    int gid = Integer.parseInt(tg[k].trim());
                    if (groups.containsKey(gid) && !tabs.get(k).pinned) tabs.get(k).groupId = gid;
                } catch (NumberFormatException ignored) { }
            }
            for (Integer gid : new ArrayList<>(groups.keySet())) dropEmptyGroup(gid);
            // закреплённые всегда в начале списка (порядок между собой сохраняется)
            List<Tab> before = new ArrayList<>(tabs);
            normalizeOrder();
            List<Tab> ordered = new ArrayList<>(tabs);
            tabs.clear();
            tabs.addAll(before);
            boolean reordered = !ordered.equals(tabs);
            SharedPreferences sp = getSharedPreferences(Profiles.prefsName(this, "split"), MODE_PRIVATE);
            int a = sp.getInt("a", -1), b = sp.getInt("b", -1);
            if (a >= 0 && b >= 0 && a != b && a < tabs.size() && b < tabs.size()) {
                splitA = tabs.get(a);
                splitB = tabs.get(b);
            }
            Tab activeTab = tabs.get(active);
            if (reordered) { tabs.clear(); tabs.addAll(ordered); }
            selectTab(activeTab);
            updateTabCount();
        }
        handleIntent(getIntent());
        updater = new Updater(this);
        idleHandler.postDelayed(idleCheck, 60 * 1000L);
        updater.check(false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (picking) return;   // ссылка откроется в выбранном профиле
        handleIntent(intent);
    }

    /** Ссылки, открытые из других приложений. */
    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String url = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            url = intent.getData().toString();
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null) url = toUrl(text);
        }
        if (url != null) {
            hideTabs();
            newTab(url, true);
        }
        intent.setAction(null); // не открывать повторно при пересоздании
    }

    // ───── Видео в маленьком окне: если закрыли окошко крестиком, звук не должен играть дальше ─────

    @Override
    protected void onStop() {
        super.onStop();
        if (pipActive || SystemClock.uptimeMillis() - pipEndedAt < 2000) pauseVideo(pipLastTab);
        pipActive = false;
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (!switchingProfile && !picking) saveState();
    }

    /** Сохраняет вкладки, группы и закладки открытого профиля. */
    private void saveState() {
        List<String> urls = new ArrayList<>();
        int active = 0, savedA = -1, savedB = -1;
        StringBuilder pins = new StringBuilder();
        StringBuilder tabGroups = new StringBuilder();
        for (Tab t : tabs) {
            if (t.incognito) continue;
            String u = t.pendingUrl != null ? t.pendingUrl : t.view.getUrl();
            if (u == null || u.isEmpty() || "about:blank".equals(u)) continue;
            if (t == current) active = urls.size();
            if (t == splitA) savedA = urls.size();
            if (t == splitB) savedB = urls.size();
            if (t.pinned) pins.append(pins.length() > 0 ? "," : "").append(urls.size());
            tabGroups.append(tabGroups.length() > 0 ? "," : "").append(t.groupId);
            urls.add(isStart(u) ? "start" : u);
        }
        store.saveSession(urls, active);
        getSharedPreferences(Profiles.prefsName(this, "pins"), MODE_PRIVATE).edit().putString("list", pins.toString()).apply();
        JSONArray groupsJson = new JSONArray();
        for (Group g : groups.values()) {
            try {
                groupsJson.put(new JSONObject().put("id", g.id).put("name", g.name).put("color", g.color).put("collapsed", g.collapsed));
            } catch (org.json.JSONException ignored) { }
        }
        getSharedPreferences(Profiles.prefsName(this, "groups"), MODE_PRIVATE).edit()
                .putString("groups", groupsJson.toString()).putString("tabs", tabGroups.toString()).apply();
        getSharedPreferences(Profiles.prefsName(this, "split"), MODE_PRIVATE).edit()
                .putInt("a", savedB >= 0 ? savedA : -1).putInt("b", savedA >= 0 ? savedB : -1).apply();
        store.save();
        cookies(false).flush();
    }

    // ───────────────────────────── Вкладки ─────────────────────────────

    private Tab newTab(String url, boolean select) {
        return newTab(url, select, false);
    }

    private Tab newTab(String url, boolean select, boolean incognito) {
        Tab tab = new Tab();
        tab.incognito = incognito;
        if (incognito) tab.title = "Инкогнито";
        tab.view = createWebView(tab);
        int index = current == null ? tabs.size() : tabs.indexOf(current) + 1;
        index = Math.max(index, pinnedCount());   // новые вкладки — после закреплённых
        tabs.add(index, tab);
        if (url != null) load(tab, url);
        if (select || current == null) selectTab(tab);
        updateTabCount();
        return tab;
    }

    private void load(Tab tab, String url) {
        tab.pendingUrl = null;
        tab.view.loadUrl(url);
    }

    private void selectTab(Tab tab) {
        if (current != null && current != tab) {
            closeFind();
            current.lastActive = System.currentTimeMillis();
            // фоновая вкладка не тратит процессор (страница рядом в параллельном просмотре остаётся видна)
            if (store.performance() && splitPartner(tab) != current) current.view.onPause();
        }
        tab.view.onResume();
        tab.lastActive = System.currentTimeMillis();
        current = tab;
        Group tg = groups.get(tab.groupId);
        if (tg != null) tg.collapsed = false;
        Tab partner = splitPartner(tab);
        if (partner != null) {
            partner.view.onResume();
            partner.lastActive = System.currentTimeMillis();
            if (partner.pendingUrl != null) load(partner, partner.pendingUrl);
        }
        showPages();
        if (tab.pendingUrl != null) load(tab, tab.pendingUrl);
        updateUi();
    }

    private void closeTab(Tab tab) {
        int index = tabs.indexOf(tab);
        if (index < 0) return;
        Tab partner = splitPartner(tab);
        if (partner != null) { splitA = null; splitB = null; }   // вторая страница остаётся обычной вкладкой
        tabs.remove(index);
        dropEmptyGroup(tab.groupId);
        if (tab.speaking) speechGone(tab);
        tab.closed = true;
        detach(tab.view);
        tab.view.stopLoading();
        tab.view.destroy();
        if (tab.incognito) {
            boolean more = false;
            for (Tab t : tabs) more |= t.incognito;
            if (!more) idleHandler.postDelayed(this::deleteIncognitoProfile, 800);
        }
        if (tabs.isEmpty()) {
            current = null;
            newTab(START_URL, true);
        } else if (tab == current) {
            current = null;
            selectTab(partner != null ? partner : tabs.get(Math.min(index, tabs.size() - 1)));
        } else if (partner != null) {
            showPages();
            updateUi();
        }
        updateTabCount();
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    private void updateTabCount() {
        tabCount.setText(tabs.size() > 99 ? "99+" : String.valueOf(tabs.size()));
    }

    private Tab tabOf(WebView view) {
        for (Tab t : tabs) if (t.view == view) return t;
        return null;
    }

    // ───── Закреплённые вкладки: в начале списка, без кнопки закрытия ─────

    private int pinnedCount() {
        int n = 0;
        for (Tab t : tabs) if (t.pinned) n++;
        return n;
    }

    private void setPinned(Tab tab, boolean on) {
        if (tab == null || tab.incognito || tab.pinned == on) return;
        tabs.remove(tab);
        int pins = pinnedCount();
        tab.pinned = on;
        if (on && tab.groupId != 0) { int gid = tab.groupId; tab.groupId = 0; dropEmptyGroup(gid); }
        tabs.add(pins, tab);    // закреплённая — в конец закреплённых, открепленная — сразу после них
        toast(on ? "Вкладка закреплена" : "Вкладка откреплена");
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    // ───── Группы вкладок ─────

    /** Закреплённые — первыми, вкладки одной группы — подряд, с места первой из них. */
    private void normalizeOrder() {
        List<Tab> ordered = new ArrayList<>();
        for (Tab t : tabs) if (t.pinned) ordered.add(t);
        java.util.Set<Integer> placed = new java.util.HashSet<>();
        for (Tab t : tabs) {
            if (t.pinned) continue;
            if (t.groupId == 0) { ordered.add(t); continue; }
            if (!placed.add(t.groupId)) continue;
            for (Tab x : tabs) if (!x.pinned && x.groupId == t.groupId) ordered.add(x);
        }
        tabs.clear();
        tabs.addAll(ordered);
    }

    private void dropEmptyGroup(int gid) {
        if (gid == 0) return;
        for (Tab t : tabs) if (t.groupId == gid) return;
        groups.remove(gid);
    }

    private String groupLabel(Group g) {
        return g.name.isEmpty() ? "Группа (" + GROUP_COLOR_NAMES[colorIndex(g.color)].toLowerCase(Locale.ROOT) + ")" : g.name;
    }

    private static int colorIndex(int color) {
        for (int i = 0; i < GROUP_COLORS.length; i++) if (GROUP_COLORS[i] == color) return i;
        return 0;
    }

    private void addToNewGroup(Tab tab) {
        if (tab == null || tab.incognito) return;
        if (tab.pinned) setPinned(tab, false);
        java.util.Set<Integer> used = new java.util.HashSet<>();
        for (Group x : groups.values()) used.add(x.color);
        Group g = new Group();
        g.id = nextGroupId++;
        g.color = GROUP_COLORS[groups.size() % GROUP_COLORS.length];
        for (int c : GROUP_COLORS) if (!used.contains(c)) { g.color = c; break; }
        groups.put(g.id, g);
        int old = tab.groupId;
        tab.groupId = g.id;
        dropEmptyGroup(old);
        normalizeOrder();
        renameGroup(g);
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    private void addToGroup(Tab tab, Group g) {
        if (tab == null || tab.incognito || g == null) return;
        if (tab.pinned) setPinned(tab, false);
        int old = tab.groupId;
        tab.groupId = g.id;
        dropEmptyGroup(old);
        tabs.remove(tab);
        int last = -1;
        for (int i = 0; i < tabs.size(); i++) if (tabs.get(i).groupId == g.id) last = i;
        tabs.add(last >= 0 ? last + 1 : tabs.size(), tab);   // в конец своей группы
        normalizeOrder();
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    private void leaveGroup(Tab tab) {
        if (tab == null || tab.groupId == 0) return;
        int gid = tab.groupId;
        tabs.remove(tab);
        int last = -1;
        for (int i = 0; i < tabs.size(); i++) if (tabs.get(i).groupId == gid) last = i;
        tab.groupId = 0;
        tabs.add(last >= 0 ? last + 1 : tabs.size(), tab);   // сразу за группой
        dropEmptyGroup(gid);
        normalizeOrder();
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    private void renameGroup(Group g) {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setText(g.name);
        input.setHint("Например: Работа");
        input.setSelectAllOnFocus(true);
        FrameLayout box = new FrameLayout(this);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        box.addView(input);
        new AlertDialog.Builder(this)
                .setTitle("Название группы")
                .setView(box)
                .setPositiveButton("Готово", (d, w) -> {
                    String name = input.getText().toString().trim();
                    g.name = name.length() > 40 ? name.substring(0, 40) : name;
                    if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
                })
                .setNegativeButton("Без названия", null)
                .show();
    }

    private void chooseGroupColor(Group g) {
        new AlertDialog.Builder(this)
                .setTitle("Цвет группы")
                .setSingleChoiceItems(GROUP_COLOR_NAMES, colorIndex(g.color), (d, which) -> {
                    g.color = GROUP_COLORS[which];
                    d.dismiss();
                    if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
                })
                .show();
    }

    private void groupMenu(Group g) {
        int count = 0;
        for (Tab t : tabs) if (t.groupId == g.id) count++;
        final int n = count;
        String[] items = {"Переименовать", "Цвет", "Новая вкладка в группе", "Разгруппировать", "Закрыть группу (вкладок: " + n + ")"};
        new AlertDialog.Builder(this)
                .setTitle(groupLabel(g))
                .setItems(items, (d, which) -> {
                    switch (which) {
                        case 0: renameGroup(g); break;
                        case 1: chooseGroupColor(g); break;
                        case 2: {
                            hideTabs();
                            g.collapsed = false;
                            Tab t = newTab(START_URL, true);
                            t.groupId = g.id;
                            normalizeOrder();
                            break;
                        }
                        case 3:
                            for (Tab t : tabs) if (t.groupId == g.id) t.groupId = 0;
                            groups.remove(g.id);
                            renderTabs();
                            break;
                        default: {
                            List<Tab> close = new ArrayList<>();
                            for (Tab t : tabs) if (t.groupId == g.id) close.add(t);
                            for (Tab t : close) closeTab(t);
                            groups.remove(g.id);
                            if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
                        }
                    }
                })
                .show();
    }

    private View groupHeader(Group g) {
        int count = 0;
        for (Tab t : tabs) if (t.groupId == g.id) count++;
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(6), dp(2), dp(6), dp(8));
        TextView chip = new TextView(this);
        chip.setText(groupLabel(g) + (g.collapsed ? "  ·  " + count : ""));
        chip.setTextColor(0xFFFFFFFF);
        chip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        chip.setTypeface(Typeface.DEFAULT_BOLD);
        chip.setSingleLine(true);
        chip.setEllipsize(TextUtils.TruncateAt.END);
        chip.setPadding(dp(12), dp(5), dp(12), dp(5));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(14));
        bg.setColor(g.color);
        chip.setBackground(bg);
        row.addView(chip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView hint = new TextView(this);
        hint.setText(g.collapsed ? "Свёрнута — нажмите, чтобы развернуть" : "Вкладок: " + count);
        hint.setTextColor(themeColor(R.attr.gbMuted));
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        hint.setPadding(dp(10), 0, 0, 0);
        row.addView(hint);
        row.setOnClickListener(v -> { g.collapsed = !g.collapsed; renderTabs(); });
        row.setOnLongClickListener(v -> { groupMenu(g); return true; });
        row.setContentDescription("Группа " + groupLabel(g) + ". Нажмите, чтобы свернуть или развернуть, долгое нажатие — меню");
        return row;
    }

    private void tabMenu(Tab t) {
        List<String> labels = new ArrayList<>();
        List<Runnable> actions = new ArrayList<>();
        if (t != current && current != null) {
            labels.add("Открыть рядом с текущей");
            actions.add(() -> { hideTabs(); openSplit(t); });
        }
        if (!t.incognito) {
            labels.add("Добавить в новую группу");
            actions.add(() -> addToNewGroup(t));
            for (Group g : new ArrayList<>(groups.values())) {
                if (g.id == t.groupId) continue;
                labels.add("Добавить в группу «" + groupLabel(g) + "»");
                actions.add(() -> addToGroup(t, g));
            }
        }
        if (t.groupId != 0) {
            labels.add("Убрать из группы");
            actions.add(() -> leaveGroup(t));
        }
        if (!t.incognito) {
            labels.add(t.pinned ? "Открепить вкладку" : "Закрепить вкладку");
            actions.add(() -> setPinned(t, !t.pinned));
        }
        if (!t.pinned) {
            labels.add("Закрыть вкладку");
            actions.add(() -> closeTab(t));
        }
        new AlertDialog.Builder(this)
                .setTitle(t.title)
                .setItems(labels.toArray(new String[0]), (d, which) -> actions.get(which).run())
                .show();
    }

    // ───── Звук вкладки ─────
    // У WebView нет общего выключателя звука, поэтому звук гасится на самой странице:
    // все видео и аудио получают muted, новые — тоже (следим за страницей).

    static final String SOUND_MSG = "__glasssound__";

    private static String soundScript(boolean muted) {
        return "(function(){window.__gbMuted=" + muted + ";"
                + "function mute(m){if(!m.muted){m.muted=true;m.__gbAuto=true;}}"
                + "if(!window.__gbSound){window.__gbSound=1;var last=null;"
                + "window.__gbRep=function(){var on=false;document.querySelectorAll('video,audio').forEach(function(m){"
                + "if(window.__gbMuted)mute(m);"
                + "if(!m.paused&&!m.ended&&m.readyState>2&&m.volume>0&&(!m.muted||m.__gbAuto))on=true;});"
                + "if(on!==last){last=on;console.log('" + SOUND_MSG + "'+(on?'1':'0'));}};"
                + "['play','playing','pause','ended','volumechange','emptied'].forEach(function(e){"
                + "document.addEventListener(e,function(){setTimeout(window.__gbRep,50);},true);});"
                + "var play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){"
                + "if(window.__gbMuted)mute(this);return play.apply(this,arguments);};}"
                + "if(!window.__gbMuted)document.querySelectorAll('video,audio').forEach(function(m){"
                + "if(m.__gbAuto){m.muted=false;m.__gbAuto=false;}});"
                + "window.__gbRep();})();";
    }

    private void toggleMute(Tab tab) {
        if (tab == null || tab.pendingUrl != null) return;
        tab.muted = !tab.muted;
        tab.view.evaluateJavascript(soundScript(tab.muted), null);
        toast(tab.muted ? "Звук вкладки выключен" : "Звук вкладки включён");
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    private void onSoundMessage(Tab tab, String value) {
        boolean on = "1".equals(value);
        if (tab.audible == on) return;
        tab.audible = on;
        if (tabsOverlay.getVisibility() == View.VISIBLE) renderTabs();
    }

    // ───── Перевод страницы ─────
    // Бесплатно и без ключей: страница открывается через веб-переводчик Google
    // (адрес вида сайт.translate.goog). Страницы, где нужен вход, так не переводятся.

    static final String TRANSLATE_SUFFIX = ".translate.goog";

    static boolean isTranslated(String u) {
        String h = hostOf(u);
        return h != null && h.endsWith(TRANSLATE_SUFFIX);
    }

    /** сайт-ru.translate.goog → сайт.ru: точки стали «-», а настоящие дефисы — «--». */
    static String originalUrl(String u) {
        try {
            Uri url = Uri.parse(u);
            String h = url.getHost();
            if (h == null || !h.endsWith(TRANSLATE_SUFFIX)) return u;
            String host = h.substring(0, h.length() - TRANSLATE_SUFFIX.length())
                    .replace("--", "\0").replace("-", ".").replace("\0", "-");
            String scheme = url.getQueryParameter("_x_tr_sch");
            Uri.Builder b = url.buildUpon().scheme(scheme == null ? "https" : scheme)
                    .encodedAuthority(host + (url.getPort() > 0 ? ":" + url.getPort() : "")).clearQuery();
            for (String k : url.getQueryParameterNames()) {
                if (k.startsWith("_x_tr_")) continue;
                for (String v : url.getQueryParameters(k)) b.appendQueryParameter(k, v);
            }
            return b.build().toString();
        } catch (RuntimeException e) {
            return u;
        }
    }

    private static boolean canTranslate(Tab t) {
        if (t == null || t.pendingUrl != null) return false;
        String u = t.view.getUrl();
        if (u == null) return false;
        if (isTranslated(u)) return true;
        return (u.startsWith("http://") || u.startsWith("https://"))
                && !u.matches("(?i)^https?://(localhost|127\\.|10\\.|192\\.168\\.|\\[).*");
    }

    private void toggleTranslate() {
        Tab t = current;
        if (!canTranslate(t)) return;
        String u = t.view.getUrl();
        if (t.reader) closeReader(t);
        load(t, isTranslated(u) ? originalUrl(u)
                : "https://translate.google.com/translate?sl=auto&tl=ru&hl=ru&u=" + Uri.encode(u));
    }

    private static boolean foreignLang(String lang) {
        return lang != null && !lang.isEmpty() && !lang.startsWith("ru") && !lang.startsWith("und") && !lang.startsWith("x-");
    }

    private void checkPageLanguage(Tab tab) {
        tab.pageLang = "";
        String u = tab.view.getUrl();
        if (u == null || !u.startsWith("http") || isTranslated(u)) { if (tab == current) updateTranslateButton(); return; }
        tab.view.evaluateJavascript("(document.documentElement.lang||'').trim().toLowerCase()", v -> {
            tab.pageLang = v == null ? "" : v.replace("\"", "");
            if (tab.pageLang.length() > 20 || "null".equals(tab.pageLang)) tab.pageLang = "";
            if (tab == current) updateTranslateButton();
        });
    }

    private void updateTranslateButton() {
        if (translateBtn == null || current == null) return;
        boolean translated = current.pendingUrl == null && isTranslated(current.view.getUrl());
        boolean show = canTranslate(current) && (translated || foreignLang(current.pageLang)) && !toolbarHidden.contains("translate");
        translateBtn.setVisibility(show ? View.VISIBLE : View.GONE);
        translateBtn.setImageTintList(ColorStateList.valueOf(themeColor(translated ? R.attr.gbAccent : R.attr.gbIcon)));
        translateBtn.setContentDescription(translated ? "Показать оригинал" : "Перевести на русский");
    }

    // ───── QR-код страницы: открыть ту же ссылку на телефоне или показать другу ─────

    private void showQr() {
        if (current == null) return;
        String url = displayUrl(current);
        if (!url.startsWith("http")) return;
        Bitmap bmp;
        try {
            bmp = QrCode.encode(url).toBitmap(10, 0xFF000000, 0xFFFFFFFF);
        } catch (IllegalArgumentException e) {
            toast("Адрес слишком длинный для QR-кода");
            return;
        }
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(20), dp(4), dp(20), 0);
        ImageView img = new ImageView(this);
        img.setImageBitmap(bmp);
        img.setAdjustViewBounds(true);
        img.setScaleType(ImageView.ScaleType.FIT_CENTER);
        GradientDrawable frame = new GradientDrawable();
        frame.setColor(0xFFFFFFFF);
        frame.setCornerRadius(dp(16));
        frame.setStroke(dp(3), withAlpha(themeColor(R.attr.gbAccent), 0x66));
        img.setBackground(frame);
        img.setPadding(dp(6), dp(6), dp(6), dp(6));
        int side = Math.min(dp(260), Math.round(getResources().getDisplayMetrics().widthPixels * 0.62f));
        box.addView(img, new LinearLayout.LayoutParams(side, side));
        TextView link = new TextView(this);
        link.setText(url);
        link.setSingleLine(true);
        link.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        link.setTextColor(themeColor(R.attr.gbMuted));
        link.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        link.setPadding(0, dp(10), 0, 0);
        box.addView(link);
        String title = current.title;
        new AlertDialog.Builder(this)
                .setTitle("QR-код страницы")
                .setMessage("Наведите камеру другого телефона, чтобы открыть эту страницу на нём.")
                .setView(box)
                .setPositiveButton("Готово", null)
                .setNeutralButton("Копировать ссылку", (d, w) -> {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("Ссылка", url));
                    toast("Ссылка скопирована");
                })
                .setNegativeButton("Сохранить", (d, w) -> {
                    if (shotBusy) return;
                    shotBusy = true;
                    saveScreenshot(QrCode.encode(url).toBitmap(16, 0xFF000000, 0xFFFFFFFF), "QR-код " + (title == null ? "" : title));
                })
                .show();
    }

    // ───────────────────────────── Список вкладок ─────────────────────────────

    private void showTabs() {
        hideKeyboard();
        address.clearFocus();
        renderTabs();
        // Android 12+: страница под списком вкладок размывается, список лежит на «матовом стекле»
        if (Build.VERSION.SDK_INT >= 31 && !store.performance()) {
            webContainer.setRenderEffect(android.graphics.RenderEffect.createBlurEffect(
                    dp(22), dp(22), android.graphics.Shader.TileMode.CLAMP));
            tabsOverlay.setBackgroundColor(withAlpha(themeColor(R.attr.gbOverlay), isDark() ? 0x99 : 0x8C));
        }
        tabsOverlay.setVisibility(View.VISIBLE);
    }

    private void hideTabs() {
        tabsOverlay.setVisibility(View.GONE);
        if (Build.VERSION.SDK_INT >= 31) webContainer.setRenderEffect(null);
    }

    private void renderTabs() {
        tabsTitle.setText("Вкладки: " + tabs.size());
        tabsList.removeAllViews();
        int lastGroup = 0;
        for (Tab t : tabs) {
            Group g = groups.get(t.groupId);
            if (g != null && t.groupId != lastGroup) tabsList.addView(groupHeader(g));
            lastGroup = t.groupId;
            if (g != null && g.collapsed && t != current) continue;   // свёрнутая группа: видна только текущая вкладка
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(14), dp(10), dp(4), dp(10));
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(14));
            bg.setColor(t == current
                    ? withAlpha(themeColor(R.attr.gbTabActive), isDark() ? 0xB3 : 0xD9)
                    : getColor(R.color.tab_card_glass));
            bg.setStroke(dp(1), getColor(R.color.glass_edge));
            if (g != null) bg.setStroke(dp(2), withAlpha(g.color, 0xB3));   // рамка цвета группы
            if (t == current) bg.setStroke(dp(2), themeColor(R.attr.gbAccent));
            row.setBackground(bg);
            LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rowLp.bottomMargin = dp(10);

            ImageView icon = new ImageView(this);
            if (t.favicon != null) icon.setImageBitmap(t.favicon);
            else icon.setImageResource(R.drawable.ic_globe);
            row.addView(icon, new LinearLayout.LayoutParams(dp(22), dp(22)));

            LinearLayout texts = new LinearLayout(this);
            texts.setOrientation(LinearLayout.VERTICAL);
            texts.setPadding(dp(12), 0, dp(8), 0);
            TextView title = new TextView(this);
            title.setText(t.title);
            title.setSingleLine(true);
            title.setEllipsize(TextUtils.TruncateAt.END);
            title.setTextColor(themeColor(R.attr.gbText));
            title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            title.setTypeface(Typeface.DEFAULT, t == current ? Typeface.BOLD : Typeface.NORMAL);
            TextView sub = new TextView(this);
            String u = t.pendingUrl != null ? t.pendingUrl : t.view.getUrl();
            String where = isStart(u) || u == null ? "Начальная страница" : Uri.parse(u).getHost();
            if (splitPartner(t) != null) where = "Рядом · " + where;
            if (t.pinned) where = "Закреплена · " + where;
            sub.setText(t.incognito ? "Инкогнито · " + where : where);
            if (t.incognito) title.setTextColor(getColor(R.color.incog));
            sub.setSingleLine(true);
            sub.setEllipsize(TextUtils.TruncateAt.END);
            sub.setTextColor(themeColor(R.attr.gbMuted));
            sub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            texts.addView(title);
            texts.addView(sub);
            row.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

            // Звук: динамик, пока вкладка играет звук, или перечёркнутый динамик, если звук выключен
            if (t.audible || t.muted) {
                ImageButton sound = new ImageButton(this);
                sound.setImageResource(t.muted ? R.drawable.ic_muted : R.drawable.ic_sound);
                sound.setImageTintList(ColorStateList.valueOf(themeColor(t.muted ? R.attr.gbIcon : R.attr.gbAccent)));
                sound.setBackgroundResource(R.drawable.round_ripple);
                sound.setContentDescription(t.muted ? "Включить звук вкладки" : "Выключить звук вкладки");
                sound.setOnClickListener(v -> toggleMute(t));
                row.addView(sound, new LinearLayout.LayoutParams(dp(44), dp(44)));
            }

            // Булавка: закрепить или открепить. У закреплённой вкладки нет кнопки «Закрыть»
            if (!t.incognito) {
                ImageButton pin = new ImageButton(this);
                pin.setImageResource(R.drawable.ic_pin);
                pin.setImageTintList(ColorStateList.valueOf(t.pinned ? themeColor(R.attr.gbAccent)
                        : withAlpha(themeColor(R.attr.gbIcon), 0x8C)));
                pin.setBackgroundResource(R.drawable.round_ripple);
                pin.setContentDescription(t.pinned ? "Открепить вкладку" : "Закрепить вкладку");
                pin.setOnClickListener(v -> setPinned(t, !t.pinned));
                row.addView(pin, new LinearLayout.LayoutParams(dp(40), dp(44)));
            }

            if (!t.pinned) {
                ImageButton close = new ImageButton(this);
                close.setImageResource(R.drawable.ic_close);
                close.setImageTintList(ColorStateList.valueOf(themeColor(R.attr.gbIcon)));
                close.setBackgroundResource(R.drawable.round_ripple);
                close.setContentDescription("Закрыть вкладку");
                close.setOnClickListener(v -> closeTab(t));
                row.addView(close, new LinearLayout.LayoutParams(dp(44), dp(44)));
            }

            row.setOnClickListener(v -> { selectTab(t); hideTabs(); });
            // Долгое нажатие — открыть эту вкладку рядом с текущей
            // Долгое нажатие — меню вкладки: рядом, группы, закрепление
            row.setOnLongClickListener(v -> {
                tabMenu(t);
                return true;
            });
            tabsList.addView(row, rowLp);
        }
    }

    // ───────────────────────────── WebView ─────────────────────────────

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private WebView createWebView(Tab tab) {
        WebView wv = new GlassWebView(this);   // принимает картинки с клавиатуры
        if (tab.incognito && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            ProfileStore.getInstance().getOrCreateProfile(INCOGNITO_PROFILE);
            WebViewCompat.setProfile(wv, INCOGNITO_PROFILE);   // свои cookie, кэш и хранилище
        } else if (!tab.incognito && webProfile != null) {
            ProfileStore.getInstance().getOrCreateProfile(webProfile);
            WebViewCompat.setProfile(wv, webProfile);          // входы на сайты этого профиля
        }
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setAllowFileAccess(false); // начальная страница из assets всё равно доступна
        if (defaultUserAgent == null) defaultUserAgent = s.getUserAgentString();
        s.setUserAgentString(userAgent(store.desktopMode()));
        applyDarkening(wv);
        if (isDark()) wv.setBackgroundColor(themeColor(R.attr.gbBar));
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);

        wv.setWebViewClient(new PageClient(tab));
        wv.setWebChromeClient(new ChromeClient(tab));
        wv.setDownloadListener((url, ua, disposition, mime, length) -> download(url, ua, disposition, mime, tab));
        // Касание второй страницы параллельного просмотра делает её текущей
        wv.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == android.view.MotionEvent.ACTION_DOWN && tab != current
                    && splitShown() && splitPartner(tab) == current) focusPane(tab);
            return false;
        });
        wv.setFindListener((active, count, done) -> {
            if (tab == current && done) findCount.setText(count == 0 ? "0" : (active + 1) + " из " + count);
        });
        return wv;
    }

    /**
     * Обычный User-Agent WebView содержит «; wv» — некоторые сайты (например, вход Google)
     * из-за этого отказываются работать. Делаем его таким же, как у мобильного Chrome.
     */
    private String userAgent(boolean desktop) {
        String ua = defaultUserAgent == null ? "" : defaultUserAgent
                .replace("; wv)", ")")
                .replaceAll("Version/\\d+(\\.\\d+)* ", "");
        if (!desktop) return ua;
        Matcher m = Pattern.compile("Chrome/[\\d.]+").matcher(ua);
        String chrome = m.find() ? m.group() : "Chrome/130.0.0.0";
        return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                + chrome + " Safari/537.36";
    }

    private class PageClient extends WebViewClient {
        private final Tab tab;

        PageClient(Tab tab) {
            this.tab = tab;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            if (scheme == null) return false;
            switch (scheme.toLowerCase()) {
                case "http": case "https": case "file": case "about": case "data": case "javascript":
                    return false;
                default:
                    openExternal(view, request.getUrl().toString());
                    return true;
            }
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            if (tab.pendingUrl != null) return;
            tab.pageHost = hostOf(url);
            tab.blocked = 0;
            tab.reader = false;        // новая страница открывается в обычном виде
            tab.readerable = false;
            tab.readerPage = readerPageOf(url);
            if (tab.speaking) speechGone(tab);   // прежняя страница больше не читается
            tab.audible = false;
            tab.pageLang = "";
            tab.favicon = favicon;
            tab.progress = 0;
            tab.googleBlock = false;
            if (tab == current) updateUi();
        }

        // Страница начала рисоваться — затемняем сразу, чтобы не мелькала белым
        @Override
        public void onPageCommitVisible(WebView view, String url) {
            if (tab.pendingUrl == null) applyDarkPage(tab, false);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (!adblockOn || request.isForMainFrame()) return null;
            String page = tab.pageHost;
            if (page == null || adAllowed.contains(page)) return null;
            if (!AdBlock.blocks(request.getUrl().getHost())) return null;
            tab.blocked++;
            return new WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (tab.pendingUrl != null) return;
            if (store.cookieReject() && !cookieScript.isEmpty() && url != null
                    && (url.startsWith("http://") || url.startsWith("https://"))) {
                view.evaluateJavascript(cookieScript, null);   // нажать «Отклонить все» в баннере cookie
            }
            tab.progress = 100;
            String title = view.getTitle();
            if (title != null && !title.isEmpty() && !title.startsWith("file:")) tab.title = title;
            if (isStart(url)) {
                tab.title = "Новая вкладка";
                injectStartData(tab);
            }
            checkReaderable(tab);
            checkPageLanguage(tab);
            applyDarkPage(tab, true);
            if (url != null && url.startsWith("http")) view.evaluateJavascript(soundScript(tab.muted), null);
            checkGoogleBlock(tab, url);
            if (tab == current) updateUi();
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (tab.pendingUrl != null) return;
            if (!isReload && !tab.incognito && url != null && (url.startsWith("http://") || url.startsWith("https://")))
                store.addHistory(isTranslated(url) ? originalUrl(url) : url, view.getTitle());
            // Сайт сменил статью без перезагрузки (адрес изменился не только после #) — выходим из режима чтения
            String page = readerPageOf(url);
            if (page != null && !page.equals(tab.readerPage)) {
                tab.readerPage = page;
                if (tab.reader) closeReader(tab);
                if (tab.speaking) stopSpeak(tab);
                tab.readerable = false;
                view.postDelayed(() -> checkReaderable(tab), 1200);
            }
            if (tab == current) updateUi();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            String url = request.getUrl().toString();
            view.loadDataWithBaseURL(url, errorPage(url, error.getErrorCode(),
                    String.valueOf(error.getDescription())), "text/html", "utf-8", url);
        }
    }

    private class ChromeClient extends WebChromeClient {
        private final Tab tab;

        ChromeClient(Tab tab) {
            this.tab = tab;
        }

        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            tab.progress = newProgress;
            if (tab == current) updateProgress();
        }

        @Override
        public void onReceivedTitle(WebView view, String title) {
            if (tab.pendingUrl != null) return;
            if (title == null || title.isEmpty() || title.startsWith("file:")) return;
            tab.title = isStart(view.getUrl()) ? "Новая вкладка" : title;
            String url = view.getUrl();
            if (url != null && !tab.incognito) store.updateHistoryTitle(url, title);
        }

        // Кнопки на панели режима чтения (размер, шрифт, фон, «закрыть») сообщают о себе через консоль
        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            String text = message == null ? null : message.message();
            if (text != null && text.startsWith(READER_MSG)) { onReaderMessage(tab, text.substring(READER_MSG.length())); return true; }
            if (text != null && text.startsWith(SPEAK_MSG)) { onSpeakMessage(tab, text.substring(SPEAK_MSG.length())); return true; }
            if (text != null && text.startsWith(SOUND_MSG)) { onSoundMessage(tab, text.substring(SOUND_MSG.length())); return true; }
            return super.onConsoleMessage(message);
        }

        @Override
        public void onReceivedIcon(WebView view, Bitmap icon) {
            if (tab.pendingUrl != null) return;
            tab.favicon = icon;
        }

        // window.open и ссылки target=_blank — новой вкладкой
        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            if (!isUserGesture) return false; // блокируем всплывающие окна без нажатия пользователя
            Tab t = newTab(null, true);
            Tab opener = tabOf(view);
            if (opener != null && groups.containsKey(opener.groupId)) { t.groupId = opener.groupId; normalizeOrder(); }
            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(t.view);
            resultMsg.sendToTarget();
            return true;
        }

        @Override
        public void onCloseWindow(WebView window) {
            Tab t = tabOf(window);
            if (t != null) closeTab(t);
        }

        // <input type="file"> — выбор фото и файлов
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startFileChooser(params);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                toast("Не найдено приложение для выбора файлов");
                return false;
            }
            return true;
        }

        // Полноэкранное видео
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) { callback.onCustomViewHidden(); return; }
            customView = view;
            customViewCallback = callback;
            ((FrameLayout) getWindow().getDecorView()).addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            setSystemBarsHidden(true);
            rememberFullscreenRatio();
        }

        @Override
        public void onHideCustomView() {
            exitFullscreen();
        }
    }

    /** Окно выбора файлов; если подходящего приложения нет — стандартное окно WebView. */
    private void startFileChooser(WebChromeClient.FileChooserParams params) {
        try {
            startActivityForResult(FileChooser.intent(params), FILE_CHOOSER_REQUEST);
        } catch (ActivityNotFoundException e) {
            startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(FileChooser.result(resultCode, data));
            fileCallback = null;
        }
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (requestCode == EXPORT_PROFILES_REQUEST) {
            if (uri != null) writeProfiles(uri);
            exportText = null;
        } else if (requestCode == IMPORT_PROFILES_REQUEST && uri != null) {
            readProfiles(uri);
        }
    }

    private void exitFullscreen() {
        if (customView == null) return;
        ((FrameLayout) getWindow().getDecorView()).removeView(customView);
        customView = null;
        setSystemBarsHidden(false);
        if (customViewCallback != null) customViewCallback.onCustomViewHidden();
        customViewCallback = null;
    }

    @SuppressWarnings("deprecation")
    private void setSystemBarsHidden(boolean hidden) {
        if (Build.VERSION.SDK_INT < 30) {
            getWindow().getDecorView().setSystemUiVisibility(hidden
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    : View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        if (hidden) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            c.show(WindowInsets.Type.systemBars());
        }
    }

    /** Ссылки вида tel:, mailto:, intent:// (Kaspi, WhatsApp и т. п.) открываем в своих приложениях. */
    private void openExternal(WebView view, String url) {
        try {
            Intent intent;
            if (url.startsWith("intent:")) {
                intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
                try {
                    startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    String fallback = intent.getStringExtra("browser_fallback_url");
                    if (fallback != null && (fallback.startsWith("http://") || fallback.startsWith("https://"))) {
                        view.loadUrl(fallback);
                    } else if (intent.getPackage() != null) {
                        startActivity(new Intent(Intent.ACTION_VIEW,
                                Uri.parse("market://details?id=" + intent.getPackage())));
                    } else {
                        toast("Нет приложения, чтобы открыть эту ссылку");
                    }
                }
                return;
            }
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (URISyntaxException | ActivityNotFoundException e) {
            toast("Нет приложения, чтобы открыть эту ссылку");
        }
    }

    private void download(String url, String ua, String disposition, String mime, Tab tab) {
        if (!(url.startsWith("http://") || url.startsWith("https://"))) {
            toast("Этот файл нельзя скачать");
            return;
        }
        String name = URLUtil.guessFileName(url, disposition, mime);
        try {
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            if (mime != null) req.setMimeType(mime);
            CookieManager cm = cookies(tab.incognito);
            String cookies = cm.getCookie(url);
            if (cookies != null) req.addRequestHeader("Cookie", cookies);
            req.addRequestHeader("User-Agent", ua);
            req.setTitle(name);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
            toast("Скачивается: " + name);
        } catch (Exception e) {
            toast("Не удалось начать загрузку");
        }
    }

    /** Передаём начальной странице частые сайты и курсы валют. */
    private void injectStartData(Tab tab) {
        String sites = store.topSites().toString();
        tab.view.evaluateJavascript(
                "window.__mb=Object.assign(window.__mb||{},{topSites:" + sites + ",perf:" + store.performance() + "});", null);
        Rates.fetch(json -> runOnUiThread(() -> {
            if (tab.closed || !isStart(tab.view.getUrl())) return;
            tab.view.evaluateJavascript(
                    "window.__mb=Object.assign(window.__mb||{},{rates:" + (json == null ? "null" : json) + "});", null);
        }));
    }

    private String errorPage(String url, int code, String description) {
        String hint;
        switch (code) {
            case WebViewClient.ERROR_HOST_LOOKUP: hint = "Сайт с таким адресом не найден или нет подключения к интернету."; break;
            case WebViewClient.ERROR_CONNECT: hint = "Не удалось подключиться к сайту."; break;
            case WebViewClient.ERROR_TIMEOUT: hint = "Сайт слишком долго не отвечает."; break;
            case WebViewClient.ERROR_FAILED_SSL_HANDSHAKE: hint = "Проблема с безопасным подключением к сайту."; break;
            default: hint = "Сайт не открылся. Попробуйте ещё раз чуть позже.";
        }
        String u = TextUtils.htmlEncode(url);
        return "<!doctype html><html lang=ru><head><meta charset=utf-8>"
                + "<meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<title>Не удаётся открыть сайт</title><style>"
                + "body{font-family:sans-serif;color:#3c4043;margin:0;padding:15vh 24px 0}"
                + "h1{font-weight:500;font-size:24px;color:#202124;margin:0 0 12px}"
                + ".url{color:#5f6368;word-break:break-all}.code{color:#80868b;font-size:13px;margin-top:20px}"
                + "a{display:inline-block;margin-top:20px;background:#1a73e8;color:#fff;text-decoration:none;"
                + "padding:11px 24px;border-radius:8px;font-weight:500}"
                + "@media (prefers-color-scheme:dark){body{background:#202124;color:#bdc1c6}h1{color:#e8eaed}"
                + "a{background:#8ab4f8;color:#202124}}</style></head><body>"
                + "<h1>Не удаётся открыть сайт</h1><p class=url>" + u + "</p><p>" + hint + "</p>"
                + "<a href=\"" + u + "\">Повторить</a>"
                + "<p class=code>" + TextUtils.htmlEncode(description) + " (" + code + ")</p></body></html>";
    }

    // ───────────────────────────── Навигация и интерфейс ─────────────────────────────

    static boolean isStart(String url) {
        return url != null && url.startsWith(START_URL);
    }

    static String toUrl(String input) {
        String t = input.trim();
        if (t.isEmpty()) return null;
        if (t.matches("(?i)^(https?|file|about|data):.*")) return t;
        boolean hostLike = !t.contains(" ") && (
                t.matches("(?iu)^[^\\s/?#]+\\.\\p{L}[\\p{L}0-9-]+(:\\d+)?([/?#].*)?$")
                        || t.matches("(?i)^localhost(:\\d+)?([/?#].*)?$")
                        || t.matches("^\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?([/?#].*)?$"));
        if (hostLike) return (t.matches("(?i)^(localhost|\\d).*") ? "http://" : "https://") + t;
        return SEARCH + Uri.encode(t);
    }

    private void navigate(String text) {
        String url = toUrl(text);
        if (url == null || current == null) return;
        load(current, url);
        address.clearFocus();
        hideKeyboard();
        current.view.requestFocus();
    }

    private String displayUrl(Tab t) {
        String u = t.pendingUrl != null ? t.pendingUrl : t.view.getUrl();
        if (u == null || isStart(u) || "about:blank".equals(u)) return "";
        if (isTranslated(u)) return originalUrl(u);   // переведённая страница показывает свой настоящий адрес
        return u;
    }

    private void updateUi() {
        if (current == null) return;
        if (!address.hasFocus()) address.setText(displayUrl(current));
        address.setBackgroundResource(current.incognito ? R.drawable.address_bg_incog : themeRes(R.attr.gbAddressBg));
        address.setHint(current.incognito ? "Инкогнито: поиск или адрес" : getString(R.string.address_hint));
        boolean back = current.view.canGoBack();
        boolean forward = current.view.canGoForward();
        backBtn.setEnabled(back);
        backBtn.setAlpha(back ? 1f : 0.35f);
        forwardBtn.setEnabled(forward);
        forwardBtn.setAlpha(forward ? 1f : 0.35f);
        updateReaderButton();
        updateTranslateButton();
        updateSplitButton();
        updateProgress();
        updateTabCount();
        updateGoogleBar();
        updateSpoofBar();
    }

    private void updateProgress() {
        if (current == null) return;
        boolean loading = current.progress < 100;
        progress.setVisibility(loading ? View.VISIBLE : View.INVISIBLE);
        progress.setProgress(Math.max(current.progress, 5));
        reloadBtn.setImageResource(loading ? R.drawable.ic_close : R.drawable.ic_reload);
        reloadBtn.setContentDescription(loading ? "Остановить" : "Обновить");
    }

    // ───────────────────────────── Меню ─────────────────────────────

    private static final int M_NEW_TAB = 1, M_BOOKMARK = 2, M_BOOKMARKS = 3, M_HISTORY = 4, M_FIND = 5,
            M_SHARE = 6, M_DESKTOP = 7, M_DOWNLOADS = 8, M_CLEAR = 9, M_ABOUT = 10,
            M_UPDATE = 13, M_PERF = 14,
            M_INCOG = 15, M_ADBLOCK = 16, M_AD_SITE = 17, M_COOKIE = 18, M_STYLE = 19, M_READER = 20,
            M_SPLIT = 21, M_SPLIT_SWAP = 22, M_SHOT = 23, M_SPEAK = 24,
            M_PIN = 25, M_MUTE = 26, M_TRANSLATE = 27, M_QR = 28, M_DARK = 29, M_DARK_SITE = 30, M_PIP = 31,
            M_PROFILE = 32, M_TOOLBAR = 33;
    private static final int M_INSTALL_SITE = 60;
    private static final int M_OTHER_BROWSER = 61;

    private void showMenu(View anchor) {
        PopupMenu popup = new PopupMenu(this, anchor);
        Menu m = popup.getMenu();
        String url = current == null ? "" : displayUrl(current);
        boolean web = url.startsWith("http");
        m.add(0, M_NEW_TAB, 0, "Новая вкладка");
        m.add(0, M_INCOG, 0, "Новая вкладка инкогнито");
        m.add(0, M_PROFILE, 0, "Профиль: " + Profiles.currentProfile(this).name);
        m.add(0, M_BOOKMARK, 1, store.bookmarkIndex(url) >= 0 ? "Удалить из закладок" : "Добавить в закладки")
                .setEnabled(web);
        m.add(0, M_BOOKMARKS, 2, "Закладки");
        m.add(0, M_HISTORY, 3, "История");
        m.add(0, M_DOWNLOADS, 4, "Загрузки");
        m.add(0, M_FIND, 5, "Найти на странице").setEnabled(web);
        m.add(0, M_READER, 5, "Режим чтения").setCheckable(true)
                .setChecked(current != null && current.reader).setEnabled(web);
        m.add(0, M_SPEAK, 5, "Читать вслух").setCheckable(true)
                .setChecked(current != null && current.speaking).setEnabled(web && current.pendingUrl == null);
        m.add(0, M_SPLIT, 5, "Параллельный просмотр").setCheckable(true).setChecked(splitShown());
        if (splitShown()) m.add(0, M_SPLIT_SWAP, 5, "Поменять страницы местами");
        m.add(0, M_SHOT, 5, "Снимок страницы").setEnabled(current != null && current.pendingUrl == null);
        m.add(0, M_PIP, 5, "Видео в маленьком окне").setEnabled(web && current.pendingUrl == null);
        m.add(0, M_TRANSLATE, 5, "Перевести на русский").setCheckable(true)
                .setChecked(current != null && current.pendingUrl == null && isTranslated(current.view.getUrl()))
                .setEnabled(canTranslate(current));
        m.add(0, M_QR, 6, "QR-код страницы").setEnabled(web);
        m.add(0, M_INSTALL_SITE, 6, "Установить как приложение")
                .setEnabled(web && current.pendingUrl == null && !current.incognito);
        m.add(0, M_DARK, 6, "Тёмные сайты").setCheckable(true).setChecked(store.darkPages());
        if (store.darkPages() && web && current.pageHost != null)
            m.add(0, M_DARK_SITE, 6, "Затемнять " + current.pageHost).setCheckable(true)
                    .setChecked(!store.darkOff().contains(current.pageHost));
        m.add(0, M_PIN, 6, "Закрепить вкладку").setCheckable(true)
                .setChecked(current != null && current.pinned).setEnabled(current != null && !current.incognito);
        m.add(0, M_MUTE, 6, "Выключить звук вкладки").setCheckable(true)
                .setChecked(current != null && current.muted).setEnabled(current != null && current.pendingUrl == null);
        m.add(0, M_SHARE, 6, "Поделиться ссылкой").setEnabled(web);
        m.add(0, M_OTHER_BROWSER, 6, "Открыть в другом браузере").setEnabled(web);
        m.add(0, M_DESKTOP, 7, "Версия для ПК").setCheckable(true).setChecked(store.desktopMode());
        m.add(0, M_PERF, 7, "Производительный режим").setCheckable(true).setChecked(store.performance());
        int blockedHere = current != null ? current.blocked : 0;
        m.add(0, M_ADBLOCK, 6, adblockOn && web ? "Блокировка рекламы · на странице: " + blockedHere : "Блокировка рекламы")
                .setCheckable(true).setChecked(adblockOn);
        String site = current != null ? current.pageHost : null;
        if (adblockOn && web && site != null)
            m.add(0, M_AD_SITE, 6, "Блокировать на " + site).setCheckable(true).setChecked(!adAllowed.contains(site));
        m.add(0, M_COOKIE, 6, "Отклонять cookie автоматически").setCheckable(true).setChecked(store.cookieReject());
        m.add(0, M_STYLE, 7, "Стиль…");
        m.add(0, M_TOOLBAR, 7, "Панель инструментов…");
        m.add(0, M_CLEAR, 8, "Очистить данные браузера");
        m.add(0, M_UPDATE, 9, "Проверить обновления");
        m.add(0, M_ABOUT, 9, "О программе");
        popup.setOnMenuItemClickListener(item -> {
            switch (item.getItemId()) {
                case M_NEW_TAB: newTab(START_URL, true); break;
                case M_BOOKMARK: toggleBookmark(); break;
                case M_BOOKMARKS: showBookmarks(); break;
                case M_HISTORY: showHistory(); break;
                case M_DOWNLOADS: showDownloads(); break;
                case M_FIND: openFind(); break;
                case M_READER: toggleReader(); break;
                case M_SPEAK: toggleSpeak(); break;
                case M_SPLIT: toggleSplit(); break;
                case M_SPLIT_SWAP: swapSplit(); break;
                case M_SHOT: takeScreenshot(); break;
                case M_PIP: startPip(); break;
                case M_TRANSLATE: toggleTranslate(); break;
                case M_QR: showQr(); break;
                case M_INSTALL_SITE: SiteApps.install(this, current.view, current.title, current.favicon); break;
                case M_DARK: toggleDarkPages(); break;
                case M_DARK_SITE: toggleDarkForSite(); break;
                case M_PIN: if (current != null) setPinned(current, !current.pinned); break;
                case M_MUTE: toggleMute(current); break;
                case M_SHARE: share(url); break;
                case M_OTHER_BROWSER: openElsewhere(current); break;
                case M_DESKTOP: toggleDesktopMode(); break;
                case M_PERF: togglePerformance(); break;
                case M_INCOG: newIncognitoTab(); break;
                case M_ADBLOCK: toggleAdblock(); break;
                case M_AD_SITE: toggleSiteAllowed(); break;
                case M_COOKIE:
                    store.setCookieReject(!store.cookieReject());
                    toast(store.cookieReject() ? "Баннеры cookie будут отклоняться автоматически" : "Автоотказ от cookie выключен");
                    break;
                case M_CLEAR: clearData(); break;
                case M_ABOUT: showAbout(); break;
                case M_UPDATE: updater.check(true); break;
                case M_STYLE: showStyle(); break;
                case M_PROFILE: showProfiles(); break;
                case M_TOOLBAR: showToolbarSettings(); break;
                default: return false;
            }
            return true;
        });
        popup.show();
    }

    private void toggleBookmark() {
        if (current == null) return;
        String url = displayUrl(current);
        if (!url.startsWith("http")) return;
        boolean added = store.toggleBookmark(url, current.title);
        toast(added ? "Добавлено в закладки" : "Удалено из закладок");
    }

    private void showBookmarks() {
        if (store.bookmarks.length() == 0) {
            new AlertDialog.Builder(this).setTitle("Закладки")
                    .setMessage("Закладок пока нет. Откройте сайт и выберите в меню «Добавить в закладки».")
                    .setPositiveButton("OK", null).show();
            return;
        }
        List<String> titles = new ArrayList<>();
        for (int i = 0; i < store.bookmarks.length(); i++) {
            JSONObject b = store.bookmarks.optJSONObject(i);
            titles.add(b == null ? "" : b.optString("title"));
        }
        ListView list = new ListView(this);
        list.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, titles));
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Закладки")
                .setView(list)
                .setNegativeButton("Закрыть", null)
                .create();
        list.setOnItemClickListener((p, v, pos, id) -> {
            dialog.dismiss();
            JSONObject b = store.bookmarks.optJSONObject(pos);
            if (b != null && current != null) load(current, b.optString("url"));
        });
        list.setOnItemLongClickListener((p, v, pos, id) -> {
            new AlertDialog.Builder(this)
                    .setMessage("Удалить закладку «" + titles.get(pos) + "»?")
                    .setPositiveButton("Удалить", (d, w) -> { store.removeBookmark(pos); dialog.dismiss(); showBookmarks(); })
                    .setNegativeButton("Отмена", null).show();
            return true;
        });
        dialog.show();
    }

    private void showHistory() {
        List<JSONObject> items = store.recentHistory(100);
        if (items.isEmpty()) {
            new AlertDialog.Builder(this).setTitle("История").setMessage("История пуста.")
                    .setPositiveButton("OK", null).show();
            return;
        }
        List<String> titles = new ArrayList<>();
        java.text.DateFormat time = android.text.format.DateFormat.getTimeFormat(this);
        java.text.DateFormat date = android.text.format.DateFormat.getDateFormat(this);
        long today = System.currentTimeMillis() - (System.currentTimeMillis() % 86400000L);
        for (JSONObject h : items) {
            long t = h.optLong("time");
            String when = t >= today ? time.format(t) : date.format(t);
            titles.add(when + "  ·  " + h.optString("title"));
        }
        ListView list = new ListView(this);
        list.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, titles));
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("История")
                .setView(list)
                .setNegativeButton("Закрыть", null)
                .setNeutralButton("Очистить", (d, w) -> new AlertDialog.Builder(this)
                        .setMessage("Удалить всю историю посещений?")
                        .setPositiveButton("Удалить", (d2, w2) -> { store.clearHistory(); toast("История очищена"); })
                        .setNegativeButton("Отмена", null).show())
                .create();
        list.setOnItemClickListener((p, v, pos, id) -> {
            dialog.dismiss();
            if (current != null) load(current, items.get(pos).optString("url"));
        });
        dialog.show();
    }

    // ───── Менеджер загрузок: список загрузок браузера с прогрессом, паузой и повтором ─────
    // Скачивает системный загрузчик Android (работает и при закрытом браузере). Пауза — через его
    // поле «control»: штатной кнопки паузы у загрузчика нет, на части телефонов она может не сработать.

    private AlertDialog downloadsDialog;
    private LinearLayout downloadsList;
    private final Runnable downloadsTick = new Runnable() {
        @Override public void run() {
            if (downloadsDialog == null || !downloadsDialog.isShowing()) return;
            renderDownloads();
            idleHandler.postDelayed(this, 1000);
        }
    };

    private DownloadManager dm() {
        return (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
    }

    private void showDownloads() {
        downloadsList = new LinearLayout(this);
        downloadsList.setOrientation(LinearLayout.VERTICAL);
        downloadsList.setPadding(dp(16), dp(4), dp(16), dp(4));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(downloadsList);
        downloadsDialog = new AlertDialog.Builder(this)
                .setTitle("Загрузки")
                .setView(scroll)
                .setPositiveButton("Готово", null)
                .setNeutralButton("Папка «Загрузки»", (d, w) -> openDownloads())
                .create();
        downloadsDialog.setOnDismissListener(d -> idleHandler.removeCallbacks(downloadsTick));
        downloadsDialog.show();
        renderDownloads();
        idleHandler.postDelayed(downloadsTick, 1000);
    }

    private static String size(long n) {
        if (n >= 1073741824L) return String.format(Locale.ROOT, "%.2f ГБ", n / 1073741824.0).replace('.', ',');
        if (n >= 1048576L) return String.format(Locale.ROOT, "%.1f МБ", n / 1048576.0).replace('.', ',');
        return Math.max(1, Math.round(n / 1024.0)) + " КБ";
    }

    private void renderDownloads() {
        if (downloadsList == null) return;
        downloadsList.removeAllViews();
        // Свежие загрузки — сверху (сортируем сами: сортировка в запросе загрузчика закрыта для приложений)
        List<Object[]> rows = new ArrayList<>();
        int shown = 0;
        try (android.database.Cursor c = dm().query(new DownloadManager.Query())) {
            while (c != null && c.moveToNext()) {
                rows.add(new Object[]{
                        c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LAST_MODIFIED_TIMESTAMP)),
                        c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)),
                        c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)),
                        c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_URI)),
                        c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_MEDIA_TYPE)),
                        c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)),
                        c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)),
                        c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))});
            }
            rows.sort((a, b) -> Long.compare((Long) b[0], (Long) a[0]));
            for (Object[] r : rows) {
                if (shown >= 60) break;
                String title = (String) r[2];
                downloadsList.addView(downloadRow((Long) r[1], title == null ? "Файл" : title, (String) r[3], (String) r[4],
                        (Integer) r[5], (Long) r[6], (Long) r[7]));
                shown++;
            }
        } catch (RuntimeException e) {
            shown = -1;
        }
        if (shown <= 0) {
            TextView empty = new TextView(this);
            empty.setText(shown < 0 ? "Не удалось прочитать список загрузок." : "Загрузок пока нет. Скачанные файлы появятся здесь.");
            empty.setTextColor(themeColor(R.attr.gbMuted));
            empty.setPadding(0, dp(12), 0, dp(12));
            downloadsList.addView(empty);
        }
    }

    private View downloadRow(long id, String title, String uri, String mime, int status, long done, long total) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(0, dp(10), 0, dp(10));
        TextView name = new TextView(this);
        name.setText(title);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        name.setTextColor(themeColor(R.attr.gbText));
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        row.addView(name);

        boolean running = status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING;
        boolean paused = status == DownloadManager.STATUS_PAUSED;
        String amount = size(done) + (total > 0 ? " из " + size(total) : "");
        String sub;
        if (status == DownloadManager.STATUS_SUCCESSFUL) sub = "Готово · " + size(total > 0 ? total : done);
        else if (status == DownloadManager.STATUS_FAILED) sub = "Не удалось скачать";
        else if (paused) sub = "Пауза · " + amount;
        else if (status == DownloadManager.STATUS_PENDING) sub = "В очереди";
        else sub = amount;
        String host = uri == null ? null : hostOf(uri);
        TextView info = new TextView(this);
        info.setText(host == null ? sub : sub + " · " + host);
        info.setSingleLine(true);
        info.setEllipsize(TextUtils.TruncateAt.END);
        info.setTextColor(themeColor(R.attr.gbMuted));
        info.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        row.addView(info);

        if (running || paused) {
            ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
            bar.setIndeterminate(total <= 0);
            bar.setMax(1000);
            if (total > 0) bar.setProgress((int) (done * 1000 / total));
            bar.setProgressTintList(ColorStateList.valueOf(themeColor(R.attr.gbAccent)));
            row.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(10)));
        }

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        if (running && status == DownloadManager.STATUS_RUNNING) buttons.addView(dlButton("Пауза", () -> setDownloadPaused(id, true)));
        if (paused) buttons.addView(dlButton("Продолжить", () -> setDownloadPaused(id, false)));
        if (running || paused) buttons.addView(dlButton("Отменить", () -> { dm().remove(id); renderDownloads(); }));
        if (status == DownloadManager.STATUS_SUCCESSFUL) buttons.addView(dlButton("Открыть", () -> openDownloaded(id)));
        if (status == DownloadManager.STATUS_FAILED && uri != null && uri.startsWith("http") && current != null) {
            buttons.addView(dlButton("Скачать снова", () -> {
                dm().remove(id);
                download(uri, userAgent(store.desktopMode()), null, mime, current);
                renderDownloads();
            }));
            buttons.addView(dlButton("Убрать", () -> { dm().remove(id); renderDownloads(); }));
        }
        if (buttons.getChildCount() > 0) row.addView(buttons);
        return row;
    }

    private TextView dlButton(String label, Runnable action) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextColor(themeColor(R.attr.gbAccent));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setPadding(0, dp(8), dp(22), dp(4));
        b.setMinHeight(dp(40));
        b.setGravity(Gravity.CENTER_VERTICAL);
        b.setOnClickListener(v -> action.run());
        return b;
    }

    /** Пауза и продолжение: поле control у загрузки в системном загрузчике (1 — пауза, 0 — продолжить). */
    private void setDownloadPaused(long id, boolean pause) {
        int changed = 0;
        try {
            ContentValues v = new ContentValues();
            v.put("control", pause ? 1 : 0);
            changed = getContentResolver().update(android.content.ContentUris.withAppendedId(
                    Uri.parse("content://downloads/my_downloads"), id), v, null, null);
        } catch (RuntimeException ignored) { }
        if (changed == 0) toast(pause ? "На этом телефоне загрузку нельзя поставить на паузу" : "Не удалось продолжить загрузку");
        renderDownloads();
    }

    private void openDownloaded(long id) {
        Uri file = dm().getUriForDownloadedFile(id);
        if (file == null) { toast("Файл не найден — возможно, его удалили"); return; }
        Intent view = new Intent(Intent.ACTION_VIEW);
        view.setDataAndType(file, dm().getMimeTypeForDownloadedFile(id));
        view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(view);
        } catch (ActivityNotFoundException e) {
            toast("Нет приложения, чтобы открыть этот файл");
        }
    }

    private void openDownloads() {
        try {
            startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
        } catch (ActivityNotFoundException e) {
            toast("Откройте папку «Загрузки» в приложении «Файлы»");
        }
    }

    // ───── Открыть в другом браузере. Google не пускает в аккаунт из встроенных браузеров — ─────
    // ───── на его странице отказа появляется полоса с кнопкой. Проверку Google мы не обходим. ─────

    private void checkGoogleBlock(Tab tab, String url) {
        OtherBrowser.detect(tab.view, url, blocked -> {
            if (tab.closed || !java.util.Objects.equals(url, tab.view.getUrl())) return;
            tab.googleBlock = blocked;
            if (tab == current) updateGoogleBar();
        });
    }

    private void updateGoogleBar() {
        if (googleBar == null) return;
        googleBar.setVisibility(current != null && current.googleBlock && current.pendingUrl == null ? View.VISIBLE : View.GONE);
    }

    // ───── Адрес с буквами-двойниками («gооgle.com» с русскими «о»): полоса-предупреждение над страницей. ─────
    // ───── Адресная строка и так показывает такой адрес в виде xn--…, как его отдаёт WebView. ─────

    private void updateSpoofBar() {
        if (spoofBar == null) return;
        Homoglyph.Warning w = current == null ? null : Homoglyph.checkUrl(displayUrl(current));
        spoofBar.show(w != null && !spoofHidden.contains(w.host) ? w : null);
    }

    /** «Уйти»: назад, а если некуда — на стартовую страницу. */
    private void leaveSpoof() {
        if (current == null) return;
        if (current.pendingUrl == null && current.view.canGoBack()) current.view.goBack();
        else load(current, START_URL);
    }

    /** Со страницы отказа Google — сайт, куда шли; иначе — открытая страница. */
    private void openElsewhere(Tab t) {
        if (t == null) return;
        String url = t.googleBlock && t.pendingUrl == null ? OtherBrowser.blockTarget(t.view) : displayUrl(t);
        OtherBrowser.open(this, url);
    }

    private void share(String url) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, url);
        if (current != null) send.putExtra(Intent.EXTRA_SUBJECT, current.title);
        startActivity(Intent.createChooser(send, "Поделиться ссылкой"));
    }

    // ───── Снимок страницы: видимая часть открытой страницы → «Изображения/Glassbrowser» ─────

    private boolean shotBusy;

    private void takeScreenshot() {
        Tab t = current;
        if (t == null || t.pendingUrl != null || shotBusy) return;
        WebView v = t.view;
        int w = v.getWidth(), h = v.getHeight();
        if (w <= 0 || h <= 0) { toast("Не удалось сделать снимок страницы"); return; }
        shotBusy = true;
        String title = t.title;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        int[] loc = new int[2];
        v.getLocationInWindow(loc);
        Rect area = new Rect(loc[0], loc[1], loc[0] + w, loc[1] + h);
        // PixelCopy берёт ровно то, что на экране; если не вышло — рисуем страницу сами
        PixelCopy.request(getWindow(), area, bmp, result -> {
            if (result != PixelCopy.SUCCESS) {
                try {
                    v.draw(new Canvas(bmp));
                } catch (RuntimeException e) {
                    shotBusy = false;
                    toast("Не удалось сделать снимок страницы");
                    return;
                }
            }
            saveScreenshot(bmp, title);
        }, idleHandler);
    }

    private void saveScreenshot(Bitmap bmp, String title) {
        String stamp = new SimpleDateFormat("yyyy-MM-dd HH-mm-ss", Locale.US).format(new Date());
        String clean = title == null ? "" : title.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").replaceAll("\\s+", " ").trim();
        if (clean.length() > 60) clean = clean.substring(0, 59).trim() + "…";
        String name = "Снимок " + stamp + (clean.isEmpty() ? "" : " — " + clean) + ".png";
        ContentResolver resolver = getContentResolver();
        new Thread(() -> {
            Uri uri = null;
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                cv.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                cv.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Glassbrowser");
                cv.put(MediaStore.Images.Media.IS_PENDING, 1);
                uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new IllegalStateException("no uri");
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null || !bmp.compress(Bitmap.CompressFormat.PNG, 100, out))
                        throw new IllegalStateException("write failed");
                }
                cv.clear();
                cv.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(uri, cv, null, null);
                Uri saved = uri;
                runOnUiThread(() -> { shotBusy = false; showScreenshot(bmp, saved); });
            } catch (Exception e) {
                if (uri != null) {
                    try { resolver.delete(uri, null, null); } catch (Exception ignored) { }
                }
                runOnUiThread(() -> { shotBusy = false; toast("Не удалось сохранить снимок страницы"); });
            }
        }).start();
    }

    private void showScreenshot(Bitmap bmp, Uri uri) {
        if (isFinishing() || isDestroyed()) return;
        ImageView preview = new ImageView(this);
        preview.setImageBitmap(bmp);
        preview.setAdjustViewBounds(true);
        preview.setScaleType(ImageView.ScaleType.FIT_CENTER);
        preview.setMaxHeight(Math.round(getResources().getDisplayMetrics().heightPixels * 0.45f));
        int pad = dp(20);
        preview.setPadding(pad, dp(8), pad, 0);
        new AlertDialog.Builder(this)
                .setTitle("Снимок сохранён")
                .setMessage("Он в галерее, в папке «Изображения/Glassbrowser».")
                .setView(preview)
                .setPositiveButton("Готово", null)
                .setNeutralButton("Поделиться", (d, which) -> {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("image/png");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(send, "Поделиться снимком"));
                    } catch (ActivityNotFoundException e) {
                        toast("Нет приложения, чтобы поделиться снимком");
                    }
                })
                .show();
    }

    // ───── Производительный режим: без дождя, размытия и анимаций, фоновые вкладки на паузе ─────

    private static final long UNLOAD_AFTER_MS = 10 * 60 * 1000L;
    private final android.os.Handler idleHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable idleCheck = new Runnable() {
        @Override public void run() {
            unloadIdleTabs();
            idleHandler.postDelayed(this, 60 * 1000L);
        }
    };

    // ───── Инкогнито ─────

    private void newIncognitoTab() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            toast("Обновите «Android System WebView» в Play Маркете, чтобы вкладки инкогнито не делили cookie с обычными");
        }
        hideTabs();
        newTab(START_URL + "#incognito", true, true);
    }

    /** Стирает cookie, кэш и данные сайтов, открытых в инкогнито. */
    private void deleteIncognitoProfile() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return;
        try {
            ProfileStore.getInstance().deleteProfile(INCOGNITO_PROFILE);
        } catch (Exception ignored) {   // профиль ещё используется или его нет
        }
    }

    // ───────────────────────────── Профили ─────────────────────────────

    /** Cookie открытого профиля (или инкогнито). */
    private CookieManager cookies(boolean incognito) {
        if (incognito && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE))
            return ProfileStore.getInstance().getOrCreateProfile(INCOGNITO_PROFILE).getCookieManager();
        if (!incognito && webProfile != null)
            return ProfileStore.getInstance().getOrCreateProfile(webProfile).getCookieManager();
        return CookieManager.getInstance();
    }

    /** Круглый значок профиля с первой буквой имени. */
    private TextView profileAvatar(Profiles.Profile p, int sizeDp) {
        TextView av = new TextView(this);
        av.setText(p.initial());
        av.setTextColor(0xFFFFFFFF);
        av.setTextSize(sizeDp * 0.42f);
        av.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        av.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        bg.setColor(p.color);
        av.setBackground(bg);
        av.setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)));
        return av;
    }

    // ───── Выбор профиля при запуске: карточки профилей во весь экран ─────

    private void showStartPicker() {
        List<Profiles.Profile> list = Profiles.list(this);
        String last = Profiles.current(this);
        int text = themeColor(R.attr.gbText), muted = themeColor(R.attr.gbMuted), accent = themeColor(R.attr.gbAccent);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setPadding(dp(20), dp(48), dp(20), dp(32));

        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        page.addView(logo, new LinearLayout.LayoutParams(dp(56), dp(56)));
        TextView title = new TextView(this);
        title.setText("Кто пользуется Glassbrowser?");
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(text);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(14), 0, dp(6));
        page.addView(title);
        TextView lead = new TextView(this);
        lead.setText("У каждого профиля свои входы на сайты, закладки, история и вкладки.");
        lead.setTextColor(muted);
        lead.setGravity(Gravity.CENTER);
        lead.setPadding(0, 0, 0, dp(22));
        page.addView(lead);

        // Карточки по 2–4 в ряд, в зависимости от ширины экрана
        int widthDp = getResources().getConfiguration().screenWidthDp;
        int cols = Math.max(2, Math.min(4, (widthDp - 40) / 150));
        android.widget.GridLayout grid = new android.widget.GridLayout(this);
        grid.setColumnCount(cols);
        View focus = null;
        for (Profiles.Profile p : list) {
            boolean isLast = p.id.equals(last);
            View card = pickerCard(profileAvatar(p, 64), p.name, isLast ? "Последний" : "", isLast, text, muted, accent);
            card.setContentDescription("Открыть профиль " + p.name);
            card.setOnClickListener(v -> pickStartProfile(p.id));
            if (isLast) focus = card;
            grid.addView(card, pickerCell());
        }
        if (list.size() < Profiles.MAX) {
            TextView plus = new TextView(this);
            plus.setText("+");
            plus.setTextSize(30);
            plus.setTextColor(accent);
            plus.setGravity(Gravity.CENTER);
            GradientDrawable pb = new GradientDrawable();
            pb.setShape(GradientDrawable.OVAL);
            pb.setColor((accent & 0x00FFFFFF) | 0x22000000);
            plus.setBackground(pb);
            plus.setLayoutParams(new LinearLayout.LayoutParams(dp(64), dp(64)));
            View add = pickerCard(plus, "Добавить", "Новый профиль", false, text, muted, accent);
            add.setContentDescription("Добавить профиль");
            add.setOnClickListener(v -> editProfile(null));
            grid.addView(add, pickerCell());
        }
        page.addView(grid);

        android.widget.CheckBox show = new android.widget.CheckBox(this);
        show.setText("Показывать при запуске");
        show.setTextColor(text);
        show.setButtonTintList(ColorStateList.valueOf(accent));
        show.setChecked(Profiles.pickerOn(this));
        show.setOnCheckedChangeListener((v, on) -> Profiles.setPickerOn(this, on));
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.topMargin = dp(20);
        page.addView(show, clp);
        TextView note = new TextView(this);
        note.setText("Без этого окна браузер открывается в последнем профиле. Включить снова можно в меню «Профиль».");
        note.setTextSize(12);
        note.setTextColor(muted);
        note.setGravity(Gravity.CENTER);
        note.setPadding(0, dp(6), 0, 0);
        page.addView(note);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(themeColor(R.attr.gbBar));
        FrameLayout center = new FrameLayout(this);
        center.addView(page, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        scroll.addView(center);
        setContentView(scroll);
        if (focus != null) focus.requestFocus();
    }

    private android.widget.GridLayout.LayoutParams pickerCell() {
        android.widget.GridLayout.LayoutParams lp = new android.widget.GridLayout.LayoutParams(
                android.widget.GridLayout.spec(android.widget.GridLayout.UNDEFINED),        // строка
                android.widget.GridLayout.spec(android.widget.GridLayout.UNDEFINED, 1f));   // столбец: делит ширину поровну
        lp.width = 0;
        lp.setMargins(dp(6), dp(6), dp(6), dp(6));
        return lp;
    }

    private View pickerCard(View avatar, String name, String sub, boolean highlight, int text, int muted, int accent) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(8), dp(16), dp(8), dp(12));
        card.setFocusable(true);
        card.setClickable(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(14));
        bg.setColor((text & 0x00FFFFFF) | 0x0A000000);
        bg.setStroke(dp(highlight ? 2 : 1), highlight ? accent : (muted & 0x00FFFFFF) | 0x55000000);
        card.setBackground(new android.graphics.drawable.RippleDrawable(
                ColorStateList.valueOf((accent & 0x00FFFFFF) | 0x33000000), bg, null));
        card.addView(avatar);
        TextView n = new TextView(this);
        n.setText(name);
        n.setTextSize(15);
        n.setTypeface(Typeface.DEFAULT_BOLD);
        n.setTextColor(text);
        n.setSingleLine(true);
        n.setEllipsize(TextUtils.TruncateAt.END);
        n.setGravity(Gravity.CENTER);
        n.setPadding(0, dp(10), 0, dp(2));
        card.addView(n, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView s = new TextView(this);
        s.setText(sub);
        s.setTextSize(12);
        s.setTextColor(highlight ? accent : muted);
        s.setGravity(Gravity.CENTER);
        s.setSingleLine(true);
        card.addView(s, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return card;
    }

    /** Выбрали профиль при запуске: окно пересоздаётся уже в нём (вкладки ещё не открывались, сохранять нечего). */
    private void pickStartProfile(String id) {
        if (Profiles.find(Profiles.list(this), id) == null) return;
        Profiles.setCurrent(this, id);
        recreate();   // picking остаётся true до пересоздания, чтобы onPause не стёр вкладки профиля
    }

    private void showProfiles() {
        if (!Profiles.supported()) {
            new AlertDialog.Builder(this).setTitle("Профили")
                    .setMessage("Чтобы у каждого были свои входы на сайты, закладки и история, обновите "
                            + "«Android System WebView» в Play Маркете и откройте браузер снова.")
                    .setPositiveButton("OK", null).show();
            return;
        }
        List<Profiles.Profile> list = Profiles.list(this);
        String currentId = Profiles.current(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(8), dp(4), dp(8), dp(4));
        TextView note = new TextView(this);
        note.setText("У каждого профиля свои входы на сайты, закладки, история, вкладки и панель инструментов. Нажмите на профиль, чтобы открыть его.");
        note.setTextColor(getColor(R.color.muted));
        note.setPadding(dp(16), dp(4), dp(16), dp(8));
        box.addView(note);
        final AlertDialog[] dialog = new AlertDialog[1];
        for (Profiles.Profile p : list) {
            boolean isCurrent = p.id.equals(currentId);
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(16), dp(10), dp(4), dp(10));
            row.setBackgroundResource(R.drawable.round_ripple);
            row.addView(profileAvatar(p, 36));
            LinearLayout texts = new LinearLayout(this);
            texts.setOrientation(LinearLayout.VERTICAL);
            texts.setPadding(dp(14), 0, dp(8), 0);
            TextView name = new TextView(this);
            name.setText(p.name);
            name.setTextSize(16);
            name.setTextColor(getColor(R.color.text));
            name.setSingleLine(true);
            name.setEllipsize(android.text.TextUtils.TruncateAt.END);
            TextView sub = new TextView(this);
            sub.setText(isCurrent ? "Открыт сейчас" : Profiles.DEFAULT.equals(p.id) ? "Основной профиль" : "Свои входы, закладки и история");
            sub.setTextSize(12);
            sub.setTextColor(isCurrent ? themeColor(R.attr.gbAccent) : getColor(R.color.muted));
            texts.addView(name);
            texts.addView(sub);
            row.addView(texts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            ImageButton more = new ImageButton(this);
            more.setImageResource(R.drawable.ic_menu);
            more.setBackgroundResource(R.drawable.round_ripple);
            more.setContentDescription("Изменить профиль");
            more.setOnClickListener(v -> profileActions(p, isCurrent, dialog[0]));
            row.addView(more, new LinearLayout.LayoutParams(dp(44), dp(44)));
            row.setOnClickListener(v -> {
                if (isCurrent) return;
                dialog[0].dismiss();
                switchProfile(p.id);
            });
            row.setOnLongClickListener(v -> { profileActions(p, isCurrent, dialog[0]); return true; });
            box.addView(row);
        }
        if (!picking) {
            android.widget.CheckBox show = new android.widget.CheckBox(this);
            show.setText("Показывать выбор профиля при запуске");
            show.setTextColor(getColor(R.color.text));
            show.setButtonTintList(ColorStateList.valueOf(themeColor(R.attr.gbAccent)));
            show.setChecked(Profiles.pickerOn(this));
            show.setPadding(dp(8), dp(8), dp(8), dp(8));
            show.setOnCheckedChangeListener((v, on) -> Profiles.setPickerOn(this, on));
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            slp.setMargins(dp(8), dp(8), dp(8), 0);
            box.addView(show, slp);
            TextView showNote = new TextView(this);
            showNote.setText("Окно с профилями появляется, когда профилей два и больше. Без него браузер открывается в последнем профиле.");
            showNote.setTextSize(12);
            showNote.setTextColor(getColor(R.color.muted));
            showNote.setPadding(dp(16), 0, dp(16), dp(8));
            box.addView(showNote);
        }
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle("Профили").setView(scroll)
                .setNegativeButton("Закрыть", null);
        if (list.size() < Profiles.MAX) b.setPositiveButton("Новый профиль", (d, w) -> editProfile(null));
        if (!picking) b.setNeutralButton("Импорт и экспорт", (d, w) -> showProfileTransfer());
        dialog[0] = b.show();
    }

    private void profileActions(Profiles.Profile p, boolean isCurrent, AlertDialog parent) {
        boolean canDelete = !isCurrent && !Profiles.DEFAULT.equals(p.id);
        String[] items = canDelete ? new String[]{"Имя и цвет", "Удалить профиль"} : new String[]{"Имя и цвет"};
        new AlertDialog.Builder(this).setTitle(p.name)
                .setItems(items, (d, which) -> {
                    if (parent != null) parent.dismiss();
                    if (which == 0) editProfile(p);
                    else confirmDeleteProfile(p);
                })
                .show();
        if (!canDelete && !Profiles.DEFAULT.equals(p.id) && isCurrent)
            toast("Открытый профиль удалить нельзя: сначала откройте другой");
    }

    /** Новый профиль (p == null) или изменение имени и цвета. */
    private void editProfile(Profiles.Profile p) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(8), dp(20), 0);
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setHint("Имя, например: Арлан");
        input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(30)});
        if (p != null) { input.setText(p.name); input.setSelectAllOnFocus(true); }
        box.addView(input);
        final int[] color = {p != null ? p.color : firstFreeProfileColor()};
        LinearLayout colors = new LinearLayout(this);
        colors.setOrientation(LinearLayout.HORIZONTAL);
        colors.setPadding(0, dp(12), 0, dp(4));
        Runnable[] paint = new Runnable[1];
        paint[0] = () -> {
            colors.removeAllViews();
            for (int i = 0; i < Profiles.COLORS.length; i++) {
                int c = Profiles.COLORS[i];
                View dot = new View(this);
                android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
                bg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
                bg.setColor(c);
                if (c == color[0]) bg.setStroke(dp(3), themeColor(R.attr.gbBar));
                dot.setBackground(bg);
                dot.setContentDescription(Profiles.COLOR_NAMES[i] + (c == color[0] ? ", выбран" : ""));
                dot.setOnClickListener(v -> { color[0] = c; paint[0].run(); });
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(28), dp(28));
                lp.setMarginEnd(dp(6));
                if (c == color[0]) {
                    FrameLayout ring = new FrameLayout(this);
                    android.graphics.drawable.GradientDrawable rb = new android.graphics.drawable.GradientDrawable();
                    rb.setShape(android.graphics.drawable.GradientDrawable.OVAL);
                    rb.setColor(c);
                    ring.setBackground(rb);
                    ring.setPadding(dp(2), dp(2), dp(2), dp(2));
                    ring.addView(dot, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                    colors.addView(ring, lp);
                } else colors.addView(dot, lp);
            }
        };
        paint[0].run();
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.addView(colors);
        box.addView(hs);
        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle(p == null ? "Новый профиль" : "Имя и цвет")
                .setView(box)
                .setNegativeButton("Отмена", null);
        if (p == null) {
            b.setPositiveButton("Создать и открыть", null);
            b.setNeutralButton("Только создать", null);
        } else b.setPositiveButton("Сохранить", null);
        AlertDialog d = b.show();
        View.OnClickListener done = v -> {
            String name = Profiles.clean(input.getText().toString());
            if (name.isEmpty()) { input.setError("Введите имя"); return; }
            d.dismiss();
            if (p != null) {
                Profiles.update(this, p.id, name, color[0]);
                toast("Профиль сохранён");
                return;
            }
            String id = Profiles.add(this, name, color[0]);
            if (id == null) { toast("Больше профилей добавить нельзя"); return; }
            if (v == d.getButton(AlertDialog.BUTTON_POSITIVE)) switchProfile(id);
            else {
                toast("Профиль «" + name + "» создан");
                if (picking) showStartPicker();
            }
        };
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(done);
        if (p == null) d.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(done);
    }

    private int firstFreeProfileColor() {
        List<Profiles.Profile> list = Profiles.list(this);
        for (int c : Profiles.COLORS) {
            boolean used = false;
            for (Profiles.Profile p : list) used |= p.color == c;
            if (!used) return c;
        }
        return Profiles.COLORS[0];
    }

    private void confirmDeleteProfile(Profiles.Profile p) {
        new AlertDialog.Builder(this)
                .setTitle("Удалить профиль «" + p.name + "»?")
                .setMessage("Входы на сайты, закладки, история и вкладки этого профиля будут стёрты. Отменить это нельзя.")
                .setPositiveButton("Удалить", (d, w) -> {
                    if (Profiles.delete(this, p.id)) toast("Профиль «" + p.name + "» удалён");
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    // ───── Импорт и экспорт профилей ─────

    /** Готовый файл, пока пользователь выбирает, куда его сохранить. */
    private String exportText;

    private void showProfileTransfer() {
        new AlertDialog.Builder(this).setTitle("Импорт и экспорт")
                .setItems(new String[]{"Экспорт профилей в файл", "Импорт профилей из файла"}, (d, which) -> {
                    if (which == 0) showExportProfiles();
                    else pickImportFile();
                })
                .setNegativeButton("Закрыть", null)
                .show();
    }

    private void showExportProfiles() {
        List<Profiles.Profile> list = Profiles.list(this);
        String currentId = Profiles.current(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(4), dp(16), dp(4));
        List<CheckBox> checks = new ArrayList<>();
        for (Profiles.Profile p : list) {
            CheckBox c = transferCheck(p.name, p.id.equals(currentId));
            checks.add(c);
            box.addView(c);
        }
        View line = new View(this);
        line.setBackgroundColor((getColor(R.color.muted) & 0x00FFFFFF) | 0x55000000);
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        llp.setMargins(dp(8), dp(8), dp(8), dp(8));
        box.addView(line, llp);
        CheckBox history = transferCheck("Добавить историю", false);
        box.addView(history);
        TextView note = new TextView(this);
        note.setText("Сохранятся имя, цвет, закладки и панель инструментов. Входы на сайты, пароли и вкладки не сохраняются. "
                + "Файл не зашифрован: его сможет прочитать любой, у кого он окажется.");
        note.setTextSize(12);
        note.setTextColor(getColor(R.color.muted));
        note.setPadding(dp(8), dp(8), dp(8), dp(8));
        box.addView(note);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        AlertDialog d = new AlertDialog.Builder(this).setTitle("Какие профили сохранить?").setView(scroll)
                .setPositiveButton("Сохранить", null)
                .setNegativeButton("Отмена", null)
                .show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            List<Profiles.Profile> chosen = new ArrayList<>();
            for (int i = 0; i < list.size(); i++) if (checks.get(i).isChecked()) chosen.add(list.get(i));
            if (chosen.isEmpty()) { toast("Выберите хотя бы один профиль"); return; }
            d.dismiss();
            saveState();   // последние закладки и история открытого профиля
            try {
                exportText = ProfileBackup.export(this, chosen, history.isChecked());
                String day = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new Date());
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, "Glassbrowser-profiles-" + day + ".json"), EXPORT_PROFILES_REQUEST);
            } catch (org.json.JSONException e) {
                exportText = null;
                toast("Не удалось сохранить профили");
            } catch (ActivityNotFoundException e) {
                exportText = null;
                toast("Не найдено приложение для выбора файлов");
            }
        });
    }

    private CheckBox transferCheck(String label, boolean checked) {
        CheckBox c = new CheckBox(this);
        c.setText(label);
        c.setTextColor(getColor(R.color.text));
        c.setButtonTintList(ColorStateList.valueOf(themeColor(R.attr.gbAccent)));
        c.setChecked(checked);
        c.setPadding(dp(8), dp(8), dp(8), dp(8));
        return c;
    }

    private void writeProfiles(Uri uri) {
        try {
            if (exportText == null) throw new java.io.IOException("no data");   // Android закрыл браузер, пока выбирали папку
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new java.io.IOException("no stream");
                out.write(exportText.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            toast("Профили сохранены в файл");
        } catch (Exception e) {
            try {
                android.provider.DocumentsContract.deleteDocument(getContentResolver(), uri);   // не оставляем пустой файл
            } catch (Exception ignored) { }
            toast("Не удалось сохранить профили. Попробуйте ещё раз");
        }
    }

    private void pickImportFile() {
        try {
            // тип любой: многие приложения отдают .json как обычный файл
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), IMPORT_PROFILES_REQUEST);
        } catch (ActivityNotFoundException e) {
            toast("Не найдено приложение для выбора файлов");
        }
    }

    private void readProfiles(Uri uri) {
        List<JSONObject> found;
        try (java.io.InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) throw new java.io.IOException("no stream");
            found = ProfileBackup.parse(ProfileBackup.read(in));
        } catch (Exception e) {
            new AlertDialog.Builder(this).setTitle("Не удалось открыть файл")
                    .setMessage("Нужен файл .json, который сохранил Glassbrowser через «Экспорт профилей».")
                    .setPositiveButton("OK", null).show();
            return;
        }
        int free = Profiles.MAX - Profiles.list(this).size();
        if (free <= 0) { toast("Больше профилей добавить нельзя"); return; }
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(4), dp(16), dp(4));
        List<CheckBox> checks = new ArrayList<>();
        for (int i = 0; i < found.size() && i < 100; i++) {
            JSONObject p = found.get(i);
            CheckBox c = transferCheck(p.optString("name") + " · закладок: " + p.optJSONArray("bookmarks").length()
                    + ", история: " + p.optJSONArray("history").length(), i < free);
            checks.add(c);
            box.addView(c);
        }
        TextView note = new TextView(this);
        note.setText("Профили добавятся как новые, ваши останутся без изменений. На сайты нужно будет войти заново.");
        note.setTextSize(12);
        note.setTextColor(getColor(R.color.muted));
        note.setPadding(dp(8), dp(8), dp(8), dp(8));
        box.addView(note);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        AlertDialog d = new AlertDialog.Builder(this).setTitle("Какие профили добавить?").setView(scroll)
                .setPositiveButton("Добавить", null)
                .setNegativeButton("Отмена", null)
                .show();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            int count = 0;
            for (CheckBox c : checks) if (c.isChecked()) count++;
            if (count == 0) { toast("Выберите хотя бы один профиль"); return; }
            if (count > free) { toast("Можно добавить ещё профилей: " + free); return; }
            d.dismiss();
            int added = 0;
            for (int i = 0; i < checks.size(); i++)
                if (checks.get(i).isChecked() && ProfileBackup.create(this, found.get(i)) != null) added++;
            toast("Добавлено профилей: " + added);
            showProfiles();
        });
    }

    /** Открывает другой профиль: сохраняет вкладки этого и пересоздаёт окно. */
    private void switchProfile(String id) {
        if (picking) { pickStartProfile(id); return; }
        boolean incog = false;
        for (Tab t : tabs) incog |= t.incognito;
        Runnable go = () -> {
            saveState();
            switchingProfile = true;
            Profiles.setCurrent(this, id);
            Profiles.Profile p = Profiles.find(Profiles.list(this), id);
            if (p != null) toast("Профиль: " + p.name);
            recreate();
        };
        if (!incog) { go.run(); return; }
        new AlertDialog.Builder(this)
                .setTitle("Закрыть вкладки инкогнито?")
                .setMessage("При переходе в другой профиль вкладки инкогнито закроются.")
                .setPositiveButton("Перейти", (d, w) -> go.run())
                .setNegativeButton("Отмена", null)
                .show();
    }

    // ───────────────────────────── Панель инструментов ─────────────────────────────

    private static final String[] TOOLBAR_BOTTOM = {"back", "forward", "home", "tabs"};
    private static final String[] TOOLBAR_TOP = {"reader", "translate", "split", "reload"};

    private static String toolbarLabel(String id) {
        switch (id) {
            case "back": return "Назад";
            case "forward": return "Вперёд";
            case "home": return "Начальная страница";
            case "tabs": return "Вкладки";
            case "reader": return "Режим чтения";
            case "translate": return "Перевод";
            case "split": return "Параллельный просмотр";
            case "reload": return "Обновить";
            default: return id;
        }
    }

    private View toolbarView(String id) {
        switch (id) {
            case "back": return backBtn;
            case "forward": return forwardBtn;
            case "home": return findViewById(R.id.home);
            case "tabs": return findViewById(R.id.tabsButton);
            case "split": return splitBtn;
            case "reload": return reloadBtn;
            default: return null;
        }
    }

    /** Порядок кнопок нижней панели (меню всегда последнее) и скрытые кнопки — свои у каждого профиля. */
    private List<String> toolbarOrder() {
        List<String> order = new ArrayList<>();
        java.util.List<String> known = java.util.Arrays.asList(TOOLBAR_BOTTOM);
        try {
            JSONArray a = new JSONObject(store.toolbar(this)).optJSONArray("order");
            for (int i = 0; a != null && i < a.length(); i++) {
                String id = a.optString(i);
                if (known.contains(id) && !order.contains(id)) order.add(id);
            }
        } catch (org.json.JSONException ignored) { }
        for (String id : TOOLBAR_BOTTOM) if (!order.contains(id)) order.add(id);
        return order;
    }

    private void loadToolbarHidden() {
        toolbarHidden.clear();
        try {
            JSONArray a = new JSONObject(store.toolbar(this)).optJSONArray("hidden");
            for (int i = 0; a != null && i < a.length(); i++) toolbarHidden.add(a.optString(i));
        } catch (org.json.JSONException ignored) { }
        toolbarHidden.remove("menu");
    }

    private void saveToolbar(List<String> order) {
        try {
            store.setToolbar(this, new JSONObject().put("order", new JSONArray(order))
                    .put("hidden", new JSONArray(new ArrayList<>(toolbarHidden))).toString());
        } catch (org.json.JSONException ignored) { }
        applyToolbar();
    }

    private void applyToolbar() {
        loadToolbarHidden();
        LinearLayout bar = findViewById(R.id.bottomBar);
        View menu = findViewById(R.id.menu);
        for (String id : toolbarOrder()) {
            View v = toolbarView(id);
            if (v == null) continue;
            bar.removeView(v);
            bar.addView(v, bar.indexOfChild(menu));
            v.setVisibility(toolbarHidden.contains(id) ? View.GONE : View.VISIBLE);
        }
        for (String id : new String[]{"split", "reload"}) {
            View v = toolbarView(id);
            if (v != null) v.setVisibility(toolbarHidden.contains(id) ? View.GONE : View.VISIBLE);
        }
        if (current != null) { updateReaderButton(); updateTranslateButton(); }
    }

    private void showToolbarSettings() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(8), dp(4), dp(8), dp(4));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        Runnable[] render = new Runnable[1];
        render[0] = () -> {
            box.removeAllViews();
            String who = Profiles.supported() && Profiles.list(this).size() > 1 ? " Только для профиля «" + Profiles.currentProfile(this).name + "»." : "";
            box.addView(sectionLabel("Нижняя панель: какие кнопки видны и в каком порядке. Меню всегда справа." + who));
            List<String> order = toolbarOrder();
            for (int i = 0; i < order.size(); i++) {
                final int idx = i;
                String id = order.get(i);
                LinearLayout row = toolbarRow(id);
                for (int dir : new int[]{-1, 1}) {
                    Button mv = new Button(this, null, android.R.attr.borderlessButtonStyle);
                    mv.setText(dir < 0 ? "←" : "→");
                    mv.setContentDescription(dir < 0 ? "Левее" : "Правее");
                    mv.setEnabled(idx + dir >= 0 && idx + dir < order.size());
                    mv.setMinWidth(0);
                    mv.setMinimumWidth(0);
                    mv.setOnClickListener(v -> {
                        List<String> o = toolbarOrder();
                        o.add(idx + dir, o.remove(idx));
                        saveToolbar(o);
                        render[0].run();
                    });
                    row.addView(mv, new LinearLayout.LayoutParams(dp(44), dp(44)));
                }
                box.addView(row);
            }
            box.addView(sectionLabel("Рядом с адресной строкой"));
            for (String id : TOOLBAR_TOP) box.addView(toolbarRow(id));
        };
        render[0].run();
        new AlertDialog.Builder(this).setTitle("Панель инструментов").setView(scroll)
                .setPositiveButton("Готово", null)
                .setNeutralButton("Как было", (d, w) -> {
                    toolbarHidden.clear();
                    saveToolbar(new ArrayList<>(java.util.Arrays.asList(TOOLBAR_BOTTOM)));
                    toast("Панель инструментов как была");
                })
                .show();
    }

    private TextView sectionLabel(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(getColor(R.color.muted));
        t.setPadding(dp(16), dp(12), dp(16), dp(4));
        return t;
    }

    private LinearLayout toolbarRow(String id) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(8), 0, dp(4), 0);
        CheckBox cb = new CheckBox(this);
        cb.setText(toolbarLabel(id));
        cb.setTextSize(15);
        cb.setChecked(!toolbarHidden.contains(id));
        cb.setOnCheckedChangeListener((v, on) -> {
            if (on) toolbarHidden.remove(id); else toolbarHidden.add(id);
            saveToolbar(toolbarOrder());
        });
        row.addView(cb, new LinearLayout.LayoutParams(0, dp(48), 1));
        return row;
    }

    // ───── Блокировка рекламы ─────

    private static String hostOf(String url) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return null;
        String h = Uri.parse(url).getHost();
        if (h == null) return null;
        return h.startsWith("www.") ? h.substring(4) : h;
    }

    private void toggleAdblock() {
        adblockOn = !adblockOn;
        store.setAdblock(adblockOn);
        if (current != null && current.pendingUrl == null) current.view.reload();
        toast(adblockOn ? "Блокировка рекламы включена" : "Блокировка рекламы выключена");
    }

    // ───── Тёмные сайты: светлые страницы становятся тёмными (уже тёмные не трогаем) ─────

    private void applyDarkPage(Tab tab, boolean recheck) {
        String u = tab.view.getUrl();
        if (darkScript.isEmpty() || u == null || !(u.startsWith("http://") || u.startsWith("https://"))) return;
        boolean on = store.darkPages() && !store.darkOff().contains(hostOf(u));
        if (!on && !tab.darkApplied) return;
        tab.view.evaluateJavascript(darkScript + "\n;window.__gbDark(" + on + "," + recheck + ");",
                v -> tab.darkApplied = "\"on\"".equals(v));
    }

    private void toggleDarkPages() {
        store.setDarkPages(!store.darkPages());
        for (Tab t : tabs) if (t.pendingUrl == null) applyDarkPage(t, false);
        toast(store.darkPages() ? "Тёмные сайты включены" : "Тёмные сайты выключены");
    }

    private void toggleDarkForSite() {
        if (current == null || current.pageHost == null) return;
        java.util.Set<String> set = store.darkOff();
        String site = current.pageHost;
        boolean off = !set.contains(site);
        if (off) set.add(site); else set.remove(site);
        store.setDarkOff(set);
        for (Tab t : tabs) if (t.pendingUrl == null && site.equals(t.pageHost)) applyDarkPage(t, false);
        toast(off ? site + " не затемняется" : site + " затемняется");
    }

    private void toggleSiteAllowed() {
        if (current == null || current.pageHost == null) return;
        java.util.Set<String> set = new java.util.HashSet<>(adAllowed);
        String site = current.pageHost;
        boolean allow = !set.contains(site);
        if (allow) set.add(site); else set.remove(site);
        adAllowed = set;
        store.setAdAllowed(set);
        current.view.reload();
        toast(allow ? "Реклама на " + site + " разрешена" : "Реклама на " + site + " блокируется");
    }

    private void togglePerformance() {
        boolean on = !store.performance();
        store.setPerformance(on);
        for (Tab t : tabs) {
            if (t == current) continue;
            if (on) t.view.onPause(); else t.view.onResume();
        }
        // открытые начальные страницы перерисуются в новом режиме
        for (Tab t : tabs) if (t.pendingUrl == null && isStart(t.view.getUrl())) t.view.reload();
        toast(on ? "Производительный режим включён: без дождя и размытия, фоновые вкладки на паузе"
                 : "Производительный режим выключен");
    }

    /** Вкладки, которые не открывали больше 10 минут, выгружаются из памяти. */
    private void unloadIdleTabs() {
        if (!store.performance()) return;
        long now = System.currentTimeMillis();
        for (Tab t : tabs) {
            if (t == current || t.pendingUrl != null || t.progress < 100) continue;
            if (splitShown() && splitPartner(t) == current) continue;   // видна рядом с текущей
            if (now - t.lastActive < UNLOAD_AFTER_MS) continue;
            String url = t.view.getUrl();
            if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) continue;
            t.pendingUrl = url;
            t.view.loadUrl("about:blank");
        }
    }

    private void toggleDesktopMode() {
        boolean on = !store.desktopMode();
        store.setDesktopMode(on);
        for (Tab t : tabs) t.view.getSettings().setUserAgentString(userAgent(on));
        if (current != null && current.pendingUrl == null) current.view.reload();
        toast(on ? "Включена версия для ПК" : "Включена мобильная версия");
    }

    private void clearData() {
        new AlertDialog.Builder(this)
                .setTitle("Очистить данные браузера?")
                .setMessage("Будут удалены история, кэш, файлы cookie и настройки начальной страницы. "
                        + "На сайтах придётся войти заново. Закладки сохранятся.")
                .setPositiveButton("Очистить", (d, w) -> {
                    cookies(false).removeAllCookies(null);
                    if (webProfile != null) ProfileStore.getInstance().getOrCreateProfile(webProfile).getWebStorage().deleteAllData();
                    else WebStorage.getInstance().deleteAllData();
                    for (Tab t : tabs) { t.view.clearCache(true); t.view.clearHistory(); }
                    store.clearHistory();
                    toast("Данные очищены");
                })
                .setNegativeButton("Отмена", null).show();
    }

    private void showAbout() {
        String version = "";
        try {
            version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception ignored) {
        }
        boolean beta = version != null && version.endsWith("-beta");   // тестовая сборка «в разработке» (app/channel.txt)
        new AlertDialog.Builder(this)
                .setTitle("Glassbrowser " + (beta ? version.replace("-beta", "") + " — бета (в разработке)" : version))
                .setMessage((beta ? "Тестовая версия: в ней могут быть ошибки. Обычная версия придёт обновлением.\n\n" : "")
                        + "Made by Arlan and claude.ai\n\nМобильная версия Glassbrowser.\nДвижок: Android System WebView (Chromium).")
                .setPositiveButton("OK", null).show();
    }

    // ───────────────────────────── Поиск по странице ─────────────────────────────

    // ───────────────────────────── Режим чтения ─────────────────────────────
    // Текст статьи без рекламы и лишнего — поверх страницы. Статью находит Readability (Mozilla),
    // оформление — assets/reader/reader-view.js (тот же файл, что в версии для Windows).

    static final String READER_MSG = "__glassreader__";
    static final int[] READER_SIZES = {14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 32};
    private String readerableScript, readerOpenScript;

    private String readAsset(String name) {
        try (java.io.InputStream in = getAssets().open(name)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean isWeb(String url) {
        return url != null && (url.startsWith("http://") || url.startsWith("https://"));
    }

    /** Google Документ: текст редактор рисует сам, режим чтения берёт его из простого вида документа. */
    static final java.util.regex.Pattern GOOGLE_DOC =
            java.util.regex.Pattern.compile("^https://docs\\.google\\.com/document/(u/\\d+/)?d/[A-Za-z0-9_-]{20,}.*");

    private static boolean isGoogleDoc(String url) {
        return url != null && GOOGLE_DOC.matcher(url).matches();
    }

    static final java.util.regex.Pattern GOOGLE_DOC_PAGE =
            java.util.regex.Pattern.compile("^https://docs\\.google\\.com/document/(u/\\d+/)?d/[A-Za-z0-9_-]{20,}");

    /**
     * «Та же ли это страница» для режима чтения: адрес без части после #. У Google Документа — сам документ:
     * редактор сам дописывает в адрес вкладку документа (?tab=…), это не новая страница.
     */
    private static String readerPageOf(String url) {
        if (url == null) return null;
        java.util.regex.Matcher m = GOOGLE_DOC_PAGE.matcher(url);
        return m.lookingAt() ? m.group() : pageOf(url);
    }

    /** Адрес страницы без части после #. */
    private static String pageOf(String url) {
        if (url == null) return null;
        int hash = url.indexOf('#');
        return hash < 0 ? url : url.substring(0, hash);
    }

    private static boolean validReaderSize(int size) {
        for (int s : READER_SIZES) if (s == size) return true;
        return false;
    }

    private static String hex(int color) {
        return String.format("#%06x", color & 0xFFFFFF);
    }

    private String readerOptions() {
        return readerOptions(false);
    }

    private String readerOptions(boolean speakAfter) {
        int i = Math.max(0, java.util.Arrays.asList(PALETTE_IDS).indexOf(Store.palette(this)));
        int size = validReaderSize(store.readerSize()) ? store.readerSize() : 18;
        String font = "sans".equals(store.readerFont()) ? "sans" : "serif";
        String bg = store.readerBg();
        if (!java.util.Arrays.asList("auto", "light", "sepia", "dark").contains(bg)) bg = "auto";
        try {
            return new JSONObject()
                    .put("size", size).put("font", font).put("bg", bg)
                    .put("dark", isDark())
                    .put("accent", hex(PALETTE_ACCENT_LIGHT[i]))
                    .put("accentDark", hex(PALETTE_ACCENT_DARK[i]))
                    .put("mobile", true)
                    .put("speakAfter", speakAfter)
                    .toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** Похожа ли страница на статью — тогда рядом с адресной строкой появляется кнопка режима чтения. */
    private void checkReaderable(Tab tab) {
        if (tab.closed || tab.pendingUrl != null || !isWeb(tab.view.getUrl())) return;
        if (isGoogleDoc(tab.view.getUrl())) {
            tab.readerable = true;
            if (tab == current) updateReaderButton();
            return;
        }
        if (readerableScript == null) readerableScript = readAsset("reader/Readability-readerable.js");
        if (readerableScript.isEmpty()) return;
        final String page = pageOf(tab.view.getUrl());
        tab.view.evaluateJavascript("(function(){var module;" + readerableScript
                + "\n;return isProbablyReaderable(document,{minContentLength:140,minScore:20});})()", result -> {
            if (tab.closed || page == null || !page.equals(pageOf(tab.view.getUrl()))) return;
            tab.readerable = "true".equals(result);
            if (tab == current) updateReaderButton();
        });
    }

    private void toggleReader() {
        if (current == null) return;
        if (current.reader) closeReader(current);
        else openReader(current);
    }

    private void openReader(Tab tab) {
        openReader(tab, false);
    }

    private void openReader(Tab tab, boolean speakAfter) {
        if (tab.closed || tab.pendingUrl != null || tab.reader || !isWeb(tab.view.getUrl())) return;
        if (readerOpenScript == null) {
            String readability = readAsset("reader/Readability.js");
            String view = readAsset("reader/reader-view.js");
            readerOpenScript = readability.isEmpty() || view.isEmpty() ? "" : readability + "\n;\n" + view;
        }
        if (readerOpenScript.isEmpty()) { toast("Режим чтения недоступен"); return; }
        hideKeyboard();
        address.clearFocus();
        tab.view.evaluateJavascript("(function(){var module;" + readerOpenScript
                + "\n;return window.__glassReader.open(" + readerOptions(speakAfter) + ");})()", result -> {
            boolean ok = false;
            try { ok = result != null && new JSONObject(result).optBoolean("ok"); } catch (Exception ignored) { }
            if (tab.closed) return;
            tab.reader = ok;
            if (ok) tab.view.requestFocus();
            if (tab == current) updateReaderButton();
        });
    }

    private void closeReader(Tab tab) {
        if (!tab.reader) return;
        tab.reader = false;
        if (!tab.closed) tab.view.evaluateJavascript("window.__glassReader ? window.__glassReader.close() : false", null);
        if (tab == current) updateReaderButton();
    }

    /** Тема или размер поменялись — открытые статьи перекрашиваются сразу. */
    private void refreshReaders(Tab except) {
        String code = "window.__glassReader && window.__glassReader.apply(" + readerOptions() + ")";
        for (Tab t : tabs) if (t.reader && t != except && !t.closed) t.view.evaluateJavascript(code, null);
    }

    private void onReaderMessage(Tab tab, String json) {
        if (!tab.reader) return;
        try {
            JSONObject msg = new JSONObject(json);
            String type = msg.optString("type");
            if ("close".equals(type)) {
                tab.reader = false;
                if (tab == current) updateReaderButton();
            } else if ("speak".equals(type)) {
                // кнопка «Читать вслух» на панели режима чтения
                if (tab.speaking) tab.view.evaluateJavascript("window.__glassSpeak && window.__glassSpeak.toggle()", null);
                else startSpeak(tab);
            } else if ("prefs".equals(type)) {
                int size = msg.optInt("size", store.readerSize());
                if (!validReaderSize(size)) size = store.readerSize();
                String font = msg.optString("font");
                if (!"serif".equals(font) && !"sans".equals(font)) font = store.readerFont();
                String bg = msg.optString("bg");
                if (!java.util.Arrays.asList("auto", "light", "sepia", "dark").contains(bg)) bg = store.readerBg();
                store.setReader(size, font, bg);
                refreshReaders(tab);   // другие вкладки в режиме чтения получают те же настройки
            }
        } catch (Exception ignored) {
        }
    }

    // ───────────────────────────── Чтение вслух ─────────────────────────────
    // Говорит синтезатор речи телефона (TextToSpeech). Текст, подсветку абзаца и панель с паузой
    // и скоростью делает assets/reader/speak.js (тот же файл, что в версии для Windows): он присылает
    // через консоль «читай с куска N», а браузер забирает куски текста и сообщает, какой читается.
    // В режиме чтения читается статья, иначе — основной текст страницы.

    static final String SPEAK_MSG = "__glassspeak__";
    static final double[] SPEAK_RATES = {0.75, 1, 1.25, 1.5, 1.75, 2};
    private String speakScript;
    private TextToSpeech tts;
    private boolean ttsReady;
    private Runnable ttsPending;
    private Tab speakingTab;          // вкладка, чей текст сейчас звучит
    private int ttsSession = -1;      // какой запуск чтения на этой вкладке
    private int ttsLast = -1;         // номер последнего куска в очереди
    private String ttsLangWarned;

    private static boolean validRate(double r) {
        for (double x : SPEAK_RATES) if (Math.abs(x - r) < 1e-6) return true;
        return false;
    }

    private String speakOptions() {
        int i = Math.max(0, java.util.Arrays.asList(PALETTE_IDS).indexOf(Store.palette(this)));
        double rate = validRate(store.speakRate()) ? store.speakRate() : 1;
        try {
            return new JSONObject()
                    .put("engine", "native").put("rate", rate)
                    .put("dark", isDark())
                    .put("accent", hex(PALETTE_ACCENT_LIGHT[i]))
                    .put("accentDark", hex(PALETTE_ACCENT_DARK[i]))
                    .put("mobile", true)
                    .toString();
        } catch (Exception e) {
            return "{\"engine\":\"native\"}";
        }
    }

    private void toggleSpeak() {
        if (current == null) return;
        if (current.speaking) stopSpeak(current);
        else startSpeak(current);
    }

    private void startSpeak(Tab tab) {
        if (tab.closed || tab.pendingUrl != null || !isWeb(tab.view.getUrl())) return;
        if (speakScript == null) speakScript = readAsset("reader/speak.js");
        if (speakScript.isEmpty()) { toast("Чтение вслух недоступно"); return; }
        // Google Документ читается вслух из режима чтения: сначала открываем его, он сам попросит начать чтение
        if (isGoogleDoc(tab.view.getUrl()) && !tab.reader) { openReader(tab, true); return; }
        if (speakingTab != null && speakingTab != tab) stopSpeak(speakingTab);   // одновременно читается одна страница
        ensureTts(null);   // синтезатор запускается заранее, пока страница готовит текст
        tab.view.evaluateJavascript("(function(){" + speakScript
                + "\n;return window.__glassSpeak.start(" + speakOptions() + ");})()", result -> {
            if (result == null || !result.contains("\"ok\":true")) tab.speaking = false;
        });
    }

    private void stopSpeak(Tab tab) {
        if (!tab.closed) tab.view.evaluateJavascript("window.__glassSpeak ? window.__glassSpeak.stop() : false", null);
        speechGone(tab);
    }

    /** Текст вкладки больше не читается: страница ушла, вкладка закрыта или чтение остановлено. */
    private void speechGone(Tab tab) {
        tab.speaking = false;
        if (speakingTab == tab) {
            speakingTab = null;
            ttsSession = -1;
            if (tts != null) tts.stop();
        }
    }

    private void onSpeakMessage(Tab tab, String json) {
        try {
            JSONObject msg = new JSONObject(json);
            String type = msg.optString("type");
            if ("state".equals(type)) {
                String state = msg.optString("state");
                if ("stopped".equals(state)) speechGone(tab);
                else if ("playing".equals(state) || "paused".equals(state)) tab.speaking = true;
            } else if ("rate".equals(type)) {
                double rate = msg.optDouble("rate", 1);
                if (validRate(rate)) store.setSpeakRate((float) rate);
            } else if ("halt".equals(type)) {
                if (speakingTab == tab && tts != null) { ttsSession = -1; tts.stop(); }
            } else if ("speak".equals(type)) {
                int session = msg.optInt("session", -1);
                int from = msg.optInt("from", 0);
                double rate = msg.optDouble("rate", 1);
                String lang = msg.optString("lang", "");
                if (session < 0 || from < 0 || !validRate(rate)) return;
                if (!lang.matches("[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*")) lang = "ru-RU";
                final String language = lang;
                if (speakingTab != null && speakingTab != tab) stopSpeak(speakingTab);
                tab.speaking = true;
                speakingTab = tab;
                ttsSession = -1;
                if (tts != null && ttsReady) tts.stop();
                ensureTts(() -> fetchAndSpeak(tab, session, from, (float) rate, language));
            }
        } catch (Exception ignored) {
        }
    }

    private void ensureTts(Runnable then) {
        if (tts != null && ttsReady) { if (then != null) then.run(); return; }
        if (then != null) ttsPending = then;
        if (tts != null) return;   // ещё запускается
        tts = new TextToSpeech(getApplicationContext(), status -> runOnUiThread(() -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                if (tts != null) tts.shutdown();
                tts = null;
                ttsReady = false;
                ttsPending = null;
                toast("На телефоне не работает синтезатор речи. Его можно выбрать в настройках: «Синтез речи» или «Преобразование текста в речь».");
                Tab t = speakingTab;
                if (t != null) stopSpeak(t);
                return;
            }
            ttsReady = true;
            tts.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { speechEvent("start", id); }
                @Override public void onDone(String id) { speechEvent("done", id); }
                @Override @SuppressWarnings("deprecation") public void onError(String id) { speechEvent("error", id); }
                @Override public void onError(String id, int code) { speechEvent("error", id); }
            });
            Runnable r = ttsPending;
            ttsPending = null;
            if (r != null) r.run();
        }));
    }

    /** Забирает у страницы куски текста и ставит их в очередь синтезатора, начиная с куска from. */
    private void fetchAndSpeak(Tab tab, int session, int from, float rate, String lang) {
        if (tab.closed || speakingTab != tab) return;
        tab.view.evaluateJavascript("window.__glassSpeak ? window.__glassSpeak.chunks() : null", result -> {
            if (tab.closed || speakingTab != tab || tts == null || !ttsReady) return;
            try {
                JSONObject data = new JSONObject(result);
                if (data.optInt("session", -2) != session) return;
                JSONArray texts = data.getJSONArray("texts");
                if (from >= texts.length()) return;
                setTtsLanguage(lang);
                tts.setSpeechRate(rate);
                int max = Math.max(200, TextToSpeech.getMaxSpeechInputLength() - 1);
                int last = Math.min(texts.length(), 5000) - 1;
                ttsSession = session;
                ttsLast = last;
                for (int i = from; i <= last; i++) {
                    String text = texts.optString(i, "");
                    if (text.length() > max) text = text.substring(0, max);
                    tts.speak(text, i == from ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "gb" + session + "_" + i);
                }
            } catch (Exception e) {
                stopSpeak(tab);
            }
        });
    }

    private void setTtsLanguage(String lang) {
        Locale loc = Locale.forLanguageTag(lang);
        int res = tts.setLanguage(loc);
        if (res >= TextToSpeech.LANG_AVAILABLE) return;
        // Казахского голоса часто нет — тогда русский
        if ("kk".equals(loc.getLanguage()) && tts.setLanguage(new Locale("ru", "RU")) >= TextToSpeech.LANG_AVAILABLE) return;
        if (!loc.getLanguage().equals(ttsLangWarned)) {
            ttsLangWarned = loc.getLanguage();
            toast("В синтезаторе речи нет голоса для языка страницы — его можно скачать в настройках телефона («Синтез речи»)");
        }
    }

    /** Синтезатор начал или закончил кусок текста — сообщаем странице, чтобы подсветить абзац. */
    private void speechEvent(String event, String id) {
        if (id == null || !id.startsWith("gb")) return;
        int us = id.indexOf('_');
        int session, index;
        try {
            session = Integer.parseInt(id.substring(2, us));
            index = Integer.parseInt(id.substring(us + 1));
        } catch (Exception e) {
            return;
        }
        runOnUiThread(() -> {
            Tab tab = speakingTab;
            if (tab == null || tab.closed || session != ttsSession) return;
            String js;
            if ("start".equals(event)) js = "start";
            else if ("done".equals(event) && index >= ttsLast) js = "end";
            else if ("error".equals(event)) js = "error";
            else return;
            if (!"start".equals(js)) speechGone(tab);
            if ("error".equals(js)) toast("Синтезатор речи не смог прочитать текст");
            tab.view.evaluateJavascript("window.__glassSpeak && window.__glassSpeak.onNative('" + js + "'," + session + "," + index + ")", null);
        });
    }

    private void updateReaderButton() {
        if (readerBtn == null || current == null) return;
        boolean show = current.pendingUrl == null && (current.reader || current.readerable) && !toolbarHidden.contains("reader");
        readerBtn.setVisibility(show ? View.VISIBLE : View.GONE);
        readerBtn.setImageTintList(current.reader
                ? android.content.res.ColorStateList.valueOf(themeColor(R.attr.gbAccent)) : null);
        readerBtn.setContentDescription(current.reader ? "Выйти из режима чтения" : "Режим чтения");
    }

    private void openFind() {
        hideTabs();
        findBar.setVisibility(View.VISIBLE);
        findInput.requestFocus();
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        imm.showSoftInput(findInput, InputMethodManager.SHOW_IMPLICIT);
    }

    private void closeFind() {
        if (findBar.getVisibility() != View.VISIBLE) return;
        findBar.setVisibility(View.GONE);
        findInput.setText("");
        findCount.setText("");
        if (current != null) current.view.clearMatches();
        hideKeyboard();
    }

    // ───────────────────────────── Параллельный просмотр ─────────────────────────────
    // Две вкладки на одном экране. На телефоне в портрете — одна над другой, на планшете
    // и в альбомной ориентации — рядом. Текущая (для адресной строки и кнопок) — та,
    // которой коснулись последней; она обведена цветом акцента. Разделитель можно тянуть.

    private Tab splitA, splitB;          // верхняя/левая и нижняя/правая страницы
    private LinearLayout splitBox;
    private FrameLayout paneA, paneB;

    private Tab splitPartner(Tab t) {
        if (t == null || splitA == null || splitB == null) return null;
        Tab other = t == splitA ? splitB : t == splitB ? splitA : null;
        return other != null && tabs.contains(other) ? other : null;
    }

    private boolean splitShown() {
        return splitPartner(current) != null && customView == null;
    }

    /** Широкий экран (планшет или альбомная ориентация) — страницы рядом, иначе одна над другой. */
    private boolean splitSideBySide() {
        Configuration c = getResources().getConfiguration();
        return c.orientation == Configuration.ORIENTATION_LANDSCAPE || c.screenWidthDp >= 600;
    }

    private float splitRatio() {
        float r = getSharedPreferences("split", MODE_PRIVATE).getFloat("ratio", 0.5f);
        return Math.max(0.2f, Math.min(0.8f, r));
    }

    private static void detach(View v) {
        if (v.getParent() instanceof ViewGroup) ((ViewGroup) v.getParent()).removeView(v);
    }

    /** Показывает текущую вкладку — одну или вместе со второй страницей параллельного просмотра. */
    private void showPages() {
        if (current == null) return;
        if (splitBox != null) { paneA.removeAllViews(); paneB.removeAllViews(); }
        webContainer.removeAllViews();
        splitBox = null;
        paneA = paneB = null;
        if (!splitShown()) {
            detach(current.view);
            webContainer.addView(current.view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            return;
        }
        boolean side = splitSideBySide();
        float ratio = splitRatio();
        splitBox = new LinearLayout(this);
        splitBox.setOrientation(side ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        paneA = new FrameLayout(this);
        paneB = new FrameLayout(this);
        for (Tab t : new Tab[]{splitA, splitB}) {
            detach(t.view);
            (t == splitA ? paneA : paneB).addView(t.view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        splitBox.addView(paneA, paneParams(side, ratio));
        splitBox.addView(splitHandle(side), side
                ? new LinearLayout.LayoutParams(dp(14), ViewGroup.LayoutParams.MATCH_PARENT)
                : new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(14)));
        splitBox.addView(paneB, paneParams(side, 1f - ratio));
        webContainer.addView(splitBox, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        markActivePane();
    }

    private static LinearLayout.LayoutParams paneParams(boolean side, float weight) {
        return side ? new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, weight)
                    : new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, weight);
    }

    /** Текущая страница обведена тонкой рамкой цвета акцента. */
    private void markActivePane() {
        if (splitBox == null) return;
        for (FrameLayout pane : new FrameLayout[]{paneA, paneB}) {
            boolean active = (pane == paneA ? splitA : splitB) == current;
            GradientDrawable frame = new GradientDrawable();
            frame.setColor(0);
            frame.setStroke(dp(2), active ? themeColor(R.attr.gbAccent) : 0);
            pane.setForeground(frame);
        }
    }

    /** Полоса между страницами: её можно тянуть, двойное касание делает страницы равными. */
    @SuppressLint("ClickableViewAccessibility")
    private View splitHandle(boolean side) {
        FrameLayout handle = new FrameLayout(this);
        handle.setBackgroundColor(themeColor(R.attr.gbBar));
        handle.setContentDescription("Разделитель страниц");
        View grip = new View(this);
        GradientDrawable pill = new GradientDrawable();
        pill.setCornerRadius(dp(3));
        pill.setColor(withAlpha(themeColor(R.attr.gbMuted), 0x99));
        grip.setBackground(pill);
        handle.addView(grip, new FrameLayout.LayoutParams(side ? dp(4) : dp(44), side ? dp(44) : dp(4), Gravity.CENTER));
        final long[] lastUp = {0};
        handle.setOnTouchListener((v, e) -> {
            if (splitBox == null) return false;
            int[] at = new int[2];
            splitBox.getLocationOnScreen(at);
            float pos = side ? e.getRawX() - at[0] : e.getRawY() - at[1];
            float size = side ? splitBox.getWidth() : splitBox.getHeight();
            switch (e.getActionMasked()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    pill.setColor(themeColor(R.attr.gbAccent));
                    v.getParent().requestDisallowInterceptTouchEvent(true);
                    return true;
                case android.view.MotionEvent.ACTION_MOVE:
                    if (size > 0) setSplitWeights(side, Math.max(0.2f, Math.min(0.8f, pos / size)));
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                case android.view.MotionEvent.ACTION_CANCEL:
                    pill.setColor(withAlpha(themeColor(R.attr.gbMuted), 0x99));
                    long now = System.currentTimeMillis();
                    float r = now - lastUp[0] < 300 ? 0.5f
                            : ((LinearLayout.LayoutParams) paneA.getLayoutParams()).weight;
                    lastUp[0] = now;
                    setSplitWeights(side, r);
                    getSharedPreferences("split", MODE_PRIVATE).edit().putFloat("ratio", r).apply();
                    return true;
            }
            return false;
        });
        return handle;
    }

    private void setSplitWeights(boolean side, float ratio) {
        if (paneA == null) return;
        paneA.setLayoutParams(paneParams(side, ratio));
        paneB.setLayoutParams(paneParams(side, 1f - ratio));
    }

    /** Коснулись второй страницы: она становится текущей, раскладка не меняется. */
    private void focusPane(Tab tab) {
        closeFind();
        if (current != null) current.lastActive = System.currentTimeMillis();
        current = tab;
        tab.lastActive = System.currentTimeMillis();
        address.clearFocus();
        markActivePane();
        updateUi();
    }

    /** Открыть рядом с текущей: уже открытую вкладку или новую начальную страницу. */
    private void openSplit(Tab other) {
        if (current == null) return;
        Tab cur = current;
        if (other == null || other == cur) other = newTab(START_URL, false, cur.incognito);
        splitA = cur;
        splitB = other;
        selectTab(other);
    }

    private void closeSplit() {
        splitA = null;
        splitB = null;
        showPages();
        updateUi();
    }

    private void toggleSplit() {
        hideTabs();
        if (splitShown()) closeSplit();
        else pickForSplit();
    }

    /** Что открыть во второй половине: новую вкладку или одну из уже открытых. */
    private void pickForSplit() {
        if (current == null) return;
        List<Tab> others = new ArrayList<>();
        for (Tab t : tabs) if (t != current && !t.closed) others.add(t);
        if (others.isEmpty()) { openSplit(null); return; }
        List<String> names = new ArrayList<>();
        names.add("Новая вкладка");
        for (Tab t : others) {
            String host = Uri.parse(displayUrl(t)).getHost();
            String title = t.title == null || t.title.isEmpty() ? "Новая вкладка" : t.title;
            names.add(host == null || host.isEmpty() || host.equals(title) ? title : title + " · " + host.replaceFirst("^www\\.", ""));
        }
        new AlertDialog.Builder(this)
                .setTitle("Что открыть рядом?")
                .setItems(names.toArray(new String[0]), (d, which) -> {
                    if (current == null) return;
                    Tab pick = which == 0 ? null : others.get(which - 1);
                    openSplit(pick == null || pick.closed ? null : pick);
                })
                .setNegativeButton("Отмена", null)
                .show();
    }

    private void swapSplit() {
        if (!splitShown()) return;
        Tab a = splitA;
        splitA = splitB;
        splitB = a;
        getSharedPreferences("split", MODE_PRIVATE).edit().putFloat("ratio", 1f - splitRatio()).apply();
        showPages();
    }

    private void updateSplitButton() {
        if (splitBtn == null) return;
        boolean on = splitShown();
        splitBtn.setImageTintList(ColorStateList.valueOf(themeColor(on ? R.attr.gbAccent : R.attr.gbIcon)));
        splitBtn.setContentDescription(on ? "Закрыть параллельный просмотр" : "Параллельный просмотр");
    }

    // ───────────────────────────── Видео в маленьком окне ─────────────────────────────
    // «Картинка в картинке» Android: окно браузера сжимается в плавающее окошко поверх
    // других приложений. Чтобы в окошке было только видео, страница на это время
    // растягивает видео (или встроенный плеер) на весь экран и прячет остальное,
    // а адресная строка и панели убираются. Видео во весь экран уходит в окошко само,
    // если нажать «Домой».

    static final String PIP_ACTION = "kz.marzhan.browser.PIP_PLAY";
    private FrameLayout pipFrame;          // во время окошка здесь лежит только страница с видео
    private Tab pipTab;                    // вкладка, чьё видео в окошке
    private Tab pipLastTab;
    private boolean pipStyled;             // страница растянула видео на всё окно
    private boolean pipActive;
    private long pipEndedAt;
    private boolean pipVideo, pipPlaying;  // в окошке видео, которым можно управлять, и оно играет
    private int fsVideoW = 16, fsVideoH = 9;
    private BroadcastReceiver pipReceiver;

    // Найти видео (играющее или самое большое на экране) и растянуть его на всё окно
    private static final String PIP_SCRIPT = "(function(){"
            + "var g=window.__gbPip; if(g&&g.on) g.restore();"
            + "var vw=innerWidth,vh=innerHeight,best=null,bs=0;"
            + "function vis(el){var r=el.getBoundingClientRect();"
            + "return [Math.max(0,Math.min(r.right,vw)-Math.max(r.left,0)),Math.max(0,Math.min(r.bottom,vh)-Math.max(r.top,0)),r];}"
            + "var vs=document.querySelectorAll('video');"
            + "for(var i=0;i<vs.length;i++){var v=vs[i],a=vis(v),area=a[0]*a[1];"
            + "var playing=!v.paused&&!v.ended&&v.readyState>2,ready=v.readyState>0||!!(v.currentSrc||v.src);"
            + "if(!ready||(!playing&&area<2500))continue;"
            + "var sc=(playing?1e8:0)+area;if(sc>bs){bs=sc;best=v;}}"
            + "var ratio=null,video=null;"
            + "if(best){video=best;if(best.videoWidth&&best.videoHeight)ratio=[best.videoWidth,best.videoHeight];}"
            + "else{var fs=document.querySelectorAll('iframe');"
            + "for(var j=0;j<fs.length;j++){var b=vis(fs[j]),ar=b[0]*b[1];if(ar>bs&&ar>20000){bs=ar;best=fs[j];ratio=[Math.round(b[2].width),Math.round(b[2].height)];}}}"
            + "if(!best)return {none:true};"
            + "var root=document.documentElement,anc=[];"
            + "for(var p=best.parentElement;p&&p!==root;p=p.parentElement){var cs=getComputedStyle(p);"
            + "if(cs.transform!=='none'||cs.filter!=='none'||cs.perspective!=='none'||(cs.contain&&cs.contain!=='none')"
            + "||(cs.willChange||'').indexOf('transform')>=0||(cs.backdropFilter&&cs.backdropFilter!=='none')){p.classList.add('__gbpip-anc');anc.push(p);}}"
            + "best.classList.add('__gbpip-target');"
            + "var st=document.createElement('style');"
            + "st.textContent='html.__gbpip *{visibility:hidden!important}'"
            + "+'html.__gbpip .__gbpip-target,html.__gbpip .__gbpip-target *{visibility:visible!important}'"
            + "+'html.__gbpip,html.__gbpip body{background:#000!important;overflow:hidden!important}'"
            + "+'html.__gbpip .__gbpip-anc{transform:none!important;filter:none!important;perspective:none!important;contain:none!important;will-change:auto!important;backdrop-filter:none!important}'"
            + "+'html.__gbpip .__gbpip-target{position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;'"
            + "+'width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;'"
            + "+'margin:0!important;padding:0!important;border:0!important;transform:none!important;z-index:2147483647!important;'"
            + "+'background:#000!important;object-fit:contain!important;opacity:1!important}';"
            + "(document.head||root).appendChild(st);root.classList.add('__gbpip');"
            + "var sx=scrollX,sy=scrollY;"
            + "window.__gbPip={on:true,video:video,restore:function(){"
            + "root.classList.remove('__gbpip');best.classList.remove('__gbpip-target');"
            + "anc.forEach(function(x){x.classList.remove('__gbpip-anc');});st.remove();scrollTo(sx,sy);this.on=false;}};"
            + "return {ratio:ratio,video:!!video,playing:!!video&&!video.paused&&!video.ended};"
            + "})()";

    // Пауза или продолжение — кнопка в окошке
    private static final String PIP_TOGGLE_SCRIPT = "(function(){var g=window.__gbPip,v=g&&g.on?g.video:null;"
            + "if(!v){var f=document.fullscreenElement||document.webkitFullscreenElement;"
            + "if(f)v=f.tagName==='VIDEO'?f:f.querySelector('video');}"
            + "if(!v){var vs=document.querySelectorAll('video');for(var i=0;i<vs.length;i++)if(!vs[i].paused){v=vs[i];break;}if(!v)v=vs[0];}"
            + "if(!v)return 'none';if(v.paused)v.play();else v.pause();return v.paused?'paused':'playing';})()";

    // Размер видео, которое открыто во весь экран
    private static final String FS_RATIO_SCRIPT = "(function(){var f=document.fullscreenElement||document.webkitFullscreenElement;"
            + "var v=f&&(f.tagName==='VIDEO'?f:f.querySelector('video'));"
            + "if(!v){var vs=document.querySelectorAll('video');for(var i=0;i<vs.length;i++)if(!vs[i].paused){v=vs[i];break;}}"
            + "return v&&v.videoWidth&&v.videoHeight?[v.videoWidth,v.videoHeight]:null;})()";

    private boolean pipSupported() {
        return getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    /** Пункт меню «Видео в маленьком окне». */
    private void startPip() {
        if (!pipSupported()) { toast("Этот телефон не умеет показывать видео в маленьком окне"); return; }
        if (customView != null) { enterFullscreenPip(); return; }
        Tab t = current;
        if (t == null || t.pendingUrl != null || t.closed) return;
        t.view.evaluateJavascript(PIP_SCRIPT, value -> {
            JSONObject o = null;
            try { o = new JSONObject(value); } catch (Exception ignored) { }
            if (o == null || o.optBoolean("none")) {
                toast("На странице не нашлось видео. Запустите видео и попробуйте ещё раз");
                return;
            }
            if (t != current || t.closed) { t.view.evaluateJavascript("window.__gbPip && window.__gbPip.restore()", null); return; }
            JSONArray r = o.optJSONArray("ratio");
            int w = r != null ? r.optInt(0, 16) : 16, h = r != null ? r.optInt(1, 9) : 9;
            pipTab = t;
            pipLastTab = t;
            pipStyled = true;
            pipVideo = o.optBoolean("video");
            pipPlaying = o.optBoolean("playing");
            showPipFrame(t);
            if (!enterPip(w, h)) restorePip();
        });
    }

    /** Видео во весь экран (кнопка самого плеера) — в окошко уходит как есть. */
    private void enterFullscreenPip() {
        if (current == null || customView == null) return;
        pipTab = current;
        pipLastTab = current;
        pipStyled = false;
        pipVideo = true;
        pipPlaying = true;
        enterPip(fsVideoW, fsVideoH);
    }

    private void rememberFullscreenRatio() {
        fsVideoW = 16;
        fsVideoH = 9;
        Tab t = current;
        if (t == null) return;
        // плеер переходит во весь экран не сразу — спрашиваем размер видео чуть позже
        idleHandler.postDelayed(() -> {
            if (customView == null || t.closed) return;
            t.view.evaluateJavascript(FS_RATIO_SCRIPT, value -> {
                try {
                    JSONArray a = new JSONArray(value);
                    if (a.optInt(0) > 0 && a.optInt(1) > 0) { fsVideoW = a.optInt(0); fsVideoH = a.optInt(1); }
                } catch (Exception ignored) { }   // видео во встроенном плеере другого сайта — оставляем 16:9
            });
        }, 400);
    }

    /** Нажали «Домой», пока видео во весь экран, — видео продолжает играть в окошке. */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (customView != null && pipSupported() && !isInPictureInPictureMode()) enterFullscreenPip();
    }

    /** На время окошка в окне остаётся только страница с видео — без адресной строки и панелей. */
    private void showPipFrame(Tab t) {
        if (pipFrame == null) {
            pipFrame = new FrameLayout(this);
            pipFrame.setBackgroundColor(0xFF000000);
        }
        detach(pipFrame);
        pipFrame.removeAllViews();
        detach(t.view);
        pipFrame.addView(t.view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ((FrameLayout) getWindow().getDecorView()).addView(pipFrame, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private boolean enterPip(int w, int h) {
        if (w <= 0 || h <= 0) { w = 16; h = 9; }
        double q = (double) w / h;   // Android разрешает пропорции окошка от 1:2,39 до 2,39:1
        if (q > 2.39) { w = 239; h = 100; } else if (q < 1 / 2.39) { w = 100; h = 239; }
        registerPipReceiver();
        try {
            boolean ok = enterPictureInPictureMode(new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(w, h)).setActions(pipActions()).build());
            if (!ok) toast("Разрешите «Картинка в картинке» для Glassbrowser в настройках телефона");
            return ok;
        } catch (IllegalStateException | IllegalArgumentException e) {
            toast("Разрешите «Картинка в картинке» для Glassbrowser в настройках телефона");
            return false;
        }
    }

    private List<RemoteAction> pipActions() {
        List<RemoteAction> list = new ArrayList<>();
        if (!pipVideo) return list;   // встроенный плеер другого сайта: управлять им можно, только развернув окно
        PendingIntent pi = PendingIntent.getBroadcast(this, 31, new Intent(PIP_ACTION).setPackage(getPackageName()),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String label = pipPlaying ? "Пауза" : "Продолжить";
        list.add(new RemoteAction(Icon.createWithResource(this,
                pipPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play), label, label, pi));
        return list;
    }

    private void registerPipReceiver() {
        if (pipReceiver != null) return;
        pipReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent intent) { togglePipPlay(); }
        };
        IntentFilter filter = new IntentFilter(PIP_ACTION);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(pipReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(pipReceiver, filter);
    }

    private void togglePipPlay() {
        Tab t = pipTab != null ? pipTab : current;
        if (t == null || t.closed) return;
        t.view.evaluateJavascript(PIP_TOGGLE_SCRIPT, value -> {
            if (value == null || value.contains("none")) return;
            pipPlaying = value.contains("playing");
            if (isInPictureInPictureMode()) {
                try { setPictureInPictureParams(new PictureInPictureParams.Builder().setActions(pipActions()).build()); }
                catch (IllegalStateException | IllegalArgumentException ignored) { }
            }
        });
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        pipActive = inPip;
        if (inPip) return;
        pipEndedAt = SystemClock.uptimeMillis();   // развернули окно или закрыли окошко
        restorePip();
    }

    /** Окошко закрыто — страница и панели возвращаются как были. */
    private void restorePip() {
        Tab t = pipTab;
        pipTab = null;
        if (pipFrame != null) { pipFrame.removeAllViews(); detach(pipFrame); }
        if (t != null && pipStyled && !t.closed) t.view.evaluateJavascript("window.__gbPip && window.__gbPip.restore()", null);
        pipStyled = false;
        showPages();
    }

    private void pauseVideo(Tab t) {
        if (t == null || t.closed) return;
        t.view.evaluateJavascript("document.querySelectorAll('video,audio').forEach(function(v){try{v.pause();}catch(e){}})", null);
    }

    // ───────────────────────────── Кнопка «Назад» ─────────────────────────────

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (picking) { super.onBackPressed(); return; }
        if (customView != null) { exitFullscreen(); return; }
        if (tabsOverlay.getVisibility() == View.VISIBLE) { hideTabs(); return; }
        if (findBar.getVisibility() == View.VISIBLE) { closeFind(); return; }
        if (current != null && current.reader) { closeReader(current); return; }
        if (address.hasFocus()) { address.clearFocus(); hideKeyboard(); return; }
        if (current != null && current.view.canGoBack()) { current.view.goBack(); return; }
        if (tabs.size() > 1 && current != null && !current.pinned) { closeTab(current); return; }
        super.onBackPressed();
    }

    // ───────────────────────────── Мелочи ─────────────────────────────

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        View focus = getCurrentFocus();
        imm.hideSoftInputFromWindow(focus != null ? focus.getWindowToken() : address.getWindowToken(), 0);
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; }
        for (Tab t : tabs) t.view.destroy();
        if (updater != null) updater.unregister();
        if (pipReceiver != null) { try { unregisterReceiver(pipReceiver); } catch (IllegalArgumentException ignored) { } pipReceiver = null; }
        idleHandler.removeCallbacks(idleCheck);
        super.onDestroy();
    }
}
