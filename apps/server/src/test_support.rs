//! Test fixtures: configuration, application state and throwaway PostgreSQL databases.
//!
//! Database tests run when `FOCUSNOOK_TEST_DATABASE_URL` points at a server
//! (`postgres://user:pass@host:port/postgres`): each test creates its own database, runs
//! the migrations and drops it at the end. Without the variable they are skipped, unless
//! `FOCUSNOOK_REQUIRE_DB_TESTS=1` (CI) makes a missing database a failure.
use crate::config::Config;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use sqlx::postgres::PgPoolOptions;
use sqlx::{Connection, Executor, PgConnection};

pub const TEST_INTERNAL_SECRET: &str = "internal-secret-for-tests-0123456789abcdef";

pub fn test_config(database_url: &str, internal_secret: Option<&str>) -> AppResult<Config> {
    Ok(Config {
        admin_token: "admin-token-for-tests".into(),
        admin_web_password: "web-password-for-tests".into(),
        bind_addr: "127.0.0.1:0".parse()?,
        database_url: database_url.into(),
        encryption_key: vec![7; 32],
        internal_secret: internal_secret.map(str::to_string),
        max_blob_bytes: 1024 * 1024,
        max_operation_payload_bytes: 64 * 1024,
        max_ops_per_exchange: 100,
        max_request_body_bytes: 4 * 1024 * 1024,
        legal_identity: None,
        public_base_url: "http://localhost".into(),
        token_pepper: vec![9; 32],
    })
}

/// State whose pool never connects: for requests rejected before any query.
pub fn state_without_database(internal_secret: Option<&str>) -> AppResult<AppState> {
    let url = "postgres://nobody:nothing@127.0.0.1:1/none";
    let pool = PgPoolOptions::new().connect_lazy(url)?;
    AppState::with_pool(test_config(url, internal_secret)?, pool)
}

pub struct TestDatabase {
    pub state: AppState,
    admin_url: String,
    name: String,
}

impl TestDatabase {
    /// None when database tests are not configured here (see the module docs).
    pub async fn create(internal_secret: Option<&str>) -> AppResult<Option<Self>> {
        let Ok(admin_url) = std::env::var("FOCUSNOOK_TEST_DATABASE_URL") else {
            if std::env::var("FOCUSNOOK_REQUIRE_DB_TESTS").is_ok_and(|value| value == "1") {
                return Err(AppError::Config(
                    "FOCUSNOOK_TEST_DATABASE_URL is required".into(),
                ));
            }
            return Ok(None);
        };
        let name = format!("fn_server_test_{}", uuid::Uuid::now_v7().simple());
        admin_exec(&admin_url, &format!("CREATE DATABASE {name}")).await?;
        let url = database_url(&admin_url, &name)?;
        let state = AppState::connect(test_config(&url, internal_secret)?).await?;
        Ok(Some(Self {
            state,
            admin_url,
            name,
        }))
    }

    pub async fn drop_database(self) -> AppResult<()> {
        self.state.pool.close().await;
        admin_exec(
            &self.admin_url,
            &format!("DROP DATABASE {} WITH (FORCE)", self.name),
        )
        .await
    }
}

fn database_url(admin_url: &str, name: &str) -> AppResult<String> {
    let (base, _) = admin_url
        .rsplit_once('/')
        .ok_or_else(|| AppError::Config("FOCUSNOOK_TEST_DATABASE_URL has no database".into()))?;
    Ok(format!("{base}/{name}"))
}

async fn admin_exec(admin_url: &str, sql: &str) -> AppResult<()> {
    let mut connection = PgConnection::connect(admin_url).await?;
    connection.execute(sql).await?;
    connection.close().await?;
    Ok(())
}
