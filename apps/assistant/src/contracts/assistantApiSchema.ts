// GENERATED from contracts/assistant/api/assistant-api.schema.json — do not edit.
// Regenerate: npm run contracts:generate (apps/assistant). ADR 0010.
/* eslint-disable */

export const ASSISTANT_API_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://focusnook.proanima.net/contracts/assistant/api/assistant-api.schema.json",
  "title": "FocusNook assistant API",
  "description": "Request and response bodies of the assistant HTTP/WebSocket API (AS-F2). Source of truth: TypeScript and Rust types are generated from this file (docs/adr/0010-assistant-contract-codegen.md).",
  "$defs": {
    "Id": {
      "description": "Identifier: a UUID in canonical lower-case form (no braces, no urn:uuid: prefix), so one id has one spelling.",
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
    },
    "Timestamp": {
      "description": "RFC 3339 date-time in UTC.",
      "type": "string",
      "format": "date-time"
    },
    "Me": {
      "description": "GET /v1/me: who the API sees.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "tenantId",
        "deviceId"
      ],
      "properties": {
        "tenantId": {
          "$ref": "#/$defs/Id"
        },
        "deviceId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        }
      }
    },
    "ApiErrorCode": {
      "type": "string",
      "description": "quota_exceeded: the tenant used its model budget for today (UTC); conflict: the request no longer fits the state (a repeated clientTurnId, a running turn, a decided approval).",
      "enum": [
        "unauthenticated",
        "rate_limited",
        "auth_unavailable",
        "invalid_request",
        "not_found",
        "conflict",
        "quota_exceeded",
        "internal"
      ]
    },
    "ApiError": {
      "description": "Body of every non-2xx answer. A code, never provider or user text.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "error"
      ],
      "properties": {
        "error": {
          "$ref": "#/$defs/ApiErrorCode"
        },
        "field": {
          "description": "For invalid_request: the offending field.",
          "type": "string",
          "maxLength": 100
        }
      }
    },
    "MessageRole": {
      "type": "string",
      "enum": [
        "user",
        "assistant"
      ]
    },
    "ConversationSummary": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "createdAt",
        "updatedAt"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "title": {
          "type": "string",
          "maxLength": 200
        },
        "createdAt": {
          "$ref": "#/$defs/Timestamp"
        },
        "updatedAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    },
    "ConversationMessage": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "conversationId",
        "role",
        "text",
        "createdAt"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "conversationId": {
          "$ref": "#/$defs/Id"
        },
        "role": {
          "$ref": "#/$defs/MessageRole"
        },
        "text": {
          "type": "string",
          "maxLength": 100000
        },
        "createdAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    },
    "UserTurnRequest": {
      "description": "POST /v1/turns: a user turn; the answer is a text/event-stream of TurnEvent. clientTurnId makes a retried request idempotent: a repeat gets 409 (429 once today's budget is spent), never a second run. localTime and utcOffset are the person's clock: the server has no other source of their time zone.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "clientTurnId",
        "text",
        "localTime",
        "utcOffset"
      ],
      "properties": {
        "clientTurnId": {
          "$ref": "#/$defs/Id"
        },
        "conversationId": {
          "description": "Absent: start a new conversation.",
          "$ref": "#/$defs/Id"
        },
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 20000
        },
        "localTime": {
          "description": "The person's local date and time, minutes precision.",
          "type": "string",
          "pattern": "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]$"
        },
        "utcOffset": {
          "description": "Offset of the person's zone from UTC.",
          "type": "string",
          "pattern": "^[+-](0[0-9]|1[0-4]):[0-5][0-9]$"
        }
      }
    },
    "TurnStopReason": {
      "description": "run_limit: the run hit its step, tool-call or time limit (docs/assistant-agent.md §3) and stopped.",
      "type": "string",
      "enum": [
        "end_turn",
        "max_tokens",
        "refusal",
        "context_exhausted",
        "cancelled",
        "run_limit"
      ]
    },
    "TurnFailureCode": {
      "description": "Why a turn failed; the client maps each code to a localized message.",
      "type": "string",
      "enum": [
        "no_model",
        "model_auth",
        "model_billing",
        "model_rate_limit",
        "model_unavailable",
        "endpoint_blocked",
        "internal"
      ]
    },
    "RiskClass": {
      "description": "Risk class of a tool (ADR 0007). Unknown tools are outbound.",
      "type": "string",
      "enum": [
        "read",
        "draft",
        "reversible",
        "outbound",
        "destructive"
      ]
    },
    "TurnStarted": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "conversationId"
      ],
      "properties": {
        "type": {
          "const": "turn_started"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "conversationId": {
          "$ref": "#/$defs/Id"
        }
      }
    },
    "TextDelta": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "text"
      ],
      "properties": {
        "type": {
          "const": "text_delta"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "text": {
          "type": "string"
        }
      }
    },
    "ToolStarted": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "callId",
        "tool",
        "riskClass"
      ],
      "properties": {
        "type": {
          "const": "tool_started"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "callId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "tool": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "riskClass": {
          "$ref": "#/$defs/RiskClass"
        }
      }
    },
    "ToolOutcome": {
      "type": "string",
      "enum": [
        "ok",
        "error",
        "awaiting_approval",
        "denied"
      ]
    },
    "ToolFinished": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "callId",
        "outcome"
      ],
      "properties": {
        "type": {
          "const": "tool_finished"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "callId": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "outcome": {
          "$ref": "#/$defs/ToolOutcome"
        }
      }
    },
    "ApprovalRequested": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "approval"
      ],
      "properties": {
        "type": {
          "const": "approval_requested"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "approval": {
          "$ref": "#/$defs/Approval"
        }
      }
    },
    "TurnCompleted": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "stopReason"
      ],
      "properties": {
        "type": {
          "const": "turn_completed"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "stopReason": {
          "$ref": "#/$defs/TurnStopReason"
        }
      }
    },
    "TurnFailed": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "turnId",
        "error"
      ],
      "properties": {
        "type": {
          "const": "turn_failed"
        },
        "turnId": {
          "$ref": "#/$defs/Id"
        },
        "error": {
          "$ref": "#/$defs/TurnFailureCode"
        }
      }
    },
    "TurnEvent": {
      "description": "One event of the response stream of a turn, discriminated by `type`.",
      "oneOf": [
        {
          "$ref": "#/$defs/TurnStarted"
        },
        {
          "$ref": "#/$defs/TextDelta"
        },
        {
          "$ref": "#/$defs/ToolStarted"
        },
        {
          "$ref": "#/$defs/ToolFinished"
        },
        {
          "$ref": "#/$defs/ApprovalRequested"
        },
        {
          "$ref": "#/$defs/TurnCompleted"
        },
        {
          "$ref": "#/$defs/TurnFailed"
        }
      ]
    },
    "ApprovalState": {
      "description": "State machine of ADR 0007.",
      "type": "string",
      "enum": [
        "proposed",
        "approved",
        "executing",
        "done",
        "failed",
        "rejected",
        "superseded",
        "expired",
        "cancelled"
      ]
    },
    "RunOrigin": {
      "description": "Who started the run (ADR 0007): the user, or inbound content.",
      "type": "string",
      "enum": [
        "user",
        "inbound"
      ]
    },
    "PayloadHash": {
      "description": "SHA-256 of the canonical tool payload, lowercase hex.",
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "Approval": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "tool",
        "riskClass",
        "origin",
        "preview",
        "payloadHash",
        "state",
        "createdAt",
        "expiresAt"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "tool": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "riskClass": {
          "$ref": "#/$defs/RiskClass"
        },
        "origin": {
          "$ref": "#/$defs/RunOrigin"
        },
        "preview": {
          "description": "What exactly will happen, for the user to read.",
          "type": "string",
          "maxLength": 20000
        },
        "payloadHash": {
          "$ref": "#/$defs/PayloadHash"
        },
        "state": {
          "$ref": "#/$defs/ApprovalState"
        },
        "createdAt": {
          "$ref": "#/$defs/Timestamp"
        },
        "expiresAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    },
    "ApprovalDecision": {
      "description": "The user's decision. payloadHash must match the approval being decided.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "decision",
        "payloadHash"
      ],
      "properties": {
        "decision": {
          "type": "string",
          "enum": [
            "approve",
            "reject"
          ]
        },
        "payloadHash": {
          "$ref": "#/$defs/PayloadHash"
        }
      }
    },
    "ApprovalUpdated": {
      "description": "An approval card changed state (decided on any device, expired, executed): clients replace their copy.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "approval"
      ],
      "properties": {
        "type": {
          "const": "approval_updated"
        },
        "approval": {
          "$ref": "#/$defs/Approval"
        }
      }
    },
    "DeviceEvent": {
      "description": "GET /v1/events: a text/event-stream of these for all devices of the account, discriminated by `type`. Carries ids and states, never message text.",
      "oneOf": [
        {
          "$ref": "#/$defs/ApprovalRequested"
        },
        {
          "$ref": "#/$defs/ApprovalUpdated"
        }
      ]
    },
    "ConnectionKind": {
      "type": "string",
      "enum": [
        "email",
        "telegram",
        "clickup",
        "slack",
        "whatsapp_business"
      ]
    },
    "ConnectionStatus": {
      "type": "string",
      "enum": [
        "active",
        "needs_reauth",
        "disabled"
      ]
    },
    "ConnectionSummary": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "kind",
        "status",
        "createdAt"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "kind": {
          "$ref": "#/$defs/ConnectionKind"
        },
        "status": {
          "$ref": "#/$defs/ConnectionStatus"
        },
        "createdAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    },
    "TriageLabel": {
      "type": "string",
      "enum": [
        "pending",
        "important",
        "routine",
        "ignored"
      ]
    },
    "InboundEvent": {
      "description": "Something that arrived through a connection. Content stays on the server; the client fetches details by id.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "connectionId",
        "kind",
        "receivedAt",
        "triage"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "connectionId": {
          "$ref": "#/$defs/Id"
        },
        "kind": {
          "$ref": "#/$defs/ConnectionKind"
        },
        "receivedAt": {
          "$ref": "#/$defs/Timestamp"
        },
        "triage": {
          "$ref": "#/$defs/TriageLabel"
        }
      }
    },
    "ProviderKind": {
      "type": "string",
      "enum": [
        "anthropic",
        "openai",
        "openai_compatible"
      ]
    },
    "ModelPurpose": {
      "type": "string",
      "enum": [
        "chat",
        "voice",
        "triage"
      ]
    },
    "CredentialInput": {
      "description": "Adding the user's own provider key. baseUrl only for openai_compatible (https).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "apiKey"
      ],
      "properties": {
        "kind": {
          "$ref": "#/$defs/ProviderKind"
        },
        "apiKey": {
          "type": "string",
          "minLength": 1,
          "maxLength": 512
        },
        "baseUrl": {
          "type": "string",
          "maxLength": 2048
        }
      }
    },
    "CredentialSummary": {
      "description": "A stored key as the client sees it: never the key, only its last characters.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "kind",
        "baseUrl",
        "hint",
        "status",
        "verifiedAt",
        "createdAt"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/Id"
        },
        "kind": {
          "$ref": "#/$defs/ProviderKind"
        },
        "baseUrl": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 2048
        },
        "hint": {
          "type": "string",
          "maxLength": 8
        },
        "status": {
          "type": "string",
          "enum": [
            "valid",
            "invalid"
          ]
        },
        "verifiedAt": {
          "$ref": "#/$defs/Timestamp"
        },
        "createdAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    },
    "AddedCredential": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "credential",
        "models"
      ],
      "properties": {
        "credential": {
          "$ref": "#/$defs/CredentialSummary"
        },
        "models": {
          "type": "array",
          "maxItems": 500,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        }
      }
    },
    "ModelProfileInput": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "purpose",
        "credentialId",
        "model"
      ],
      "properties": {
        "purpose": {
          "$ref": "#/$defs/ModelPurpose"
        },
        "credentialId": {
          "$ref": "#/$defs/Id"
        },
        "model": {
          "type": "string",
          "pattern": "^[\\x21-\\x7e]{1,200}$"
        }
      }
    },
    "ModelProfile": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "purpose",
        "credentialId",
        "model",
        "updatedAt"
      ],
      "properties": {
        "purpose": {
          "$ref": "#/$defs/ModelPurpose"
        },
        "credentialId": {
          "$ref": "#/$defs/Id"
        },
        "model": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "updatedAt": {
          "$ref": "#/$defs/Timestamp"
        }
      }
    }
  }
} as const;
