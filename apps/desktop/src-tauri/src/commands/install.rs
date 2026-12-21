use crate::setup_choice::{self, SetupChoice};

/// The language picked in the Windows installer, when the person changed it there
/// (`inst-handoff`). The window decides whether it is new (`src/shared/startupLocale.ts`).
#[tauri::command]
pub(crate) fn read_setup_choice() -> Option<SetupChoice> {
    setup_choice::read_beside_app()
}
