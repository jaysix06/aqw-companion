//! The local receiver the browser extension sends your inventory to. It listens on this
//! PC only (127.0.0.1), takes requests from a browser extension with your pairing code,
//! and accepts at most 16 MB.

use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use tauri::{AppHandle, Emitter, Manager};

use crate::gear::{self, Gear, Reply, Upload};
use crate::store::now_iso;

type Out = (StatusCode, Json<Reply>);

/// Lets the extension read the reply. Only extension origins are echoed; web pages get nothing.
fn cors(h: &HeaderMap, out: impl IntoResponse) -> Response {
    let mut r = out.into_response();
    if let Some(o) = header(h, "origin").filter(|o| o.starts_with("chrome-extension://") || o.starts_with("moz-extension://")) {
        if let Ok(v) = HeaderValue::from_str(o) {
            let hs = r.headers_mut();
            hs.insert("access-control-allow-origin", v);
            hs.insert("access-control-allow-headers", HeaderValue::from_static("content-type, x-aqwc-code"));
            hs.insert("access-control-allow-methods", HeaderValue::from_static("GET, POST"));
            hs.insert("access-control-allow-private-network", HeaderValue::from_static("true"));
            hs.insert("vary", HeaderValue::from_static("origin"));
        }
    }
    r
}

async fn preflight(h: HeaderMap) -> Response { cors(&h, StatusCode::NO_CONTENT) }

fn header<'a>(h: &'a HeaderMap, name: &str) -> Option<&'a str> { h.get(name).and_then(|v| v.to_str().ok()) }

fn checked(app: &AppHandle, h: &HeaderMap) -> Result<(), Out> {
    let code = app.state::<Gear>().code();
    gear::check(header(h, "origin"), header(h, "host"), header(h, "x-aqwc-code"), &code)
        .map_err(|(s, r)| (StatusCode::from_u16(s).unwrap_or(StatusCode::FORBIDDEN), Json(r)))
}

async fn ping(State(app): State<AppHandle>, h: HeaderMap) -> Response { let out = ping_inner(&app, &h); cors(&h, out) }

fn ping_inner(app: &AppHandle, h: &HeaderMap) -> Out {
    if let Err(e) = checked(app, h) { return e; }
    (StatusCode::OK, Json(Reply { ok: true, message: "Paired with AQW Companion.".into(), total: 0, bank: 0, missing: 0 }))
}

async fn sync(State(app): State<AppHandle>, h: HeaderMap, body: Bytes) -> Response { let out = sync_inner(&app, &h, &body); cors(&h, out) }

fn sync_inner(app: &AppHandle, h: &HeaderMap, body: &[u8]) -> Out {
    if let Err(e) = checked(app, h) { return e; }
    let bad = |m: &str| (StatusCode::BAD_REQUEST, Json(Reply { ok: false, message: m.into(), total: 0, bank: 0, missing: 0 }));
    let Ok(up) = serde_json::from_slice::<Upload>(body) else { return bad("The extension sent something the app couldn't read.") };
    let parsed = match gear::read_upload(&up) { Ok(p) => p, Err(r) => return (StatusCode::BAD_REQUEST, Json(r)) };
    let gear = app.state::<Gear>();
    match gear.save(&parsed, "Account Manager", &now_iso()) {
        Ok(s) => {
            let _ = app.emit("gear-changed", ());
            let partial = s.reported_total.map(|t| format!(" The page says you have {t}, so some are missing.")).unwrap_or_default();
            (StatusCode::OK, Json(Reply { ok: true, message: format!("Synced {} items, {} of them in the bank.{partial}", s.total, s.bank), total: s.total, bank: s.bank, missing: s.reported_total.map_or(0, |t| t - s.total) }))
        }
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(Reply { ok: false, message: e, total: 0, bank: 0, missing: 0 })),
    }
}

#[derive(serde::Deserialize)]
struct WikiLink { url: String }

/// A wiki page the game opened in the browser: shown in the panel when the app can show it.
async fn wiki(State(app): State<AppHandle>, h: HeaderMap, body: Bytes) -> Response { let out = wiki_inner(&app, &h, &body); cors(&h, out) }

fn wiki_inner(app: &AppHandle, h: &HeaderMap, body: &[u8]) -> Out {
    if let Err(e) = checked(app, h) { return e; }
    let reply = |ok: bool, m: &str| (StatusCode::OK, Json(Reply { ok, message: m.into(), total: 0, bank: 0, missing: 0 }));
    let Ok(WikiLink { url }) = serde_json::from_slice::<WikiLink>(body) else { return reply(false, "The extension sent something the app couldn't read.") };
    // Not a wiki page, or no wiki data yet: the browser keeps the page.
    match app.state::<crate::store::Store>().open_link(&url) {
        Ok(Some(_)) => { crate::show_link(app, url); reply(true, "Shown in AQW Companion.") }
        Ok(None) => reply(false, "Not an AQW Wiki page."),
        Err(e) => reply(false, &e),
    }
}

pub fn router(app: AppHandle) -> Router {
    Router::new()
        .route("/ping", get(ping).options(preflight))
        .route("/sync", post(sync).options(preflight))
        .route("/wiki", post(wiki).options(preflight))
        .layer(DefaultBodyLimit::max(16 << 20))
        .with_state(app)
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let set = |why: Option<String>| {
            if let Some(w) = &why { crate::log::line(w); }
            if let Ok(mut r) = app.state::<Gear>().receiver.lock() { *r = why; }
        };
        let port = gear::port();
        match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => {
                set(None);
                if let Err(e) = axum::serve(l, router(app.clone())).await { set(Some(format!("The receiver stopped: {e}"))); }
            }
            Err(e) => set(Some(format!("Port {port} is in use by another program ({e}), so the extension can't reach the app."))),
        }
    });
}
