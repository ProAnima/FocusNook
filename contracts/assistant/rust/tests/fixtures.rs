//! Contract tests, Rust side (AS-F2): every fixture in `contracts/assistant/fixtures`
//! deserializes into its generated type and serializes back to the same JSON; every
//! fixture directly under `invalid/` is rejected. `invalid/schema-only/` holds cases that
//! only schema validation catches (numeric ranges: typify does not enforce them); the
//! TypeScript side rejects those too. The TypeScript side reads the same files
//! (`apps/assistant/src/contracts/contracts.test.ts`).
use focusnook_assistant_contracts::{api, planner_tools};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

type Check = fn(&Value) -> Result<Value, String>;

fn roundtrip<T: DeserializeOwned + Serialize>(value: &Value) -> Result<Value, String> {
    let typed: T = serde_json::from_value(value.clone()).map_err(|err| err.to_string())?;
    serde_json::to_value(&typed).map_err(|err| err.to_string())
}

/// `group/TypeName` → the generated type. A fixture directory without an entry fails.
fn registry() -> BTreeMap<&'static str, Check> {
    let mut checks: BTreeMap<&'static str, Check> = BTreeMap::new();
    checks.insert("api/Me", roundtrip::<api::Me>);
    checks.insert("api/ApiError", roundtrip::<api::ApiError>);
    checks.insert(
        "api/ConversationSummary",
        roundtrip::<api::ConversationSummary>,
    );
    checks.insert(
        "api/ConversationMessage",
        roundtrip::<api::ConversationMessage>,
    );
    checks.insert("api/UserTurnRequest", roundtrip::<api::UserTurnRequest>);
    checks.insert("api/TurnEvent", roundtrip::<api::TurnEvent>);
    checks.insert("api/DeviceEvent", roundtrip::<api::DeviceEvent>);
    checks.insert("api/Approval", roundtrip::<api::Approval>);
    checks.insert("api/ApprovalDecision", roundtrip::<api::ApprovalDecision>);
    checks.insert("api/ConnectionSummary", roundtrip::<api::ConnectionSummary>);
    checks.insert("api/InboundEvent", roundtrip::<api::InboundEvent>);
    checks.insert("api/CredentialInput", roundtrip::<api::CredentialInput>);
    checks.insert("api/CredentialSummary", roundtrip::<api::CredentialSummary>);
    checks.insert("api/AddedCredential", roundtrip::<api::AddedCredential>);
    checks.insert("api/ModelProfileInput", roundtrip::<api::ModelProfileInput>);
    checks.insert("api/ModelProfile", roundtrip::<api::ModelProfile>);
    checks.insert(
        "planner-tools/PlanItem",
        roundtrip::<planner_tools::PlanItem>,
    );
    checks.insert(
        "planner-tools/PlanItemResult",
        roundtrip::<planner_tools::PlanItemResult>,
    );
    checks.insert(
        "planner-tools/PlanItemsListInput",
        roundtrip::<planner_tools::PlanItemsListInput>,
    );
    checks.insert(
        "planner-tools/PlanItemsListOutput",
        roundtrip::<planner_tools::PlanItemsListOutput>,
    );
    checks.insert(
        "planner-tools/PlanItemsCreateInput",
        roundtrip::<planner_tools::PlanItemsCreateInput>,
    );
    checks.insert(
        "planner-tools/PlanItemsMoveInput",
        roundtrip::<planner_tools::PlanItemsMoveInput>,
    );
    checks.insert(
        "planner-tools/PlanItemsSetStatusInput",
        roundtrip::<planner_tools::PlanItemsSetStatusInput>,
    );
    checks.insert(
        "planner-tools/PlanItemsRenameInput",
        roundtrip::<planner_tools::PlanItemsRenameInput>,
    );
    checks.insert(
        "planner-tools/NotesSearchInput",
        roundtrip::<planner_tools::NotesSearchInput>,
    );
    checks.insert(
        "planner-tools/NotesSearchOutput",
        roundtrip::<planner_tools::NotesSearchOutput>,
    );
    checks.insert(
        "planner-tools/NotesCreateInput",
        roundtrip::<planner_tools::NotesCreateInput>,
    );
    checks.insert(
        "planner-tools/NotesCreateOutput",
        roundtrip::<planner_tools::NotesCreateOutput>,
    );
    checks.insert(
        "planner-tools/Reminder",
        roundtrip::<planner_tools::Reminder>,
    );
    checks.insert(
        "planner-tools/RemindersListInput",
        roundtrip::<planner_tools::RemindersListInput>,
    );
    checks.insert(
        "planner-tools/RemindersListOutput",
        roundtrip::<planner_tools::RemindersListOutput>,
    );
    checks.insert(
        "planner-tools/RemindersCreateInput",
        roundtrip::<planner_tools::RemindersCreateInput>,
    );
    checks.insert(
        "planner-tools/ReminderResult",
        roundtrip::<planner_tools::ReminderResult>,
    );
    checks
}

fn fixtures_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures")
}

fn json_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).map_err(|err| format!("{}: {err}", dir.display()))? {
        let path = entry.map_err(|err| err.to_string())?.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            files.push(path);
        }
    }
    files.sort();
    Ok(files)
}

fn read(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path).map_err(|err| format!("{}: {err}", path.display()))?;
    serde_json::from_str(&text).map_err(|err| format!("{}: {err}", path.display()))
}

/// Every `fixtures/<group>/<Type>` directory, as `group/Type`.
fn fixture_types() -> Result<Vec<String>, String> {
    let mut types = Vec::new();
    for group in ["api", "planner-tools"] {
        let dir = fixtures_root().join(group);
        for entry in fs::read_dir(&dir).map_err(|err| format!("{}: {err}", dir.display()))? {
            let entry = entry.map_err(|err| err.to_string())?;
            types.push(format!("{group}/{}", entry.file_name().to_string_lossy()));
        }
    }
    types.sort();
    Ok(types)
}

#[test]
fn every_fixture_directory_has_a_generated_type() -> Result<(), String> {
    let registry = registry();
    let missing: Vec<String> = fixture_types()?
        .into_iter()
        .filter(|name| !registry.contains_key(name.as_str()))
        .collect();
    assert!(
        missing.is_empty(),
        "no Rust type registered for {missing:?}"
    );
    Ok(())
}

#[test]
fn valid_fixtures_roundtrip_through_the_generated_types() -> Result<(), String> {
    let mut failures = Vec::new();
    for (name, check) in registry() {
        let files = json_files(&fixtures_root().join(name))?;
        assert!(!files.is_empty(), "{name}: no valid fixture");
        for file in files {
            let value = read(&file)?;
            match check(&value) {
                Ok(back) if back == value => {}
                Ok(back) => failures.push(format!("{}: serialized back as {back}", file.display())),
                Err(err) => failures.push(format!("{}: {err}", file.display())),
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    Ok(())
}

#[test]
fn invalid_fixtures_are_rejected_by_the_generated_types() -> Result<(), String> {
    let mut accepted = Vec::new();
    for (name, check) in registry() {
        let dir = fixtures_root().join(name).join("invalid");
        if !dir.exists() {
            continue;
        }
        for file in json_files(&dir)? {
            if check(&read(&file)?).is_ok() {
                accepted.push(file.display().to_string());
            }
        }
    }
    assert!(
        accepted.is_empty(),
        "accepted invalid fixtures: {accepted:?}"
    );
    Ok(())
}
