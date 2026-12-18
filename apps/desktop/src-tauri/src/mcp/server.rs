//! Named-pipe server for `focusnook-mcp`. The pipe accepts local clients only, and its
//! DACL grants access to the current Windows user alone: the OS user is the boundary
//! (ADR 0017). Each connection carries one request line and one response line.

use super::dispatch::{self, Call, Change, ToolError};
use super::local_time::SystemClock;
use super::store::EntryKind;
use super::{McpState, CHANGED_EVENT};
use crate::commands::trigger_server_sync;
use crate::{db, profiles, sync_log};
use focusnook_mcp::pipe::{self, ErrorCode, PipeOp, PipeRequest, PipeResponse, MAX_LINE_BYTES};
use std::ffi::c_void;
use std::io;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
use tokio::time::timeout;

const READ_TIMEOUT: Duration = Duration::from_secs(5);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(2);

pub(crate) fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        match serve(app).await {
            Ok(()) => {}
            // Another FocusNook of this user already serves the pipe, or the ACL could not
            // be built: agents get "not running", the app works as usual.
            Err(err) => log::warn!("mcp: pipe server stopped: {err}"),
        }
    });
}

async fn serve(app: AppHandle) -> io::Result<()> {
    let name = pipe::pipe_name(&pipe::current_user_key());
    let security = acl::OwnerOnly::new()?;
    let mut server = create(&name, &security, true)?;
    log::info!("mcp: pipe server started");
    loop {
        server.connect().await?;
        let next = create(&name, &security, false)?;
        let client = std::mem::replace(&mut server, next);
        let app = app.clone();
        tauri::async_runtime::spawn(async move { handle(app, client).await });
    }
}

fn create(name: &str, security: &acl::OwnerOnly, first: bool) -> io::Result<NamedPipeServer> {
    let mut options = ServerOptions::new();
    options
        .first_pipe_instance(first)
        .reject_remote_clients(true);
    // SAFETY: `security` owns a valid SECURITY_ATTRIBUTES whose descriptor lives until
    // `security` is dropped, which happens only after the server loop ends.
    unsafe { options.create_with_security_attributes_raw(name, security.as_ptr()) }
}

async fn handle(app: AppHandle, mut stream: NamedPipeServer) {
    let line = match timeout(READ_TIMEOUT, read_request(&mut stream)).await {
        Ok(Ok(Some(line))) => line,
        _ => return,
    };
    let response = match serde_json::from_str::<PipeRequest>(&line) {
        Ok(request) if request.v == pipe::PROTOCOL_VERSION => {
            let handle = app.clone();
            tauri::async_runtime::spawn_blocking(move || execute(&handle, request.op))
                .await
                .unwrap_or_else(|_| error(ToolError::internal()))
        }
        _ => PipeResponse::Error {
            code: ErrorCode::BadRequest,
            message: "Unsupported request; update focusnook-mcp to match FocusNook.".into(),
        },
    };
    let Ok(mut reply) = serde_json::to_string(&response) else {
        return;
    };
    reply.push('\n');
    if stream.write_all(reply.as_bytes()).await.is_ok() {
        let _ = stream.flush().await;
        // Wait for the client to read and close, so the reply is not cut off.
        let mut probe = [0u8; 1];
        let _ = timeout(CLOSE_TIMEOUT, stream.read(&mut probe)).await;
    }
}

async fn read_request(stream: &mut NamedPipeServer) -> io::Result<Option<String>> {
    let mut reader = BufReader::new(stream.take(MAX_LINE_BYTES as u64 + 1));
    let mut line = String::new();
    reader.read_line(&mut line).await?;
    Ok((line.len() <= MAX_LINE_BYTES && !line.trim().is_empty()).then_some(line))
}

fn execute(app: &AppHandle, op: PipeOp) -> PipeResponse {
    let tool = match &op {
        PipeOp::ListTools => "tools/list".to_string(),
        PipeOp::CallTool { name, .. } => name.clone(),
    };
    match run(app, op) {
        Ok((result, change)) => {
            log::debug!("mcp: {tool} ok");
            after_change(app, change);
            PipeResponse::Ok { result }
        }
        Err(err) => {
            log::debug!("mcp: {tool} refused: {:?}", err.code);
            error(err)
        }
    }
}

fn run(app: &AppHandle, op: PipeOp) -> Result<(serde_json::Value, Change), ToolError> {
    let profiles_state = app.state::<profiles::ProfilesState>();
    let locked = || ToolError {
        code: ErrorCode::Locked,
        message: "FocusNook is locked. Ask the person to unlock it, then try again.".into(),
    };
    if profiles::is_session_locked(&profiles_state).map_err(|_| ToolError::internal())? {
        return Err(locked());
    }
    let db = app.state::<db::Db>();
    let mut conn = db.0.lock().map_err(|_| ToolError::internal())?;
    let (client, name, arguments) = match op {
        PipeOp::ListTools => {
            return dispatch::list_tools(&conn, &SystemClock).map(|tools| (tools, Change::None))
        }
        PipeOp::CallTool {
            client,
            name,
            arguments,
        } => (client, name, arguments),
    };
    let profile_id = profiles::active_profile_id(&profiles_state).map_err(|_| locked())?;
    let hlc = app.state::<sync_log::HlcClockState>();
    let mut clock = hlc.0.lock().map_err(|_| ToolError::internal())?;
    let state = app.state::<McpState>();
    let mut rate = state.rate.lock().map_err(|_| ToolError::internal())?;
    let client = pipe::sanitize_client_name(&client);
    let call = Call {
        conn: &mut conn,
        clock: &mut clock,
        profile_id: &profile_id,
        time: &SystemClock,
        rate: &mut rate,
        now_millis: crate::now_millis(),
        client: &client,
    };
    dispatch::call_tool(call, &name, arguments)
}

fn after_change(app: &AppHandle, change: Change) {
    let Change::Added(kind) = change else {
        return;
    };
    let _ = app.emit(CHANGED_EVENT, ());
    if kind == EntryKind::Reminder {
        let _ = app.emit("reminders-changed", ());
    }
    trigger_server_sync(app);
}

fn error(err: ToolError) -> PipeResponse {
    PipeResponse::Error {
        code: err.code,
        message: err.message,
    }
}

mod acl {
    //! A security descriptor that lets only the current user's SID open the pipe.

    use super::c_void;
    use std::io;
    use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, HANDLE};
    use windows_sys::Win32::Security::Authorization::{
        ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
        SDDL_REVISION_1,
    };
    use windows_sys::Win32::Security::{
        GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY,
        TOKEN_USER,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    pub(super) struct OwnerOnly {
        descriptor: PSECURITY_DESCRIPTOR,
        attributes: Box<SECURITY_ATTRIBUTES>,
    }

    // SAFETY: the descriptor is created once, never mutated, and only read by
    // CreateNamedPipeW; it is freed once, in Drop.
    unsafe impl Send for OwnerOnly {}
    unsafe impl Sync for OwnerOnly {}

    impl OwnerOnly {
        pub(super) fn new() -> io::Result<Self> {
            let sid = current_user_sid()?;
            let sddl: Vec<u16> = format!("D:P(A;;GA;;;{sid})")
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            // SAFETY: `sddl` is NUL-terminated UTF-16; the out pointer is valid.
            let ok = unsafe {
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    sddl.as_ptr(),
                    SDDL_REVISION_1,
                    &mut descriptor,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            let attributes = Box::new(SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor,
                bInheritHandle: 0,
            });
            Ok(Self {
                descriptor,
                attributes,
            })
        }

        pub(super) fn as_ptr(&self) -> *mut c_void {
            &*self.attributes as *const SECURITY_ATTRIBUTES as *mut c_void
        }
    }

    impl Drop for OwnerOnly {
        fn drop(&mut self) {
            // SAFETY: allocated by ConvertStringSecurityDescriptorToSecurityDescriptorW.
            unsafe { LocalFree(self.descriptor) };
        }
    }

    fn current_user_sid() -> io::Result<String> {
        let mut token: HANDLE = std::ptr::null_mut();
        // SAFETY: the pseudo-handle of the current process needs no closing; `token` is
        // a valid out pointer and is closed below.
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let result = sid_of_token(token);
        // SAFETY: `token` was opened above.
        unsafe { CloseHandle(token) };
        result
    }

    fn sid_of_token(token: HANDLE) -> io::Result<String> {
        let mut needed = 0u32;
        // SAFETY: a size query with a null buffer is the documented first call.
        unsafe { GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed) };
        // u64 storage keeps TOKEN_USER (pointer-aligned) correctly aligned.
        let mut buffer = vec![0u64; (needed as usize).div_ceil(8)];
        // SAFETY: `buffer` holds at least `needed` bytes.
        let ok = unsafe {
            GetTokenInformation(
                token,
                TokenUser,
                buffer.as_mut_ptr().cast(),
                needed,
                &mut needed,
            )
        };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: on success the buffer starts with a TOKEN_USER whose SID points inside it.
        let user = unsafe { &*(buffer.as_ptr() as *const TOKEN_USER) };
        let mut text: *mut u16 = std::ptr::null_mut();
        // SAFETY: the SID is valid while `buffer` lives; `text` is freed with LocalFree.
        if unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) } == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: ConvertSidToStringSidW returns a NUL-terminated UTF-16 string.
        let sid = unsafe {
            let len = (0..).take_while(|&i| *text.add(i) != 0).count();
            let value = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
            LocalFree(text.cast());
            value
        };
        Ok(sid)
    }
}
