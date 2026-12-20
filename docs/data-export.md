# Data export format

Settings → Privacy → «Выгрузить мои данные» (ProAnima Brand rule `set-data`)
writes the active profile's data to an open format. Code:
`apps/desktop/src-tauri/src/data_export/` (domain logic and tests),
`commands/data_export.rs` (Tauri command `export_user_data`),
`src/shared/useDataExport.ts` and `components/settings/DataExportRow.tsx` (UI).

## Where it goes

A new folder `FocusNook-export-YYYY-MM-DD-HHMMSS` (UTC time of the export;
`-2`, `-3`… when that name is taken) in the system Downloads folder. When
there is no Downloads folder or it cannot be written (some Android setups),
the folder is created in the app's data folder instead, the same place the
diagnostics export uses. The full path is shown under the button after the
export. There is no folder picker: it would need `tauri-plugin-dialog`, a new
dependency, and is left for later.

A failed export removes its half-written folder.

## What is inside

```
FocusNook-export-2026-12-18-101500/
  focusnook-data.json
  audio/
    <id>.webm      voice recordings of notes and reminders, decrypted
```

Voice recordings **are included**: they are stored encrypted on the device
and written to `audio/` as plain WebM (Opus) files, the format they were
recorded in. A recording that cannot be read (file missing, wrong key) is not
dropped silently: its record has `"audioFile": null, "audioMissing": true`,
and the settings row says how many recordings were missing.

Not included: sync bookkeeping (operation journal, device identity, server
credentials), app preferences, other local profiles (switch to a profile to
export it).

## `focusnook-data.json`

UTF-8 JSON, pretty-printed. Field names are camelCase. `schema` changes when a
field is renamed or removed; new fields may be added without a schema change.

```json
{
  "format": "focusnook-export",
  "schema": 1,
  "appVersion": "0.1.22",
  "exportedAt": "2026-12-18T10:15:00Z",
  "tasks": [
    {
      "id": "…",
      "title": "Write the report",
      "status": "open | done | partial | deferred",
      "progressPercent": 50,
      "planDate": "2026-12-18",
      "isLongRunning": false,
      "createdAt": "2026-12-18 08:00:00"
    }
  ],
  "noteFolders": [
    { "id": "…", "name": "Ideas", "createdAt": "2026-12-01 10:00:00" }
  ],
  "notes": [
    {
      "id": "…",
      "title": null,
      "body": "Note text",
      "kind": "text | audio",
      "folderId": "… or null",
      "audioFile": "audio/<id>.webm or null",
      "audioMissing": false,
      "createdAt": "2026-12-02 10:00:00"
    }
  ],
  "reminders": [
    {
      "id": "…",
      "title": "Call back",
      "triggerAtUtc": "2026-12-19T09:00:00Z",
      "status": "scheduled | firing | acknowledged",
      "audioFile": null,
      "audioMissing": false,
      "createdAt": "2026-12-18 09:00:00"
    }
  ]
}
```

- `progressPercent` is `null` when a task has no progress set.
- `createdAt` is the timestamp as stored, normally `YYYY-MM-DD HH:MM:SS` in UTC.
- Order: tasks by plan date, folders and notes by creation, reminders by
  trigger time.

## Logging

The command logs only counts (tasks, folders, notes, reminders, recordings
copied and missing). Paths and contents are never logged (AGENTS.md,
"Логирование").
