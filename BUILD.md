# Penna 构建与验收

> Papyra 办公套件之三 · 文字处理 · 版本 `1.5.0`（真修订模式：插入/删除可追踪 + 接受/拒绝 + 修订列表跳转 + 标准 `w:ins`/`w:del` 落盘回读）· 2026-11-30

## 一 环境

| 项 | 版本 / 路径 |
| --- | --- |
| Windows | 10/11 x64，WebView2 Runtime |
| Node.js | 22.x（本机 22.23.2） |
| Rust | stable-x86_64-pc-windows-msvc |
| Tauri | 2.x，NSIS 打包 |
| 工程根 | `D:\20533\deskbox\fangwork\Papyra\Penna` |

````powershell
Set-Location 'D:\20533\deskbox\fangwork\Papyra\Penna'
npm install
````

## 二 常用命令

````powershell
# 开发：Vite 1422 + Tauri 窗口
npm run tauri dev

# 只跑前端
npm run dev            # http://127.0.0.1:1422

# 类型检查 / Web 构建
npx tsc --noEmit
npm run build

# Rust 单测
Set-Location src-tauri; cargo test; Set-Location ..

# 发布：release exe + NSIS
npm run tauri build

# 应用图标（改动 assets/penna-icon.svg 后）
npm run icons

# M0 端到端（需要已启动的窗口 + CDP）
node scripts/e2e-m0.mjs

# M3 docx 导入导出端到端
node scripts/m3-e2e.mjs

# 1.4.0 页脚真实域 + 目录更新端到端（CDP 9462）
node scripts/e2e-1.4.mjs

# MCP stdio
node scripts/mcp-smoke.mjs
````

## 三 发布与 CDP 验收

````powershell
# 1. 构建
npm run tauri build

# 2. 用隔离 WebView 数据目录启动 release，并开 CDP 9462（9445–9450 被 Soroban 占用）
$env:WEBVIEW2_USER_DATA_FOLDER='D:\20533\deskbox\fangwork\Papyra\Penna\review-1.4\webview-release'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9462'
Start-Process 'D:\20533\deskbox\fangwork\Papyra\Penna\src-tauri\target\release\penna.exe' `
  -WorkingDirectory 'D:\20533\deskbox\fangwork\Papyra\Penna'

# 3. 对着 release 跑
$env:PENNA_CDP='9462'
$env:PENNA_REVIEW_DIR='D:\20533\deskbox\fangwork\Papyra\Penna\review-1.4'
$env:PENNA_E2E_LOG='m0-e2e-release.txt'
node scripts\e2e-m0.mjs

# 4. release MCP
$env:PENNA_EXE='...\src-tauri\target\release\penna.exe'
$env:PENNA_REVIEW_DIR='...\review-1.4'
$env:PENNA_SAMPLE='...\review-0.5.0\regression\M1-E2E.penna'
node scripts\mcp-smoke.mjs
````

headless Edge 用 CDP `9463`，数据目录写 `review-1.4\edge-headless`，避免和日常 Penna 数据混在一起。

## 四 结构

| 路径 | 职责 |
| --- | --- |
| `src/App.tsx` | 启动 / 欢迎 / 编辑器三态，打开保存、自动保存、离开确认、`window.__penna` 测试接缝 |
| `src/components/Splash.tsx` | 820ms 启动页 |
| `src/components/Welcome.tsx` | 左栏文案 + 最近文档卡片墙 |
| `src/components/DocEditor.tsx` | Tiptap、A4 纸张层、页眉页脚、工具栏、状态栏 |
| `src/editor/PageGaps.ts` | 分页 node decoration |
| `src/editor/paginate.ts` | 屏外克隆测量、断点计算、派发 decoration |
| `src/lib/model.ts` | A4 常量、字数统计、最近文档 |
| `src/lib/tauri.ts` | `load_package / save_package / pickOpenPath / pickSavePath` |
| `src-tauri/src/lib.rs` | `.penna` 读写、原子替换、正文抽取 |
| `src-tauri/src/mcp.rs` | `--mcp` stdio 服务，4 个只读工具 |
| `tools/shot.ps1` | 虚拟桌面启动 + `PrintWindow` 截图，截完立即关闭桌面 |

## 五 A4 与分页口径

- 96dpi 像素：纸 **794×1123**，左右边距 **94**，上下边距 **76**，版心 **606×971**，页间距 **36**，页距 **1159**。
- 分页不改文档：`PageGaps` 给每页首块加 `padding-top: 36px`，`document.json` 里没有分页节点。
- `paginate()` 克隆 `.penna-prose` 到屏外，先去掉旧 `.page-gap` 与 padding，再按顶层块 `getBoundingClientRect()` 累加高度算断点。
- 测量以“内容顶 + 971px”为界；遇到超长单块时整块下移，块内不拆行（M0 已知边界）。

## 六 数据与保存

- `.penna` 是目录包：`document.json`、`page.json`、`comments.json`、`media/`、`snapshots/`。
- 路径必须绝对；无 `.penna` 后缀自动补齐；同名普通文件拒绝覆盖。
- document/page 写入顺序：写 `.penna-tmp` → 备份 `.penna-bak` → 替换正式文件。
- 保存后 1.4 秒防抖自动写盘 + 30 秒兜底；新文档无路径时弹原生保存框。
- 标题取目录名；目录改名后标题随之变化（文档元数据字段留到 M1）。

## 七 M0 验收基线（0.1.0）

### 7.1 自动化

`review-0.1.0/m0-e2e-release.txt`：

- 欢迎页 / 新建 / 8 页排版 / 页边界 / 样式菜单 / 保存 / 最近 / 重开 / 900 布局 / 自动保存 / 撤销后回写 / 离开确认全部通过。
- 70 段正文样张（含标题与引言共 74 块）**4,782 字 / 5,631 字符 / 8 页**，首行距页顶 **76px**，页眉页脚各 8 份。
- `.penna` 保存后 `document.json` **26,793 B**，重开后页数与字数一致。
- 最小窗口 900×620：工具条 325–575px，纸张 794，无横向溢出。

`review-0.1.0/mcp-test.txt` / `mcp-release-run.txt`：4 工具、截断、相对路径拒绝、未知工具全通过。

`review-0.1.0/rust-test.txt`：4 个单测通过（往返、补后缀、拒相对路径、拒普通文件）。

### 7.2 构建

- Web：150 modules，`index-CfTZ87x4.js` 477.40 kB，`index-nD5_A3tD.css` 21.92 kB。
- release：`penna.exe` 3,813,888 B；NSIS `Penna_0.1.0_x64-setup.exe` 1,326,135 B（1.26 MiB）。
- SHA-256：
  - exe `94C9A5694622216B180BC82ABB99E312C9247D151DB518231E249C8DF97F18A2`
  - setup `934D727CC8CF7D1D54EA98878721A9295BF21A30644248AF0DC4B9CE025DABA0`

### 7.3 截图

正式截图在 `review-0.1.0`：

| 文件 | 内容 |
| --- | --- |
| `000-splash.png` | 启动页 |
| `001-welcome.png` | 欢迎页空态 |
| `002-new-document.png` | 新建空白 A4 |
| `003-paginated.png` | 8 页样张首屏 |
| `004-page-boundary.png` | 页脚与下一页页眉交界 |
| `005-style-menu.png` | 段落样式菜单 |
| `006-recent.png` | 最近文档 |
| `007-reopen.png` | 保存后重开 |
| `008-editor-900.png` | 900×620 编辑器 |
| `009-welcome-900.png` | 900×620 欢迎页 |
| `010-leave-modal.png` | 未保存离开确认 |
| `011-native-welcome.png` | 虚拟桌面里的原生窗口 |

## 八 M1 验收（0.2.0）

### 8.1 自动化

`scripts/e2e-m1.mjs` 在 dev 窗口跑通：9 项样式菜单 → 字色 / 高亮 → H4 → 图片文件读入 → 2×2 表格 → 下方插行 → 保存重开 → 900 布局。

- 基准长文 3 页：H4 / H5、引用、代码块、无序列表、表格、链接、高亮均渲染。
- 朱红字 `#c92a2a` 写进 `textStyle`；样式菜单 9 项，段落改 H4 后 `h4×2`。
- 520×300 PNG 读入，节点 `width=520 / height=300`，渲染 520px，版心 606px。
- 插入 2×2 带标题行，表内菜单 8 项；下方插行后 3 行，输入保留。
- `document.json` 36,138 B，2 表 / 1 图 / 字色 / 高亮 / 链接 / 上下标 / 删除线全在；重开 3 页。
- M0 全流程在 0.2.0 代码上重跑通过，8 页样张 / 自动保存 / 撤销 / 900 / 离开确认无回退。
- 900 宽：格式条 scrollWidth = clientWidth = 900，最右图片按钮 826px，纸张 794px。

release 复跑：`review-0.2.0/release-m1-e2e.log`、`release-m0-e2e.log`、`mcp-test.txt`；截图 `release/100`–`108`。900 弹层：表格 595–797 / 95–315，样式菜单 447–673 / 50–450，均在 900×620 内。

### 8.2 构建

Web：168 modules，主 JS 563.74 kB、CSS 27.39 kB；Tauri release 3m 56s，exe 3,842,560 B，NSIS 1.29 MiB（1,354,405 B）。

### 8.3 dev 窗口的稳妥启动

`npm run tauri dev` 被外层任务结束时，Vite 子进程可能一起退出。可拆成两步：

````powershell
npm run dev   # 留一个终端
$env:WEBVIEW2_USER_DATA_FOLDER='...\review-1.4\webview-debug'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9463'
Start-Process '...\src-tauri\target\debug\penna.exe' -WorkingDirectory '...\Penna'
````

### 8.4 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 3,842,560 B | `90FC82E1C0ED27BFED9C24DCCB694DE68C2C53896D0994DBF7DC3C6D1C4179C6` |
| `Penna_0.2.0_x64-setup.exe` | 1,354,405 B | `E42222B8E085538530C2EA8DAC1B33E05992FA08A5B9B84E5FB17E9206EC39C0` |

均未签名，`release-0.2.0.sha256` 已写入；0.1.0 安装包保留。

### 8.5 0.3.0 页面设置与目录验收记录

| 项 | 结果 |
| --- | --- |
| A4 目录 | 3 页 6 标题；目录页码 1 / 1 / 1 / 2 / 2 / 3，与标题实际页一致 |
| A5 横排 | 210×148，边距 18/18/20/20，7 页；目录页码 1 / 1 / 2 / 3 / 5 / 6，与标题实际页一致 |
| 目录跳转 | 点击第 4 章，`paper-scroll.scrollTop=2400`，第 5 页顶对齐视口（留 8px），标题在页内约 150px |
| 保存重开 | `M2-E2E.penna` 重开仍为 A5 210×148，页眉 / 页码设置与 7 页目录保持 |
| 面板 1280 | 356×545（x=906、y=94），scroll=client=543 |
| 面板 900 | 328×486（x=562、y=82），scroll=client=484，无溢出 |
| 控制台 | 0 错误 |
| MCP | `version 0.3.0`，`penna_info / read_text / validate_package / word_count` 四工具全过 |
| Rust | `cargo test --release` 4 passed |
| 构建 | Web 170 modules，主 JS 575.08 kB、CSS 33.14 kB；release 构建时间与产物见 8.6 |

截图：`review-0.3.0/release/910-page-panel.png`、`911-page-a5.png`、`912-toc-jump.png`、`913-page-reopen.png`、`914-page-900.png`。日志：`m2-release.txt`、`m2-dev.txt`、`build-release3.log`、`mcp-test.txt`、`rust-test.txt`。

### 8.6 0.3.0 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 3,846,656 B | `387C71E40A6E3EBC71C5F4738D5E10DDBE60626C5EF2CF8A50AC41906CBE2AC0` |
| `Penna_0.3.0_x64-setup.exe` | 1,358,222 B | `8BFAF56239C01B806E84E2E7C7360A0CB21D6867BE9F22B4187D676EB845D4F0` |

均未签名，`release-0.3.0.sha256` 已写入；0.2.0 安装包保留。

### 8.7 0.4.0 docx 导入导出验收记录

| 项 | 结果 |
| --- | --- |
| 导出 | `M1-E2E.penna` → `M3-M1-export.docx`，11,814 B；引用块 / 代码块 / 项目列表 / 超链接各 1 处降级，共 4 项 |
| 导入 | 同文件读回 3 页，标题 `M3-M1-export`、`path=null`、`dirty=true`；heading 4 / paragraph 47 / table 2 / row 6 / cell 15 / image 1，无 warning |
| 版式 | 第 3 页图片 520×300 完整；A4 210×297、边距 20/20/25/25、页脚页码域 |
| 降级样本 | `M3-降级样本.docx` 含 SmartArt / 艺术字与文本框，弹窗 2 项，类型 / 处数 / 说明齐全 |
| 保存重开 | `M3-导入.penna` 重开 3 页、1,642 字符，逐字与保存前一致；`dirty=false` |
| 菜单 900 | 238×108，x=569、y=50、right=807、bottom=158；`Esc` 与外部点击均可关闭 |
| 控制台 | 0 错误 |
| 回归 | M0 / M1 / M2 release 全过 |
| MCP | `version 0.4.0`，6 工具全过；docx 导入 1,555 字符、导出 11,814 B / 4 warnings |
| Rust | `cargo test --release` 6 passed |
| 构建 | Web 170 modules，主 JS 579.04 kB、CSS 34.85 kB；release 2m58s，NSIS 1.44 MiB |

截图：`review-0.4.0/930-docx-menu.png`、`931-docx-export-warning.png`、`932-docx-imported.png`、`933-docx-degrade.png`、`934-docx-saved.png`、`934-docx-saved-image.png`、`935-docx-900.png`。日志：`m3-release.txt`、`m0-release.txt`、`m1-release.txt`、`m2-release.txt`、`mcp-test.txt`、`rust-test-release.txt`、`build-release.log`。

启动 release 跑 M3：

````powershell
$env:WEBVIEW2_USER_DATA_FOLDER='...\Penna\review-0.4.0\webview-release'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9449'
Start-Process '...\src-tauri\target\release\penna.exe'
node scripts\m3-e2e.mjs
````

### 8.8 0.4.0 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,186,624 B | `04D93FEFAC34F48D59B58F237D2FF898EC57B63567D70F6EEE8090AE9D143284` |
| `Penna_0.4.0_x64-setup.exe` | 1,513,265 B | `8CF81879F75CD39607D77EF07A3B5288FEEDF111EF9E45B62AF6D1A4D020EE59` |

均未签名，`release-0.4.0.sha256` 已写入；0.3.0 安装包保留。

### 8.9 0.5.0 批注与导出

```powershell
# 发布：exe + NSIS
npm run tauri build

# 后端测试（含 Edge 生成 %PDF）
cd src-tauri
cargo test --release

# 启动 release 跑 M4（端口按本轮实际改）
$env:WEBVIEW2_USER_DATA_FOLDER='...\Penna\review-0.5.0\webview-official'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9457'
Start-Process '...\src-tauri\target\release\penna.exe'
$env:PENNA_CDP='http://127.0.0.1:9457'
node scripts\m4-e2e.mjs
```

M4 脚本会先打开干净的 `review-0.5.0/regression/M1-E2E.penna`，立刻另存为 `review-0.5.0/M4-批注.penna`，再添加批注；不能让自动保存写回 M1 样本。

截图：`940-comment-added.png`、`941-comment-reply-resolved.png`、`942-comment-reopen.png`、`943-html-export.png`、`944-comment-900.png`、`945-print-menu.png`、`946-pdf-page1.png`、`947-docx-comment-warning.png`。日志：`m4-e2e-final.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`regression/`。

回归（按顺序在同一窗口）：

```powershell
$env:PENNA_CDP='9454'                        # M0 / M1 用裸端口
$env:PENNA_REVIEW_DIR='...\review-0.5.0\regression'
node scripts\e2e-m0.mjs
node scripts\e2e-m1.mjs
$env:PENNA_CDP='http://127.0.0.1:9454'
node scripts\m2-e2e.mjs
$env:PENNA_SOURCE='...\review-0.5.0\regression\M1-E2E.penna'
node scripts\m3-e2e.mjs
```

### 8.10 0.5.0 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,214,272 B | `9828C53D4AE4BB07193587F22D539A432F4AF8D483932F41D86834A5BFF17032` |
| `Penna_0.5.0_x64-setup.exe` | 1,527,165 B | `4659363FF45FFD28D051395AF39F7A17CDCE2B9297D6F3ECEE5C55B10515F180` |
| `Penna-0.5.0-portable-win64.zip` | 1,838,722 B | `78CCF8EE80C7115661674A87DBC12D38CBD0A4FBCAE3611E921F31550DDBE5ED` |

均未签名，`release-0.5.0.sha256` 已写入；0.3.0 / 0.4.0 安装包保留。

### 8.11 0.5.0 发布材料与安装烟测

```powershell
# 便携版
Compress-Archive -Path '.\Penna.exe', '.\LICENSE', '.\release-notes-0.5.0.md', '.\release-0.5.0.sha256' `
  -DestinationPath '.\Penna-0.5.0-portable-win64.zip' -CompressionLevel Optimal

# 静默安装 / 启动 / 卸载
Start-Process '.\Penna_0.5.0_x64-setup.exe' -ArgumentList '/S', '/D=...\install-smoke' -Wait
Start-Process '...\install-smoke\penna.exe'
Start-Process '...\install-smoke\uninstall.exe' -ArgumentList '/S' -Wait
```

检查项：安装退出码 0、exe 版本 0.5.0、CDP 标题 `Penna · 文字处理`、卸载退出码 0、目录删除、HKCU Uninstall 无残留。记录在 `review-0.5.0/install-smoke.txt`。

GitHub Release 需要 git remote 与仓库级授权；FangBox 需要上传入口与凭据。二者当前未配置，发布材料已备好。

### 8.12 0.6.0 查找替换

```powershell
# 构建前先改 4 个版本位
npm version 0.6.0 --no-git-tag-version
# src-tauri/Cargo.toml 的 version、src-tauri/tauri.conf.json 的 version 同步改 0.6.0

npm run build
cargo test --manifest-path src-tauri\Cargo.toml
npm run tauri build
```

release 启动与验收：

```powershell
Copy-Item src-tauri\target\release\penna.exe .\Penna.exe -Force
Copy-Item src-tauri\target\release\bundle\nsis\Penna_0.6.0_x64-setup.exe . -Force

$env:WEBVIEW2_USER_DATA_FOLDER='...\Penna\review-0.6.0\webview-release'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9466'
Start-Process .\Penna.exe

$env:PENNA_CDP='9466'                        # M0 / M1 用裸端口
$env:PENNA_REVIEW_DIR='...\review-0.6.0\regression'
node scripts\e2e-m0.mjs
node scripts\e2e-m1.mjs
$env:PENNA_CDP='http://127.0.0.1:9466'
node scripts\m2-e2e.mjs
node scripts\m3-e2e.mjs
node scripts\m4-e2e.mjs
node scripts\m5-e2e.mjs

$env:PENNA_EXE='...\Penna.exe'
node scripts\mcp-smoke.mjs
```

M5 脚本不能直接打开 `review-0.2.0/release/M1-E2E.penna` 后编辑。脚本先把样本目录逐文件复制到 `review-0.6.0/M5-查找.penna`，打开副本再改；真实样本截图另复制为 `M5-样本.penna`。Node `fs.cpSync` 在本机对中文目标名会写坏目录名，复制函数必须用 `mkdirSync` + `copyFileSync` 逐层复制。

截图：`950-find-active.png`（1280 真实样本第 2 / 26 处）、`951-find-900.png`（900 宽面板）、`952-welcome.png`（0.6.0 欢迎页）。日志：`m5-e2e-release.txt`、`m5-e2e-dev.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`build-frontend.log`、`regression/`。

### 8.13 0.6.0 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,216,320 B | `2B45B6054B3A9301DDC74BF3918EB6F42DD87642E08B9A3683B28D3BA4613386` |
| `Penna_0.6.0_x64-setup.exe` | 1,529,842 B | `41C92B6762E672AC409E5420D6449C582AED105DF623C13D0211AC9D987977EC` |
| `Penna-0.6.0-portable-win64.zip` | 1,840,822 B | `74819756D2D2DD38196CB771D33FCF4515FD727A70CBAC2B02CBDC05D7A67C2E` |

便携版含 `Penna.exe`、`LICENSE`、`release-0.6.0.sha256`、`release-notes-0.6.0.md`；解压后 exe 哈希与发布件一致。

NSIS 静默安装 `/S /D=...\install-smoke` 退出码 0；安装后 `penna.exe` 4,216,320 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B；FileVersion / ProductVersion 均 `0.6.0`。卸载退出码 0，目录删除，HKCU Uninstall 无残留。安装版 exe 因 NSIS 写入 bundle 信息，哈希为 `A03CE8814E0BC27996C85B2DA757587574F0516D1BBF19551A5FF70197D34897`，与便携版不同。

记录在 `review-0.6.0/install-smoke.txt`。安装包与 exe 均 `NotSigned`；外部 GitHub / FangBox 发布仍未执行。

### 8.14 0.7.0 表格与图片增强

- **表格**：`Table.configure({ resizable: true, allowTableNodeSelection: true })`；菜单新增“合并单元格 / 拆分单元格”两项，按 `mergeCells()` / `splitCell()` 置灰；`.column-resize-handle` 与导出清理已补齐。
- **图片**：`DocImage` 增加 `align` 属性并渲染 `data-align`；图片面板按 25% / 50% / 75% / 100% / 原始改宽，左 / 中 / 右改对齐；插入按版心限宽。
- **关键坑**：工具栏点击导致 WebView 失焦，NodeSelection 的 `from` 会落到前一字符；图片面板改为记录“第几张图片”，每次更新重新遍历文档取位置。图片比例在“原始 → 50%”时改用 DOM 图片自然尺寸兜底，不能默认 1:1。

验收：M6 E2E dev / release 全过；M0–M5 dev / release 全过；`cargo test` 9 passed；MCP 7 工具全过（`serverInfo.version=0.7.0`）；控制台 0 错误。

截图：`960-table-selection.png`、`961-table-merged.png`、`962-column-resize.png`、`963-image-panel.png`、`964-table-900.png`、`965-image-inserted.png`、`966-image-900.png`。日志：`m6-e2e-dev.txt`、`m6-e2e-release.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`regression/`。

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,217,344 B | `4FF47987547B8DCA896358D4086E0C967ADA8506500243CE0177397AC844EF57` |
| `Penna_0.7.0_x64-setup.exe` | 1,530,160 B | `B2716C62FFE96892F2D1437C5AF31018005FB9394089719433DE7914F5E594DA` |
| `Penna-0.7.0-portable-win64.zip` | 1,841,793 B | `AEDE2852AE78B19053DF9297884D2BCB8F4C28625EED3EA968B7BDB723BC4900` |

便携版含 `Penna.exe`、`LICENSE`、`release-0.7.0.sha256`、`release-notes-0.7.0.md`；解压后 exe 哈希与发布件一致，启动标题 `Penna · 文字处理`。NSIS 静默安装退出码 0；安装后 `penna.exe` 4,217,344 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B；FileVersion / ProductVersion 均 `0.7.0`；卸载退出码 0，目录删除，HKCU 无残留。安装版 exe 哈希 `D6DF23743E3F801DFA7607C192082103F27E4B20B52A9FF53710804497FBA585`。记录在 `review-0.7.0/install-smoke.txt`。

### 8.15 0.8.0 自定义段落样式集

- **样式模型**：`src/lib/styles.ts` 定义 `BlockStyle` 与三套默认样式，样式簿存 `penna:styles:v1`、上限 24；`DocStyle.ts` 用 `customStyle` 全局属性挂在段落 / 标题，`applyBlockStyle` / `updateStyledBlocks` / `removeStyledBlocks` 分别处理套用、全篇联动与删除清理。
- **面板与交互**：`StylePanel.tsx` 左侧列表、右侧表单、实时预览；新建保存后保持选中，删除二次确认；900×760 下 bounds 60–840 / 131–629，不越界。
- **导出**：HTML 写 `data-penna-style` / `data-style-name` 与内联样式；docx 扫描全篇生成 `PennaStyle1..N`，`document.xml` 段落优先写 `pStyle`，`styles.xml` 保留 eastAsia 字体、字号、颜色、对齐、行距、段前段后与 outlineLvl。

验收：M7 E2E dev / release 全过；M0–M6 release 全过；`cargo test` 10 passed（含新增的自定义样式 docx 单元测试）；MCP 7 工具全过（`serverInfo.version=0.8.0`）；NSIS 安装 / 卸载烟测通过，安装版 MCP 通过；控制台 0 错误。

截图：`970-style-menu.png`、`971-style-panel.png`、`972-style-new.png`、`973-style-applied.png`、`974-style-panel-900.png`、`975-style-final.png`、`976-installed-welcome.png`。日志：`m7-style-dev.txt`、`m7-style-release.txt`、`mcp-test.txt`、`mcp-install-smoke.txt`、`rust-test.txt`、`build-release.log`、`regression/`、`install-smoke.txt`。

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,229,632 B | `61F95EB332CAC3A48FB8CE054DA98064D769FEA685A85A07284BB7C765AE4382` |
| `Penna_0.8.0_x64-setup.exe` | 1,537,656 B | `F085FE4DA60FB3A960671F3F8BE77C82FD7941DF04117CDA25FF43420B654844` |
| `Penna-0.8.0-portable-win64.zip` | 1,850,764 B | `38D53A9F21309123C632D2FC2FA9EAB8A56FEB9265457E08E69792D89ABBF6EC` |

便携版含 `Penna.exe`、`LICENSE`、`release-0.8.0.sha256`、`release-notes-0.8.0.md`；解压后 exe 哈希与发布件一致，启动标题 `Penna · 文字处理`。NSIS 静默安装退出码 0；安装后 `penna.exe` 4,229,632 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B；FileVersion / ProductVersion 均 `0.8.0`；卸载退出码 0，目录删除，HKCU 无残留。安装版 exe 哈希 `E8BFF797C40D53B75C5FBE95C579AB4B1312EDBC43B803140BC937B2DB15985D`。记录在 `review-0.8.0/install-smoke.txt`。

### 8.16 0.9.0 原生 docx 与 txt

- **保存分派**：`read_package` 按扩展名走 `.docx` / `.txt`，目录仍走旧 `.penna` 只读兼容；`write_package` 无后缀补 `.docx`，`.docx` 调 `export_native_docx`，`.txt` 逐行写 CRLF，未知扩展名直接报错。
- **原生部件**：`docx.rs` 在标准 ZIP 追加 `word/penna.xml`，内容是 `{version, document, page, comments}` 的 base64 JSON；读取优先解析它，缺失时回落到普通 docx 导入。`[Content_Types].xml` 的 `xml` 默认类型已覆盖该部件，Word 可忽略。
- **纯文本互转**：写入时段落逐行、表格行以 Tab 分隔；读取时空行保留为空段落；`.txt` 无页面设置，打开回落 A4。
- **前端**：打开过滤 docx / txt；保存默认 docx、第二项 txt；`titleFromPath` 去任意扩展名；离开确认、自动保存、最近文档不变。
- **MCP**：工具描述与实现统一读 `read_package`；`penna_comments_list` 可从内嵌 JSON 读批注。

验收：格式 E2E 的 `.txt` 40 B 往返、空行保留，`.docx` 3,923 B 含 `document.xml / styles.xml / penna.xml` 且重开文本一致；M0–M7 dev 全过；`cargo test` 12 passed；MCP 7 工具全过（`serverInfo.version=0.9.0`）；`M4-批注.docx` 10 个 ZIP 条目、7 个 XML 部件全部可解析。

截图：`020-welcome-format.png`、`021-txt-open.png`、`022-docx-reopen.png` 与 M0–M7 全量截图。日志：`m0-e2e-dev.txt`、`m1-e2e-dev.txt`、`format-e2e-dev.txt`、`m5-e2e-dev.txt`、`m6-e2e-dev.txt`、`m7-style-e2e-dev.txt`、`mcp-test.txt`、`rust-test.txt`、`docx-validation.txt`、`build-release.log`。

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,241,920 B | `393AEB27B140D9F8B74DE67D82BB60896CE8E316A82514904E517BAB9242FDE3` |
| `Penna_0.9.0_x64-setup.exe` | 1,542,598 B | `15B9B034C9A7592FC8183845E50104B976C9E53054B089768A9A8D909785EC69` |
| `Penna-0.9.0-portable-win64.zip` | 1,855,114 B | `2B8279AF3D334D3D68A5C0E7FF03D322A01A1F8B90A0B525B45A9E6032E3A4D6` |

便携版含 `Penna.exe`、`LICENSE`、`release-0.9.0.sha256`、`release-notes-0.9.0.md`；NSIS 静默安装退出码 0；安装后 `penna.exe` 4,241,920 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B；FileVersion / ProductVersion 均 `0.9.0`；安装版格式 E2E 与 MCP 7 工具均通过；卸载退出码 0，目录删除，HKCU 无残留。安装版 exe 哈希 `673F9447FEAB417B15C6E4C7725E1B5A9FED6426CC19DAA4F12CE16CD2A3390D`。记录在 `review-0.9.0/mcp-install-smoke.txt`。

## 九 踩坑记录

1. **`setContent` 不触发 onUpdate**：程序化灌入长文后字数停在 0。改为监听 `editor.on("transaction")` 且只看 `docChanged`，同时重算字数与分页。
2. **分页间距污染测量**：克隆 DOM 时必须先移除旧 `.page-gap` 与 `padding-top`，否则第二页起点把上一页间距算进去，页数越滚越大。
3. **页脚页码写死页数**：页脚要用 `footerText(index)` 以最终 `pages` 渲染，不能先渲染后算页数。
4. **打开已有文档显示“尚未保存”**：open 后要设 `savedAt=Date.now()`，否则状态栏把已落盘文档当新文档；E2E 断言“已保存”会抓到。
5. **样式菜单透明**：`rgba(255,255,255,.92)` + 背景模糊会让正文透上来，截图不可读；弹层改纯白。
6. **900px 最近文档单列**：单列会把卡片拉到 530px 宽，只剩一格很空；保留 2 列，卡片宽度约 255px。
7. **测试接缝别直连实现**：E2E 走 `window.__penna`，但保存/打开仍调真实 Rust command，不能只 mock 前端。
8. **MCP 与前端字数口径**：中文按字、英文按词、字符不计空白；两侧都按这一口径，避免同一文档两个字数。
9. **`scrollIntoView` 只保证可见**：目录点击第 4 章时它只把标题滚进视口，落点停在上一页。改为按标题坐标找所在 `.page-card`，把页顶对齐视口并留 8px 呼吸位。
10. **修订标签前缀误伤**：`<w:ins` 同时命中表格边框 `<w:insideH`，把普通表格算成 4 处修订。降级扫描改为精确匹配 `<tag>` / `<tag ` / `<tag/>`。
11. **同组件换文档不重挂载**：`DocEditor` 只在构造时读 `initialDocument`，导入后纸面仍是旧内容。App 用 `docKey` 递增并把它当 `key`，强制重建编辑器。
12. **页眉引用被图片连坐**：`section_xml` 原按 `ctx.rels` 是否为空决定写 header/footer reference，无图片时页眉直接漏掉。改为固定写引用，内容再由 page 决定。
13. **docx 菜单关不掉**：原先只靠按钮切换，点空白、按 `Esc` 都留在屏上。补 `mousedown` 外部点击和 `Escape` 监听。
14. **导出误走离开确认**：导出不离开当前文档，却包在 `guard()` 里；有改动时点导出先弹“离开”。去掉导出的 guard，仅导入保留。
15. **降级文案不能含糊**：“未写入”会被读成内容丢失，“原文没有被静默丢掉”又承诺过头。统一为“已降级 / 已逐项列出，不静默处理”。
16. **Edge 启动器先退出**：`msedge.exe --print-to-pdf` 的控制台进程可能先返回，PDF 由后续浏览器进程写出；此时立刻删临时 HTML / profile 会得到空文件。必须轮询目标 PDF 到大小稳定，再清理。
17. **`Command::output()` 会堵死**：浏览器进程有时迟迟不退出，同步等 stdout 会把 Tauri 命令卡到前端 `invoke` 超时。改为 `spawn` + 最长 12 秒轮询，拿到文件后 `kill` / `wait`。
18. **批注 E2E 会污染样本**：打开 `M1-E2E.penna` 后直接加批注，1.4 秒自动保存会写回原样本，下一次跑就把“2 条待处理”当初始状态。M4 脚本先 `saveTo` 新包，再加批注。
19. **右键菜单截图别抢动画**：菜单 `menu-in` 0.16 秒，动画中截图会透出下面的标尺刻度，像层级错乱；等 260ms 再截。
20. **批注不写 docx 必须显式说**：正文 Mark 和线程都只存 `.penna`，docx 导出若静默丢弃会被当成 bug；现在只要存在批注就追加“批注 · N 处”降级项。
21. **文本位置要从 1 起算**：`node.descendants` 的 `childPos` 对首文本从 0 开始；若 `from = pos + childPos`，首段命中 `{0,5}`，替换会少删一个字符得到 `quilla`。必须 `from = pos + childPos + 1`。
22. **中文目标名复制不可靠**：Node `fs.cpSync(src, 'M5-查找.penna')` 在本机会把目标名写成乱码（UTF-8 字节被按旧编码解），随后打开报“文档包不存在”。用 `mkdirSync` 建目录、`copyFileSync` 逐文件复制，或直接用 PowerShell `Copy-Item`。
23. **查找 E2E 也会污染样本**：打开 M1 样本后直接 `setText`，1.4 秒自动保存即写回源包。所有查找用例先复制样本，打开副本；真实样本只读打开，不编辑。

## 十 已知边界

- M0 未含标题 4–6、引用、代码块、字色、高亮、上下标、表格、图片；这些已在 0.2.0 补齐。页边距、页眉页脚与目录在 0.3.0 补齐；docx 导入导出与降级告知在 0.4.0 补齐；批注、PDF / HTML / Markdown 导出与系统打印在 0.5.0 补齐；查找替换在 0.6.0 补齐；表格合并 / 拆分与图片宽度在 0.7.0 补齐；自定义段落样式集在 0.8.0 补齐；脚注、题注 / 交叉引用与深色模式在 1.0.0 补齐。
- 查找替换只做纯文本，不支持正则 / 通配符 / 段落格式 / 批注 / 页眉页脚 / 目录 / 图片内文字；不跨段或跨单元格；无“区分大小写”开关。
- 替换文字继承插入位置样式，不保留被替换文字原有的粗体、颜色等字符样式。
- 批注锚在正文文字上，删除或大段替换被批注文字会留下无锚线程；不做自动重锚，也不对接 Word 批注模型。
- PDF 只查 Windows 的 Edge，Edge 缺失 / 被策略禁用时失败；HTML / Markdown / 打印不依赖 Edge，但打印最终仍走系统对话框。
- HTML 用固定毫米纸面，不做响应式回流；Markdown 丢页眉页脚、页码、页面尺寸、字色 / 高亮与批注。
- 批注不进入 PDF / HTML / Markdown / 打印；导出前若需要保留批注，必须自行并入正文。
- docx 只在 Penna 内做导出→导入闭环与合成降级样本，尚未用真实 Word 2016 / 365 打开验证；复杂样式、页码域、图片锚定可能被 Word 重排。
- SmartArt / 艺术字、文本框、公式、修订、OLE、批注、域、图表只保证弹窗告知，不保证内容重建完整。
- 列表导出为文本前缀 / 缩进，Word 中不能续编；链接地址、目录域不写入；纵向合并不写入，列宽平均分配。
- 分页按顶层块，超长单块不拆行；整张表比一页高会溢出，不做表内分页。
- 图片以 data URL 内嵌，`media/` 仍为空；无拖放 / 粘贴截图、裁剪、旋转、环绕。
- 表格已支持合并 / 拆分与列宽拖拽；仍无行高拖动、斜线表头、跨页表头重复与表内自动分页。
- 段落样式只覆盖正文 / 标题块，不含字符级样式与样式继承链；未使用的样式不随 `.penna` 跨机器，样式簿上限 24 套。
- 原生打开 / 保存对话框已接 `dialog:default` 权限，自动化未点选对话框，走绝对路径接缝。
- 自动保存目前用定时器，不做崩溃恢复快照；快照轮转属 M4。
- 虚拟桌面截图脚本会在截图后强制结束所有 `penna` 进程，勿在有未保存编辑时运行。
- 1.0 的脚注是文末注释，不是 Word 脚注域；题注 / 交叉引用导出普通 docx 后为静态文本。
- 深色模式只覆盖 UI 与纸面，HTML / PDF 导出固定浅色纸面。
- 同一 WebView2 用户目录不能同时跑 dev 与安装版做 CDP 验收；安装版烟测前先关闭 dev 实例，再单独启动安装版。

## 十一 1.0 引用与深色构建验收（1.0.0）

### 11.1 版本与构建

- 版本同步：`package.json`、`package-lock.json`（根与 packages[""]）、`src-tauri/Cargo.toml`、`Cargo.lock` 的 `name = "penna"`、`tauri.conf.json` 全部从 `0.9.0` 改为 `1.0.0`；MCP `serverInfo.version` 随 `CARGO_PKG_VERSION` 自动变为 1.0.0。
- `npm run build`：183 modules，CSS 60.17 kB / JS 633.17 kB；`tsc` 0 错误。
- `npm run tauri build`：release 1m 33s，产出 `penna.exe` 4,250,624 B 与 `Penna_1.0.0_x64-setup.exe` 1,549,131 B。

### 11.2 开发中修复

1. **`document` 变量遮蔽**：`App` 里的文档状态叫 `document`，主题 effect 写 `document.documentElement` 被 TS 当成 `DocumentPackage`，报 `Property 'documentElement' does not exist`；改 `globalThis.document.documentElement`。
2. **题注插入顺序反了**：同一光标位置连续插两条题注，后插的会排到前一条前面；`addCaption` 在定位后循环跳过已有 `captionLine`，保证依次追加。
3. **题注编号按最终总数比较**：先算总数再逐条比较，前面的题注会停在 1；改为先收集每条应有序号，再逐节点写回。
4. **引用面板遮住纸面**：1280 宽时 340px 面板压住纸面右侧；`.doc-shell.reference-open .paper-scroll` 在 ≥1120px 时加 356px 右留白，纸面整体左移。
5. **深色欢迎页按钮发白**：`btn-primary` 用 `var(--ink)` 做底，深色下 `--ink` 变浅，按钮成灰白；深色单独给蓝底白字，次级按钮改半透明深底。
6. **docx 只告知脚注**：题注 / 交叉引用会静默变静态文本；在 `render_block / render_inline` 增加降级项，现在导出提示 4 项（脚注 1、题注 2、交叉引用 1）。
7. **MCP 烟测版本写死**：`mcp-smoke.mjs` 断言 `0.9.0`，1.0 初始化直接失败；改为 `1.0.0`。
8. **安装版 CDP 端口串台**：dev 与安装版共用 `com.fangstudio.penna\EBWebView`，同时启动时安装版复用 dev 的 WebView2 进程与 9460 端口；烟测改为先停 dev，再单独启动安装版并监听 9470。

### 11.3 验收命令与结果

- `node scripts/e2e-1.0.mjs`：PASS 30 项（脚注 / 题注 / 交叉引用 / 深色 / 持久化 / 保存重开 / docx / HTML / PDF / 900 宽 / 深色欢迎页 / 0 错误）。
- 回归：`e2e-m0.mjs`、`e2e-m1.mjs`、`format-e2e.mjs`、`m2`…`m7-style-e2e.mjs` 全 PASS；M0 日志 `ALL PENNA M0 CHECKS PASSED`。
- `cargo test --release`：12 passed。
- MCP：`PENNA_SAMPLE=review-1.0\regression\M1-E2E.docx`、`PENNA_REVIEW_DIR=review-1.0\regression`，7 工具全过。
- 安装：`Penna_1.0.0_x64-setup.exe /S /D=...\review-1.0\install-smoke` 退出码 0；安装版 1.0 E2E / 格式 E2E / MCP 全过；`uninstall.exe /S` 退出码 0，目录删除，HKCU 无残留。

### 11.4 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,250,624 B | `1AD0CA4D7E379C4AF1E5BED690AEFEEA5FD1DD09954A17ED350EB59C4AB3FABD` |
| `Penna_1.0.0_x64-setup.exe` | 1,549,131 B | `B3ADCD3174FFC9BAF6BA389A8199D08B1C06A7CA2F07C34D10DAE0408410E15F` |
| `Penna-1.0.0-portable-win64.zip` | 1,862,782 B | `248B93C2711AE2A87DAA48E0FF0324C3D7F18BCA6CD0C0521C9B138B2F117337` |

*小方工作室 · Penna · 构建与验收 · 1.0.0 · 2026-11-28*

## 十二 1.3.0 导航窗格与页眉规则构建验收（1.3.0）

### 12.1 版本与构建

- 版本同步：`package.json`、`package-lock.json`（根与 packages[""]）、`src-tauri/Cargo.toml`、`Cargo.lock` 的 `name = "penna"`、`tauri.conf.json` 全部从 `1.2.0` 改为 `1.3.0`；欢迎页版本号随 `package.json` 自动更新；MCP `serverInfo.version` 随 `CARGO_PKG_VERSION` 自动变为 1.3.0。
- 构建前关闭正在运行的 `penna.exe`，`$env:CARGO_BUILD_JOBS=2`，避免与其它三件软件的 Rust 构建争抢。
- 本轮 CDP 端口 9462（9445–9450 被 Soroban 占用）；回归旧脚本时显式传 `PENNA_CDP=9462` 或 9463。

### 12.2 功能边界与 MCP 说明

- 导航大纲树与当前章节由前端 `__penna.editor.outline()` 暴露给端到端脚本；MCP 侧新增 `penna_outline` 从落盘文档读取标题大纲树，`penna_info` 返回页眉规则与文本。
- **当前章节高亮（active ordinal）是纯交互态**：它只反映视口当前位置，不写入文档、不随 `.docx` 落盘，因此 MCP 不提供该字段；标题树、页眉文本与规则均为落盘态，已接入 MCP 读取。
- 页眉规则：「首页不同」写 `sectPr` 的 `<w:titlePg/>` 与 `headerReference type="first"`（`word/header2.xml`）；「奇偶页不同」写 `word/settings.xml` 的 `<w:evenAndOddHeaders/>` 与 `headerReference type="even"`（`word/header3.xml`）；默认页眉为 `word/header1.xml`。

### 12.3 验收命令与结果

- `npm run build`：185 modules，CSS 68.33 kB（gzip 13.58 kB），JS index 646.31 kB（gzip 205.17 kB）；`tsc` 0 错误。
- `node scripts/e2e-1.3.mjs`：34 PASS / 0 FAIL，覆盖大纲节点数量与层级、折叠 / 展开可见节点数、点击定位滚动位置与当前高亮、编辑后 1.5s 内出树、清空标题空状态、页眉导出解压校验 `word/header*.xml` 与 `sectPr`（`titlePg`）、`settings.xml`（`evenAndOddHeaders`）、再导入回读页眉文本与规则。
- 回归：`e2e-m0 / e2e-m1 / m2-e2e / m3-e2e / m4-e2e / m5-e2e / m6-e2e / m7-style-e2e / e2e-1.0 / e2e-1.2 / e2e-image-transform / mcp-smoke` 全 0 FAIL。
- 原生 Word COM 重开 `review-1.3/1.3-headers.docx`：`DifferentFirstPageHeaderFooter = -1`、`OddAndEvenPagesHeaderFooter = -1`，默认 / 首页 / 偶数页页眉文本读回一致。

### 12.4 产物

- `Penna_1.3.0_x64-setup.exe`、`Penna-1.3.0-portable-win64.zip`、`release-1.3.0.sha256`、`release-notes-penna-1.3.0.md`；发布件复制一份到套件根目录。安装包静默安装到 `review-1.3\install-smoke`，退出码 0，文件版本 1.3.0；便携包解压 exe 哈希与发布件一致；卸载退出码 0，目录删除，HKCU 无残留。

### 12.5 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,267,520 B | `E596D41253157448D3C1ECB6ECC5F5D831EA06B94F4CA04AF688728A61A2A37E` |
| `Penna_1.3.0_x64-setup.exe` | 1,557,833 B | `D1CB902CDE84A65037EC5BE64849F99EBA412070067228A48F679AD122D346CF` |
| `Penna-1.3.0-portable-win64.zip` | 1,872,419 B | `2977868F5EF395BE4EE63949702A5A134CF16BFB1767D0CFAC97208050520611` |

便携版含 `Penna.exe`、`LICENSE`、`release-1.3.0.sha256`、`release-notes-penna-1.3.0.md`；解压后 exe 哈希与上表一致。安装版 exe 因 NSIS 写入 bundle 信息，哈希为 `6B254FA42D5055DC19C713C144A28E0715FA9D639C7ADBBBBBD53095AA96F511`，与便携版不同。

*小方工作室 · Penna · 构建与验收 · 1.3.0 · 2026-11-29*

## 十三 1.4.0 页脚真实域与目录更新构建验收（1.4.0）

### 13.1 版本与构建

- 版本同步：`package.json`、`package-lock.json`（根与 packages[""]）、`src-tauri/Cargo.toml`、`Cargo.lock` 的 `name = "penna"`、`tauri.conf.json` 全部从 `1.3.0` 改为 `1.4.0`；欢迎页版本号随 `package.json` 自动更新；MCP `serverInfo.version` 随 `CARGO_PKG_VERSION` 自动变为 1.4.0。
- 构建前关闭正在运行的 `penna.exe`，`$env:CARGO_BUILD_JOBS=2`，避免与其它三件软件的 Rust 构建争抢。
- 本轮 CDP 端口 9462（release app），headless Edge 9463 给 e2e-1.2；9445–9450 被 Soroban 占用，禁用。回归旧脚本显式传 `PENNA_CDP=9462`（m0/m1/format-e2e 为裸端口，其余为 URL `http://127.0.0.1:9462`）。
- release 包必须由 `npx tauri build` 产出（设置 production/cfg，加载嵌入 dist）；plain `cargo build --release` 仍是 devUrl，启动页 chrome-error。

### 13.2 功能边界

- **页脚域**：`footerMode` 枚举 `both` / `page` / `none`；导出按模式写 `word/footer1.xml` 标准五段式域（`fldChar begin` / `instrText " PAGE "`（或 `" NUMPAGES "`）/ `fldChar separate` / 缓存结果 / `fldChar end`）与 `sectPr` 的 `footerReference`；`none` 不写 footer 部件。导入按 footer 部件是否含 NUMPAGES / PAGE 回判模式并回填模板。编辑器内为预演值，不落盘成静态文本；Word 打开后自动重算。
- **目录更新**：目录块可更新；改标题后点「更新目录」按大纲与分页重生成条目文本 / 层级 / 页码，面板反馈条目数；无标题时按钮禁用。
- **MCP**：`penna_info` 增 `footer` / `footerMode`；顶层增 `tocItems` 目录条目数。当前章节高亮仍为纯交互态，不落盘、不暴露。

### 13.3 验收命令与结果

- `npm run build`：185 modules，CSS 68.39 kB（gzip 13.60 kB），JS index 646.88 kB（gzip 205.41 kB）；`tsc` 0 错误。
- `node scripts/e2e-1.4.mjs`：33 PASS / 0 FAIL，覆盖两种页脚模式导出解压 `footer1.xml` 断言 `fldChar` begin / separate / end 与 `instrText` PAGE / NUMPAGES、`none` 无 footer 部件与 `footerReference`、导入回读 `footerMode` 与模板、目录插入、改标题后更新条目文本 / 页码 / 条目数反馈、无标题按钮禁用。
- 原生 Word COM 重开：both 页脚域 2 个，代码 `PAGE | NUMPAGES`，文本「第 1 页 / 共 8 页」；纯页码域 1 个，代码 `PAGE`，文本「1」。
- 回归：`e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style` 退出码 0；`e2e-1.0` 37 PASS / 0 FAIL；`e2e-1.2` 25 PASS / 0 FAIL；`e2e-1.3` 34 PASS / 0 FAIL；`e2e-image-transform` 13 PASS / 0 FAIL；`mcp-smoke` PASS（serverInfo.version 1.4.0，8 工具，tocItems 与 footerMode 回读）。
- 截图 `review-1.4/`：页脚 both / page、目录 before / after 各一张，1600×1000 与 900×760 两套共 8 张。

### 13.4 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,270,080 B | `339E301633335A0F23EA921A03702FC69EEBE0C540FDAD1A8F7DEB67CECEEE35` |
| `Penna_1.4.0_x64-setup.exe` | 1,558,360 B | `862C9E52910A15309E043464ABAF21FE49A9AF4894A5093722A6E855162DCE85` |
| `Penna-1.4.0-portable-win64.zip` | 1,873,782 B | `59588139745BA2171E03E1A3D65233C7D9EC7817A5DD0131B6E015E9061C756F` |

便携版含 `Penna.exe`、`LICENSE`、`release-1.4.0.sha256`、`release-notes-penna-1.4.0.md`；解压后 exe 哈希与上表一致（已校验 MATCH）。安装包静默安装到 `review-1.4\install-smoke`，退出码 0，文件版本 1.4.0；卸载退出码 0，目录删除，HKCU 无残留。安装版落盘 exe 因 NSIS 写入 bundle 信息，哈希为 `962699B2115DAE8EF502D4B7DC444C9320483AE5CA0977D1ACBAE9647A966327`，与便携版不同。四件（`Penna_1.4.0_x64-setup.exe` / `Penna-1.4.0-portable-win64.zip` / `release-1.4.0.sha256` / `release-notes-penna-1.4.0.md`）在产品目录 `Penna\` 与套件根 `Papyra\` 各放一份；setup 三处（NSIS 源文件 / 产品目录 / 套件根）哈希一致，zip、sha256、notes 两处副本哈希一致。

*小方工作室 · Penna · 构建与验收 · 1.4.0 · 2026-11-29*

## 十四 1.5.0 真修订模式构建验收（1.5.0）

### 14.1 版本与构建

- 版本同步：`package.json`、`package-lock.json`（根与 packages[""]）、`src-tauri/Cargo.toml`、`Cargo.lock` 的 `name = "penna"`、`tauri.conf.json` 全部从 `1.4.0` 改为 `1.5.0`；欢迎页版本号随 `package.json` 自动更新；MCP `serverInfo.version` 随 `CARGO_PKG_VERSION` 自动变为 1.5.0。
- 构建前关闭正在运行的 `penna.exe`（含套件根旧实例），`$env:CARGO_BUILD_JOBS=2`，避免与其它三件软件的 Rust 构建争抢。
- 本轮 CDP 端口 9462（release app），headless Edge 9463 给 e2e-1.2；9445–9450 被 Soroban 占用，禁用。release 包由 `npx tauri build` 产出（production/cfg，加载嵌入 dist）。

### 14.2 功能边界

- **修订标记**：前端用两个自定义 Mark 承载——`revisionIns`（插入修订，下划线 + 绿色底纹）、`revisionDel`（删除修订，删除线 + 红色底纹）；attrs 含 `id` / `author` / `date`（ISO8601 带毫秒与时区）/ `dateMs`。修订状态随文档 JSON 持久化在 `.penna`，与批注 Mark 同思路。
- **接受 / 拒绝**：接受单条/全部（ins 剥离标记转正文、del 真正移除）；拒绝单条/全部（ins 移除、del 剥离标记恢复正文）；全部操作在单条事务内完成，一次历史。修订列表面板逐条列出类型、作者、时间、摘要，点击跳转并选中高亮。
- **标准 docx 落盘**：导出 `word/document.xml` 时插入包 `w:ins`（内含 `w:r`/`w:t`），删除包 `w:del`（内含 `w:r`/`w:delText`），属性 `w:id` / `w:author` / `w:date`；导入从 `w:ins` / `w:del` 恢复标记、作者与时间，重开文档修订仍在、仍可接受 / 拒绝。
- **MCP**：`penna_info` 增 `revisions` 摘要（`insertions` / `deletions` / `authors` / `total`）；新增只读工具 `penna_revisions_list`（`id` / `type` / `author` / `date` / `text` 摘要）。当前修订开关高亮、面板展开等纯交互态不写入文档、不随 `.docx` 落盘，因此不暴露给 MCP。
- **真实按键链路**：通过 ProseMirror 插件（`addProseMirrorPlugins`）拦截 `handleTextInput` / `handleKeyDown` / `handlePaste`：修订开启时直接键入生成插入修订（连续字符合并为同一条 ins），退格 / Delete 把选中或相邻字符转为删除修订（原文保留），粘贴按插入处理；修订关闭时全部放行给默认编辑，不产生修订。端到端用 `page.keyboard.type` / `press('Backspace')` 真实键盘事件驱动。
- **本期未做**：字符格式变更修订 `w:rPrChange` 暂未实现；Enter 拆分段落时段落标记本身的块级插入修订、跨段落删除的整段 `w:del` 段落标记尚未建模（插入文本与删除字符已跟踪）。

### 14.3 验收命令与结果

- `npm run build`：187 modules，CSS 69.44 kB（gzip 13.82 kB），JS index 657.01 kB（gzip 208.36 kB）；`tsc` 0 错误。
- `cargo test`：13 passed / 0 failed。
- `node scripts/e2e-1.5.mjs`：57 PASS / 0 FAIL，覆盖欢迎页版本串 1.5.0、开修订→插入两段→删除两段→列表条数与类型→逐条跳转→接受当前→拒绝当前→接受全部→拒绝全部（各断文本结果）→**真实键盘键入 3 字合并为 1 条插入修订**→**退格 1 次产生 1 条删除修订且原文仍在**→**关闭修订后键盘键入不新增修订**→导出解压读 `w:ins` / `w:del` 的 id / author / date→再导入恢复修订→Word COM 修订计数 / 类型 / 作者 / 日期→AcceptAll 后正文比对→四处 exe FileVersion 与哈希断言→控制台 0 错误。
- 原生 Word COM 重开 `review-1.5/1.5-revisions.docx`：`Revisions.Count = 4`，类型 `[1, 1, 2, 2]`（wdRevisionInsert=1 / wdRevisionDelete=2），作者均为「测试作者」，日期非空；`AcceptAllRevisions` 后正文含两条保留基线与两条插入，不含两条被删段。
- 回归：`e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style` 退出码 0；`e2e-1.0` 退出码 0（37 断言）；`e2e-1.2` 25 PASS / 0 FAIL；`e2e-1.3` 34 PASS / 0 FAIL；`e2e-1.4` 33 PASS / 0 FAIL；`e2e-image-transform` 13 PASS / 0 FAIL；`mcp-smoke` PASS（serverInfo.version 1.5.0，9 工具，修订摘要与列表回读）。
- 截图 `review-1.5/`：修订开启态、修订列表面板、接受 / 拒绝后状态、关闭修订正常编辑，1600×1000 与 900×760 两套共 8 张。

### 14.4 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,293,632 B | `C85C66DFFD7355C5C22F9D597B12D275FD5370351A85DE86BD3D8B4E536C58AE` |
| `Penna_1.5.0_x64-setup.exe` | 1,568,370 B | `CC407D6CE07A1658A073F153F50AC2956AC7E3C212CB9DEAC866BC4A710956FA` |
| `Penna-1.5.0-portable-win64.zip` | 1,887,088 B | `E110777E6276714BBD2FF7D4FA43145A7E125FC54F29275FCDE82BF00D59A806` |

- 四处 exe（发布 release exe / 产品目录 `Penna\Penna.exe` / 套件根 `Papyra\Penna.exe` / 便携包内 `Penna.exe`）FileVersion 与 ProductVersion 均 `1.5.0`，SHA-256 一致为 `C85C66DF…36C58AE`。
- 便携版含 `Penna.exe`、`LICENSE`、`release-1.5.0.sha256`、`release-notes-penna-1.5.0.md`；包内 sha 只列 exe + setup。安装包静默安装到 `review-1.5\install-smoke`，退出码 0，文件版本 1.5.0；卸载退出码 0，目录删除，HKCU 无残留。安装版落盘 exe 因 NSIS 写入 bundle 信息，哈希为 `8587C9EBCC5DD2DE26231813E3D818B0CE36EE6598EA0EE422A2119FAC83CF59`，与便携版不同（属正常）。
- 四件（`Penna_1.5.0_x64-setup.exe` / `Penna-1.5.0-portable-win64.zip` / `release-1.5.0.sha256` / `release-notes-penna-1.5.0.md`）在产品目录 `Penna\` 与套件根 `Papyra\` 各放一份；setup 三处（NSIS 源文件 / 产品目录 / 套件根）哈希一致，zip、sha256、notes 两处副本哈希一致。

*小方工作室 · Penna · 构建与验收 · 1.5.0 · 2026-11-30*

## 十五 1.6.0 格式修订 / 段落标记 / 内置样式 / 分节构建验收（1.6.0）

### 15.1 版本与构建

- 版本同步：`package.json`、`package-lock.json`（根与 packages[""]；依赖内 1.4.0 为 loose-envify 等第三方版本不动）、`src-tauri/Cargo.toml`、`Cargo.lock` 的 `name = "penna"`、`tauri.conf.json` 全部从 `1.5.0` 改为 `1.6.0`；欢迎页版本随 `package.json` 自动更新；MCP `serverInfo.version` 随 `CARGO_PKG_VERSION` 自动变为 1.6.0。
- 构建前关闭正在运行的 `penna.exe`，`$env:CARGO_BUILD_JOBS=2`；CDP 端口 9462（release app），release 启动需 `WEBVIEW2_USER_DATA_FOLDER` 与 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9462`。

### 15.2 功能边界

- **字符格式变更修订（`w:rPrChange`）**：修订开启时，setFontSize / setBold / setColor / setFontFamily 等格式命令不直接改格式，先快照旧格式快照，再应用新格式并挂 `RevisionFormat` Mark；接受 = 剥离标记留新格式，拒绝 = 回滚旧格式快照。codec 落盘：run 外层 `w:rPr` 为新格式，内层 `w:rPrChange` 携带旧 `w:rPr`；导入还原旧快照。
- **段落标记块级修订**：Enter 拆分时段落标记标插入修订（`pPr/rPr/w:ins`）；段落可标删除修订（`pPr/rPr/w:del`）。接受删除修订移除整段，拒绝清标记保留段落；接受 / 拒绝与字符修订同走单条事务、一次历史。段落级持久化属性（`revIns` / `revDel` / `styleId` / `sectionBreak`）由 `DocRevisionAttrs` 全局属性 Extension 在 paragraph / heading 上声明，避免被 ProseMirror 丢弃。
- **真内置段落样式**：`styles.xml` 补全 Normal、Heading1–3、Quote、ListParagraph（name / basedOn / next / qFormat / pPr / rPr）；段落 `styleId` 导出写 `w:pStyle`，导入读回；样式面板可套用内置样式，"更新样式以匹配所选"走既有 customStyle 回写链路并刷新同类段落。
- **分节符**：多 `<w:sectPr>`——前节嵌在段落 `pPr` 末尾（embedded sectPr），末节在 `body`；连续 / 下一页；各节独立 header/footer 引用与 `w:pgNumType w:start` 页码起点；导入回读分节类型与页码起点。
- **MCP**：`penna_info` 增 `styles`（id / name / paragraphs）与 `sections`（节数）摘要；新增只读工具 `penna_styles_list`。
- **窄窗口自适应**：≤1000px 功能区分组收缩——大按钮降图标、隐藏文字标签（保留 title）、分隔线收窄；页签为可横向滑动胶囊行并隐藏滚动条；窄宽隐藏右侧品牌字、收起导航大纲窗格，无文档级横向溢出。
- **本期未做**：分节独立页眉页脚复用默认引用，尚未为每节生成独立 headerN / footerN 部件与独立 rels；跨整段删除的段落标记合并 / 拆回语义、字符级样式继承链未完整建模。

### 15.3 验收命令与结果

- `npm run build`：`tsc` 0 错误。
- `cargo test`：16 passed / 0 failed（含格式修订、段落标记、内置样式与分节 XML round-trip 单测）。
- `node scripts/e2e-1.6.mjs`：52 PASS / 0 FAIL，覆盖格式修订快照与接受 / 拒绝、段落标记、内置样式套用与 `w:pStyle` 回读、分节导出与回读、Word COM 分节数 / 段落数 / 逐节页眉文本 / 段落样式名、MCP 样式与节摘要、四处 exe FileVersion 与哈希一致、控制台 0 错误。
- 原生 Word COM 重开：`Sections.Count = 2`、`Paragraphs.Count = 3`，逐节页眉文本与段落样式名可读。
- 回归：`e2e-m0 / m1 / format-e2e / m2 / m3 / m4 / m5 / m6 / m7-style`、`e2e-1.0 / 1.3 / 1.4`、`e2e-image-transform` 退出码 0；`mcp-smoke` PASS（serverInfo.version 1.6.0，10 工具，styles / sections 摘要回读）。
- 截图 `review-1.6/`：欢迎页与编辑器，1600×1000 与 900×760 两套共 4 张。

### 15.4 产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,326,400 B | `80ED76F4B89CB4A8BD9272D7E46C278A2DCDADA33F02FF81F0FE43D91DE5DF2E` |
| `Penna_1.6.0_x64-setup.exe` | 1,582,146 B | `38DA361827C34D82FEB8E9B9D67F9C70ED7CA291E691894CD84EF1DC9CC6416A` |
| `Penna-1.6.0-portable-win64.zip` | 1,902,042 B | `9542116D1982B73968D6A8D8B2276DAEFEF6D4158C1C9A1EB25342AAE6441F0B` |

- 四处 exe（release exe / 产品目录 `Penna\Penna.exe` / 套件根 `Papyra\Penna.exe` / 便携包内 `Penna.exe`）FileVersion 与 ProductVersion 均 `1.6.0`，SHA-256 一致为 `80ED76F4…E5DF2E`。
- 便携版含 `Penna.exe`、`LICENSE`、`release-1.6.0.sha256`、`release-notes-penna-1.6.0.md`；包内 sha 只列 exe + setup。安装包静默安装到 `review-1.6\install-smoke`，退出码 0，文件版本 1.6.0；卸载退出码 0，目录删除，HKCU 无残留。安装版落盘 exe 因 NSIS 写入 bundle 信息，哈希为 `F5357A8F468D28C657222FC4C130E78E9CDF6CD20A09E9472C47394419E813A2`，与便携版不同（属正常）。
- 四件（`Penna_1.6.0_x64-setup.exe` / `Penna-1.6.0-portable-win64.zip` / `release-1.6.0.sha256` / `release-notes-penna-1.6.0.md`）在产品目录 `Penna\` 与套件根 `Papyra\` 各放一份；setup 三处哈希一致，zip、sha256、notes 两处副本哈希一致。

*小方工作室 · Penna · 构建与验收 · 1.6.0 · 2026-12-04*








