use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackagePayload {
    document: Value,
    page: Option<Value>,
    comments: Option<Value>,
    title: String,
    path: String,
    text: String,
}

#[derive(Serialize)]
pub struct SaveResult {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug)]
pub(crate) struct Package {
    pub path: PathBuf,
    pub title: String,
    pub document: Value,
    pub page: Option<Value>,
    pub comments: Option<Value>,
    pub text: String,
    pub bytes: u64,
}

pub(crate) fn read_package(path: &str) -> Result<Package, String> {
    let raw = PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("路径必须是本机绝对路径".into());
    }
    let folder = normalize_package_path(&raw);
    if !folder.exists() {
        return Err("文档包不存在".into());
    }
    if !folder.is_dir() {
        return Err("这不是 .penna 目录包，请选择文件夹".into());
    }
    let document_path = folder.join("document.json");
    let document_bytes =
        std::fs::read(&document_path).map_err(|e| format!("读取 document.json 失败：{e}"))?;
    let document: Value = serde_json::from_slice(&document_bytes)
        .map_err(|e| format!("document.json 不是合法 JSON：{e}"))?;
    if document.get("type").and_then(Value::as_str) != Some("doc") {
        return Err("document.json 不是 Tiptap 文档".into());
    }
    let page_path = folder.join("page.json");
    let page = if page_path.is_file() {
        let page_bytes = std::fs::read(&page_path).map_err(|e| format!("读取 page.json 失败：{e}"))?;
        Some(serde_json::from_slice(&page_bytes).map_err(|e| format!("page.json 不是合法 JSON：{e}"))?)
    } else {
        None
    };
    let text = extract_text(&document);
    let comments_path = folder.join("comments.json");
    let comments = if comments_path.is_file() {
        let comments_bytes = std::fs::read(&comments_path).map_err(|e| format!("读取 comments.json 失败：{e}"))?;
        Some(serde_json::from_slice(&comments_bytes).map_err(|e| format!("comments.json 不是合法 JSON：{e}"))?)
    } else {
        None
    };
    let title = folder
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "未命名文档".into());
    let bytes = document_bytes.len() as u64
        + page_path.metadata().map(|meta| meta.len()).unwrap_or(0)
        + comments_path.metadata().map(|meta| meta.len()).unwrap_or(0);
    Ok(Package {
        path: folder,
        title,
        document,
        page,
        comments,
        text,
        bytes,
    })
}

pub(crate) fn write_package(path: &str, document: &Value, page: &Value, comments: Option<&Value>) -> Result<(PathBuf, u64), String> {
    let raw = PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("保存路径必须是本机绝对路径".into());
    }
    let folder = normalize_package_path(&raw);
    if folder.exists() && !folder.is_dir() {
        return Err("同名文件已存在；.penna 是目录包，不能覆盖普通文件".into());
    }
    std::fs::create_dir_all(&folder).map_err(|e| format!("创建文档目录失败：{e}"))?;
    std::fs::create_dir_all(folder.join("media")).map_err(|e| format!("创建 media 目录失败：{e}"))?;
    std::fs::create_dir_all(folder.join("snapshots")).map_err(|e| format!("创建 snapshots 目录失败：{e}"))?;

    let document_text = serde_json::to_vec_pretty(document).map_err(|e| format!("序列化 document.json 失败：{e}"))?;
    let page_text = serde_json::to_vec_pretty(page).map_err(|e| format!("序列化 page.json 失败：{e}"))?;
    write_atomic(&folder.join("document.json"), &document_text)?;
    write_atomic(&folder.join("page.json"), &page_text)?;

    let comments_path = folder.join("comments.json");
    let comments_text = if let Some(value) = comments {
        let body = serde_json::to_vec_pretty(value).map_err(|e| format!("序列化 comments.json 失败：{e}"))?;
        write_atomic(&comments_path, &body)?;
        body
    } else if comments_path.exists() {
        Vec::new()
    } else {
        let body = b"{\n  \"threads\": []\n}\n".to_vec();
        write_atomic(&comments_path, &body)?;
        body
    };

    let bytes = document_text.len() as u64 + page_text.len() as u64 + comments_text.len() as u64;
    Ok((folder, bytes))
}

pub(crate) fn normalize_package_path(path: &Path) -> PathBuf {
    let is_penna = path
        .extension()
        .map(|ext| ext.to_string_lossy().eq_ignore_ascii_case("penna"))
        .unwrap_or(false);
    if is_penna {
        path.to_path_buf()
    } else {
        path.with_extension("penna")
    }
}

pub(crate) fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let file_name = target
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "document.json".into());
    let temp = target.with_file_name(format!("{file_name}.penna-tmp"));
    let backup = target.with_file_name(format!("{file_name}.penna-bak"));
    std::fs::write(&temp, bytes).map_err(|e| format!("写临时文件失败：{e}"))?;
    let had_original = target.exists();
    if had_original {
        std::fs::rename(target, &backup).map_err(|e| {
            let _ = std::fs::remove_file(&temp);
            format!("备份原文件失败：{e}")
        })?;
    }
    if let Err(error) = std::fs::rename(&temp, target) {
        if had_original {
            let _ = std::fs::rename(&backup, target);
        }
        let _ = std::fs::remove_file(&temp);
        return Err(format!("保存失败：{error}"));
    }
    if had_original {
        let _ = std::fs::remove_file(&backup);
    }
    Ok(())
}

pub(crate) fn extract_text(value: &Value) -> String {
    let mut content = String::new();
    collect_text(value, &mut content);
    content.trim().to_string()
}

fn collect_text(value: &Value, content: &mut String) {
    match value {
        Value::Object(map) => {
            if let Some(text) = map.get("text").and_then(Value::as_str) {
                if !content.is_empty() {
                    content.push(' ');
                }
                content.push_str(text);
            }
            if let Some(children) = map.get("content").and_then(Value::as_array) {
                for child in children {
                    collect_text(child, content);
                }
            }
            return;
        }
        Value::Array(items) => {
            for item in items {
                collect_text(item, content);
            }
            return;
        }
        _ => return,
    }
}

#[tauri::command]
fn load_package(path: String) -> Result<PackagePayload, String> {
    let package = read_package(&path)?;
    Ok(PackagePayload {
        document: package.document,
        page: package.page,
        comments: package.comments,
        title: package.title,
        path: package.path.to_string_lossy().to_string(),
        text: package.text,
    })
}

#[tauri::command]
fn save_package(path: String, document: Value, page: Value, comments: Option<Value>) -> Result<SaveResult, String> {
    let (folder, bytes) = write_package(&path, &document, &page, comments.as_ref())?;
    Ok(SaveResult {
        path: folder.to_string_lossy().to_string(),
        bytes,
    })
}

#[tauri::command]
fn package_exists(path: String) -> bool {
    normalize_package_path(Path::new(&path)).is_dir()
}

pub mod mcp;
pub mod docx;
pub mod export;

#[tauri::command]
fn docx_import(path: String) -> Result<docx::DocxImportPayload, String> {
    docx::import_docx(&path)
}

#[tauri::command]
fn docx_export(path: String, document: Value, page: Value) -> Result<docx::DocxExportResult, String> {
    docx::export_docx(&path, &document, &page)
}

#[tauri::command]
fn write_text_file(path: String, text: String) -> Result<SaveResult, String> {
    export::write_text(&path, &text)
}

#[tauri::command]
fn pdf_export(path: String, html: String) -> Result<SaveResult, String> {
    export::pdf(&html, &path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![load_package, save_package, package_exists, docx_import, docx_export, write_text_file, pdf_export])
        .run(tauri::generate_context!())
        .expect("运行 Penna 时出错");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
        std::env::temp_dir().join(format!("penna-test-{label}-{stamp}"))
    }

    fn sample_document() -> Value {
        json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [{ "type": "text", "text": "第一段" }] },
                { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "标题" }] }
            ]
        })
    }

    #[test]
    fn writes_and_reads_package() {
        let folder = temp_dir("roundtrip");
        let page = json!({ "paper": "A4", "widthMm": 210, "heightMm": 297 });
        let (path, bytes) = write_package(folder.to_string_lossy().as_ref(), &sample_document(), &page, None).unwrap();
        assert!(path.is_dir());
        assert!(bytes > 0);
        let package = read_package(path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(package.title, path.file_stem().unwrap().to_string_lossy());
        assert_eq!(package.text, "第一段 标题");
        assert!(package.page.is_some());
        assert!(path.join("comments.json").is_file());
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn appends_penna_extension() {
        let folder = temp_dir("extension");
        let page = json!({ "paper": "A4" });
        let (path, _) = write_package(folder.to_string_lossy().as_ref(), &sample_document(), &page, None).unwrap();
        assert!(path.to_string_lossy().ends_with(".penna"));
        let _ = std::fs::remove_dir_all(&path);
    }

    #[test]
    fn rejects_relative_paths() {
        let document = sample_document();
        let page = json!({});
        assert!(read_package("relative.penna").is_err());
        assert!(write_package("relative.penna", &document, &page, None).is_err());
    }

    #[test]
    fn rejects_plain_file() {
        let folder = temp_dir("file").with_extension("penna");
        std::fs::create_dir_all(folder.parent().unwrap()).unwrap();
        std::fs::write(&folder, b"not a package").unwrap();
        let error = read_package(folder.to_string_lossy().as_ref()).unwrap_err();
        assert!(error.contains("不是 .penna"));
        let _ = std::fs::remove_file(folder);
    }
}

