//! `alisketra-asset://`: shows pictures from open projects and the actor library. The URL carries the workspace folder
//! and the asset path, separated by a line break (see src/platform/tauri.ts).

use std::borrow::Cow;

use percent_encoding::percent_decode_str;
use tauri::http::{header, Request, Response, StatusCode};

use crate::db::Workspaces;
use crate::paths;

pub const SCHEME: &str = "alisketra-asset";

fn mime(extension: &str) -> Option<&'static str> {
    Some(match extension {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

fn read(workspaces: &Workspaces, path: &str) -> Option<(&'static str, Vec<u8>)> {
    let decoded = percent_decode_str(path.trim_start_matches('/'))
        .decode_utf8()
        .ok()?;
    let (root, relative) = decoded.split_once('\n')?;
    // Only files of a workspace that is open right now, and only below its assets folder.
    let file = paths::asset_file(&workspaces.root(root).ok()?, relative).ok()?;
    let kind = mime(&paths::extension(&file))?;
    Some((kind, std::fs::read(file).ok()?))
}

pub fn respond(
    workspaces: &Workspaces,
    request: &Request<Vec<u8>>,
) -> Response<Cow<'static, [u8]>> {
    let found = read(workspaces, request.uri().path());
    let response = match found {
        Some((kind, bytes)) => Response::builder()
            .header(header::CONTENT_TYPE, kind)
            // An SVG from an imported project must not run scripts or load anything.
            .header(
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; style-src 'unsafe-inline'",
            )
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .body(Cow::Owned(bytes)),
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Cow::Borrowed(&[][..])),
    };
    response.unwrap_or_else(|_| Response::new(Cow::Borrowed(&[][..])))
}
