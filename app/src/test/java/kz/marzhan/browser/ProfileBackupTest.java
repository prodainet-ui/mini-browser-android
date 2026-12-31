package kz.marzhan.browser;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

public class ProfileBackupTest {
    private static String file(String profiles) {
        return "{\"format\":\"glassbrowser-profiles\",\"version\":1,\"profiles\":" + profiles + "}";
    }

    @Test public void readsProfile() throws Exception {
        List<JSONObject> p = ProfileBackup.parse("\uFEFF" + file("[{\"name\":\"  Арлан \",\"color\":\"#D93025\","
                + "\"bookmarks\":[{\"url\":\"https://a.kz/\",\"title\":\"А\",\"time\":5}]}]"));
        assertEquals(1, p.size());
        assertEquals("Арлан", p.get(0).getString("name"));
        assertEquals(0xFFD93025, p.get(0).getInt("color"));
        assertEquals("https://a.kz/", p.get(0).getJSONArray("bookmarks").getJSONObject(0).getString("url"));
        assertEquals(0, p.get(0).getJSONArray("history").length());
    }

    @Test public void dropsUnsafeAndRepeatedLinks() throws Exception {
        JSONArray in = new JSONArray("[{\"url\":\"javascript:alert(1)\"},{\"url\":\"file:///x\"},{\"url\":\"https://a.kz/\"},{\"url\":\"https://a.kz/\"},7]");
        assertEquals(1, ProfileBackup.entries(in, 100, true).length());
        assertEquals(2, ProfileBackup.entries(in, 100, false).length());
    }

    @Test public void rejectsForeignFiles() {
        for (String s : new String[]{"", "привет", "{}", "[]", file("[]"), file("[1]"),
                "{\"format\":\"glassbrowser-profiles\",\"version\":2,\"profiles\":[{}]}"})
            assertThrows(JSONException.class, () -> ProfileBackup.parse(s));
    }

    @Test public void keepsNamesUniqueAndShort() {
        assertEquals("Мама", ProfileBackup.uniqueName("Мама", new HashSet<>()));
        assertEquals("Мама (3)", ProfileBackup.uniqueName("Мама", new HashSet<>(Arrays.asList("Мама", "Мама (2)"))));
        String lng = "123456789012345678901234567890";
        String made = ProfileBackup.uniqueName(lng, new HashSet<>(Arrays.asList(lng)));
        assertTrue(made.length() <= 30 && made.endsWith("(2)"));
    }
}
