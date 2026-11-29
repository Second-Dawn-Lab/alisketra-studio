//! Files that belong to a ComfyUI on this computer: finding its model paths file, and removing the copies the app's
//! pictures leave behind in its folders.

use std::fs;
use std::path::{Path, PathBuf};

use crate::comfy::Output;
use crate::comfy_server;

/// The sub-folder of ComfyUI's output folder that the app's workflows save into.
pub const OUTPUT_FOLDER: &str = "alisketra";
/// How the names of the pictures the app puts into ComfyUI's input folder start.
pub const INPUT_PREFIX: &str = "alisketra_";

const MODEL_PATHS: [&str; 2] = ["extra_model_paths.yaml", "extra_model_paths.yml"];
/// Folders that never hold the file and may hold very many others.
const SKIPPED: [&str; 4] = ["models", "python_embeded", "node_modules", ".git"];

fn model_paths_in(folder: &Path) -> Option<PathBuf> {
    MODEL_PATHS
        .iter()
        .map(|name| folder.join(name))
        .find(|file| file.is_file())
}

/// The folders directly inside `folder`, in name order.
fn children(folder: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            !SKIPPED.contains(&name.as_str())
        })
        .map(|entry| entry.path())
        .collect();
    found.sort();
    found
}

/// Looks for an extra_model_paths.yaml inside the ComfyUI folder or next to it, nearest first: in the folder (and the
/// ComfyUI folder within a portable package), then in the folder around it and that one's folders, then one level
/// further out. The root of a drive is never searched.
pub fn find_model_paths(folder: &Path) -> Option<PathBuf> {
    if !folder.is_dir() {
        return None;
    }
    let inside = [folder.to_path_buf(), folder.join("ComfyUI")];
    if let Some(found) = inside.iter().find_map(|f| model_paths_in(f)) {
        return Some(found);
    }
    let around = folder
        .ancestors()
        .skip(1)
        .take(2)
        .filter(|f| f.parent().is_some());
    for outer in around {
        if let Some(found) = model_paths_in(outer) {
            return Some(found);
        }
        if let Some(found) = children(outer).iter().find_map(|f| model_paths_in(f)) {
            return Some(found);
        }
    }
    None
}

/// The value of `--name x` or `--name=x` in a command line, if it is an absolute path.
fn option(argv: &[String], name: &str) -> Option<PathBuf> {
    let prefix = format!("{name}=");
    argv.iter()
        .enumerate()
        .find_map(|(i, arg)| {
            if arg == name {
                argv.get(i + 1).cloned()
            } else {
                arg.strip_prefix(&prefix).map(String::from)
            }
        })
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
}

/// Where the "input" or "output" folder of a running ComfyUI may be: as its command line says, else next to its
/// main.py, else in the folder the user chose. Whether a file there really is the app's copy is checked before it is
/// removed, so a wrong guess does no harm.
pub fn folders(argv: &[String], chosen: Option<&Path>, kind: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(folder) = option(argv, &format!("--{kind}-directory")) {
        out.push(folder);
    }
    if let Some(base) = option(argv, "--base-directory") {
        out.push(base.join(kind));
    }
    if let Some(main) = argv.first().map(PathBuf::from) {
        if main.is_absolute() && main.file_name().is_some_and(|n| n == "main.py") {
            if let Some(folder) = main.parent() {
                out.push(folder.join(kind));
            }
        }
    }
    if let Some(layout) = chosen.and_then(|folder| comfy_server::locate(folder).ok()) {
        if let Some(folder) = layout.main.parent() {
            out.push(folder.join(kind));
        }
    }
    out.dedup();
    out
}

/// Whether this is a file the app itself put there.
fn ours(file: &Output) -> bool {
    if !crate::paths::is_plain_name(&file.filename) {
        return false;
    }
    match file.kind.as_str() {
        "output" => file.subfolder == OUTPUT_FOLDER,
        "input" => file.subfolder.is_empty() && file.filename.starts_with(INPUT_PREFIX),
        _ => false,
    }
}

/// Removes ComfyUI's copy of a picture, but only a file the app made whose content is exactly `kept`, the picture that
/// is safely in the project. Returns whether a file was removed.
pub fn discard(argv: &[String], chosen: Option<&Path>, file: &Output, kept: &[u8]) -> bool {
    if !ours(file) || kept.is_empty() {
        return false;
    }
    for folder in folders(argv, chosen, &file.kind) {
        let copy = folder.join(&file.subfolder).join(&file.filename);
        let same_size = fs::metadata(&copy).is_ok_and(|m| m.len() == kept.len() as u64);
        if same_size && fs::read(&copy).is_ok_and(|bytes| bytes == kept) {
            return fs::remove_file(copy).is_ok();
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: PathBuf, content: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn output(kind: &str, subfolder: &str, filename: &str) -> Output {
        Output {
            filename: filename.into(),
            subfolder: subfolder.into(),
            kind: kind.into(),
        }
    }

    #[test]
    fn the_model_paths_file_is_found_inside_or_next_to_the_folder() {
        let dir = crate::testdir::new("model-paths");
        let comfy = dir.join("setup/comfyui/portable");
        fs::create_dir_all(comfy.join("ComfyUI")).unwrap();
        assert_eq!(find_model_paths(&comfy), None);

        // Two levels out, in a folder next to the way there (the layout of the spike).
        let far = dir.join("setup/scripts/extra_model_paths.yaml");
        touch(far.clone(), "x");
        assert_eq!(find_model_paths(&comfy), Some(far));

        let beside = dir.join("setup/comfyui/extra_model_paths.yaml");
        touch(beside.clone(), "x");
        assert_eq!(find_model_paths(&comfy), Some(beside));

        // The example that comes with ComfyUI is not it.
        touch(comfy.join("ComfyUI/extra_model_paths.yaml.example"), "x");
        let inside = comfy.join("ComfyUI").join("extra_model_paths.yaml");
        touch(inside.clone(), "x");
        assert_eq!(find_model_paths(&comfy), Some(inside));
        assert_eq!(find_model_paths(&dir.join("not-there")), None);
    }

    #[test]
    fn the_folders_follow_the_command_line_of_comfyui() {
        let dir = crate::testdir::new("comfy-folders");
        let main = dir.join("main.py");
        let argv = |parts: &[&str]| parts.iter().map(|p| p.to_string()).collect::<Vec<_>>();
        let main_text = main.to_str().unwrap();
        assert_eq!(
            folders(&argv(&[main_text]), None, "output"),
            vec![dir.join("output")]
        );
        let elsewhere = dir.join("elsewhere");
        let found = folders(
            &argv(&[main_text, "--output-directory", elsewhere.to_str().unwrap()]),
            None,
            "output",
        );
        assert_eq!(found[0], elsewhere);
        // A relative path says nothing about where it is.
        assert!(folders(&argv(&["ComfyUI/main.py"]), None, "output").is_empty());
        touch(dir.join("main.py"), "");
        fs::create_dir_all(dir.join("comfy")).unwrap();
        assert_eq!(
            folders(&argv(&["ComfyUI/main.py"]), Some(&dir), "input"),
            vec![dir.join("input")]
        );
    }

    #[test]
    fn only_the_apps_own_identical_copy_is_removed() {
        let dir = crate::testdir::new("comfy-discard");
        let argv = vec![dir.join("main.py").to_str().unwrap().to_string()];
        let saved = dir.join("output/alisketra/sheet_00001_.png");
        touch(saved.clone(), "picture");
        let theirs = dir.join("output/ComfyUI_00001_.png");
        touch(theirs.clone(), "picture");
        let uploaded = dir.join("input/alisketra_abc.png");
        touch(uploaded.clone(), "reference");
        let other_input = dir.join("input/photo.png");
        touch(other_input.clone(), "reference");

        let file = output("output", "alisketra", "sheet_00001_.png");
        assert!(!discard(&argv, None, &file, b"another picture"));
        assert!(!discard(&argv, None, &file, b"PICTURE"));
        assert!(saved.exists());
        assert!(discard(&argv, None, &file, b"picture"));
        assert!(!saved.exists());

        for file in [
            output("output", "", "ComfyUI_00001_.png"),
            output("output", "alisketra/..", "ComfyUI_00001_.png"),
            output("input", "", "photo.png"),
            output("temp", "alisketra", "x.png"),
            output("input", "", "../alisketra_abc.png"),
        ] {
            let kept: &[u8] = if file.kind == "input" {
                b"reference"
            } else {
                b"picture"
            };
            assert!(!discard(&argv, None, &file, kept), "{file:?}");
        }
        assert!(theirs.exists() && other_input.exists());
        assert!(discard(
            &argv,
            None,
            &output("input", "", "alisketra_abc.png"),
            b"reference"
        ));
        assert!(!uploaded.exists());
    }
}
