use crate::feedback::{self, FeedbackError};

#[tauri::command]
pub(crate) async fn submit_feedback(
    message: String,
    reply_to: Option<String>,
) -> Result<Option<String>, FeedbackError> {
    feedback::submit(message, reply_to).await
}
