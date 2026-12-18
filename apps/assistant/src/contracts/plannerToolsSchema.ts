// GENERATED from contracts/assistant/planner-tools/planner-tools.schema.json — do not edit.
// Regenerate: npm run contracts:generate (apps/assistant). ADR 0010.
/* eslint-disable */

export const PLANNER_TOOLS_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://focusnook.proanima.net/contracts/assistant/planner-tools/planner-tools.schema.json",
  "title": "FocusNook planner tools (planner-bridge MCP)",
  "description": "Inputs and outputs of the planner MCP tools served by crates/planner-bridge (ADR 0005). Tool names use underscores, not dots: model providers accept only [a-zA-Z0-9_-] in tool names. Source of truth for the TypeScript and Rust types (docs/adr/0010-assistant-contract-codegen.md).",
  "$defs": {
    "ItemId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "LocalDate": {
      "description": "Calendar date in the user's time zone.",
      "type": "string",
      "format": "date"
    },
    "UtcTimestamp": {
      "type": "string",
      "format": "date-time"
    },
    "LocalDateTime": {
      "description": "Wall-clock time in the user's time zone, without an offset: YYYY-MM-DDTHH:MM. The planner converts it to UTC; the model never does.",
      "type": "string",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$"
    },
    "PlanItemStatus": {
      "type": "string",
      "enum": [
        "open",
        "done",
        "partial",
        "deferred"
      ]
    },
    "PlanItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "title",
        "status",
        "progressPercent",
        "planDate",
        "isLongRunning"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/ItemId"
        },
        "title": {
          "type": "string",
          "maxLength": 500
        },
        "status": {
          "$ref": "#/$defs/PlanItemStatus"
        },
        "progressPercent": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 0,
          "maximum": 100
        },
        "planDate": {
          "$ref": "#/$defs/LocalDate"
        },
        "isLongRunning": {
          "type": "boolean"
        }
      }
    },
    "PlanItemResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "item"
      ],
      "properties": {
        "item": {
          "$ref": "#/$defs/PlanItem"
        }
      }
    },
    "PlanItemsListInput": {
      "description": "plan_items_list (read): items planned between two dates, inclusive.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "from",
        "to"
      ],
      "properties": {
        "from": {
          "$ref": "#/$defs/LocalDate"
        },
        "to": {
          "$ref": "#/$defs/LocalDate"
        }
      }
    },
    "PlanItemsListOutput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items"
      ],
      "properties": {
        "items": {
          "type": "array",
          "maxItems": 1000,
          "items": {
            "$ref": "#/$defs/PlanItem"
          }
        }
      }
    },
    "PlanItemsCreateInput": {
      "description": "plan_items_create (reversible).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "title",
        "planDate"
      ],
      "properties": {
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "planDate": {
          "$ref": "#/$defs/LocalDate"
        },
        "isLongRunning": {
          "type": "boolean"
        }
      }
    },
    "PlanItemsMoveInput": {
      "description": "plan_items_move (reversible): plan an item for another date.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "itemId",
        "planDate"
      ],
      "properties": {
        "itemId": {
          "$ref": "#/$defs/ItemId"
        },
        "planDate": {
          "$ref": "#/$defs/LocalDate"
        }
      }
    },
    "PlanItemsSetStatusInput": {
      "description": "plan_items_set_status (reversible). progressPercent only with status partial.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "itemId",
        "status"
      ],
      "properties": {
        "itemId": {
          "$ref": "#/$defs/ItemId"
        },
        "status": {
          "$ref": "#/$defs/PlanItemStatus"
        },
        "progressPercent": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100
        }
      }
    },
    "PlanItemsRenameInput": {
      "description": "plan_items_rename (reversible).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "itemId",
        "title"
      ],
      "properties": {
        "itemId": {
          "$ref": "#/$defs/ItemId"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        }
      }
    },
    "NotesSearchInput": {
      "description": "notes_search (read).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "query"
      ],
      "properties": {
        "query": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "limit": {
          "type": "integer",
          "minimum": 1,
          "maximum": 50
        }
      }
    },
    "NoteMatch": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "title",
        "snippet"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/ItemId"
        },
        "title": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 500
        },
        "snippet": {
          "type": "string",
          "maxLength": 1000
        }
      }
    },
    "NotesSearchOutput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "notes"
      ],
      "properties": {
        "notes": {
          "type": "array",
          "maxItems": 50,
          "items": {
            "$ref": "#/$defs/NoteMatch"
          }
        }
      }
    },
    "NotesCreateInput": {
      "description": "notes_create (reversible).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "body"
      ],
      "properties": {
        "title": {
          "type": "string",
          "maxLength": 500
        },
        "body": {
          "type": "string",
          "minLength": 1,
          "maxLength": 20000
        }
      }
    },
    "NotesCreateOutput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "noteId"
      ],
      "properties": {
        "noteId": {
          "$ref": "#/$defs/ItemId"
        }
      }
    },
    "Reminder": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "title",
        "triggerAtUtc",
        "status"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/ItemId"
        },
        "title": {
          "type": "string",
          "maxLength": 500
        },
        "triggerAtUtc": {
          "$ref": "#/$defs/UtcTimestamp"
        },
        "status": {
          "description": "As the planner stores it (e.g. pending, fired, dismissed).",
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        }
      }
    },
    "RemindersListInput": {
      "description": "reminders_list (read): reminders that fire between two moments.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "from",
        "to"
      ],
      "properties": {
        "from": {
          "$ref": "#/$defs/UtcTimestamp"
        },
        "to": {
          "$ref": "#/$defs/UtcTimestamp"
        }
      }
    },
    "RemindersListOutput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "reminders"
      ],
      "properties": {
        "reminders": {
          "type": "array",
          "maxItems": 1000,
          "items": {
            "$ref": "#/$defs/Reminder"
          }
        }
      }
    },
    "RemindersCreateInput": {
      "description": "reminders_create (reversible). The time is local to the user; see LocalDateTime.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "title",
        "triggerAtLocal"
      ],
      "properties": {
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "triggerAtLocal": {
          "$ref": "#/$defs/LocalDateTime"
        }
      }
    },
    "ReminderResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "reminder"
      ],
      "properties": {
        "reminder": {
          "$ref": "#/$defs/Reminder"
        }
      }
    }
  }
} as const;
