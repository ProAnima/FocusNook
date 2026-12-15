//! The tools FocusNook shows to external agents. Input schemas come from the shared
//! contract `contracts/assistant/planner-tools` (one contract for the assistant and for
//! MCP, ADR 0017), with `$ref`s inlined because MCP clients expect self-contained schemas.

use serde_json::{json, Map, Value};

const CONTRACT: &str =
    include_str!("../../../contracts/assistant/planner-tools/planner-tools.schema.json");

/// Which switch in the app's settings allows a write tool.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteArea {
    PlanItems,
    Notes,
    Reminders,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Read,
    Write(WriteArea),
}

pub struct ToolSpec {
    pub name: &'static str,
    pub title: &'static str,
    /// `$defs` entry of the contract that describes the input.
    pub input_def: &'static str,
    pub access: Access,
    pub description: &'static str,
    /// Whether the agent needs today's local date to use the tool well.
    pub dated: bool,
}

/// Edits and deletes are not offered at all (ADR 0017): agents add, they do not change
/// what the person wrote.
pub const TOOLS: [ToolSpec; 6] = [
    ToolSpec {
        name: "plan_items_list",
        title: "List planned tasks",
        input_def: "PlanItemsListInput",
        access: Access::Read,
        description: "List the tasks planned in FocusNook between two local dates, inclusive (YYYY-MM-DD). At most 366 days.",
        dated: true,
    },
    ToolSpec {
        name: "reminders_list",
        title: "List reminders",
        input_def: "RemindersListInput",
        access: Access::Read,
        description: "List FocusNook reminders that fire between two UTC moments (ISO 8601 with Z).",
        dated: false,
    },
    ToolSpec {
        name: "notes_search",
        title: "Search notes",
        input_def: "NotesSearchInput",
        access: Access::Read,
        description: "Find FocusNook text notes that contain the query (case-insensitive). Returns a short snippet of each.",
        dated: false,
    },
    ToolSpec {
        name: "plan_items_create",
        title: "Add a task",
        input_def: "PlanItemsCreateInput",
        access: Access::Write(WriteArea::PlanItems),
        description: "Add a task to the person's FocusNook plan for a local date (YYYY-MM-DD). Use a short title in the person's language. The task syncs to their other devices.",
        dated: true,
    },
    ToolSpec {
        name: "notes_create",
        title: "Add a note",
        input_def: "NotesCreateInput",
        access: Access::Write(WriteArea::Notes),
        description: "Add a text note to FocusNook. The optional title becomes the first line.",
        dated: false,
    },
    ToolSpec {
        name: "reminders_create",
        title: "Add a reminder",
        input_def: "RemindersCreateInput",
        access: Access::Write(WriteArea::Reminders),
        description: "Add a FocusNook reminder. triggerAtLocal is the person's wall-clock time, YYYY-MM-DDTHH:MM, without an offset; FocusNook converts it. It must be in the future.",
        dated: true,
    },
];

pub fn find(name: &str) -> Option<&'static ToolSpec> {
    TOOLS.iter().find(|tool| tool.name == name)
}

/// The MCP `tools` array. `allowed` says which write switches are on; `today` is a
/// sentence about the local date and offset, added to tools that take dates.
pub fn list(allowed: impl Fn(WriteArea) -> bool, today: Option<&str>) -> Result<Value, String> {
    let defs = contract_defs()?;
    let mut tools = Vec::new();
    for tool in TOOLS.iter() {
        if let Access::Write(area) = tool.access {
            if !allowed(area) {
                continue;
            }
        }
        tools.push(describe(tool, &defs, today)?);
    }
    Ok(Value::Array(tools))
}

fn describe(
    tool: &ToolSpec,
    defs: &Map<String, Value>,
    today: Option<&str>,
) -> Result<Value, String> {
    let schema = defs
        .get(tool.input_def)
        .ok_or_else(|| format!("contract has no {}", tool.input_def))?;
    let mut schema = inline_refs(schema, defs, 0)?;
    if let Some(object) = schema.as_object_mut() {
        object.remove("description");
    }
    let description = match (tool.dated, today) {
        (true, Some(today)) => format!("{} {today}", tool.description),
        _ => tool.description.to_string(),
    };
    let read_only = tool.access == Access::Read;
    Ok(json!({
        "name": tool.name,
        "title": tool.title,
        "description": description,
        "inputSchema": schema,
        "annotations": {
            "title": tool.title,
            "readOnlyHint": read_only,
            "destructiveHint": false,
            "idempotentHint": read_only,
            "openWorldHint": false
        }
    }))
}

fn contract_defs() -> Result<Map<String, Value>, String> {
    let contract: Value =
        serde_json::from_str(CONTRACT).map_err(|e| format!("contract is not JSON: {e}"))?;
    contract
        .get("$defs")
        .and_then(Value::as_object)
        .cloned()
        .ok_or_else(|| "contract has no $defs".to_string())
}

fn inline_refs(value: &Value, defs: &Map<String, Value>, depth: usize) -> Result<Value, String> {
    if depth > 16 {
        return Err("contract $ref nesting is too deep".to_string());
    }
    match value {
        Value::Object(object) => {
            if let Some(Value::String(reference)) = object.get("$ref") {
                let name = reference
                    .strip_prefix("#/$defs/")
                    .ok_or_else(|| format!("unsupported $ref {reference}"))?;
                let target = defs
                    .get(name)
                    .ok_or_else(|| format!("contract has no {name}"))?;
                return inline_refs(target, defs, depth + 1);
            }
            let mut out = Map::new();
            for (key, inner) in object {
                out.insert(key.clone(), inline_refs(inner, defs, depth + 1)?);
            }
            Ok(Value::Object(out))
        }
        Value::Array(items) => items
            .iter()
            .map(|inner| inline_refs(inner, defs, depth + 1))
            .collect::<Result<Vec<_>, _>>()
            .map(Value::Array),
        other => Ok(other.clone()),
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn names(list: &Value) -> Vec<String> {
        list.as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap().to_string())
            .collect()
    }

    #[test]
    fn read_only_by_default() {
        let list = list(|_| false, None).unwrap();
        assert_eq!(
            names(&list),
            ["plan_items_list", "reminders_list", "notes_search"]
        );
        assert!(list
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["annotations"]["readOnlyHint"] == true));
    }

    #[test]
    fn each_switch_adds_its_tool_only() {
        let list = list(|area| area == WriteArea::Reminders, None).unwrap();
        assert_eq!(
            names(&list),
            [
                "plan_items_list",
                "reminders_list",
                "notes_search",
                "reminders_create"
            ]
        );
    }

    #[test]
    fn schemas_are_self_contained_and_follow_the_contract() {
        let list = list(|_| true, Some("Today is 2026-12-15.")).unwrap();
        let text = serde_json::to_string(&list).unwrap();
        assert!(!text.contains("$ref"));
        let create = &list[3];
        assert_eq!(create["name"], "plan_items_create");
        assert_eq!(
            create["inputSchema"]["required"],
            json!(["title", "planDate"])
        );
        assert_eq!(
            create["inputSchema"]["properties"]["planDate"]["format"],
            "date"
        );
        assert!(create["description"]
            .as_str()
            .unwrap()
            .ends_with("Today is 2026-12-15."));
        let reminder = &list[5];
        assert_eq!(
            reminder["inputSchema"]["required"],
            json!(["title", "triggerAtLocal"])
        );
        assert!(!list[2]["description"].as_str().unwrap().contains("Today"));
    }

    #[test]
    fn every_tool_has_a_contract_entry() {
        let defs = contract_defs().unwrap();
        for tool in TOOLS.iter() {
            assert!(defs.contains_key(tool.input_def), "{}", tool.input_def);
            assert!(find(tool.name).is_some());
        }
        assert!(find("plan_items_delete").is_none());
    }
}
