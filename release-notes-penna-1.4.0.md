# Penna 1.4.0 发布说明

> 小方工作室 · Papyra 办公套件之三 · 2026-11-29

1.4.0 把页脚页码从手写数字升级为标准 OOXML 真实域，并把目录从静态块做成可随大纲与分页刷新的真实动作；导出 `.docx` 后由 Word 自动重算页码与总页数，重开后规则与目录结构保留。

## 页脚真实 PAGE / NUMPAGES 域

- **三种模式**：页面设置面板分段切换——「第 X 页 / 共 Y 页」「仅页码」「关闭」；可随时关闭，模式切换后导出结果正确。
- **落盘为域，不是静态数字**：`.docx` 页脚部件写入标准五段式域（`fldChar begin` / `instrText " PAGE "`（或 `" NUMPAGES "`）/ `fldChar separate` / 缓存结果 / `fldChar end`），编辑器内按当前页 / 总页数显示预演值，但不把预演数字固化成静态文本；Word 打开后由 Word 自行重算。
- **导入回读**：按页脚部件是否含 NUMPAGES / PAGE 域回判模式，再导入页脚模板还原；关闭模式不写 footer 部件与 `footerReference`。

## 目录更新做成真实动作

- **更新目录**：标题增 / 删 / 改后，点击引用页签「更新目录」按当前大纲与分页重新生成条目文本、层级与页码；面板提示「目录页码已更新 · N 个标题」。
- **空态禁用**：无标题时「插入目录 / 更新目录」按钮置灰，点击不产生条目。

## MCP

- `penna_info` 页眉摘要增加 `footer` / `footerMode`（`both` / `page` / `none`）。
- 顶层增加 `tocItems` 目录条目数。

## 验收

- `npm run build` PASS：185 modules，CSS 68.39 kB（gzip 13.60 kB），JS index 646.88 kB（gzip 205.41 kB），`tsc` 0 错误。
- `scripts/e2e-1.4.mjs`：33 PASS / 0 FAIL（两种页脚模式导出解压校验 `fldChar` begin / separate / end 与 `instrText` PAGE / NUMPAGES；关闭模式无 footer 部件；导入回读 `footerMode` 与模板；目录插入、改标题后更新条目文本 / 页码 / 条目数反馈；无标题按钮禁用）。
- 原生 Word COM 重开：both 页脚域 2 个（`PAGE | NUMPAGES`），文本「第 1 页 / 共 8 页」；纯页码页脚域 1 个（`PAGE`），文本「1」。
- 回归：`e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0（37）/ e2e-1.2（25）/ e2e-1.3（34）/ e2e-image-transform（13）/ mcp-smoke` 全 0 FAIL。
- 截图：`review-1.4/` 下 1600×1000 与 900×760 各一套（页脚两种模式、目录更新前后）。

## 文件

- `Penna.exe`：Windows x64 发布件
- `Penna_1.4.0_x64-setup.exe`：NSIS 安装包
- `Penna-1.4.0-portable-win64.zip`：便携包（exe + LICENSE + 校验清单 + 本说明）

未签名。Windows SmartScreen 首次运行可能提示。
