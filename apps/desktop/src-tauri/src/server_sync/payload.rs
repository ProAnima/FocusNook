use super::protocol::{ClientOperation, LocalOperation, RemoteOperation};
use crate::blob_crypto::{self, ContentError};
use planner_sync::crypto::{open_operation, seal_operation, OperationAad};
use serde_json::Value;

// Полезная нагрузка операции всегда шифруется ключом данных аккаунта (ADR 0012, X1) и
// привязана к своей операции через AAD (тип и id сущности, id операции): сервер не может
// переставить шифротекст на другую операцию. Открытого JSON на проводе больше нет ни в
// какую сторону: раньше операции без ключа уходили как есть, а нерасшифрованный payload
// принимался за открытый JSON — так сервер мог подсунуть клиенту любую операцию.
pub(super) fn encode_operation_payload(
    data_key: &str,
    operation: &LocalOperation,
) -> Result<String, ContentError> {
    let aad = OperationAad {
        entity_type: &operation.entity_type,
        entity_id: &operation.entity_id,
        operation_id: &operation.operation_id,
    };
    let key = blob_crypto::data_key(data_key)?;
    Ok(seal_operation(&key, aad, operation.patch.as_bytes())?)
}

/// The payload of an operation pulled from the server (or another device's journal).
/// An error here fails the sync cycle (as malformed JSON did before): the operation is not
/// applied and the cursor does not move. The error carries no content.
pub(crate) fn decode_remote(
    data_key: &str,
    operation: &RemoteOperation,
) -> Result<Value, ContentError> {
    let aad = OperationAad {
        entity_type: &operation.entity_type,
        entity_id: &operation.entity_id,
        operation_id: &operation.operation_id,
    };
    let key = blob_crypto::data_key(data_key)?;
    let json = open_operation(&key, aad, &operation.payload_ciphertext)?;
    serde_json::from_slice::<Value>(&json).or(Err(ContentError::NotJson))
}

#[cfg(feature = "cloud-providers")]
pub(crate) fn remote_operation_from_local(
    operation: &LocalOperation,
    data_key: &str,
) -> Result<RemoteOperation, String> {
    Ok(RemoteOperation {
        created_at: None,
        payload_key_id: None,
        payload_nonce: None,
        device_id: operation.device_id.clone(),
        entity_id: operation.entity_id.clone(),
        entity_type: operation.entity_type.clone(),
        hlc: operation.hlc.clone(),
        op: operation.op.clone(),
        operation_id: operation.operation_id.clone(),
        payload_ciphertext: encode_operation_payload(data_key, operation)?,
        schema_version: operation.schema_version,
    })
}

pub(super) fn client_operation(
    operation: &LocalOperation,
    data_key: &str,
) -> Result<ClientOperation, String> {
    Ok(ClientOperation {
        device_id: operation.device_id.clone(),
        entity_id: operation.entity_id.clone(),
        entity_type: operation.entity_type.clone(),
        hlc: operation.hlc.clone(),
        op: operation.op.clone(),
        operation_id: operation.operation_id.clone(),
        payload_ciphertext: encode_operation_payload(data_key, operation)?,
        payload_key_id: None,
        payload_nonce: None,
        schema_version: operation.schema_version,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use crate::blob_crypto::TEST_DATA_KEY;

    const OTHER_KEY: &str = "ff0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

    fn operation(patch: &str) -> LocalOperation {
        LocalOperation {
            operation_id: "op-1".to_string(),
            device_id: "desktop".to_string(),
            entity_type: "plan_item".to_string(),
            entity_id: "task-1".to_string(),
            op: "create".to_string(),
            patch: patch.to_string(),
            hlc: "2026-07-07T10:00:00.000Z-0000-desktop".to_string(),
            schema_version: 1,
        }
    }

    fn decode(key: &str, op: &LocalOperation, payload: &str) -> Result<Value, ContentError> {
        let remote = RemoteOperation {
            created_at: None,
            payload_key_id: None,
            payload_nonce: None,
            device_id: op.device_id.clone(),
            entity_id: op.entity_id.clone(),
            entity_type: op.entity_type.clone(),
            hlc: op.hlc.clone(),
            op: op.op.clone(),
            operation_id: op.operation_id.clone(),
            payload_ciphertext: payload.to_string(),
            schema_version: op.schema_version,
        };
        decode_remote(key, &remote)
    }

    #[test]
    fn payload_is_encrypted_and_round_trips() {
        let patch = serde_json::json!({"title": "Buy groceries", "status": "open"});
        let op = operation(&patch.to_string());
        let encoded = encode_operation_payload(TEST_DATA_KEY, &op).unwrap();
        assert!(!encoded.contains("Buy groceries"));
        assert_eq!(decode(TEST_DATA_KEY, &op, &encoded).unwrap(), patch);
    }

    #[test]
    fn plaintext_json_from_the_server_is_rejected() {
        let op = operation("{}");
        let forged = serde_json::json!({"status": "done"}).to_string();
        assert!(decode(TEST_DATA_KEY, &op, &forged).is_err());
    }

    #[test]
    fn wrong_key_or_another_operation_cannot_open_the_payload() {
        let op = operation(r#"{"title":"Buy groceries"}"#);
        let encoded = encode_operation_payload(TEST_DATA_KEY, &op).unwrap();
        assert!(decode(OTHER_KEY, &op, &encoded).is_err());
        let mut moved = op.clone();
        moved.operation_id = "op-2".to_string();
        let error = decode(TEST_DATA_KEY, &moved, &encoded).unwrap_err();
        assert!(!error.to_string().contains("Buy groceries"));
    }
}
