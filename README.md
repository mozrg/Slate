# Slate

Быстрый десктопный лаунчер Minecraft на **Rust + Tauri v2 + React** с офлайн- и Microsoft-аккаунтами, изолированными сборками, установкой модов с Modrinth, CurseForge и GitHub, drag-and-drop и автообновлениями.

## Возможности

- **Нативное ядро на Rust**: многопоточная загрузка клиентов, библиотек и ассетов (до 48 потоков) с проверкой SHA-1 и общим кешем (`assets/`, `libraries/`, `versions/`).
- **Аккаунты без сторонних лаунчеров**: мгновенные офлайн-профили со стандартным UUIDv3 (`OfflinePlayer:<name>`) и прямой вход Microsoft через встроенное окно WebView2 внутри Slate (без Client ID чужих лаунчеров).
- **Все популярные загрузчики**: Vanilla, Fabric, Quilt, NeoForge и Forge.
- **Моды, ресурспаки, шейдеры и модпаки**:
  - встроенный каталог **Modrinth** (без ключа) и **CurseForge** (по API-ключу);
  - добавление по ссылке (**GitHub** репозиторий/релиз, **Modrinth**, прямой URL на `.jar` / `.zip` / `.mrpack`);
  - перетаскивание файлов (drag-and-drop) прямо в окно лаунчера с автоопределением типа (`.jar`, ресурспак, шейдер, `.mrpack` / CurseForge `.zip` сборка).
- **Умная Java**: автопоиск локальных JDK/JRE и загрузка Eclipse Temurin (Java 8 / 17 / 21) в один клик.
- **Автообновления**: проверка и установка новых релизов прямо из `github.com/mozrg/Slate`.
- **Мультиязычность**: Русский, English, Українська, Deutsch.

## Локальная разработка

```bash
bun install
bun run tauri dev
```

## Релиз и сайт на Vercel

- **Автоматическая сборка релиза**: при пуше тега `v*` (например, `git tag v0.2.0 && git push origin v0.2.0`) GitHub Actions собирает Windows-установщик NSIS, MSI и портативный `.exe` и публикует GitHub Release.
- **Сайт загрузки (`website/`)**: подключите репозиторий `mozrg/Slate` к Vercel — корневой `vercel.json` автоматически опубликует `website/`, а кнопка скачивания и список версий подтягиваются напрямую из GitHub Releases.

## Дизайн

Интерфейс лаунчера и сайта построен по принципам [unslop](https://heydamir.design/unslop) (Damir Sokolovsky, [@heydamir](https://x.com/heydamir), CC BY 4.0).
