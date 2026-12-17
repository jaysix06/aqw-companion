//! Cuts an AQW Wiki (wikidot) page down to its article and makes it safe to show.
//!
//! Wiki links become `#wiki:/slug` so the app opens them itself; links to other sites are
//! dropped (their text stays); scripts, styles and ads are removed by the sanitizer.

use std::borrow::Cow;

use scraper::{Html, Selector};

pub const WIKI_HOST: &str = "aqwwiki.wikidot.com";

/// A page slug made safe to put in a URL path, or None if nothing usable is left.
pub fn safe_slug(raw: &str) -> Option<String> {
    let s = raw.trim().split(['#', '?']).next()?.trim_start_matches('/').to_ascii_lowercase();
    let ok = !s.is_empty() && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':' | '/'));
    ok.then_some(s).filter(|s| !s.contains("//") && !s.contains(".."))
}

fn wiki_link(href: &str) -> Option<String> {
    let path = href
        .strip_prefix("http://aqwwiki.wikidot.com")
        .or_else(|| href.strip_prefix("https://aqwwiki.wikidot.com"))
        .unwrap_or(href);
    if !path.starts_with('/') || path.starts_with("//") { return None; }
    safe_slug(path).map(|s| format!("#wiki:/{s}"))
}

fn image_src(src: &str) -> Option<String> {
    if let Some(rest) = src.strip_prefix("http://") { return Some(format!("https://{rest}")); }
    if src.starts_with("https://") { return Some(src.to_string()); }
    if src.starts_with('/') && !src.starts_with("//") { return Some(format!("https://{WIKI_HOST}{src}")); }
    None
}

pub fn sanitize(fragment: &str) -> String {
    ammonia::Builder::default()
        .url_relative(ammonia::UrlRelative::PassThrough)
        .link_rel(None)
        .attribute_filter(|el, attr, value| match (el, attr) {
            ("a", "href") => wiki_link(value).map(Cow::Owned),
            ("img", "src") => image_src(value).map(Cow::Owned),
            _ => Some(Cow::Borrowed(value)),
        })
        .clean(fragment)
        .to_string()
}

/// Title and cleaned article HTML from a full wiki page.
pub fn extract(page_html: &str) -> Option<(String, String)> {
    let doc = Html::parse_document(page_html);
    let title_sel = Selector::parse("#page-title").ok()?;
    let body_sel = Selector::parse("#page-content").ok()?;
    let body = doc.select(&body_sel).next()?;
    let title = doc.select(&title_sel).next().map(|t| t.text().collect::<String>().trim().to_string()).unwrap_or_default();
    Some((title, sanitize(&body.inner_html()).trim().to_string()))
}
