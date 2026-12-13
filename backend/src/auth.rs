use crate::models::{AppState, AuthenticatedUserResponse, UserAccount};
use axum::{
    body::Body,
    extract::State,
    http::{header, HeaderMap, Request, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use sqlx::{FromRow, SqlitePool};

const SESSION_LIFETIME_SECONDS: i64 = 30 * 24 * 60 * 60;

#[derive(Debug, FromRow)]
pub(crate) struct AuthenticatedSession {
    pub(crate) id: String,
    pub(crate) role: String,
}

pub(crate) fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .filter(|token| !token.trim().is_empty())
}

pub(crate) fn has_authorization_header(headers: &HeaderMap) -> bool {
    headers.contains_key(header::AUTHORIZATION)
}

pub(crate) async fn authenticate_headers(
    pool: &SqlitePool,
    headers: &HeaderMap,
) -> Result<Option<AuthenticatedSession>, sqlx::Error> {
    let Some(token) = bearer_token(headers) else {
        return Ok(None);
    };

    sqlx::query_as::<_, AuthenticatedSession>(
        "SELECT users.id, users.role FROM user_sessions JOIN users ON users.id = user_sessions.user_id WHERE user_sessions.token = ? AND user_sessions.expires_at > ?",
    )
    .bind(token)
    .bind(chrono::Utc::now().timestamp())
    .fetch_optional(pool)
    .await
}

pub(crate) async fn create_session(
    pool: &SqlitePool,
    user_id: &str,
) -> Result<String, sqlx::Error> {
    let token = uuid::Uuid::new_v4().to_string();
    let expires_at = chrono::Utc::now().timestamp() + SESSION_LIFETIME_SECONDS;

    sqlx::query("DELETE FROM user_sessions WHERE expires_at <= ?")
        .bind(chrono::Utc::now().timestamp())
        .execute(pool)
        .await?;

    sqlx::query("INSERT INTO user_sessions (token, user_id, expires_at) VALUES (?, ?, ?)")
        .bind(&token)
        .bind(user_id)
        .bind(expires_at)
        .execute(pool)
        .await?;

    Ok(token)
}

pub(crate) fn authenticated_response(
    user: UserAccount,
    session_token: String,
) -> AuthenticatedUserResponse {
    AuthenticatedUserResponse {
        user,
        session_token,
    }
}

pub(crate) async fn require_admin(
    State(app_state): State<AppState>,
    request: Request<Body>,
    next: Next,
) -> Response {
    authorize_request(app_state, request, next, &["admin"]).await
}

pub(crate) async fn require_staff_or_admin(
    State(app_state): State<AppState>,
    request: Request<Body>,
    next: Next,
) -> Response {
    authorize_request(app_state, request, next, &["staff", "admin"]).await
}

async fn authorize_request(
    app_state: AppState,
    request: Request<Body>,
    next: Next,
    allowed_roles: &[&str],
) -> Response {
    match authenticate_headers(&app_state.pool, request.headers()).await {
        Ok(Some(session)) if allowed_roles.contains(&session.role.as_str()) => {
            next.run(request).await
        }
        Ok(Some(_)) => auth_error(StatusCode::FORBIDDEN, "Akses tidak diizinkan"),
        Ok(None) => auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        ),
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi: {err}");
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            )
        }
    }
}

pub(crate) fn auth_error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

pub(crate) async fn logout_session(
    State(pool): State<SqlitePool>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let Some(token) = bearer_token(&headers) else {
        return StatusCode::NO_CONTENT.into_response();
    };

    match sqlx::query("DELETE FROM user_sessions WHERE token = ?")
        .bind(token)
        .execute(&pool)
        .await
    {
        Ok(_) => StatusCode::NO_CONTENT.into_response(),
        Err(err) => {
            eprintln!("Gagal mengakhiri sesi pengguna: {err}");
            auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal mengakhiri sesi pengguna",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{authenticate_headers, create_session};
    use axum::http::{header, HeaderMap, HeaderValue};
    use sqlx::sqlite::SqlitePoolOptions;

    #[tokio::test]
    async fn created_session_authenticates_user_and_rejects_expired_token() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("Database tes SQLite harus dapat dibuat");
        sqlx::query("CREATE TABLE users (id TEXT PRIMARY KEY, role TEXT NOT NULL)")
            .execute(&pool)
            .await
            .expect("Tabel pengguna tes harus dapat dibuat");
        sqlx::query(
            "CREATE TABLE user_sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)",
        )
        .execute(&pool)
        .await
        .expect("Tabel sesi tes harus dapat dibuat");
        sqlx::query("INSERT INTO users (id, role) VALUES ('admin-1', 'admin')")
            .execute(&pool)
            .await
            .expect("Pengguna tes harus dapat disimpan");

        let token = create_session(&pool, "admin-1")
            .await
            .expect("Sesi tes harus dapat dibuat");
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {token}"))
                .expect("Header Bearer tes harus valid"),
        );

        let authenticated = authenticate_headers(&pool, &headers)
            .await
            .expect("Pemeriksaan sesi harus berhasil")
            .expect("Token yang masih aktif harus terautentikasi");
        assert_eq!(authenticated.id, "admin-1");
        assert_eq!(authenticated.role, "admin");

        sqlx::query("UPDATE user_sessions SET expires_at = 0 WHERE token = ?")
            .bind(&token)
            .execute(&pool)
            .await
            .expect("Sesi tes harus dapat kedaluwarsa");
        assert!(authenticate_headers(&pool, &headers)
            .await
            .expect("Pemeriksaan sesi kedaluwarsa harus berhasil")
            .is_none());
    }
}
