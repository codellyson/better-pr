mod notify;

use std::{sync::Mutex, time::Duration};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State, Url, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

/// Set BETTER_PR_SERVER when building to point the app at another better-pr server.
const SERVER: &str = match option_env!("BETTER_PR_SERVER") {
    Some(server) => server,
    None => "https://better-pr.kreativekorna.com",
};

struct Shell {
    http: reqwest::Client,
    token: Mutex<Option<String>>,
    /// The secret half of a sign-in waiting in the browser. Only its hash leaves the app,
    /// so a code caught by another app is useless to it.
    verifier: Mutex<Option<String>>,
}

#[derive(Serialize)]
struct Reply {
    status: u16,
    body: Value,
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

/// One Keychain item per server, so a local build never sends a live session elsewhere.
fn keychain() -> Result<keyring::Entry, String> {
    keyring::Entry::new("com.kreativekorna.better-pr", SERVER).map_err(text)
}

fn offline(_: reqwest::Error) -> String {
    format!("No answer from {SERVER}. Check your connection.")
}

/// The page may only reach the API: nothing else gets the session attached.
fn api_url(path: &str) -> Result<Url, String> {
    let server = Url::parse(SERVER).map_err(text)?;
    let url = server.join(path).map_err(text)?;
    if url.origin() != server.origin() || !url.path().starts_with("/api/") {
        return Err("Not a better-pr API path".into());
    }
    Ok(url)
}

#[tauri::command]
async fn api(shell: State<'_, Shell>, path: String, method: String, body: Option<Value>) -> Result<Reply, String> {
    let method = method.parse::<reqwest::Method>().map_err(text)?;
    let mut request = shell.http.request(method, api_url(&path)?);
    let token = shell.token.lock().unwrap().clone();
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(offline)?;
    Ok(Reply { status: response.status().as_u16(), body: response.json().await.unwrap_or(Value::Null) })
}

#[tauri::command]
fn sign_in(app: AppHandle, shell: State<'_, Shell>, provider: String) -> Result<(), String> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(text)?;
    let verifier = URL_SAFE_NO_PAD.encode(random);
    let mut url = Url::parse(SERVER).map_err(text)?;
    url.set_path("/auth/desktop");
    url.query_pairs_mut().append_pair("provider", &provider).append_pair("challenge", &challenge(&verifier));
    *shell.verifier.lock().unwrap() = Some(verifier);
    app.opener().open_url(url, None::<&str>).map_err(text)
}

#[tauri::command]
fn cancel_sign_in(shell: State<'_, Shell>) {
    *shell.verifier.lock().unwrap() = None;
}

#[tauri::command]
fn sign_out(shell: State<'_, Shell>) -> Result<(), String> {
    *shell.token.lock().unwrap() = None;
    match keychain()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(text(error)),
    }
}

#[tauri::command]
fn opens_at_login(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(text)
}

#[tauri::command]
fn set_opens_at_login(app: AppHandle, on: bool) -> Result<(), String> {
    let login = app.autolaunch();
    if on { login.enable() } else { login.disable() }.map_err(text)
}

#[tauri::command]
async fn newer_version(app: AppHandle) -> Result<Option<String>, String> {
    let update = app.updater().map_err(text)?.check().await.map_err(text)?;
    Ok(update.map(|update| update.version))
}

/// Installs whatever is newest now, which may be newer than what the page offered.
#[tauri::command]
async fn update(app: AppHandle) -> Result<(), String> {
    if let Some(update) = app.updater().map_err(text)?.check().await.map_err(text)? {
        update.download_and_install(|_, _| {}, || {}).await.map_err(text)?;
    }
    // Started at login, the app would otherwise come back with its window hidden.
    let mut env = app.env();
    env.args_os.truncate(1);
    app.cleanup_before_exit();
    tauri::process::restart(&env)
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// How the login item starts the app: running, with its window closed.
const IN_BACKGROUND: &str = "--in-background";

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

/// What `better-pr://auth?code=…` or `better-pr://auth?error=…` brings back, and nothing else a link might carry.
fn answer_from(url: &Url) -> Option<Result<String, String>> {
    if url.scheme() != "better-pr" || url.host_str() != Some("auth") {
        return None;
    }
    url.query_pairs().find_map(|(key, value)| match key.as_ref() {
        "code" => Some(Ok(value.into_owned())),
        "error" => Some(Err(value.into_owned())),
        _ => None,
    })
}

async fn finish_sign_in(app: &AppHandle, code: String, verifier: String) -> Result<(), String> {
    let shell = app.state::<Shell>();
    let mut request = shell
        .http
        .post(format!("{SERVER}/auth/desktop/token"))
        .json(&json!({ "code": code, "verifier": verifier }));
    // Signed in already: the account joins this session instead of starting another.
    let current = shell.token.lock().unwrap().clone();
    if let Some(token) = current {
        request = request.bearer_auth(token);
    }
    let response = request.send().await.map_err(offline)?;
    let connected = response.status().is_success();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if !connected {
        return Err(body["error"].as_str().unwrap_or("failed").into());
    }
    if let Some(token) = body["token"].as_str() {
        keychain()?.set_password(token).map_err(text)?;
        *shell.token.lock().unwrap() = Some(token.into());
    }
    Ok(())
}

fn open_link(app: &AppHandle, url: &Url) {
    let Some(answer) = answer_from(url) else { return };
    // A link this app did not ask for must not sign anyone in, and each request is answered once.
    let Some(verifier) = app.state::<Shell>().verifier.lock().unwrap().take() else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = match answer {
            Ok(code) => finish_sign_in(&app, code, verifier).await,
            Err(reason) => Err(reason),
        };
        show(&app);
        let _ = app.emit("sign-in", result.err());
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![IN_BACKGROUND])))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Shell {
            http: reqwest::Client::builder().timeout(Duration::from_secs(60)).build().expect("http client"),
            token: Mutex::new(keychain().and_then(|entry| entry.get_password().map_err(text)).ok()),
            verifier: Mutex::new(None),
        })
        .setup(|app| {
            if !std::env::args().any(|arg| arg == IN_BACKGROUND) {
                show(app.handle());
            }
            notify::listen(app.handle().clone());
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| event.urls().iter().for_each(|url| open_link(&handle, url)));
            Ok(())
        })
        // Closing the window keeps the app in the Dock, so notifications still arrive. Quit ends it.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![api, sign_in, cancel_sign_in, sign_out, notify::may_notify, notify::notify, opens_at_login, set_opens_at_login, newer_version, update])
        .build(tauri::generate_context!())
        .expect("error while running better-pr")
        .run(|app, event| {
            if let tauri::RunEvent::Reopen { .. } = event {
                show(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_api_paths_get_the_session() {
        assert!(api_url("/api/review?provider=gitlab").is_ok());
        for path in ["/auth/desktop", "/api/../auth/start", "https://example.com/api/x", "//example.com/api/x"] {
            assert!(api_url(path).is_err(), "{path}");
        }
    }

    #[test]
    fn reads_answers_only_from_the_sign_in_link() {
        let code = |url: &str| answer_from(&Url::parse(url).unwrap());
        assert_eq!(code("better-pr://auth?code=abc"), Some(Ok("abc".into())));
        assert_eq!(code("better-pr://auth?error=cancelled"), Some(Err("cancelled".into())));
        assert_eq!(code("better-pr://other?code=abc"), None);
        assert_eq!(code("better-pr://auth"), None);
    }

    #[test]
    fn challenge_matches_the_pkce_example() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
}
