pub mod api {
    typify::import_types!(schema = "../api/assistant-api.schema.json");
}
pub mod planner_tools {
    typify::import_types!(schema = "../planner-tools/planner-tools.schema.json");
}
