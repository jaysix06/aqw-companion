//! The browser extension's files, built into the app so it can write them out for you.
pub const FILES: &[(&str, &str)] = &[
    ("manifest.json", include_str!("../../extension/manifest.json")),
    ("capture.js", include_str!("../../extension/capture.js")),
    ("bridge.js", include_str!("../../extension/bridge.js")),
    ("popup.html", include_str!("../../extension/popup.html")),
    ("popup.js", include_str!("../../extension/popup.js")),
    ("background.js", include_str!("../../extension/background.js")),
    ("README.txt", include_str!("../../extension/README.txt")),
];
