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
    legacy: bool,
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
    pub legacy: bool,
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

fn title_of(path: &Path) -> String {
    path.file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "未命名文档".into())
}

fn read_legacy_package(folder: &Path) -> Result<Package, String> {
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
    let comments_path = folder.join("comments.json");
    let comments = if comments_path.is_file() {
        let comments_bytes = std::fs::read(&comments_path).map_err(|e| format!("读取 comments.json 失败：{e}"))?;
        Some(serde_json::from_slice(&comments_bytes).map_err(|e| format!("comments.json 不是合法 JSON：{e}"))?)
    } else {
        None
    };
    let bytes = document_bytes.len() as u64
        + page_path.metadata().map(|meta| meta.len()).unwrap_or(0)
        + comments_path.metadata().map(|meta| meta.len()).unwrap_or(0);
    let text = extract_text(&document);
    Ok(Package {
        path: folder.to_path_buf(),
        title: title_of(folder),
        document,
        page,
        comments,
        text,
        bytes,
        legacy: true,
    })
}

fn read_txt_package(path: &Path) -> Result<Package, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("读取 txt 失败：{e}"))?;
    let text = String::from_utf8_lossy(&bytes).to_string();
    let document = plain_text_to_document(&text);
    let plain = extract_text(&document);
    Ok(Package {
        path: path.to_path_buf(),
        title: title_of(path),
        document,
        page: None,
        comments: None,
        text: plain,
        bytes: bytes.len() as u64,
        legacy: false,
    })
}

fn read_docx_package(path: &Path) -> Result<Package, String> {
    let bytes = path.metadata().map(|meta| meta.len()).unwrap_or(0);
    if let Some((document, page, comments)) = docx::read_native_docx(path.to_string_lossy().as_ref())? {
        return Ok(Package {
            path: path.to_path_buf(),
            title: title_of(path),
            text: extract_text(&document),
            document,
            page,
            comments,
            bytes,
            legacy: false,
        });
    }
    let imported = docx::import_docx(path.to_string_lossy().as_ref())?;
    Ok(Package {
        path: path.to_path_buf(),
        title: title_of(path),
        text: imported.text,
        document: imported.document,
        page: imported.page,
        comments: None,
        bytes,
        legacy: false,
    })
}

pub(crate) fn read_package(path: &str) -> Result<Package, String> {
    let raw = PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("路径必须是本机绝对路径".into());
    }
    if !raw.exists() {
        return Err("文档不存在".into());
    }
    if raw.is_dir() {
        return read_legacy_package(&raw);
    }
    match extension_of(&raw).as_str() {
        "docx" => read_docx_package(&raw),
        "txt" => read_txt_package(&raw),
        other => Err(format!("不支持的文档格式 .{other}；Penna 使用 .docx 或 .txt")),
    }
}

pub(crate) fn write_package(path: &str, document: &Value, page: &Value, comments: Option<&Value>) -> Result<(PathBuf, u64), String> {
    let raw = PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("保存路径必须是本机绝对路径".into());
    }
    let target = normalize_package_path(&raw);
    if target.is_dir() {
        return Err("同名目录已存在，不能覆盖为文档文件".into());
    }
    if let Some(parent) = target.parent() {
        if !parent.exists() {
            std::fs::create_dir_all(parent).map_err(|e| format!("创建保存目录失败：{e}"))?;
        }
    }
    match extension_of(&target).as_str() {
        "docx" => {
            let result = docx::export_native_docx(target.to_string_lossy().as_ref(), document, page, comments)?;
            Ok((PathBuf::from(result.path), result.bytes))
        }
        "txt" => {
            let text = document_to_plain_text(document);
            write_atomic(&target, text.as_bytes())?;
            Ok((target, text.len() as u64))
        }
        other => Err(format!("不支持的保存格式 .{other}；请使用 .docx 或 .txt")),
    }
}

pub(crate) fn normalize_package_path(path: &Path) -> PathBuf {
    if extension_of(path).is_empty() {
        path.with_extension("docx")
    } else {
        path.to_path_buf()
    }
}

pub(crate) fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let file_name = target
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "document.json".into());
    let temp = target.with_file_name(format!("{file_name}.tmp"));
    let backup = target.with_file_name(format!("{file_name}.bak"));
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

pub(crate) fn plain_text_to_document(text: &str) -> Value {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if normalized.is_empty() {
        return serde_json::json!({ "type": "doc", "content": [{ "type": "paragraph" }] });
    }
    let content: Vec<Value> = normalized
        .split('\n')
        .map(|line| {
            if line.is_empty() {
                serde_json::json!({ "type": "paragraph" })
            } else {
                serde_json::json!({ "type": "paragraph", "content": [{ "type": "text", "text": line }] })
            }
        })
        .collect();
    serde_json::json!({ "type": "doc", "content": content })
}

fn inline_plain_text(value: &Value) -> String {
    if let Some(text) = value.get("text").and_then(Value::as_str) {
        return text.to_string();
    }
    if value.get("type").and_then(Value::as_str) == Some("hardBreak") {
        return "\n".into();
    }
    if value.get("type").and_then(Value::as_str) == Some("footnoteRef") {
        let number = value.get("attrs").and_then(|attrs| attrs.get("number")).and_then(Value::as_u64).unwrap_or(1);
        return format!("[{number}]");
    }
    if value.get("type").and_then(Value::as_str) == Some("crossRef") {
        let attrs = value.get("attrs").unwrap_or(&Value::Null);
        let kind = attrs.get("kind").and_then(Value::as_str).unwrap_or("图");
        let number = attrs.get("number").and_then(Value::as_u64).unwrap_or(1);
        return format!("{kind} {number}");
    }
    if let Some(alt) = value.get("attrs").and_then(|attrs| attrs.get("alt")).and_then(Value::as_str) {
        return alt.to_string();
    }
    value
        .get("content")
        .and_then(Value::as_array)
        .map(|children| children.iter().map(inline_plain_text).collect::<String>())
        .unwrap_or_default()
}

fn block_plain_lines(value: &Value, lines: &mut Vec<String>) {
    match value.get("type").and_then(Value::as_str) {
        Some("paragraph") | Some("heading") | Some("codeBlock") | Some("captionLine") => {
            lines.push(inline_plain_text(value));
            return;
        }
        Some("footnoteList") => {
            let notes = value
                .get("attrs")
                .and_then(|attrs| attrs.get("notes"))
                .and_then(Value::as_array)
                .map(|items| items.as_slice())
                .unwrap_or(&[]);
            for (index, note) in notes.iter().enumerate() {
                let text = note.get("text").and_then(Value::as_str).unwrap_or("");
                lines.push(format!("[{}] {text}", index + 1));
            }
            return;
        }
        Some("table") => {
            if let Some(rows) = value.get("content").and_then(Value::as_array) {
                for row in rows {
                    let cells = row
                        .get("content")
                        .and_then(Value::as_array)
                        .map(|cells| cells.iter().map(inline_plain_text).collect::<Vec<_>>())
                        .unwrap_or_default();
                    lines.push(cells.join("\t"));
                }
            }
            return;
        }
        _ => {}
    }
    if let Some(children) = value.get("content").and_then(Value::as_array) {
        for child in children {
            block_plain_lines(child, lines);
        }
    }
}

pub(crate) fn document_to_plain_text(document: &Value) -> String {
    let mut lines = Vec::new();
    if let Some(children) = document.get("content").and_then(Value::as_array) {
        for child in children {
            block_plain_lines(child, &mut lines);
        }
    }
    lines.join("\r\n")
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
        legacy: package.legacy,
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
    let target = normalize_package_path(Path::new(&path));
    target.is_file() && matches!(extension_of(&target).as_str(), "docx" | "txt")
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

#[tauri::command]
fn system_username() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "本地用户".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![load_package, save_package, package_exists, docx_import, docx_export, write_text_file, pdf_export, system_username])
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
    fn writes_and_reads_docx() {
        let folder = temp_dir("roundtrip");
        let page = json!({ "paper": "A4", "widthMm": 210, "heightMm": 297 });
        let comments = json!({ "threads": [{ "id": "c1", "body": "备注" }] });
        let (path, bytes) = write_package(
            folder.to_string_lossy().as_ref(),
            &sample_document(),
            &page,
            Some(&comments),
        )
        .unwrap();
        assert!(path.is_file());
        assert_eq!(extension_of(&path), "docx");
        assert!(bytes > 0);
        let package = read_package(path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(package.title, path.file_stem().unwrap().to_string_lossy());
        assert_eq!(package.text, "第一段 标题");
        assert_eq!(package.page.as_ref().unwrap()["widthMm"], 210);
        assert!(package.comments.is_some());
        let file = std::fs::File::open(&path).unwrap();
        let mut archive = zip::ZipArchive::new(file).unwrap();
        assert!(archive.by_name("word/document.xml").is_ok());
        assert!(archive.by_name("word/penna.xml").is_ok());
        drop(archive);
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn defaults_to_docx_extension() {
        let folder = temp_dir("extension");
        let page = json!({ "paper": "A4" });
        let (path, _) = write_package(folder.to_string_lossy().as_ref(), &sample_document(), &page, None).unwrap();
        assert_eq!(extension_of(&path), "docx");
        let _ = std::fs::remove_dir_all(&path);
    }

    #[test]
    fn writes_and_reads_txt() {
        let folder = temp_dir("txt");
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("纯文本.txt");
        let document = plain_text_to_document("第一行\n\n第三行");
        let (saved, _) = write_package(path.to_string_lossy().as_ref(), &document, &json!({}), None).unwrap();
        assert_eq!(saved, path);
        let raw = std::fs::read_to_string(&path).unwrap();
        assert_eq!(raw, "第一行\r\n\r\n第三行");
        let package = read_package(path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(package.title, "纯文本");
        assert_eq!(package.document["content"].as_array().unwrap().len(), 3);
        assert_eq!(package.text, "第一行 第三行");
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn reads_legacy_directory_once() {
        let folder = temp_dir("legacy").with_extension("penna");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("document.json"), serde_json::to_vec(&sample_document()).unwrap()).unwrap();
        std::fs::write(folder.join("comments.json"), b"{\"threads\":[]}").unwrap();
        let package = read_package(folder.to_string_lossy().as_ref()).unwrap();
        assert_eq!(package.text, "第一段 标题");
        assert!(package.comments.is_some());
        let _ = std::fs::remove_dir_all(folder);
    }

    #[test]
    fn rejects_relative_paths() {
        let document = sample_document();
        let page = json!({});
        assert!(read_package("relative.docx").is_err());
        assert!(write_package("relative.docx", &document, &page, None).is_err());
    }

    #[test]
    fn rejects_unsupported_files() {
        let folder = temp_dir("file").with_extension("pdf");
        std::fs::create_dir_all(folder.parent().unwrap()).unwrap();
        std::fs::write(&folder, b"not a document").unwrap();
        let error = read_package(folder.to_string_lossy().as_ref()).unwrap_err();
        assert!(error.contains("不支持的文档格式"));
        let _ = std::fs::remove_file(folder);
    }
}

