package kz.marzhan.browser;

import static org.junit.Assert.*;

import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;

/** Те же случаи, что в desktop/test/homoglyph.test.js: правила на двух платформах должны совпадать. */
public class HomoglyphTest {
    @Test public void normalAddressesPass() {
        for (String h : new String[]{"google.com", "www.youtube.com", "пример.com", "xn--e1afmkfd.com", "пример.рф",
                "xn--e1afmkfd.xn--p1ai", "қазақстан.kz", "сахар.kz", "сор.ru", "яндекс.рф", "my-site2.kz", "ελληνικά.gr",
                "例え.jp", "bücher.de", "xn--bcher-kva.de", "münchen-2.de", "127.0.0.1", "localhost", "", "a.b"})
            assertNull(h, Homoglyph.checkHost(h));
    }

    @Test public void punycodeDecodes() {
        assertEquals("gооgle", Homoglyph.decodePunycode("xn--ggle-55da"));
        assertEquals("пример", Homoglyph.decodePunycode("xn--e1afmkfd"));
        assertEquals("рф", Homoglyph.decodePunycode("xn--p1ai"));
        assertEquals("bücher", Homoglyph.decodePunycode("xn--bcher-kva"));
        assertEquals("аррӏе", Homoglyph.decodePunycode("xn--80ak6aa92e"));
        assertNull(Homoglyph.decodePunycode("xn--zz!"));
        assertEquals("google", Homoglyph.decodePunycode("google"));
    }

    @Test public void mixedCyrillicAndLatin() {
        Homoglyph.Warning w = Homoglyph.checkHost("xn--ggle-55da.com");   // gооgle.com с русскими «о»
        assertNotNull(w);
        assertEquals(Homoglyph.MIXED, w.reason);
        assertEquals("gооgle.com", w.unicode);
        assertEquals("google.com", w.looksLike);
        assertEquals(new HashSet<>(Arrays.asList("Latin", "Cyrillic")), new HashSet<>(w.scripts));
        assertArrayEquals(new int[]{1, 2}, w.marks);
        String text = Homoglyph.describe(w);
        assertTrue(text, text.contains("кириллица") && text.contains("латиница") && text.contains("google.com"));
    }

    @Test public void mixedCaughtInAnyPart() {
        assertEquals(Homoglyph.MIXED, Homoglyph.checkHost("login.pаypal.com.example.kz").reason);
        assertEquals(Homoglyph.MIXED, Homoglyph.checkHost("аpple.kz").reason);
        Homoglyph.Warning greek = Homoglyph.checkHost("gοogle.com");
        assertEquals(Homoglyph.MIXED, greek.reason);
        assertEquals(new HashSet<>(Arrays.asList("Latin", "Greek")), new HashSet<>(greek.scripts));
    }

    @Test public void wholeCyrillicLookalikeInLatinZone() {
        Homoglyph.Warning w = Homoglyph.checkHost("сор.com");
        assertEquals(Homoglyph.LOOKALIKE, w.reason);
        assertEquals("cop.com", w.looksLike);
        assertArrayEquals(new int[]{0, 1, 2}, w.marks);
        assertTrue(Homoglyph.describe(w).contains("cop.com"));
        assertEquals("apple.com", Homoglyph.checkHost("аррӏе.com").looksLike);
        assertEquals("apple.com", Homoglyph.checkHost("xn--80ak6aa92e.com").looksLike);
    }

    @Test public void knownSiteCaughtEvenInCyrillicZone() {
        assertEquals(Homoglyph.LOOKALIKE, Homoglyph.checkHost("аррӏе.kz").reason);
        assertEquals("google.ru", Homoglyph.checkHost("ԍооԍӏе.ru").looksLike);
    }

    @Test public void russianWordsThatDontLookLatinPass() {
        assertNull(Homoglyph.checkHost("москва.com"));
        assertNull(Homoglyph.checkHost("привет.com"));
    }

    @Test public void cjkMixesAllowed() {
        assertNull(Homoglyph.checkHost("abc例え.jp"));
        assertNull(Homoglyph.checkHost("abcひらがな漢字.jp"));
        assertNull(Homoglyph.checkHost("abc한국.kr"));
    }

    @Test public void checkUrlOnlyHttp() {
        assertEquals(Homoglyph.MIXED, Homoglyph.checkUrl("https://xn--ggle-55da.com/login?x=1").reason);
        assertEquals(Homoglyph.LOOKALIKE, Homoglyph.checkUrl("HTTP://сор.com/").reason);
        assertEquals(Homoglyph.MIXED, Homoglyph.checkUrl("https://user@xn--ggle-55da.com:8443/").reason);
        assertNull(Homoglyph.checkUrl("file:///android_asset/start/start.html"));
        assertNull(Homoglyph.checkUrl("https://google.com/gооgle"));
        assertNull(Homoglyph.checkUrl("https://[::1]/"));
        assertNull(Homoglyph.checkUrl("не адрес"));
        assertNull(Homoglyph.checkUrl(null));
    }

    @Test public void upperCaseAndTrailingDot() {
        assertEquals(Homoglyph.MIXED, Homoglyph.checkHost("GОOGLE.COM.").reason);
    }
}
