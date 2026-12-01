# Penna 1.5.0 发布说明

> 小方工作室 · Papyra 办公套件之三 · 2026-11-30

1.5.0 落地真修订模式：开启修订后，新增文字记为插入修订、删除文字保留为删除修订，每条修订带作者与时间戳；支持接受 / 拒绝单条与全部，修订列表可逐条跳转；导出 `.docx` 写标准 `w:ins` / `w:del`，再导入可恢复痕迹，Word 原生回读修订计数、类型、作者与日期。

## 修订模式（真修订，不是画红字）

- **插入 / 删除可追踪**：开启修订后，直接键入的字符记为插入修订（下划线），退格 / Delete 删除的内容保留为删除修订（删除线）而不是消失，粘贴按插入处理；每条修订记录作者与时间戳（精确到分钟，同秒内多条给稳定 id）。
- **接受 / 拒绝**：支持接受当前 / 拒绝当前与接受全部 / 拒绝全部；接受删除即真正移除，拒绝删除即恢复原文，接受插入转为正文，拒绝插入即移除；全套操作可撤销，一次操作一条历史。
- **修订列表**：列出每条修订的类型、作者、时间与摘要文本，点击跳转到该处并选中高亮；列表与正文修订数量实时一致。
- **关闭修订**：关闭后回到正常编辑，不再产生新修订；已存在的修订仍可见、仍可接受 / 拒绝。
- **作者与时间**：设置中可指定作者名，默认取系统用户名；导出时写入修订属性。

## 标准 docx 落盘

- 导出 `word/document.xml`：插入用 `w:ins`（内含 `w:r`），删除用 `w:del`（内含 `w:delText`），属性含 `w:id`、`w:author`、`w:date`（ISO8601 带毫秒 / 时区）。
- 导入从 `w:ins` / `w:del` 恢复修订标记、作者与时间，重开文档修订仍在、仍可接受 / 拒绝。
- Word 原生回读：`Document.Revisions.Count`、逐条 `Type`（wdRevisionInsert=1 / wdRevisionDelete=2）、`Author`、`Date`；`AcceptAll` 后正文等于全部接受的期望值。

## MCP

- `penna_info` 增加修订摘要 `revisions`（`insertions` / `deletions` / `authors` / `total`）。
- 新增只读工具 `penna_revisions_list`：列出 `id` / `type` / `author` / `date` / `text` 摘要。
- 当前修订开关高亮、面板展开等纯交互态不写入文档、不随 `.docx` 落盘，因此不暴露给 MCP。

## 验收

- `npm run build` PASS：187 modules，CSS 69.44 kB（gzip 13.82 kB），JS index 657.01 kB（gzip 208.36 kB），`tsc` 0 错误。
- `cargo test`：13 passed / 0 failed。
- `scripts/e2e-1.5.mjs`：57 PASS / 0 FAIL，覆盖开修订→插入两段→删除两段→列表条数与类型→逐条跳转→接受当前→拒绝当前→接受全部→拒绝全部（各断文本结果）→真实键盘键入合并为 1 条插入修订→退格产生 1 条删除修订且原文仍在→关闭修订后键盘键入不新增修订→导出解压读 `w:ins` / `w:del` 的 id / author / date→再导入恢复修订→Word COM 修订计数 / 类型 / 作者 / 日期→AcceptAll 后正文比对→四处 exe FileVersion 与哈希断言。
- 回归：`e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0 / e2e-1.2 / e2e-1.3 / e2e-1.4 / e2e-image-transform / mcp-smoke` 全 0 FAIL。
- 截图：`review-1.5/` 下 1600×1000 与 900×760 各一套（修订开启态、修订列表面板、接受 / 拒绝后状态、关闭修订正常编辑）。

## 文件

- `Penna.exe`：Windows x64 发布件
- `Penna_1.5.0_x64-setup.exe`：NSIS 安装包
- `Penna-1.5.0-portable-win64.zip`：便携包（exe + LICENSE + 校验清单 + 本说明）

未签名。Windows SmartScreen 首次运行可能提示。
