# Architecture Decision Records

Короткие записи решений: контекст, решение, последствия — не больше страницы. Пишутся для решений по зависимостям, контрактам, безопасности, удалению кода и архитектуре (см. `docs/agent-roadmap.md`, §4).

Правила:
- имя файла — `NNNN-короткое-имя.md`, номера не переиспользуются;
- принятый ADR не переписывается. Изменилось решение — новый ADR со ссылкой «заменяет NNNN», а у старого статус меняется на «Заменён NNNN»;
- статусы: `Предложено` → `Принято` | `Отклонено` → `Заменён`.

| ADR | Решение | Статус |
|---|---|---|
| [0001](0001-assistant-trusted-device.md) | Ассистент — доверенное устройство аккаунта | Принято |
| [0002](0002-per-user-assistant-multitenancy.md) | Свой ассистент у каждого пользователя, мультиарендность | Принято |
| [0003](0003-own-core-typescript-hermes-prototype.md) | Своё ядро на TypeScript; Hermes — прототип | Принято |
| [0004](0004-bring-your-own-model.md) | Модели пользователя (BYO) | Принято |
| [0005](0005-planner-bridge.md) | Доступ к планировщику через Rust `planner-bridge` | Предложено |
| [0006](0006-voice-livekit.md) | Голос: self-hosted LiveKit + порты STT/TTS | Предложено |
| [0007](0007-action-policy-approvals.md) | Политика действий и подтверждения в коде ядра | Принято |
| [0008](0008-connectors-mcp.md) | Коннекторы — наши MCP-серверы; WhatsApp — только Business API | Принято |
| [0009](0009-personal-first-byo-everything.md) | Сначала для себя: всё BYO, монетизация каркасом, бесплатный локальный стек | Принято |
| [0010](0010-assistant-contract-codegen.md) | Контракты ассистента: JSON Schema → TypeScript (`json-schema-to-typescript`) и Rust (`typify`) | Принято |
| [0011](0011-shared-crate-planner-sync.md) | Общий крейт `planner-sync` (HLC, протокол `/v1/*`): path-зависимость без Cargo workspace | Принято |
| [0012](0012-sync-key-hierarchy.md) | Ключи синхронизации: пароль не уходит на сервер, ключ данных случайный и обёрнут | Принято |
| [0013](0013-ecosystem-hub-universal-assistant.md) | FocusNook — центр экосистемы ProAnima и универсальный ассистент | Предложено |
| [0014](0014-channels-messengers.md) | Каналы: мессенджер как место разговора с ассистентом | Предложено |
| [0015](0015-models-through-kodeks-gateway.md) | Модели студии — через Kodeks AI Gateway, свои ключи — напрямую | Предложено |
| [0016](0016-skills-memory-extensions.md) | Навыки, память и подключаемые MCP-серверы без исполнения чужого кода | Предложено |
| [0017](0017-focusnook-mcp-server.md) | FocusNook как MCP-сервер: задачи из внешних агентов | Предложено |
