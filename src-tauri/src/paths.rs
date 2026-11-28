//! Names and paths that come from the front end or from a zip file are checked here before they touch the disk.

use std::path::{Path, PathBuf};

use anyhow::{bail, Result};

pub const PROJECT_SUFFIX: &str = ".alisketra";

/// Image types a project may hold. SVG is only written by the app itself (the example drawings).
pub const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

pub fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

/// A character that is not allowed in a file name on Windows or macOS.
fn forbidden(c: char) -> bool {
    c.is_control() || "<>:\"/\\|?*".contains(c)
}

/// One plain file or folder name: no separators, no drive letters, not "." or "..".
pub fn is_plain_name(name: &str) -> bool {
    !name.is_empty()
        && !name.chars().any(forbidden)
        && name != "."
        && name != ".."
        && !name.ends_with(['.', ' '])
        && !is_reserved(name)
}

/// Device names Windows treats specially, with or without an extension.
fn is_reserved(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || (stem.len() == 4
            && (stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.ends_with(|c: char| c.is_ascii_digit()))
}

/// Any text turned into a folder name stem (the same rules as `safeFolderName` in src/data/naming.ts).
pub fn safe_stem(name: &str) -> String {
    let spaced: String = name
        .chars()
        .map(|c| if forbidden(c) { ' ' } else { c })
        .collect();
    let joined = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = joined.chars().take(60).collect();
    let stem = short.trim_matches(['.', ' ']);
    if stem.is_empty() {
        "Untitled".into()
    } else if is_reserved(stem) {
        format!("_{stem}")
    } else {
        stem.into()
    }
}

/// A relative path inside a project: "assets/…" with "/" separators and plain names only.
pub fn is_asset_path(path: &str) -> bool {
    let mut parts = path.split('/');
    parts.next() == Some("assets") && {
        let rest: Vec<&str> = parts.collect();
        !rest.is_empty() && rest.iter().all(|p| is_plain_name(p))
    }
}

/// The file an asset path names inside `root`.
pub fn asset_file(root: &Path, relative: &str) -> Result<PathBuf> {
    if !is_asset_path(relative) {
        bail!("Not a file inside the project's assets: {relative}");
    }
    Ok(relative
        .split('/')
        .fold(root.to_path_buf(), |path, part| path.join(part)))
}

pub fn is_project_folder(path: &Path) -> bool {
    path.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
        n.len() > PROJECT_SUFFIX.len() && n.to_ascii_lowercase().ends_with(PROJECT_SUFFIX)
    })
}

/// Creates "<stem>.alisketra" (or "<stem> (2).alisketra", …) inside `parent`. Never reuses an existing folder.
pub fn create_unique_project_folder(parent: &Path, stem: &str) -> Result<PathBuf> {
    if !parent.is_absolute() {
        bail!("The projects folder must be a full path.");
    }
    std::fs::create_dir_all(parent)?;
    for n in 1..1000 {
        let number = if n == 1 {
            String::new()
        } else {
            format!(" ({n})")
        };
        let path = parent.join(format!("{stem}{number}{PROJECT_SUFFIX}"));
        match std::fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    bail!("There are too many projects with this name.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_paths_cannot_leave_the_project() {
        for good in [
            "assets/images/a.png",
            "assets/a.svg",
            "assets/places/Über (1).jpg",
        ] {
            assert!(is_asset_path(good), "{good}");
        }
        for bad in [
            "",
            "assets",
            "assets/",
            "project.db",
            "assets/../project.db",
            "assets/./a.png",
            "assets//a.png",
            "/assets/a.png",
            "C:/assets/a.png",
            "assets\\..\\a.png",
            "assets/images/..\\..\\a.png",
            "assets/a.png:stream",
            "assets/nul.png",
        ] {
            assert!(!is_asset_path(bad), "{bad}");
        }
    }

    #[test]
    fn any_text_becomes_a_safe_folder_name() {
        assert_eq!(safe_stem("Last Ride"), "Last Ride");
        assert_eq!(safe_stem("..\\..\\evil: \"x\"?"), "evil x");
        assert_eq!(safe_stem(" ... "), "Untitled");
        assert_eq!(safe_stem("con"), "_con");
        for text in ["a/b", "CON", "x.", "\u{7}", "LPT1.txt"] {
            assert!(is_plain_name(&safe_stem(text)), "{text}");
        }
    }

    #[test]
    fn the_macos_document_type_matches_the_file_association() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let association = &config["bundle"]["fileAssociations"][0];
        let plist = include_str!("../Info.plist");
        for value in [
            &association["ext"][0],
            &association["name"],
            &association["role"],
            &association["rank"],
            &association["exportedType"]["identifier"],
        ] {
            let value = value.as_str().unwrap();
            assert!(
                plist.contains(&format!("<string>{value}</string>")),
                "{value}"
            );
        }
        // A file type, never a package: Finder has to keep showing project folders as folders.
        assert_eq!(
            association["exportedType"]["conformsTo"],
            serde_json::json!(["public.data"])
        );
        assert!(!plist.contains("LSTypeIsPackage"));
    }

    #[test]
    fn only_alisketra_folders_are_projects() {
        assert!(is_project_folder(Path::new("/x/Show.alisketra")));
        assert!(!is_project_folder(Path::new("/x/Show")));
        assert!(!is_project_folder(Path::new("/x/.alisketra")));
    }
}
