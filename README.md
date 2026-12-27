# Riv Launcher

Кастомный лаунчер Minecraft для серверов **RivCraft**. Написан на Tauri 2 + React 19 + TypeScript, нативная часть — Rust.

Лаунчер сам скачивает и обновляет сборки, авторизует игрока через Drasl/authlib-injector, показывает баннеры и видеофоны, читает новости и умеет ставить аддоны.

> Not an official Minecraft product. Not approved by or associated with Mojang.

## Возможности

- Несколько серверных сборок и версий, объединённых в «семейства» — одна иконка на семейство в левом баре.
- Скачивание, распаковка, обновление и переустановка сборок; локальная проверка версий.
- Баннеры и видеофоны, предзагрузка всех изображений в локальный кэш при запуске.
- Вход в аккаунт, смена скина, статистика профиля, Рив-коины.
- Новости с форматированием: заголовки, списки, жирный/мелкий текст, спойлеры, ссылки.
- Менеджер аддонов (по умолчанию скрыт), включение и отключение модов.
- Бекапы сборки: полный, автоматический и выборочный.
- Акцентные цвета интерфейса, в том числе свои, с выбором цвета текста на кнопках.
- Discord Rich Presence.
- Автообновление лаунчера из конфига.
- Проверка запрещённых модов и ресурс-паков перед запуском.
- Плейсхолдер даты релиза для ещё не вышедших сборок.

## Стек

| Часть | Технологии |
|---|---|
| Фронтенд | React 19, TypeScript, Zustand, Tailwind CSS, Vite |
| Бэкенд | Rust, Tauri 2, reqwest, zip, tokio |
| Тесты | `bun test` (фронт), `cargo test --lib` (Rust) |

## Требования

- Windows 10/11 x64 (основная платформа), WebView2
- [Bun](https://bun.sh/) — пакетный менеджер и раннер
- Rust stable и MSVC Build Tools
- Node.js не обязателен, если используется Bun

## Разработка

```bash
bun install
bun run tauri dev
```

## Сборка

```bash
bun run tauri build --bundles msi
```

Готовый установщик появится в `src-tauri/target/release/bundle/msi/`. Для сборки нужен `Loki-2.6.3.jar` в корне репозитория — он добавляется в бандл как ресурс.

Проверки:

```bash
bun test
cd src-tauri && cargo test --lib
```

## Конфигурация

Лаунчер загружает JSON-конфиг по HTTPS. Адрес по умолчанию задан в `src/store.ts` (`CONFIG_URL_DEFAULT`).

```json
{
  "launcher_name": "Riv Launcher",
  "launcher_version": "1.0.0",
  "launcher_download_url": "https://example.org/RivLauncher_1.0.0_Release.msi",
  "site_video": "https://example.org/background.mp4",
  "profile_edit_url": "https://rivcraft.ru/web/login",
  "features": { "addons": true, "wiki": false },
  "wiki": [
    { "title": "Начало игры", "description": "С чего начать", "url": "https://example.org/wiki" }
  ],
  "news": [
    {
      "title": "Новый сезон",
      "description": "Короткое превью",
      "date": "27.12.2026",
      "body": "# Заголовок\n**Жирный текст** и [small]мелкий[/small]\n- пункт списка\n||спойлер||",
      "url": "https://t.me/rivcraftnews"
    }
  ],
  "server_packs": []
}
```

### Сборки

```json
{
  "id": "riv_vanilla",
  "family": "vanilla",
  "name": "RIV 2.2: Better Vanilla",
  "description": "Описание для меню сборок",
  "version": "2.2.0",
  "mc_version": "1.20.1",
  "modloader": "Forge",
  "modloader_version": "47.4.10",
  "server_ip": "play.example.org",
  "download_url": "https://example.org/pack.zip",
  "assets": {
    "sidebar_icon": "https://example.org/icon.png",
    "main_logo": "https://example.org/logo.png",
    "wide_logo": "https://example.org/wide-logo.png",
    "background_banner": "https://example.org/banner.jpg",
    "background_banners": [
      "https://example.org/banner-1.jpg",
      "https://example.org/banner-2.jpg"
    ],
    "background_video": "https://example.org/background.mp4"
  },
  "addons": [
    {
      "id": "minimap",
      "name": "Xaero's Minimap",
      "description": "Миникарта",
      "author": "Xaero96",
      "banner": "https://example.org/addon.jpg",
      "download_url": "https://example.org/addon.zip"
    }
  ],
  "patches": [
    {
      "id": "underforge-quickskin-2026-12-26",
      "url": "https://example.org/patches/quickskin-fix.zip",
      "version": "1",
      "sha1": "необязательный SHA-1 архива",
      "remove": ["mods/quickskin-old.jar"]
    }
  ]
}
```

- `family` объединяет версии одной сборки в одну иконку; без поля сборка считается одиночной.
- Если имя начинается с версии сезона (`2.3 RIVCRAFT: Underforge`), именно по ней определяется самая новая сборка. В подсказке на иконке в левом баре показывается имя без префикса — `RIVCRAFT: Underforge`.
- При первом запуске в левом баре остаётся только самая свежая сборка Riv; остальные сборки доступны в меню «Все сборки».
- `server_ip` включает проверку онлайна; без него показывается «Сезон закрыт».
- Несколько баннеров задаются в `background_banners`. Непустой список имеет приоритет над `background_banner`; пустые строки и дубликаты игнорируются. При открытии вкладки выбирается случайный баннер.
- `patches` — быстрые дополнения сборки, которые применяются при каждом запуске игры поверх корня `minecraft`. `id` — стабильный идентификатор (если нет, берётся из URL), `version` или `sha1` меняются, чтобы патч применился заново, `remove` — необязательный список файлов/папок относительно `minecraft`, которые удалить перед распаковкой (например, старый jar мода). Архив распаковывается в `minecraft/` и может содержать `mods`, `config` и т.д.
- После установки/обновления сборки лаунчер скачивает скин игрока с наших серверов (`fetch_player_textures`) в `minecraft/quickskin/uploads/skins/RivCraft.png` и прописывает `activeSkinHash` в `minecraft/config/quickskin-client.json`, если в сборке есть мод Quick Skin. Пользовательский выбор скина в моде при последующих запусках не перезаписывается.
- Логотипы сборок — пиксель-арт, поэтому выводятся без сглаживания. Используйте большие исходники (например, 1288×416), иначе при масштабировании будет мыло.

### Дата релиза вместо ссылки

Если сборка ещё не выложена, вместо `download_url` можно указать дату:

```json
{ "id": "riv_next", "download_url": "2026-12-27" }
```

Поддерживаются `2026.12.27`, `2026:12:27` и `2026-12-27`. Кнопка скачивания и кнопка «Играть» в меню сборок заменяются на «27 декабря» без года и становятся неактивными.

### Скрытые разделы

Аддоны и Вики скрыты по умолчанию. Включаются явно:

```json
"features": { "addons": true, "wiki": true }
```

Для кнопки аддонов у сборки должен быть непустой `addons`, для вкладки Вики — заполненный `wiki`.

### Новости

Поле `body` поддерживает `#`/`##`/`###`, списки `- `, `**жирный**`, `*курсив*`, `~~зачёркнутый~~`, `` `код` ``, `[small]мелкий[/small]`, `||спойлер||` и `[ссылка](https://example.org)`. HTML выводится как текст.

### Соцсети партнёров

Для сборок чужих серверов используется ключ `socials_<группа>`, где группа — префикс `id` до первого `_`:

```json
"socials_nova": "none, \"https://discord.gg/...\", \"https://t.me/...\", none, \"https://nova.example.org\""
```

Порядок фиксирован: YouTube, Discord, Telegram, VK, сайт. `none` скрывает плитку.

## Dev-конфиг и аргумент `--git`

Войдите в аккаунт и добавьте отдельный аргумент `--git` в «Аргументы запуска». При следующем запуске лаунчер запросит отдельный конфиг с сервера.

```http
POST https://rivcraft.ru/drasl/api/v2/launcher/dev-config
Authorization: Bearer <токен API Drasl>
Content-Type: application/json

{"hwid":"<sha256 от machine guid>"}
```

- `200` с полным конфигом — включается DEV-режим.
- `401`/`403` — лаунчер удаляет `--git` и перезапускается в обычном режиме.
- Сеть, `404`, `5xx` или некорректный ответ — обычный конфиг, флаг сохраняется до следующего запуска.

HWID — SHA-256 от `riv-launcher:windows:v1:` + `MachineGuid` в нижнем регистре. Исходный GUID не отправляется.

## Локальные данные

Всё хранится в `%APPDATA%\.riv_launcher`:

- `settings.json` — настройки, токены, установленные версии;
- `instances/` — сборки;
- `asset_cache/` — предзагруженные изображения;
- `video_cache/` — видеофоны;
- `backups/`, `java/`, `temp/`.

## Безопасность

- Лаунчер проверяет запрещённые моды и ресурс-паки перед запуском; проверка выполняется всегда.
- Обновления лаунчера загружаются по URL из конфига. Для публичного релиза рекомендуется подписывать MSI и проверять подпись.
- Токены хранятся локально в `settings.json` в открытом виде — это стандартная практика для десктопных лаунчеров, но не стоит запускать чужие копии `settings.json`.
- Секретов в репозитории нет: токены и адреса приходят из серверного конфига.

## Лицензия

Проект распространяется под **GNU General Public License v3.0 or later**. Полный текст — в файле [LICENSE](LICENSE).

Сторонние компоненты: `Loki-2.6.3.jar` распространяется вместе со сборкой и может иметь собственную лицензию — проверьте её перед публикацией бинарников.
