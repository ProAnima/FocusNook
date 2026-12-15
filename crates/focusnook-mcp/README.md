# focusnook-mcp

Локальный MCP-сервер FocusNook для внешних агентов: Claude Code, Codex, Hermes и других ([ADR 0017](../../docs/adr/0017-focusnook-mcp-server.md)).

Агент запускает `focusnook-mcp.exe` по stdio. Мост ничего не хранит и базу не открывает: каждый вызов он передаёт работающему FocusNook по именованному каналу текущего пользователя Windows. FocusNook выполняет вызов теми же функциями, что и интерфейс, и отправляет изменения в синхронизацию как обычно.

## Что умеет

| Инструмент | Доступ |
|---|---|
| `plan_items_list`, `reminders_list`, `notes_search` | чтение, всегда |
| `plan_items_create` | если в настройках включено «Разрешить добавлять задачи» |
| `notes_create` | если включено «… заметки» |
| `reminders_create` | если включено «… напоминания»; время — местное, `YYYY-MM-DDTHH:MM` |

Изменять и удалять записи агенты не могут. Добавления ограничены 30 в минуту. Всё добавленное видно в «Настройки → Агенты (MCP)», там же отмена.

## Сборка и подключение

FocusNook должен быть собран с фичей `mcp` (по умолчанию выключена):

```
cd apps/desktop
npx tauri build --features mcp
cd ../../crates/focusnook-mcp
cargo build --release
```

Положите `focusnook-mcp.exe` рядом с исполняемым файлом FocusNook — настройки покажут готовую команду. Для Claude Code:

```
claude mcp add focusnook -- "C:\путь\к\focusnook-mcp.exe"
```

Другим агентам укажите этот файл как MCP-сервер stdio без аргументов.

## Проверки

```
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```
