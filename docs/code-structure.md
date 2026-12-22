# Code structure

Карта кода FocusNook и правила, куда класть новый код. Правила проверок и бюджеты
размера — в [AGENTS.md](../AGENTS.md); статус релиза — в
[v1-release-plan.md](v1-release-plan.md). Обновляй этот файл, когда меняешь структуру папок.

```text
apps/
  desktop/            Tauri 2 + React/TypeScript; тот же проект собирает Android (src-tauri/gen/android)
    src/              фронтенд
    src-tauri/src/    Rust-ядро (SQLite, синхронизация, окна, команды)
  server/             self-hosted VDS-релей синхронизации (Rust, axum + sqlx + PostgreSQL)
plugins/              собственные Tauri-плагины (reminder-alarm, secure-storage; google-auth — запаркован)
docs/                 планы, контракты, материалы для магазинов
```

## Фронтенд (`apps/desktop/src`)

Поток зависимостей: **компоненты → хуки (`shared/use*.ts`) → `shared/commands/` → Tauri**.

| Путь | Назначение |
|---|---|
| `App.tsx`, `main.tsx` | Оркестрация shell: вкладки, настройки, слой окна. Без логики фич. |
| `components/*.tsx` | Экраны и крупные компоненты (`DayView`, `NotesView`, `RemindersView`, `SettingsPanel`, `AccountGate`, `ReminderAlert`, …). Файл верхнего уровня — тонкая точка входа. |
| `components/settings/` | `SettingsPanel` показывает разделы в порядке бренда (правило `set-order`): Общие, Внешний вид, Заметки и запись, Горячие клавиши, Аккаунт и синхронизация, Обновления, Конфиденциальность, Дополнительно, О программе. Порядок и видимость — `settingsSections.ts` (узкое окно и телефон: список → страница с кнопкой «назад»; от 640 px — рядом), список — `SettingsNav`, названия — `useSectionLabels`, содержимое раздела — `SectionContent`; стили — `styles/settings/` (`layout.css`, `rows.css`, `themes.css`). Секции: `PreferenceSections` (язык, микрофон, папки заметок, автозапуск, горячая клавиша, диагностика), `ThemePicker` (режим и живые темы), `PrivacySection` (что уходит наружу, политика; `DataExportRow` + `shared/useDataExport` — «Выгрузить мои данные», формат в [data-export.md](data-export.md); удаление аккаунта VDS `ServerAccountDeletion` — здесь, правило бренда `set-data`), `ResetSettingsRow` + `ConfirmDialog` + `shared/useResetSettings` (Дополнительно → «Сбросить настройки»: ключи `PREFERENCE_KEYS` в `commands/settings.ts`, автозапуск, тема и язык как в системе — `shared/systemLocale.ts`; данные и аккаунт не трогает), `AboutSection` (+ `shared/useAbout`, `shared/aboutDetails.ts`), `SelectGroup` (общий выпадающий список), `SyncSection` (сборка блока; удаления аккаунта здесь нет — оно в «Конфиденциальности»), `SyncReadinessCard` + `useSyncReadiness`, `AccountSyncToggle` (+ `syncErrors.ts`: код ошибки `AccountSyncError` → текст), `ServerAuthForm` / `ServerAccountCard` и хук `useServerAccount` (вход, регистрация, отключение, удаление аккаунта VDS). |
| `components/reminders/` | `ReminderComposer`, `ReminderCustomTimePicker`, `ReminderRow`, `TimeStepper` и чистая логика времени в `reminderTime.ts` (с тестами). |
| `components/notes/` | Части экрана заметок: `NoteFolders` (+ `DesktopFolderRail`, `MobileFolderSheet`, `FolderCreateForm`, `DropFolderButton`), `NoteList`, `NoteRow` (панель действий и раскрытие), `NoteContent` (полный текст/редактор/аудио), `NoteEditor`, `NoteComposer`; `useNoteEditor` и `useNoteComposer` сохраняют черновик при ошибке и блокируют повторную отправку. Модель папок — `folderModel.ts` (с тестами), хуки `useNoteFolderCreate`, `useMobileSheetLock`, `useFolderOptions`. |
| `shared/commands/` | Единственное место, где разрешены `invoke`/`listen`/store/window API. По файлу на область: `planItems`, `notes`, `reminders`, `profiles`, `settings`, `sync`, `serverSync`, `overlay`, `diagnostics`, `dataExport`, `legal`, `app` (версия, открыть ссылку); `types.ts` — общие типы; `safeListen.ts` — обёртка `listen`; `index.ts` собирает объект `commands`. |
| `shared/use*.ts` | Хуки состояния: `usePlanItems`, `useNotes`, `useReminders`, `useProfiles`, `useMicrophoneSettings` (на `useMicrophoneDevices`, `useMicrophoneTest`, `microphoneDevices.ts`, `microphoneLevel.ts`), `useReminderAlert`, `useSelectedMicrophone`, `useServerSyncWakeup`, … Общий хук подписки на события — `useEventSubscription`; меню у кнопки — `useAnchoredMenu`; загрузка аудио — `useAudioSource`. |
| `shared/*.ts(x)` без `use` | Чистые утилиты и контексты: локаль (`locale*`), тема (`theme*`, `themeCatalog`), даты (`dateKeys`, `calendarMarks`), напоминания (`reminderPresets`), звук (`playChime`), микрофон (`microphoneDevices`, `microphoneLevel`), координаты курсора. |
| `components/tour/`, `shared/tour/` | Тур первого запуска (правило бренда `set-first-run`). `shared/tour/tourSteps.ts` — шаги и чистая логика (какие шаги есть в этом окне, куда ставить карточку), `TourProvider` + `tour-context.ts` — открыт ли тур (сам открывается, пока `commands.settings.getTourDone()` ложно), `shared/useTour.ts` — `useTour` и `useTourOpens` (shell показывает «День» под тур). `components/tour/FirstRunTour` — карточка шага, `useTourDom` — поиск частей окна по атрибуту `data-tour` и подсветка; стили — `styles/tour.css`. Запуск заново — `components/settings/TourRow` в «Общих». Новая главная часть окна получает `data-tour` и шаг в `TOUR_STEPS`. |
| `shared/translations/` | Словари: один файл на язык (`ru`, `en`, `es`, `de`, `fr`, `pt`, `zh`, `ja`, `ko`, `hi`), `index.ts` — `translate`, `LOCALES`; `types.ts` — тип словаря `Dictionary` (ключи `ru`). Тексты тура — отдельно, в `tour.ts` (все 10 языков; `index.ts` подмешивает их в словари), чтобы файлы языков не выходили за бюджет. Каждая локаль — полный `Dictionary` без английской подстановки: забытый ключ роняет `tsc`, а `shared/translations.test.ts` проверяет набор ключей, плейсхолдеры и «…». |
| `brand/` | Копия файлов ProAnima Brand без правок: `proanima.css` (токены `--pa-*`), `proanima-components.css` (компоненты `pa-*`), шрифты (`fonts/`, `fonts.css`), общие строки студии (`l10n/`, читаются через `shared/brandStrings.ts` и `useBrandText`), иконка продукта. Версия и источник — `brand/README.md`. Меняются только обновлением из бренда. |
| `styles/*.css`, `App.css`, `theme.css` | `App.css` только подключает `brand/index.css`, `theme.css` (живые темы поверх токенов бренда) и файлы из `styles/` в исходном каскадном порядке (порядок важен). |
| `test/setup.ts` | Общая настройка Vitest. |

### Где что лежит при добавлении фичи

Первый вход: `ExistingAccountSignIn` → `useExistingAccountSignIn` /
`useProfiles` → `commands.profiles.signInExisting` →
`server_sync/onboarding.rs`. Подготовка локального профиля — `profiles/setup.rs`;
повторный запуск синхронизации проверяет совпадение account binding в профиле
и учётных данных. Заполненный старый vault сохраняется как `localOnly` через `profiles/import.rs`;
`onboarding/isolation.rs` открывает отдельный vault с новым device id и ключом.
Старые записи и аудио остаются доступны с тем же паролем; синхронизация
локального архива запрещена до обращения к учётным данным/сети.
Атомарная замена реестра предшествует переключению managed Db/HLC/audio.
`onboarding/staging.rs` журналирует только UUID/keyring-имя нового импорта,
очищает подтверждённые незавершённые ресурсы и сохраняет неоднозначный
результат commit для ручного восстановления. Ошибка загрузки профилей имеет отдельный экран повтора.

Обратная связь: `settings/FeedbackSection` → `useFeedback` →
`commands/feedback` → Rust `feedback/` (свои пределы, cooldown, HTTPS transport) →
`src-tauri/client/` (пределы хаба, multipart, задача «отправляет человек», коды отказов):
общее ядро студии, копия из ProAnima Brand. Его не правят, `client/check.mjs` сверяет файлы.
Статистика этого ядра здесь не подключена.
Почту доставляет отдельный ProAnima Hub; VDS-релей не получает открытый текст
заметок. Обновления: `updates/UpdateProvider` монтируется один раз вне account
gate; `useUpdates` → `commands/updates` → Rust `updates/` (подпись, манифест,
ограниченный transport, cache, Windows installer). `useUpdateDraftGuard` хранит
только признаки черновиков и счётчик незавершённых операций; установка
отказывается при их наличии и замораживает ввод на время IPC. Операционные
команды и формат подписанных пакетов — [docs/updates](updates/README.md).

Цвета, отступы, радиусы, тени, шрифты и длительности берутся из токенов бренда
`--pa-*` (`brand/proanima.css`); `styles/tokens.css` держит только то, чему в
бренде нет имени: размеры текста `--text-*`, высоты контролов и мягкие подложки,
смешанные из токенов бренда. Имена `--font-*` заняты брендом (семейства шрифтов)
и в приложении не переопределяются. `accounts.css` и `controls.css` дополняют
поверхности. `styles/motion.css` — движение бренда, общее для экранов: появление
поповеров (200 мс, кривая enter, подъём 8 px) и прорисовка галочки
(`components/DrawnCheck.tsx`: отметка, поставленная сейчас, прорисовывается за
`--pa-dur-draw`; та, что была при показе строки, видна сразу). Долгий процесс
показывается точкой ядра бренда `pa-core pa-core--pulse` рядом со словом, а не
спиннером (проверка и загрузка обновления в `UpdateSection`).
`components/liveBackground/` управляет WebGL ресурсами и lifecycle;
`shared/liveBackground*.ts` — чистое планирование кадров, motion, pointer и
бюджет разрешения. `styles/live-background.css` содержит только живые слои и
fallback; статические темы не запускают невидимые анимации.

`styles/notes.css` подключает `styles/notes/cards.css`: карточки, раскрытие,
редактор и перенос текста отделены от стилей папок и аудио. Мобильные правила
карточек учитывают более поздние переопределения `mobile-polish.css`.
`styles/notes/desktop-rail.css` резервирует прозрачное внешнее поле (56 px) под папки
слева или справа на всех вкладках и в Zen, поэтому ширина карточки при переходе в
заметки не меняется; окно на эти 56 px шире карточки (`window_state.rs`: лимиты
336–576, версия состояния 4 один раз расширяет сохранённый размер). Панель находится
за границей карточки и выезжает со своей стороны; мобильный выбор папок остаётся
внутри полноэкранной оболочки.

Zen Mode: `components/ZenView.tsx` использует те же `PlanItemRow` и действия,
что и список дня; `shared/useZenQueue.ts` циклически переключает незавершённые дела
и хранит порядок следующих id, чтобы завершение текущего дела не сбивало очередь.
`shared/useZenMode.ts` переключает UI после нативного изменения геометрии.
При перезагрузке интерфейса режим читается через `commands.overlay.getZenMode`,
чтобы UI совпадал с нативными ограничениями окна.
`shared/usePlanItemLayout.ts` измеряет однострочную ширину названия и кнопок через
ResizeObserver: если вместе не помещаются, кнопки становятся над текстом;
иначе остаются справа, по вертикальному центру. Скрытый измеритель не озвучивается.
`components/ZenHeader.tsx` — полоса перетаскивания с единственной кнопкой выхода.
`commands.overlay.setZenMode` → `set_zen_mode` → `zen_window.rs`: временные
ограничения высоты 72–180 px, восстановление прежнего размера.
`shared/useZenWindowHeight.ts` наблюдает высоту карточки и кнопки, вычисляет
компактную высоту и вызывает `commands.overlay.resizeZenWindow` →
`resize_zen_window`. Нативная команда сохраняет верхний край и игнорирует
запоздалые запросы после выхода из Zen Mode. Длинный текст прокручивается при
достижении 180 px; лишнего пространства под коротким делом нет.
`window_state.rs` приостанавливает сохранение размера и повторное применение
обычного размера при смене DPI, пока Zen Mode активен.
`PlanItemRenameDialog` общий для дня и Zen Mode; `usePlanItems.rename` вызывает
`commands.planItems.rename` → `rename_plan_item` → `plan_items/rename.rs`.
Переименование транзакционно меняет только title и пишет существующий sync-патч
`update { title }`; схема БД и формат операций не меняются. Стили — `styles/zen.css`.
Окна дел, заметок и напоминаний и «Переименовать» построены на `ItemDetailsDialog`:
`<dialog>` с `showModal()`, клик мимо ничего не делает (область бренда `dialogs`).
Если в окне что-то введено, Esc и крестик сначала спрашивают «Закрыть без
сохранения?»: `useUnsavedClose` решает, спрашивать ли, `UnsavedQuestion` показывает
вопрос общими строками бренда `dialog.unsaved.*`. Тот же вопрос задаёт нижний лист
папок, пока в нём открыто поле новой папки.
Скролл списков/диалогов оформлен как в Settings; названия дел переносятся целиком.

1. Команда Rust → метод в подходящем файле `shared/commands/<область>.ts` (типы — в `types.ts`).
2. Состояние/побочные эффекты → хук в `shared/use<Фича>.ts`; повторяющийся паттерн вынеси, а не копируй.
3. Разметка → `components/<фича>/`, тонкая точка входа остаётся в `components/<Фича>.tsx`.
4. Стили → подходящий файл в `styles/` (новый файл подключай в `App.css` в нужном месте каскада).
5. Строки → во все локали `shared/translations/*`.
6. Тесты рядом с кодом (`*.test.ts(x)`).

## Rust-ядро (`apps/desktop/src-tauri/src`)

Зеркало фронтенда: **команда Tauri → доменный модуль**. Обработчики не содержат
бизнес-логики (валидация → вызов домена → типизированный результат).

| Модуль | Назначение |
|---|---|
| `lib.rs`, `main.rs` | Тонкий bootstrap: объявления модулей, `AppState`, инициализация логирования, `run()` с `setup()` и `generate_handler!`. |
| `commands/` | Обработчики `#[tauri::command]` по областям — как `shared/commands/` на фронтенде: `profiles`, `plan_items`, `notes`, `reminders`, `diagnostics`, `data_export`, `overlay`, `install`; `mod.rs` — общие хелперы (`trigger_server_sync`, `audio_dir`). Исключение — команды синхронизации: они живут в `server_sync/` рядом со своим протоколом. |
| `shell.rs` | Нативная оболочка окна: слой always-on-top, трей, глобальная горячая клавиша, слежение за положением окна. |
| `db/`, `profiles/` | SQLite-хранилища профилей, ключ vault в OS-хранилище, миграции, SQLCipher; реестр профилей и аккаунтов. |
| `plan_items.rs`, `notes.rs`, `reminders.rs` | Доменные операции задач дня, заметок и напоминаний. |
| `alerts.rs` | Планировщик и окно уведомления о напоминании. |
| `window_state.rs` | Положение окна, мульти-монитор, DPI. |
| `sync_log.rs` | Журнал операций, HLC-часы, идентичность устройства. |
| `sync_snapshot.rs`, `sync_status.rs` | Полный снимок для первичной выгрузки; статус готовности синхронизации. |
| `server_sync/` | Клиент VDS (см. ниже). |
| `sync_blobs.rs`, `blob_crypto.rs`, `audio_crypto.rs` | Очередь вложений (аудио); `blob_crypto` — адаптер к `planner_sync::crypto` (ключ данных в hex из учётных данных); локальное шифрование аудио на диске. |
| `android_vault_key.rs` | Ключ vault в Android Keystore (на десктопе — заглушка с той же сигнатурой). |
| `os_keyring.rs` | Единственная точка открытия записей OS keyring (ключи vault, учётные данные VDS, refresh-токены). В юнит-тестах — хранилище в памяти процесса: `cargo test` не пишет в Credential Manager разработчика (кроме одного smoke-теста, который убирает свою запись). Старые тестовые записи — `scripts/remove-test-keyring-entries.ps1`. |
| `diagnostics.rs` | Экспорт диагностики без пользовательского содержимого. |
| `setup_choice.rs` | Язык, выбранный в установщике Windows (`setup-choice.json` рядом с exe, правило бренда `inst-handoff`): чтение и проверка, команда `commands/install.rs`. Применяет его один раз окно — `shared/startupLocale.ts`. Установщик — ProAnima Setup бренда: манифест `packaging/windows/setup.toml`, сборка `scripts/windows-setup.mjs` ([ADR 0020](adr/0020-windows-installer-proanima-setup.md)). |
| `data_export/` | «Выгрузить мои данные»: задачи, папки, заметки и напоминания активного профиля в JSON и расшифрованные голосовые записи в `audio/` (`rows.rs` — строки формата, `tests.rs`). Формат — [data-export.md](data-export.md). |
| `config.rs` | Локальный `sync_providers.json`: эндпоинт VDS (`server.endpoint`, по умолчанию `https://focus.proanima.net`); OAuth-учётки Google/Yandex читаются только фичей `cloud-providers`. |
| `alarms.rs` | Системные будильники напоминаний (плагин reminder-alarm): постановка, отмена, восстановление после перезагрузки на Android. |
| `cloud_sync.rs`, `oauth.rs`, `sync.rs`, `sync_tokens.rs` | **Запаркованы (пост-v1):** Google Drive / Yandex Disk. Подключаются только фичей `cloud-providers`; UI на них не ссылается. |

### `server_sync/`

| Файл | Назначение |
|---|---|
| `mod.rs` | Константы, статические флаги, реэкспорт по старым путям `crate::server_sync::…`. |
| `credentials.rs` | Учётные данные в keyring, нормализация эндпоинта/токена, `status_for_profile`. |
| `protocol.rs` | DTO запросов/ответов сервера и типы операций. |
| `transport.rs` | HTTP-клиент, обмен операциями, ожидание событий. |
| `account.rs` | Статус, подключение по токену устройства (регистрация устройства), отключение, удаление аккаунта. |
| `account_auth.rs` | Вход и регистрация по e-mail/паролю, включение синхронизации аккаунта (зависит от `account.rs`, не наоборот). |
| `journal.rs`, `payload.rs`, `patch.rs` | Курсор, очередь неотправленных операций, шифрование полезной нагрузки, разбор патчей. |
| `attachments.rs` | Загрузка/выгрузка вложений, статусы передачи. |
| `apply.rs`, `apply_entities.rs` | Применение удалённых операций к локальной БД (задачи, заметки, напоминания), разрешение конфликтов. |
| `engine.rs` | Цикл синхронизации, фоновые задачи, слушатель событий; `FailureStreak` — один `warn` на серию повторяющихся сбоев. |
| `test_support.rs`, `apply/tests.rs` | Только тесты: общая фикстура БД и тесты применения операций. |

### Логирование и отладка

Логи — через `log` + `tauri-plugin-log`: stdout (Logcat на Android) и ротируемый
файл `focusnook.log` в каталоге логов приложения. Уровень по умолчанию — Info
(Debug в debug-сборке), переопределение — переменная `FOCUSNOOK_LOG`. Правило:
в журнал — только идентификаторы и счётчики, не содержимое. Подробнее —
[debugging.md](debugging.md).

## Сервер (`apps/server/src`)

| Путь | Назначение |
|---|---|
| `main.rs`, `config.rs`, `state.rs`, `error.rs` | Запуск, конфигурация, общее состояние, типы ошибок. |
| `routes/mod.rs` | Сборка роутера, health/ready, публичные страницы (`/privacy`, `/terms`). |
| `routes/accounts.rs` | Регистрация, вход, удаление аккаунта, регистрация устройств и токены. |
| `routes/sync.rs`, `routes/events.rs`, `routes/operations.rs` | Обмен операциями (`/v1/sync/exchange`), long-poll пробуждения (`/v1/sync/events`), валидация и хеширование операций. |
| `routes/blobs.rs` | Загрузка/выгрузка вложений с серверной проверкой SHA-256 и защитой от path traversal. |
| `routes/admin.rs`, `admin_web.rs` | Админ-API и консоль мониторинга. |
| `routes/helpers.rs` | Валидация идентификаторов, `client_ip` (предпочитает `X-Real-IP`; без него — первый адрес `X-Forwarded-For`), учёт трафика. |
| `account_auth.rs`, `auth.rs`, `crypto.rs` | Argon2 (в `spawn_blocking`), HMAC-токены, шифрование данных «в покое». |
| `legal.rs` | Тексты политики конфиденциальности и соглашения. |
| `sync_events.rs` | Шина событий пробуждения устройств. |
| `migrations/` | SQL-миграции PostgreSQL. |

## Общие крейты (`crates/`)

| Путь | Назначение |
|---|---|
| `planner-sync/src/hlc.rs` | `Hlc`: строковая форма `2026-07-04T12:10:22.003Z-0004-device`, разбор, порядок; `ClockState::tick/observe` — правила часов без хранения. |
| `planner-sync/src/time.rs` | UTC-метки `YYYY-MM-DDTHH:MM:SS.mmmZ` ↔ миллисекунды (алгоритмы Хинанта). |
| `planner-sync/src/crypto/` | Иерархия ключей и шифрование содержимого (ADR 0012): `PasswordKeys` (ключ входа и ключ-обёртка из пароля), `DataKey` (случайный ключ данных), `seal/open_operation` (AAD = сущность и id операции), `seal/open_blob`. Модель «сервер слеп» — `tests/server_blind.rs`. |
| `planner-sync/src/protocol.rs` | Тела запросов и ответов `/v1/accounts`, `/v1/devices`, `/v1/sync/*`, `/v1/blobs` — одни типы для клиента и сервера. |

Крейт без I/O и async: desktop хранит состояние часов в SQLite (`sync_log.rs`), сервер — проверяет HLC (`routes/operations.rs`). Подключается path-зависимостью; у desktop и сервера свои `Cargo.lock`. Решение — [ADR 0011](adr/0011-shared-crate-planner-sync.md).

## Ассистент (трек v2)

Архитектура — [assistant-architecture.md](assistant-architecture.md), решения —
[adr/](adr/README.md), план — [assistant-roadmap.md](assistant-roadmap.md).
Скелет `apps/assistant` заведён карточкой AS-F1: слои, конфигурация, логгер с
редактированием, `/healthz` и `/readyz`, гейты. AS-F3 добавил хранилище:
PostgreSQL с миграциями (`apps/assistant/migrations/`), `TenantId`,
row-level security, ключи арендаторов под мастер-ключом и ротацию
(`docs/assistant-architecture.md`, §11). AS-C1 — порт `LlmProvider`, адаптер
Anthropic на официальном SDK и фейковая модель для тестов (`src/adapters/llm/`).
AS-C2 — адаптеры OpenAI (Responses API) и OpenAI-совместимых адресов (Chat
Completions), фабрика провайдеров по ключу пользователя, защита от SSRF для
адресов, введённых пользователем (`src/adapters/net/`), таблицы
`provider_credentials` и `model_profiles` и сценарии `src/app/credentials.ts`.
AS-F4 — аутентификация клиентов токеном устройства через внутренний endpoint
sync-сервера (`apps/server/src/routes/internal.rs`, клиент —
`src/adapters/sync/introspection.ts`), кэш не дольше минуты и лимиты частоты
(`src/app/deviceAccess.ts`), защищённые маршруты — `src/api/deviceAuth.ts`.
AS-F2 — контракты `contracts/assistant` (JSON Schema, фикстуры, Rust-крейт
`focusnook-assistant-contracts`) и сгенерированные типы TS в
`apps/assistant/src/contracts/` (ADR 0010; как менять — `contracts/assistant/README.md`).
Правила слоя и рецепты —
[apps/assistant/AGENTS.md](../apps/assistant/AGENTS.md). Остальные каталоги
ниже появляются следующими карточками (AS-F2, AS-F6 и далее). На VDS нет
GPU: ничто в ассистенте не должно его требовать (ADR 0009).

```text
apps/assistant/           TypeScript (Node.js LTS): ядро ассистента
  src/domain/             чистые правила без I/O (политика, подтверждения, автономия, triage, квоты)
  src/app/                сценарии (handleUserTurn, resolveApproval, executeApproved, …)
  src/ports/              интерфейсы (LlmProvider, SpeechToText, TextToSpeech, ToolHost, *Store, Notifier)
  src/adapters/           реализации портов (llm/, speech/, store/postgres/, tools/, notify/, crypto/,
                          net/ — исходящий HTTP на адреса пользователя через защиту от SSRF)
  src/api/ workers/ voice/  тонкие входы: вызывают только app/
  connectors/<name>/      MCP-серверы коннекторов
  migrations/  test/
crates/planner-bridge/    Rust: sync-устройство ассистента + MCP-инструменты планировщика
contracts/assistant/      JSON Schema, фикстуры и Rust-типы (rust/) API ассистента и инструментов bridge
```

Границы слоёв (проверяются ESLint): `domain` ничего не импортирует; `app` —
только `domain` и `ports`; `adapters` реализуют `ports`; входы (`api`,
`workers`, `voice`) вызывают только `app`; SDK провайдеров импортируются только
в своём адаптере; SQL — только в `adapters/store/postgres/`. Правила — в
`apps/assistant/eslint.boundaries.js`, проверка — архитектурный тест
`apps/assistant/test/architecture/layers.test.ts`.

### Где что лежит при добавлении

1. **Инструмент:** MCP-инструмент в коннекторе (или в `planner-bridge`) → схема в
   `contracts/assistant` → запись в `adapters/tools/registry.ts` с классом риска →
   тест реестра. Без класса риска инструмент считается `outbound`.
2. **Провайдер модели/речи:** новый адаптер в `adapters/llm/` или
   `adapters/speech/`, реализующий порт; контрактный тест на записанных
   фикстурах; ядро и сценарии не меняются. Адрес, который вводит пользователь,
   ходит только через `createGuardedFetch(USER_ENDPOINT)` из `adapters/net/`.
3. **Коннектор:** каталог `connectors/<name>/` по шаблону AS-K0 — инструменты,
   подключение (OAuth/секреты), ingest, фикстуры, тест изоляции арендаторов,
   случаи для набора атак.
4. **Таблица:** миграция → репозиторий в `adapters/store/postgres/`, методы
   принимают `TenantId` → тест изоляции A/B; пользовательское содержимое —
   только зашифрованным ключом арендатора.
5. **Правило поведения** (подтверждения, автономия, triage): чистая функция в
   `domain/` + unit-тест; никогда — только текстом в системном промпте.
6. **Клиент:** Rust `assistant_client/` + `commands/assistant.rs` →
   `shared/commands/assistant.ts` → хуки `shared/useAssistant*.ts` →
   `components/assistant/`; голосовой транспорт — только в `shared/voice/`.

## Бренд и темы

Цвета, палитры и темы, шрифты, движение и иконки FocusNook заданы в ProAnima Brand: https://github.com/ProAnima/proanima-brand (локально `../proanima-brand`, репозиторий закрытый).

- Продукт в бренде: `focusnook` (FocusNook), линейка Daily, акцент `#6EADFE`.
- Палитры из каталога бренда (`palettes` в `tokens/tokens.json`): **proanima**, graphite; по умолчанию выделена. Режимы: как в системе, светлый, тёмный.
- Свои темы, записанные в каталоге: `aurora`, `sunset`, `ocean`, `forest`, `glacier`, `nebula`, `ember`, `prism`.
- В коде на 17 декабря 2026: светлая и тёмная — токены бренда 2.13.15 (`apps/desktop/src/brand/`, `data-product="focusnook"`), восемь живых тем — `apps/desktop/src/theme.css` поверх тёмных токенов. Палитра выбирается в «Внешнем виде» (ключ `palette` в `settings.json`, атрибут `data-palette` из `shared/themeAttributes.ts`); живая тема снимает палитру, потому что селекторы палитр специфичнее правил живых тем. `<meta name="theme-color">` следует за `--pa-canvas`. Ctrl+, открывает настройки (`shared/useSettingsShortcut.ts`).
- Правило: цвет, палитра, шрифт, длительность или иконка сначала меняются в бренде, затем сюда забираются сгенерированные файлы `dist/`. Новая палитра или тема в этом репозитории не заводится.

## Стандарт продукта

Язык, статистика и согласие, обратная связь, рекомендации соседних продуктов, покупка и лицензия, обновления, «О программе» и настройки устроены во всех продуктах студии одинаково: это группа `standard` в ProAnima Brand (https://github.com/ProAnima/proanima-brand). Памятка этого продукта — `../proanima-brand/dist/standard/focusnook.md`: правила по областям и состояние кода. Общие ключи настроек, события и пути ProAnima Hub — `dist/json/standard.json`, общие строки — `dist/l10n/`. Подробнее — `AGENTS.md`, раздел «Стандарт продукта».

## Безопасность и стек

Требования безопасности и правила выбора стека общие для всех продуктов студии: группа `engineering` в ProAnima Brand (https://github.com/ProAnima/proanima-brand). Полный текст — `../proanima-brand/dist/engineering/security.md` и `../proanima-brand/dist/engineering/stack.md`; что применяется к этому продукту и какой стек за ним записан — разделы «Стек» и «Безопасность» памятки `../proanima-brand/dist/standard/focusnook.md`. Другой стек или новая технология сначала записываются в бренде. Подробнее — `AGENTS.md`, раздел «Безопасность и стек».
