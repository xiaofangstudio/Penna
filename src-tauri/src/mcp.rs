//! Penna 自带 MCP（Model Context Protocol）stdio 服务。
//!
//! `Penna.exe --mcp` 进入本模块，只通过 stdin / stdout 交换 JSON-RPC；
//! 工具只读本机 `.docx` / `.txt` 文档（并兼容旧版 `.penna` 目录包），不创建窗口，也不依赖前端状态。

use crate::read_package;
use serde_json::{json, Value};
use std::io::{BufRead, Write};

const PROTOCOL_FALLBACK: &str = "2024-11-05";

pub fn run_stdio() -> i32 {
    eprintln!("[penna-mcp] stdio server ready");
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(value) => value,
            Err(error) => {
                eprintln!("[penna-mcp] read error: {error}");
                return 1;
            }
        };
        if line.trim().is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(line.trim()) {
            Ok(value) => value,
            Err(error) => {
                eprintln!("[penna-mcp] invalid json: {error}");
                let response = error_response(Value::Null, -32700, "JSON 解析失败");
                let _ = writeln!(stdout, "{response}");
                let _ = stdout.flush();
                continue;
            }
        };
        if request.get("method").and_then(Value::as_str) == Some("exit") {
            break;
        }
        let Some(id) = request.get("id").cloned() else {
            continue;
        };
        let method = request.get("method").and_then(Value::as_str).unwrap_or("");
        let params = request.get("params").cloned().unwrap_or(Value::Null);
        let response = match method {
            "initialize" => initialize_result(id, &params),
            "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
            "tools/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tool_definitions() } }),
            "tools/call" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or("");
                let arguments = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                tool_result(id, call_tool(name, &arguments))
            }
            _ => error_response(id, -32601, "不支持的方法"),
        };
        let _ = writeln!(stdout, "{response}");
        let _ = stdout.flush();
    }
    eprintln!("[penna-mcp] bye");
    0
}

fn initialize_result(id: Value, params: &Value) -> Value {
    let version = params
        .get("protocolVersion")
        .and_then(Value::as_str)
        .unwrap_or(PROTOCOL_FALLBACK);
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "protocolVersion": version,
            "capabilities": { "tools": { "listChanged": false } },
            "serverInfo": {
                "name": "penna",
                "title": "Penna 文字处理",
                "version": env!("CARGO_PKG_VERSION")
            },
            "instructions": "Penna 的本地文档工具。路径必须是本机绝对路径；可直接读取 .docx（含 Penna 原生页面/批注/样式数据）与 .txt，并兼容旧版 .penna 目录包。除 penna_docx_export 只写 output 指定的副本外，所有工具均只读。"
        }
    })
}

fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    })
}

fn tool_result(id: Value, output: Result<Value, String>) -> Value {
    match output {
        Ok(value) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&value).unwrap_or_default() }],
                "isError": false
            }
        }),
        Err(error) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": error }],
                "isError": true
            }
        }),
    }
}

fn call_tool(name: &str, arguments: &Value) -> Result<Value, String> {
    match name {
        "penna_info" => info(arguments),
        "penna_read_text" => read_text(arguments),
        "penna_word_count" => word_count(arguments),
        "penna_validate_package" => validate(arguments),
        "penna_comments_list" => comments_list(arguments),
        "penna_outline" => outline(arguments),
        "penna_revisions_list" => revisions_list(arguments),
        "penna_styles_list" => styles_list(arguments),
        "penna_docx_import" => docx_import(arguments),
        "penna_docx_export" => docx_export(arguments),
        _ => Err(format!("未知工具：{name}")),
    }
}

fn path_argument(arguments: &Value) -> Result<String, String> {
    arguments
        .get("path")
        .and_then(Value::as_str)
        .map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "缺少 path 参数".into())
}

fn info(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let (words, chars) = count_words(&package.text);
    let threads = package
        .comments
        .as_ref()
        .and_then(|value| value.get("threads"))
        .and_then(Value::as_array);
    let total_comments = threads.map(Vec::len).unwrap_or(0);
    let unresolved = threads
        .map(|items| items.iter().filter(|item| item.get("resolved").and_then(Value::as_bool) != Some(true)).count())
        .unwrap_or(0);
    let revisions = collect_revisions(&package.document);
    let insertions = revisions.iter().filter(|item| item.get("type").and_then(Value::as_str) == Some("ins")).count();
    let deletions = revisions.iter().filter(|item| item.get("type").and_then(Value::as_str) == Some("del")).count();
    let mut authors: Vec<String> = revisions
        .iter()
        .filter_map(|item| item.get("author").and_then(Value::as_str).map(str::to_string))
        .filter(|name| !name.is_empty())
        .collect();
    authors.sort();
    authors.dedup();
    let headers = package.page.as_ref().map(|page| {
        json!({
            "header": page.get("header").and_then(Value::as_str).unwrap_or(""),
            "footer": page.get("footer").and_then(Value::as_str).unwrap_or(""),
            "footerMode": page.get("footerMode").and_then(Value::as_str).unwrap_or("both"),
            "headerFirst": page.get("headerFirst").and_then(Value::as_bool).unwrap_or(false),
            "firstHeader": page.get("firstHeader").and_then(Value::as_str).unwrap_or(""),
            "evenOdd": page.get("evenOdd").and_then(Value::as_bool).unwrap_or(false),
            "evenHeader": page.get("evenHeader").and_then(Value::as_str).unwrap_or(""),
        })
    });
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "title": package.title,
        "bytes": package.bytes,
        "words": words,
        "chars": chars,
        "paragraphs": count_nodes(&package.document, "paragraph"),
        "headings": count_nodes(&package.document, "heading"),
        "tocItems": count_toc_items(&package.document),
        "comments": total_comments,
        "unresolvedComments": unresolved,
        "revisions": { "insertions": insertions, "deletions": deletions, "authors": authors, "total": revisions.len() },
        "styles": collect_styles(&package.document),
        "sections": count_sections(&package.document),
        "headers": headers,
    }))
}

fn read_text(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let limit = arguments
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(20000)
        .clamp(200, 200000) as usize;
    let text = package.text;
    let truncated = text.chars().count() > limit;
    let body: String = text.chars().take(limit).collect();
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "text": body,
        "truncated": truncated,
        "totalChars": text.chars().count(),
    }))
}

fn word_count(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let (words, chars) = count_words(&package.text);
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "title": package.title,
        "words": words,
        "chars": chars,
        "paragraphs": count_nodes(&package.document, "paragraph"),
        "headings": count_nodes(&package.document, "heading"),
        "images": count_nodes(&package.document, "image"),
        "tables": count_nodes(&package.document, "table"),
        "reading": if words < 150 { "不到 1 分钟".to_string() } else { format!("约 {} 分钟", (words + 299) / 300) },
    }))
}

fn validate(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let mut issues: Vec<String> = Vec::new();
    if package.title.is_empty() {
        issues.push("文档标题为空".into());
    }
    if package.document.get("content").and_then(Value::as_array).is_none() {
        issues.push("正文缺少 content 数组".into());
    }
    match &package.page {
        Some(page) => {
            let width = page.get("widthMm").and_then(Value::as_f64).unwrap_or(0.0);
            let height = page.get("heightMm").and_then(Value::as_f64).unwrap_or(0.0);
            if !(100.0..=500.0).contains(&width) || !(100.0..=500.0).contains(&height) {
                issues.push(format!("纸张尺寸异常：{width} × {height} mm"));
            }
        }
        None => issues.push("缺少页面设置，打开时会回落到 A4".into()),
    }
    Ok(json!({
        "ok": issues.is_empty(),
        "issues": issues,
        "title": package.title,
        "path": package.path.to_string_lossy(),
    }))
}

fn comments_list(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let threads = package
        .comments
        .as_ref()
        .and_then(|value| value.get("threads"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let unresolved = threads.iter().filter(|item| item.get("resolved").and_then(Value::as_bool) != Some(true)).count();
    let replies = threads
        .iter()
        .map(|item| item.get("replies").and_then(Value::as_array).map(Vec::len).unwrap_or(0))
        .sum::<usize>();
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "threads": threads,
        "total": threads.len(),
        "unresolved": unresolved,
        "replies": replies,
    }))
}

fn outline(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let items = collect_outline(&package.document);
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "count": items.len(),
        "items": items,
    }))
}

fn collect_outline(value: &Value) -> Vec<Value> {
    let mut items: Vec<Value> = Vec::new();
    walk_outline(value, &mut items);
    items
}

fn walk_outline(value: &Value, items: &mut Vec<Value>) {
    match value {
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("heading") {
                let level = map
                    .get("attrs")
                    .and_then(|attrs| attrs.get("level"))
                    .and_then(Value::as_u64)
                    .unwrap_or(1);
                let text = heading_text(map).trim().to_string();
                items.push(json!({ "ordinal": items.len(), "level": level, "text": text }));
            }
            if let Some(children) = map.get("content").and_then(Value::as_array) {
                for child in children {
                    walk_outline(child, items);
                }
            }
        }
        Value::Array(entries) => {
            for entry in entries {
                walk_outline(entry, items);
            }
        }
        _ => {}
    }
}

fn heading_text(map: &serde_json::Map<String, Value>) -> String {
    let mut text = String::new();
    if let Some(children) = map.get("content").and_then(Value::as_array) {
        for child in children {
            if child.get("type").and_then(Value::as_str) == Some("text") {
                if let Some(content) = child.get("text").and_then(Value::as_str) {
                    text.push_str(content);
                }
            } else if let Some(inner) = child.as_object() {
                text.push_str(&heading_text(inner));
            }
        }
    }
    text
}

fn revisions_list(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let items = collect_revisions(&package.document);
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "count": items.len(),
        "items": items,
    }))
}

fn styles_list(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let styles = collect_styles(&package.document);
    Ok(json!({
        "path": package.path.to_string_lossy(),
        "count": styles.len(),
        "styles": styles,
    }))
}

fn collect_revisions(value: &Value) -> Vec<Value> {
    let mut items: Vec<Value> = Vec::new();
    walk_revisions(value, &mut items);
    items
}

fn style_name(id: &str) -> &'static str {
    match id {
        "Normal" => "正文",
        "Heading1" => "标题 1",
        "Heading2" => "标题 2",
        "Heading3" => "标题 3",
        "Heading4" => "标题 4",
        "Heading5" => "标题 5",
        "Heading6" => "标题 6",
        "Quote" => "引用",
        "ListParagraph" => "列表段落",
        _ => "自定义",
    }
}

fn resolve_style_id(node: &Value) -> String {
    let kind = node.get("type").and_then(Value::as_str).unwrap_or("paragraph");
    let attrs = node.get("attrs").unwrap_or(&Value::Null);
    if kind == "heading" {
        let level = attrs.get("level").and_then(Value::as_u64).unwrap_or(1).clamp(1, 6);
        return format!("Heading{level}");
    }
    attrs
        .get("styleId")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(|value| value.to_string())
        .unwrap_or_else(|| "Normal".to_string())
}

fn walk_styles(value: &Value, counts: &mut std::collections::HashMap<String, u32>) {
    match value {
        Value::Object(map) => {
            let kind = map.get("type").and_then(Value::as_str);
            if let Some("paragraph") | Some("heading") = kind {
                let id = resolve_style_id(value);
                *counts.entry(id).or_insert(0) += 1;
            }
            if let Some(children) = map.get("content").and_then(Value::as_array) {
                for child in children {
                    walk_styles(child, counts);
                }
            }
        }
        Value::Array(entries) => {
            for entry in entries {
                walk_styles(entry, counts);
            }
        }
        _ => {}
    }
}

fn collect_styles(document: &Value) -> Vec<Value> {
    let mut counts: std::collections::HashMap<String, u32> = std::collections::HashMap::new();
    walk_styles(document, &mut counts);
    let mut styles: Vec<Value> = counts
        .iter()
        .map(|(id, count)| {
            json!({ "id": id, "name": style_name(id), "paragraphs": count })
        })
        .collect();
    styles.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    styles
}

fn count_sections(document: &Value) -> u32 {
    let mut breaks = 0u32;
    walk_section_breaks(document, &mut breaks);
    breaks.saturating_add(1)
}

fn walk_section_breaks(value: &Value, count: &mut u32) {
    match value {
        Value::Object(map) => {
            if map.get("attrs").and_then(|a| a.get("sectionBreak")).is_some() {
                *count += 1;
            }
            if let Some(children) = map.get("content").and_then(Value::as_array) {
                for child in children {
                    walk_section_breaks(child, count);
                }
            }
        }
        Value::Array(entries) => {
            for entry in entries {
                walk_section_breaks(entry, count);
            }
        }
        _ => {}
    }
}

fn walk_revisions(value: &Value, items: &mut Vec<Value>) {
    match value {
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("text") {
                let text = map.get("text").and_then(Value::as_str).unwrap_or("").to_string();
                if let Some(marks) = map.get("marks").and_then(Value::as_array) {
                    for mark in marks {
                        let kind = mark.get("type").and_then(Value::as_str).unwrap_or("");
                        let (rev_type, tag) = match kind {
                            "revisionIns" => ("ins", "revisionIns"),
                            "revisionDel" => ("del", "revisionDel"),
                            _ => continue,
                        };
                        let attrs = mark.get("attrs").unwrap_or(&Value::Null);
                        items.push(json!({
                            "id": attrs.get("id").and_then(Value::as_str).unwrap_or(""),
                            "type": rev_type,
                            "mark": tag,
                            "author": attrs.get("author").and_then(Value::as_str).unwrap_or(""),
                            "date": attrs.get("date").and_then(Value::as_str).unwrap_or(""),
                            "text": text,
                        }));
                    }
                }
            }
            if let Some(children) = map.get("content").and_then(Value::as_array) {
                for child in children {
                    walk_revisions(child, items);
                }
            }
        }
        Value::Array(entries) => {
            for entry in entries {
                walk_revisions(entry, items);
            }
        }
        _ => {}
    }
}

fn docx_import(arguments: &Value) -> Result<Value, String> {
    let path = path_argument(arguments)?;
    let payload = crate::docx::import_docx(&path)?;
    serde_json::to_value(payload).map_err(|error| format!("序列化导入结果失败：{error}"))
}

fn docx_export(arguments: &Value) -> Result<Value, String> {
    let package = read_package(&path_argument(arguments)?)?;
    let output = arguments
        .get("output")
        .and_then(Value::as_str)
        .map(|value| value.to_string())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "缺少 output 参数".to_string())?;
    let page = package.page.unwrap_or_else(|| json!({}));
    let result = crate::docx::export_docx(&output, &package.document, &page)?;
    serde_json::to_value(result).map_err(|error| format!("序列化导出结果失败：{error}"))
}

fn count_words(text: &str) -> (usize, usize) {
    let mut cjk = 0usize;
    let mut latin = 0usize;
    let mut in_word = false;
    for character in text.chars() {
        let code = character as u32;
        let is_cjk = (0x3400..=0x4dbf).contains(&code)
            || (0x4e00..=0x9fff).contains(&code)
            || (0xf900..=0xfaff).contains(&code);
        let is_latin = character.is_ascii_alphanumeric() || character == '\'' || character == '-';
        if is_cjk {
            cjk += 1;
            in_word = false;
        } else if is_latin {
            if !in_word {
                latin += 1;
                in_word = true;
            }
        } else {
            in_word = false;
        }
    }
    let chars = text.chars().filter(|value| !value.is_whitespace()).count();
    (cjk + latin, chars)
}

fn count_nodes(value: &Value, kind: &str) -> usize {
    match value {
        Value::Object(map) => {
            let own = usize::from(map.get("type").and_then(Value::as_str) == Some(kind));
            let children = map
                .get("content")
                .and_then(Value::as_array)
                .map(|items| items.iter().map(|item| count_nodes(item, kind)).sum::<usize>())
                .unwrap_or(0);
            own + children
        }
        Value::Array(items) => items.iter().map(|item| count_nodes(item, kind)).sum(),
        _ => 0,
    }
}

fn count_toc_items(value: &Value) -> usize {
    match value {
        Value::Object(map) => {
            let own = map
                .get("type")
                .and_then(Value::as_str)
                .filter(|kind| *kind == "docToc")
                .map(|_| {
                    map.get("attrs")
                        .and_then(|attrs| attrs.get("items"))
                        .and_then(Value::as_array)
                        .map(Vec::len)
                        .unwrap_or(0)
                })
                .unwrap_or(0);
            let children = map
                .get("content")
                .and_then(Value::as_array)
                .map(|items| items.iter().map(|item| count_toc_items(item)).sum::<usize>())
                .unwrap_or(0);
            own + children
        }
        Value::Array(items) => items.iter().map(|item| count_toc_items(item)).sum(),
        _ => 0,
    }
}

fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "penna_info",
            "description": "读取文档的基本信息：标题、字数、字符数、段落数与字节数。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_read_text",
            "description": "读取文档正文纯文本，可限制返回字符数；用于摘要、检索与校对。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" },
                    "limit": { "type": "integer", "description": "最多返回字符数，默认 20000" }
                },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_word_count",
            "description": "统计文档的字数与不计空格的字符数（中文按字、英文按词）。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_validate_package",
            "description": "校验文档结构、纸张尺寸与正文 content 数组。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_comments_list",
            "description": "读取文档的批注线程：引用文字、批注正文、解决状态、时间与回复；只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_outline",
            "description": "读取文档标题大纲树：按正文顺序返回标题级别与文字；只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_revisions_list",
            "description": "列出文档中的修订记录：编号、类型（ins/del）、作者、时间与摘要文本；只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_styles_list",
            "description": "列出文档使用的段落样式：样式 id、中文名与使用段落数；只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_docx_import",
            "description": "读取 .docx，返回 Tiptap 文档 JSON、页面设置、标题、纯文本与降级清单；不写入任何文件。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "本机绝对路径，指向 .docx 文件" } },
                "required": ["path"]
            }
        }),
        json!({
            "name": "penna_docx_export",
            "description": "把文档导出为 .docx 副本；支持标题、字符样式、表格、图片、页面设置与页眉页脚，返回字节数与降级清单。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "本机绝对路径，指向 .docx 或 .txt 文件" },
                    "output": { "type": "string", "description": "本机绝对路径，导出目标 .docx" }
                },
                "required": ["path", "output"]
            }
        }),
    ]
}
