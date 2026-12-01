# 0010. Контракты ассистента: JSON Schema → TypeScript и Rust

- Статус: Принято
- Дата: 2026-12-01
- Связано: A1 в `docs/agent-roadmap.md` (кодогенерация команд Tauri) остаётся открытым; это решение от него не зависит.

## Контекст

API ассистента и инструменты `planner-bridge` используют три стороны:
- ядро ассистента на TypeScript (`apps/assistant`);
- desktop-клиент на Rust и TypeScript (AS-C6);
- bridge на Rust (AS-F6).

Архитектура (§3) уже назвала источником истины JSON Schema в `contracts/assistant`. Карточка AS-F2 при этом зависела от A1. Но A1 решает другой вопрос: как TypeScript desktop получает типы команд Tauri из Rust — через `tauri-specta` (для Tauri 2 на 2026-12-01 всё ещё RC, 2.0.0-rc.29) или через `ts-rs`. У контрактов ассистента направление обратное — от схемы к обоим языкам, — поэтому ждать A1 не нужно.

## Решение

- **Источник истины** — JSON Schema draft 2020-12 в `contracts/assistant`: `api/assistant-api.schema.json` и `planner-tools/planner-tools.schema.json`. Типы лежат в `$defs`; ссылки только внутри файла (`#/$defs/…`), без внешних `$ref`. Объекты закрыты (`additionalProperties: false`).
- **TypeScript** — `json-schema-to-typescript` (dev-зависимость `apps/assistant`).
  - Сгенерированные файлы коммитятся в `apps/assistant/src/contracts/`: Docker-образ собирается из `apps/assistant` и не видит каталог `contracts/`.
  - Перегенерация: `npm run contracts:generate`.
  - Тест `src/contracts/contracts.test.ts` падает, если закоммиченный файл отличается от того, что даёт схема.
  - Слой ESLint `contracts` ничего не импортирует; им пользуются все слои, кроме `domain`.
- **Rust** — `typify` (`import_types!`) в крейте `contracts/assistant/rust` (`focusnook-assistant-contracts`).
  - Типы генерируются при сборке и не коммитятся. Изменение схемы пересобирает крейт.
  - Desktop (за фичей `assistant`) и bridge подключат крейт как path-зависимость.
- **Фикстуры** — общие: `contracts/assistant/fixtures/<группа>/<Тип>/*.json`.
  - TypeScript проверяет их схемой (ajv, draft 2020-12, `strict`).
  - Rust десериализует их в сгенерированный тип и сериализует обратно в тот же JSON.
  - Всё из `invalid/` обязано отклоняться обеими сторонами.
  - `invalid/schema-only/` — случаи, которые ловит только проверка по схеме. `typify` не проверяет числовые диапазоны (`minimum`/`maximum`): их проверяют валидация по схеме у ядра и доменные правила у получателя.
- **Имена инструментов** — с подчёркиванием (`plan_items_move`), а не с точкой, как в ADR 0005. Провайдеры моделей принимают в имени инструмента только `[a-zA-Z0-9_-]`.
- **TypeScript для desktop.** Файлы для desktop генератор начнёт писать вместе с первым потребителем (AS-C6) — в `apps/desktop/src/shared/assistant/`, тем же скриптом. Если A1 выберет `tauri-specta`, Rust-типы получат `derive(specta::Type)` через настройку `typify`, и схема останется единственным источником.

## Последствия

- Переименование поля в схеме без перегенерации роняет тесты обеих сторон: в TypeScript — проверка свежести и фикстуры, в Rust — десериализация фикстур. Это проверено.
- Новая зависимость сборки — `typify` и `regress` в отдельном крейте. Desktop платит за неё только при включённой фиче `assistant`.
- Ограничения схемы, которые не выражаются в типах (числовые диапазоны, форматы `uuid`/`date-time` — у `typify` частично), проверяются валидацией на входе ядра. Сгенерированные типы — форма данных, а не полная проверка.
