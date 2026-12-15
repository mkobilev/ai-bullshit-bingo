# AI Bullshit Bingo

Браузерное бинго по хайповым фразам про ИИ и агентскую разработку: 152 фразы в шести разделах, версии на русском и английском, свои фразы в настройках.

**English.** AI Bullshit Bingo is a browser buzzword-bingo game on AI hype phrases. The Russian version is at the site root, the English one is in `en/`, and both share one stylesheet and one script.

Сделано by [Max Kobilev](https://github.com/mkobilev).

## Структура

| Файл | Зачем нужен |
|---|---|
| `index.html` | Русская версия: карточка, правила, список фраз, панель настроек, SEO-блок |
| `en/index.html` | Английская версия с той же структурой |
| `bingo.css` | Стили обеих версий |
| `bingo.js` | Логика игры. Фразы берёт из списка в разметке, строки интерфейса — из JSON-блока `#bingo-i18n` на каждой странице |
| `fonts/` | PT Sans и PT Sans Narrow, лицензия SIL Open Font License 1.1. Тексты лицензий лежат рядом |
| `img/` | Картинки для соцсетей `og-ru.png` и `og-en.png` (1200×630) и фавиконы |
| `404.html` | Страница 404 для GitHub Pages |
| `robots.txt`, `sitemap.xml` | Подсказки для поисковиков. В sitemap прописаны пары hreflang |
| `.nojekyll` | Нужен, только если публиковать сайт веткой напрямую, а не через Actions |
| `.github/workflows/pages.yml` | Деплой на GitHub Pages после каждого push в `main` |

## Запуск локально

Откройте `index.html` двойным кликом. Сборка не нужна, интернет не нужен.

## Публикация на GitHub Pages

Адрес сайта в canonical, Open Graph, schema.org, sitemap, robots.txt и `404.html` записан как `https://mkobilev.github.io/ai-bullshit-game/`.

В имени репозитория намеренно нет слова bingo. Проверено на машине с Kaspersky и политикой запрета азартных игр: адрес, в пути которого есть это слово, относится к категории «Азартные игры», и антивирус блокирует любую страницу со ссылкой на него — в том числе страницу 404 этого сайта. Название игры при этом осталось прежним.

1. Создайте репозиторий и отправьте туда файлы:

   ```bash
   git init -b main
   git add .
   git commit -m "AI Bullshit Bingo"
   gh repo create ai-bullshit-game --public --source=. --push
   ```

2. В репозитории откройте Settings → Pages и проверьте, что в Build and deployment → Source стоит **GitHub Actions**.

3. Workflow «Deploy to GitHub Pages» запускается после каждого push в `main`. Ход виден во вкладке Actions. На сайт уходят только файлы игры, а README и `SUMMARY.md` остаются в репозитории.

4. После первой публикации добавьте сайт в Google Search Console и Bing Webmaster Tools и отправьте туда `sitemap.xml`.

## Если адрес сайта другой

Замените `https://mkobilev.github.io/ai-bullshit-game/` на свой адрес поиском по репозиторию. Абсолютный адрес есть в `index.html`, `en/index.html`, `sitemap.xml`, `robots.txt` и `404.html`. Сами страницы друг на друга ссылаются относительными путями, поэтому в остальном сайт работает на любом адресе.

## Правки

- **Фразы**: списки `<li>` в блоках `.catalog` обеих страниц. Порядок внутри списка задаёт id фраз в сохранённых данных, поэтому новые фразы лучше добавлять в конец раздела, а не переставлять существующие.
- **Текст интерфейса**: статичные строки лежат прямо в разметке, сообщения игры — в JSON-блоке `#bingo-i18n`.
- **Подписи при выигрыше**: массив `snark` в том же блоке.
- **Цвета**: переменные в `:root` в `bingo.css`.
