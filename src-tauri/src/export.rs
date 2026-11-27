use crate::SaveResult;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub fn write_text(path: &str, text: &str) -> Result<SaveResult, String> {
    let target = PathBuf::from(path);
    if !target.is_absolute() {
        return Err("导出路径必须是本机绝对路径".into());
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    }
    crate::write_atomic(&target, text.as_bytes())?;
    let bytes = target.metadata().map(|meta| meta.len()).unwrap_or(0);
    Ok(SaveResult { path: target.to_string_lossy().to_string(), bytes })
}

pub fn pdf(html: &str, output: &str) -> Result<SaveResult, String> {
    let edge = edge_binary().ok_or_else(|| "未找到 Microsoft Edge，无法生成 PDF".to_string())?;
    let out = PathBuf::from(output);
    if !out.is_absolute() {
        return Err("导出路径必须是本机绝对路径".into());
    }
    let out = if out.extension().map(|ext| ext.to_string_lossy().eq_ignore_ascii_case("pdf")).unwrap_or(false) {
        out
    } else {
        out.with_extension("pdf")
    };
    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    }

    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0);
    let temp = std::env::temp_dir().join(format!("penna-print-{stamp}.html"));
    let profile = std::env::temp_dir().join(format!("penna-edge-{stamp}"));
    std::fs::write(&temp, html.as_bytes()).map_err(|e| format!("写入临时 HTML 失败：{e}"))?;
    std::fs::create_dir_all(&profile).map_err(|e| format!("创建临时浏览器目录失败：{e}"))?;
    let _ = std::fs::remove_file(&out);
    let url = format!("file:///{}", temp.to_string_lossy().replace('\\', "/"));
    let target = format!("--print-to-pdf={}", out.to_string_lossy());

    let cleanup = |temp: &Path, profile: &Path| {
        let _ = std::fs::remove_file(temp);
        let _ = std::fs::remove_dir_all(profile);
    };

    let mut child = match Command::new(edge)
        .arg("--headless=new")
        .arg("--disable-gpu")
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("--no-pdf-header-footer")
        .arg(format!("--user-data-dir={}", profile.to_string_lossy()))
        .arg(target)
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
    {
        Ok(value) => value,
        Err(error) => {
            cleanup(&temp, &profile);
            return Err(format!("启动 Edge 失败：{error}"));
        }
    };

    // Edge 的启动器可能先退出、真正写 PDF 的进程随后才完成；同时浏览器也可能长时间不退出。
    // 统一轮询目标文件并设上限，避免命令把整个 UI 堵死。
    let mut bytes = 0;
    let mut stable = 0;
    let mut exited = false;
    for _ in 0..120 {
        let current = out.metadata().map(|meta| meta.len()).unwrap_or(0);
        if current > 0 && current == bytes {
            stable += 1;
            if stable >= 3 {
                break;
            }
        } else {
            stable = 0;
            bytes = current;
        }
        if !exited && child.try_wait().map(|status| status.is_some()).unwrap_or(false) {
            exited = true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if !exited {
        let _ = child.kill();
        let _ = child.wait();
    }
    cleanup(&temp, &profile);
    if bytes == 0 {
        return Err("Edge 生成 PDF 超时（未写出文件）".into());
    }
    Ok(SaveResult { path: out.to_string_lossy().to_string(), bytes })
}

fn edge_binary() -> Option<PathBuf> {
    let candidates = [
        std::env::var_os("ProgramFiles(x86)").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
        std::env::var_os("ProgramFiles").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
        std::env::var_os("LOCALAPPDATA").map(|base| Path::new(&base).join("Microsoft/Edge/Application/msedge.exe")),
    ];
    candidates.into_iter().flatten().find(|path| path.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or(0);
        std::env::temp_dir().join(format!("penna-export-{name}-{stamp}"))
    }

    #[test]
    fn writes_text_to_absolute_path() {
        let root = scratch("text");
        let target = root.join("note.md");
        let result = write_text(&target.to_string_lossy(), "# 标题\n\n正文\n").expect("write text");
        assert!(result.bytes > 0);
        let saved = std::fs::read_to_string(&target).expect("read text");
        assert_eq!(saved, "# 标题\n\n正文\n");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_relative_text_path() {
        assert!(write_text("note.md", "x").is_err());
    }

    #[test]
    fn prints_pdf_when_edge_is_available() {
        if edge_binary().is_none() {
            return;
        }
        let root = scratch("pdf");
        let target = root.join("page.pdf");
        let html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><style>@page{size:A4;margin:0}body{margin:0}</style></head><body><section style=\"width:210mm;height:297mm\"><h1>Penna PDF</h1></section></body></html>";
        let result = pdf(html, &target.to_string_lossy()).expect("pdf export");
        assert!(result.bytes > 1000);
        let head = std::fs::read(&target).expect("read pdf");
        assert_eq!(&head[..4], b"%PDF");
        let _ = std::fs::remove_dir_all(&root);
    }
}
