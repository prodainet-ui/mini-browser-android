'use strict';
// Запуск: npm test (node --test)
const test = require('node:test');
const assert = require('node:assert');
const { checkHost, checkUrl, describe } = require('../homoglyph');

test('обычные адреса не вызывают предупреждения', () => {
  for (const h of ['google.com', 'www.youtube.com', 'пример.com', 'xn--e1afmkfd.com', 'пример.рф', 'xn--e1afmkfd.xn--p1ai',
    'қазақстан.kz', 'сахар.kz', 'сор.ru', 'яндекс.рф', 'my-site2.kz', 'ελληνικά.gr', '例え.jp', 'bücher.de', 'xn--bcher-kva.de',
    'münchen-2.de', '127.0.0.1', 'localhost', '', 'a.b'])
    assert.strictEqual(checkHost(h), null, h);
});

test('кириллица и латиница в одной части адреса', () => {
  const w = checkHost('xn--ggle-55da.com');           // gооgle.com с русскими «о»
  assert.ok(w);
  assert.strictEqual(w.reason, 'mixed');
  assert.strictEqual(w.unicode, 'gооgle.com');
  assert.strictEqual(w.looksLike, 'google.com');
  assert.deepStrictEqual(w.scripts.sort(), ['Cyrillic', 'Latin']);
  assert.deepStrictEqual(w.marks, [1, 2]);
  assert.match(describe(w), /кириллица и латиница|латиница и кириллица/);
  assert.match(describe(w), /google\.com/);
});

test('смесь ловится в любой части адреса', () => {
  assert.strictEqual(checkHost('login.pаypal.com.example.kz').reason, 'mixed');
  assert.strictEqual(checkHost('аpple.kz').reason, 'mixed');           // зона .kz не спасает смесь
  assert.strictEqual(checkHost('gοogle.com').reason, 'mixed');          // греческая «ο»
  assert.deepStrictEqual(checkHost('gοogle.com').scripts.sort(), ['Greek', 'Latin']);
});

test('имя целиком из русских двойников в латинской зоне', () => {
  const w = checkHost('сор.com');
  assert.strictEqual(w.reason, 'lookalike');
  assert.strictEqual(w.looksLike, 'cop.com');
  assert.deepStrictEqual(w.marks, [0, 1, 2]);
  assert.match(describe(w), /cop\.com/);
  assert.strictEqual(checkHost('аррӏе.com').looksLike, 'apple.com');
});

test('известный сайт из двойников ловится даже в кириллической зоне', () => {
  assert.strictEqual(checkHost('аррӏе.kz').reason, 'lookalike');
  assert.strictEqual(checkHost('ԍооԍӏе.ru').looksLike, 'google.ru');
});

test('русское слово, не похожее на латиницу, в зоне .com — нормально', () => {
  assert.strictEqual(checkHost('москва.com'), null);        // «м», «к», «в» не двойники
  assert.strictEqual(checkHost('привет.com'), null);
});

test('китайская, японская и корейская смесь с латиницей разрешена', () => {
  assert.strictEqual(checkHost('abc例え.jp'), null);
  assert.strictEqual(checkHost('abcひらがな漢字.jp'), null);
  assert.strictEqual(checkHost('abc한국.kr'), null);
});

test('checkUrl смотрит только на http и https', () => {
  assert.strictEqual(checkUrl('https://xn--ggle-55da.com/login?x=1').reason, 'mixed');
  assert.strictEqual(checkUrl('HTTP://сор.com/').reason, 'lookalike');
  assert.strictEqual(checkUrl('glass://start'), null);
  assert.strictEqual(checkUrl('file:///C:/gооgle.com'), null);
  assert.strictEqual(checkUrl('https://google.com/gооgle'), null);        // путь не проверяем
  assert.strictEqual(checkUrl('не адрес'), null);
  assert.strictEqual(checkUrl(null), null);
});

test('верхний регистр и точка в конце', () => {
  assert.strictEqual(checkHost('GОOGLE.COM.').reason, 'mixed');
});
