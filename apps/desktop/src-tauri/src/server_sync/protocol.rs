// Тела запросов /v1/* — общие с сервером типы из planner-sync (P1): переименование
// поля на одной стороне ломает сборку другой, а не формат на проводе.
pub(crate) use planner_sync::protocol::RemoteOperation;
pub(super) use planner_sync::protocol::{
    AccountAuthRequest, AccountAuthResponse, ClientOperation, DeleteAccountRequest,
    RegisterDeviceRequest, RegisterDeviceResponse, SyncEventResponse, SyncExchangeRequest,
    SyncExchangeResponse, UploadBlobResponse,
};
use serde::Deserialize;

// Типы только desktop: вход команды Tauri, сессия аккаунта и строка журнала.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerAccountRegistration {
    pub(super) display_name: String,
    pub(super) email: String,
    pub(super) password: String,
    pub(super) privacy_accepted: bool,
}

pub(super) struct ServerAccountSession {
    pub(super) email: String,
    pub(super) display_name: String,
    pub(super) user_id: String,
}

#[derive(Clone)]
pub(crate) struct LocalOperation {
    pub(crate) operation_id: String,
    pub(crate) device_id: String,
    pub(crate) entity_type: String,
    pub(crate) entity_id: String,
    pub(crate) op: String,
    pub(crate) patch: String,
    pub(crate) hlc: String,
    pub(crate) schema_version: i32,
}
