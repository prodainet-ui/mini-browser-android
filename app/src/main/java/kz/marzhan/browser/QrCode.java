package kz.marzhan.browser;

import android.graphics.Bitmap;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * QR-код для ссылки (байтовый режим, UTF-8). Сжатая версия алгоритма из
 * QR Code generator library, Copyright (c) Project Nayuki, MIT License,
 * https://www.nayuki.io/page/qr-code-generator-library
 * Та же логика есть в версии для Windows: desktop/qr.js.
 */
final class QrCode {
    final int size;
    final boolean[] modules;   // true — тёмная клетка, по строкам

    private QrCode(int size, boolean[] modules) {
        this.size = size;
        this.modules = modules;
    }

    boolean get(int x, int y) {
        return x >= 0 && y >= 0 && x < size && y < size && modules[y * size + x];
    }

    private static final int[][] ECC_CODEWORDS_PER_BLOCK = {
        {-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
        {-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28},
        {-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
        {-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30},
    };
    private static final int[][] NUM_ERROR_CORRECTION_BLOCKS = {
        {-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25},
        {-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49},
        {-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68},
        {-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81},
    };
    private static final int[] FORMAT_BITS = {1, 0, 3, 2};   // L, M, Q, H

    private static int rawDataModules(int ver) {
        int r = (16 * ver + 128) * ver + 64;
        if (ver >= 2) {
            int na = ver / 7 + 2;
            r -= (25 * na - 10) * na - 55;
            if (ver >= 7) r -= 36;
        }
        return r;
    }

    private static int dataCodewords(int ver, int e) {
        return rawDataModules(ver) / 8 - ECC_CODEWORDS_PER_BLOCK[e][ver] * NUM_ERROR_CORRECTION_BLOCKS[e][ver];
    }

    private static int rsMul(int x, int y) {
        int z = 0;
        for (int i = 7; i >= 0; i--) {
            z = (z << 1) ^ ((z >>> 7) * 0x11D);
            z ^= ((y >>> i) & 1) * x;
        }
        return z & 0xFF;
    }

    private static int[] rsDivisor(int degree) {
        int[] r = new int[degree];
        r[degree - 1] = 1;
        int root = 1;
        for (int i = 0; i < degree; i++) {
            for (int j = 0; j < r.length; j++) {
                r[j] = rsMul(r[j], root);
                if (j + 1 < r.length) r[j] ^= r[j + 1];
            }
            root = rsMul(root, 0x02);
        }
        return r;
    }

    private static int[] rsRemainder(int[] data, int[] div) {
        int[] r = new int[div.length];
        for (int b : data) {
            int f = b ^ r[0];
            System.arraycopy(r, 1, r, 0, r.length - 1);
            r[r.length - 1] = 0;
            for (int i = 0; i < div.length; i++) r[i] ^= rsMul(div[i], f);
        }
        return r;
    }

    /** Код со средним уровнем коррекции (M) или выше, если он помещается в ту же версию. */
    static QrCode encode(String text) {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        int e = 1;
        int ver, used;
        for (ver = 1; ; ver++) {
            used = 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
            if (used <= dataCodewords(ver, e) * 8) break;
            if (ver >= 40) throw new IllegalArgumentException("Слишком длинный адрес для QR-кода");
        }
        for (int ne = 2; ne <= 3; ne++) if (used <= dataCodewords(ver, ne) * 8) e = ne;
        final int formatBits = FORMAT_BITS[e];

        // Поток бит: режим «байты», длина, данные, конец, добивка
        BitBuf bb = new BitBuf();
        bb.put(4, 4);
        bb.put(bytes.length, ver < 10 ? 8 : 16);
        for (byte b : bytes) bb.put(b & 0xFF, 8);
        int cap = dataCodewords(ver, e) * 8;
        bb.put(0, Math.min(4, cap - bb.len));
        bb.put(0, (8 - bb.len % 8) % 8);
        for (int pad = 0xEC; bb.len < cap; pad ^= 0xEC ^ 0x11) bb.put(pad, 8);
        int[] data = new int[bb.len / 8];
        for (int i = 0; i < bb.len; i++) data[i >>> 3] |= bb.bits[i] << (7 - (i & 7));

        // Коды Рида — Соломона и чередование блоков
        int numBlocks = NUM_ERROR_CORRECTION_BLOCKS[e][ver];
        int eccLen = ECC_CODEWORDS_PER_BLOCK[e][ver];
        int raw = rawDataModules(ver) / 8;
        int numShort = numBlocks - raw % numBlocks;
        int shortLen = raw / numBlocks;
        int[] div = rsDivisor(eccLen);
        List<int[]> blocks = new ArrayList<>();
        for (int i = 0, k = 0; i < numBlocks; i++) {
            int datLen = shortLen - eccLen + (i < numShort ? 0 : 1);
            int[] dat = Arrays.copyOfRange(data, k, k + datLen);
            k += datLen;
            int[] ecc = rsRemainder(dat, div);
            int[] block = new int[shortLen + 1];
            System.arraycopy(dat, 0, block, 0, datLen);
            // в коротком блоке на месте недостающего байта стоит пропуск
            System.arraycopy(ecc, 0, block, shortLen + 1 - eccLen, eccLen);
            blocks.add(block);
        }
        int[] all = new int[raw];
        int n = 0;
        for (int i = 0; i <= shortLen; i++) {
            for (int j = 0; j < blocks.size(); j++) {
                if (i != shortLen - eccLen || j >= numShort) all[n++] = blocks.get(j)[i];
            }
        }

        // Поле: служебные узоры
        final int size = ver * 4 + 17;
        final boolean[] mod = new boolean[size * size];
        final boolean[] fn = new boolean[size * size];
        Grid g = new Grid(size, mod, fn);
        for (int i = 0; i < size; i++) { g.setF(6, i, i % 2 == 0); g.setF(i, 6, i % 2 == 0); }
        g.finder(3, 3);
        g.finder(size - 4, 3);
        g.finder(3, size - 4);
        int[] align = new int[0];
        if (ver > 1) {
            int na = ver / 7 + 2;
            int step = ver == 32 ? 26 : (int) Math.ceil((ver * 4 + 4) / (double) (na * 2 - 2)) * 2;
            align = new int[na];
            align[0] = 6;
            for (int i = na - 1, pos = size - 7; i >= 1; i--, pos -= step) align[i] = pos;
        }
        int na = align.length;
        for (int i = 0; i < na; i++) for (int j = 0; j < na; j++) {
            if ((i == 0 && j == 0) || (i == 0 && j == na - 1) || (i == na - 1 && j == 0)) continue;
            for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++)
                g.setF(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) != 1);
        }
        g.format(formatBits, 0);
        if (ver >= 7) {
            int rem = ver;
            for (int i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
            int bits = (ver << 12) | rem;
            for (int i = 0; i < 18; i++) {
                boolean dark = ((bits >>> i) & 1) == 1;
                int a = size - 11 + i % 3, b = i / 3;
                g.setF(a, b, dark);
                g.setF(b, a, dark);
            }
        }

        // Данные зигзагом
        int bit = 0;
        for (int right = size - 1; right >= 1; right -= 2) {
            if (right == 6) right = 5;
            for (int v = 0; v < size; v++) for (int j = 0; j < 2; j++) {
                int x = right - j;
                int y = ((right + 1) & 2) == 0 ? size - 1 - v : v;
                if (!fn[y * size + x] && bit < all.length * 8) {
                    mod[y * size + x] = ((all[bit >>> 3] >>> (7 - (bit & 7))) & 1) == 1;
                    bit++;
                }
            }
        }

        // Маска с наименьшим штрафом
        int best = 0, bestScore = Integer.MAX_VALUE;
        for (int m = 0; m < 8; m++) {
            g.mask(m);
            g.format(formatBits, m);
            int s = g.penalty();
            if (s < bestScore) { bestScore = s; best = m; }
            g.mask(m);
        }
        g.mask(best);
        g.format(formatBits, best);
        return new QrCode(size, mod);
    }

    /** Картинка: тёмные клетки цветом dark, светлые — light, рамка в 4 клетки. */
    Bitmap toBitmap(int scale, int dark, int light) {
        int border = 4;
        int w = (size + border * 2) * scale;
        int[] px = new int[w * w];
        for (int py = 0; py < w; py++) {
            int y = py / scale - border;
            for (int pxx = 0; pxx < w; pxx++) {
                int x = pxx / scale - border;
                px[py * w + pxx] = get(x, y) ? dark : light;
            }
        }
        return Bitmap.createBitmap(px, w, w, Bitmap.Config.ARGB_8888);
    }

    private static final class BitBuf {
        int[] bits = new int[256];
        int len;
        void put(int val, int n) {
            for (int i = n - 1; i >= 0; i--) {
                if (len == bits.length) bits = Arrays.copyOf(bits, len * 2);
                bits[len++] = (val >>> i) & 1;
            }
        }
    }

    private static final class Grid {
        final int size;
        final boolean[] mod, fn;
        Grid(int size, boolean[] mod, boolean[] fn) { this.size = size; this.mod = mod; this.fn = fn; }

        void setF(int x, int y, boolean dark) { mod[y * size + x] = dark; fn[y * size + x] = true; }

        void finder(int cx, int cy) {
            for (int dy = -4; dy <= 4; dy++) for (int dx = -4; dx <= 4; dx++) {
                int d = Math.max(Math.abs(dx), Math.abs(dy));
                int x = cx + dx, y = cy + dy;
                if (x >= 0 && x < size && y >= 0 && y < size) setF(x, y, d != 2 && d != 4);
            }
        }

        void format(int formatBits, int mask) {
            int d = (formatBits << 3) | mask;
            int rem = d;
            for (int i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
            int bits = ((d << 10) | rem) ^ 0x5412;
            for (int i = 0; i <= 5; i++) setF(8, i, bit(bits, i));
            setF(8, 7, bit(bits, 6));
            setF(8, 8, bit(bits, 7));
            setF(7, 8, bit(bits, 8));
            for (int i = 9; i < 15; i++) setF(14 - i, 8, bit(bits, i));
            for (int i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(bits, i));
            for (int i = 8; i < 15; i++) setF(8, size - 15 + i, bit(bits, i));
            setF(8, size - 8, true);
        }

        private static boolean bit(int x, int i) { return ((x >>> i) & 1) == 1; }

        void mask(int m) {
            for (int y = 0; y < size; y++) for (int x = 0; x < size; x++) {
                boolean inv;
                switch (m) {
                    case 0: inv = (x + y) % 2 == 0; break;
                    case 1: inv = y % 2 == 0; break;
                    case 2: inv = x % 3 == 0; break;
                    case 3: inv = (x + y) % 3 == 0; break;
                    case 4: inv = (x / 3 + y / 2) % 2 == 0; break;
                    case 5: inv = (x * y) % 2 + (x * y) % 3 == 0; break;
                    case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 == 0; break;
                    default: inv = ((x + y) % 2 + (x * y) % 3) % 2 == 0;
                }
                if (inv && !fn[y * size + x]) mod[y * size + x] = !mod[y * size + x];
            }
        }

        private void addHist(int len, int[] h) {
            if (h[0] == 0) len += size;
            System.arraycopy(h, 0, h, 1, h.length - 1);
            h[0] = len;
        }

        private static int count(int[] h) {
            int n = h[1];
            boolean core = n > 0 && h[2] == n && h[3] == n * 3 && h[4] == n && h[5] == n;
            return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
        }

        int penalty() {
            int res = 0;
            for (int pass = 0; pass < 2; pass++) {
                for (int a = 0; a < size; a++) {
                    boolean color = false;
                    int run = 0;
                    int[] h = new int[7];
                    for (int b = 0; b < size; b++) {
                        boolean c = pass == 0 ? mod[a * size + b] : mod[b * size + a];
                        if (c == color) {
                            run++;
                            if (run == 5) res += 3; else if (run > 5) res++;
                        } else {
                            addHist(run, h);
                            if (!color) res += count(h) * 40;
                            color = c;
                            run = 1;
                        }
                    }
                    if (color) { addHist(run, h); run = 0; }
                    run += size;
                    addHist(run, h);
                    res += count(h) * 40;
                }
            }
            for (int y = 0; y < size - 1; y++) for (int x = 0; x < size - 1; x++) {
                boolean c = mod[y * size + x];
                if (c == mod[y * size + x + 1] && c == mod[(y + 1) * size + x] && c == mod[(y + 1) * size + x + 1]) res += 3;
            }
            int dark = 0;
            for (boolean c : mod) if (c) dark++;
            int total = size * size;
            res += ((Math.abs(dark * 20 - total * 10) + total - 1) / total - 1) * 10;
            return res;
        }
    }
}
