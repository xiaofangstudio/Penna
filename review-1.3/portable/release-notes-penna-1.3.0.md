# Penna 1.3.0 发布说明

> 小方工作室 · Papyra 办公套件之三 · 2026-11-29

1.3.0 新增左侧文档导航窗格（标题大纲树）与真实生效的页眉 / 页脚规则，大纲随正文实时刷新，页眉规则写进 `.docx` 的 `sectPr` 与 `settings.xml`，重开后保留。

## 导航窗格

- **标题大纲树**：从正文 Heading 1–6 实时抽取层级树，层级缩进正确；支持单节点展开 / 折叠、全部展开 / 全部折叠。
- **点击定位**：点击条目滚动到对应标题并高亮“当前章节”；滚动时按视口位置自动反选当前章节。
- **实时刷新**：新增 / 删除 / 改级 / 改文字标题后，1.5 秒内同步到树里；无标题时显示空状态引导文案，展开 / 折叠按钮置灰。
- **可收起**：窗格关闭后编辑器宽度自适应，不出现横向溢出；长标题单行省略，悬停 tooltip 显示全文。

## 页眉 / 页脚规则

- **默认页眉 / 页脚**：页面设置面板保留默认页眉、页脚输入与页码模板。
- **首页不同**：勾选后首页可单独设置页眉；导出 `.docx` 写入 `sectPr` 的 `<w:titlePg/>` 与 `headerReference type="first"`（`word/header2.xml`）。
- **奇偶页不同**：勾选后偶数页可单独设置页眉；规则写入 `word/settings.xml` 的 `<w:evenAndOddHeaders/>` 与 `headerReference type="even"`（`word/header3.xml`）；默认页眉为 `word/header1.xml`。
- 未启用规则时对应输入框禁用（不隐藏）；规则与文本随自有导入路径回读，`.docx` 重开后页眉内容与规则都在。

## MCP

- 新增 `penna_outline` 工具，读取落盘文档的标题树（序号 / 层级 / 文本）。
- `penna_info` 返回页眉规则与文本摘要（`header / headerFirst / firstHeader / evenOdd / evenHeader`）。
- 当前章节高亮是纯交互态（只反映视口位置，不落盘），MCP 不暴露该字段。

## 验收

- `npm run build` PASS：185 modules，CSS 68.33 kB（gzip 13.58 kB），JS index 646.31 kB（gzip 205.17 kB），`tsc` 0 错误。
- `scripts/e2e-1.3.mjs`：34 PASS / 0 FAIL（大纲数量与层级、折叠 / 展开可见节点、定位滚动与 current 高亮、编辑 1.5s 内出树、空状态、页眉导出解压校验 `header*.xml` 与 `sectPr`、导入回读规则与文本）。
- 回归：`e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0 / e2e-1.2 / e2e-image-transform / mcp-smoke` 全 0 FAIL。
- 截图：`review-1.3/` 下 1600×1000 与 900×760 各一套（展开态含 current 高亮、收起态、空状态、页眉面板勾选态与禁用态）。

## 文件

- `Penna.exe`：Windows x64 发布件
- `Penna_1.3.0_x64-setup.exe`：NSIS 安装包
- `Penna-1.3.0-portable-win64.zip`：便携包（exe + LICENSE + 校验清单 + 本说明）

未签名。Windows SmartScreen 首次运行可能提示。
