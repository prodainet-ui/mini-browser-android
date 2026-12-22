# Glassbrowser

Браузер для Windows и Android: вкладки, закладки, история, загрузки, поиск по странице, режим чтения, параллельный просмотр (две страницы рядом), снимок страницы в картинку,
версия для ПК и своя начальная страница с погодой и курсами тенге.

*Made by Arlan and claude.ai*

**Скачать последнюю версию:** откройте раздел **Releases** справа и скачайте `Glassbrowser.apk` (Android) или `Glassbrowser-Setup.exe` (Windows).

Сборка идёт автоматически в GitHub Actions после каждого изменения в ветке `main`.
Требуется Android 10 или новее.

Ключ подписи (`app/release.jks`) хранится в репозитории только в зашифрованном виде.
Пароль к нему лежит в секрете GitHub `ANDROID_KEYSTORE_PASSWORD` и в коде не встречается.

Режим чтения находит текст статьи с помощью [Readability](https://github.com/mozilla/readability) от Mozilla
(лицензия Apache 2.0, копия лицензии лежит рядом с файлом: `desktop/reader/` и `app/src/main/assets/reader/`).
