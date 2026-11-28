//! Project export (zip the project folder) and import (unzip into a new project folder).

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use anyhow::{anyhow, bail, Context, Result};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::{db, paths};

const DB: &str = "project.db";
const MAX_ENTRIES: usize = 100_000;
const MAX_DB: u64 = 1024 * 1024 * 1024;
/// More than any real project; stops a zip that unpacks without end.
const MAX_UNPACKED: u64 = 20 * 1024 * 1024 * 1024;

/// Zips `root` as "<folder name>/project.db" and "<folder name>/assets/…". `snapshot` writes a consistent copy of the
/// open database to the path it is given.
pub fn export(
    root: &Path,
    zip_path: &Path,
    snapshot: impl FnOnce(&Path) -> Result<()>,
) -> Result<()> {
    if zip_path.starts_with(root) {
        bail!("Save the export outside the project folder.");
    }
    // Project folders and export files share the ".alisketra" ending, and one place cannot hold both under one name.
    if zip_path.is_dir() {
        bail!("A folder with this name is already there (probably a project folder). Choose another name or place.");
    }
    let folder = root
        .file_name()
        .and_then(|n| n.to_str())
        .context("This folder name cannot be used.")?;
    let mut part = zip_path.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let mut db_copy = part.as_os_str().to_owned();
    db_copy.push(".db");
    let db_copy = PathBuf::from(db_copy);

    let result = (|| -> Result<()> {
        let _ = fs::remove_file(&db_copy);
        snapshot(&db_copy)?;
        let mut zip = ZipWriter::new(File::create(&part)?);
        add_file(&mut zip, &db_copy, &format!("{folder}/{DB}"))?;
        add_folder(&mut zip, &root.join("assets"), &format!("{folder}/assets"))?;
        zip.finish()?.sync_all()?;
        // The finished file replaces an older export only now.
        fs::rename(&part, zip_path)?;
        Ok(())
    })();
    let _ = fs::remove_file(&db_copy);
    let _ = fs::remove_file(&part);
    result
}

fn add_file(zip: &mut ZipWriter<File>, file: &Path, name: &str) -> Result<()> {
    // Compressed picture formats do not get smaller; storing them is much faster.
    let method = if matches!(
        paths::extension(file).as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif"
    ) {
        CompressionMethod::Stored
    } else {
        CompressionMethod::Deflated
    };
    let mut source =
        File::open(file).with_context(|| format!("Could not read {}", file.display()))?;
    let large = source.metadata()?.len() >= u32::MAX as u64;
    zip.start_file(
        name,
        SimpleFileOptions::default()
            .compression_method(method)
            .large_file(large),
    )?;
    io::copy(&mut source, zip)?;
    Ok(())
}

fn add_folder(zip: &mut ZipWriter<File>, folder: &Path, name: &str) -> Result<()> {
    if !folder.is_dir() {
        return Ok(());
    }
    let mut entries = fs::read_dir(folder)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let kind = entry.file_type()?;
        let Some(file_name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        // Names the import would refuse (".DS_Store" is fine, "a:b" on macOS is not) are left out.
        if !paths::is_plain_name(&file_name) {
            continue;
        }
        let inner = format!("{name}/{file_name}");
        if kind.is_dir() {
            add_folder(zip, &entry.path(), &inner)?;
        } else if kind.is_file() {
            add_file(zip, &entry.path(), &inner)?;
        }
    }
    Ok(())
}

/// The folder inside the zip that holds project.db: "" or "<name>/".
fn project_prefix(names: &[String]) -> Result<String> {
    let mut found: Vec<&str> = names
        .iter()
        .filter(|n| !n.starts_with("__MACOSX/"))
        .filter_map(|n| n.strip_suffix(DB))
        .filter(|p| p.is_empty() || (p.ends_with('/') && p.matches('/').count() == 1))
        .collect();
    found.dedup();
    match found.as_slice() {
        [prefix] => Ok((*prefix).to_string()),
        [] => bail!("This zip does not contain an Alisketra project."),
        _ => bail!("This zip contains more than one project."),
    }
}

/// A zip with its project located inside it.
fn open_project_zip(zip_path: &Path) -> Result<(ZipArchive<File>, String)> {
    let file =
        File::open(zip_path).with_context(|| format!("Could not read {}", zip_path.display()))?;
    let zip = ZipArchive::new(file)
        .map_err(|e| anyhow!("This file is damaged or is not an Alisketra project ({e})."))?;
    if zip.len() > MAX_ENTRIES {
        bail!("This zip has too many files to be a project.");
    }
    let names: Vec<String> = zip.file_names().map(String::from).collect();
    let prefix = project_prefix(&names)?;
    Ok((zip, prefix))
}

/// The id of the project in an export file: what tells whether the user already has this project.
pub fn project_id(zip_path: &Path) -> Result<String> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let (mut zip, prefix) = open_project_zip(zip_path)?;
    let copy = std::env::temp_dir().join(format!(
        "alisketra-peek-{}-{}.db",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let result = (|| -> Result<String> {
        let mut entry = zip.by_name(&format!("{prefix}{DB}"))?;
        let mut file = File::create(&copy)?;
        if io::copy(&mut (&mut entry).take(MAX_DB + 1), &mut file)? > MAX_DB {
            bail!("The database in this file is too large to be a project.");
        }
        drop(file);
        db::connect(&copy, false)?
            .query_row("SELECT id FROM project LIMIT 1", [], |row| row.get(0))
            .context("This file does not contain an Alisketra project.")
    })();
    let _ = fs::remove_file(&copy);
    result
}

/// Unpacks a project zip into a new folder inside `parent` and returns that folder. Only project.db and files under
/// assets/ are taken; anything that tries to leave the folder is ignored.
pub fn import(zip_path: &Path, parent: &Path) -> Result<PathBuf> {
    let (mut zip, prefix) = open_project_zip(zip_path)?;

    let from_prefix = prefix.trim_end_matches('/');
    let name = if from_prefix.is_empty() {
        zip_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
    } else {
        from_prefix
    };
    let name = name.strip_suffix(paths::PROJECT_SUFFIX).unwrap_or(name);
    let target = paths::create_unique_project_folder(parent, &paths::safe_stem(name))?;
    match unpack(&mut zip, &prefix, &target) {
        Ok(()) => Ok(target),
        Err(e) => {
            // The folder was created just now by this import.
            let _ = fs::remove_dir_all(&target);
            Err(e)
        }
    }
}

fn unpack(zip: &mut ZipArchive<File>, prefix: &str, target: &Path) -> Result<()> {
    fs::create_dir_all(target.join("assets"))?;
    let mut left = MAX_UNPACKED;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index)?;
        let Some(relative) = entry.name().strip_prefix(prefix).map(String::from) else {
            continue;
        };
        // 0o120000 marks a symbolic link: never recreated.
        let link = entry.unix_mode().is_some_and(|m| m & 0o170000 == 0o120000);
        if entry.is_dir() || link {
            continue;
        }
        let out = if relative == DB {
            target.join(DB)
        } else if paths::is_asset_path(&relative) {
            paths::asset_file(target, &relative)?
        } else {
            continue;
        };
        if let Some(folder) = out.parent() {
            fs::create_dir_all(folder)?;
        }
        let mut file = File::create(&out)?;
        let written = io::copy(&mut (&mut entry).take(left + 1), &mut file)?;
        file.flush()?;
        if written > left {
            bail!("This zip unpacks to more than a project can hold.");
        }
        left -= written;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_zip(path: &Path, files: &[(&str, &str)]) {
        let mut zip = ZipWriter::new(File::create(path).unwrap());
        for (name, content) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(content.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn export_then_import_gives_the_same_files() {
        let dir = crate::testdir::new("zip");
        let root = dir.join("Show.alisketra");
        fs::create_dir_all(root.join("assets/images")).unwrap();
        fs::write(root.join("assets/images/a.png"), [0u8, 1, 2, 255]).unwrap();
        fs::write(root.join("assets/images/b.svg"), "<svg/>".repeat(500)).unwrap();
        fs::write(root.join("stray.txt"), "not part of a project").unwrap();
        let zip = dir.join("out.zip");
        export(&root, &zip, |copy| Ok(fs::write(copy, "database")?)).unwrap();
        export(&root, &zip, |copy| Ok(fs::write(copy, "database")?)).unwrap(); // overwrites
        assert_eq!(
            fs::read_dir(&dir).unwrap().count(),
            2,
            "no temporary files stay behind"
        );

        let imports = dir.join("imports");
        let first = import(&zip, &imports).unwrap();
        let second = import(&zip, &imports).unwrap();
        assert_eq!(first.file_name().unwrap(), "Show.alisketra");
        assert_eq!(second.file_name().unwrap(), "Show (2).alisketra");
        for file in ["assets/images/a.png", "assets/images/b.svg"] {
            assert_eq!(
                fs::read(first.join(file)).unwrap(),
                fs::read(root.join(file)).unwrap()
            );
        }
        assert_eq!(fs::read_to_string(first.join(DB)).unwrap(), "database");
        assert!(!first.join("stray.txt").exists());
    }

    #[test]
    fn an_export_onto_a_folder_is_refused_and_leaves_it_alone() {
        let dir = crate::testdir::new("zip-onto-folder");
        let root = dir.join("Show.alisketra");
        let other = dir.join("exports").join("Show.alisketra");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(other.join("assets")).unwrap();
        let error = export(&root, &other, |copy| Ok(fs::write(copy, "db")?)).unwrap_err();
        assert!(error.to_string().contains("folder with this name"));
        assert!(other.join("assets").is_dir());
    }

    #[test]
    fn both_file_endings_hold_the_same_and_name_their_project() {
        let dir = crate::testdir::new("zip-formats");
        let root = dir.join("Show.alisketra");
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("assets/a.png"), "picture").unwrap();
        let database = |copy: &Path| -> Result<()> {
            let connection = db::connect(copy, true)?;
            connection.execute_batch(
                "CREATE TABLE project (id TEXT); INSERT INTO project VALUES ('abc-123');",
            )?;
            Ok(())
        };
        fs::create_dir_all(dir.join("exports")).unwrap();
        let own = dir.join("exports/Show.alisketra");
        let plain = dir.join("exports/Show.zip");
        export(&root, &own, database).unwrap();
        export(&root, &plain, database).unwrap();
        for file in [&own, &plain] {
            assert_eq!(project_id(file).unwrap(), "abc-123");
            let imported = import(file, &dir.join("imports")).unwrap();
            assert_eq!(
                fs::read_to_string(imported.join("assets/a.png")).unwrap(),
                "picture"
            );
        }
        write_zip(&dir.join("junk.zip"), &[("project.db", "not a database")]);
        assert!(project_id(&dir.join("junk.zip")).is_err());
    }

    #[test]
    fn an_export_into_the_project_is_refused() {
        let dir = crate::testdir::new("zip-inside");
        assert!(export(&dir, &dir.join("assets/out.zip"), |_| Ok(())).is_err());
    }

    #[test]
    fn entries_cannot_escape_the_new_folder() {
        let dir = crate::testdir::new("zip-slip");
        let zip = dir.join("evil.zip");
        write_zip(
            &zip,
            &[
                ("P.alisketra/project.db", "db"),
                ("P.alisketra/assets/../../escaped.txt", "x"),
                ("P.alisketra/assets/..\\..\\escaped2.txt", "x"),
                ("../escaped3.txt", "x"),
                ("P.alisketra/run.exe", "x"),
                ("P.alisketra/assets/ok.png", "ok"),
            ],
        );
        let imports = dir.join("imports");
        let target = import(&zip, &imports).unwrap();
        assert!(target.join("assets/ok.png").is_file());
        assert!(!target.join("run.exe").exists());
        for name in ["escaped.txt", "escaped2.txt", "escaped3.txt"] {
            assert!(
                !dir.join(name).exists() && !imports.join(name).exists(),
                "{name}"
            );
        }
    }

    #[test]
    fn a_zip_without_a_project_creates_nothing() {
        let dir = crate::testdir::new("zip-none");
        let zip = dir.join("photos.zip");
        write_zip(&zip, &[("a.png", "x"), ("deep/er/project.db", "x")]);
        assert!(import(&zip, &dir.join("imports")).is_err());
        assert!(!dir.join("imports").exists());
        fs::write(dir.join("text.zip"), "hello").unwrap();
        assert!(import(&dir.join("text.zip"), &dir.join("imports")).is_err());
    }

    #[test]
    fn a_zip_of_the_folder_contents_takes_its_name_from_the_file() {
        let dir = crate::testdir::new("zip-flat");
        let zip = dir.join("My Reel.alisketra.zip");
        write_zip(&zip, &[("project.db", "db")]);
        let target = import(&zip, &dir.join("imports")).unwrap();
        assert_eq!(target.file_name().unwrap(), "My Reel.alisketra");
    }
}
