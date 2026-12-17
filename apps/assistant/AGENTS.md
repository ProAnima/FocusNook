# AGENTS.md — ядро ассистента (`apps/assistant`)

Дополняет корневой [AGENTS.md](../../AGENTS.md): общие правила (логи без содержимого, решения по типу ошибки, тесты, Conventional Commits) действуют и здесь. Архитектура — [docs/assistant-architecture.md](../../docs/assistant-architecture.md), решения — [docs/adr/](../../docs/adr/README.md), карточки — [docs/assistant-roadmap.md](../../docs/assistant-roadmap.md).

## Проверки

```
cd apps/assistant
npx tsc --noEmit   # типы (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
npm run lint       # ESLint: границы слоёв (error), бюджеты (warn), no-console, no-floating-promises
npm test           # Vitest, включая архитектурный тест границ и тест редактирования логов
npm run build      # tsc → dist/
```

То же одной командой из корня: `scripts/check.ps1 -Only assistant`. CI гоняет job `assistant`. Rust-сторона контрактов — `scripts/check.ps1 -Only contracts` (job `contracts`).

Тесты хранилища по умолчанию идут на PGlite (PostgreSQL в WASM, в памяти; Docker не нужен). С `ASSISTANT_TEST_DATABASE_URL=postgres://user:pass@host:port/postgres` каждый тестовый набор создаёт и удаляет свою базу на настоящем сервере; CI так и делает (сервис `postgres:18-alpine`).

Живые вызовы LLM, STT и TTS в тестах запрещены: только фейковые адаптеры и записанные фикстуры. Живой smoke — вручную, за переменной окружения, со стоимостью в отчёте.

## Окружение выполнения

- Node.js 24 LTS, ESM, TypeScript без нестираемого синтаксиса (`erasableSyntaxOnly`): никаких `enum`/`namespace`, вместо них `as const`-объекты и union-типы. Локально можно запускать исходники напрямую (`npm run dev`), в проде — собранный `dist/`.
- Относительные импорты пишутся с расширением `.ts`; `tsc` переписывает их в `.js` при сборке.
- **На VDS нет видеокарты** (ADR 0009). Ничто в ядре и его compose не должно требовать GPU: модели — по API пользователя (BYO), речь — CPU-профиль или BYO-провайдер.

## Слои

| Слой | Что лежит | Может импортировать |
|---|---|---|
| `src/domain/` | чистые правила без I/O | только `domain` (ни пакетов, ни `node:*`) |
| `src/ports/` | интерфейсы зависимостей | `domain` |
| `src/app/` | сценарии | `domain`, `ports` |
| `src/adapters/<область>/` | реализации портов | `ports`, `domain`, SDK своей области |
| `src/api/`, `src/workers/`, `src/voice/` | тонкие входы | только `app` (типы — через реэкспорт из `app`) |
| `src/config/`, `src/log/` | конфигурация, логгер | `log` → `config` (типы) |
| `src/main.ts` | композиционный корень | всё: здесь адаптеры подключаются к сценариям |

Правила — в [eslint.boundaries.js](eslint.boundaries.js), проверка — [test/architecture/layers.test.ts](test/architecture/layers.test.ts). Пакеты провайдеров разрешены только в своём каталоге (`PACKAGE_HOMES` там же): `@anthropic-ai/sdk`, `openai` — `adapters/llm`; `undici` — `adapters/net`; `pg` — `adapters/store`; `fastify` — `api`; `pino` — `log`. Новый тяжёлый SDK добавляется туда же вместе с его каталогом.

## Ключи пользователя

- Ключ провайдера в памяти — только `SecretValue` (`src/domain/credentials.ts`): JSON, строка и `inspect` печатают `[secret]`, значение даёт только `reveal()` в момент вызова SDK.
- В базе — `provider_credentials.secret`, зашифрован ключом арендатора; наружу — `CredentialSummary` с подсказкой из последних четырёх символов.
- Ключ сохраняется только после проверки дешёвым запросом (список моделей); отказ — `CredentialRejectedError` с `reason` из `LlmErrorKind`.

## Логи

- Только через логгер из `src/log/logger.ts` (`no-console` = error). В поля — идентификаторы, счётчики, длительности.
- Поля из `REDACTED_FIELDS` (текст, тема, тело, e-mail, токены, ключи…) вырезаются автоматически на трёх уровнях вложенности; ошибки сериализуются как `{ type, code }` без сообщения.
- Не интерполируй значения в текст сообщения (`log.info(\`…${x}\`)`): сообщение не редактируется. Метрика AM6 считает такие вызовы.
- Новое поле с пользовательским содержимым → его имя в `REDACTED_FIELDS` и случай в `logger.test.ts`.

## Рецепты

1. **Инструмент:** MCP-инструмент в коннекторе (или в `planner-bridge`) → схема в `contracts/assistant` → запись в `src/adapters/tools/registry.ts` с классом риска → тест реестра. Без класса риска инструмент считается `outbound`.
2. **Провайдер модели/речи:** адаптер в `src/adapters/llm/` или `src/adapters/speech/`, реализующий порт (`src/ports/llm.ts`); контрактный тест на записанных ответах API, проигранных через официальный SDK (пример: `anthropic.test.ts` + `test/fixtures/anthropic/`); ошибки — в `LlmError` по классу/статусу/типу/коду, без текста провайдера; ядро и сценарии не меняются. Новый вид ключа — запись в `src/adapters/llm/providers.ts` и в `PROVIDER_KINDS` (`src/domain/credentials.ts`) вместе с миграцией CHECK-ограничения. SDK клиента создаётся с явным `baseURL` (не из окружения) и `logLevel: 'off'`. Адрес, который вводит пользователь, ходит только через `createGuardedFetch(USER_ENDPOINT)` (`src/adapters/net/guardedFetch.ts`): https, публичные адреса, проверка DNS при каждом соединении, без редиректов. Адреса оператора (self-hosted сервисы в его сети, ADR 0009) — `OPERATOR_ENDPOINT`. Для тестов сценариев — `FakeLlm` (`src/adapters/llm/fake.ts`): шаги со вызовами инструментов, отказом, обрывом потока, задержкой для отмены.
3. **Коннектор:** каталог `connectors/<name>/` по шаблону AS-K0 — инструменты, подключение, ingest, фикстуры, тест изоляции арендаторов, случаи для набора атак.
4. **Таблица:** миграция в `migrations/` (новый файл `NNNN_name.sql`, применённые не правятся — проверяется checksum) → у таблицы с `tenant_id` — `ENABLE ROW LEVEL SECURITY`, политика `tenant_isolation` и `GRANT` роли `assistant_tenant` (иначе падает `test/architecture/tenantIsolation.test.ts`) → репозиторий в `src/adapters/store/postgres/`: каждый метод принимает `TenantId`, работает через `withTenant` и всё равно фильтрует по `tenant_id` → тест изоляции A/B; пользовательское содержимое — только через `FieldCipher` (ключ арендатора, associated data `таблица.колонка`).
5. **Правило поведения** (подтверждения, автономия, triage): чистая функция в `src/domain/` + unit-тест; никогда — только текстом в системном промпте. Новый внешний инструмент — случай в наборе атак `src/app/attacks.test.ts` (AM3 = 0). Подтверждение выполняется только через `executeApproval` (`src/app/approvals.ts`): он сверяет хэш и переводит состояние compare-and-set'ом, поэтому повтор не отправит дважды; инструмент, который умеет ключ идемпотентности, берёт его из `ToolCallOptions`.
6. **Маршрут API для клиента:** регистрируется в области `registerDeviceRoutes` (`src/api/deviceAuth.ts`) — напрямую или через `deviceRoutes` (так подключён `src/api/assistantRoutes.ts`): хук уже проверил токен устройства и лимиты, арендатор — `request.deviceSession.tenantId`. Тело проверяется по контракту (`checkBody` из `src/api/validate.ts`), ответ об ошибке — код `ApiError`. Поток — `openEventStream` (`src/api/sse.ts`). Маршрут вне этой области открыт всем — так допустимо только для `/healthz` и `/readyz`.
7. **Проверка готовности зависимости:** адаптер реализует `ReadinessCheck` (`src/ports/readiness.ts`) и подключается в `src/main.ts`; `/readyz` вернёт 503 с её именем, пока она падает.
8. **Контракт API или инструмента:** схема в `contracts/assistant/` → фикстуры → `npm run contracts:generate` → регистрация типа в `contracts/assistant/rust/tests/fixtures.rs`; порядок — `contracts/assistant/README.md`. Сгенерированные файлы `src/contracts/*.ts` руками не правятся (тест сверяет их со схемой).
9. **Настройка:** ключ в схеме `src/config/config.ts` (Zod, с дефолтом или обязательный) + тест; ошибка конфигурации называет ключ, но не значение.

## Горячие файлы

Одна карточка за раз: `package.json` и lock-файл, `compose.yml`, `migrations/**`, `src/adapters/tools/registry.ts`, `eslint.boundaries.js`.
