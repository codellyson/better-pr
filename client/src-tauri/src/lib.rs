use std::{sync::Mutex, time::Duration};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State, Url};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;

/// Set WEAVER_SERVER when building to point the app at another Weaver server.
const SERVER: &str = match option_env!("WEAVER_SERVER") {
    Some(server) => server,
    None => "https://weaver.passalong.dev",
};

struct Weaver {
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
    keyring::Entry::new("com.kreativekorna.weaver", SERVER).map_err(text)
}

fn offline(_: reqwest::Error) -> String {
    format!("No answer from {SERVER}. Check your connection.")
}

/// The page may only reach the API: nothing else gets the session attached.
fn api_url(path: &str) -> Result<Url, String> {
    let server = Url::parse(SERVER).map_err(text)?;
    let url = server.join(path).map_err(text)?;
    if url.origin() != server.origin() || !url.path().starts_with("/api/") {
        return Err("Not a Weaver API path".into());
    }
    Ok(url)
}

#[tauri::command]
async fn api(weaver: State<'_, Weaver>, path: String, method: String, body: Option<Value>) -> Result<Reply, String> {
    let method = method.parse::<reqwest::Method>().map_err(text)?;
    let mut request = weaver.http.request(method, api_url(&path)?);
    let token = weaver.token.lock().unwrap().clone();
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
fn sign_in(app: AppHandle, weaver: State<'_, Weaver>, provider: String) -> Result<(), String> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(text)?;
    let verifier = URL_SAFE_NO_PAD.encode(random);
    let mut url = Url::parse(SERVER).map_err(text)?;
    url.set_path("/auth/desktop");
    url.query_pairs_mut().append_pair("provider", &provider).append_pair("challenge", &challenge(&verifier));
    *weaver.verifier.lock().unwrap() = Some(verifier);
    app.opener().open_url(url, None::<&str>).map_err(text)
}

#[tauri::command]
fn cancel_sign_in(weaver: State<'_, Weaver>) {
    *weaver.verifier.lock().unwrap() = None;
}

#[tauri::command]
fn sign_out(weaver: State<'_, Weaver>) -> Result<(), String> {
    *weaver.token.lock().unwrap() = None;
    match keychain()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(text(error)),
    }
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

/// What `weaver://auth?code=…` or `weaver://auth?error=…` brings back, and nothing else a link might carry.
fn answer_from(url: &Url) -> Option<Result<String, String>> {
    if url.scheme() != "weaver" || url.host_str() != Some("auth") {
        return None;
    }
    url.query_pairs().find_map(|(key, value)| match key.as_ref() {
        "code" => Some(Ok(value.into_owned())),
        "error" => Some(Err(value.into_owned())),
        _ => None,
    })
}

async fn finish_sign_in(app: &AppHandle, code: String, verifier: String) -> Result<(), String> {
    let weaver = app.state::<Weaver>();
    let mut request = weaver
        .http
        .post(format!("{SERVER}/auth/desktop/token"))
        .json(&json!({ "code": code, "verifier": verifier }));
    // Signed in already: the account joins this session instead of starting another.
    let current = weaver.token.lock().unwrap().clone();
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
        *weaver.token.lock().unwrap() = Some(token.into());
    }
    Ok(())
}

fn open_link(app: &AppHandle, url: &Url) {
    let Some(answer) = answer_from(url) else { return };
    // A link this app did not ask for must not sign anyone in, and each request is answered once.
    let Some(verifier) = app.state::<Weaver>().verifier.lock().unwrap().take() else { return };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = match answer {
            Ok(code) => finish_sign_in(&app, code, verifier).await,
            Err(reason) => Err(reason),
        };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
        let _ = app.emit("sign-in", result.err());
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .manage(Weaver {
            http: reqwest::Client::builder().timeout(Duration::from_secs(60)).build().expect("http client"),
            token: Mutex::new(keychain().and_then(|entry| entry.get_password().map_err(text)).ok()),
            verifier: Mutex::new(None),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| event.urls().iter().for_each(|url| open_link(&handle, url)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api, sign_in, cancel_sign_in, sign_out])
        .run(tauri::generate_context!())
        .expect("error while running Weaver");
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
        assert_eq!(code("weaver://auth?code=abc"), Some(Ok("abc".into())));
        assert_eq!(code("weaver://auth?error=cancelled"), Some(Err("cancelled".into())));
        assert_eq!(code("weaver://other?code=abc"), None);
        assert_eq!(code("weaver://auth"), None);
    }

    #[test]
    fn challenge_matches_the_pkce_example() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
}
