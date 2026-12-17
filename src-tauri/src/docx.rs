use base64::Engine;
use roxmltree::{Document, Node};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const W_NS: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A_NS: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const WP_NS: &str = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const REL_NS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Degradation {
    kind: String,
    count: usize,
    detail: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxImportPayload {
    pub(crate) document: Value,
    pub(crate) page: Option<Value>,
    pub(crate) comments: Option<Value>,
    pub(crate) title: String,
    pub(crate) text: String,
    pub(crate) warnings: Vec<Degradation>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxExportResult {
    pub(crate) path: String,
    pub(crate) bytes: u64,
    pub(crate) warnings: Vec<Degradation>,
}

#[derive(Clone)]
struct Relationship {
    target: String,
    external: bool,
}

#[derive(Default)]
struct Ctx {
    body: String,
    rels: Vec<String>,
    media: Vec<(String, Vec<u8>)>,
    warnings: Vec<Degradation>,
    next_rel: u32,
    next_image: u32,
    style_ids: HashMap<String, String>,
    comment_threads: HashMap<String, String>,
    comment_numbers: HashMap<String, u32>,
    comment_order: Vec<(u32, String)>,
    footnote_texts: HashMap<String, String>,
    footnote_numbers: HashMap<String, u32>,
    footnote_order: Vec<(u32, String)>,
    next_bookmark: u32,
}

impl Ctx {
    fn warn(&mut self, kind: &str, detail: &str) {
        if let Some(item) = self.warnings.iter_mut().find(|item| item.kind == kind) {
            item.count += 1;
            return;
        }
        self.warnings.push(Degradation {
            kind: kind.into(),
            count: 1,
            detail: detail.into(),
        });
    }
}

pub fn import_docx(path: &str) -> Result<DocxImportPayload, String> {
    let raw = PathBuf::from(path);
    if !raw.is_absolute() {
        return Err("路径必须是本机绝对路径".into());
    }
    if !raw.is_file() {
        return Err("docx 文件不存在".into());
    }
    if raw.extension().and_then(|value| value.to_str()).map(|value| value.eq_ignore_ascii_case("docx")) != Some(true) {
        return Err("请选择 .docx 文件".into());
    }
    let title = raw
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "未命名文档".into());

    if let Some((document, page, comments)) = read_native_docx(path)? {
        let text = crate::extract_text(&document);
        return Ok(DocxImportPayload {
            document,
            page,
            comments,
            title,
            text,
            warnings: Vec::new(),
        });
    }

    let mut zip = ZipArchive::new(File::open(&raw).map_err(|e| format!("打开 docx 失败：{e}"))?)
        .map_err(|e| format!("docx 不是合法 zip：{e}"))?;
    let document_xml = read_entry(&mut zip, "word/document.xml")?;
    let rels_xml = read_entry(&mut zip, "word/_rels/document.xml.rels").unwrap_or_default();
    let rels = parse_relationships(&rels_xml);
    let media = load_media(&mut zip, &rels);
    let footnotes = import_footnotes(&mut zip);

    let parsed = Document::parse(&document_xml).map_err(|e| format!("document.xml 解析失败：{e}"))?;
    let body = parsed
        .root_element()
        .children()
        .find(|node| node.has_tag_name((W_NS, "body")))
        .ok_or_else(|| "document.xml 缺少 body".to_string())?;

    let settings_xml = read_entry(&mut zip, "word/settings.xml").unwrap_or_default();
    let styles_xml = read_entry(&mut zip, "word/styles.xml").unwrap_or_default();
    let theme_xml = read_entry(&mut zip, "word/theme/theme1.xml").unwrap_or_default();
    let numbering_xml = read_entry(&mut zip, "word/numbering.xml").unwrap_or_default();
    let styles = StyleSheet::parse(&styles_xml, &theme_xml, &numbering_xml);
    // 中文 Word 默认开着“文档网格”：每行高度会被吸附到 linePitch（常见 312 twips = 15.6pt）。
    // 不还原这条规则，一页会比 Word 多塞两行，翻页位置全错。
    let grid_px = doc_grid_px(body);
    let mut blocks = Vec::new();
    let mut list_counters: HashMap<(i32, u8), i64> = HashMap::new();
    let mut page_value = None;
    let mut warnings = scan_degradations(&document_xml);
    for child in body.children().filter(Node::is_element) {
        if child.has_tag_name((W_NS, "p")) {
            if let Some(mut node) = parse_paragraph(child, &styles, &rels, &media, &footnotes, &mut warnings, grid_px, &mut list_counters) {
                let extras = detach_wide_images(&mut node);
                // 空段落也是排版的一部分（段前距、占位、分页），必须保留，否则整篇会少排几页。
                // 但「固定行距」的空段落常常只是 Word 留下的 15pt 占位，保留反而会多顶出一页，跳过。
                let empty = node.get("content").and_then(Value::as_array).map(|items| items.is_empty()).unwrap_or(false);
                let exact = node.get("attrs").and_then(|a| a.get("lineRule")).and_then(Value::as_str) == Some("exact");
                if !(empty && exact) {
                    push_block(&mut blocks, node);
                }
                for extra in extras {
                    blocks.push(extra);
                }
            }
            // 文本框：Word 把框内文字放在 wp:anchor 的 w:txbxContent 里，按阅读顺序补成普通段落。
            let boxes: Vec<Node> = child.descendants().filter(|node| node.has_tag_name((W_NS, "txbxContent"))).collect();
            for txbx in boxes {
                for inner in txbx.children().filter(|node| node.has_tag_name((W_NS, "p"))) {
                    if let Some(value) = parse_paragraph(inner, &styles, &rels, &media, &footnotes, &mut warnings, grid_px, &mut list_counters) {
                        push_block(&mut blocks, value);
                    }
                }
            }
        } else if child.has_tag_name((W_NS, "tbl")) {
            blocks.push(parse_table(child, &styles, &rels, &media, &footnotes, &mut warnings, grid_px, &mut list_counters));
        } else if child.has_tag_name((W_NS, "sectPr")) {
            page_value = Some(parse_page(child, &rels, &mut zip));
        }
    }

    if let Some(sect) = body.children().filter(Node::is_element).find(|node| node.has_tag_name((W_NS, "sectPr"))) {
        page_value = Some(parse_page(sect, &rels, &mut zip));
    }
    let even_odd = settings_xml.contains("<w:evenAndOddHeaders");
    match page_value.as_mut() {
        Some(page) => {
            page["evenOdd"] = json!(even_odd);
        }
        None => {
            page_value = Some(json!({ "evenOdd": even_odd }));
        }
    }

    let mut document = json!({ "type": "doc", "content": blocks });
    attach_imported_footnotes(&mut document, &footnotes);
    let comments = import_comments(&mut zip, &document_xml);
    if let Some(value) = &comments {
        attach_comment_marks(&mut document, value);
    }
    let text = crate::extract_text(&document);
    if comments.is_some() {
        warnings.retain(|item| item.kind != "批注");
    }
    Ok(DocxImportPayload {
        document,
        page: page_value,
        comments,
        title,
        text,
        warnings,
    })
}

/// 宽图（老师文件里的表格截图、示意图）在 Word 里是浮动的，但阅读顺序上属于它所在段落之后；
/// 拆成独立图片段落，避免和正文文字挤在同一段里导致顺序错乱。
fn detach_wide_images(node: &mut Value) -> Vec<Value> {
    let mut extras = Vec::new();
    if let Some(content) = node.get_mut("content").and_then(Value::as_array_mut) {
        let mut kept = Vec::new();
        for item in content.drain(..) {
            let wide = item.get("type").and_then(Value::as_str) == Some("image")
                && item
                    .get("attrs")
                    .and_then(|attrs| attrs.get("width"))
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0)
                    >= 420.0;
            if wide {
                extras.push(json!({ "type": "paragraph", "content": [item] }));
            } else {
                kept.push(item);
            }
        }
        *content = kept;
    }
    extras
}

/// 相邻、同一 numId/ilvl 的列表段落合并到同一个列表节点里。
fn push_block(blocks: &mut Vec<Value>, node: Value) {
    let kind = node.get("type").and_then(Value::as_str).unwrap_or_default();
    if kind == "bulletList" || kind == "orderedList" {
        let key = node.get("attrs").and_then(|attrs| attrs.get("listKey")).and_then(Value::as_str).map(str::to_string);
        if let Some(key) = key {
            if let Some(last) = blocks.last_mut() {
                let last_kind = last.get("type").and_then(Value::as_str).unwrap_or_default();
                let last_key = last.get("attrs").and_then(|attrs| attrs.get("listKey")).and_then(Value::as_str);
                if last_kind == kind && last_key == Some(key.as_str()) {
                    if let (Some(items), Some(new_items)) = (
                        last.get_mut("content").and_then(Value::as_array_mut),
                        node.get("content").and_then(Value::as_array),
                    ) {
                        items.extend(new_items.iter().cloned());
                        return;
                    }
                }
            }
        }
    }
    blocks.push(node);
}

fn import_footnotes(zip: &mut ZipArchive<File>) -> HashMap<String, String> {    let mut notes = HashMap::new();
    let Ok(xml) = read_entry(zip, "word/footnotes.xml") else { return notes };
    let Ok(parsed) = Document::parse(&xml) else { return notes };
    for node in parsed.descendants().filter(|node| node.has_tag_name((W_NS, "footnote"))) {
        let id = node.attribute((W_NS, "id")).unwrap_or_default().trim().to_string();
        if id.is_empty() || id.starts_with('-') || id == "0" {
            continue;
        }
        let mut text = String::new();
        for child in node.children().filter(Node::is_element) {
            if child.has_tag_name((W_NS, "p")) {
                if !text.is_empty() {
                    text.push('\n');
                }
                for part in child.descendants().filter(|item| item.has_tag_name((W_NS, "t")) || item.has_tag_name((W_NS, "tab")) || item.has_tag_name((W_NS, "br"))) {
                    if part.has_tag_name((W_NS, "t")) {
                        text.push_str(part.text().unwrap_or_default());
                    } else if part.has_tag_name((W_NS, "tab")) {
                        text.push('\t');
                    } else {
                        text.push('\n');
                    }
                }
            }
        }
        let text = text.trim().to_string();
        if !text.is_empty() {
            notes.insert(id, text);
        }
    }
    notes
}

fn attach_imported_footnotes(document: &mut Value, notes: &HashMap<String, String>) {
    let Some(content) = document.get_mut("content").and_then(Value::as_array_mut) else { return };
    let mut refs: Vec<(String, u64)> = Vec::new();
    fn walk(nodes: &mut [Value], counter: &mut u64, refs: &mut Vec<(String, u64)>) {
        for node in nodes {
            let kind = node.get("type").and_then(Value::as_str).unwrap_or("");
            if kind == "footnoteRef" {
                let id = node.get("attrs").and_then(|attrs| attrs.get("id")).and_then(Value::as_str).unwrap_or("").to_string();
                if id.is_empty() {
                    continue;
                }
                *counter += 1;
                let number = *counter;
                if let Some(attrs) = node.get_mut("attrs").and_then(Value::as_object_mut) {
                    attrs.insert("number".into(), json!(number));
                }
                refs.push((id, number));
            }
            if let Some(children) = node.get_mut("content").and_then(Value::as_array_mut) {
                walk(children, counter, refs);
            }
        }
    }
    let mut counter = 0u64;
    walk(content, &mut counter, &mut refs);
    if refs.is_empty() {
        return;
    }
    let mut out_notes = Vec::new();
    for (id, number) in refs {
        if let Some(text) = notes.get(&id) {
            out_notes.push(json!({ "id": format!("fn-{id}-{number}"), "text": text }));
        }
    }
    if !out_notes.is_empty() {
        content.push(json!({ "type": "footnoteList", "attrs": { "notes": out_notes } }));
    }
}

fn import_comments(zip: &mut ZipArchive<File>, document_xml: &str) -> Option<Value> {
    let xml = read_entry(zip, "word/comments.xml").ok()?;
    let parsed = Document::parse(&xml).ok()?;
    let mut quotes: HashMap<String, String> = HashMap::new();
    if let Ok(doc) = Document::parse(document_xml) {
        let mut active: Vec<String> = Vec::new();
        let mut buffer: HashMap<String, String> = HashMap::new();
        for node in doc.descendants() {
            if node.has_tag_name((W_NS, "commentRangeStart")) {
                if let Some(id) = node.attribute((W_NS, "id")) {
                    let id = id.to_string();
                    buffer.entry(id.clone()).or_default();
                    active.push(id);
                }
            } else if node.has_tag_name((W_NS, "commentRangeEnd")) {
                if let Some(id) = node.attribute((W_NS, "id")) {
                    if let Some(text) = buffer.remove(id) {
                        quotes.insert(id.to_string(), text.trim().to_string());
                    }
                    active.retain(|item| item != id);
                }
            } else if node.has_tag_name((W_NS, "t")) && !active.is_empty() {
                let text = node.text().unwrap_or_default();
                for id in &active {
                    buffer.entry(id.clone()).or_default().push_str(text);
                }
            }
        }
    }
    let mut threads = Vec::new();
    for node in parsed.descendants().filter(|node| node.has_tag_name((W_NS, "comment"))) {
        let id = node.attribute((W_NS, "id")).unwrap_or_default().trim().to_string();
        if id.is_empty() {
            continue;
        }
        let author = node.attribute((W_NS, "author")).unwrap_or("").trim().to_string();
        let mut body = String::new();
        for text in node.descendants().filter(|item| item.has_tag_name((W_NS, "t"))) {
            body.push_str(text.text().unwrap_or_default());
        }
        if !author.is_empty() {
            body.push_str("\n—— ");
            body.push_str(&author);
        }
        threads.push(json!({
            "id": format!("docx-{id}"),
            "quote": quotes.get(&id).cloned().unwrap_or_default(),
            "body": body,
            "resolved": false,
            "createdAt": 0,
            "replies": []
        }));
    }
    if threads.is_empty() {
        None
    } else {
        Some(json!({ "threads": threads }))
    }
}

fn attach_comment_marks(document: &mut Value, comments: &Value) {
    let mut pending: Vec<(String, String)> = comments
        .get("threads")
        .and_then(Value::as_array)
        .map(|threads| {
            threads
                .iter()
                .filter_map(|thread| {
                    let id = thread.get("id").and_then(Value::as_str)?;
                    let quote = thread.get("quote").and_then(Value::as_str)?.trim();
                    (!quote.is_empty()).then(|| (id.to_string(), quote.to_string()))
                })
                .collect()
        })
        .unwrap_or_default();
    attach_comment_nodes(document, &mut pending);
}

fn attach_comment_nodes(node: &mut Value, pending: &mut Vec<(String, String)>) {
    let Some(content) = node.get_mut("content").and_then(Value::as_array_mut) else { return };
    let mut index = 0;
    while index < content.len() {
        let is_text = content[index].get("type").and_then(Value::as_str) == Some("text");
        if is_text {
            let text = content[index].get("text").and_then(Value::as_str).unwrap_or("").to_string();
            let already = content[index]
                .get("marks")
                .and_then(Value::as_array)
                .map(|marks| marks.iter().any(|mark| mark.get("type").and_then(Value::as_str) == Some("comment")))
                .unwrap_or(false);
            let mut matched = None;
            if !already {
                for (slot, (id, quote)) in pending.iter().enumerate() {
                    if let Some(position) = text.find(quote.as_str()) {
                        matched = Some((slot, id.clone(), quote.clone(), position));
                        break;
                    }
                }
            }
            if let Some((slot, id, quote, position)) = matched {
                pending.remove(slot);
                let mut marked = content[index].clone();
                marked["text"] = json!(quote);
                let marks = marked
                    .get_mut("marks")
                    .and_then(Value::as_array_mut)
                    .map(|items| items.to_vec())
                    .unwrap_or_default();
                let mut marks = marks;
                marks.push(json!({ "type": "comment", "attrs": { "commentId": id, "resolved": false } }));
                marked["marks"] = Value::Array(marks);
                let before = text[..position].to_string();
                let after = text[position + quote.len()..].to_string();
                let mut replacement = Vec::new();
                if !before.is_empty() {
                    let mut node = content[index].clone();
                    node["text"] = json!(before);
                    replacement.push(node);
                }
                replacement.push(marked);
                if !after.is_empty() {
                    let mut node = content[index].clone();
                    node["text"] = json!(after);
                    replacement.push(node);
                }
                let count = replacement.len();
                content.splice(index..=index, replacement);
                index += count;
                continue;
            }
        } else {
            attach_comment_nodes(&mut content[index], pending);
        }
        index += 1;
    }
}

fn read_entry(zip: &mut ZipArchive<File>, name: &str) -> Result<String, String> {
    let mut file = zip.by_name(name).map_err(|e| format!("docx 缺少 {name}：{e}"))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|e| format!("读取 {name} 失败：{e}"))?;
    String::from_utf8(bytes).map_err(|e| format!("{name} 不是 UTF-8：{e}"))
}

fn parse_relationships(xml: &str) -> HashMap<String, Relationship> {
    let mut map = HashMap::new();
    if xml.trim().is_empty() {
        return map;
    }
    if let Ok(doc) = Document::parse(xml) {
        for node in doc.descendants().filter(|node| node.has_tag_name((REL_NS, "Relationship"))) {
            let id = node.attribute("Id").unwrap_or_default().to_string();
            let target = node.attribute("Target").unwrap_or_default().to_string();
            let external = node.attribute("TargetMode").map(|value| value.eq_ignore_ascii_case("External")).unwrap_or(false);
            if !id.is_empty() {
                map.insert(id, Relationship { target, external });
            }
        }
    }
    map
}

fn normalize_zip_path(target: &str) -> String {
    let normalized = target.replace('\\', "/");
    let mut parts: Vec<&str> = Vec::new();
    for part in normalized.split('/') {
        match part {
            "" | "." => continue,
            ".." => {
                parts.pop();
            }
            value => parts.push(value),
        }
    }
    parts.join("/")
}

fn rel_zip_path(target: &str, base: &str) -> String {
    if target.starts_with('/') {
        return target.trim_start_matches('/').to_string();
    }
    normalize_zip_path(&format!("{base}/{target}"))
}

fn load_media(zip: &mut ZipArchive<File>, rels: &HashMap<String, Relationship>) -> HashMap<String, Vec<u8>> {
    let mut map = HashMap::new();
    for rel in rels.values() {
        if rel.external {
            continue;
        }
        let target = rel_zip_path(&rel.target, "word");
        if !target.starts_with("word/media/") {
            continue;
        }
        if let Ok(mut file) = zip.by_name(&target) {
            let mut bytes = Vec::new();
            if file.read_to_end(&mut bytes).is_ok() {
                map.insert(target, bytes);
            }
        }
    }
    map
}

fn val<'a, 'input>(node: Node<'a, 'input>) -> Option<&'a str> {
    node.attribute((W_NS, "val"))
}

fn find_child<'a, 'input>(node: Node<'a, 'input>, name: &str) -> Option<Node<'a, 'input>> {
    node.children().filter(Node::is_element).find(|child| child.has_tag_name((W_NS, name)))
}

#[derive(Clone, Default, Debug)]
struct RunProps {
    bold: Option<bool>,
    italic: Option<bool>,
    underline: Option<bool>,
    strike: Option<bool>,
    color: Option<String>,
    size: Option<f32>,
    font: Option<String>,
    highlight: Option<String>,
    vert: Option<String>,
    caps: Option<bool>,
}

impl RunProps {
    fn overlay(&mut self, other: &RunProps) {
        if other.bold.is_some() {
            self.bold = other.bold;
        }
        if other.italic.is_some() {
            self.italic = other.italic;
        }
        if other.underline.is_some() {
            self.underline = other.underline;
        }
        if other.strike.is_some() {
            self.strike = other.strike;
        }
        if other.color.is_some() {
            self.color = other.color.clone();
        }
        if other.size.is_some() {
            self.size = other.size;
        }
        if other.font.is_some() {
            self.font = other.font.clone();
        }
        if other.highlight.is_some() {
            self.highlight = other.highlight.clone();
        }
        if other.vert.is_some() {
            self.vert = other.vert.clone();
        }
        if other.caps.is_some() {
            self.caps = other.caps;
        }
    }
}

#[derive(Clone, Default, Debug)]
struct ParaProps {
    align: Option<String>,
    line: Option<i32>,
    line_rule: Option<String>,
    before: Option<i32>,
    after: Option<i32>,
    ind_left: Option<i32>,
    ind_first: Option<i32>,
    ind_first_chars: Option<i32>,
    has_spacing: bool,
    has_ind: bool,
    num_id: Option<i32>,
    ilvl: Option<u8>,
    shading: Option<String>,
    outline: Option<u8>,
    page_break: bool,
}

impl ParaProps {
    fn overlay(&mut self, other: &ParaProps) {
        if other.align.is_some() {
            self.align = other.align.clone();
        }
        if other.line.is_some() {
            self.line = other.line;
            self.line_rule = other.line_rule.clone();
        }
        if other.before.is_some() {
            self.before = other.before;
        }
        if other.after.is_some() {
            self.after = other.after;
        }
        if other.ind_left.is_some() {
            self.ind_left = other.ind_left;
        }
        if other.ind_first.is_some() {
            self.ind_first = other.ind_first;
            self.ind_first_chars = None;
        }
        if other.ind_first_chars.is_some() {
            self.ind_first_chars = other.ind_first_chars;
            self.ind_first = None;
        }
        if other.shading.is_some() {
            self.shading = other.shading.clone();
        }
        if other.outline.is_some() {
            self.outline = other.outline;
        }
        if other.page_break {
            self.page_break = true;
        }
        if other.has_spacing {
            self.has_spacing = true;
        }
        if other.has_ind {
            self.has_ind = true;
        }
        if other.num_id.is_some() {
            self.num_id = other.num_id;
        }
        if other.ilvl.is_some() {
            self.ilvl = other.ilvl;
        }
    }
}

#[derive(Clone, Default)]
struct StyleDef {
    based_on: Option<String>,
    run: RunProps,
    para: ParaProps,
}

#[derive(Clone, Default)]
struct ThemeFonts {
    major_ea: String,
    minor_ea: String,
    major_latin: String,
    minor_latin: String,
}

impl ThemeFonts {
    fn parse(xml: &str) -> ThemeFonts {
        let mut fonts = ThemeFonts::default();
        let Ok(doc) = Document::parse(xml) else {
            return fonts;
        };
        for scheme in doc.root_element().descendants().filter(|node| node.has_tag_name("fontScheme")) {
            for group in scheme.children().filter(Node::is_element) {
                let major = group.has_tag_name("majorFont");
                if !major && !group.has_tag_name("minorFont") {
                    continue;
                }
                for face in group.children().filter(Node::is_element) {
                    let typeface = face.attribute("typeface").unwrap_or("").to_string();
                    match face.tag_name().name() {
                        "latin" => {
                            if major {
                                fonts.major_latin = typeface;
                            } else {
                                fonts.minor_latin = typeface;
                            }
                        }
                        "ea" => {
                            if major {
                                fonts.major_ea = typeface;
                            } else {
                                fonts.minor_ea = typeface;
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
        fonts
    }

    fn ea(&self, major: bool) -> String {
        let value = if major { &self.major_ea } else { &self.minor_ea };
        if value.trim().is_empty() {
            if major { "宋体".into() } else { "等线".into() }
        } else {
            value.clone()
        }
    }
}

#[derive(Clone, Default)]
struct StyleSheet {
    default_run: RunProps,
    default_para: ParaProps,
    styles: HashMap<String, StyleDef>,
    theme: ThemeFonts,
    numbering: Numbering,
}

#[derive(Clone, Default)]
struct NumLevel {
    fmt: String,
    text: String,
    start: i64,
    suff: String,
}

/// 编号直接贴在正文前（w:suff="nothing"，如「8．下列…」「（1）…」）时，把 lvlText 里的 %1 换成实际数字。
fn format_list_label(text: &str, fmt: &str, value: i64) -> String {
    let rendered = match fmt {
        "lowerLetter" => {
            let mut s = String::new();
            let mut n = value.max(1);
            while n > 0 {
                n -= 1;
                s.insert(0, (b'a' + (n % 26) as u8) as char);
                n /= 26;
            }
            s
        }
        "upperLetter" => format_list_label(text, "lowerLetter", value).to_uppercase(),
        "lowerRoman" | "upperRoman" => {
            let table = [
                (1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"),
                (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i"),
            ];
            let mut n = value.max(1);
            let mut s = String::new();
            for (num, sym) in table {
                while n >= num {
                    s.push_str(sym);
                    n -= num;
                }
            }
            if fmt == "upperRoman" { s.to_uppercase() } else { s }
        }
        "chineseCounting" | "chineseCountingThousand" | "taiwaneseCounting" | "ideographDigital" | "japaneseCounting" => {
            let digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
            let n = value.max(0) as usize;
            if n < 10 {
                digits[n].to_string()
            } else if n < 20 {
                format!("十{}", if n % 10 == 0 { String::new() } else { digits[n % 10].to_string() })
            } else if n < 100 {
                format!("{}{}{}", digits[n / 10], "十", if n % 10 == 0 { String::new() } else { digits[n % 10].to_string() })
            } else {
                n.to_string()
            }
        }
        _ => value.to_string(),
    };
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '%' {
            let mut num = String::new();
            while let Some(&next) = chars.peek() {
                if next.is_ascii_digit() {
                    num.push(next);
                    chars.next();
                } else {
                    break;
                }
            }
            if !num.is_empty() {
                out.push_str(&rendered);
                continue;
            }
        }
        out.push(ch);
    }
    if out.is_empty() {
        rendered
    } else {
        out
    }
}

#[derive(Clone, Default)]
struct Numbering {
    /// numId -> abstractNumId
    nums: HashMap<i32, String>,
    /// abstractNumId -> ilvl -> level
    levels: HashMap<String, HashMap<u8, NumLevel>>,
}

impl Numbering {
    fn parse(xml: &str, override_xml: &str) -> Numbering {
        let mut numbering = Numbering::default();
        if let Ok(doc) = Document::parse(xml) {
            let root = doc.root_element();
            for abstract_num in root.children().filter(|node| node.has_tag_name((W_NS, "abstractNum"))) {
                let Some(id) = abstract_num.attribute((W_NS, "abstractNumId")) else { continue };
                let mut map = HashMap::new();
                for lvl in abstract_num.children().filter(|node| node.has_tag_name((W_NS, "lvl"))) {
                    let ilvl = lvl.attribute((W_NS, "ilvl")).and_then(|value| value.parse::<u8>().ok()).unwrap_or(0);
                    let fmt = lvl
                        .children()
                        .find(|node| node.has_tag_name((W_NS, "numFmt")))
                        .and_then(val)
                        .unwrap_or("decimal")
                        .to_string();
                    let text = lvl
                        .children()
                        .find(|node| node.has_tag_name((W_NS, "lvlText")))
                        .and_then(val)
                        .unwrap_or_default()
                        .to_string();
                    let start = lvl
                        .children()
                        .find(|node| node.has_tag_name((W_NS, "start")))
                        .and_then(val)
                        .and_then(|value| value.parse::<i64>().ok())
                        .unwrap_or(1);
                    let suff = lvl
                        .children()
                        .find(|node| node.has_tag_name((W_NS, "suff")))
                        .and_then(val)
                        .unwrap_or("tab")
                        .to_string();
                    map.insert(ilvl, NumLevel { fmt, text, start, suff });
                }
                numbering.levels.insert(id.to_string(), map);
            }
            for num in root.children().filter(|node| node.has_tag_name((W_NS, "num"))) {
                let Some(id) = num.attribute((W_NS, "numId")).and_then(|value| value.parse::<i32>().ok()) else { continue };
                if let Some(abs) = num
                    .children()
                    .find(|node| node.has_tag_name((W_NS, "abstractNumId")))
                    .and_then(val)
                {
                    numbering.nums.insert(id, abs.to_string());
                }
            }
        }
        // num 覆盖（w:lvlOverride）只影响起始编号，这里按需读取 startOverride。
        if let Ok(doc) = Document::parse(override_xml) {
            for num in doc.root_element().children().filter(|node| node.has_tag_name((W_NS, "num"))) {
                let Some(id) = num.attribute((W_NS, "numId")).and_then(|value| value.parse::<i32>().ok()) else { continue };
                let Some(abs) = numbering.nums.get(&id).cloned() else { continue };
                for lvl_override in num.children().filter(|node| node.has_tag_name((W_NS, "lvlOverride"))) {
                    let ilvl = lvl_override.attribute((W_NS, "ilvl")).and_then(|value| value.parse::<u8>().ok()).unwrap_or(0);
                    if let Some(start) = lvl_override
                        .children()
                        .find(|node| node.has_tag_name((W_NS, "startOverride")))
                        .and_then(val)
                        .and_then(|value| value.parse::<i64>().ok())
                    {
                        if let Some(level) = numbering.levels.get_mut(&abs).and_then(|map| map.get_mut(&ilvl)) {
                            level.start = start;
                        }
                    }
                }
            }
        }
        numbering
    }

    fn level(&self, num_id: i32, ilvl: u8) -> Option<&NumLevel> {
        let abs = self.nums.get(&num_id)?;
        let map = self.levels.get(abs)?;
        map.get(&ilvl).or_else(|| map.values().next())
    }
}

fn highlight_fill(name: &str) -> Option<&'static str> {
    Some(match name {
        "yellow" => "#FFFF00",
        "green" => "#00FF00",
        "cyan" => "#00FFFF",
        "magenta" => "#FF00FF",
        "blue" => "#0000FF",
        "red" => "#FF0000",
        "darkBlue" => "#000080",
        "darkCyan" => "#008080",
        "darkGreen" => "#008000",
        "darkMagenta" => "#800080",
        "darkRed" => "#800000",
        "darkYellow" => "#808000",
        "lightGray" => "#C0C0C0",
        "darkGray" => "#808080",
        "black" => "#000000",
        "white" => "#FFFFFF",
        _ => return None,
    })
}

fn font_from_rfonts(node: Node, theme: &ThemeFonts) -> Option<String> {
    let attr = |name: &str| node.attribute((W_NS, name)).map(str::trim).filter(|value| !value.is_empty());
    if let Some(value) = attr("eastAsia") {
        return Some(value.to_string());
    }
    if let Some(value) = attr("eastAsiaTheme") {
        return Some(theme.ea(value.to_ascii_lowercase().contains("major")));
    }
    if let Some(value) = attr("ascii") {
        return Some(value.to_string());
    }
    if let Some(value) = attr("asciiTheme") {
        let low = value.to_ascii_lowercase();
        let font = if low.contains("major") { &theme.major_latin } else { &theme.minor_latin };
        if !font.is_empty() {
            return Some(font.clone());
        }
    }
    if let Some(value) = attr("hAnsi") {
        return Some(value.to_string());
    }
    None
}

fn parse_run_props(node: Node, theme: &ThemeFonts) -> RunProps {
    let mut props = RunProps::default();
    let mut size_cs: Option<f32> = None;
    for child in node.children().filter(Node::is_element) {
        match child.tag_name().name() {
            "b" => props.bold = Some(!flag_off(child)),
            "i" => props.italic = Some(!flag_off(child)),
            "strike" | "dstrike" => props.strike = Some(!flag_off(child)),
            "u" => props.underline = Some(val(child).map(|value| value != "none").unwrap_or(true)),
            "color" => {
                if let Some(value) = val(child) {
                    if !value.eq_ignore_ascii_case("auto") {
                        props.color = Some(format!("#{}", value.to_uppercase()));
                    }
                }
            }
            "sz" => {
                if let Some(value) = val(child).and_then(|value| value.trim().parse::<f32>().ok()) {
                    props.size = Some(value);
                }
            }
            "szCs" => {
                size_cs = val(child).and_then(|value| value.trim().parse::<f32>().ok());
            }
            "highlight" => {
                if let Some(value) = val(child).and_then(highlight_fill) {
                    props.highlight = Some(value.to_string());
                }
            }
            "vertAlign" => props.vert = val(child).map(|value| value.to_string()),
            "caps" => props.caps = Some(!flag_off(child)),
            "rFonts" => props.font = font_from_rfonts(child, theme),
            _ => {}
        }
    }
    if props.size.is_none() {
        props.size = size_cs;
    }
    props
}

fn parse_para_props(node: Node) -> ParaProps {
    let mut props = ParaProps::default();
    for child in node.children().filter(Node::is_element) {
        match child.tag_name().name() {
            "jc" => {
                props.align = val(child).map(|value| {
                    match value {
                        "center" => "center",
                        "right" | "end" => "right",
                        "both" | "distribute" | "justify" => "justify",
                        _ => "left",
                    }
                    .to_string()
                });
            }
            "spacing" => {
                props.has_spacing = true;
                if let Some(value) = child.attribute((W_NS, "line")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.line = Some(value);
                }
                if let Some(value) = child.attribute((W_NS, "lineRule")) {
                    props.line_rule = Some(value.to_string());
                }
                if let Some(value) = child.attribute((W_NS, "before")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.before = Some(value);
                }
                if let Some(value) = child.attribute((W_NS, "after")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.after = Some(value);
                }
            }
            "ind" => {
                props.has_ind = true;
                if let Some(value) = child
                    .attribute((W_NS, "left"))
                    .or_else(|| child.attribute((W_NS, "start")))
                    .and_then(|value| value.trim().parse::<i32>().ok())
                {
                    props.ind_left = Some(value);
                }
                if let Some(value) = child.attribute((W_NS, "firstLine")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.ind_first = Some(value);
                }
                if let Some(value) = child.attribute((W_NS, "hanging")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.ind_first = Some(-value);
                }
                if let Some(value) = child.attribute((W_NS, "firstLineChars")).and_then(|value| value.trim().parse::<i32>().ok()) {
                    props.ind_first_chars = Some(value);
                }
            }
            "shd" => {
                if let Some(value) = child.attribute((W_NS, "fill")) {
                    if !value.eq_ignore_ascii_case("auto") && !value.trim().is_empty() {
                        props.shading = Some(format!("#{}", value.to_uppercase()));
                    }
                }
            }
            "outlineLvl" => props.outline = val(child).and_then(|value| value.parse::<u8>().ok()),
            "numPr" => {
                if let Some(num) = find_child(child, "numId").and_then(val).and_then(|value| value.parse::<i32>().ok()) {
                    props.num_id = Some(num);
                }
                if let Some(level) = find_child(child, "ilvl").and_then(val).and_then(|value| value.parse::<u8>().ok()) {
                    props.ilvl = Some(level);
                }
            }
            "pageBreakBefore" => props.page_break = !flag_off(child),
            _ => {}
        }
    }
    props
}

impl StyleSheet {
    fn parse(styles_xml: &str, theme_xml: &str, numbering_xml: &str) -> StyleSheet {
        let theme = ThemeFonts::parse(theme_xml);
        let mut sheet = StyleSheet { theme: theme.clone(), numbering: Numbering::parse(numbering_xml, numbering_xml), ..Default::default() };
        let Ok(doc) = Document::parse(styles_xml) else {
            return sheet;
        };
        let root = doc.root_element();
        if let Some(defaults) = root.children().find(|node| node.has_tag_name((W_NS, "docDefaults"))) {
            if let Some(rpr) = defaults
                .children()
                .find(|node| node.has_tag_name((W_NS, "rPrDefault")))
                .and_then(|node| node.children().find(|child| child.has_tag_name((W_NS, "rPr"))))
            {
                sheet.default_run = parse_run_props(rpr, &theme);
            }
            if let Some(ppr) = defaults
                .children()
                .find(|node| node.has_tag_name((W_NS, "pPrDefault")))
                .and_then(|node| node.children().find(|child| child.has_tag_name((W_NS, "pPr"))))
            {
                sheet.default_para = parse_para_props(ppr);
            }
        }
        for style in root.children().filter(|node| node.has_tag_name((W_NS, "style"))) {
            let Some(id) = style.attribute((W_NS, "styleId")) else {
                continue;
            };
            let kind = style.attribute((W_NS, "type")).unwrap_or("paragraph");
            if kind == "numbering" {
                continue;
            }
            let based_on = style
                .children()
                .find(|node| node.has_tag_name((W_NS, "basedOn")))
                .and_then(val)
                .map(|value| value.to_string());
            let run = style
                .children()
                .find(|node| node.has_tag_name((W_NS, "rPr")))
                .map(|node| parse_run_props(node, &theme))
                .unwrap_or_default();
            let para = style
                .children()
                .find(|node| node.has_tag_name((W_NS, "pPr")))
                .map(parse_para_props)
                .unwrap_or_default();
            // 没有显式 pStyle 的段落按默认段落样式（Normal）排：它常把正文字号设成 10.5pt（sz=21），
            // 漏掉会让整段变成 12pt 而折行、多出好几页。
            if kind == "paragraph" && style.attribute((W_NS, "default")) == Some("1") {
                sheet.default_run.overlay(&run);
                sheet.default_para.overlay(&para);
            }
            sheet.styles.insert(id.to_string(), StyleDef { based_on, run, para });
        }
        sheet
    }

    fn chain(&self, id: &str) -> Vec<&StyleDef> {
        let mut out = Vec::new();
        let mut current = Some(id.to_string());
        let mut guard = 0;
        while let Some(key) = current {
            guard += 1;
            if guard > 32 {
                break;
            }
            let Some(def) = self.styles.get(&key) else {
                break;
            };
            out.push(def);
            current = def.based_on.clone();
        }
        out.reverse();
        out
    }

    fn resolve_paragraph(&self, paragraph: Node) -> (RunProps, ParaProps) {
        let mut run = self.default_run.clone();
        let mut para = self.default_para.clone();
        let ppr = find_child(paragraph, "pPr");
        if let Some(id) = ppr.and_then(|props| find_child(props, "pStyle")).and_then(val) {
            for def in self.chain(id) {
                run.overlay(&def.run);
                para.overlay(&def.para);
            }
        }
        if let Some(props) = ppr {
            let direct = parse_para_props(props);
            // Word 语义：段落直接格式里的 spacing / ind 会整体替换继承值，缺省属性按 0 处理。
            if direct.has_spacing {
                para.before = Some(direct.before.unwrap_or(0));
                para.after = Some(direct.after.unwrap_or(0));
                if direct.line.is_none() {
                    para.line = None;
                    para.line_rule = None;
                }
            }
            if direct.has_ind {
                para.ind_left = Some(direct.ind_left.unwrap_or(0));
                para.ind_first = direct.ind_first;
                para.ind_first_chars = direct.ind_first_chars;
                if direct.ind_first.is_none() && direct.ind_first_chars.is_none() {
                    para.ind_first = Some(0);
                    para.ind_first_chars = None;
                }
            }
            para.overlay(&direct);
            if let Some(mark) = find_child(props, "rPr") {
                run.overlay(&parse_run_props(mark, &self.theme));
            }
        }
        (run, para)
    }

    fn resolve_run(&self, run: Node, base: &RunProps) -> RunProps {
        let mut props = base.clone();
        if let Some(rpr) = find_child(run, "rPr") {
            if let Some(id) = find_child(rpr, "rStyle").and_then(val) {
                for def in self.chain(id) {
                    props.overlay(&def.run);
                }
            }
            props.overlay(&parse_run_props(rpr, &self.theme));
        }
        props
    }
}

fn marks_from_props(props: &RunProps) -> Vec<Value> {
    let mut marks = Vec::new();
    if props.bold == Some(true) {
        marks.push(json!({ "type": "bold" }));
    }
    if props.italic == Some(true) {
        marks.push(json!({ "type": "italic" }));
    }
    if props.underline == Some(true) {
        marks.push(json!({ "type": "underline" }));
    }
    if props.strike == Some(true) {
        marks.push(json!({ "type": "strike" }));
    }
    if let Some(vert) = props.vert.as_deref() {
        match vert {
            "superscript" => marks.push(json!({ "type": "superscript" })),
            "subscript" => marks.push(json!({ "type": "subscript" })),
            _ => {}
        }
    }
    if let Some(fill) = props.highlight.clone() {
        marks.push(json!({ "type": "highlight", "attrs": { "color": fill } }));
    }
    let size = props.size.map(|half| format!("{}pt", ((half / 2.0) * 100.0).round() / 100.0));
    if props.color.is_some() || size.is_some() || props.font.is_some() {
        marks.push(json!({
            "type": "textStyle",
            "attrs": { "color": props.color, "fontFamily": props.font, "fontSize": size }
        }));
    }
    marks
}

fn paragraph_marks(run: Node) -> Vec<Value> {
    let mut marks = Vec::new();
    if let Some(props) = find_child(run, "rPr") {
        if props.children().any(|node| node.has_tag_name((W_NS, "b")) && !flag_off(node)) {
            marks.push(json!({ "type": "bold" }));
        }
        if props.children().any(|node| node.has_tag_name((W_NS, "i")) && !flag_off(node)) {
            marks.push(json!({ "type": "italic" }));
        }
        if let Some(underline) = find_child(props, "u") {
            if val(underline).map(|value| value != "none").unwrap_or(true) {
                marks.push(json!({ "type": "underline" }));
            }
        }
        if props.children().any(|node| node.has_tag_name((W_NS, "strike")) && !flag_off(node)) {
            marks.push(json!({ "type": "strike" }));
        }
        let color = find_child(props, "color").and_then(val).map(|value| format!("#{value}"));
        let size = find_child(props, "sz").and_then(val).and_then(|value| value.parse::<f32>().ok()).map(|half| format!("{}pt", half / 2.0));
        let font = find_child(props, "rFonts")
            .and_then(|node| node.attribute((W_NS, "eastAsia")).or_else(|| node.attribute((W_NS, "ascii"))))
            .map(|value| value.to_string());
        if color.is_some() || size.is_some() || font.is_some() {
            marks.push(json!({
                "type": "textStyle",
                "attrs": {
                    "color": color,
                    "fontFamily": font,
                    "fontSize": size
                }
            }));
        }
    }
    marks
}

fn flag_off(node: Node) -> bool {
    matches!(val(node), Some("0") | Some("false") | Some("off"))
}

fn text_value(text: &str, marks: &[Value]) -> Value {
    let mut map = Map::new();
    map.insert("type".into(), Value::String("text".into()));
    map.insert("text".into(), Value::String(text.into()));
    if !marks.is_empty() {
        map.insert("marks".into(), Value::Array(marks.to_vec()));
    }
    Value::Object(map)
}

fn parse_format_revision(run: Node) -> Option<Value> {
    let props = find_child(run, "rPr")?;
    let change = find_child(props, "rPrChange")?;
    let id = change.attribute((W_NS, "id")).unwrap_or("0").to_string();
    let author = change.attribute((W_NS, "author")).unwrap_or("").to_string();
    let date = change.attribute((W_NS, "date")).unwrap_or("").to_string();
    let old_props = find_child(change, "rPr");
    let old = match old_props {
        Some(old_props) => {
            let bold = old_props.children().any(|node| node.has_tag_name((W_NS, "b")) && !flag_off(node));
            let color = find_child(old_props, "color").and_then(val).map(|value| format!("#{value}"));
            let font_family = find_child(old_props, "rFonts")
                .and_then(|node| node.attribute((W_NS, "eastAsia")).or_else(|| node.attribute((W_NS, "ascii"))))
                .map(|value| value.to_string());
            let font_size = find_child(old_props, "sz").and_then(val).and_then(|value| value.parse::<f32>().ok()).map(|half| format!("{}pt", half / 2.0));
            json!({ "bold": bold, "color": color, "fontFamily": font_family, "fontSize": font_size })
        }
        None => json!({}),
    };
    Some(json!({
        "type": "revisionFormat",
        "attrs": { "id": id, "author": author, "date": date, "dateMs": chrono_parse_ms(&date), "old": old }
    }))
}

fn parse_run(
    run: Node,
    base: &RunProps,
    styles: &StyleSheet,
    rels: &HashMap<String, Relationship>,
    media: &HashMap<String, Vec<u8>>,
    footnotes: &HashMap<String, String>,
    warnings: &mut Vec<Degradation>,
) -> Vec<Value> {
    let mut marks = marks_from_props(&styles.resolve_run(run, base));
    if let Some(format_mark) = parse_format_revision(run) {
        marks.push(format_mark);
    }
    let mut nodes = Vec::new();
    let mut buffer = String::new();
    for child in run.children().filter(Node::is_element) {
        if child.has_tag_name((W_NS, "t")) {
            buffer.push_str(child.text().unwrap_or_default());
        } else if child.has_tag_name((W_NS, "tab")) {
            buffer.push('\t');
        } else if child.has_tag_name((W_NS, "br")) || child.has_tag_name((W_NS, "cr")) {
            let page_break = child.attribute((W_NS, "type")) == Some("page");
            if !buffer.is_empty() {
                nodes.push(text_value(&buffer, &marks));
                buffer.clear();
            }
            if page_break {
                // 分页符用 \u{000C} 记在文本里：编辑器里不可见，导出时还原成 <w:br w:type="page"/>。
                buffer.push('\u{000C}');
            } else {
                nodes.push(json!({ "type": "hardBreak" }));
            }
        } else if child.has_tag_name((W_NS, "footnoteReference")) || child.has_tag_name((W_NS, "endnoteReference")) {
            if !buffer.is_empty() {
                nodes.push(text_value(&buffer, &marks));
                buffer.clear();
            }
            let id = child.attribute((W_NS, "id")).unwrap_or_default().trim().to_string();
            let text = footnotes.get(&id).cloned().unwrap_or_default();
            nodes.push(json!({ "type": "footnoteRef", "attrs": { "id": id.clone(), "number": 0, "text": text } }));
        } else if child.has_tag_name((W_NS, "drawing")) {
            if !buffer.is_empty() {
                nodes.push(text_value(&buffer, &marks));
                buffer.clear();
            }
            if let Some(image) = parse_image(child, rels, media, warnings) {
                nodes.push(image);
            }
        }
    }
    if !buffer.is_empty() {
        nodes.push(text_value(&buffer, &marks));
    }
    nodes
}

fn revision_mark(kind: &str, id: &str, author: &str, date: &str) -> Value {
    let date_ms = chrono_parse_ms(date);
    json!({ "type": kind, "attrs": { "id": id, "author": author, "date": date, "dateMs": date_ms } })
}

fn chrono_parse_ms(date: &str) -> i64 {
    // 前端写入 ISO8601 带毫秒与时区；纯手写宽松解析，失败回落 0（不参与外部 crate）。
    let digits: Vec<i64> = date
        .split(|c: char| !c.is_ascii_digit())
        .filter(|value| !value.is_empty())
        .filter_map(|value| value.parse::<i64>().ok())
        .collect();
    if digits.len() < 6 {
        return 0;
    }
    let (y, mo, d, h, mi, s) = (digits[0], digits[1], digits[2], digits[3], digits[4], digits[5]);
    let ms = if digits.len() > 6 { digits[6] } else { 0 };
    let year = if mo <= 2 { y - 1 } else { y };
    let era = if year >= 0 { year / 400 } else { year / 400 - 1 };
    let yoe = year - era * 400;
    let doy = (153 * (if mo > 2 { mo - 3 } else { mo + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    (days * 86_400 + h * 3_600 + mi * 60 + s) * 1_000 + ms
}

fn parse_revision(
    container: Node,
    base: &RunProps,
    styles: &StyleSheet,
    rels: &HashMap<String, Relationship>,
    media: &HashMap<String, Vec<u8>>,
    footnotes: &HashMap<String, String>,
    warnings: &mut Vec<Degradation>,
    kind: &str,
) -> Vec<Value> {
    let id = container.attribute((W_NS, "id")).unwrap_or("0").to_string();
    let author = container.attribute((W_NS, "author")).unwrap_or("").to_string();
    let date = container.attribute((W_NS, "date")).unwrap_or("").to_string();
    let mark = revision_mark(kind, &id, &author, &date);
    let mut nodes = Vec::new();
    for run in container.children().filter(|node| node.has_tag_name((W_NS, "r"))) {
        if kind == "revisionDel" {
            let mut buffer = String::new();
            for child in run.children().filter(Node::is_element) {
                if child.has_tag_name((W_NS, "delText")) {
                    buffer.push_str(child.text().unwrap_or_default());
                }
            }
            if !buffer.is_empty() {
                let mut marks = marks_from_props(&styles.resolve_run(run, base));
                marks.push(mark.clone());
                nodes.push(text_value(&buffer, &marks));
            }
        } else {
            for mut node in parse_run(run, base, styles, rels, media, footnotes, warnings) {
                if node.get("type").and_then(Value::as_str) == Some("text") {
                    let mut marks: Vec<Value> = node.get("marks").cloned().and_then(|v| v.as_array().cloned()).unwrap_or_default();
                    marks.push(mark.clone());
                    node["marks"] = Value::Array(marks);
                }
                nodes.push(node);
            }
        }
    }
    nodes
}

fn parse_image(node: Node, rels: &HashMap<String, Relationship>, media: &HashMap<String, Vec<u8>>, warnings: &mut Vec<Degradation>) -> Option<Value> {
    let blip = node.descendants().find(|child| child.has_tag_name((A_NS, "blip")))?;
    if node.descendants().any(|child| child.has_tag_name((A_NS, "chart")) || child.has_tag_name(("http://schemas.openxmlformats.org/drawingml/2006/chart", "chart"))) {
        warnings.push(Degradation { kind: "图表".into(), count: 1, detail: "docx 内嵌图表按图片读取，数据不可编辑".into() });
    }
    let embed = blip.attribute((R_NS, "embed"))?;
    let rel = rels.get(embed)?;
    if rel.external {
        return None;
    }
    let target = rel_zip_path(&rel.target, "word");
    let bytes = media.get(&target)?;
    let mime = match Path::new(&target).extension().and_then(|value| value.to_str()).map(|value| value.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        _ => {
            warnings.push(Degradation { kind: "图片格式".into(), count: 1, detail: format!("{target} 不是 PNG/JPEG/GIF，未导入") });
            return None;
        }
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    let mut width = 520.0f64;
    let mut height = 300.0f64;
    if let Some(extent) = node.descendants().find(|child| child.has_tag_name((WP_NS, "extent"))) {
        if let Some(cx) = extent.attribute("cx").and_then(|value| value.parse::<f64>().ok()) {
            width = (cx / 9525.0).round().max(1.0);
        }
        if let Some(cy) = extent.attribute("cy").and_then(|value| value.parse::<f64>().ok()) {
            height = (cy / 9525.0).round().max(1.0);
        }
    }
    let wrap = if node.descendants().any(|child| child.has_tag_name((WP_NS, "wrapTopAndBottom"))) {
        "topAndBottom"
    } else if node.descendants().any(|child| child.has_tag_name((WP_NS, "wrapSquare"))) {
        "square"
    } else if node.descendants().any(|child| child.has_tag_name((WP_NS, "wrapNone"))) {
        let behind_doc = node
            .attribute("behindDoc")
            .or_else(|| {
                node.descendants()
                    .find(|child| child.has_tag_name((WP_NS, "anchor")))
                    .and_then(|anchor| anchor.attribute("behindDoc"))
            })
            .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        if behind_doc { "behind" } else { "front" }
    } else {
        "inline"
    };
    let align = node
        .descendants()
        .find(|child| child.has_tag_name((WP_NS, "align")))
        .and_then(|child| child.text())
        .map(|value| value.trim())
        .filter(|value| *value == "left" || *value == "right")
        .unwrap_or("center");
    // 原稿的位置偏移：保留「相对谁 + 多少 EMU」，导出时按原值写回，避免浮动图被重新居中。
    let pick_position = |tag: &str| -> (String, Option<f64>) {
        let node = node.descendants().find(|child| child.has_tag_name((WP_NS, tag)));
        let relative = node
            .as_ref()
            .and_then(|value| value.attribute("relativeFrom"))
            .unwrap_or(if tag == "positionH" { "column" } else { "paragraph" })
            .to_string();
        let offset = node
            .and_then(|value| value.descendants().find(|child| child.has_tag_name((WP_NS, "posOffset"))))
            .and_then(|value| value.text())
            .and_then(|value| value.trim().parse::<f64>().ok())
            .map(|emu| (emu / 9525.0 * 10.0).round() / 10.0);
        (relative, offset)
    };
    let (pos_h, offset_x) = pick_position("positionH");
    let (pos_v, offset_y) = pick_position("positionV");
    // 文字与图片的间距（EMU）也要原样保留：topAndBottom 的 9pt 上下间距会让整页多出一段空白。
    let anchor_node = node
        .descendants()
        .find(|child| child.has_tag_name((WP_NS, "anchor")));
    let pick_dist = |name: &str| -> f64 {
        anchor_node
            .as_ref()
            .and_then(|anchor| anchor.attribute(name))
            .and_then(|value| value.parse::<f64>().ok())
            .map(|emu| (emu / 9525.0 * 10.0).round() / 10.0)
            .unwrap_or(0.0)
    };
    let (dist_t, dist_b, dist_l, dist_r) = (pick_dist("distT"), pick_dist("distB"), pick_dist("distL"), pick_dist("distR"));
    let border_width = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "ln")))
        .and_then(|child| child.attribute("w"))
        .and_then(|value| value.parse::<f64>().ok())
        .map(|emu| (emu / 12700.0 * 10.0).round() / 10.0)
        .unwrap_or(0.0);
    let border_color = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "ln")))
        .and_then(|line| line.descendants().find(|child| child.has_tag_name((A_NS, "srgbClr"))))
        .and_then(|child| child.attribute("val"))
        .map(|value| format!("#{}", value.trim_start_matches('#').to_uppercase()))
        .filter(|value| value.len() == 7 && value[1..].chars().all(|ch| ch.is_ascii_hexdigit()))
        .unwrap_or_else(|| "#2A1E14".to_string());
    let border_style = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "ln")))
        .map(|line| {
            if line.attribute("cmpd") == Some("dbl") {
                "double"
            } else if line
                .descendants()
                .any(|child| child.has_tag_name((A_NS, "prstDash")) && child.attribute("val") == Some("dash"))
            {
                "dashed"
            } else if line.descendants().any(|child| {
                child.has_tag_name((A_NS, "prstDash"))
                    && matches!(child.attribute("val"), Some("sysDot") | Some("dot"))
            }) {
                "dotted"
            } else {
                "solid"
            }
        })
        .unwrap_or("solid");
    let radius = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "prstGeom")))
        .filter(|child| child.attribute("prst") == Some("roundRect"))
        .map(|geometry| {
            let adj = geometry
                .descendants()
                .find(|child| child.has_tag_name((A_NS, "gd")) && child.attribute("name") == Some("adj"))
                .and_then(|child| child.attribute("fmla"))
                .and_then(|formula| formula.split_whitespace().last())
                .and_then(|value| value.parse::<f64>().ok())
                .unwrap_or(16_667.0);
            (adj / 100_000.0 * width.min(height)).round().clamp(0.0, 64.0)
        })
        .unwrap_or(0.0);
    let angle = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "xfrm")))
        .and_then(|xfrm| xfrm.attribute("rot"))
        .and_then(|value| value.parse::<f64>().ok())
        .map(|rot| {
            let mut degrees = rot / 60_000.0;
            while degrees > 180.0 {
                degrees -= 360.0;
            }
            while degrees < -180.0 {
                degrees += 360.0;
            }
            (degrees * 10.0).round() / 10.0
        })
        .unwrap_or(0.0);
    let shadow = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "outerShdw")))
        .and_then(|child| child.attribute("blurRad"))
        .and_then(|value| value.parse::<f64>().ok())
        .map(|blur| if blur >= 100_000.0 { 2.0 } else { 1.0 })
        .unwrap_or(0.0);
    let shadow_color = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "outerShdw")))
        .and_then(|shadow| shadow.descendants().find(|child| child.has_tag_name((A_NS, "srgbClr"))))
        .and_then(|child| child.attribute("val"))
        .map(|value| format!("#{}", value.trim_start_matches('#').to_uppercase()))
        .filter(|value| value.len() == 7 && value[1..].chars().all(|ch| ch.is_ascii_hexdigit()))
        .unwrap_or_else(|| "#1F262E".to_string());
    let opacity = node
        .descendants()
        .find(|child| child.has_tag_name((A_NS, "alphaModFix")))
        .and_then(|child| child.attribute("amt"))
        .and_then(|value| value.parse::<f64>().ok())
        .map(|amt| (amt / 1000.0).clamp(10.0, 100.0).round())
        .unwrap_or(100.0);
    let doc_pr = node.descendants().find(|child| child.has_tag_name((WP_NS, "docPr")));
    let alt = doc_pr.and_then(|child| child.attribute("descr")).unwrap_or("").to_string();
    let title = doc_pr.and_then(|child| child.attribute("title")).unwrap_or("").to_string();
    let mut attrs = json!({
        "src": format!("data:{mime};base64,{encoded}"),
        "alt": alt,
        "title": title,
        "width": width,
        "height": height,
        "wrap": wrap,
        "align": align,
        "borderWidth": border_width,
        "borderColor": border_color,
        "borderStyle": border_style,
        "radius": radius,
        "angle": angle,
        "shadow": shadow,
        "shadowColor": shadow_color,
        "opacity": opacity
    });
    if let Some(map) = attrs.as_object_mut() {
        if wrap != "inline" {
            map.insert("posH".into(), Value::String(pos_h));
            map.insert("posV".into(), Value::String(pos_v));
        }
        if let Some(value) = offset_x {
            map.insert("offsetX".into(), json!(value));
        }
        if let Some(value) = offset_y {
            map.insert("offsetY".into(), json!(value));
        }
        if wrap != "inline" {
            map.insert("distT".into(), json!(dist_t));
            map.insert("distB".into(), json!(dist_b));
            map.insert("distL".into(), json!(dist_l));
            map.insert("distR".into(), json!(dist_r));
        }
    }
    Some(json!({ "type": "image", "attrs": attrs }))
}

fn heading_level(paragraph: Node) -> Option<u8> {
    let props = find_child(paragraph, "pPr")?;
    let style = find_child(props, "pStyle").and_then(val)?;
    let lower = style.to_ascii_lowercase();
    if lower == "title" {
        return Some(1);
    }
    let digits: String = lower.chars().filter(|ch| ch.is_ascii_digit()).collect();
    let level = digits.parse::<u8>().ok()?;
    if (1..=6).contains(&level) && (lower.contains("heading") || lower.contains("标题")) {
        Some(level)
    } else {
        None
    }
}

fn paragraph_align(paragraph: Node) -> Option<String> {
    let props = find_child(paragraph, "pPr")?;
    let align = find_child(props, "jc").and_then(val)?;
    Some(match align {
        "center" => "center",
        "right" | "end" => "right",
        "both" | "justify" => "justify",
        _ => "left",
    }
    .into())
}

fn parse_paragraph_mark(paragraph: Node) -> Option<(&'static str, Value)> {
    let props = find_child(paragraph, "pPr")?;
    let rpr = find_child(props, "rPr")?;
    for child in rpr.children().filter(Node::is_element) {
        let key = if child.has_tag_name((W_NS, "ins")) {
            "revIns"
        } else if child.has_tag_name((W_NS, "del")) {
            "revDel"
        } else {
            continue;
        };
        let id = child.attribute((W_NS, "id")).unwrap_or("0").to_string();
        let author = child.attribute((W_NS, "author")).unwrap_or("").to_string();
        let date = child.attribute((W_NS, "date")).unwrap_or("").to_string();
        let rev = json!({ "id": id, "author": author, "date": date, "dateMs": chrono_parse_ms(&date) });
        return Some((key, rev));
    }
    None
}

fn parse_section_break(paragraph: Node) -> Option<Value> {
    let props = find_child(paragraph, "pPr")?;
    let sect = find_child(props, "sectPr")?;
    let continuous = sect.children().any(|node| {
        node.has_tag_name((W_NS, "type")) && val(node).map(|v| v == "continuous").unwrap_or(false)
    });
    let kind = if continuous { "continuous" } else { "nextPage" };
    let mut sb = json!({ "type": kind });
    if let Some(pg) = find_child(sect, "pgNumType") {
        if let Some(start) = pg.attribute((W_NS, "start")).and_then(|v| v.parse::<u64>().ok()) {
            sb["pgNumStart"] = json!(start);
        }
    }
    Some(sb)
}

/// 从 lvlText（如 "%1、" "（%1）" "%1．"）里取出 Word 实际渲染的编号后缀/括号样式。
fn list_suffix(text: &str) -> &'static str {
    let trimmed = text.trim();
    if trimmed.ends_with('、') {
        "、"
    } else if trimmed.ends_with('．') {
        "．"
    } else if trimmed.ends_with('）') || trimmed.ends_with(')') {
        "）"
    } else if trimmed.ends_with('.') {
        "."
    } else {
        ""
    }
}

fn num_format_css(fmt: &str) -> &'static str {
    match fmt {
        "lowerLetter" => "lower-alpha",
        "upperLetter" => "upper-alpha",
        "lowerRoman" => "lower-roman",
        "upperRoman" => "upper-roman",
        "decimalEnclosedCircle" | "decimalEnclosedCircleChinese" => "decimal",
        "chineseCounting" | "chineseCountingThousand" | "taiwaneseCounting" => "cjk-decimal",
        "ideographDigital" => "cjk-ideographic",
        _ => "decimal",
    }
}

/// 读取 sectPr 里的文档网格行距（px）。type 为 lines / linesAndChars 时 Word 会把每行吸附到 linePitch。
fn doc_grid_px(body: Node) -> Option<f64> {
    let sect = body.children().filter(Node::is_element).find(|node| node.has_tag_name((W_NS, "sectPr")))?;
    let grid = find_child(sect, "docGrid")?;
    let kind = grid.attribute((W_NS, "type")).unwrap_or("default");
    if kind != "lines" && kind != "linesAndChars" {
        return None;
    }
    let pitch = grid.attribute((W_NS, "linePitch")).and_then(|value| value.trim().parse::<f64>().ok())?;
    if pitch <= 0.0 {
        return None;
    }
    // 312 twips = 15.6pt = 20.8px
    Some((pitch * 96.0 / 1440.0 * 100.0).round() / 100.0)
}

fn max_content_font_pt(nodes: &[Value], current: f64) -> f64 {
    let mut max = current;
    for node in nodes {
        if let Some(marks) = node.get("marks").and_then(Value::as_array) {
            for mark in marks {
                if mark.get("type").and_then(Value::as_str) == Some("textStyle") {
                    if let Some(sz) = mark.pointer("/attrs/fontSize").and_then(Value::as_str) {
                        if let Ok(v) = sz.trim_end_matches("pt").parse::<f64>() {
                            if v > max {
                                max = v;
                            }
                        }
                    }
                }
            }
        }
        if let Some(content) = node.get("content").and_then(Value::as_array) {
            max = max_content_font_pt(content, max);
        }
    }
    max
}

fn parse_paragraph(
    paragraph: Node,
    styles: &StyleSheet,
    rels: &HashMap<String, Relationship>,
    media: &HashMap<String, Vec<u8>>,
    footnotes: &HashMap<String, String>,
    warnings: &mut Vec<Degradation>,
    grid_px: Option<f64>,
    counters: &mut HashMap<(i32, u8), i64>,
) -> Option<Value> {
    let (base_run, para) = styles.resolve_paragraph(paragraph);
    let content_base = base_run.clone();
    let mut content = Vec::new();
    for child in paragraph.children().filter(Node::is_element) {
        if child.has_tag_name((W_NS, "r")) {
            content.extend(parse_run(child, &content_base, styles, rels, media, footnotes, warnings));
        } else if child.has_tag_name((W_NS, "hyperlink")) || child.has_tag_name((W_NS, "smartTag")) {
            if child.has_tag_name((W_NS, "hyperlink")) {
                warnings.push(Degradation { kind: "超链接".into(), count: 1, detail: "超链接文字保留，链接地址未写入".into() });
            }
            for run in child.children().filter(|node| node.has_tag_name((W_NS, "r"))) {
                content.extend(parse_run(run, &content_base, styles, rels, media, footnotes, warnings));
            }
        } else if child.has_tag_name((W_NS, "ins")) {
            content.extend(parse_revision(child, &content_base, styles, rels, media, footnotes, warnings, "revisionIns"));
        } else if child.has_tag_name((W_NS, "del")) {
            content.extend(parse_revision(child, &content_base, styles, rels, media, footnotes, warnings, "revisionDel"));
        } else if child.has_tag_name((W_NS, "drawing")) {
            if let Some(image) = parse_image(child, rels, media, warnings) {
                content.push(image);
            }
        }
    }
    let mut attrs = Map::new();
    if let Some((key, rev)) = parse_paragraph_mark(paragraph) {
        attrs.insert(key.into(), rev);
    }
    let pstyle = find_child(paragraph, "pPr")
        .and_then(|props| find_child(props, "pStyle"))
        .and_then(val)
        .map(|value| value.to_string());
    if let Some(sect) = parse_section_break(paragraph) {
        attrs.insert("sectionBreak".into(), sect);
    }
    let base_pt = base_run.size.map(|half| (half / 2.0) as f64).filter(|value| *value > 0.0).unwrap_or(10.5);
    // Word 的倍数行距按这一行里最大的字号算行高：段标记/样式字号（如 Normal 的 10.5pt）可能比正文 run 小，
    // 只拿段字号算会把 1.6 倍行距按 10.5pt 折算，整篇密排、页数偏少。
    let font_pt = max_content_font_pt(&content, base_pt);
    if let Some(line) = para.line.filter(|value| *value > 0) {
        let rule = para.line_rule.as_deref().unwrap_or("auto");
        let ratio = if rule == "auto" {
            line as f64 / 240.0
        } else {
            (line as f64 / 20.0) / font_pt
        };
        let ratio = (ratio * 100.0).round() / 100.0;
        if (0.5..=4.0).contains(&ratio) {
            attrs.insert("lineHeight".into(), json!(ratio));
            // 记录原稿是「倍数行距」还是「固定值」：倍数行距回写时必须仍是 auto，
            // 否则 1.6 倍会被压成按 10.5pt 折算的固定值，整篇少排好几页。
            attrs.insert("lineRule".into(), json!(rule));
            // Word 的「1.6 倍行距」是相对单倍行高（宋体单倍约 1.3em，含字体上下伸部），
            // 不是 CSS 的 1.6em；按 1.6em 渲染会让整篇密排、页数偏少。
            // 1.3 这个系数是拿老师真实复习卷跟 Word 出 PDF 逐行对齐出来的：1.2 每页多挤两行。
            let line_em = if rule == "auto" { ratio * 1.3 } else { ratio };
            let mut px_height = (line_em * font_pt * 96.0 / 72.0 * 10.0).round() / 10.0;
            // 文档网格：行距不是「固定值」时，这一行占几个格就顶几格高。
            // Word 的固定行距（lineRule=exact）优先级高于文档网格，不再吸附到网格，
            // 否则 15pt 固定行距会被拉到 15.6pt 网格高度，每页少排两行。
            if rule != "exact" {
                if let Some(grid) = grid_px.filter(|value| *value > 0.0) {
                    let rows = (px_height / grid - 1e-6).ceil().max(1.0);
                    px_height = (rows * grid * 10.0).round() / 10.0;
                }
            }
            if px_height > 0.0 {
                attrs.insert("lineHeightPx".into(), json!(px_height));
            }
        }
    }
    let px = |twips: f64| ((twips * 96.0 / 1440.0) * 10.0).round() / 10.0;
    let mut first_line = 0.0;
    if let Some(first) = para.ind_first {
        first_line = px(first as f64);
    } else if let Some(chars) = para.ind_first_chars {
        first_line = px(chars as f64 / 100.0 * font_pt * 20.0);
    }
    attrs.insert("firstLineIndent".into(), json!(first_line));
    attrs.insert("leftIndent".into(), json!(px(para.ind_left.unwrap_or(0) as f64)));
    attrs.insert("spaceBefore".into(), json!(px(para.before.unwrap_or(0) as f64)));
    attrs.insert("spaceAfter".into(), json!(px(para.after.unwrap_or(0) as f64)));
    if let Some(shade) = para.shading.clone() {
        attrs.insert("paraShading".into(), json!(shade));
    }
    let heading = heading_level(paragraph).or_else(|| para.outline.map(|level| level.saturating_add(1)).filter(|level| *level <= 6));
    if let Some(level) = heading {
        attrs.insert("level".into(), json!(level));
        attrs.insert("textAlign".into(), json!(para.align));
        if para.page_break {
            attrs.insert("pageBreakBefore".into(), json!(true));
        }
        return Some(json!({ "type": "heading", "attrs": attrs, "content": content }));
    }
    attrs.insert("textAlign".into(), json!(para.align));
    if para.page_break {
        attrs.insert("pageBreakBefore".into(), json!(true));
    }
    if let Some(ps) = pstyle {
        if ps != "Normal" {
            attrs.insert("styleId".into(), json!(ps));
        }
    }
    if let Some(num_id) = para.num_id.filter(|value| *value > 0) {
        let ilvl = para.ilvl.unwrap_or(0);
        if let Some(level) = styles.numbering.level(num_id, ilvl) {
            let bullet = level.fmt == "bullet";
            // w:suff="nothing"：编号是题号（「8．」「（1）」），直接贴在题干文字前面，没有缩进也不是列表。
            // 当列表排会凭空多出 1.5em 左缩进，短行被挤折、整篇多出一页。
            if level.suff == "nothing" && !bullet && ilvl == 0 {
                let value = {
                    let entry = counters.entry((num_id, ilvl)).or_insert(level.start);
                    let v = *entry;
                    *entry += 1;
                    v
                };
                let label = format_list_label(&level.text, &level.fmt, value);
                let mut content = content;
                if let Some(first) = content.first_mut() {
                    if first.get("type").and_then(Value::as_str) == Some("text") {
                        let old = first.get("text").and_then(Value::as_str).unwrap_or("").to_string();
                        first["text"] = json!(format!("{label}{old}"));
                    } else {
                        let marks = first.get("marks").cloned().unwrap_or(Value::Null);
                        let mut node = serde_json::Map::new();
                        node.insert("type".into(), json!("text"));
                        node.insert("text".into(), json!(label));
                        if !marks.is_null() {
                            node.insert("marks".into(), marks);
                        }
                        content.insert(0, Value::Object(node));
                    }
                } else {
                    content.push(json!({ "type": "text", "text": label }));
                }
                return Some(json!({ "type": "paragraph", "attrs": attrs, "content": content }));
            }
            let key = format!("{num_id}:{ilvl}");
            attrs.insert("listLevel".into(), json!(ilvl));
            attrs.insert("listKey".into(), json!(key.clone()));
            let item = json!({
                "type": "paragraph",
                "attrs": attrs,
                "content": content,
            });
            let mut list_attrs = Map::new();
            list_attrs.insert("listKey".into(), json!(key));
            if bullet {
                let ch = level.text.chars().next().unwrap_or('•');
                list_attrs.insert("bulletChar".into(), json!(ch.to_string()));
            } else {
                list_attrs.insert("start".into(), json!(level.start));
                list_attrs.insert("numFormat".into(), json!(num_format_css(&level.fmt)));
                // 编号后缀（一、 / 1、 / 1． / （1））来自 lvlText，不还原的话全变成默认的「1.」
                let suffix = list_suffix(&level.text);
                if !suffix.is_empty() {
                    list_attrs.insert("listSuffix".into(), json!(suffix));
                }
            }
            let list_type = if bullet { "bulletList" } else { "orderedList" };
            return Some(json!({
                "type": list_type,
                "attrs": list_attrs,
                "content": [{ "type": "listItem", "content": [item] }],
            }));
        }
    }
    Some(json!({ "type": "paragraph", "attrs": attrs, "content": content }))
}

fn parse_table(
    table: Node,
    styles: &StyleSheet,
    rels: &HashMap<String, Relationship>,
    media: &HashMap<String, Vec<u8>>,
    footnotes: &HashMap<String, String>,
    warnings: &mut Vec<Degradation>,
    grid_px: Option<f64>,
    counters: &mut HashMap<(i32, u8), i64>,
) -> Value {
    let grid: Vec<f64> = table
        .children()
        .find(|node| node.has_tag_name((W_NS, "tblGrid")))
        .map(|node| {
            node.children()
                .filter(|child| child.has_tag_name((W_NS, "gridCol")))
                .filter_map(|col| col.attribute((W_NS, "w")).and_then(|value| value.trim().parse::<f64>().ok()))
                .map(|twips| ((twips * 96.0 / 1440.0) * 10.0).round() / 10.0)
                .collect()
        })
        .unwrap_or_default();
    let mut rows: Vec<Value> = Vec::new();
    let mut open: HashMap<usize, (usize, usize)> = HashMap::new();
    for row in table.children().filter(|node| node.has_tag_name((W_NS, "tr"))) {
        if row.descendants().any(|node| node.has_tag_name((W_NS, "tbl"))) {
            warnings.push(Degradation { kind: "嵌套表格".into(), count: 1, detail: "嵌套表格压平为单元格文字".into() });
        }
        let row_index = rows.len();
        let mut cells_json: Vec<Value> = Vec::new();
        let mut column = 0usize;
        for cell in row.children().filter(|node| node.has_tag_name((W_NS, "tc"))) {
            let props = find_child(cell, "tcPr");
            let colspan = props
                .and_then(|node| find_child(node, "gridSpan"))
                .and_then(val)
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(1)
                .max(1);
            let merge = props.and_then(|node| find_child(node, "vMerge"));
            let merge_restart = merge.map(|node| val(node) == Some("restart")).unwrap_or(false);
            if merge.is_some() && !merge_restart {
                if let Some(&(target_row, target_cell)) = open.get(&column) {
                    let span = rows[target_row]["content"][target_cell]["attrs"]["rowspan"].as_u64().unwrap_or(1);
                    rows[target_row]["content"][target_cell]["attrs"]["rowspan"] = json!(span + 1);
                    for offset in 0..colspan {
                        open.insert(column + offset, (target_row, target_cell));
                    }
                    column += colspan;
                    continue;
                }
            }
            let mut content = Vec::new();
            for child in cell.children().filter(Node::is_element) {
                if child.has_tag_name((W_NS, "p")) {
                    if let Some(node) = parse_paragraph(child, styles, rels, media, footnotes, warnings, grid_px, counters) {
                        content.push(node);
                    }
                } else if child.has_tag_name((W_NS, "tbl")) {
                    let text = cell.descendants().filter(|node| node.has_tag_name((W_NS, "t"))).filter_map(|node| node.text()).collect::<Vec<_>>().join(" ");
                    content.push(json!({ "type": "paragraph", "content": [text_value(&text, &[])] }));
                }
            }
            if content.is_empty() {
                content.push(json!({ "type": "paragraph" }));
            }
            let explicit_width = props
                .and_then(|node| find_child(node, "tcW"))
                .filter(|node| node.attribute((W_NS, "type")).unwrap_or("dxa") == "dxa")
                .and_then(|node| node.attribute((W_NS, "w")))
                .and_then(|value| value.trim().parse::<f64>().ok())
                .map(|twips| ((twips * 96.0 / 1440.0) * 10.0).round() / 10.0);
            // 列宽：优先按 tblGrid 切片给「每一列」都写上宽度。
            // 只给合计宽度的话，表头合并单元格（gridSpan）会把整表列宽吃掉，
            // 后面几列在 Tiptap 的 colgroup 里只剩 25px，文字竖着挤成一大坨。
            let grid_slice: Vec<f64> = (0..colspan).filter_map(|offset| grid.get(column + offset).copied()).collect();
            let width: Option<Vec<f64>> = if grid_slice.len() == colspan && grid_slice.iter().all(|value| *value > 0.0) {
                Some(grid_slice)
            } else {
                explicit_width.map(|value| vec![value])
            };
            let shading = props
                .and_then(|node| find_child(node, "shd"))
                .and_then(|node| node.attribute((W_NS, "fill")))
                .filter(|value| !value.eq_ignore_ascii_case("auto") && !value.trim().is_empty())
                .map(|value| format!("#{}", value.to_uppercase()));
            let valign = props
                .and_then(|node| find_child(node, "vAlign"))
                .and_then(val)
                .map(|value| match value {
                    "center" => "middle".to_string(),
                    "bottom" => "bottom".to_string(),
                    _ => "top".to_string(),
                });
            let mut attrs = Map::new();
            attrs.insert("colspan".into(), json!(colspan));
            attrs.insert("rowspan".into(), json!(1));
            attrs.insert("colwidth".into(), width.map(|values| json!(values)).unwrap_or(Value::Null));
            if let Some(shade) = shading {
                attrs.insert("cellShading".into(), json!(shade));
            }
            if let Some(valign) = valign {
                attrs.insert("cellVAlign".into(), json!(valign));
            }
            cells_json.push(json!({ "type": "tableCell", "attrs": attrs, "content": content }));
            for offset in 0..colspan {
                open.insert(column + offset, (row_index, cells_json.len() - 1));
            }
            column += colspan;
        }
        rows.push(json!({ "type": "tableRow", "content": cells_json }));
    }
    json!({ "type": "table", "content": rows })
}

fn reference_matches(node: Node, expected: Option<&str>) -> bool {
    let kind = node.attribute((W_NS, "type"));
    match expected {
        Some("default") => kind.map(|value| value == "default").unwrap_or(true),
        Some(wanted) => kind == Some(wanted),
        None => true,
    }
}

fn parse_page(sect: Node, rels: &HashMap<String, Relationship>, zip: &mut ZipArchive<File>) -> Value {
    let mut width = 210.0;
    let mut height = 297.0;
    let mut top = 25.4;
    let mut right = 25.4;
    let mut bottom = 25.4;
    let mut left = 25.4;
    if let Some(size) = find_child(sect, "pgSz") {
        if let Some(value) = size.attribute((W_NS, "w")).and_then(|value| value.parse::<f64>().ok()) {
            width = (value / 1440.0 * 25.4).round();
        }
        if let Some(value) = size.attribute((W_NS, "h")).and_then(|value| value.parse::<f64>().ok()) {
            height = (value / 1440.0 * 25.4).round();
        }
    }
    let landscape = find_child(sect, "pgSz").and_then(|node| node.attribute((W_NS, "orient"))).map(|value| value == "landscape").unwrap_or(false);
    if landscape && width < height {
        std::mem::swap(&mut width, &mut height);
    }
    if let Some(margin) = find_child(sect, "pgMar") {
        for (key, value) in [("top", &mut top), ("right", &mut right), ("bottom", &mut bottom), ("left", &mut left)] {
            if let Some(raw) = margin.attribute((W_NS, key)).and_then(|item| item.parse::<f64>().ok()) {
                *value = (raw / 1440.0 * 25.4 * 10.0).round() / 10.0;
            }
        }
    }
    // 页眉/页脚距页边的距离（w:header / w:footer）。Word 里页眉常常落在正文上边距以外，
    // 这时正文会被页眉顶下去，必须按真实距离定位，否则页眉会飘到纸张最顶端、分页也会偏。
    let mut header_distance = 12.7;
    let mut footer_distance = 12.7;
    if let Some(margin) = find_child(sect, "pgMar") {
        if let Some(raw) = margin.attribute((W_NS, "header")).and_then(|item| item.parse::<f64>().ok()) {
            header_distance = (raw / 1440.0 * 25.4 * 10.0).round() / 10.0;
        }
        if let Some(raw) = margin.attribute((W_NS, "footer")).and_then(|item| item.parse::<f64>().ok()) {
            footer_distance = (raw / 1440.0 * 25.4 * 10.0).round() / 10.0;
        }
    }
    let paper = if (width - 210.0).abs() < 3.0 && (height - 297.0).abs() < 3.0 {
        "A4"
    } else if (width - 148.0).abs() < 3.0 && (height - 210.0).abs() < 3.0 {
        "A5"
    } else if (width - 176.0).abs() < 3.0 && (height - 250.0).abs() < 3.0 {
        "B5"
    } else if (width - 216.0).abs() < 4.0 && (height - 279.0).abs() < 4.0 {
        "Letter"
    } else {
        "Custom"
    };
    let header = read_part_text(sect, "headerReference", Some("default"), rels, zip);
    let first_header = read_part_text(sect, "headerReference", Some("first"), rels, zip);
    let even_header = read_part_text(sect, "headerReference", Some("even"), rels, zip);
    let footer = read_part_text(sect, "footerReference", None, rels, zip);
    let footer_xml = read_part_xml(sect, "footerReference", None, rels, zip).unwrap_or_default();
    let footer_mode = if footer_xml.contains("NUMPAGES") {
        "both"
    } else if footer_xml.contains("PAGE") {
        "page"
    } else if footer.as_ref().map(|text| !text.is_empty()).unwrap_or(false) {
        "both"
    } else {
        "none"
    };
    let footer_template = match footer_mode {
        "both" if footer_xml.contains("NUMPAGES") => "第 {page} 页 / 共 {pages} 页".to_string(),
        "page" if footer_xml.contains("PAGE") => "{page}".to_string(),
        _ => footer.unwrap_or_default(),
    };
    // 分栏（w:cols）：老师的手抄报/知识点梳理常是 A3 横向双栏，不读这个会把两栏连成一行
    let mut columns: u32 = 1;
    let mut column_gap: f64 = 12.7;
    if let Some(cols) = find_child(sect, "cols") {
        if let Some(num) = cols.attribute((W_NS, "num")).and_then(|value| value.parse::<u32>().ok()) {
            columns = num.clamp(1, 6);
        }
        if let Some(raw) = cols.attribute((W_NS, "space")).and_then(|value| value.parse::<f64>().ok()) {
            if raw > 0.0 {
                column_gap = (raw / 1440.0 * 25.4 * 10.0).round() / 10.0;
            }
        }
        if let Some(col) = find_child(cols, "col") {
            if let Some(raw) = col.attribute((W_NS, "space")).and_then(|value| value.parse::<f64>().ok()) {
                if raw > 0.0 {
                    column_gap = (raw / 1440.0 * 25.4 * 10.0).round() / 10.0;
                }
            }
        }
    }
    let header_first = find_child(sect, "titlePg").is_some();
    let header_xml = read_part_xml(sect, "headerReference", Some("default"), rels, zip).unwrap_or_default();
    let (header_font, header_size, header_bold, header_align) = header_run_style(&header_xml, zip);
    json!({
        "columns": columns,
        "columnGapMm": column_gap,
        "paper": paper,
        "widthMm": width,
        "heightMm": height,
        "marginTopMm": top,
        "marginRightMm": right,
        "marginBottomMm": bottom,
        "marginLeftMm": left,
        "headerDistanceMm": header_distance,
        "footerDistanceMm": footer_distance,
        "header": header,
        "headerFont": header_font,
        "headerSize": header_size,
        "headerBold": header_bold,
        "headerAlign": header_align,
        "footer": footer_template,
        "footerMode": footer_mode,
        "showPageNumber": footer_xml.contains("PAGE"),
        "headerFirst": header_first,
        "firstHeader": first_header,
        "evenHeader": even_header,
        // 原稿页眉的原始 XML：页眉字号常来自「页眉」样式、还带制表位和被缩放的宽度，
        // 自己重新拼一份很容易差几个字就折行，这里留原文，导出时优先原样写回。
        "headerRaw": if header_xml.contains("<w:hdr") { header_xml } else { String::new() }
    })
}

/// 提取页眉首个带格式 run 的字体、加粗，并从 styles.xml 解析页眉段落样式（字号、对齐）。
/// 真实文件的页眉常把字号放在「页眉」样式里（如 9pt 居中），直接按正文默认字号导出会折行。
fn header_run_style(xml: &str, zip: &mut ZipArchive<File>) -> (Option<String>, Option<f64>, bool, Option<String>) {
    let mut font = None;
    let mut bold = false;
    if let Some(rpr) = xml.find("<w:rPr>") {
        if let Some(end) = xml[rpr..].find("</w:rPr>") {
            let chunk = &xml[rpr..rpr + end];
            if let Some(idx) = chunk.find("w:eastAsia=\"") {
                let rest = &chunk[idx + 12..];
                if let Some(close) = rest.find('"') {
                    font = Some(rest[..close].to_string());
                }
            }
            bold = chunk.contains("<w:b/>") || chunk.contains("<w:b ");
        }
    }
    let style_id = xml
        .find("w:pStyle")
        .and_then(|idx| {
            let rest = &xml[idx..];
            rest.find("w:val=\"").and_then(|start| {
                let value = &rest[start + 7..];
                value.find('"').map(|close| value[..close].to_string())
            })
        });
    let mut size = None;
    let mut align = None;
    let mut styles_xml = String::new();
    if let Ok(mut file) = zip.by_name("word/styles.xml") {
        let _ = file.read_to_string(&mut styles_xml);
    }
    let mut current = style_id;
    for _ in 0..6 {
        let Some(id) = current.clone() else { break };
        let needle = format!("w:styleId=\"{id}\"");
        let Some(pos) = styles_xml.find(&needle) else { break };
        let start = styles_xml[..pos].rfind("<w:style ").unwrap_or(pos);
        let end = styles_xml[start..]
            .find("</w:style>")
            .map(|offset| start + offset)
            .unwrap_or(styles_xml.len());
        let block = &styles_xml[start..end];
        if size.is_none() {
            if let Some(idx) = block.find("<w:sz w:val=\"") {
                let rest = &block[idx + 13..];
                if let Some(close) = rest.find('"') {
                    size = rest[..close].parse::<f64>().ok().map(|half| half / 2.0);
                }
            }
        }
        if align.is_none() {
            if let Some(idx) = block.find("<w:jc w:val=\"") {
                let rest = &block[idx + 13..];
                if let Some(close) = rest.find('"') {
                    let value = &rest[..close];
                    if matches!(value, "left" | "center" | "right") {
                        align = Some(value.to_string());
                    }
                }
            }
        }
        if size.is_some() && align.is_some() {
            break;
        }
        current = block
            .find("w:basedOn w:val=\"")
            .and_then(|idx| {
                let rest = &block[idx + 16..];
                rest.find('"').map(|close| rest[..close].to_string())
            });
    }
    (font, size, bold, align)
}

fn read_part_text(sect: Node, tag: &str, expected_type: Option<&str>, rels: &HashMap<String, Relationship>, zip: &mut ZipArchive<File>) -> Option<String> {
    let reference = sect.children().filter(Node::is_element).find(|node| node.has_tag_name((W_NS, tag)) && reference_matches(*node, expected_type))?;
    let id = reference.attribute((R_NS, "id"))?;
    let rel = rels.get(id)?;
    if rel.external {
        return None;
    }
    let path = rel_zip_path(&rel.target, "word");
    let xml = read_entry(zip, &path).ok()?;
    let text = text_from_xml(&xml);
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn read_part_xml(sect: Node, tag: &str, expected_type: Option<&str>, rels: &HashMap<String, Relationship>, zip: &mut ZipArchive<File>) -> Option<String> {
    let reference = sect.children().filter(Node::is_element).find(|node| node.has_tag_name((W_NS, tag)) && reference_matches(*node, expected_type))?;
    let id = reference.attribute((R_NS, "id"))?;
    let rel = rels.get(id)?;
    if rel.external {
        return None;
    }
    let path = rel_zip_path(&rel.target, "word");
    read_entry(zip, &path).ok()
}

fn text_from_xml(xml: &str) -> String {
    let Ok(doc) = Document::parse(xml) else {
        return String::new();
    };
    let mut text = String::new();
    for node in doc.descendants() {
        if node.has_tag_name((W_NS, "t")) {
            text.push_str(node.text().unwrap_or_default());
        }
    }
    text.trim().to_string()
}

fn count_tag(xml: &str, tag: &str) -> usize {
    xml.matches(&format!("<{tag}>")).count()
        + xml.matches(&format!("<{tag} ")).count()
        + xml.matches(&format!("<{tag}/>")).count()
}

fn scan_degradations(xml: &str) -> Vec<Degradation> {
    let rules = [
        ("SmartArt / 艺术字", "mc:AlternateContent", "兼容图形按普通段落导入，图形版式与文字效果丢失"),
        ("文本框", "w:txbxContent", "文本框内文字保留，框体位置与版式丢失"),
        ("公式", "m:oMath", "公式按纯文本读取，公式对象不可编辑"),
        ("OLE 对象", "w:object", "嵌入对象未导入，只保留周围文字"),
        ("批注", "w:commentReference", "批注标记未导入，批注正文丢失"),
        ("域代码", "w:fldSimple", "域结果按当前文本读取，域公式丢失"),
        ("图表", "c:chart", "图表按静态内容读取，数据不可编辑"),
    ];
    let mut warnings: Vec<Degradation> = Vec::new();
    for (kind, needle, detail) in rules {
        let count = count_tag(xml, needle);
        if count == 0 {
            continue;
        }
        if let Some(item) = warnings.iter_mut().find(|item| item.kind == kind) {
            item.count += count;
        } else {
            warnings.push(Degradation { kind: kind.into(), count, detail: detail.into() });
        }
    }
    warnings
}

fn collect_custom_styles(node: &Value, out: &mut Vec<Value>) {
    let style = node.get("attrs").and_then(|attrs| attrs.get("customStyle"));
    if let Some(style) = style.and_then(Value::as_object) {
        if let (Some(id), Some(name)) = (style.get("id").and_then(Value::as_str), style.get("name").and_then(Value::as_str)) {
            if !out.iter().any(|item| item.get("id").and_then(Value::as_str) == Some(id)) {
                let mut style = style.clone();
                style.insert("id".into(), json!(id));
                style.insert("name".into(), json!(name));
                out.push(Value::Object(style));
            }
        }
    }
    if let Some(content) = node.get("content").and_then(Value::as_array) {
        for child in content {
            collect_custom_styles(child, out);
        }
    }
}

fn custom_style_element(style: &Value, index: usize) -> String {
    let name = style.get("name").and_then(Value::as_str).unwrap_or("Penna 样式");
    let base = style.get("base").and_then(Value::as_str).unwrap_or("body");
    let level = match base { "h1" => Some(0), "h2" => Some(1), "h3" => Some(2), _ => None };
    let font = style.get("fontFamily").and_then(Value::as_str).unwrap_or("SimSun").replace('"', "");
    let font = font.split(',').next().unwrap_or("SimSun").trim().to_string();
    let east_asia = if font.contains("Songti") || font.contains("SimSun") {
        "宋体"
    } else if font.contains("Heiti") || font.contains("YaHei") || font.contains("Sans") {
        "黑体"
    } else if font.contains("Kaiti") || font.contains("KaiTi") {
        "楷体"
    } else if font.contains("FangSong") {
        "仿宋"
    } else if font.contains("DengXian") {
        "等线"
    } else {
        font.as_str()
    };
    let size = style.get("fontSize").and_then(Value::as_f64).unwrap_or(16.0);
    let color = style.get("color").and_then(Value::as_str).unwrap_or("#222733").trim_start_matches('#');
    let bold = style.get("bold").and_then(Value::as_bool).unwrap_or(false);
    let italic = style.get("italic").and_then(Value::as_bool).unwrap_or(false);
    let align = style.get("align").and_then(Value::as_str).unwrap_or("left");
    let line = style.get("lineHeight").and_then(Value::as_f64).unwrap_or(1.6);
    let before = style.get("before").and_then(Value::as_f64).unwrap_or(0.0).max(0.0);
    let after = style.get("after").and_then(Value::as_f64).unwrap_or(8.0).max(0.0);
    let jc = match align { "center" => "center", "right" => "right", "justify" => "both", _ => "left" };
    let outline = level.map(|value| format!("<w:outlineLvl w:val=\"{value}\"/>")).unwrap_or_default();
    let keep = level.map(|_| "<w:keepNext/>").unwrap_or("");
    format!(
        "<w:style w:type=\"paragraph\" w:styleId=\"PennaStyle{}\"><w:name w:val=\"{}\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr>{}<w:jc w:val=\"{}\"/><w:spacing w:before=\"{}\" w:after=\"{}\" w:line=\"{}\" w:lineRule=\"auto\"/>{}</w:pPr><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:eastAsia=\"{}\"/>{}{}<w:color w:val=\"{}\"/><w:sz w:val=\"{}\"/></w:rPr></w:style>",
        index + 1,
        esc(name),
        keep,
        jc,
        (before * 15.0).round() as i32,
        (after * 15.0).round() as i32,
        (line * 240.0).round() as i32,
        outline,
        esc(east_asia),
        if bold { "<w:b/>" } else { "" },
        if italic { "<w:i/>" } else { "" },
        esc(color),
        (size * 2.0).round() as i32
    )
}

pub fn export_docx(path: &str, document: &Value, page: &Value) -> Result<DocxExportResult, String> {
    export_docx_inner(path, document, page, None)
}

pub(crate) fn export_native_docx(
    path: &str,
    document: &Value,
    page: &Value,
    comments: Option<&Value>,
) -> Result<DocxExportResult, String> {
    let native = json!({
        "version": 1,
        "document": document,
        "page": page,
        "comments": comments.cloned().unwrap_or_else(|| json!({ "threads": [] })),
    });
    export_docx_inner(path, document, page, Some(&native))
}

fn native_xml(native: &Value) -> Result<String, String> {
    let bytes = serde_json::to_vec(native).map_err(|e| format!("序列化原生文档数据失败：{e}"))?;
    Ok(format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?><penna version=\"1\" encoding=\"base64\">{}</penna>",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

pub(crate) fn read_native_docx(path: &str) -> Result<Option<(Value, Option<Value>, Option<Value>)>, String> {
    let file = File::open(path).map_err(|e| format!("打开 docx 失败：{e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("docx 不是合法 ZIP：{e}"))?;
    let mut entry = match archive.by_name("word/penna.xml") {
        Ok(entry) => entry,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(error) => return Err(format!("读取 Penna 原生数据失败：{error}")),
    };
    let mut text = String::new();
    entry.read_to_string(&mut text).map_err(|e| format!("读取 Penna 原生数据失败：{e}"))?;
    let start = text
        .find("<penna")
        .and_then(|index| text[index..].find('>').map(|offset| index + offset + 1))
        .ok_or_else(|| "Penna 原生数据格式不正确".to_string())?;
    let end = text.rfind("</penna>").ok_or_else(|| "Penna 原生数据格式不正确".to_string())?;
    if end <= start {
        return Err("Penna 原生数据为空".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(text[start..end].trim())
        .map_err(|e| format!("Penna 原生数据解码失败：{e}"))?;
    let native: Value = serde_json::from_slice(&bytes).map_err(|e| format!("Penna 原生数据不是合法 JSON：{e}"))?;
    let document = native.get("document").cloned().ok_or_else(|| "Penna 原生数据缺少正文".to_string())?;
    if document.get("type").and_then(Value::as_str) != Some("doc") {
        return Err("Penna 原生数据不是 Tiptap 文档".into());
    }
    Ok(Some((document, native.get("page").cloned(), native.get("comments").cloned())))
}

fn export_docx_inner(path: &str, document: &Value, page: &Value, native: Option<&Value>) -> Result<DocxExportResult, String> {
    let target = PathBuf::from(path);
    if !target.is_absolute() {
        return Err("保存路径必须是本机绝对路径".into());
    }
    if target.extension().and_then(|value| value.to_str()).map(|value| value.eq_ignore_ascii_case("docx")) != Some(true) {
        return Err("导出文件必须以 .docx 结尾".into());
    }
    if let Some(parent) = target.parent() {
        if !parent.exists() {
            return Err("保存目录不存在".into());
        }
    }

    let mut ctx = Ctx::default();
    if let Some(threads) = native
        .and_then(|value| value.pointer("/comments/threads"))
        .and_then(Value::as_array)
    {
        for thread in threads {
            let Some(id) = thread.get("id").and_then(Value::as_str) else { continue };
            let body = thread.get("body").and_then(Value::as_str).unwrap_or("").trim().to_string();
            let mut text = if thread.get("resolved").and_then(Value::as_bool).unwrap_or(false) {
                format!("[已解决] {body}")
            } else {
                body
            };
            if let Some(replies) = thread.get("replies").and_then(Value::as_array) {
                for reply in replies {
                    if let Some(line) = reply.get("body").and_then(Value::as_str) {
                        let line = line.trim();
                        if !line.is_empty() {
                            text.push_str("\n回复：");
                            text.push_str(line);
                        }
                    }
                }
            }
            ctx.comment_threads.insert(id.to_string(), text);
        }
    }
    let mut custom_styles: Vec<Value> = Vec::new();
    collect_custom_styles(document, &mut custom_styles);
    for (index, style) in custom_styles.iter().enumerate() {
        if let Some(id) = style.get("id").and_then(Value::as_str) {
            ctx.style_ids.insert(id.to_string(), format!("PennaStyle{}", index + 1));
        }
    }
    let content = document.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
    let mut footnote_texts = HashMap::new();
    collect_footnote_texts(content, &mut footnote_texts);
    ctx.footnote_texts = footnote_texts;
    let has_toc = document_has_toc(content);
    render_blocks(content, &mut ctx);
    let body = format!("<w:body>{}{}</w:body>", ctx.body, section_xml(page, true));
    let background = page
        .get("pageColor")
        .and_then(Value::as_str)
        .map(|value| value.trim().trim_start_matches('#'))
        .filter(|value| !value.is_empty())
        .map(|value| format!("<w:background w:color=\"{}\"/>", value.to_uppercase()))
        .unwrap_or_default();
    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\" xmlns:wp=\"{WP_NS}\" xmlns:a=\"{A_NS}\" xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">{background}{body}</w:document>"
    );
    let header = page.get("header").and_then(Value::as_str).unwrap_or("").trim();
    let footer = page.get("footer").and_then(Value::as_str).unwrap_or("").trim();
    let show_page = page.get("showPageNumber").and_then(Value::as_bool).unwrap_or(false);
    let footer_mode = page.get("footerMode").and_then(Value::as_str).unwrap_or("both");
    let footer_mode = match footer_mode {
        "page" => "page",
        "none" => "none",
        _ => "both",
    };
    let footer_text = if footer.is_empty() && show_page { "第 {page} 页 / 共 {pages} 页" } else { footer };
    let header_first = page.get("headerFirst").and_then(Value::as_bool).unwrap_or(false);
    let first_header = page.get("firstHeader").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let even_odd = page.get("evenOdd").and_then(Value::as_bool).unwrap_or(false);
    let even_header = page.get("evenHeader").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let has_default_header = !header.is_empty() || !watermark_text(page).is_empty();
    let has_first_header = header_first && !first_header.is_empty();
    let has_even_header = even_odd && !even_header.is_empty();
    let has_footer = footer_mode != "none" && (!footer_text.is_empty() || show_page);
    let mut extra = String::new();
    if has_default_header {
        extra.push_str("<Relationship Id=\"rIdHeader\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/>");
    }
    if has_first_header {
        extra.push_str("<Relationship Id=\"rIdHeaderFirst\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header2.xml\"/>");
    }
    if has_even_header {
        extra.push_str("<Relationship Id=\"rIdHeaderEven\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header3.xml\"/>");
    }
    if has_footer {
        extra.push_str("<Relationship Id=\"rIdFooter\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>");
    }
    if even_odd || has_toc {
        extra.push_str("<Relationship Id=\"rIdSettings\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>");
    }
    let has_comments = !ctx.comment_order.is_empty();
    if has_comments {
        extra.push_str("<Relationship Id=\"rIdComments\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments\" Target=\"comments.xml\"/>");
    }
    let has_footnotes = !ctx.footnote_order.is_empty();
    if has_footnotes {
        extra.push_str("<Relationship Id=\"rIdFootnotes\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes\" Target=\"footnotes.xml\"/>");
    }
    let rels_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"{REL_NS}\"><Relationship Id=\"rIdStyles\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>{}{}</Relationships>",
        extra,
        ctx.rels.join("")
    );
    let header_xml = has_default_header.then(|| header_part(&header, align_value(page.get("headerAlign").and_then(Value::as_str).or_else(|| page.get("pageNumberAlign").and_then(Value::as_str))), page));
    let first_header_xml = has_first_header.then(|| header_part(&first_header, align_value(page.get("pageNumberAlign").and_then(Value::as_str)), page));
    let even_header_xml = has_even_header.then(|| header_part(&even_header, align_value(page.get("pageNumberAlign").and_then(Value::as_str)), page));
    let footer_xml = has_footer.then(|| format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:ftr xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\"><w:p><w:pPr><w:jc w:val=\"{}\"/></w:pPr>{}</w:p></w:ftr>",
        align_value(page.get("pageNumberAlign").and_then(Value::as_str)),
        footer_runs_mode(footer_mode, footer_text)
    ));
    let settings_xml = (even_odd || has_toc).then(|| {
        let even = if even_odd { "<w:evenAndOddHeaders/>" } else { "" };
        let update = if has_toc { "<w:updateFields w:val=\"true\"/>" } else { "" };
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:settings xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">{even}{update}</w:settings>")
    });

    let mut zip = ZipWriter::new(File::create(&target).map_err(|e| format!("创建 docx 失败：{e}"))?);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut parts: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), content_types(&header_xml.is_some(), &first_header_xml.is_some(), &even_header_xml.is_some(), &footer_xml.is_some(), &settings_xml.is_some(), &has_comments, &has_footnotes, &ctx.media).into_bytes()),
        ("_rels/.rels".into(), root_rels().into_bytes()),
        ("word/document.xml".into(), document_xml.into_bytes()),
        ("word/_rels/document.xml.rels".into(), rels_xml.into_bytes()),
        ("word/styles.xml".into(), styles_xml(&custom_styles).into_bytes()),
        ("docProps/core.xml".into(), core_xml(&document_title(document)).into_bytes()),
        ("docProps/app.xml".into(), app_xml().into_bytes()),
    ];
    if let Some(native) = native {
        parts.push(("word/penna.xml".into(), native_xml(native)?.into_bytes()));
    }
    for (name, bytes) in ctx.media.drain(..) {
        parts.push((format!("word/{name}"), bytes));
    }
    if let Some(xml) = header_xml {
        parts.push(("word/header1.xml".into(), xml.into_bytes()));
    }
    if let Some(xml) = first_header_xml {
        parts.push(("word/header2.xml".into(), xml.into_bytes()));
    }
    if let Some(xml) = even_header_xml {
        parts.push(("word/header3.xml".into(), xml.into_bytes()));
    }
    if let Some(xml) = settings_xml {
        parts.push(("word/settings.xml".into(), xml.into_bytes()));
    }
    if has_comments {
        parts.push(("word/comments.xml".into(), comments_xml(&ctx.comment_order).into_bytes()));
    }
    if has_footnotes {
        parts.push(("word/footnotes.xml".into(), footnotes_xml(&ctx.footnote_order).into_bytes()));
    }
    if let Some(xml) = footer_xml {
        parts.push(("word/footer1.xml".into(), xml.into_bytes()));
    }
    for (name, bytes) in parts {
        zip.start_file(name, options).map_err(|e| format!("写入 docx 失败：{e}"))?;
        zip.write_all(&bytes).map_err(|e| format!("写入 docx 失败：{e}"))?;
    }
    zip.finish().map_err(|e| format!("收尾 docx 失败：{e}"))?;
    let bytes = std::fs::metadata(&target).map_err(|e| format!("读取产物失败：{e}"))?.len();
    Ok(DocxExportResult {
        path: target.to_string_lossy().to_string(),
        bytes,
        warnings: ctx.warnings,
    })
}

fn document_title(document: &Value) -> String {
    crate::extract_text(document).lines().next().unwrap_or("Penna 文档").chars().take(80).collect()
}

fn watermark_text(page: &Value) -> String {
    page.get("watermark").and_then(Value::as_str).unwrap_or("").trim().to_string()
}

fn header_part(text: &str, align: &str, page: &Value) -> String {
    let wm = watermark_text(page);
    // 原稿页眉原文可用时一字不改地写回：字号/字体/制表位/缩进全保留，避免重新排版把一行挤成两行
    if wm.is_empty() && !text.is_empty() {
        if let Some(raw) = page.get("headerRaw").and_then(Value::as_str) {
            let raw = raw.trim();
            if raw.contains("<w:hdr") {
                // 原稿页眉字号来自「页眉」样式，导出包里没有那份样式时 Word 会退回正文默认字号，
                // 一行就被挤成两行；这里把字号显式写进每个 run 的 rPr。
                let size = page.get("headerSize").and_then(Value::as_f64).unwrap_or(0.0);
                if size > 0.0 && !raw.contains("<w:sz ") {
                    let half = (size * 2.0).round() as i64;
                    // 原稿那行页眉刚好压到右边界（Word 会自己压缩字距挤进一行），
                    // 这里顺手补一点负字距，避免 Word 重新打开时折成两行。
                    let patched = raw.replace(
                        "</w:rPr>",
                        &format!("<w:sz w:val=\"{half}\"/><w:szCs w:val=\"{half}\"/><w:spacing w:val=\"-6\"/></w:rPr>"),
                    );
                    return patched;
                }
                return raw.to_string();
            }
        }
    }
    let mut body = String::new();
    if !wm.is_empty() {
        let color = page
            .get("watermarkColor")
            .and_then(Value::as_str)
            .unwrap_or("#c0c0c0")
            .trim()
            .trim_start_matches('#');
        let opacity = page.get("watermarkOpacity").and_then(Value::as_f64).unwrap_or(50.0) / 100.0;
        let tiled = page.get("watermarkTiled").and_then(Value::as_bool).unwrap_or(false);
        let angle = if tiled { 0 } else { 315 };
        body.push_str(&format!(
            "<w:p><w:r><w:pict><v:shapetype id=\"_x0000_t136\" coordsize=\"21600,21600\" o:spt=\"136\" adj=\"10800\" path=\"m@7,l@8,m@5,21600l@6,21600e\"><v:formulas><v:f eqn=\"sum #0 0 10800\"/><v:f eqn=\"prod #0 2 1\"/><v:f eqn=\"sum 21600 0 @1\"/><v:f eqn=\"sum 0 0 @2\"/><v:f eqn=\"sum 21600 0 @3\"/><v:f eqn=\"if @0 @3 0\"/><v:f eqn=\"if @0 21600 @1\"/><v:f eqn=\"if @0 0 @2\"/><v:f eqn=\"if @0 @4 21600\"/><v:f eqn=\"mid @5 @6\"/><v:f eqn=\"mid @8 @5\"/><v:f eqn=\"mid @7 @8\"/><v:f eqn=\"mid @6 @7\"/><v:f eqn=\"sum @6 0 @5\"/></v:formulas><v:path textpathok=\"t\" o:connecttype=\"custom\" o:connectlocs=\"@9,0;@10,10800;@11,21600;@12,10800\" o:connectangles=\"270,180,90,0\"/><v:textpath on=\"t\" fitshape=\"t\"/><v:handles><v:h position=\"#0,bottomRight\" xrange=\"6629,14971\"/></v:handles><o:lock v:ext=\"edit\" text=\"t\" shapetype=\"t\"/></v:shapetype><v:shape id=\"PennaWaterMark{angle}\" o:spid=\"_x0000_s2049\" type=\"#_x0000_t136\" style=\"position:absolute;margin-left:0;margin-top:0;width:468pt;height:117pt;rotation:{angle};z-index:-251658752;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin\" o:allowincell=\"f\" fillcolor=\"#{color}\" stroked=\"f\"><v:fill opacity=\"{opacity:.2}\"/><v:textpath style=\"font-family:&quot;宋体&quot;;font-size:1pt\" string=\"{}\"/></v:shape></w:pict></w:r></w:p>",
            esc(&wm)
        ));
    }
    if !text.is_empty() {
        let font = page.get("headerFont").and_then(Value::as_str).unwrap_or("").trim();
        let size = page.get("headerSize").and_then(Value::as_f64).unwrap_or(0.0);
        let bold = page.get("headerBold").and_then(Value::as_bool).unwrap_or(false);
        let mut rpr = String::new();
        if !font.is_empty() {
            rpr.push_str(&format!("<w:rFonts w:ascii=\"{f}\" w:eastAsia=\"{f}\" w:hAnsi=\"{f}\" w:hint=\"eastAsia\"/>", f = esc(font)));
        }
        if bold {
            rpr.push_str("<w:b/><w:bCs/>");
        }
        if size > 0.0 {
            rpr.push_str(&format!("<w:sz w:val=\"{}\"/><w:szCs w:val=\"{}\"/>", (size * 2.0).round() as i64, (size * 2.0).round() as i64));
        }
        let rpr = if rpr.is_empty() { String::new() } else { format!("<w:rPr>{rpr}</w:rPr>") };
        body.push_str(&format!(
            "<w:p><w:pPr><w:jc w:val=\"{align}\"/></w:pPr><w:r>{rpr}<w:t>{text}</w:t></w:r></w:p>",
            align = align,
            text = esc(text)
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:hdr xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\" xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:o=\"urn:schemas-microsoft-com:office:office\">{body}</w:hdr>"
    )
}

fn align_value(value: Option<&str>) -> &'static str {
    match value {
        Some("right") => "right",
        Some("left") => "left",
        _ => "center",
    }
}

fn footer_runs_mode(mode: &str, template: &str) -> String {
    if mode == "none" {
        return String::new();
    }
    let fallback;
    let text = if template.trim().is_empty() {
        fallback = if mode == "page" { "{page}".to_string() } else { "第 {page} 页 / 共 {pages} 页".to_string() };
        fallback.as_str()
    } else {
        template
    };
    // 纯文字页脚（名言、说明）原样写出，只有含 {page}/{pages} 的模板才落成域代码
    if !text.contains("{page}") && !text.contains("{pages}") {
        return run_text(text);
    }
    let mut runs = String::new();
    let mut rest = text;
    loop {
        let page_at = rest.find("{page}");
        let pages_at = rest.find("{pages}");
        let (pos, token, len) = match (page_at, pages_at) {
            (Some(a), Some(b)) if a < b => (a, "page", 6),
            (Some(_), Some(b)) => (b, "pages", 7),
            (Some(a), None) => (a, "page", 6),
            (None, Some(b)) => (b, "pages", 7),
            (None, None) => {
                if !rest.is_empty() {
                    runs.push_str(&run_text(rest));
                }
                break;
            }
        };
        if pos > 0 {
            runs.push_str(&run_text(&rest[..pos]));
        }
        let code = if token == "page" { " PAGE " } else { " NUMPAGES " };
        runs.push_str(&field_runs(code, "1"));
        rest = &rest[pos + len..];
    }
    runs
}

fn field_runs(code: &str, cached: &str) -> String {
    format!(
        "<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\">{code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>{}</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r>",
        esc(cached)
    )
}

fn run_text(text: &str) -> String {
    format!("<w:r><w:t xml:space=\"preserve\">{}</w:t></w:r>", esc(text))
}

fn margin_mm(page: &Value, mm_key: &str, legacy_key: &str, fallback: f64) -> f64 {
    page.get(mm_key)
        .and_then(Value::as_f64)
        .or_else(|| page.get(legacy_key).and_then(Value::as_f64))
        .unwrap_or(fallback)
}

fn section_xml(page: &Value, has_rels: bool) -> String {
    let width = page.get("widthMm").and_then(Value::as_f64).unwrap_or(210.0);
    let height = page.get("heightMm").and_then(Value::as_f64).unwrap_or(297.0);
    let top = margin_mm(page, "marginTopMm", "marginTop", 25.4);
    let right = margin_mm(page, "marginRightMm", "marginRight", 25.4);
    let bottom = margin_mm(page, "marginBottomMm", "marginBottom", 25.4);
    let left = margin_mm(page, "marginLeftMm", "marginLeft", 25.4);
    let twip = |mm: f64| (mm / 25.4 * 1440.0).round() as i64;
    let orient = if width > height { " w:orient=\"landscape\"" } else { "" };
    let header = if has_rels && (page.get("header").and_then(Value::as_str).map(|value| !value.trim().is_empty()).unwrap_or(false) || !watermark_text(page).is_empty()) {
        "<w:headerReference w:type=\"default\" r:id=\"rIdHeader\"/>"
    } else {
        ""
    };
    let header_first = page.get("headerFirst").and_then(Value::as_bool).unwrap_or(false);
    let first_header = page.get("firstHeader").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let first = if has_rels && header_first && !first_header.is_empty() {
        "<w:headerReference w:type=\"first\" r:id=\"rIdHeaderFirst\"/>"
    } else {
        ""
    };
    let even_odd = page.get("evenOdd").and_then(Value::as_bool).unwrap_or(false);
    let even_header = page.get("evenHeader").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let even = if has_rels && even_odd && !even_header.is_empty() {
        "<w:headerReference w:type=\"even\" r:id=\"rIdHeaderEven\"/>"
    } else {
        ""
    };
    let footer_text = page.get("footer").and_then(Value::as_str).unwrap_or("").trim();
    let show_page = page.get("showPageNumber").and_then(Value::as_bool).unwrap_or(false);
    let footer_mode = page.get("footerMode").and_then(Value::as_str).unwrap_or("both");
    let has_footer_ref = has_rels && footer_mode != "none" && (!footer_text.is_empty() || show_page);
    let footer = if has_footer_ref {
        "<w:footerReference w:type=\"default\" r:id=\"rIdFooter\"/>"
    } else {
        ""
    };
    let title_pg = if header_first { "<w:titlePg/>" } else { "" };
    let border_kind = page.get("pageBorder").and_then(Value::as_str).unwrap_or("none");
    let border = if border_kind == "none" {
        String::new()
    } else {
        let val = if border_kind == "double" { "double" } else { "single" };
        let sz = (page.get("pageBorderWidth").and_then(Value::as_f64).unwrap_or(1.0) * 8.0).round().clamp(2.0, 96.0) as i64;
        let color = page
            .get("pageBorderColor")
            .and_then(Value::as_str)
            .unwrap_or("#808080")
            .trim()
            .trim_start_matches('#')
            .to_uppercase();
        let shadow = if border_kind == "shadow" { " w:shadow=\"true\"" } else { "" };
        let side = |name: &str| format!("<w:{name} w:val=\"{val}\" w:sz=\"{sz}\" w:space=\"24\" w:color=\"{color}\"/>");
        format!(
            "<w:pgBorders w:offsetFrom=\"page\"{shadow}>{}{}{}{}</w:pgBorders>",
            side("top"),
            side("left"),
            side("bottom"),
            side("right")
        )
    };
    let cols = page.get("columns").and_then(Value::as_u64).unwrap_or(1).clamp(1, 6);
    let cols_xml = if cols > 1 {
        let gap = page.get("columnGapMm").and_then(Value::as_f64).unwrap_or(12.7);
        format!("<w:cols w:num=\"{}\" w:space=\"{}\"/>", cols, twip(gap))
    } else {
        String::new()
    };
    format!(
        "<w:sectPr>{header}{first}{even}{footer}{border}<w:pgSz w:w=\"{}\" w:h=\"{}\"{orient}/><w:pgMar w:top=\"{}\" w:right=\"{}\" w:bottom=\"{}\" w:left=\"{}\" w:header=\"{}\" w:footer=\"{}\" w:gutter=\"0\"/>{cols_xml}{title_pg}</w:sectPr>",
        twip(width),
        twip(height),
        twip(top),
        twip(right),
        twip(bottom),
        twip(left),
        twip(page.get("headerDistanceMm").and_then(Value::as_f64).filter(|v| *v > 0.0).unwrap_or(12.7)),
        twip(page.get("footerDistanceMm").and_then(Value::as_f64).filter(|v| *v > 0.0).unwrap_or(12.7))
    )
}

fn render_blocks(nodes: &[Value], ctx: &mut Ctx) {
    let mut prev_kind = String::new();
    for node in nodes {
        let kind = node.get("type").and_then(Value::as_str).unwrap_or("paragraph").to_string();
        // 编辑器里图片是块级节点，导入时原本“文字段落 + 浮动图”会被拆成两段。
        // 导出时把浮动图的行内 run 塞回上一段，锚点段落与原件一致，也不会多出一段空行。
        if kind == "image" {
            let floating = node
                .get("attrs")
                .and_then(|attrs| attrs.get("wrap"))
                .and_then(Value::as_str)
                .map(|wrap| wrap != "inline")
                .unwrap_or(false);
            if floating && (prev_kind == "paragraph" || prev_kind == "heading") && ctx.body.ends_with("</w:p>") {
                let run = render_image(node, ctx);
                if !run.is_empty() {
                    let pos = ctx.body.len() - "</w:p>".len();
                    ctx.body.insert_str(pos, &run);
                    continue;
                }
            }
        }
        let out = render_block(node, ctx, None, 0);
        ctx.body.push_str(&out);
        prev_kind = kind;
    }
}

fn render_block(node: &Value, ctx: &mut Ctx, prefix: Option<&str>, indent: i32) -> String {
    let kind = node.get("type").and_then(Value::as_str).unwrap_or("paragraph");
    let out = match kind {        "heading" => {
            let level = node.get("attrs").and_then(|attrs| attrs.get("level")).and_then(Value::as_u64).unwrap_or(1).clamp(1, 6);
            render_paragraph(node, ctx, Some(&format!("Heading{level}")), None, indent)
        }
        "paragraph" => render_paragraph(node, ctx, None, prefix, indent),
        "image" => render_image_block(node, ctx),
        "table" => render_table(node, ctx),
        "bulletList" => render_list(node, ctx, "• "),
        "orderedList" => render_ordered_list(node, ctx),
        "blockquote" => {
            ctx.warn("引用块", "引用按缩进段落导出，引用样式丢失");
            let text = crate::extract_text(node);
            format!("<w:p><w:pPr><w:ind w:left=\"720\"/><w:jc w:val=\"left\"/></w:pPr>{}</w:p>", run_text(&text))
        }
        "codeBlock" => {
            ctx.warn("代码块", "代码块按等宽文本导出，语言标记丢失");
            let text = crate::extract_text(node);
            let runs = text.split('\n').map(run_text).collect::<Vec<_>>().join("<w:r><w:br/></w:r>");
            format!("<w:p><w:r><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\"/></w:rPr></w:r>{runs}</w:p>")
        }
        "horizontalRule" => "<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"999999\"/></w:pBdr></w:pPr></w:p>".into(),
        "captionLine" => {
            let attrs = node.get("attrs").unwrap_or(&Value::Null);
            let kind = attrs.get("kind").and_then(Value::as_str).unwrap_or("图");
            let number = attrs.get("number").and_then(Value::as_u64).unwrap_or(1);
            let id = attrs.get("id").and_then(Value::as_str).unwrap_or("");
            let text = crate::extract_text(node);
            let bookmark = caption_bookmark(id, number, kind);
            ctx.next_bookmark += 1;
            let bookmark_id = 9000 + ctx.next_bookmark;
            format!(
                "<w:p><w:pPr><w:pStyle w:val=\"Caption\"/><w:jc w:val=\"center\"/><w:spacing w:before=\"120\" w:after=\"160\"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:t xml:space=\"preserve\">{} </w:t></w:r><w:bookmarkStart w:id=\"{}\" w:name=\"{}\"/><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:instrText xml:space=\"preserve\"> SEQ {} \\* ARABIC </w:instrText></w:r><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:t>{}</w:t></w:r><w:r><w:rPr><w:b/><w:sz w:val=\"21\"/></w:rPr><w:fldChar w:fldCharType=\"end\"/></w:r><w:bookmarkEnd w:id=\"{}\"/><w:r><w:rPr><w:sz w:val=\"21\"/></w:rPr><w:t xml:space=\"preserve\">　{}</w:t></w:r></w:p>",
                esc(kind), bookmark_id, esc(&bookmark), esc(kind), number, bookmark_id, esc(&text)
            )
        }
        "footnoteList" => {
            if !ctx.footnote_order.is_empty() {
                String::new()
            } else {
                ctx.warn("脚注", "脚注列表没有对应引用，按文末注释导出");
                let notes = node
                    .get("attrs")
                    .and_then(|attrs| attrs.get("notes"))
                    .and_then(Value::as_array)
                    .map(|items| items.as_slice())
                    .unwrap_or(&[]);
                let mut out = String::from("<w:p><w:pPr><w:spacing w:before=\"240\" w:after=\"80\"/><w:pBdr><w:top w:val=\"single\" w:sz=\"4\" w:space=\"4\" w:color=\"BBBBBB\"/></w:pBdr></w:pPr><w:r><w:rPr><w:b/><w:sz w:val=\"19\"/></w:rPr><w:t>脚注</w:t></w:r></w:p>");
                for (index, note) in notes.iter().enumerate() {
                    let text = note.get("text").and_then(Value::as_str).unwrap_or("");
                    out.push_str(&format!(
                        "<w:p><w:pPr><w:spacing w:after=\"40\"/></w:pPr><w:r><w:rPr><w:vertAlign w:val=\"superscript\"/><w:sz w:val=\"17\"/></w:rPr><w:t xml:space=\"preserve\">[{}] </w:t></w:r><w:r><w:rPr><w:sz w:val=\"17\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
                        index + 1, esc(text)
                    ));
                }
                out
            }
        }
        "toc" => {
            ctx.warn("目录", "目录导出为 Word 目录域（TOC），打开文档时按提示更新域即可生成页码");
            "<w:p><w:pPr><w:spacing w:before=\"120\" w:after=\"120\"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val=\"28\"/></w:rPr><w:t xml:space=\"preserve\">目录</w:t></w:r></w:p><w:p><w:fldSimple w:instr=\" TOC \\o &quot;1-3&quot; \\h \\z \\u \"><w:r><w:rPr><w:sz w:val=\"21\"/></w:rPr><w:t xml:space=\"preserve\">右键选择“更新域”生成目录</w:t></w:r></w:fldSimple></w:p>".into()
        }
        "hardBreak" => "<w:p><w:r><w:br/></w:r></w:p>".into(),
        _ => {
            ctx.warn("未支持节点", &format!("{kind} 节点按纯文本导出"));
            let text = crate::extract_text(node);
            format!("<w:p>{}</w:p>", run_text(&text))
        }
    };
    out
}

fn collect_footnote_texts(nodes: &[Value], out: &mut HashMap<String, String>) {
    for node in nodes {
        if node.get("type").and_then(Value::as_str) == Some("footnoteList") {
            if let Some(notes) = node.get("attrs").and_then(|attrs| attrs.get("notes")).and_then(Value::as_array) {
                for note in notes {
                    let id = note.get("id").and_then(Value::as_str).unwrap_or("");
                    let text = note.get("text").and_then(Value::as_str).unwrap_or("").trim();
                    if !id.is_empty() && !text.is_empty() {
                        out.insert(id.to_string(), text.to_string());
                    }
                }
            }
        }
        if let Some(children) = node.get("content").and_then(Value::as_array) {
            collect_footnote_texts(children, out);
        }
    }
}

fn document_has_toc(nodes: &[Value]) -> bool {
    for node in nodes {
        if node.get("type").and_then(Value::as_str) == Some("toc") {
            return true;
        }
        if let Some(children) = node.get("content").and_then(Value::as_array) {
            if document_has_toc(children) {
                return true;
            }
        }
    }
    false
}

fn render_paragraph(node: &Value, ctx: &mut Ctx, style: Option<&str>, prefix: Option<&str>, indent: i32) -> String {
    let align = node.get("attrs").and_then(|attrs| attrs.get("textAlign")).and_then(Value::as_str);
    let custom_style = node
        .get("attrs")
        .and_then(|attrs| attrs.get("customStyle"))
        .and_then(|style| style.get("id"))
        .and_then(Value::as_str)
        .and_then(|id| ctx.style_ids.get(id))
        .map(String::as_str);
    let attrs = node.get("attrs").unwrap_or(&Value::Null);
    let style_id = attrs.get("styleId").and_then(Value::as_str);
    let pstyle = style_id.filter(|value| !value.is_empty()).or(custom_style).or(style);
    let mut props = String::new();
    if let Some(style) = pstyle {
        props.push_str(&format!("<w:pStyle w:val=\"{style}\"/>"));
    }
    if let Some(align) = align {
        props.push_str(&format!("<w:jc w:val=\"{}\"/>", match align { "center" => "center", "right" => "right", "justify" => "both", _ => "left" }));
    }
    let extra_indent = attrs.get("paraIndent").and_then(Value::as_i64).unwrap_or(0);
    let left_px = attrs.get("leftIndent").and_then(Value::as_f64).unwrap_or(0.0);
    let first_px = attrs.get("firstLineIndent").and_then(Value::as_f64).unwrap_or(0.0);
    let mut ind_parts = Vec::new();
    if left_px > 0.0 {
        ind_parts.push(format!("w:left=\"{}\"", (left_px * 15.0).round() as i64));
    } else if indent > 0 && extra_indent == 0 {
        ind_parts.push(format!("w:left=\"{indent}\""));
    }
    if indent > 0 && extra_indent > 0 {
        ind_parts.push(format!("w:left=\"{}\"", indent + extra_indent as i32 * 420));
    } else if extra_indent > 0 {
        ind_parts.push(format!("w:left=\"{}\"", extra_indent as i32 * 420));
    }
    if first_px.abs() > 0.01 {
        let twips = (first_px.abs() * 15.0).round() as i64;
        if first_px >= 0.0 {
            ind_parts.push(format!("w:firstLine=\"{twips}\""));
        } else {
            ind_parts.push(format!("w:hanging=\"{twips}\""));
        }
    }
    if !ind_parts.is_empty() {
        props.push_str(&format!("<w:ind {}/>", ind_parts.join(" ")));
    }
    let before_px = attrs.get("spaceBefore").and_then(Value::as_f64);
    let after_px = attrs.get("spaceAfter").and_then(Value::as_f64);
    let line_px = attrs.get("lineHeightPx").and_then(Value::as_f64).filter(|value| *value > 0.0);
    let line_rule = attrs.get("lineRule").and_then(Value::as_str).unwrap_or("exact");
    let mut spacing = Vec::new();
    if before_px.is_some() || after_px.is_some() {
        spacing.push(format!("w:before=\"{}\"", (before_px.unwrap_or(0.0) * 15.0).round() as i64));
        spacing.push(format!("w:after=\"{}\"", (after_px.unwrap_or(0.0) * 15.0).round() as i64));
    }
    if line_rule == "auto" {
        // 原稿是倍数行距：按倍数写回 auto，Word 会按当前字号自己算行高。
        if let Some(level) = attrs.get("lineHeight").and_then(Value::as_f64).filter(|value| *value > 0.0) {
            spacing.push(format!("w:line=\"{}\" w:lineRule=\"auto\"", (level * 240.0).round() as i64));
        }
    } else if let Some(px) = line_px {
        // 导入时按 Word 的“固定行距”折算成 px，回写时还原成 exact + twips，保证 Word 重新排版一致。
        spacing.push(format!("w:line=\"{}\" w:lineRule=\"exact\"", (px * 15.0).round() as i64));
    } else if let Some(level) = attrs.get("lineHeight").and_then(Value::as_f64) {
        if level > 0.0 {
            spacing.push(format!("w:line=\"{}\" w:lineRule=\"auto\"", (level * 240.0).round() as i64));
        }
    }
    if !spacing.is_empty() {
        props.push_str(&format!("<w:spacing {}/>", spacing.join(" ")));
    }
    if let Some(shade) = attrs.get("paraShading").and_then(Value::as_str) {
        let fill = shade.trim_start_matches('#').trim();
        if !fill.is_empty() {
            props.push_str(&format!(
                "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{}\"/>",
                fill.to_uppercase()
            ));
        }
    }
    let border_kind = attrs.get("paraBorder").and_then(Value::as_str).unwrap_or("none");
    if border_kind != "none" && !border_kind.is_empty() {
        let val = match border_kind {
            "double" => "double",
            "dashed" => "dashed",
            _ => "single",
        };
        let color = attrs
            .get("paraBorderColor")
            .and_then(Value::as_str)
            .unwrap_or("#B42318")
            .trim_start_matches('#')
            .to_uppercase();
        let size = if border_kind == "double" { 8 } else { 6 };
        props.push_str(&format!(
            "<w:pBdr><w:top w:val=\"{val}\" w:sz=\"{size}\" w:space=\"2\" w:color=\"{color}\"/><w:left w:val=\"{val}\" w:sz=\"{size}\" w:space=\"4\" w:color=\"{color}\"/><w:bottom w:val=\"{val}\" w:sz=\"{size}\" w:space=\"2\" w:color=\"{color}\"/><w:right w:val=\"{val}\" w:sz=\"{size}\" w:space=\"4\" w:color=\"{color}\"/></w:pBdr>"
        ));
    }
    let para_mark_rev = paragraph_mark_revision(attrs);
    if attrs.get("pageBreakBefore").and_then(Value::as_bool).unwrap_or(false) {
        props.push_str("<w:pageBreakBefore/>");
    }
    if let Some(mark_xml) = para_mark_rev {
        props.push_str(&format!("<w:rPr>{mark_xml}</w:rPr>"));
    }
    if let Some(sect) = embedded_sect_pr(attrs) {
        props.push_str(&sect);
    }
    let ppr = if props.is_empty() { String::new() } else { format!("<w:pPr>{props}</w:pPr>") };
    let prefix_run = prefix.map(run_text).unwrap_or_default();
    let content = node.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
    // 整段只有一张图时：嵌入型按行内导出；浮动型（上下型 / 环绕 / 衬底 / 浮顶）保留原 wrap 与偏移。
    if prefix_run.is_empty() && content.len() == 1 && content[0].get("type").and_then(Value::as_str) == Some("image") {
        let mut image = content[0].clone();
        let wrap = image
            .get("attrs")
            .and_then(|attrs| attrs.get("wrap"))
            .and_then(Value::as_str)
            .unwrap_or("inline")
            .to_string();
        if wrap.is_empty() || wrap == "inline" {
            if let Some(attrs) = image.get_mut("attrs").and_then(Value::as_object_mut) {
                attrs.insert("wrap".into(), Value::String("inline".into()));
            }
        }
        let drawing = render_image(&image, ctx);
        return format!("<w:p>{ppr}{drawing}</w:p>");
    }
    let runs = render_inline(content, ctx);
    format!("<w:p>{ppr}{prefix_run}{runs}</w:p>")
}

fn paragraph_mark_revision(attrs: &Value) -> Option<String> {
    for (tag, key) in [("ins", "revIns"), ("del", "revDel")] {
        let Some(rev) = attrs.get(key) else { continue };
        if rev.is_null() {
            continue;
        }
        let id = rev.get("id").and_then(Value::as_str).unwrap_or("0");
        let author = rev.get("author").and_then(Value::as_str).unwrap_or("");
        let date = rev.get("date").and_then(Value::as_str).unwrap_or("");
        return Some(format!(
            "<w:{tag} w:id=\"{id}\" w:author=\"{}\" w:date=\"{}\"/>",
            esc(author),
            esc(date)
        ));
    }
    None
}

fn embedded_sect_pr(attrs: &Value) -> Option<String> {
    let sb = attrs.get("sectionBreak")?;
    if sb.is_null() {
        return None;
    }
    let kind = sb.get("type").and_then(Value::as_str).unwrap_or("nextPage");
    let stype = if kind == "continuous" { "<w:type w:val=\"continuous\"/>" } else { "" };
    let start = sb
        .get("pgNumStart")
        .and_then(Value::as_u64)
        .map(|n| format!("<w:pgNumType w:start=\"{n}\"/>"))
        .unwrap_or_default();
    let header = sb.get("header").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let footer = sb.get("footer").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let hdr_ref = if !header.is_empty() { "<w:headerReference w:type=\"default\" r:id=\"rIdHeader\"/>" } else { "" };
    let ftr_ref = if !footer.is_empty() { "<w:footerReference w:type=\"default\" r:id=\"rIdFooter\"/>" } else { "" };
    Some(format!("<w:sectPr>{hdr_ref}{ftr_ref}{stype}{start}</w:sectPr>"))
}

fn render_inline(nodes: &[Value], ctx: &mut Ctx) -> String {
    let mut runs = String::new();
    let mut open_comment: Option<String> = None;
    for node in nodes {
        let kind = node.get("type").and_then(Value::as_str).unwrap_or("text");
        if kind == "text" {
            let text = node.get("text").and_then(Value::as_str).unwrap_or("");
            let marks = node.get("marks").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
            let comment_id = marks
                .iter()
                .find(|mark| mark.get("type").and_then(Value::as_str) == Some("comment"))
                .and_then(|mark| mark.get("attrs"))
                .and_then(|attrs| attrs.get("commentId"))
                .and_then(Value::as_str)
                .map(str::to_string);
            if open_comment != comment_id {
                if let Some(previous) = open_comment.take() {
                    if let Some(number) = ctx.comment_numbers.get(&previous).copied() {
                        runs.push_str(&format!(
                            "<w:commentRangeEnd w:id=\"{number}\"/><w:r><w:rPr><w:rStyle w:val=\"CommentReference\"/></w:rPr><w:commentReference w:id=\"{number}\"/></w:r>"
                        ));
                    }
                }
                if let Some(current) = &comment_id {
                    let number = comment_number(ctx, current);
                    runs.push_str(&format!("<w:commentRangeStart w:id=\"{number}\"/>"));
                }
                open_comment = comment_id.clone();
            }
            let revision = marks.iter().find(|mark| {
                let kind = mark.get("type").and_then(Value::as_str).unwrap_or("");
                kind == "revisionIns" || kind == "revisionDel"
            });
            let format_rev = marks.iter().find(|mark| {
                mark.get("type").and_then(Value::as_str).unwrap_or("") == "revisionFormat"
            });
            match revision {
                Some(rev) => runs.push_str(&revision_runs(text, marks, rev, ctx)),
                None if format_rev.is_some() => runs.push_str(&format_revision_run(text, marks, format_rev.unwrap(), ctx)),
                None => runs.push_str(&text_runs_with_breaks(text, marks, ctx)),
            }
        } else if kind == "hardBreak" {
            runs.push_str("<w:r><w:br/></w:r>");
        } else if kind == "image" {
            runs.push_str(&render_image(node, ctx));
        } else if kind == "footnoteRef" {
            let id = node.get("attrs").and_then(|attrs| attrs.get("id")).and_then(Value::as_str).unwrap_or("");
            if let Some(number) = footnote_number(ctx, id) {
                runs.push_str(&format!(
                    "<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/><w:vertAlign w:val=\"superscript\"/></w:rPr><w:footnoteReference w:id=\"{number}\"/></w:r>"
                ));
            } else {
                ctx.warn("脚注", "脚注引用缺少对应注释文本，已按静态编号导出");
                let number = node.get("attrs").and_then(|attrs| attrs.get("number")).and_then(Value::as_u64).unwrap_or(1);
                runs.push_str(&format!(
                    "<w:r><w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr><w:t>[{number}]</w:t></w:r>"
                ));
            }
        } else if kind == "crossRef" {
            let attrs = node.get("attrs").unwrap_or(&Value::Null);
            let target_kind = attrs.get("kind").and_then(Value::as_str).unwrap_or("图");
            let number = attrs.get("number").and_then(Value::as_u64).unwrap_or(1);
            let target_id = attrs.get("targetId").and_then(Value::as_str).unwrap_or("");
            let bookmark = caption_bookmark(target_id, number, target_kind);
            runs.push_str(&format!(
                "<w:r><w:t xml:space=\"preserve\">{} </w:t></w:r><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> REF {} \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>{}</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r>",
                esc(target_kind), esc(&bookmark), number
            ));
        }
    }
    if let Some(previous) = open_comment {
        if let Some(number) = ctx.comment_numbers.get(&previous).copied() {
            runs.push_str(&format!(
                "<w:commentRangeEnd w:id=\"{number}\"/><w:r><w:rPr><w:rStyle w:val=\"CommentReference\"/></w:rPr><w:commentReference w:id=\"{number}\"/></w:r>"
            ));
        }
    }
    runs
}

fn caption_bookmark(id: &str, number: u64, kind: &str) -> String {
    let mut base: String = id.chars().map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '_' }).collect();
    if base.is_empty() {
        base = format!("cap_{}", kind.chars().map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '_' }).collect::<String>());
    }
    let head: String = base.chars().take(28).collect();
    format!("_Ref_Cap_{}_{}", head, number)
}

fn footnote_number(ctx: &mut Ctx, id: &str) -> Option<u32> {
    if id.is_empty() {
        return None;
    }
    if let Some(number) = ctx.footnote_numbers.get(id) {
        return Some(*number);
    }
    let text = ctx.footnote_texts.get(id)?.trim().to_string();
    if text.is_empty() {
        return None;
    }
    let number = ctx.footnote_order.len() as u32 + 1;
    ctx.footnote_numbers.insert(id.to_string(), number);
    ctx.footnote_order.push((number, text));
    Some(number)
}

fn comment_number(ctx: &mut Ctx, thread_id: &str) -> u32 {
    if let Some(number) = ctx.comment_numbers.get(thread_id) {
        return *number;
    }
    let number = ctx.comment_order.len() as u32 + 1;
    let body = ctx
        .comment_threads
        .get(thread_id)
        .cloned()
        .unwrap_or_else(|| "（批注内容缺失）".to_string());
    ctx.comment_numbers.insert(thread_id.to_string(), number);
    ctx.comment_order.push((number, body));
    number
}

fn mark_props(marks: &[Value], ctx: &mut Ctx) -> String {
    let mut props = String::new();
    for mark in marks {
        match mark.get("type").and_then(Value::as_str).unwrap_or("") {
            "bold" => props.push_str("<w:b/>"),
            "italic" => props.push_str("<w:i/>"),
            "strike" => props.push_str("<w:strike/>"),
            "underline" => props.push_str("<w:u w:val=\"single\"/>"),
            "code" => props.push_str("<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\"/>"),
            "highlight" => props.push_str("<w:highlight w:val=\"yellow\"/>"),
            "link" => ctx.warn("超链接", "超链接文字保留，链接地址未写入"),
            "textFx" => {
                let attrs = mark.get("attrs");
                let color = attrs
                    .and_then(|value| value.get("fxColor"))
                    .and_then(Value::as_str)
                    .unwrap_or("#b42318")
                    .trim_start_matches('#')
                    .to_uppercase();
                let flag = |key: &str| attrs.and_then(|value| value.get(key)).and_then(Value::as_bool).unwrap_or(false);
                if flag("shadow") {
                    props.push_str("<w:shadow/>");
                }
                if flag("outline") {
                    props.push_str("<w:outline/>");
                }
                if flag("glow") {
                    props.push_str(&format!("<w:bdr w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"{color}\"/>"));
                }
            }
            "textStyle" => {
                if let Some(attrs) = mark.get("attrs") {
                    if let Some(color) = attrs.get("color").and_then(Value::as_str) {
                        props.push_str(&format!("<w:color w:val=\"{}\"/>", color.trim_start_matches('#')));
                    }
                    if let Some(font) = attrs.get("fontFamily").and_then(Value::as_str) {
                        props.push_str(&format!("<w:rFonts w:ascii=\"{}\" w:hAnsi=\"{}\" w:eastAsia=\"{}\"/>", esc(font), esc(font), esc(font)));
                    }
                    if let Some(size) = attrs.get("fontSize").and_then(Value::as_str) {
                        let points = size.trim_end_matches("px").trim_end_matches("pt").parse::<f32>().unwrap_or(12.0);
                        props.push_str(&format!("<w:sz w:val=\"{}\"/>", (points * 2.0).round() as i32));
                    }
                }
            }
            _ => {}
        }
    }
    props
}

fn rpr_for(props: &str) -> String {
    if props.is_empty() { String::new() } else { format!("<w:rPr>{props}</w:rPr>") }
}

fn text_runs_with_breaks(text: &str, marks: &[Value], ctx: &mut Ctx) -> String {
    let mut out = String::new();
    for (index, segment) in text.split('\u{000C}').enumerate() {
        if index > 0 {
            out.push_str("<w:r><w:br w:type=\"page\"/></w:r>");
        }
        if !segment.is_empty() {
            out.push_str(&run_with_marks(segment, marks, ctx));
        }
    }
    out
}

fn run_with_marks(text: &str, marks: &[Value], ctx: &mut Ctx) -> String {
    let props = mark_props(marks, ctx);
    let rpr = rpr_for(&props);
    let mut out = String::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            out.push_str("<w:r><w:br/></w:r>");
        }
        out.push_str(&format!("<w:r>{rpr}<w:t xml:space=\"preserve\">{}</w:t></w:r>", esc(line)));
    }
    out
}

fn revision_runs(text: &str, marks: &[Value], revision: &Value, ctx: &mut Ctx) -> String {
    let rev_type = revision.get("type").and_then(Value::as_str).unwrap_or("revisionIns");
    let attrs = revision.get("attrs").unwrap_or(&Value::Null);
    let id = attrs.get("id").and_then(Value::as_str).unwrap_or("0");
    let author = attrs.get("author").and_then(Value::as_str).unwrap_or("");
    let date = attrs.get("date").and_then(Value::as_str).unwrap_or("");
    let other: Vec<Value> = marks
        .iter()
        .filter(|mark| {
            let kind = mark.get("type").and_then(Value::as_str).unwrap_or("");
            kind != "revisionIns" && kind != "revisionDel"
        })
        .cloned()
        .collect();
    let props = mark_props(&other, ctx);
    let rpr = rpr_for(&props);
    let (tag, text_tag) = if rev_type == "revisionDel" { ("del", "delText") } else { ("ins", "t") };
    let mut body = String::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            body.push_str("<w:r><w:br/></w:r>");
        }
        body.push_str(&format!("<w:r>{rpr}<w:{text_tag} xml:space=\"preserve\">{}</w:{text_tag}></w:r>", esc(line)));
    }
    format!(
        "<w:{tag} w:id=\"{id}\" w:author=\"{}\" w:date=\"{}\">{body}</w:{tag}>",
        esc(author),
        esc(date)
    )
}

fn snapshot_size_half(old: &Value) -> Option<i32> {
    let raw = old.get("fontSize")?;
    let points = if let Some(pt) = raw.as_f64() {
        pt
    } else if let Some(s) = raw.as_str() {
        s.trim_end_matches("px").trim_end_matches("pt").parse::<f32>().ok()? as f64
    } else {
        return None;
    };
    Some((points * 2.0).round() as i32)
}

fn snapshot_props(old: &Value) -> String {
    let mut props = String::new();
    if old.get("bold").and_then(Value::as_bool).unwrap_or(false) {
        props.push_str("<w:b/>");
    }
    if let Some(color) = old.get("color").and_then(Value::as_str) {
        let color = color.trim_start_matches('#');
        if !color.is_empty() {
            props.push_str(&format!("<w:color w:val=\"{}\"/>", esc(color)));
        }
    }
    if let Some(font) = old.get("fontFamily").and_then(Value::as_str) {
        if !font.trim().is_empty() {
            props.push_str(&format!("<w:rFonts w:ascii=\"{}\" w:hAnsi=\"{}\" w:eastAsia=\"{}\"/>", esc(font), esc(font), esc(font)));
        }
    }
    if let Some(half) = snapshot_size_half(old) {
        props.push_str(&format!("<w:sz w:val=\"{half}\"/>"));
    }
    props
}

fn format_revision_run(text: &str, marks: &[Value], revision: &Value, ctx: &mut Ctx) -> String {
    let attrs = revision.get("attrs").unwrap_or(&Value::Null);
    let id = attrs.get("id").and_then(Value::as_str).unwrap_or("0");
    let author = attrs.get("author").and_then(Value::as_str).unwrap_or("");
    let date = attrs.get("date").and_then(Value::as_str).unwrap_or("");
    let old = attrs.get("old").unwrap_or(&Value::Null);
    let other: Vec<Value> = marks
        .iter()
        .filter(|mark| mark.get("type").and_then(Value::as_str).unwrap_or("") != "revisionFormat")
        .cloned()
        .collect();
    let new_props = mark_props(&other, ctx);
    let old_props = snapshot_props(old);
    let change = format!(
        "<w:rPrChange w:id=\"{id}\" w:author=\"{}\" w:date=\"{}\"><w:rPr>{old_props}</w:rPr></w:rPrChange>",
        esc(author),
        esc(date)
    );
    let rpr = rpr_for(&format!("{new_props}{change}"));
    let mut body = String::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            body.push_str("<w:r><w:br/></w:r>");
        }
        body.push_str(&format!("<w:r>{rpr}<w:t xml:space=\"preserve\">{}</w:t></w:r>", esc(line)));
    }
    body
}

fn render_image_block(node: &Value, ctx: &mut Ctx) -> String {
    let align = node
        .get("attrs")
        .and_then(|attrs| attrs.get("align"))
        .and_then(Value::as_str)
        .unwrap_or("center");
    let justify = match align {
        "left" => "left",
        "right" => "right",
        _ => "center",
    };
    format!(
        "<w:p><w:pPr><w:jc w:val=\"{justify}\"/></w:pPr>{}</w:p>",
        render_image(node, ctx)
    )
}

fn render_image(node: &Value, ctx: &mut Ctx) -> String {
    let attrs = node.get("attrs").unwrap_or(&Value::Null);
    let src = attrs.get("src").and_then(Value::as_str).unwrap_or("");
    let Some(rest) = src.strip_prefix("data:") else {
        ctx.warn("外部图片", "非 data URL 图片未嵌入 docx");
        return String::new();
    };
    let Some((meta, data)) = rest.split_once(',') else {
        return String::new();
    };
    let mime = meta.split(';').next().unwrap_or("image/png");
    let extension = match mime {
        "image/jpeg" => "jpeg",
        "image/gif" => "gif",
        "image/png" => "png",
        _ => "png",
    };
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) else {
        ctx.warn("图片解码", "图片 base64 解码失败，已跳过");
        return String::new();
    };
    let width = attrs.get("width").and_then(Value::as_f64).unwrap_or(520.0).max(8.0);
    let height = attrs.get("height").and_then(Value::as_f64).unwrap_or(300.0).max(8.0);
    ctx.next_image += 1;
    ctx.next_rel += 1;
    let name = format!("image{}.{}", ctx.next_image, extension);
    let rel_id = format!("rIdImg{}", ctx.next_rel);
    ctx.media.push((format!("media/{name}"), bytes));
    ctx.rels.push(format!(
        "<Relationship Id=\"{rel_id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/{name}\"/>"
    ));
    let cx = (width * 9525.0).round() as i64;
    let cy = (height * 9525.0).round() as i64;
    let id = ctx.next_image;
    let wrap = attrs.get("wrap").and_then(Value::as_str).unwrap_or("inline");
    let align = attrs.get("align").and_then(Value::as_str).unwrap_or("center");
    let offset_x = attrs.get("offsetX").and_then(Value::as_f64);
    let offset_y = attrs.get("offsetY").and_then(Value::as_f64);
    let rel_h = attrs.get("posH").and_then(Value::as_str).unwrap_or("column");
    let rel_v = attrs.get("posV").and_then(Value::as_str).unwrap_or("paragraph");
    let emu = |name: &str, default: f64| -> i64 {
        (attrs.get(name).and_then(Value::as_f64).unwrap_or(default) * 9525.0).round() as i64
    };
    let (dist_t, dist_b, dist_l, dist_r) = (emu("distT", 0.0), emu("distB", 0.0), emu("distL", 0.0), emu("distR", 0.0));
    let position_h = |side: &str| -> String {
        match offset_x {
            Some(value) => format!(
                "<wp:positionH relativeFrom=\"{rel_h}\"><wp:posOffset>{}</wp:posOffset></wp:positionH>",
                (value * 9525.0).round() as i64
            ),
            None => format!("<wp:positionH relativeFrom=\"{rel_h}\"><wp:align>{side}</wp:align></wp:positionH>"),
        }
    };
    let position_v = || -> String {
        match offset_y {
            Some(value) => format!(
                "<wp:positionV relativeFrom=\"{rel_v}\"><wp:posOffset>{}</wp:posOffset></wp:positionV>",
                (value * 9525.0).round() as i64
            ),
            None => format!("<wp:positionV relativeFrom=\"{rel_v}\"><wp:posOffset>0</wp:posOffset></wp:positionV>"),
        }
    };
    let border_width = attrs.get("borderWidth").and_then(Value::as_f64).unwrap_or(0.0).clamp(0.0, 24.0);
    let border_raw = attrs
        .get("borderColor")
        .and_then(Value::as_str)
        .unwrap_or("#2A1E14")
        .trim()
        .trim_start_matches('#')
        .to_uppercase();
    let border_color = if border_raw.len() == 6 && border_raw.chars().all(|ch| ch.is_ascii_hexdigit()) {
        border_raw
    } else {
        "2A1E14".to_string()
    };
    let border_style = match attrs.get("borderStyle").and_then(Value::as_str).unwrap_or("solid") {
        "dashed" => "dashed",
        "dotted" => "dotted",
        "double" => "double",
        _ => "solid",
    };
    let shadow = attrs.get("shadow").and_then(Value::as_f64).unwrap_or(0.0).clamp(0.0, 2.0);
    let shadow_raw = attrs
        .get("shadowColor")
        .and_then(Value::as_str)
        .unwrap_or("#1F262E")
        .trim()
        .trim_start_matches('#')
        .to_uppercase();
    let shadow_color = if shadow_raw.len() == 6 && shadow_raw.chars().all(|ch| ch.is_ascii_hexdigit()) {
        shadow_raw
    } else {
        "1F262E".to_string()
    };
    let radius = attrs.get("radius").and_then(Value::as_f64).unwrap_or(0.0).clamp(0.0, 64.0);
    let angle = attrs.get("angle").and_then(Value::as_f64).unwrap_or(0.0).clamp(-180.0, 180.0);
    let rotation_attr = if angle.abs() > 0.01 {
        format!(" rot=\"{}\"", (angle * 60_000.0).round() as i64)
    } else {
        String::new()
    };
    let radius_adj = ((radius / width.min(height)) * 100_000.0).round().clamp(0.0, 50_000.0) as i64;
    let geometry = if radius > 0.0 {
        format!("<a:prstGeom prst=\"roundRect\"><a:avLst><a:gd name=\"adj\" fmla=\"val {radius_adj}\"/></a:avLst></a:prstGeom>")
    } else {
        "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>".to_string()
    };
    let opacity = attrs.get("opacity").and_then(Value::as_f64).unwrap_or(100.0).clamp(10.0, 100.0);
    let alt = esc(attrs.get("alt").and_then(Value::as_str).unwrap_or(""));
    let title = esc(attrs.get("title").and_then(Value::as_str).unwrap_or(""));
    let blip = if opacity < 100.0 {
        format!(
            "<a:blip r:embed=\"{rel_id}\"><a:alphaModFix amt=\"{}\"/></a:blip>",
            (opacity * 1000.0).round() as i64
        )
    } else {
        format!("<a:blip r:embed=\"{rel_id}\"/>")
    };
    let line = if border_width > 0.0 {
        let compound = if border_style == "double" { " cmpd=\"dbl\"" } else { "" };
        let dash = match border_style {
            "dashed" => "<a:prstDash val=\"dash\"/>",
            "dotted" => "<a:prstDash val=\"sysDot\"/>",
            _ => "",
        };
        format!(
            "<a:ln w=\"{}\"{compound}><a:solidFill><a:srgbClr val=\"{border_color}\"/></a:solidFill>{dash}</a:ln>",
            (border_width * 12700.0).round() as i64
        )
    } else {
        String::new()
    };
    let effect = if shadow >= 2.0 {
        format!("<a:effectLst><a:outerShdw blurRad=\"152400\" dist=\"50800\" dir=\"5400000\" algn=\"tl\" rotWithShape=\"0\"><a:srgbClr val=\"{shadow_color}\"><a:alpha val=\"36000\"/></a:srgbClr></a:outerShdw></a:effectLst>")
    } else if shadow >= 1.0 {
        format!("<a:effectLst><a:outerShdw blurRad=\"76200\" dist=\"25400\" dir=\"5400000\" algn=\"tl\" rotWithShape=\"0\"><a:srgbClr val=\"{shadow_color}\"><a:alpha val=\"24000\"/></a:srgbClr></a:outerShdw></a:effectLst>")
    } else {
        String::new()
    };
    let graphic = format!(
        "<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic><pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"Picture {id}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>{blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm{rotation_attr}><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm>{geometry}{line}{effect}</pic:spPr></pic:pic></a:graphicData></a:graphic>"
    );
    let drawing = if wrap == "square" && align != "center" {
        let side = if align == "right" { "right" } else { "left" };
        let ph = position_h(side);
        let pv = position_v();
        format!(
            "<wp:anchor distT=\"{dist_t}\" distB=\"{dist_b}\" distL=\"{dist_l}\" distR=\"{dist_r}\" simplePos=\"0\" relativeHeight=\"{id}\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/>{ph}{pv}<wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapSquare wrapText=\"bothSides\"/><wp:docPr id=\"{id}\" name=\"Picture {id}\" descr=\"{alt}\" title=\"{title}\"/>{graphic}</wp:anchor>"
        )
    } else if wrap == "behind" || wrap == "front" {
        let behind = if wrap == "behind" { 1 } else { 0 };
        let layer = if wrap == "behind" { id } else { 500_000 + id };
        let ph = position_h(align);
        let pv = position_v();
        format!(
            "<wp:anchor distT=\"{dist_t}\" distB=\"{dist_b}\" distL=\"{dist_l}\" distR=\"{dist_r}\" simplePos=\"0\" relativeHeight=\"{layer}\" behindDoc=\"{behind}\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/>{ph}{pv}<wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/><wp:docPr id=\"{id}\" name=\"Picture {id}\" descr=\"{alt}\" title=\"{title}\"/>{graphic}</wp:anchor>"
        )
    } else if wrap == "topAndBottom" {
        let ph = position_h("center");
        let pv = position_v();
        format!(
            "<wp:anchor distT=\"{dist_t}\" distB=\"{dist_b}\" distL=\"{dist_l}\" distR=\"{dist_r}\" simplePos=\"0\" relativeHeight=\"{id}\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/>{ph}{pv}<wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapTopAndBottom/><wp:docPr id=\"{id}\" name=\"Picture {id}\" descr=\"{alt}\" title=\"{title}\"/>{graphic}</wp:anchor>"
        )
    } else {
        format!(
            "<wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{id}\" name=\"Picture {id}\" descr=\"{alt}\" title=\"{title}\"/>{graphic}</wp:inline>"
        )
    };
    format!("<w:r><w:drawing>{drawing}</w:drawing></w:r>")
}

fn render_table(node: &Value, ctx: &mut Ctx) -> String {
    let rows = node.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
    let cell_widths = |cell: &Value| -> Vec<f64> {
        cell.get("attrs")
            .and_then(|attrs| attrs.get("colwidth"))
            .and_then(Value::as_array)
            .map(|values| values.iter().filter_map(Value::as_f64).collect())
            .unwrap_or_default()
    };
    // 先按列把宽度算出来：Word 的 tblGrid 只有一份，每条 <w:gridCol> 对应一列。
    // 以前这里一律写 1800，导出的表格四列等宽，原稿的列宽就没了。
    let mut col_tw: Vec<i64> = Vec::new();
    for row in rows {
        let row_cells = row.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
        let mut column = 0usize;
        for cell in row_cells {
            let attrs = cell.get("attrs");
            let colspan = attrs.and_then(|value| value.get("colspan")).and_then(Value::as_u64).unwrap_or(1).max(1) as usize;
            let widths = cell_widths(cell);
            for offset in 0..colspan {
                let px = widths.get(offset).copied().or_else(|| widths.first().copied()).unwrap_or(0.0);
                let tw = if px > 0.0 { (px * 15.0).round() as i64 } else { 1800 };
                if col_tw.len() <= column + offset {
                    col_tw.resize(column + offset + 1, 1800);
                }
                col_tw[column + offset] = col_tw[column + offset].max(tw);
            }
            column += colspan;
        }
    }
    if col_tw.is_empty() {
        col_tw.push(1800);
    }
    let max_cells = col_tw.len();
    let mut grid = String::new();
    for tw in &col_tw {
        grid.push_str(&format!("<w:gridCol w:w=\"{tw}\"/>"));
    }
    let span_tw = |column: usize, colspan: usize| -> i64 {
        (0..colspan).map(|offset| col_tw.get(column + offset).copied().unwrap_or(1800)).sum()
    };
    let mut body = String::new();
    let mut pending: Vec<(usize, usize)> = Vec::new();
    for row in rows {
        let mut cells = String::new();
        let mut column = 0usize;
        let row_cells = row.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
        let mut index = 0usize;
        loop {
            if let Some(pos) = pending.iter().position(|(pending_column, _)| *pending_column == column) {
                cells.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"{}\" w:type=\"dxa\"/><w:vMerge/></w:tcPr><w:p/></w:tc>", span_tw(column, 1)));
                if pending[pos].1 <= 1 {
                    pending.remove(pos);
                } else {
                    pending[pos].1 -= 1;
                }
                column += 1;
                continue;
            }
            if index >= row_cells.len() {
                break;
            }
            let cell = &row_cells[index];
            index += 1;
            let attrs = cell.get("attrs");
            let colspan = attrs.and_then(|value| value.get("colspan")).and_then(Value::as_u64).unwrap_or(1).max(1) as usize;
            let rowspan = attrs.and_then(|value| value.get("rowspan")).and_then(Value::as_u64).unwrap_or(1).max(1) as usize;
            let width = span_tw(column, colspan);
            let mut tcpr = format!("<w:tcW w:w=\"{width}\" w:type=\"dxa\"/>");
            if colspan > 1 {
                tcpr.push_str(&format!("<w:gridSpan w:val=\"{colspan}\"/>"));
            }
            if rowspan > 1 {
                tcpr.push_str("<w:vMerge w:val=\"restart\"/>");
                pending.push((column, rowspan - 1));
            }
            if let Some(shade) = attrs.and_then(|value| value.get("cellShading")).and_then(Value::as_str) {
                let fill = shade.trim().trim_start_matches('#').to_uppercase();
                if !fill.is_empty() {
                    tcpr.push_str(&format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{fill}\"/>"));
                }
            }
            match attrs.and_then(|value| value.get("cellVAlign")).and_then(Value::as_str) {
                Some("middle") | Some("center") => tcpr.push_str("<w:vAlign w:val=\"center\"/>"),
                Some("bottom") => tcpr.push_str("<w:vAlign w:val=\"bottom\"/>"),
                _ => {}
            }
            let content = cell.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]);
            let mut paragraphs = String::new();
            for item in content {
                let kind = item.get("type").and_then(Value::as_str).unwrap_or("paragraph");
                if kind == "paragraph" || kind == "heading" {
                    paragraphs.push_str(&render_paragraph(item, ctx, None, None, 0));
                }
            }
            if paragraphs.is_empty() {
                paragraphs.push_str("<w:p/>");
            }
            cells.push_str(&format!("<w:tc><w:tcPr>{tcpr}</w:tcPr>{paragraphs}</w:tc>"));
            column += colspan;
        }
        body.push_str(&format!("<w:tr>{cells}</w:tr>"));
    }
    format!("<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"999999\"/></w:tblBorders></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{body}</w:tbl>")
}

fn render_list(node: &Value, ctx: &mut Ctx, prefix: &str) -> String {
    ctx.warn("项目列表", "项目符号以文本前缀导出，Word 列表编号不可续编");
    let bullet = node
        .get("attrs")
        .and_then(|value| value.get("bulletChar"))
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .unwrap_or(prefix.trim())
        .to_string();
    let prefix_text = format!("{} ", bullet);
    let prefix: &str = &prefix_text;
    let mut out = String::new();
    for item in node.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]) {
        for (index, child) in item.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]).iter().enumerate() {
            let kind = child.get("type").and_then(Value::as_str).unwrap_or("paragraph");
            if kind == "paragraph" {
                out.push_str(&render_paragraph(child, ctx, None, Some(prefix), 360));
            } else if kind == "bulletList" || kind == "orderedList" {
                out.push_str(&render_block(child, ctx, Some(prefix), 720));
            } else if index == 0 {
                out.push_str(&render_paragraph(child, ctx, None, Some(prefix), 360));
            }
        }
    }
    out
}

fn number_prefix(format: &str, index: usize) -> String {
    let n = index + 1;
    match format {
        "lower-alpha" => format!("{}. ", (b'a' + ((n - 1) % 26) as u8) as char),
        "upper-roman" => {
            let table = [(10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")];
            let mut left = n;
            let mut out = String::new();
            for (value, symbol) in table {
                while left >= value {
                    out.push_str(symbol);
                    left -= value;
                }
            }
            format!("{out}. ")
        }
        "cjk" => {
            let digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
            let text = if n <= 10 {
                if n == 10 { "十".to_string() } else { digits[n].to_string() }
            } else if n < 20 {
                format!("十{}", digits[n - 10])
            } else {
                format!("{}{}", digits[n / 10], if n % 10 == 0 { "十".to_string() } else { format!("十{}", digits[n % 10]) })
            };
            format!("{text}、")
        }
        _ => format!("{n}. "),
    }
}

fn render_ordered_list(node: &Value, ctx: &mut Ctx) -> String {
    ctx.warn("编号列表", "编号以文本前缀导出，Word 列表编号不可续编");
    let format = node
        .get("attrs")
        .and_then(|value| value.get("numFormat"))
        .and_then(Value::as_str)
        .unwrap_or("decimal")
        .to_string();
    let mut out = String::new();
    for (index, item) in node.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]).iter().enumerate() {
        let prefix = number_prefix(&format, index);
        for child in item.get("content").and_then(Value::as_array).map(|items| items.as_slice()).unwrap_or(&[]) {
            let kind = child.get("type").and_then(Value::as_str).unwrap_or("paragraph");
            if kind == "paragraph" {
                out.push_str(&render_paragraph(child, ctx, None, Some(&prefix), 360));
            } else {
                out.push_str(&render_block(child, ctx, Some(&prefix), 720));
            }
        }
    }
    out
}

fn footnotes_xml(notes: &[(u32, String)]) -> String {
    let mut body = String::new();
    for (number, text) in notes {
        let runs = text
            .split('\n')
            .map(esc)
            .collect::<Vec<_>>()
            .join("<w:br/>");
        body.push_str(&format!(
            "<w:footnote w:id=\"{number}\"><w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr><w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space=\"preserve\"> </w:t></w:r><w:r><w:t xml:space=\"preserve\">{runs}</w:t></w:r></w:p></w:footnote>"
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:footnotes xmlns:w=\"{W_NS}\" xmlns:r=\"{R_NS}\"><w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type=\"continuationSeparator\" w:id=\"0\"><w:p><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>{body}</w:footnotes>"
    )
}

fn comments_xml(entries: &[(u32, String)]) -> String {
    let mut body = String::new();
    for (number, text) in entries {
        let mut paragraphs = String::new();
        for (index, line) in text.split('\n').enumerate() {
            let reference = if index == 0 {
                "<w:r><w:rPr><w:rStyle w:val=\"CommentReference\"/></w:rPr><w:annotationRef/></w:r>"
            } else {
                ""
            };
            paragraphs.push_str(&format!(
                "<w:p>{reference}<w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
                esc(line)
            ));
        }
        if paragraphs.is_empty() {
            paragraphs.push_str("<w:p><w:r><w:t>（空批注）</w:t></w:r></w:p>");
        }
        body.push_str(&format!(
            "<w:comment w:id=\"{number}\" w:author=\"Penna\" w:date=\"2026-12-06T00:00:00Z\" w:initials=\"PN\">{paragraphs}</w:comment>"
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:comments xmlns:w=\"{W_NS}\">{body}</w:comments>"
    )
}

fn content_types(
    header1: &bool,
    header2: &bool,
    header3: &bool,
    footer: &bool,
    settings: &bool,
    comments: &bool,
    footnotes: &bool,
    media: &[(String, Vec<u8>)],
) -> String {
    let mut defaults = String::from("<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>");
    let mut has_png = false;
    let mut has_jpeg = false;
    let mut has_gif = false;
    for (name, _) in media {
        if name.ends_with(".png") { has_png = true; }
        if name.ends_with(".jpeg") || name.ends_with(".jpg") { has_jpeg = true; }
        if name.ends_with(".gif") { has_gif = true; }
    }
    if has_png { defaults.push_str("<Default Extension=\"png\" ContentType=\"image/png\"/>"); }
    if has_jpeg { defaults.push_str("<Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/>"); }
    if has_gif { defaults.push_str("<Default Extension=\"gif\" ContentType=\"image/gif\"/>"); }
    let header1 = if *header1 { "<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>" } else { "" };
    let header2 = if *header2 { "<Override PartName=\"/word/header2.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>" } else { "" };
    let header3 = if *header3 { "<Override PartName=\"/word/header3.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>" } else { "" };
    let footer = if *footer { "<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/>" } else { "" };
    let settings = if *settings { "<Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>" } else { "" };
    let comments = if *comments { "<Override PartName=\"/word/comments.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml\"/>" } else { "" };
    let footnotes = if *footnotes { "<Override PartName=\"/word/footnotes.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml\"/>" } else { "" };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">{defaults}<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>{settings}{comments}{footnotes}<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/><Override PartName=\"/docProps/app.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.extended-properties+xml\"/>{header1}{header2}{header3}{footer}</Types>"
    )
}

fn root_rels() -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"{REL_NS}\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/><Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties\" Target=\"docProps/app.xml\"/></Relationships>"
    )
}

fn styles_xml(custom_styles: &[Value]) -> String {
    let base = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles xmlns:w=\"{W_NS}\"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:eastAsia=\"宋体\"/><w:sz w:val=\"24\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before=\"320\" w:after=\"160\"/><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"40\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"heading 2\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before=\"240\" w:after=\"120\"/><w:outlineLvl w:val=\"1\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading3\"><w:name w:val=\"heading 3\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before=\"200\" w:after=\"100\"/><w:outlineLvl w:val=\"2\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"28\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading4\"><w:name w:val=\"heading 4\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"3\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"24\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading5\"><w:name w:val=\"heading 5\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:outlineLvl w:val=\"4\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"22\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading6\"><w:name w:val=\"heading 6\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr><w:outlineLvl w:val=\"5\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"20\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr><w:ind w:left=\"720\"/><w:spacing w:before=\"80\" w:after=\"80\"/></w:pPr><w:rPr><w:i/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"ListParagraph\"><w:name w:val=\"List Paragraph\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"ListParagraph\"/><w:qFormat/><w:pPr><w:ind w:left=\"720\"/></w:pPr></w:style></w:styles>"
    );
    let extra = custom_styles
        .iter()
        .enumerate()
        .map(|(index, style)| custom_style_element(style, index))
        .collect::<String>();
    let footnote_styles = "<w:style w:type=\"paragraph\" w:styleId=\"FootnoteText\"><w:name w:val=\"footnote text\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:sz w:val=\"18\"/></w:rPr></w:style><w:style w:type=\"character\" w:styleId=\"FootnoteReference\"><w:name w:val=\"footnote reference\"/><w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Caption\"><w:name w:val=\"caption\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:jc w:val=\"center\"/><w:spacing w:before=\"120\" w:after=\"160\"/></w:pPr><w:rPr><w:sz w:val=\"21\"/></w:rPr></w:style>";
    base.replace("</w:styles>", &format!("{footnote_styles}{extra}</w:styles>"))
}

fn core_xml(title: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:dcmitype=\"http://purl.org/dc/dcmitype/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"><dc:title>{}</dc:title><dc:creator>小方工作室 Penna</dc:creator><cp:lastModifiedBy>Penna</cp:lastModifiedBy></cp:coreProperties>",
        esc(title)
    )
}

fn app_xml() -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\" xmlns:vt=\"http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes\"><Application>Penna</Application><AppVersion>{}</AppVersion></Properties>",
        env!("CARGO_PKG_VERSION")
    )
}

fn esc(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        // XML 1.0 不允许 0x00-0x1F 里的控制字符（换行/制表除外），否则 Word 会判文件损坏。
        if (ch as u32) < 0x20 && ch != '\t' && ch != '\n' && ch != '\r' {
            continue;
        }
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(label: &str) -> PathBuf {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
        std::env::temp_dir().join(format!("penna-docx-{label}-{stamp}.docx"))
    }

    #[test]
    fn exports_and_imports_basic_docx() {
        let path = temp_path("roundtrip");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "标题" }] },
                { "type": "paragraph", "content": [{ "type": "text", "text": "正文", "marks": [{ "type": "bold" }] }] },
                { "type": "table", "content": [
                    { "type": "tableRow", "content": [
                        { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "A" }] }] },
                        { "type": "tableCell", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "B" }] }] }
                    ] }
                ] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297, "marginTop": 25, "marginRight": 25, "marginBottom": 25, "marginLeft": 25, "header": "页眉", "footer": "第 {page} 页" });
        let result = export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        assert!(result.bytes > 1000);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        assert!(imported.text.contains("标题"));
        assert!(imported.text.contains("正文"));
        assert_eq!(imported.page.as_ref().and_then(|value| value.get("header")).and_then(Value::as_str), Some("页眉"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_real_caption_seq_and_ref_fields() {
        let path = temp_path("caption-fields");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [{ "type": "text", "text": "见" }, { "type": "crossRef", "attrs": { "targetId": "fig-a", "kind": "图", "number": 1 } }] },
                { "type": "captionLine", "attrs": { "id": "fig-a", "kind": "图", "number": 1 }, "content": [{ "type": "text", "text": "演示图" }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        let result = export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        assert!(result.warnings.iter().all(|item| item.kind != "题注"));
        assert!(result.warnings.iter().all(|item| item.kind != "交叉引用"));
        let bytes = std::fs::read(&path).unwrap();
        let mut archive = ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut document_xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        assert!(document_xml.contains("SEQ 图"));
        assert!(document_xml.contains("REF _Ref_Cap_fig_a_1"));
        assert!(document_xml.contains("w:bookmarkStart"));
        assert!(document_xml.contains("w:fldCharType=\"separate\""));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_real_footnotes_and_roundtrips() {
        let path = temp_path("footnotes");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "正文带脚注" },
                    { "type": "footnoteRef", "attrs": { "id": "fn-a", "number": 1 } }
                ] },
                { "type": "footnoteList", "attrs": { "notes": [
                    { "id": "fn-a", "text": "这是真正的脚注文本。" }
                ] } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        let result = export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        assert!(result.bytes > 1000);
        assert!(result.warnings.iter().all(|item| item.kind != "脚注"));
        let bytes = std::fs::read(&path).unwrap();
        let mut archive = ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut footnotes = String::new();
        archive.by_name("word/footnotes.xml").unwrap().read_to_string(&mut footnotes).unwrap();
        assert!(footnotes.contains("w:footnoteReference") || footnotes.contains("footnoteRef"));
        assert!(footnotes.contains("这是真正的脚注文本。"));
        let document_xml = {
            let mut xml = String::new();
            archive.by_name("word/document.xml").unwrap().read_to_string(&mut xml).unwrap();
            xml
        };
        assert!(document_xml.contains("<w:footnoteReference w:id=\"1\""));
        assert!(!document_xml.contains("doc-footnote-list"));
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        assert!(imported.text.contains("正文带脚注"));
        let content = imported.document.get("content").and_then(Value::as_array).unwrap();
        let notes = content.iter().find(|node| node.get("type").and_then(Value::as_str) == Some("footnoteList")).and_then(|node| node.pointer("/attrs/notes")).and_then(Value::as_array).cloned().unwrap_or_default();
        assert!(notes.iter().any(|note| note.get("text").and_then(Value::as_str) == Some("这是真正的脚注文本。")));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_custom_paragraph_styles() {
        let path = temp_path("styles");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "attrs": { "customStyle": {
                    "id": "ps-abstract", "name": "摘要", "base": "body", "fontFamily": "Songti SC, SimSun, serif",
                    "fontSize": 15.0, "color": "#596273", "bold": false, "italic": false,
                    "align": "justify", "lineHeight": 1.7, "before": 0.0, "after": 14.0
                } }, "content": [{ "type": "text", "text": "摘要段" }] },
                { "type": "heading", "attrs": { "level": 2, "customStyle": {
                    "id": "ps-focus", "name": "重点", "base": "h2", "fontFamily": "Heiti SC",
                    "fontSize": 19.0, "color": "#b42318", "bold": true, "italic": false,
                    "align": "left", "lineHeight": 1.5, "before": 12.0, "after": 8.0
                } }, "content": [{ "type": "text", "text": "重点段" }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297, "marginTop": 25, "marginRight": 25, "marginBottom": 25, "marginLeft": 25 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        let mut styles_xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        archive.by_name("word/styles.xml").unwrap().read_to_string(&mut styles_xml).unwrap();
        assert!(document_xml.contains("<w:pStyle w:val=\"PennaStyle1\"/>"));
        assert!(document_xml.contains("<w:pStyle w:val=\"PennaStyle2\"/>"));
        assert!(styles_xml.contains("w:styleId=\"PennaStyle1\""));
        assert!(styles_xml.contains("<w:name w:val=\"摘要\"/>"));
        assert!(styles_xml.contains("w:eastAsia=\"宋体\""));
        assert!(styles_xml.contains("<w:jc w:val=\"both\"/>"));
        assert!(styles_xml.contains("<w:color w:val=\"596273\"/>"));
        assert!(styles_xml.contains("<w:sz w:val=\"30\"/>"));
        assert!(styles_xml.contains("<w:name w:val=\"重点\"/>"));
        assert!(styles_xml.contains("<w:outlineLvl w:val=\"1\"/>"));
        assert!(styles_xml.contains("<w:b/>"));
        assert!(styles_xml.contains("<w:color w:val=\"b42318\"/>"));
        assert!(styles_xml.contains("<w:sz w:val=\"38\"/>"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_header_rules() {
        let path = temp_path("headers");
        let document = json!({ "type": "doc", "content": [
            { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "首页标题" }] },
            { "type": "paragraph", "content": [{ "type": "text", "text": "正文" }] }
        ]});
        let page = json!({
            "widthMm": 210, "heightMm": 297,
            "marginTopMm": 25, "marginRightMm": 25, "marginBottomMm": 25, "marginLeftMm": 25,
            "header": "默认页眉", "footer": "第 {page} 页",
            "headerFirst": true, "firstHeader": "首页页眉",
            "evenOdd": true, "evenHeader": "偶数页页眉"
        });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        assert!(document_xml.contains("<w:titlePg/>"));
        assert!(document_xml.contains("w:type=\"first\""));
        assert!(document_xml.contains("w:type=\"even\""));
        let mut settings_xml = String::new();
        archive.by_name("word/settings.xml").unwrap().read_to_string(&mut settings_xml).unwrap();
        assert!(settings_xml.contains("<w:evenAndOddHeaders/>"));
        let mut h2 = String::new();
        archive.by_name("word/header2.xml").unwrap().read_to_string(&mut h2).unwrap();
        assert!(h2.contains("首页页眉"));
        let mut h3 = String::new();
        archive.by_name("word/header3.xml").unwrap().read_to_string(&mut h3).unwrap();
        assert!(h3.contains("偶数页页眉"));
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let page = imported.page.unwrap();
        assert_eq!(page["headerFirst"], json!(true));
        assert_eq!(page["header"], json!("默认页眉"));
        assert_eq!(page["firstHeader"].as_str(), Some("首页页眉"));
        assert_eq!(page["evenOdd"], json!(true));
        assert_eq!(page["evenHeader"].as_str(), Some("偶数页页眉"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_format_revision() {
        let path = temp_path("rprchange");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [{ "type": "text", "text": "改过格式的文字", "marks": [
                    { "type": "bold" },
                    { "type": "textStyle", "attrs": { "color": "#b42318", "fontSize": "22pt" } },
                    { "type": "revisionFormat", "attrs": {
                        "id": "r1", "author": "测试作者", "date": "2026-12-04T10:00:00.000+08:00",
                        "old": { "bold": false, "color": "#222733", "fontFamily": "SimSun", "fontSize": "16pt" }
                    } }
                ] }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        assert!(document_xml.contains("<w:rPrChange"));
        assert!(document_xml.contains("<w:sz w:val=\"32\"/>"));
        assert!(document_xml.contains("<w:color w:val=\"222733\"/>"));
        assert!(document_xml.contains("w:author=\"测试作者\""));
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let text_node = imported.document["content"][0]["content"][0].clone();
        let marks = text_node["marks"].as_array().unwrap();
        let fmt = marks.iter().find(|m| m["type"].as_str() == Some("revisionFormat")).unwrap();
        assert_eq!(fmt["attrs"]["old"]["fontSize"].as_str(), Some("16pt"));
        assert_eq!(fmt["attrs"]["old"]["color"].as_str(), Some("#222733"));
        assert_eq!(fmt["attrs"]["author"].as_str(), Some("测试作者"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_paragraph_mark_revision() {
        let path = temp_path("pmark");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "attrs": { "revIns": { "id": "p1", "author": "测试作者", "date": "2026-12-04T10:00:00.000+08:00" } }, "content": [{ "type": "text", "text": "新插入段落" }] },
                { "type": "paragraph", "attrs": { "revDel": { "id": "p2", "author": "测试作者", "date": "2026-12-04T10:01:00.000+08:00" } }, "content": [{ "type": "text", "text": "待删除段落" }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        assert!(document_xml.contains("<w:pPr><w:rPr><w:ins "));
        assert!(document_xml.contains("<w:pPr><w:rPr><w:del "));
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let first = &imported.document["content"][0];
        let second = &imported.document["content"][1];
        assert_eq!(first["attrs"]["revIns"]["id"].as_str(), Some("p1"));
        assert_eq!(second["attrs"]["revDel"]["id"].as_str(), Some("p2"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_builtin_styles_and_sections() {
        let path = temp_path("styles-sections");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "attrs": { "styleId": "Quote" }, "content": [{ "type": "text", "text": "引用段" }] },
                { "type": "paragraph", "attrs": { "styleId": "ListParagraph" }, "content": [{ "type": "text", "text": "列表段" }] },
                { "type": "paragraph", "attrs": { "sectionBreak": { "type": "continuous", "pgNumStart": 3 } }, "content": [{ "type": "text", "text": "分节段" }] },
                { "type": "paragraph", "content": [{ "type": "text", "text": "末段" }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        let mut styles = String::new();
        archive.by_name("word/document.xml").unwrap().read_to_string(&mut document_xml).unwrap();
        archive.by_name("word/styles.xml").unwrap().read_to_string(&mut styles).unwrap();
        assert!(document_xml.contains("<w:pStyle w:val=\"Quote\"/>"));
        assert!(document_xml.contains("<w:pStyle w:val=\"ListParagraph\"/>"));
        assert!(document_xml.contains("<w:type w:val=\"continuous\"/>"));
        assert!(document_xml.contains("<w:pgNumType w:start=\"3\"/>"));
        assert!(styles.contains("w:styleId=\"Quote\""));
        assert!(styles.contains("w:styleId=\"ListParagraph\""));
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(imported.document["content"][0]["attrs"]["styleId"].as_str(), Some("Quote"));
        assert_eq!(imported.document["content"][1]["attrs"]["styleId"].as_str(), Some("ListParagraph"));
        assert_eq!(imported.document["content"][2]["attrs"]["sectionBreak"]["type"].as_str(), Some("continuous"));
        assert_eq!(imported.document["content"][2]["attrs"]["sectionBreak"]["pgNumStart"].as_u64(), Some(3));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_toc_field_and_update_settings() {
        let path = temp_path("toc-field");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "第一章" }] },
                { "type": "toc" },
                { "type": "paragraph", "content": [{ "type": "text", "text": "正文" }] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("w:fldSimple"));
        assert!(document_xml.contains("TOC \\o &quot;1-3&quot;"));
        let mut settings_xml = String::new();
        archive
            .by_name("word/settings.xml")
            .unwrap()
            .read_to_string(&mut settings_xml)
            .unwrap();
        assert!(settings_xml.contains("<w:updateFields w:val=\"true\"/>"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_anchor_for_wrapped_image() {
        let path = temp_path("float-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "下图四周环绕：" }
                ] },
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 160,
                    "height": 120,
                    "wrap": "square",
                    "align": "left"
                } },
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "正文应该绕在图片右侧。" }
                ] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<wp:anchor"));
        assert!(document_xml.contains("<wp:wrapSquare wrapText=\"bothSides\"/>"));
        assert!(document_xml.contains("<wp:align>left</wp:align>"));
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"wrap\":\"square\""), "导入后应保留四周环绕：{imported_json}");
        assert!(imported_json.contains("\"align\":\"left\""), "导入后应保留左浮动：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_top_and_bottom_wrap() {
        let path = temp_path("top-bottom-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "图片应独占一行：" }
                ] },
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 160,
                    "height": 120,
                    "wrap": "topAndBottom"
                } },
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "正文从图片下方继续。" }
                ] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<wp:anchor"));
        assert!(document_xml.contains("<wp:wrapTopAndBottom/>"));
        assert!(document_xml.contains("<wp:align>center</wp:align>"));
        assert!(!document_xml.contains("<wp:wrapSquare"));
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"wrap\":\"topAndBottom\""), "导入后应保留上下型：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_image_shadow_color() {
        let path = temp_path("shadow-color-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 160,
                    "height": 120,
                    "shadow": 2,
                    "shadowColor": "#b03a2e"
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:srgbClr val=\"B03A2E\"><a:alpha val=\"36000\"/>"), "阴影颜色应写 B03A2E：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"shadowColor\":\"#B03A2E\""), "导入后应保留阴影颜色：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_image_border_style() {
        let path = temp_path("border-style-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 200,
                    "height": 120,
                    "borderWidth": 3,
                    "borderColor": "#1F4E79",
                    "borderStyle": "dashed"
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:ln w=\"38100\"><a:solidFill><a:srgbClr val=\"1F4E79\"/></a:solidFill><a:prstDash val=\"dash\"/></a:ln>"), "虚线边框应写 prstDash：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"borderStyle\":\"dashed\""), "导入后应保留虚线：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_image_angle() {
        let path = temp_path("angle-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 200,
                    "height": 100,
                    "angle": 15
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:xfrm rot=\"900000\">"), "15° 应写 rot=900000：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"angle\":15.0"), "导入后应保留 15°：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_image_radius() {
        let path = temp_path("rounded-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 200,
                    "height": 100,
                    "radius": 12
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:prstGeom prst=\"roundRect\">"), "圆角应写 roundRect：{document_xml}");
        assert!(document_xml.contains("<a:gd name=\"adj\" fmla=\"val 12000\"/>"), "12px 圆角应写 adj=12000：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"radius\":12.0"), "导入后应还原圆角：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_and_imports_image_alt_text() {
        let path = temp_path("alt-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 120,
                    "height": 90,
                    "alt": "流程 & 示意 <A>",
                    "title": "图 1"
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(
            document_xml.contains("descr=\"流程 &amp; 示意 &lt;A&gt;\""),
            "替代文字应按 XML 转义写入 docPr：{document_xml}"
        );
        assert!(document_xml.contains("title=\"图 1\""));
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"alt\":\"流程 & 示意 <A>\""), "导入后应保留替代文字：{imported_json}");
        assert!(imported_json.contains("\"title\":\"图 1\""), "导入后应保留图片标题：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_image_border() {
        let path = temp_path("bordered-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 120,
                    "height": 90,
                    "borderWidth": 3
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:ln w=\"38100\">"), "3pt 边框应写 38100 EMU：{document_xml}");
        assert!(document_xml.contains("<a:srgbClr val=\"2A1E14\"/>"));
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"borderWidth\":3.0"), "导入后应保留 3pt 边框：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_image_border_color_and_shadow() {
        let path = temp_path("colored-shadow-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 160,
                    "height": 120,
                    "borderWidth": 2,
                    "borderColor": "#1f4e79",
                    "shadow": 2
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:ln w=\"25400\">"), "2pt 边框应写 25400 EMU：{document_xml}");
        assert!(document_xml.contains("<a:srgbClr val=\"1F4E79\"/>"), "边框颜色应写 1F4E79：{document_xml}");
        assert!(document_xml.contains("<a:outerShdw blurRad=\"152400\""), "重阴影应写 outerShdw：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"borderColor\":\"#1F4E79\""), "导入后应保留边框颜色：{imported_json}");
        assert!(imported_json.contains("\"shadow\":2.0"), "导入后应保留重阴影：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_image_opacity() {
        let path = temp_path("opacity-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 120,
                    "height": 90,
                    "opacity": 45
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<a:alphaModFix amt=\"45000\"/>"), "45% 不透明度应写 45000：{document_xml}");
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"opacity\":45.0"), "导入后应保留 45% 不透明度：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_floating_layer_wrap() {
        let path = temp_path("layer-image");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "正文压住底图：" }
                ] },
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 180,
                    "height": 120,
                    "wrap": "behind"
                } },
                { "type": "image", "attrs": {
                    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
                    "width": 180,
                    "height": 120,
                    "wrap": "front"
                } }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        export_docx(path.to_string_lossy().as_ref(), &document, &page).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("behindDoc=\"1\""), "衬于文字下方应写 behindDoc=1：{document_xml}");
        assert!(document_xml.contains("behindDoc=\"0\""), "浮于文字上方应写 behindDoc=0：{document_xml}");
        assert!(document_xml.matches("<wp:wrapNone/>").count() >= 2);
        assert!(!document_xml.contains("<wp:wrapSquare"));
        drop(archive);
        let imported = import_docx(path.to_string_lossy().as_ref()).unwrap();
        let imported_json = imported.document.to_string();
        assert!(imported_json.contains("\"wrap\":\"behind\""), "导入后应保留衬于文字下方：{imported_json}");
        assert!(imported_json.contains("\"wrap\":\"front\""), "导入后应保留浮于文字上方：{imported_json}");
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn exports_word_comments() {
        let path = temp_path("comments");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "前文 " },
                    { "type": "text", "text": "被批注的句子", "marks": [{ "type": "comment", "attrs": { "commentId": "c1", "resolved": false } }] },
                    { "type": "text", "text": " 后文" }
                ] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        let comments = json!({ "threads": [
            { "id": "c1", "quote": "被批注的句子", "body": "这里要再确认一下", "resolved": false, "createdAt": 1, "replies": [
                { "id": "r1", "body": "已确认", "createdAt": 2 }
            ] }
        ] });
        export_native_docx(path.to_string_lossy().as_ref(), &document, &page, Some(&comments)).unwrap();
        let archive_file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(archive_file).unwrap();
        let mut document_xml = String::new();
        archive
            .by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document_xml)
            .unwrap();
        assert!(document_xml.contains("<w:commentRangeStart w:id=\"1\"/>"));
        assert!(document_xml.contains("<w:commentRangeEnd w:id=\"1\"/>"));
        assert!(document_xml.contains("<w:commentReference w:id=\"1\"/>"));
        let mut comments_xml = String::new();
        archive
            .by_name("word/comments.xml")
            .unwrap()
            .read_to_string(&mut comments_xml)
            .unwrap();
        assert!(comments_xml.contains("这里要再确认一下"));
        assert!(comments_xml.contains("回复：已确认"));
        let mut content_types = String::new();
        archive
            .by_name("[Content_Types].xml")
            .unwrap()
            .read_to_string(&mut content_types)
            .unwrap();
        assert!(content_types.contains("/word/comments.xml"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn imports_word_comments_from_plain_docx() {
        let path = temp_path("comments-import");
        let document = json!({
            "type": "doc",
            "content": [
                { "type": "paragraph", "content": [
                    { "type": "text", "text": "前文 " },
                    { "type": "text", "text": "被批注的句子", "marks": [{ "type": "comment", "attrs": { "commentId": "c1", "resolved": false } }] },
                    { "type": "text", "text": " 后文" }
                ] }
            ]
        });
        let page = json!({ "widthMm": 210, "heightMm": 297 });
        let comments = json!({ "threads": [
            { "id": "c1", "quote": "被批注的句子", "body": "这里要再确认一下", "resolved": false, "createdAt": 1, "replies": [] }
        ] });
        export_native_docx(path.to_string_lossy().as_ref(), &document, &page, Some(&comments)).unwrap();

        let plain = temp_path("comments-import-plain");
        {
            let mut source = ZipArchive::new(File::open(&path).unwrap()).unwrap();
            let mut target = ZipWriter::new(File::create(&plain).unwrap());
            let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            for index in 0..source.len() {
                let mut entry = source.by_index(index).unwrap();
                if entry.name() == "word/penna.xml" {
                    continue;
                }
                let name = entry.name().to_string();
                let mut bytes = Vec::new();
                entry.read_to_end(&mut bytes).unwrap();
                target.start_file(name, options).unwrap();
                target.write_all(&bytes).unwrap();
            }
            target.finish().unwrap();
        }

        let imported = import_docx(plain.to_string_lossy().as_ref()).unwrap();
        let threads = imported.comments.unwrap();
        let threads = threads.get("threads").and_then(Value::as_array).unwrap();
        assert_eq!(threads.len(), 1);
        assert_eq!(threads[0]["quote"].as_str(), Some("被批注的句子"));
        assert!(threads[0]["body"].as_str().unwrap().contains("这里要再确认一下"));
        assert!(imported.warnings.iter().all(|item| item.kind != "批注"));
        let marked = imported.document["content"][0]["content"]
            .as_array()
            .unwrap()
            .iter()
            .any(|node| {
                node.get("marks")
                    .and_then(Value::as_array)
                    .map(|marks| marks.iter().any(|mark| mark.get("type").and_then(Value::as_str) == Some("comment")))
                    .unwrap_or(false)
            });
        assert!(marked, "导入后应在正文中留下 comment 标记");
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(plain);
    }

    #[test]
    fn reports_unsupported_content() {
        let warnings = scan_degradations("<w:document><mc:AlternateContent/><w:txbxContent/></w:document>");
        assert_eq!(warnings.len(), 2);
        assert_eq!(warnings[0].count, 1);
    }
}
