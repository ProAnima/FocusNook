//! JSON bodies of the sync server API (`apps/server/README.md`). The desktop client,
//! the server and `planner-bridge` (de)serialize these exact types.
//!
//! Compatibility rules:
//! - field names are camelCase on the wire;
//! - a field one side may omit is `Option` or has `#[serde(default)]`;
//! - optional fields the server used to send as `null` stay without
//!   `skip_serializing_if`, so the wire format does not change by accident.

use serde::{Deserialize, Serialize};

/// `POST /v1/accounts/register` and `POST /v1/accounts/login`. The password never
/// travels: the client sends the auth key derived from it (ADR 0012, `crypto`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountAuthRequest {
    pub email: String,
    /// Base64 of `crypto::PasswordKeys::auth_key`.
    pub auth_key: String,
    /// Register only: the new account's data key wrapped with the KEK.
    #[serde(default)]
    pub wrapped_data_key: Option<String>,
    /// Register only: `crypto::KDF_VERSION`.
    #[serde(default)]
    pub kdf_version: Option<u8>,
    pub display_name: Option<String>,
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    #[serde(default)]
    pub privacy_accepted: bool,
    #[serde(default)]
    pub privacy_policy_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountAuthResponse {
    pub device_token: String,
    pub email: String,
    pub display_name: String,
    pub user_id: String,
    /// The data key wrapped with the KEK, as stored at registration.
    pub wrapped_data_key: String,
    pub kdf_version: u8,
}

/// `DELETE /v1/accounts`: re-proves knowledge of the password.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteAccountRequest {
    pub auth_key: String,
}

/// Body of every error response. Clients branch on `error`, never on `message`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorBody {
    pub error: String,
    pub message: String,
}

/// `error` of a 409 from `/v1/accounts/login`: the account predates ADR 0012 (it has no
/// wrapped data key) and must be deleted by the operator and registered again.
pub const ACCOUNT_RESET_REQUIRED: &str = "account_reset_required";

/// `POST /v1/devices` (admin-issued user token).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDeviceRequest {
    pub device_id: String,
    pub display_name: String,
    pub platform: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDeviceResponse {
    /// RFC 3339, UTC.
    pub created_at: String,
    pub device_row_id: String,
    pub device_token: String,
}

/// `POST /v1/sync/exchange`: push local operations, pull remote ones after a cursor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncExchangeRequest {
    pub device_id: String,
    pub last_pulled_hlc: Option<String>,
    pub operations: Vec<ClientOperation>,
    pub profile_id: String,
}

/// An operation as a client uploads it. The payload is opaque to the server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientOperation {
    pub device_id: String,
    pub entity_id: String,
    pub entity_type: String,
    pub hlc: String,
    pub op: String,
    pub operation_id: String,
    pub payload_ciphertext: String,
    pub payload_key_id: Option<String>,
    pub payload_nonce: Option<String>,
    pub schema_version: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncExchangeResponse {
    pub accepted_count: i64,
    pub duplicate_count: i64,
    pub next_pull_hlc: Option<String>,
    pub operations: Vec<RemoteOperation>,
}

/// An operation as the server returns it. Clients also keep these in their own
/// journals, which is why the server-only fields are optional.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteOperation {
    /// RFC 3339, UTC; set by the server.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    pub device_id: String,
    pub entity_id: String,
    pub entity_type: String,
    pub hlc: String,
    pub op: String,
    pub operation_id: String,
    pub payload_ciphertext: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload_key_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload_nonce: Option<String>,
    pub schema_version: i32,
}

/// `GET /v1/sync/events`: long poll for "something changed".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncEventResponse {
    pub changed: bool,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub sequence: u64,
}

/// `POST /v1/blobs`: an encrypted attachment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadBlobRequest {
    pub blob_id: String,
    pub bytes_base64: String,
    pub content_type: String,
    pub profile_id: String,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadBlobResponse {
    pub blob_id: String,
    pub size_bytes: i64,
}

/// `GET /v1/blobs/{profileId}/{blobId}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadBlobResponse {
    #[serde(default)]
    pub blob_id: String,
    pub bytes_base64: String,
    pub content_type: String,
    pub sha256: String,
    pub size_bytes: i64,
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn exchange_request_uses_camel_case_and_keeps_null_options() {
        let request = SyncExchangeRequest {
            device_id: "d".into(),
            last_pulled_hlc: None,
            operations: vec![ClientOperation {
                device_id: "d".into(),
                entity_id: "e".into(),
                entity_type: "note".into(),
                hlc: "2026-07-06T19:22:10.100Z-0001-d".into(),
                op: "upsert".into(),
                operation_id: "o".into(),
                payload_ciphertext: "c".into(),
                payload_key_id: None,
                payload_nonce: None,
                schema_version: 1,
            }],
            profile_id: "p".into(),
        };
        let value = serde_json::to_value(&request).unwrap();
        assert_eq!(value["lastPulledHlc"], Value::Null);
        assert_eq!(value["operations"][0]["payloadKeyId"], Value::Null);
        assert_eq!(value["operations"][0]["schemaVersion"], json!(1));
        assert_eq!(
            serde_json::from_value::<SyncExchangeRequest>(value).unwrap(),
            request
        );
    }

    #[test]
    fn remote_operation_without_server_fields_round_trips_unchanged() {
        let stored = json!({
            "deviceId": "d", "entityId": "e", "entityType": "note",
            "hlc": "2026-07-06T19:22:10.100Z-0001-d", "op": "upsert",
            "operationId": "o", "payloadCiphertext": "c", "schemaVersion": 1
        });
        let operation: RemoteOperation = serde_json::from_value(stored.clone()).unwrap();
        assert_eq!(operation.created_at, None);
        assert_eq!(serde_json::to_value(&operation).unwrap(), stored);
    }

    #[test]
    fn auth_request_defaults_consent_fields_when_absent() {
        let request: AccountAuthRequest = serde_json::from_value(json!({
            "email": "a@example.test", "authKey": "a2V5", "displayName": null,
            "deviceId": "d", "deviceName": "FocusNook desktop", "platform": "windows"
        }))
        .unwrap();
        assert!(!request.privacy_accepted);
        assert_eq!(request.privacy_policy_version, None);
        assert_eq!(request.wrapped_data_key, None);
    }

    #[test]
    fn a_request_carrying_a_password_is_not_an_auth_request() {
        let old_client = json!({
            "email": "a@example.test", "password": "secret-pass", "displayName": null,
            "deviceId": "d", "deviceName": "FocusNook desktop", "platform": "windows"
        });
        assert!(serde_json::from_value::<AccountAuthRequest>(old_client).is_err());
    }
}
