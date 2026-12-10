# Penna · 小方工作室文字处理

> **小方工作室 · 出品** ｜ 立项规格 `v1.0` ｜ 2026-11-29 ｜ **M0 骨架 `0.1.0` + M1 富文本 `0.2.0` + M2 页面与目录 `0.3.0` + M3 docx 互通 `0.4.0` + M4 批注与导出 `0.5.0` + M7 样式集 `0.8.0` + 原生 docx / txt `0.9.0` + 引用体系与深色 `1.0.0` + 图片变换 `1.1.0` + 功能区 `1.2.0` + 导航窗格与页眉规则 `1.3.0` + 页脚真实域与目录更新 `1.4.0` + 真修订 `1.5.0` + 格式修订与分节 `1.6.0` + 设计与邮件 `1.7.0` + 图片裁剪 / 窗格 / 说明 / 圆角 `1.20–1.23` + 边框五档与阴影六色 `1.24` + 边框线型 `1.25` + 精确尺寸 `1.26` + 微调角度 `1.27` + 统计面板 `1.28` + 选区字数与阅读时长 `1.29` + 最近文档单条移除 `1.30` 已交付**
> 对标 Microsoft Word / LibreOffice Writer ｜ 全中文 ｜ 本地优先 ｜ 零账号 ｜ 零 AI ｜ MIT
> **Papyra 办公套件四件套之三**
> 套件分色：**Penna 靛蓝** · Soroban 翠绿 · Lanterna 橙红 · Voluma 绛红
>
> 备注：Penna（拉丁语「羽毛笔」）与英国 HR 咨询公司同名，行业不相邻，仅作记录不更名。

## 一 定位

一句话：**通用文字处理——段落样式、表格图片、页眉页脚、批注，docx 能进能出，日常文档全覆盖。**

家族分工：Penna 管「给别人看的文档」；长篇创作（章节/人物/大纲）是 Chapter 的事，纯文本是 Chit，Markdown 是 Scheda。四者边界：**Penna 是唯一管 OOXML 互通和页面级排版（纸张/页眉页脚/分页）的**。

## 二 一期范围（八件事）

1. **富文本**：段落样式（标题 1–6 / 正文 / 引用 / 代码块 / 有序无序嵌套列表）、字符样式（粗斜下删、字色、高亮、上下标）、首行缩进与行距
2. **表格**：插入 N×M、行列增删、单元格合并、斑马纹等预设样式、表内多段文字
3. **图片**：插入 png/jpg、宽度调整、对齐（左/居中/右/浮动环绕基础款）、题注
4. **页面**：纸张预设（默认 A4，含 Letter/16K）、页边距、页眉页脚（可奇偶不同）、页码（`第 X 页 共 Y 页` 格式可选）、分页符与分节符（基础）
5. **批注**：选中文字加侧边批注、回复与解决、批注列表面板跳转
6. **目录**：按标题样式自动生成、点击跳转、一键更新页码
7. **查找替换**：纯文本级（含全半角/全字匹配开关）、`Enter` 逐个跳转
8. **导出**：docx 导入导出（保真范围：段落样式/表格/图片/页眉页脚/页码）、PDF 导出、HTML 导出（保留分页与页眉页脚）、Markdown 导出（丢页面信息，诚实标注）、系统打印

配套：自动保存（1.4 秒防抖 + 30 秒兜底）、最近 20 个快照、字数统计（全文字符/不计空格/页数）、打开 200 页文档不卡。

## 三 后续分期

### 二期
- 修订模式（track changes，OOXML 修订模型——工作量相当于一个独立功能，单独立项做）
- ✅ 样式集管理（0.8.0 已完成；自定义段落样式、全篇联动、随文档保存）
- 脚注尾注、题注编号联动、交叉引用（✅ 1.0.0 已完成脚注、图 / 表题注与交叉引用；尾注仍属后续）
- 深色模式（UI 层，✅ 1.0.0 已完成）
- 邮件合并（配 Soroban 数据源——家族联动卖点）
- docx 保真升级（文本框、SmartArt 只读）

### 三期
- 多栏排版、竖排中文
- 模板库（公文/简历/合同）
- PDF 直读（借 Voluma 引擎）

## 四 技术路线

### 4.1 架构

| 层 | 选型 | 管什么 |
| --- | --- | --- |
| 编辑器 | **Tiptap（ProseMirror）**（MIT） | 富文本模型、协作架构底座——Chapter 同栈，踩坑经验直接复用 |
| 页面渲染 | 自研分页层（CSS 分页 + 测量缓存） | 纸张视图、页眉页脚、页码——ProseMirror 不管分页，这层自己写 |
| Rust penna-core | Tauri 2 | docx 读写、PDF 导出、快照、打印 |

**docx 互通方案（分两步走，诚实写清）**：

- 一期：Rust 直写直读「基础 OOXML」——用 `docx-rs`（MIT）写、`docx-rust` 读，覆盖段落/字符样式/表格/图片/页眉页脚；超出保真范围的东西（SmartArt、艺术字、修订记录）导入时降级为普通内容并**在打开时明确告知「以下 3 处高级内容已降级」**
- 兜底：检测到本机装了 LibreOffice 时，提供「高保真转换」选项（headless 进程调用 `soffice --convert-to`，MPL 许可无负担，不静态链接不并入）
- 二期再评估是否把 LibreOffice 转换作为默认

### 4.2 分工边界

- 编辑、样式、批注全前端（Tiptap）；分页测量前端跑（缓存 + requestIdleCallback 后台重排）
- docx 读写、PDF 导出（打印管线）、快照轮转、打印走 Rust
- 命令清单：`docx_import / docx_export / pdf_export / print_run / snapshot_cycle / recent_list / autosave_commit`

**红线**：不做通用 OOXML 全兼容（那是 LibreOffice 十年的活）；一期保真范围之外的导入必须降级告知，不静默丢内容。

## 五 文件格式

原生格式就是 **`.docx`**（标准 OOXML ZIP），不再自造后缀。Penna 额外写入 `word/penna.xml`，用 base64 保存 Tiptap 正文、页面设置、批注线程与段落样式快照；Word 会忽略这个未知部件，因此同一份文件既能在 Word 里正常打开，也能在 Penna 里完整恢复分页、批注和自定义样式。

```text
文档.docx
  word/document.xml     Word 正文（标题、表格、图片、页眉页脚、页码）
  word/styles.xml       OOXML 段落样式（含 PennaStyle1..N）
  word/penna.xml        Penna 原生 JSON（base64，页面/批注/样式快照）
```

`.txt` 用于纯文本导入与另存：只保留段落文本，按行拆分；页面设置、批注、图片、表格和样式不会保留。保存为 `.txt` 前应明确这是纯文本交付。

旧版 `.penna` 目录包只保留兼容读取，用于迁移老文档；新建和保存不会再产生 `.penna`。打开旧目录后另存为 `.docx` 即可完成迁移。

docx 作为交付格式与原生编辑态合一，不再需要“另存一份私有格式”。导出菜单里的 docx 副本同样能被 Word 打开，但只有“保存”会写入 `word/penna.xml` 并保留批注。

## 六 设计规范

### 6.1 家族统一（同 Voluma 口径）

圆角 6/8/12/16/999、间距 4 的倍数、玻璃层只用于顶栏/弹窗/批注面板/工具浮层、动效三档、启动页 400–800ms、欢迎页左栏 + 最近文档卡片墙（显示字数与修改时间，无封面）、深色模式二期。

### 6.2 主题色：靛蓝

| 令牌 | 浅色 | 深色（预留） |
| --- | --- | --- |
| `--bg` | `#f7f8fb` | `#131521` |
| `--surface` | `#ffffff` | `#1c1f30` |
| `--border` | `#e3e7f0` | `#2a2e45` |
| `--text` | `#1f2430` | `#eef0f8` |
| `--text-2` | `#5c6578` | `#9aa3bd` |
| `--accent` | `#3b5bdb` | `#8fa3f5` |
| `--accent-hover` | `#2f4bc0` | `#a5b6f8` |
| `--accent-light` | `#8fa3f5` | `#c3d0fa` |
| `--accent-soft` | `rgba(59,91,219,.10)` | `rgba(143,163,245,.14)` |

靛蓝与 Strata 的工作蓝 `#0f76d6` 拉开：更偏紫、更沉。只做点缀：选中态、批注标记、标题样式色板、主按钮描边；主按钮墨底白字。**纸面永远白**，批注标记用靛蓝 soft 底 + 右侧竖线。

### 6.3 编辑器特有规范

- 纸张视图：白纸 + 阴影居中，灰底 `#e9ecf2`；缩放 50%–200%
- 样式下拉：玻璃层，每项带真实样式预览（所见即所得）
- 批注：正文中靛蓝 soft 高亮，右侧面板玻璃层卡片，解决后变灰折叠
- 页眉页脚编辑：双击页眉区进入（虚线框 + 「页眉」标签），退出点正文
- 目录：插入后显示为只读块（灰底虚线框），`Ctrl+点击` 跳转
- 标尺：顶部水平标尺，段缩进拖块可拖

### 6.4 术语与文案

| 英文 | 中文 | 英文 | 中文 |
| --- | --- | --- | --- |
| Section | 分节 | Header / Footer | 页眉 / 页脚 |
| Comment | 批注 | Caption | 题注 |
| Track changes | 修订 | Style set | 样式集 |
| Mail merge | 邮件合并 | Indent | 缩进 |

降级导入提示必须列清单（哪几处、原样是什么、变成了什么）；不做「可能兼容」的模糊表述。

## 七 里程碑

| 里程碑 | 内容 | 出口标准 |
| --- | --- | --- |
| M0 | 骨架 | 启动页 + 欢迎页 + 纸张视图分页跑通（页眉页脚渲染正确） | ✅ 0.1.0 已交付 |
| M1 | 能写 | 富文本全套 + 表格图片 + 撤销重做 | ✅ 0.2.0 已交付 |
| M2 | 能排 | 页面设置 + 页码 + 目录 + 标尺 | ✅ 0.3.0 已交付 |
| M3 | 能通 | docx 导入导出保真范围达标 + 降级告知机制 | ✅ 0.4.0 已交付 |
| M4 | 能出 | 批注 + PDF/HTML/MD 导出 + 打印 | ✅ 0.5.0 已交付 |
| M5 | 发布 | 安装包 + GitHub Release + 上架 FangBox | 本地发布材料 ✅；GitHub Release / FangBox 待授权 |

一期 = M0 到 M4。

## 八 性能与验收

**性能红线**：200 页 / 10 万字文档打开 ≤ 1.5s；连续输入零感知卡顿（键入延迟 ≤ 30ms）；滚动 ≤ 16ms/帧；重排分页后台化，前台不冻结；安装包 ≤ 50MB。

**界面验收清单（节选）**：

- [ ] 纸张视图分页位置与打印 PDF 一致（偏差 ≤ 2mm）
- [ ] 奇偶页眉不同设置生效
- [ ] 页码域在增删内容后一键更新
- [ ] docx 往返：Word 保存→Penna 打开→导出→Word 打开，样式表格图片保留
- [ ] SmartArt 导入降级时有明确清单提示
- [ ] 批注解决/回复/删除状态流转正确
- [ ] 目录点击跳转准确，页码更新后无错位
- [ ] 断电自动保存测试不丢字（原子写验证）

## 九 待确认问题

1. 修订模式（track changes）确认推二期？——工作量约等于一期另一个 M，不建议挤进一期
2. LibreOffice 兜底转换「检测已安装才出现选项」是否接受，还是随包带精简转换器（体积 +300MB，不建议）？
3. 默认纸张 A4（国内）确认？Letter 需求留设置项
4. 邮件合并二期与 Soroban 联动——确认作为家族卖点写进两份 README？

## 十 可参考的软件

| 软件 | 许可 | 看什么 |
| --- | --- | --- |
| Microsoft Word | 闭源 | 手感总对标：样式下拉、批注流、页眉页脚编辑态 |
| LibreOffice Writer | MPL-2.0 | 开源 OOXML 兼容的踩坑库（headless 转换兜底也靠它） |
| Tiptap / ProseMirror | MIT | 编辑器主底座，Chapter 已验证 |
| docx-rs | MIT | Rust docx 写入底座 |
| OnlyOffice | AGPL-3.0 | 已弃用（传染许可），清单决策记录 |
| WPS | 闭源 | 中文排版习惯参考（首行缩进两字符、宋体默认） |

**许可红线**：Tiptap / docx-rs 可并入；LibreOffice 只进程调用不并入不静态链接；OnlyOffice 弃用。

## 附录 A 顶部图标条（本产品实现）

条高 40px、玻璃底。图标 20×20 线性、`stroke-width: 1.5`、圆头端点：

| 组 | 按钮 | 图标形状描述 | 快捷键 |
| --- | --- | --- | --- |
| 文件 | 打开 | 开口文件夹 | `Ctrl+O` |
| 文件 | 保存 | 软盘 | `Ctrl+S` |
| 编辑 | 撤销 / 重做 | 左弯 / 右弯箭头 | `Ctrl+Z` / `Ctrl+Y` |
| 样式 | 段落样式 | 下拉按钮：三行长短递减横线 + 右下三角 | `Ctrl+Alt+1…6` |
| 样式 | 加粗 / 斜体 / 下划线 | `B` / `I` / `U` 字形（文字处理行业通用，允许） | `Ctrl+B/I/U` |
| 样式 | 字色 | 字母 A 下有配色条 | — |
| 插入 | 表格 | 方框内十字分格 | — |
| 插入 | 图片 | 方框 + 山形 + 太阳 | — |
| 插入 | 分页符 | 一页纸 + 下方断线 + 下箭头 | `Ctrl+Enter` |
| 页面 | 页眉页脚 | 页面轮廓 + 上/下各一条虚线 | — |
| 页面 | 页码 | `#` 置于页脚位置 | — |
| 审阅 | 新建批注 | 气泡 + 加号 | `Ctrl+Alt+M` |
| 引用 | 目录 | 三条横线 + 每条后接页码点线 | — |

约束：「段落样式」为下拉按钮，展开项带真实样式预览（不是纯文字列表）；加粗/斜体/下划线三枚是**状态按钮**，开启时靛蓝 soft 底 + 靛蓝字形。窗口 < 1024px 时「引用」与「页面」合并进「更多」。

## 附录 B Penna 应用图标

**符号构图**：一张纵向纸页，右上折角（180px）；纸面三条横线，长度递减（520 / 420 / 320px）；一支笔从左下角 45° 斜跨页面，笔尖落在第三条线末端，笔杆穿过折角下方。全白线稿，笔杆可用 64px 双线勾勒出笔身轮廓。

**完整提示词**：

```
portrait page with a folded top-right corner (180px fold), three horizontal
lines on the page with decreasing lengths (520/420/320px), a pen crossing
diagonally from the bottom-left at 45 degrees with its tip landing exactly on
the end of the third line, pen body outlined with 64px white stroke;
all white line art, round caps and joins, no text.
```

**底板渐变**：`#5473e4`（提亮 12%）→ `#2f4bc0`（压暗 10%），纵向。

**简化版（16 / 24px）**：只留纸页轮廓 + 折角 + 一根斜笔，去掉三条横线中的两条；32px 起恢复家族圆点，16/24px 去掉。

**验收**：16px 下能认出「纸 + 笔」；与 Voluma 并排不混（Penna 是单页竖纸 + 斜笔，Voluma 是双页 + 缎带）。

## 十一 M0 骨架实装（0.1.0）

2026-11-26 交付第一版可运行骨架：启动页、欢迎页、A4 纸张编辑器、`.penna` 目录包读写、自动分页、页眉页脚、字数统计、自动保存与只读 MCP。M0 不包含表格、图片、批注、目录、docx 与 PDF，这些按 M1–M4 推进。

### 11.1 三态界面

- **启动页**：浅灰蓝底 + 靛蓝光晕，Penna 图标与 wordmark，820ms 后淡出进入欢迎页。
- **欢迎页**：左侧「把字写好，/ 把页排齐。」+ 新建 / 打开；右侧玻璃白「最近文档」，空态为倾斜纸页 + 入口，有记录时 2 列卡片（标题、字数、修改时间）。最近 8 份存本机 localStorage。
- **编辑器**：56px 玻璃顶栏（返回、标题、保存状态、撤销重做、段落样式、B/I/U、字数、打开、保存）；A4 白纸居中，页间距 36px；每页独立页眉与「第 N 页 / 共 M 页」页脚；底部状态栏显示字数 / 字符 / 保存状态 / 当前页 / A4 / 100% / 本地。

900×620 最小窗口复核：欢迎页左栏 262px、按钮竖排；编辑器工具条 325–575px 居中、保存按钮只剩图标；两页均无横向溢出。

### 11.2 纸张与分页

A4 采用 96dpi 像素：纸张 **794×1123**，左右边距 94、上下边距 76，版心 **606×971**，页间距 36，页距 1159。

分页不切开文档模型：`PageGaps` 扩展用 node decoration 给每页首个块加 `padding-top`，把页间距“画”在内容流上；`paginate()` 在屏外克隆编辑 DOM，逐块测量高度后计算断点并 dispatch decoration。正文只做视觉偏移，JSON 里没有分页噪声。

实测 70 段正文样张（含标题与引言共 74 块，4,782 字 / 5,631 字符）稳定分成 **8 页**，首行距页顶 **76px**，页眉 / 页脚逐页渲染，滚动到第二页时状态栏同步「第 2 页 / 共 8 页」。

### 11.3 `.penna` 目录包（0.1.0 历史，0.9.0 已迁移）

> 0.9.0 起原生保存改为 `.docx`，不再新建 `.penna`；本节保留 M0 实现记录，旧目录仅只读兼容。

```
文档.penna/
  document.json    Tiptap JSON 正文
  page.json        A4 210×297mm，边距 20/20/25/25mm，页脚模板
  comments.json    批注线程（M0 写空结构）
  media/           图片预留（0.2.0 的图片仍内嵌在 document.json）
  snapshots/       快照（M4 起使用）
```

Rust 侧 `load_package` 读 document/page 并递归抽出纯文本；`save_package` 强制绝对路径、无后缀自动补 `.penna`、同名普通文件拒绝覆盖、document/page 以 `.penna-tmp` + `.penna-bak` 原子替换。前端保存后 1.4 秒防抖自动写盘，30 秒兜底；离开未保存文档弹「继续编辑 / 不保存 / 保存并继续」。

### 11.4 自带 MCP

`Penna.exe --mcp` 启动 stdio MCP，serverInfo 为 `penna / Penna 文字处理 / 0.1.0`，4 个只读工具：

| 工具 | 作用 |
| --- | --- |
| `penna_info` | 标题、字数、字符数、段落数、字节数 |
| `penna_read_text` | 正文纯文本，可 `limit` 截断并报告 `truncated` |
| `penna_word_count` | 中文按字、英文按词的字数统计 |
| `penna_validate_package` | 校验 document.json / page.json / 纸张尺寸 / content 数组 |

示例包验证：`penna_info` 返回 4,782 字 / 5,631 字符 / 72 段；`limit=200` 正确截断；相对路径与未知工具均返回 `isError=true`。

0.4.0 起工具扩到 6 个，新增 `penna_docx_import` 与 `penna_docx_export`，见 14.4。

### 11.5 验收与已知边界

M0 自动化覆盖：启动页 → 欢迎页 → 新建 → 8 页排版 → 页边界 → 样式菜单 → 保存 → 最近文档 → 重开 → 900 布局 → 自动保存与撤销 → 离开确认。Web 构建 150 modules，主 JS 477.40 kB、CSS 21.92 kB；Rust 单测 4 passed；MCP 全工具通过。

已知边界（不掩盖）：

- 可编辑段落样式为正文 / 标题 1–3，标题 4–6、引用、代码块在 M1 补齐；工具栏暂只 B/I/U，字色、高亮、上下标在 M1。
- 分页按顶层块测量，超长单块跨页时整块下移，块内不会拆行；0.3.0 仍未做行级断页，留到后续。
- 原生打开 / 保存对话框已接 `@tauri-apps/plugin-dialog` 并配 `dialog:default` 权限，M0 自动化走测试接缝直接给绝对路径，未覆盖人工点选对话框。
- 200 页 / 10 万字性能红线属整期验收，M0 只验证 8 页；分页后台化与缓存留到 M2。

## 十二 M1 富文本实装（0.2.0）

0.2.0 把“能写”补齐：标题 1–6、引用、代码块、列表、字符样式、对齐、链接、表格和图片都进了同一张 A4 纸面，保存后随 `.penna` 往返。

### 12.1 本期能力

- **段落样式**：正文、标题 1–6、引用、代码块；样式下拉 9 项，光标落在对应块时标签同步。
- **字符样式**：加粗、斜体、下划线、删除线、行内代码、字色（8 色）、高亮（6 色）、上标、下标、链接；字号 12–30px 与宋体 / 黑体 / 楷体 / 仿宋 / 西文衬线。
- **段落格式**：左 / 中 / 右 / 两端对齐；无序列表、有序列表、引用、代码块。
- **表格**：格式条点表格图标，在 1×1–4×4 网格里选尺寸插入；光标在表内时菜单切为 8 个操作——上方 / 下方插行、左侧 / 右侧插列、删除行、删除列、切换标题行、删除表格。
- **图片**：文件选择后读入，超过 1400px 或 1.8MB 自动缩放转 JPEG；图片以 data URL 内嵌，宽度 / 高度写入节点，分页时能预留版面。
- **撤销重做**：顶栏保留撤销 / 重做，Ctrl+Z / Ctrl+Y 与工具栏按钮同一套 Tiptap 历史。

界面分工：顶栏放文档标题、撤销重做、段落样式、字数与保存；格式条放字符 / 段落 / 列表 / 表格 / 图片，1280 与 900 宽度都不横向溢出。

### 12.2 实现要点

扩展在 `src/components/DocEditor.tsx` 注册：StarterKit（heading 1–6）、Underline、TextStyle、Color、Highlight（multicolor）、Superscript、Subscript、Link、TextAlign、Table / Row / Header / Cell、DocImage、Placeholder 与 PageGaps。`src/editor/Typography.ts` 给 TextStyle 加字号与字体属性；`src/editor/DocImage.ts` 给图片节点加 `width / height`。

格式条在 `src/components/FormatBar.tsx`，弹层只用 `right: 0` 锚定，900 宽时颜色、表格菜单也不会越界。表格与图片仍是顶层块，`paginate()` 照旧在块间下落；块内不拆行。

### 12.3 验收结果（release 0.2.0）

- **富文本底座**：H4 / H5、引用、代码块、无序列表、表格、链接、高亮在真窗口渲染；3 页长文分页正确。
- **字色**：选中段落后点朱红，JSON 中 `textStyle.color=#c92a2a`。
- **段落样式**：样式菜单 9 项，段落改为标题 4 后 DOM `h4` 2 个、标签同步「标题 4」。
- **图片**：520×300 PNG 读入后 `width=520 / height=300`，渲染 520px（版心 606），未越界。
- **表格**：插入 2×2 带标题行，表内菜单 8 项；下方插行后 3 行，输入文字保留。
- **保存重开**：`.penna` 的 `document.json` 36,138 B，2 张表 / 1 张图 / 字色 / 高亮 / 链接 / 上下标 / 删除线全在；重开 3 页，表 2、图 1、H4 2。
- **回归**：M0 全流程在 0.2.0 代码上重跑通过，8 页样张、自动保存、撤销、900 布局、离开确认无回退。
- **900 布局**：格式条 scrollWidth = clientWidth = 900，最右图片按钮 826px，纸张仍 794px，无横向溢出。
- **900 弹层**：表格菜单 595–797 / 95–315，样式菜单 447–673 / 50–450，均在 900×620 内。
- **MCP / Rust**：`penna 0.2.0` 四工具全过，`issues=0`；`cargo test` 4 passed。

正式截图在 `review-0.2.0/release/`：`100-editor-m1.png`、`101-color-palette.png`、`102-style-menu-h4.png`、`103-table-menu.png`、`104-image-table.png`、`105-reopen.png`、`106-editor-900.png`、`107-table-900.png`、`108-style-900.png`。日志：`release-m1-e2e.log`、`release-m0-e2e.log`、`mcp-test.txt`、`build-release.txt`、`rust-test.txt`。

### 12.4 已知边界

- 图片内嵌为 data URL，`media/` 目录仍为空；大图会让 `document.json` 变大，抽取到 `media/` 与相对路径解析留到后续。
- 图片只支持文件选择，不做拖放 / 粘贴截图；无裁剪、旋转、环绕方式与拖动缩放。
- 表格不做合并单元格、列宽拖动、行高拖动、斜线表头；表宽固定 100%，列宽平均分配。
- 分页仍按顶层块，整张表或整张图放不下时整块下移；表格比一页还高会溢出，不做表内分页。
- 链接只存 href，不做锚点、内部文档跳转与链接卡片；点击不直接打开，避免编辑时误触。
- 没有查找替换、批注、PDF / 打印；docx 导入导出已在 0.4.0 补齐，PDF 与打印留到 M4。

### 12.5 产物（v0.2.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 3,842,560 B（3.66 MiB） | `90FC82E1C0ED27BFED9C24DCCB694DE68C2C53896D0994DBF7DC3C6D1C4179C6` |
| `Penna_0.2.0_x64-setup.exe` | 1,354,405 B（1.29 MiB） | `E42222B8E085538530C2EA8DAC1B33E05992FA08A5B9B84E5FB17E9206EC39C0` |

产物已复制到 `Penna/` 与套件根目录，`release-0.2.0.sha256` / `release-penna-0.2.0.sha256` 已写入，0.1.0 安装包保留作历史。

## 十三 M2 页面设置与目录（0.3.0，2026-11-26）

0.3.0 让文档从“能写”进入“能排版”：纸张、页边距、页眉页脚、页码位置、标尺与目录都可在纸面上调整，设置随 `.penna` 往返。

### 13.1 本期能力

- **纸张与方向**：A4 210×297、A5 148×210、B5 176×250、Letter 215.9×279.4 四种预设，纵 / 横切换，自定义宽高；状态栏显示“A5 · 横 210 × 148 mm”。
- **页边距**：上 / 下 / 左 / 右 5–80mm，实时显示版心 px；四边和超过纸张 80% 时提示“页边距过大，版心不足”，不应用。
- **页眉页脚**：页眉留空时显示文档标题；页脚可编辑，支持“第 X 页 / 共 Y 页”、X / Y、仅页码 X 三种模板；页脚随实际页数渲染。
- **页码**：显示 / 隐藏、左 / 中 / 右三种位置；关闭后整块页脚隐藏，不占版面。
- **标尺**：纸面上方水平标尺、每页左侧垂直标尺；2.5mm 小刻度、1cm 标签，版心边缘用淡绿色带标出；可关闭。
- **目录**：文首插入或更新目录，按标题 1–6 缩进，显示标题文字与页码；点击目录行滚到标题所在页顶部（留 8px 呼吸位）；目录页码随页面设置重算，正文改动后 900ms 防抖重算。
- **保存**：`PageSettings` 的纸张、边距、页眉页脚、页码位置、显示页码、显示标尺都写入 `.penna` 的 `page.json`，重开完整恢复。

实现：`src/components/PagePanel.tsx` 面板；`src/editor/DocToc.ts` 目录节点与 `insertToc / refreshToc` 命令；`src/editor/paginate.ts` 记录每个顶层块实际页号 `blockPages`；`src/components/DocEditor.tsx` 动态纸张、页眉页脚、页码、标尺、目录页码同步；`src/lib/model.ts` 增加 `PageSettings` 字段与 `PAPER_PRESETS`。

### 13.2 开发中修复的问题

- **目录页码落后一页**：目录插入后自身占高，原 `makeTocItems` 用旧的 `blockPages` 得 1/1/1/1/2/2。改为测量 DOM 中 h1–h6 相对第一张 `.page-card` 的实际 top，再按页高 + 页间距换算；`blockPages` 只作兜底。
- **刷新命令不生效**：`editor.commands.updateAttributes` 只改当前选区节点，目录在文首、选区在标题后，页码一直不变。`DocToc.refreshToc` 改为遍历全文档所有 `docToc` 节点，用 `setNodeMarkup` 批量写 `items`。
- **改纸张后页数不收敛**：`PagePanel` 应用后调用的 `syncTocNumbers` 闭包仍持有旧 `metrics`，按 A4 重排 A5 内容，页卡只画 3 页而标题已到第 5 页。改为在 `DocEditor` 的页面变化 effect 中以新 metrics 延迟同步；面板不再直接调用旧闭包。
- **横向 A5 被识别成自定义**：页面面板初始化只按“宽 × 高”比对预设，横向 A5 的 210×148 不匹配 148×210，重新应用后退化成“自定义”。改为预设匹配同时接受宽高互换。
- **目录跳转只滚进视口**：`selection.scrollIntoView()` 只保证标题可见，点击第 4 章后视口仍停在上一页，目录页码与落点对不上。改为按标题坐标找所在 `.page-card`，把该页顶对齐到视口并留 8px 呼吸位；A5 横排下 `scrollTop=2400`，第 5 页顶对齐。
- **900 面板溢出**：900×620 下页面面板 543px 内容超过 500px 可视高，底部“应用页面”被卷走。新增短视口紧凑样式，面板 486px 全展示、无滚动。

### 13.3 验收结果（release 0.3.0）

- **A4 目录**：3 页、6 个标题，目录 `1 / 1 / 1 / 2 / 2 / 3` 与标题实际页完全一致；H1 与 H2 缩进正确。
- **A5 横排**：210×148、边距 18/18/20/20、页眉“Papyra · 内部稿”、页码右对齐；7 页，目录 `1 / 1 / 2 / 3 / 5 / 6` 与标题实际页一致。
- **目录跳转**：点击“第 4 章”后 `paper-scroll.scrollTop=2400`，第 5 页顶对齐视口，第 4 章标题在页内约 150px 处；焦点回到编辑器。
- **保存重开**：`M2-E2E.penna` 重开仍为 A5 210×148、页眉与页码位置不变，7 页，目录页码保持一致。
- **面板尺寸**：1280×820 下 356×545（x=906、y=94）；900×620 下 328×486（x=562、y=82），scroll=client=484，右 / 底均不越界。
- **回归**：M0 骨架、M1 富文本、保存 / 最近文档 / 900 布局在 0.3.0 代码上重跑通过；控制台 0 错误。
- **构建**：Web 170 modules，主 JS 575.08 kB、CSS 33.14 kB；Tauri release、MCP 与 Rust 测试见 `BUILD.md` 第八节。

正式截图在 `review-0.3.0/release/`：`910-page-panel.png`、`911-page-a5.png`、`912-toc-jump.png`、`913-page-reopen.png`、`914-page-900.png`。日志：`m2-release.txt`、`m2-dev.txt`、`build-release3.log`、`mcp-test.txt`、`rust-test.txt`。

### 13.4 已知边界

- 分页仍按顶层块断页，超长单段、整张表或整张图放不下时整块下移，不做块内行级断页；因此 A5 竖排样张可能留出半页空白。
- 目录只识别标题 1–6，不识别自定义样式、书签或图片标题；目录行只跳转，不提供右键更新单条。
- 正文改动后的目录页码有 900ms 防抖，连续输入期间可能短暂显示旧页码；点“插入或更新目录”可立即刷新。
- 页眉页脚是全文统一，不支持分节、首页不同、奇偶页不同；页码不支持起始页号、罗马数字或“第 X 页”自定义前后缀。
- 标尺只做视觉参考，不能拖动页边距或制表位；纸张预览不缩放，超宽纸在窄窗口出现横向滚动。
- 目录不写入 docx；页面设置写入纸张、边距、页眉页脚文本与页码域，但不支持分节、奇偶页不同；PDF 导出与打印仍在后续里程碑。
- 图片仍以 data URL 内嵌，`media/` 为空；大图会增大 `document.json`。

### 13.5 产物（v0.3.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 3,846,656 B（3.67 MiB） | `387C71E40A6E3EBC71C5F4738D5E10DDBE60626C5EF2CF8A50AC41906CBE2AC0` |
| `Penna_0.3.0_x64-setup.exe` | 1,358,222 B（1.30 MiB） | `8BFAF56239C01B806E84E2E7C7360A0CB21D6867BE9F22B4187D676EB845D4F0` |

产物已复制到 `Penna/` 与套件根目录，`release-0.3.0.sha256` / `release-penna-0.3.0.sha256` 已写入；0.2.0 安装包保留作历史。

## 十四 M3 docx 导入导出（0.4.0，2026-11-26）

0.4.0 让 Penna 的纸面能进能出：`.docx` 读成 Tiptap 文档，`.penna` 写成带样式、表格、图片、页面设置和页眉页脚的 Word 文件。超出保真范围的内容逐项列清单，不静默处理。

### 14.1 本期能力

- **入口**：`DocEditor` 顶栏一个“docx 导入 / 导出”按钮，下拉两项——导入替换当前文档、导出当前纸面；导入前若有未保存改动，走离开确认。
- **导入**：解 zip 读 `word/document.xml` 与 rels，识别标题 1–6、正文段落、加粗 / 斜体 / 下划线 / 删除线、字色 / 字号 / 字体、表格（含横向 colspan）、图片（EMU→px，转 data URL）、纸张尺寸 / 页边距、页眉页脚文本；返回 Tiptap JSON、page、标题、纯文本与降级清单。
- **导出**：自写最小 OOXML 包，含 `[Content_Types].xml`、rels、`document.xml`、`styles.xml`、core/app、header1/footer1 与 media；支持标题 1–6、段落对齐、字符 marks、表格、图片、纸张与边距、页眉页脚及 PAGE / NUMPAGES 域。
- **降级告知**：导入扫描 SmartArt / 艺术字、文本框、公式、修订、OLE、批注、域、图表；导出对引用块、代码块、项目 / 编号列表、目录、超链接、外部图片、纵向合并、未支持节点给 warnings。弹窗逐项显示类型、处数与说明；全保真时只出绿色成功 toast。
- **重挂载**：导入后用 `docKey` 强制重建编辑器，避免同组件只读一次 `initialDocument` 导致纸面仍是旧内容。
- **MCP**：新增 `penna_docx_import` 与 `penna_docx_export`，工具总数 6 个，见 14.4。

实现：`src-tauri/src/docx.rs` 约千行，命令在 `lib.rs` 注册；前端入口在 `src/components/DocEditor.tsx`，流程与弹窗在 `src/App.tsx`，类型与文件选择器在 `src/lib/tauri.ts`，样式在 `src/theme.css`。

### 14.2 开发中修复的问题

- **修订计数误报**：`scan_degradations` 用前缀匹配 `<w:ins`，把表格边框 `<w:insideH` 当成 4 处修订。改为精确匹配 `<tag>` / `<tag ` / `<tag/>`。
- **导入后仍是旧内容**：`DocEditor` 只在构造时读 `initialDocument`，同组件换文档不重置。App 增加 `docKey` 并作为 `<DocEditor key={docKey}>`，`createDocument / openAt / importDocxAt` 递增。
- **页眉未写入**：`section_xml` 原先按 `ctx.rels` 是否为空决定是否写 header/footer reference，无图片时页眉引用被漏。改为固定写引用，再由 `page.header / showPageNumber` 决定内容。
- **降级项重复**：扫描阶段已记录“文本框”，段落解析又追加一条，弹窗出现两条同类型。删除解析侧的重复记录。
- **菜单关不掉**：docx 菜单只切换按钮，点空白或按 `Esc` 不关闭。补 `mousedown` 外部点击与 `Escape` 监听。
- **导出被当成离开**：`handleExportDocx` 原包在 `guard()` 里，文档有改动时点导出先弹“离开确认”。导出不离开文档，改为直接执行。
- **文案含糊**：导出标题由“未写入”改为“已降级”，导入说明改为“已逐项列出，不静默处理”，与真实行为一致。

### 14.3 验收结果（release 0.4.0）

- **导出**：从 `M1-E2E.penna` 导出 `M3-M1-export.docx`，11,814 B，4 项 warning——引用块 1、代码块 1、项目列表 1、超链接 1；弹窗逐项可读。
- **导入**：同一 docx 读回 3 页，标题 `M3-M1-export`、`path=null`、`dirty=true`；节点计数 heading 4、paragraph 47、table 2 / row 6 / cell 15、image 1；无降级 warning，绿色成功 toast。
- **图片与版式**：第 3 页图片 520×300 完整渲染；纸张 A4 210×297、边距 20/20/25/25、页脚“第 页 / 共 页”随页数显示。
- **降级样本**：注入 SmartArt / 艺术字与文本框的 `M3-降级样本.docx` 导入后弹窗 2 项，均带类型、处数与说明。
- **保存重开**：降级样本导入后保存为 `M3-导入.penna`，重开 3 页、正文 1,642 字符，逐字与保存前一致；标题恢复 `M3-导入`，`dirty=false`。
- **900 布局**：900×620 下 docx 菜单 238×108，x=569、y=50、right=807、bottom=158，不越界；`Esc` 可关闭。
- **回归**：M0 骨架、M1 富文本、M2 页面设置与目录在 0.4.0 release 上重跑通过；控制台 0 错误。
- **Rust / MCP**：`cargo test --release` 6 passed；MCP 6 工具全过，`penna_docx_import` 读 1,555 字符、`penna_docx_export` 写 11,814 B。
- **构建**：Web 170 modules，主 JS 579.04 kB、CSS 34.85 kB；Tauri release 2m58s，NSIS 1.44 MiB。

正式截图在 `review-0.4.0/`：`930-docx-menu.png`、`931-docx-export-warning.png`、`932-docx-imported.png`、`933-docx-degrade.png`、`934-docx-saved.png`、`934-docx-saved-image.png`、`935-docx-900.png`。日志：`m3-release.txt`、`m0-release.txt`、`m1-release.txt`、`m2-release.txt`、`mcp-test.txt`、`rust-test-release.txt`、`build-release.log`。

### 14.4 自带 MCP（0.9.0）

`Penna.exe --mcp` 的 serverInfo 为 `penna / Penna 文字处理 / 0.9.0`，7 个工具：

| 工具 | 作用 |
| --- | --- |
| `penna_info` | 标题、字数、字符数、段落数、字节数 |
| `penna_read_text` | 正文纯文本，可 `limit` 截断并报告 `truncated` |
| `penna_word_count` | 中文按字、英文按词的字数统计 |
| `penna_validate_package` | 校验正文、纸张尺寸与 content 数组 |
| `penna_comments_list` | 读取 `.docx` 内嵌批注线程与解决 / 回复状态 |
| `penna_docx_import` | 读 `.docx`，返回文档 JSON、页面、标题、纯文本与降级清单，不写文件 |
| `penna_docx_export` | 把文档导出为 `.docx` 副本，返回字节数与降级清单，只写 `output` 指定路径 |

示例文档验证：`penna_info` 1,204 字 / 1,420 字符 / 45 段；`penna_comments_list` 2 条；`penna_docx_import` 读 1,555 字符；`penna_docx_export` 写 11,814 B、4 warnings；相对路径与未知工具均 `isError=true`。

### 14.5 已知边界

- **未在真实 Word 中打开验证**：本轮验收是本应用导出→本应用导入的闭环，加一个合成降级样本；没有用 Word 2016 / 365 实际打开再保存，复杂样式、页码域和图片锚定仍可能被 Word 重排。
- **标题识别**：按 `pStyle` 的 Heading 1–6 / 大纲级别识别，自定义样式名与直接加粗伪标题不还原为标题。
- **降级内容只保证告知**：SmartArt / 艺术字、文本框、公式、修订、OLE、批注、域、图表不重建，框内文字与形状可能只保留可读部分或为空；弹窗会列出，不保证内容完整。
- **列表与块样式**：项目 / 编号列表导出为文本前缀或缩进，Word 中不能续编；引用块按缩进、代码块按等宽文本，样式标记丢失。
- **超链接与目录**：链接文字保留、地址不写入；目录导出为占位段，需在 Word 中重新插入目录域。
- **表格**：只写横向合并（colspan），纵向合并不写入；列宽平均分配，行高不控制；表宽固定 100%。
- **图片**：只嵌入 data URL；外部路径图片跳过并 warning；不做浮动环绕、题注、裁剪或旋转。
- **页面**：写纸张、边距、页眉页脚文本与 PAGE / NUMPAGES 域；不支持分节、首页不同、奇偶页不同、多栏、竖排。
- **文件与批量**：只接受本机绝对路径，不做拖放、批量转换或目录监听；导入替换当前文档，不做追加。

### 14.6 产物（v0.4.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,186,624 B（3.99 MiB） | `04D93FEFAC34F48D59B58F237D2FF898EC57B63567D70F6EEE8090AE9D143284` |
| `Penna_0.4.0_x64-setup.exe` | 1,513,265 B（1.44 MiB） | `8CF81879F75CD39607D77EF07A3B5288FEEDF111EF9E45B62AF6D1A4D020EE59` |

产物已复制到 `Penna/` 与套件根目录，`release-0.4.0.sha256` / `release-penna-0.4.0.sha256` 已写入；0.3.0 安装包保留作历史。

## 十五 M4：批注、PDF / HTML / Markdown 与打印（0.5.0）

### 15.1 批注模型与持久化

批注不塞进正文段落，而是“正文标记 + 独立线程”两层：

- 正文用 Tiptap Mark `comment`，attrs 只有 `commentId` 与 `resolved`；文字本身不复制、不移动。
- 线程存 `.penna/comments.json`，形状 `{ "threads": CommentThread[] }`；单条线程含 `id / quote / body / resolved / createdAt / replies`，回复含 `id / body / createdAt`。
- 保存走 `write_atomic`，`comments.json` 字节计入包总大小；重开时 `read_package` 同时恢复 `document.json / page.json / comments.json`。
- 删除批注会同时移除正文 Mark 与线程；解决/重开会重写 Mark 的 `resolved`，所以纸面高亮与侧栏状态不会分叉。
- docx 不写批注线程与批注标记。导出 docx 时，只要存在批注，降级弹窗就追加一项“批注 · N 处”，说明批注只保存在 `.penna`。

### 15.2 批注侧栏与交互

- 顶部工具条新增批注按钮，未解决数量以橙色角标显示；点纸面已有批注会直接打开侧栏并定位线程。
- 侧栏顶部是选区引用 + 输入框；只有选中文字才能添加，正文与输入都限制 500 字。添加后立刻写入线程并给选区打 Mark，不打断当前排版。
- 线程按“待处理优先、时间倒序”排列；待处理橙色、已解决灰色；正文 Mark 同步为琥珀高亮 / 灰底虚线。
- 点线程会选中对应的正文范围并平滑滚动到可视区；支持回复、解决、重新打开；删除是“删除 → 确认删除”两步。
- 批注面板、页面设置、导出菜单互斥，同一时间只开一个浮层，避免右侧互相遮挡；`Esc` 关面板，`Ctrl+P` 直接打印。

### 15.3 PDF / HTML / Markdown 与打印

- **HTML**：用当前分页结果 `blockPages` 把顶层块分到每一张固定纸张，输出单文件 HTML；纸张宽高、四边距、页眉、页脚、页码、页眉页脚线全部保留，表格 / 图片 / 目录 / 字符样式沿用导出 CSS。屏幕上是带阴影的纸页，打印时 `@page size` 与纸面一致、零额外页边。本轮 3 页、22,167 字符、24,671 B，批注标记已剥离，不写入 `data-comment-id`。
- **PDF**：把同一份分页 HTML 写到临时文件，调用本机 Edge `--headless=new --print-to-pdf`，使用独立临时 profile；轮询目标文件最长 12 秒，拿到稳定文件后结束进程并清理临时 HTML / profile。本轮 3 页、408,158 B，页面 594.96 × 841.92 pt（A4）。
- **Markdown**：从 Tiptap JSON 直接转，保留标题 1–6、粗斜删除线、行内代码、链接、引用、有序/无序列表、代码块、表格、图片 data URL 与目录；页面尺寸、页眉页脚、绝对位置丢失。本轮 15,353 B。
- **打印**：隐藏 iframe 载入同一份分页 HTML，等图片就绪后调用 `print()`，1.2 秒后移除 iframe；入口在导出菜单“打印”，也可 `Ctrl+P`。
- 批注不进入 PDF / HTML / Markdown / 打印；有未解决批注时导出成功提示会写明“N 条未解决批注未随文导出”，不静默丢内容。

### 15.4 验收结果（release 0.5.0）

- **批注创建**：选中“四、块级样式”添加第一条，线程 1 条、正文 Mark 1 个，引用文字正确；第二条落在“五、字符样式”。
- **回复 / 解决**：给第一条回复“已确认，下版补上备注列。”后解决；线程 `resolved=true`、正文 Mark 同步 `resolved=true`，另一条仍待处理。
- **持久化**：保存为 `M4-批注.penna` 后重开，2 条线程、2 个 Mark、1 条回复、1 条待处理全部恢复，标题 `M4-批注`。
- **docx 降级告知**：带 2 条批注导出 docx，弹窗共 6 处，其中“批注 · 2 处”明确写出未写入 docx；其余 4 项为引用块 / 代码块 / 项目列表 / 超链接。
- **HTML / PDF / Markdown**：HTML 页数与分页一致（3 页），含页眉与“第 1 页 / 共 3 页”，不含应用界面与批注标记；PDF 以 `%PDF` 开头、3 页、408,158 B，渲染第 1 / 3 页均含表格、图片与页脚；Markdown 标题层级与表格完整。
- **打印**：导出菜单点“打印”后生成 1 个隐藏 iframe，HTML 载入完成并调用 `print()`，随后 iframe 自动移除。
- **900 布局**：900×620 下批注面板 296×550，x=594、y=60、right=890、bottom=610，不越界；导出菜单 262×337、bottom=387，不越界。
- **回归**：M0 骨架、M1 富文本、M2 页面设置与目录、M3 docx 互通在 0.5.0 release 上全部重跑通过；控制台 0 错误。
- **Rust / MCP**：`cargo test --release` 9 passed（含文本导出、相对路径拒绝、Edge 生成 `%PDF`）；MCP 7 工具全过，新增 `penna_comments_list` 读 2 条、待处理 1、回复 1。
- **构建**：Web 174 modules、主 JS 598.21 kB、CSS 39.50 kB；release 1m16s，NSIS 1.46 MiB。

正式截图在 `review-0.5.0/`：`940-comment-added.png`、`941-comment-reply-resolved.png`、`942-comment-reopen.png`、`943-html-export.png`、`944-comment-900.png`、`945-print-menu.png`、`946-pdf-page1.png`、`947-docx-comment-warning.png`。日志：`m4-e2e-final.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`regression/`（M0–M3）。

### 15.5 已知边界

- **批注锚点依赖正文**：删除或大段替换被批注的文字，Mark 可能消失，线程仍保留在侧栏；不做“孤立批注”自动重锚。
- **只支持文字选区**：表格单元格内的文字可批注，整块图片 / 表格 / 目录不能作为批注对象；一条批注只对应一个连续文字范围。
- **批注不进 docx**：Word 批注模型未对接；导出会告知，导入 docx 的 Word 批注也不读入。
- **PDF 依赖 Edge**：只查 Windows 的 Edge 安装路径；Edge 被卸载 / 策略禁用时 PDF 导出失败，错误会回到界面。HTML、Markdown、打印不依赖 Edge。
- **打印走系统对话框**：最终纸张、单双面、打印机由系统打印面板决定；Penna 只保证送入的 HTML 已按当前纸张分页。
- **HTML 是固定纸面**：为保真采用固定毫米宽高的纸页，不做响应式回流；超长无断点英文仍可能溢出。
- **Markdown 有损**：页面尺寸、页眉页脚、页码、绝对定位、字色 / 高亮、批注与图片宽度均不保留；图片以 data URL 写入，文件会变大。
- **HTML 与 PDF 不含批注**：批注只在 `.penna` 与界面中；导出前请自行决定是否需要把批注内容并入正文。

### 15.6 产物（v0.5.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,214,272 B（4.02 MiB） | `9828C53D4AE4BB07193587F22D539A432F4AF8D483932F41D86834A5BFF17032` |
| `Penna_0.5.0_x64-setup.exe` | 1,527,165 B（1.46 MiB） | `4659363FF45FFD28D051395AF39F7A17CDCE2B9297D6F3ECEE5C55B10515F180` |

产物已复制到 `Penna/` 与套件根目录，`release-0.5.0.sha256` / `release-penna-0.5.0.sha256` 已写入；0.3.0 / 0.4.0 安装包保留作历史。

## 十六 M5 本地发布（0.5.0）

### 16.1 发布材料

- `LICENSE`：MIT，版权署名小方工作室。
- `CHANGELOG.md`：0.1.0–0.5.0 全量变更记录。
- `release-notes-0.5.0.md`：可直接作为 GitHub Release 正文；包含功能、验收、安装、校验与已知边界。
- `Penna-0.5.0-portable-win64.zip`：便携版，含 `Penna.exe`、`LICENSE`、release notes 与校验文件；1,838,722 B，SHA-256 `78CCF8EE80C7115661674A87DBC12D38CBD0A4FBCAE3611E921F31550DDBE5ED`。
- `release-0.5.0.sha256`：exe、安装包、便携版三条校验和。

### 16.2 安装 / 卸载烟测

- 静默安装到临时目录：`/S /D=...\install-smoke`，退出码 0；`penna.exe` 4,214,272 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B。
- 安装后版本：FileVersion / ProductVersion 均为 `0.5.0`，ProductName `Penna`，CompanyName `fangstudio`。
- 启动：CDP 返回 `Penna · 文字处理` 与 `http://tauri.localhost/`。
- 卸载：`uninstall.exe /S` 退出码 0，目录删除，HKCU Uninstall 无残留项。
- 便携版：解压后 exe 哈希与发布件一致，启动正常。

完整记录在 `review-0.5.0/install-smoke.txt`。

### 16.3 代码签名与外部上架

- `penna.exe` 与安装包均为 `NotSigned`，SmartScreen 会提示未知发布者；证书未配置。
- 仓库未配置 git remote；GitHub 连接器当前仅能读取身份，仓库级操作返回授权失败，GitHub Release 未执行。
- FangBox 的上传入口、包规范与凭据未提供，上架未执行。

## 十七 M5.1：查找替换（0.6.0）

### 17.1 查找模型

- 新增 `src/editor/search.ts`：`findMatches(doc, query, { ignoreWidth, wholeWord })` 是纯函数，按 textblock 拼文本后查找，命中再映射回 ProseMirror 文档位置，替换与高亮共用同一份结果。
- 文本块内的多个 text node 会拼成连续字符串，因此加粗、斜体、下划线、颜色、链接等字符样式不会把词切断；行内图片以 `\ufffc` 占位，不参与匹配。
- 全半角开关默认开启：全角空格按空格、U+FF01–FF5E 按 ASCII 归一化；ASCII 字母统一转小写，所以查找始终不区分英文大小写。
- 全字开关默认关闭：按 `\p{L} \p{N} _` 判断词边界，`word` 不会命中 `sword` 或 `word2`；中文不受词边界影响。
- 每次查找结果带 `{ from, to }`；当前项用 `.search-hit-current` 深黄描边，其余命中 `.search-hit` 淡黄。插件在 `docChanged` 时清空旧命中，避免事务后位置错位。
- 替换当前只替换 1 处；全部替换把命中按位置逆序、在单个事务里执行，前面的位置不会因后面的替换而偏移。

### 17.2 面板与交互

- 顶栏新增搜索按钮；`Ctrl+F` / `Ctrl+H` 打开同一个面板，`Esc` 关闭。面板与批注、页面设置、导出菜单互斥。
- 查找框、替换框、全半角 / 全字匹配两个开关、上一个 / 下一个、替换、全部替换、计数与提示区。计数格式“第 N / 共 M 处”，无当前项时显示“找到 M 处”。
- `Enter` 下一个、`Shift+Enter` 上一个；命中后平滑滚动到视区中心。点“上一个 / 下一个”不会抢走输入框焦点。
- 替换框留空表示删除；提示区显示“已替换 N 处”或“没有可替换的命中”。
- 900 宽下面板固定 340 px，`right: 10`，本次实测 x=550、right=890、bottom=247，不越界。

### 17.3 验收结果（release 0.6.0）

- **全半角**：开 3 处（`Penna` / `Ｐｅｎｎａ` / `penna`），关 2 处；命中切片 `["Penna","Ｐｅｎｎａ","penna"]` 位置正确。
- **跳转**：第 1 / 3 处 → 第 2 / 3 处，`Shift+Enter` 回到第 1 处。
- **替换当前**：`quill 全半角：Ｐｅｎｎａ penna。`，剩余 2 处。
- **全部替换**：3 个 `quill`，提示“已替换 2 处”。
- **全字**：`word` 关闭 4 处、开启 2 处；全部替换得到 `W sword word2 W.`。
- **真实样本**：M1 文档查`纸张` 26 处，第 2 / 26 处定位并滚动正确；跨样式“加粗、斜体”命中 1 处；表格内“表格”命中 2 处。
- **关闭**：面板移除，`.search-hit` / `.search-hit-current` 均为 0 个；控制台 0 错误。
- **回归**：M0 骨架、M1 富文本、M2 页面设置与目录、M3 docx、M4 批注与导出在 0.6.0 release 上全部重跑通过。
- **Rust / MCP**：`cargo test` 9 passed；MCP 7 工具全过，`serverInfo.version` 为 `0.6.0`。
- **构建**：Web 176 modules、主 JS 604.25 kB、CSS 41.71 kB；release 2m55s，NSIS 1.46 MiB。

正式截图在 `review-0.6.0/`：`950-find-active.png`、`951-find-900.png`、`952-welcome.png`。日志：`m5-e2e-release.txt`、`m5-e2e-dev.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`build-frontend.log`、`regression/`（M0–M4）。

### 17.4 已知边界

- **纯文本**：不支持正则、通配符、段落格式、批注文字、页眉页脚、目录文字与图片内文字。
- **不区分大小写**：查找始终把 ASCII 字母按小写比较，没有“区分大小写”开关。
- **不跨块**：短语不能跨越段落或表格单元格；表格按单个单元格文本匹配。
- **样式继承**：替换文字继承插入位置样式，被替换文字原有的粗体 / 颜色等不保留。
- **全字只对英文 / 数字**：中文没有词边界，全字开关不会改变中文命中数量。
- **高亮不持久**：关闭面板或正文变更即清除，不写入 `.penna`，不影响导出。

### 17.5 产物（v0.6.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,216,320 B（4.02 MiB） | `2B45B6054B3A9301DDC74BF3918EB6F42DD87642E08B9A3683B28D3BA4613386` |
| `Penna_0.6.0_x64-setup.exe` | 1,529,842 B（1.46 MiB） | `41C92B6762E672AC409E5420D6449C582AED105DF623C13D0211AC9D987977EC` |
| `Penna-0.6.0-portable-win64.zip` | 1,840,822 B（1.76 MiB） | `74819756D2D2DD38196CB771D33FCF4515FD727A70CBAC2B02CBDC05D7A67C2E` |

产物已复制到 `Penna/` 与套件根目录，`release-0.6.0.sha256` / `release-penna-0.6.0.sha256` 已写入；0.3.0–0.5.0 安装包保留作历史。

### 17.6 发布材料与烟测

- `release-notes-0.6.0.md`：可直接作为 Release 正文；含功能、验收、安装、校验与边界。
- `Penna-0.6.0-portable-win64.zip`：含 `Penna.exe`、`LICENSE`、`release-0.6.0.sha256`、`release-notes-0.6.0.md`；解压后 exe 哈希与发布件一致，启动标题 `Penna · 文字处理`。
- NSIS 静默安装 `/S /D=...\install-smoke` 退出码 0；安装后 `penna.exe` 4,216,320 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B，FileVersion / ProductVersion 均为 `0.6.0`。
- 卸载 `/S` 退出码 0，目录删除，HKCU Uninstall 无残留。
- 安装版 exe 因 NSIS 写入 bundle 信息，哈希与便携版不同：`A03CE8814E0BC27996C85B2DA757587574F0516D1BBF19551A5FF70197D34897`。
- `Penna.exe` 与安装包均为 `NotSigned`；代码签名证书仍只有不受信任的自签名证书；GitHub / FangBox 外部发布未执行。

完整记录在 `review-0.6.0/install-smoke.txt`。

## 十八 M6：表格与图片增强（0.7.0）

### 18.1 功能

- **合并单元格**：ProseMirror 表格开启 `resizable` 与 `allowTableNodeSelection`；从 A 拖到 B 形成 CellSelection 后“合并单元格”启用，合并首行变为 `colspan=2`，A/B 两段文字都保留在合并单元格内。
- **拆分单元格**：选中合并单元格启用“拆分单元格”，恢复为 3 个单元格；普通单元格下按钮置灰。
- **列宽拖拽**：拖动首列边界后首列 `colwidth=[247]`；主题补齐 `.column-resize-handle` / `.resize-cursor`，导出 HTML 前移除手柄，不写入文档。
- **图片宽度**：图片设置面板提供 25% / 50% / 75% / 100% / 原始尺寸。606px 版心下 50% 写入 `width=303`、`height=175`，520:300 比例不变；切换“原始”清空宽高；再次 50% 仍按原图比例，不再变成正方形。
- **图片对齐**：图片块新增 `align` 属性（默认 center），面板左 / 中 / 右直接改节点属性；主题用 `data-align` 控制块级 margin，不再依赖段落 TextAlign。
- **插入限宽**：`pickImage` 按 `editor.view.dom.clientWidth - 2` 限宽、按原图比例缩放、默认居中；520×300 样图在 606px 版心下插入为 520×300。
- **900 宽**：表格菜单 595–797 / 95–315，图片面板靠右不越界；图片在本页可视区内完整显示。

### 18.2 关键实现

- `FormatBar` 图片面板按“图片序号”定位，而不是缓存 NodeSelection 的 `from`。工具栏点击会让 WebView 失焦并把选择落到前一段落，位置会从 74 漂到 75；改为记录第几张图片并在每次更新时遍历文档重新取位置，面板在第一次改宽后不再消失。
- 图片比例优先用节点 `width/height`，原始尺寸后回退到对应 DOM 图片的 `naturalWidth/naturalHeight`，最后才用 520:300，避免“原始 → 50%”时比例丢失。
- `pageHtml.ts` 导出 CSS 增加 `data-align` margin，文档导出移除拖拽手柄。
- Rust `docx.rs` 的 `render_image_block` 按 `align` 输出 `<w:jc w:val="left|center|right"/>`。

### 18.3 验收

- **M6 E2E**：表格选中 / 合并 / 拆分 / 列宽；图片 50% / 25% / 原始 / 50% / 左 / 中；HTML 断言 `colspan=2`、图片宽度、`data-align=center`、无手柄；docx 导出 10,987 B；新插入图片 520×300；900 宽面板不越界；控制台 0 错误。
- **回归**：M0–M5 在 dev 与 0.7.0 release 上全部重跑通过。M1 表格菜单断言由 8 项更新为 10 项（新增合并 / 拆分）。
- **Rust / MCP**：`cargo test` 9 passed；MCP 7 工具全过，`serverInfo.version` 为 `0.7.0`。
- **构建**：Web 177 modules、主 JS 607.23 kB、CSS 43.03 kB；release 1m19s，NSIS 1.46 MiB。

正式截图在 `review-0.7.0/`：`960-table-selection.png`、`961-table-merged.png`、`962-column-resize.png`、`963-image-panel.png`、`964-table-900.png`、`965-image-inserted.png`、`966-image-900.png`、`967-welcome.png`。日志：`m6-e2e-dev.txt`、`m6-e2e-release.txt`、`mcp-test.txt`、`rust-test.txt`、`build-release.log`、`regression/`。

### 18.4 已知边界

- 合并 / 拆分沿用 ProseMirror 表格模型，只处理矩形相邻选区；复杂跨行跨列合并受模型约束。
- 图片宽度按当前版心百分比写入绝对值，切换纸张后不自动重算，可重新点预设。
- 图片对齐是块级属性，只影响图片自身，不再随所在段落对齐。
- 拖拽手柄只在编辑态存在，导出 HTML / docx 均不写入。

### 18.5 产物（v0.7.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,217,344 B（4.02 MiB） | `4FF47987547B8DCA896358D4086E0C967ADA8506500243CE0177397AC844EF57` |
| `Penna_0.7.0_x64-setup.exe` | 1,530,160 B（1.46 MiB） | `B2716C62FFE96892F2D1437C5AF31018005FB9394089719433DE7914F5E594DA` |
| `Penna-0.7.0-portable-win64.zip` | 1,841,793 B（1.76 MiB） | `AEDE2852AE78B19053DF9297884D2BCB8F4C28625EED3EA968B7BDB723BC4900` |

产物已复制到 `Penna/` 与套件根目录；`release-0.7.0.sha256` / `release-penna-0.7.0.sha256` 已写入；0.3.0–0.6.0 安装包保留作历史。

*小方工作室 · Penna · 0.7.0 表格与图片增强 ｜ Papyra 办公套件 ｜ 2026-11-27*

## 十九 M7：自定义段落样式集（0.8.0）

### 19.1 功能

- **样式集**：内置「摘要」「引文」「小标题」三套示例，可新建、编辑、删除，上限 24 套；列表显示样式名、基准类型与当前文档使用段数。
- **套用**：选中一段或多段后点样式菜单中的自定义样式，正文段落自动转换为样式对应的正文 / 标题 1 / 标题 2 / 标题 3；标题也可套回正文。
- **全篇联动**：编辑样式字号、颜色、字体、行高、段前段后、粗斜体或对齐并保存后，文档内所有同编号段落立即重排，无需逐段重套。
- **随文档保存**：每个段落节点携带完整样式快照，`.penna` 重开后样式不丢；打开外部文档时，文档内已用样式自动并入本机样式簿。
- **导出保留**：HTML 写 `data-penna-style` / `data-style-name` 与内联样式；docx 生成 `PennaStyleN` 段落样式，保留字体、字号、颜色、对齐、行距、段前段后与大纲级别。
- **交互**：新建样式保存后保持选中；删除需二次确认并清理全篇同编号节点；未保存的新建样式禁用删除；样式集面板 Esc 可关。

### 19.2 关键实现

- `src/lib/styles.ts` 定义 `BlockStyle`：`base` 为 `body / h1 / h2 / h3`，字段含名称、字体、字号、颜色、粗斜体、对齐、行高、段前段后；默认样式为摘要（宋体 14px #596273、两端对齐、行高 1.7）、引文（楷体 15px）、小标题（标题 3、黑体 18px 粗体）。样式簿存 `localStorage` 键 `penna:styles:v1`，读写做字段校验与 24 条截断。
- `src/editor/DocStyle.ts` 用 Tiptap 全局属性 `customStyle` 挂在 `paragraph / heading`，解析与渲染 `data-penna-style`、`data-style-name`；`applyBlockStyle` 按选区收集文本块，用 `setNodeMarkup` 同时改节点类型与样式；`updateStyledBlocks` 全篇按 styleId 重写属性；`removeStyledBlocks` 删除样式时清节点；`collectDocumentStyles` 把文档已用样式并入样式簿。
- 对齐不写进 `styleCss`，避免与 TextAlign 的内联样式冲突；套用时把节点 `textAlign` 设为样式对齐，之后仍可单独改段落对齐，HTML / docx 以节点当前对齐为准。
- `StylePanel.tsx` 左侧列表 + 右侧表单 + 实时预览；`DocEditor.tsx` 在样式菜单加“自定义样式”区与“管理样式…”，顶栏样式标签显示当前块的自定义样式名。
- docx 导出先扫描全篇 `customStyle`，按出现顺序生成 `PennaStyle1..N`；`render_paragraph` 优先写该 `pStyle`，`styles.xml` 动态追加 `w:style`，CSS 字体映射为宋体 / 黑体 / 楷体 / 仿宋 / 等线并写入 `w:eastAsia`。

### 19.3 验收

- **M7 E2E**：摘要套到第 2–3 段后标签为「摘要」、字号 14px；面板改 15px 后 JSON 与画布同步；切回内置“正文”后 `customStyle` 清空；新建“重点”（标题 2、19px、#b42318、粗体）后节点为 `heading level=2`；新建“小注”仅保存后仍保持选中，删除后本地样式簿无残留。
- **持久化与导出**：保存 `.penna` 重开摘要 15px 与重点样式均保留；HTML 7,831 B，含摘要 / 重点名称、15px 与 `rgb(180, 35, 24)`；docx 3,955 B，`document.xml` 有 `PennaStyle1/2`，`styles.xml` 摘要为宋体、`sz=30`、`jc=both`、color `596273`，重点 `outlineLvl=1`、bold、color `b42318`、`sz=38`。
- **面板与窄屏**：1280 下 780×497.96；900×760 下 bounds left 60 / right 840 / top 131 / bottom 629，不越界；控制台 0 错误。
- **回归**：M0–M6 在 0.8.0 release 上全部重跑通过；M0 / M1 样式菜单断言由 9 项改为 12 项（3 套默认自定义样式）。
- **Rust / MCP**：`cargo test` 10 passed（新增自定义样式 docx 单元测试）；MCP 7 工具全过，`serverInfo.version` 为 `0.8.0`。
- **构建**：Web 180 modules、主 JS 619.96 kB、CSS 49.91 kB；release 3m31s，NSIS 1.47 MiB。
- **安装**：NSIS 静默安装 / 卸载退出码均 0；安装版 FileVersion / ProductVersion 0.8.0，安装版 MCP 烟测通过；卸载后目录删除、HKCU 无残留。

正式截图在 `review-0.8.0/`：`970-style-menu.png`、`971-style-panel.png`、`972-style-new.png`、`973-style-applied.png`、`974-style-panel-900.png`、`975-style-final.png`、`976-installed-welcome.png`。日志：`m7-style-dev.txt`、`m7-style-release.txt`、`mcp-test.txt`、`mcp-install-smoke.txt`、`rust-test.txt`、`build-release.log`、`regression/`、`install-smoke.txt`。

### 19.4 已知边界

- 样式只管段落与标题块，不含字符级样式；粗体 / 斜体是整段开关。
- 样式簿存本机 `localStorage`，上限 24 套；未使用的样式不随 `.penna` 跨机器，已使用的样式随节点携带。
- “基于”只决定套用后的段落类型，不是 Word 的样式继承链；字段是快照，后续改父样式不会级联。
- 对齐套用时写入段落属性，之后可单独改；导出一节点当前对齐为准。
- docx 只导出 `PennaStyleN`，导入仍还原为内置正文 / 标题，不重建样式集。

### 19.5 产物（v0.8.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,229,632 B（4.03 MiB） | `61F95EB332CAC3A48FB8CE054DA98064D769FEA685A85A07284BB7C765AE4382` |
| `Penna_0.8.0_x64-setup.exe` | 1,537,656 B（1.47 MiB） | `F085FE4DA60FB3A960671F3F8BE77C82FD7941DF04117CDA25FF43420B654844` |
| `Penna-0.8.0-portable-win64.zip` | 1,850,764 B（1.77 MiB） | `38D53A9F21309123C632D2FC2FA9EAB8A56FEB9265457E08E69792D89ABBF6EC` |

产物已复制到 `Penna/` 与套件根目录；`release-0.8.0.sha256` / `release-penna-0.8.0.sha256` 已写入；0.3.0–0.7.0 安装包保留作历史。安装版 exe 因 NSIS 写入 bundle 信息，哈希为 `E8BFF797C40D53B75C5FBE95C579AB4B1312EDBC43B803140BC937B2DB15985D`。

*小方工作室 · Penna · 0.8.0 自定义段落样式集 ｜ Papyra 办公套件 ｜ 2026-11-27*

## 二十 文档格式回归：原生 `.docx` 与 `.txt`（0.9.0）

### 20.1 变更

- **停止自造后缀**：不再新建 `.penna` 目录包，原生保存就是标准 `.docx`；无后缀路径自动补 `.docx`。
- **一份文件两种身份**：`word/document.xml` 是 Word 可读正文，`word/penna.xml` 是 base64 的 Penna 原生 JSON（Tiptap 正文、页面设置、批注线程、段落样式快照）。Word 忽略未知部件，Penna 完整恢复。
- **纯文本**：打开与另存支持 `.txt`，按行拆分段落；`.txt` 只保留文字，页面设置、批注、图片、表格与样式不保留。
- **迁移**：旧 `.penna` 目录包保留只读兼容；最近文档或直接路径打开后另存 `.docx` 即完成迁移。新建不会再产生 `.penna`。
- **界面**：欢迎页“打开文档”、说明 `.docx / .txt`；保存对话框默认 `.docx`，第二项为纯文本。

### 20.2 关键实现

- `src-tauri/src/docx.rs` 新增 `export_native_docx` / `read_native_docx`：在标准 docx ZIP 中追加 `word/penna.xml`，读取时优先取原生 JSON，缺失则回落到普通 docx 导入。
- `src-tauri/src/lib.rs` 的 `read_package` 按扩展名分派 `.docx` / `.txt`；目录路径仍走旧 `.penna` 只读兼容。`write_package` 对 `.docx` 写原生部件，对 `.txt` 写 CRLF 行文本，未知扩展名明确拒绝。
- 纯文本与 Tiptap 文档互转：写入时段落逐行、表格行以 Tab 分隔；读取时空行保留为空段落。`.txt` 无页面设置，打开时回落到 A4。
- 前端 `pickOpenPath` 过滤 docx / txt，`pickSavePath` 默认 docx 并提供 txt；`titleFromPath` 去掉任意扩展名；`DocEditor` 状态改为“已保存到本地”。
- MCP 七个工具统一走 `read_package`，可直接读 `.docx` / `.txt`，并保留旧 `.penna` 兼容；`penna_comments_list` 能从 `word/penna.xml` 读出批注线程。

### 20.3 验收

- **格式 E2E**：欢迎页显示“打开文档 / docx / txt”；`.txt` 保存 40 B，空行保留；重开 1 页、三段（文本 / 空段 / 文本）；另存 `.docx` 3,923 B，ZIP 含 `word/document.xml`、`word/styles.xml`、`word/penna.xml`；重开文本与段落结构一致；控制台 0 错误。
- **M0**：8 页 A4 文档保存为 5,863 B `.docx`，重开 8 页 4,784 字；自动保存与撤销均写入 `.docx`；900 宽无溢出。
- **M1**：表格 2、图片 1、字色 / 高亮 / 链接 / 上下标 / 删除线全部随 `.docx` 重开；文件 24,592 B。
- **M2 / M3**：A5 页面设置、页眉页脚、目录页码随 `.docx` 重开；docx 导入后另存 `.docx` 重开 3 页、1,642 字符逐字一致。
- **M4**：2 条批注、2 个正文标记、1 条回复、1 条已解决随 `.docx` 重开；导出副本明确提示不写批注线程。
- **M5 / M6 / M7**：查找替换、表格合并拆分、图片宽度对齐、自定义样式全部通过；样式集保存 `.docx` 后重开摘要 15px 与重点样式不丢。
- **Rust**：`cargo test` 12 passed（新增 docx 往返、无后缀补 docx、txt 往返、旧 `.penna` 只读兼容）。
- **docx 结构**：`M4-批注.docx` 10 个 ZIP 条目、7 个 XML 部件全部可解析，`word/penna.xml` 存在。
- **MCP**：7 工具全过，`serverInfo.version=0.9.0`；`penna_info` 1,204 字、`penna_comments_list` 2 条、`penna_docx_export` 11,814 B / 4 warnings。

正式截图在 `review-0.9.0/`：`020-welcome-format.png`、`021-txt-open.png`、`022-docx-reopen.png`、M0–M7 全量截图。日志：`m0-e2e-dev.txt`、`m1-e2e-dev.txt`、`format-e2e-dev.txt`、`m5-e2e-dev.txt`、`m6-e2e-dev.txt`、`m7-style-e2e-dev.txt`、`mcp-test.txt`、`rust-test.txt`、`docx-validation.txt`、`build-release.log`。

### 20.4 已知边界

- `.docx` 内嵌原生部件会让文件比纯 Word 文档大；当前用 base64 JSON，换取完全无损往返。
- 在 Word 中编辑并保存后，Word 会重写 ZIP 并丢掉 `word/penna.xml`；再用 Penna 打开只能按普通 docx 导入，批注与自定义样式快照会丢失。要保留原生状态，请用 Penna 保存。
- `.txt` 天生无样式、页面、图片和批注；这是格式边界，不是静默降级。
- 旧 `.penna` 目录只读；保存时请另存 `.docx`，不要覆盖旧目录。
### 20.5 产物（v0.9.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,241,920 B（4.04 MiB） | `393AEB27B140D9F8B74DE67D82BB60896CE8E316A82514904E517BAB9242FDE3` |
| `Penna_0.9.0_x64-setup.exe` | 1,542,598 B（1.47 MiB） | `15B9B034C9A7592FC8183845E50104B976C9E53054B089768A9A8D909785EC69` |
| `Penna-0.9.0-portable-win64.zip` | 1,855,114 B（1.77 MiB） | `2B8279AF3D334D3D68A5C0E7FF03D322A01A1F8B90A0B525B45A9E6032E3A4D6` |

产物已复制到 `Penna/` 与套件根目录；`release-0.9.0.sha256` / `release-penna-0.9.0.sha256` 已写入；0.3.0–0.8.0 安装包保留作历史。安装版 exe 因 NSIS 写入 bundle 信息，哈希为 `673F9447FEAB417B15C6E4C7725E1B5A9FED6426CC19DAA4F12CE16CD2A3390D`。

便携版含 `Penna.exe`、`LICENSE`、`release-0.9.0.sha256`、`release-notes-0.9.0.md`。NSIS 静默安装退出码 0；安装后 `penna.exe` 4,241,920 B、`uninstall.exe` 79,409 B、`LICENSE` 1,090 B；安装版格式 E2E 重跑通过，控制台 0 错误；安装版 MCP 7 工具全过，`serverInfo.version=0.9.0`；卸载退出码 0，目录删除，HKCU 无残留。记录在 `review-0.9.0/mcp-install-smoke.txt`。

## 二十一 1.0：脚注、题注 / 交叉引用与深色模式（1.0.0）

### 21.1 本期能力

- **脚注**：正文任意段落尾部插入上标引用，文档末尾自动生成脚注区；侧栏可新增、编辑、删除，删除引用后编号自动重排。
- **题注**：图、表两套独立编号；插入在当前段落之后，若后面已有题注则顺延，不覆盖已有内容。
- **交叉引用**：引用面板列出全部题注，一键把“图 N / 表 N”插入光标处；重排编号后所有交叉引用随目标更新。
- **引用面板**：右侧 340px 停靠，页签切换脚注 / 题注，显示编号、正文前 80 字与目标 ID；宽度 ≥1120px 时 `.paper-scroll` 自动右侧留白 356px，纸面不被面板遮挡。
- **深色模式**：顶栏日 / 月按钮切换；`document.documentElement.dataset.theme`、`penna:theme` 持久化；欢迎页、编辑页、纸张、标尺、格式栏、批注、查找、页面设置、样式集与引用面板全部覆盖。
- **导出**：HTML / PDF 补齐脚注、题注、交叉引用 CSS；docx 导出新增“脚注 / 题注 / 交叉引用”三类降级告知。

### 21.2 关键实现

- `src/editor/DocReference.ts` 定义四个 Tiptap 节点：`footnoteRef`（上标 atom）、`footnoteList`（文末脚注区 atom）、`captionLine`（题注 block）、`crossRef`（交叉引用 atom）；命令层提供 `listFootnotes / listCaptions / renumberReferences / addFootnote / updateFootnote / deleteFootnote / addCaption / insertCrossRef`。
- 题注按“图 / 表”分别计数；`renumberReferences` 先收集所有题注应有序号，再逐节点写回，避免拿最终总数比较导致前面的题注不更新；交叉引用按 `targetId` 映射目标题注编号。
- `src/components/ReferencePanel.tsx` 负责侧栏 UI；`DocEditor` 注册节点并暴露 `EditorHandle` 引用接口；`App` 增加 `dark` 状态、测试桥 `toggleTheme / isDark` 与引用命令。
- `src/references.css` 承担深色覆盖与引用样式；深色变量整体替换 `--bg / --surface / --paper / --desk / --ink / --text`，欢迎页按钮、最近卡片、纸张与面板均有独立覆盖。
- `src-tauri/src/docx.rs`：`captionLine` 写为居中加粗“图 N　正文”；`footnoteRef` 写为上标 `[N]`；`crossRef` 写为静态“图 N”；`footnoteList` 写为文末“脚注”区并逐条 `[N] 内容`；这些节点同时登记为降级项。
- `src-tauri/src/lib.rs` 的 `inline_plain_text / block_plain_lines` 同步识别四个节点，字数统计与 MCP 纯文本不再漏字。
- `src/editor/pageHtml.ts` 增加导出 HTML / PDF 的脚注、题注、交叉引用样式。

### 21.3 验收

- **1.0 E2E**：`review-1.0/e2e-1.0-run.txt` 全 PASS（脚注 1、题注 2、交叉引用、深色、持久化、保存重开、docx / HTML / PDF、900 宽、深色欢迎页、控制台 0 错误）。
- **回归**：M0、M1、格式、M2、M3、M4、M5、M6、M7 全部通过；日志在 `review-1.0/regression/`。
- **Rust**：`cargo test --release` 12 passed。
- **MCP**：7 工具全过；`serverInfo.version=1.0.0`。
- **安装版**：静默安装退出码 0；1.0 E2E、格式 E2E、MCP 全过；卸载退出码 0，目录删除，HKCU 无残留。记录 `review-1.0/install-smoke.txt`、`installed-1.0.txt`、`installed-format.txt`、`installed-mcp.txt`。

正式截图在 `review-1.0/`：`001-1.0-dark-reference.png`、`002-1.0-captions.png`、`003-1.0-light-reference.png`、`004-1.0-editor-1280.png`、`005-1.0-editor-900.png`、`006-1.0-reopen.png`、`007-1.0-welcome-dark.png`；安装版截图在 `review-1.0/installed/`。

### 21.4 已知边界

- 脚注只做“文末脚注”，不做 Word 脚注域 / 页脚注释区；在 Word 中打开表现为普通文末段落，不能续编域。
- 题注 / 交叉引用在 Penna 原生 `.docx` 内保留语义；导出普通 `.docx` 后为静态文本，重开不再自动编号。导出时会明确列出降级项。
- 深色模式只覆盖 UI 与纸面，导出的 HTML / PDF 固定浅色纸面。
- 修订模式、邮件合并、文本框 / SmartArt 高保真、尾注、多栏与竖排仍未实现。

### 21.5 产物（v1.0.0）

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `Penna.exe` | 4,250,624 B（4.05 MiB） | `1AD0CA4D7E379C4AF1E5BED690AEFEEA5FD1DD09954A17ED350EB59C4AB3FABD` |
| `Penna_1.0.0_x64-setup.exe` | 1,549,131 B（1.48 MiB） | `B3ADCD3174FFC9BAF6BA389A8199D08B1C06A7CA2F07C34D10DAE0408410E15F` |
| `Penna-1.0.0-portable-win64.zip` | 1,862,782 B（1.78 MiB） | `248B93C2711AE2A87DAA48E0FF0324C3D7F18BCA6CD0C0521C9B138B2F117337` |

产物已复制到 `Penna/` 与套件根目录；Penna 目录内写入 `release-1.0.0.sha256` / `release-penna-1.0.0.sha256`，套件根目录用 `release-penna-1.0.0.sha256` 与 `release-notes-penna-1.0.0.md` 避免与 Soroban 同名；0.3.0–0.9.0 安装包保留作历史。安装版 exe 哈希为 `5847611A38CF0E3FF60EED555D8499AB03256A975095B41432AF052A991A8A88`。

便携版含 `Penna.exe`、`LICENSE` 1,090 B、`release-1.0.0.sha256` 170 B、`release-notes-1.0.0.md` 2,295 B；解压后 exe 哈希与发布件一致。

*小方工作室 · Penna · 1.0.0 引用体系与深色模式 ｜ Papyra 办公套件 ｜ 2026-11-28*

## 二十二 1.1.0 图片旋转与翻转（2026-11-28）

### 22.1 新增能力

- 图片设置弹层新增旋转与翻转：逆时针 / 顺时针 90°、水平翻转、垂直翻转、还原原图方向。
- 变换直接烘焙进像素：用 Canvas 重绘后替换 `src`，同时保留 `originalSrc` 供「还原」使用，不依赖 Word 不支持的自由变换。
- 旋转后按新的自然宽高重算 `width / height`；90° 时宽高互换，保持版面上的占位不被拉伸。
- 节点新增 `rotation / flipH / flipV / originalSrc` 属性；写 `.docx` 时仍只嵌入当前烘焙后的图片，`wp:extent` 与屏幕宽高一致。

### 22.2 验收

| 项 | 结果 |
| --- | --- |
| 构建 | `npm run build` PASS（184 modules） |
| 变换烟测 | `scripts/e2e-image-transform.mjs` **13 PASS / 0 FAIL**：旋转 90° 后 DOM 宽高 200×333、图片自然尺寸 240×400、水平翻转叠加、还原回原图、控制台 0 错误 |
| docx 回读 | 导出 101,863 B；`wp:extent` = 1,905,000×3,171,825 EMU，内嵌 `word/media/image1.png` 像素 240×400，与屏幕旋转后一致 |
| 截图 | `review-features/penna-image-transform.png` |

*小方工作室 · Penna 1.1.0 · 功能补齐版 ｜ 2026-11-28*

## 二十三 1.3.0 导航窗格与页眉规则（2026-11-29）

### 23.1 新增能力

- **文档导航窗格**：左侧按正文 Heading 1–6 实时抽取层级大纲树，层级缩进正确，支持单节点展开 / 折叠与全部展开 / 折叠；点击条目滚动定位到对应标题并高亮当前章节，滚动时随视口自动反选；正文新增 / 删除 / 改级 / 改文字后树实时刷新；无标题时显示空状态引导文案；窗格可收起，收起后编辑器宽度自适应、无横向溢出。
- **页眉 / 页脚编辑**：页面设置面板补齐默认页眉、首页页眉、偶数页页眉输入；支持「首页不同」（`titlePg`）与「奇偶页不同」（`evenAndOddHeaders`）两条真实规则，未启用的规则输入禁用而非隐藏；规则写入 `.docx` 的 `sectPr` / `settings.xml` 与 header 部件关系，重开（自有导入 + OOXML 结构回读）后页眉内容与规则保留。
- **MCP**：新增 `penna_outline` 读取标题大纲树；`penna_info` 返回页眉规则与文本摘要。

### 23.2 验收

- `npm run build` PASS：185 modules，CSS 68.33 kB（gzip 13.58 kB），JS index 646.31 kB（gzip 205.17 kB），`tsc` 0 错误。
- `scripts/e2e-1.3.mjs` 34 PASS / 0 FAIL：大纲节点数量与层级、折叠 / 展开可见节点数、点击定位滚动位置与当前高亮、编辑后 1.5s 内出树、清空标题空状态、页眉导出后解压校验 `word/header*.xml` 与 `sectPr`（`titlePg`）、`settings.xml`（`evenAndOddHeaders`）、再导入回读页眉文本与规则。
- 回归 `e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0 / e2e-1.2 / e2e-image-transform / mcp-smoke` 全 0 FAIL；原生 Word COM 重开 `1.3-headers.docx`：`DifferentFirstPageHeaderFooter` 与 `OddAndEvenPagesHeaderFooter` 均为真，默认 / 首页 / 偶数页页眉文本读回一致。

*小方工作室 · Penna 1.3.0 · 导航窗格与页眉规则 ｜ 2026-11-29*

## 二十四 1.4.0 页脚真实域与目录更新（2026-11-29）

### 24.1 新增能力

- **页脚真实 PAGE / NUMPAGES 域**：页脚支持三种模式——「第 X 页 / 共 Y 页」「仅页码」「关闭」，在页面设置面板分段切换、可关闭。编辑器内按当前页 / 总页数显示预演值；落盘 `.docx` 时写入标准 OOXML 域（`fldChar begin` / `instrText " PAGE "`（或 `" NUMPAGES "`）/ `fldChar separate` / 缓存结果 / `fldChar end`），不把预演数字固化成静态文本；Word 打开后由 Word 自行重算页码与总页数。旧静态页脚文档导入时按 footer 部件内是否含 NUMPAGES / PAGE 域回判模式。
- **目录更新做成真实动作**：已有目录不再是静态块。标题增 / 删 / 改后，点击引用页签「更新目录」按当前大纲与分页重新生成条目文本、层级与页码；面板提示「目录页码已更新 · N 个标题」；无标题时「插入目录 / 更新目录」按钮禁用。
- **MCP**：`penna_info` 的页眉摘要增加 `footer` / `footerMode`（`both` / `page` / `none`）；顶层增加 `tocItems` 目录条目数。

### 24.2 验收

- `npm run build` PASS：185 modules，CSS 68.39 kB（gzip 13.60 kB），JS index 646.88 kB（gzip 205.41 kB），`tsc` 0 错误。
- `scripts/e2e-1.4.mjs` 33 PASS / 0 FAIL：两种页脚模式导出后解压 `word/footer1.xml` 断言 `fldChar` begin / separate / end 与 `instrText` PAGE / NUMPAGES；关闭模式无 footer 部件与 `footerReference`；自有导入回读 `footerMode` 与页脚模板；目录插入、改标题后点更新目录，条目文本刷新、页码跟随、条目数反馈正确，无标题时按钮禁用。
- 原生 Word COM 重开：both 页脚域 2 个，代码 `PAGE | NUMPAGES`，文本「第 1 页 / 共 8 页」；纯页码页脚域 1 个，代码 `PAGE`，文本「1」。
- 回归 `e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0（37）/ e2e-1.2（25）/ e2e-1.3（34）/ e2e-image-transform（13）/ mcp-smoke` 全 0 FAIL。
- 截图 `review-1.4`：页脚两种模式、目录更新前后各一张，1600×1000 与 900×760 两套尺寸。

*小方工作室 · Penna 1.4.0 · 页脚真实域与目录更新 ｜ 2026-11-29*

## 二十五 1.5.0 真修订模式（2026-11-30）

### 25.1 新增能力

- **插入 / 删除可追踪**：开启修订后，新增内容记为插入修订（下划线），被删内容保留为删除修订（删除线）而不是直接消失；每条修订带作者与时间戳（精确到分钟，同秒内多条给稳定 id）。
- **真实按键链路**：修订开启时直接键入生成插入修订（连续字符合并为同一条），退格 / Delete 把字符转为删除修订（原文保留），粘贴按插入处理；修订关闭时走正常编辑，不产生修订。
- **接受 / 拒绝**：支持接受当前 / 拒绝当前与接受全部 / 拒绝全部；接受删除即真正移除，拒绝删除即恢复原文，接受插入转为正文，拒绝插入即移除；全套操作可撤销，一次操作一条历史。
- **修订列表**：逐条列出类型、作者、时间与摘要文本，点击跳转到该处并选中高亮；列表与正文修订数量实时一致。关闭修订后回到正常编辑，不再产生新修订，已有修订仍可见、仍可接受 / 拒绝。作者名可在设置中指定，默认取系统用户名。
- **标准 docx 落盘**：导出 `word/document.xml` 用 `w:ins`（内含 `w:r`）与 `w:del`（内含 `w:delText`），属性含 `w:id` / `w:author` / `w:date`（ISO8601 带毫秒 / 时区）；导入从 `w:ins` / `w:del` 恢复修订标记、作者与时间，重开文档修订仍在、仍可接受 / 拒绝。Word 原生可回读修订计数、类型、作者与日期。
- **MCP**：`penna_info` 增加修订摘要 `revisions`（`insertions` / `deletions` / `authors` / `total`）；新增只读工具 `penna_revisions_list`，列出 `id` / `type` / `author` / `date` / `text` 摘要。

### 25.2 验收

- `npm run build` PASS：187 modules，CSS 69.44 kB（gzip 13.82 kB），JS index 657.01 kB（gzip 208.36 kB），`tsc` 0 错误；`cargo test` 13 passed / 0 failed。
- `scripts/e2e-1.5.mjs` 57 PASS / 0 FAIL：欢迎页版本串 1.5.0、开修订→插入两段→删除两段→列表条数与类型→逐条跳转→接受当前→拒绝当前→接受全部→拒绝全部（各断文本结果）→真实键盘键入合并为 1 条插入修订→退格产生 1 条删除修订且原文仍在→关闭修订后键盘键入不新增修订→导出解压读 `w:ins` / `w:del` 的 id / author / date→再导入恢复修订→Word COM 计数 / 类型 / 作者 / 日期→AcceptAll 后正文比对→四处 exe FileVersion 与哈希断言。
- 原生 Word COM 重开：`Revisions.Count = 4`，类型 `[1, 1, 2, 2]`，作者与日期回读一致；`AcceptAllRevisions` 后正文等于全部接受的期望值。
- 回归 `e2e-m0 / e2e-m1 / m2 / m3 / m4 / m5 / m6 / m7-style / e2e-1.0（37）/ e2e-1.2（25）/ e2e-1.3（34）/ e2e-1.4（33）/ e2e-image-transform（13）/ mcp-smoke` 全 0 FAIL。
- 截图 `review-1.5`：修订开启态、修订列表面板、接受 / 拒绝后状态、关闭修订正常编辑，1600×1000 与 900×760 两套尺寸。

## 二十六 1.6.0 格式修订与分节（2026-12-04）

### 26.1 新增能力

- **字符格式变更修订（`w:rPrChange`）**：修订开启时，加粗、字色、字号、字体等格式命令不再直接改格式，而是先快照旧格式再应用新格式并挂一条格式修订；接受剥离标记保留新格式，拒绝回滚旧快照。docx 里 run 外层 `w:rPr` 写新格式、内层 `w:rPrChange` 携带旧格式，导入可还原。
- **段落标记块级修订**：Enter 拆分段落时，新段落的段落标记记为插入修订（`pPr/rPr/w:ins`）；段落可标为删除修订（`pPr/rPr/w:del`），接受删整段、拒绝清标记保留段落。接受 / 拒绝与字符修订共用一次事务、一条历史。
- **真内置段落样式**：`styles.xml` 补全 Normal、Heading1–3、Quote、ListParagraph（name / basedOn / next / qFormat / pPr / rPr）；段落 `styleId` 导出写 `w:pStyle`、导入读回，样式面板可直接套用。
- **分节符**：支持多 `<w:sectPr>`（前节嵌在段落 `pPr`、末节在 `body`），连续分节 / 下一页；各节可独立页眉页脚引用，`w:pgNumType w:start` 控制页码起点，导入回读分节类型与页码起点。
- **窄窗口功能区自适应**：≤1000px 时功能区分组收缩，大按钮降为图标、文字标签隐藏并保留 title，组间分隔线收窄；页签改为可横向滑动的胶囊行，窄宽隐藏右侧品牌字。
- **MCP**：`penna_info` 增加 `styles`（样式 id / 中文名 / 段落数）与 `sections`（节数）；新增只读工具 `penna_styles_list`。

### 26.2 验收

- `cargo test`：16 passed / 0 failed（含格式修订、段落标记、内置样式与分节往返）。
- `scripts/e2e-1.6.mjs`：52 PASS / 0 FAIL；Word COM 回读分节数、段落数、逐节页眉文本与段落样式名均可读。
- 已知边界：分节尚未为每节生成独立 headerN / footerN 部件；跨整段删除的段落标记合并语义未完整建模。

## 二十七 1.7.0 设计与邮件（2026-12-04）

### 27.1 新增能力

- **设计页签**：任意文字水印（内置「机密 / 草稿 / 内部资料」预设，可调颜色、透明度 10%–90%、平铺），导出真实 VML 页眉水印（`v:shape` + `v:textpath`）；页面边框无 / 方框 / 阴影 / 双线四种，支持 0.5–6 pt 粗细与颜色，导出 `w:pgBorders`；页面颜色导出 `w:background w:color`；经典 / 现代 / 暖纸 / 素墨四套主题一键套用页面颜色与边框色，主题名随文档保存。
- **邮件页签**：读取标准 `.csv`（支持 BOM、CRLF、引号内逗号与双引号转义），自动解析字段名与数据行；字段以 `«字段»` 插入正文，支持多个字段混排；可逐条切换收件人实时预览；指定输出文件夹后按行批量生成标准 `.docx`，文件名格式 `标题-序号-姓名.docx`。
- **兼容**：文档格式仍为标准 `.docx / .txt`，无自造后缀。

### 27.2 验收

- `scripts/e2e-1.7.mjs`：23 项断言全通过（版本串、设计四组控件、页面设置回填、docx 内 `w:background` / `w:pgBorders` / VML 水印、CSV 字段解析、预览替换、批量 2 份 docx 内容校验、三处 exe 版本与哈希一致、控制台 0 错误）。
- 发布件：`Penna_1.7.0_x64-setup.exe`、`Penna-1.7.0-portable-win64.zip`，校验值见 `release-1.7.0.sha256`。

*小方工作室 · Penna 1.7.0 · 设计与邮件 ｜ 2026-12-04*

## 功能补全：目录导出为真实 Word 域（2026-12-06）

- 导出 `.docx` 时 `toc` 节点不再写「导出后请在 Word 中更新目录」占位段，改为真实域 `w:fldSimple w:instr=" TOC \o "1-3" \h \z \u "`，并在 `word/settings.xml` 追加 `<w:updateFields w:val="true"/>`，Word 打开即提示更新目录。
- 新增 `document_has_toc()` 递归检测任意层级目录节点；settings 关系与 Content_Types 判定由「奇偶页」扩展为「奇偶页或含目录」。
- 单测 `exports_toc_field_and_update_settings` 断言 `document.xml` 含 `w:fldSimple` 与 `TOC \o "1-3"`、`settings.xml` 含 `w:updateFields`，`cargo test` 通过。
- 重建产物：`Penna_1.13.0.exe`（SHA-256 `E48ACD13F0AAF2E24CD77DFE1AE69E6D1FEFCFFED2257DC7D3011272C831F1B9`）、`Penna_1.13.0_x64-setup.exe`（`B6F05DFDA0A97B41B4714228669C2B63AD5102B3731529AD873358335CC0951A`）。

### 批注导出到 docx（同日第二刀）

- 导出时把 `comments.threads` 写成标准 `word/comments.xml`，正文中带 `comment` 标记的文字包上 `w:commentRangeStart / w:commentRangeEnd / w:commentReference`，`[Content_Types].xml` 与 `document.xml.rels` 同步补 comments 条目。
- 同一批注跨多个相邻 run 时只开一次范围、结束处补引用；已解决批注前缀 `[已解决]`，回复按 `回复：…` 追加到批注正文。
- 单测 `exports_word_comments` 断言正文标记、`comments.xml` 内容、回复文本与 Content_Types 条目，`cargo test` 19 项全通过。
- 边界：导出为「Penna → Word」；导入第三方 docx 的平铺批注已回填（见下一节），但不还原 Word 回复链层级。









## 功能补全：导入第三方 docx 批注（同日第三刀）
- 新增 `import_comments()`：解析 `word/comments.xml` 的 id / 作者 / 正文，遍历 `document.xml` 的 `commentRangeStart → w:t → commentRangeEnd` 收集被批注原文作为 `quote`，换算成侧栏 threads。
- 导入后把 quote 回填到正文对应文本节点，生成 `comment` 标记，侧栏批注可定位原文；作者以「—— 作者」附在正文末尾，回复暂为空。
- 旧「批注仅作降级提示」警告在成功导入后自动移除；`cargo test` 19 项全通过（含 `imports_word_comments_from_plain_docx`）。
- 边界：只回填 Word「整段批注」的平铺正文，不支持 Word 回复链的层级还原。

## 功能补全：图片四周环绕（同日第四刀）
- 图片节点新增 `wrap` 属性（`inline` / `square`）。格式栏「图片设置」加入「嵌入型 / 四周环绕」切换；切到四周环绕且左 / 右对齐时，编辑画布用浮动布局让正文绕排，图片宽度上限 52% 版心。
- docx 导出：四周环绕输出 `<wp:anchor>` + `<wp:wrapSquare wrapText="bothSides"/>`，水平定位用 `<wp:align>left|right</wp:align>` 锚定段落栏，四周留 0.12 英寸间距；嵌入型仍输出 `<wp:inline>`。导入第三方 docx 时识别 `wp:anchor` 的 `wrapSquare` 与 `align`，回填 `wrap` / `align`。
- 验收：`cargo test` 20 项全通过（新增 `exports_anchor_for_wrapped_image`，覆盖导出锚点与回读 `wrap=square / align=left`）；`npx tsc --noEmit`、`npx tauri build` 通过；CDP 实测浮动图片贴左、正文从右侧绕排、图片下方恢复通栏，`scrollWidth == clientWidth` 无横向溢出；截图 `Review-suite/penna-float-popover.png`、`Review-suite/penna-float-wrap.png`。
- 重建产物：`Penna_1.13.0.exe`（4,805,120 B，SHA-256 `C88F4DFDE3219A3795B8B9770D657757DF6074ABF89B7E2C1317BF2BE1B190F6`）、`Penna_1.13.0_x64-setup.exe`（2,040,818 B，`ACB441F67C132AAC3D0C7FD89FC3E2AD1A47D0A273CB4066422FBC2DA5D257AD`）。
- 边界：只做左右「四周环绕」，不做上下型、紧密型、衬于文字下方与自定义绕距；浮动锚点固定相对段落左 / 右，不支持任意拖放定位。

## 功能补全：图片上下型环绕（同日第五刀）

- `wrap` 新增 `topAndBottom` 取值。格式栏「图片设置 → 环绕方式」在三按钮中提供「嵌入型 / 四周环绕 / 上下型」，切到上下型时编辑画布把图片设为 `display:block` 并居中、上下留 10px，正文只在图片上方和下方排列，左右两侧不排字。
- docx 导出输出 `<wp:anchor>` + `<wp:wrapTopAndBottom/>`，水平 `<wp:align>center</wp:align>`，上下各留 0.12 英寸间距；导入第三方 docx 时识别 `wrapTopAndBottom` 并回填 `wrap="topAndBottom"`，与四周环绕互斥。
- 验收：`cargo test` **21 项全通过**（新增 `exports_top_and_bottom_wrap`，断言导出有 anchor / wrapTopAndBottom / 居中且无 wrapSquare，回读保留 `topAndBottom`）；`npx tsc --noEmit`、`npx tauri build` 通过；CDP 实测图片居中独占一行、上方文字与下方两段正文均不被图片挤到侧面，导出 docx 解包复核 `wrapTopAndBottom=True、wrapSquare=False`，`scrollWidth == clientWidth == 1440` 无横向溢出，控制台 0 错误。
- 截图：`Review-suite/penna-topbottom-popover.png`（三按钮环绕方式）、`Review-suite/penna-topbottom-wrap.png`（上下型排版）。
- 重建产物：`Penna_1.14.0.exe`（4,806,144 B，SHA-256 `8F945B7D1A176CC471315E2CC6358B7700216DD3DC398D41926F44149296DCD2`）、`Penna_1.14.0_x64-setup.exe`（2,040,808 B，`8320660820291D2B7BD84DB1016D97CAEDDCAD3D4418BEABD2FC85BE826C79F3`）。
- 边界：上下型固定居中，不支持左 / 右偏移或自定义上下绕距；「紧密型」「衬于文字下方」「穿越型」仍未实现。

*小方工作室 · Penna 1.14.0 · 图片上下型环绕 ｜ 2026-12-06*

## 功能补全：图片边框（1.15.0）

- 图片节点新增 `borderWidth`（pt）。格式栏「图片设置」在环绕方式下新增「边框：无 / 细 / 粗」，对应 0 / 1 / 3pt；编辑画布用 `box-shadow` 描边，不改变图片宽高，也不会挤动正文。
- docx 导出在 `pic:spPr` 内写 `<a:ln w="…"><a:solidFill><a:srgbClr val="2A1E14"/></a:solidFill></a:ln>`，3pt 对应 38100 EMU；导入第三方 docx 时读取 `a:ln@w` 并回填 `borderWidth`，往返一致。
- 验收：`cargo test` **22 项全通过**（新增 `exports_image_border`，断言 38100 EMU、颜色 2A1E14、回读 `borderWidth:3.0`）；`npx tsc --noEmit`、`npx tauri build` 通过；CDP 实测图片 260×150 尺寸不变、3px 描边生效、「粗」按钮 active，导出 docx 解包确认边框节点存在，`scrollWidth == clientWidth == 1440` 无横向溢出，控制台 0 错误。
- 截图：`Review-suite/penna-border-popover.png`（边框三档）、`Review-suite/penna-border-wrap.png`（3pt 边框效果）。
- 重建产物：`Penna_1.15.0.exe`（4,807,168 B，SHA-256 `549D3CD4AAC5943535F504D5F1AB7A77C0EF5A4561B53874824DEC543CFFA9FF`）、`Penna_1.15.0_x64-setup.exe`（2,041,169 B，`54EAB85B037AF9C1DDEB5FD573CB12DEF183E0DFFDC1D36876C7842C44248DFC`）。
- 边界：只有无 / 细 / 粗三档固定深色边框，不提供任意线宽、线型（虚线 / 双线）与颜色选择；圆角图按矩形描边，暂不跟随圆角轮廓。

*小方工作室 · Penna 1.15.0 · 图片边框 ｜ 2026-12-06*

### 浮于文字上方 / 衬于文字下方（1.16.0）

- 图片环绕方式新增「衬于文字下方 / 浮于文字上方」两个浮动层。选择任一档后图片脱离正文占位，浮在当前段落位置：衬于文字下方时正文正常铺开并从图片上层覆盖，浮于文字上方时图片盖住正文；两种模式都不挤动版面，也不产生横向滚动条。
- 画布用绝对定位 + `z-index:-1 / 5` 实现，居中、左、右三种水平位置继续有效；旋转、翻转、边框仍可叠加。导出 docx 写 `<wp:anchor behindDoc="1|0">` 与 `<wp:wrapNone/>`，`allowOverlap="1"`，Word 打开后保持同一层次；导入时从 `behindDoc` 回填 `behind / front`。
- 插入页签新增「选图」：当图片被正文盖住、点不到或藏在底层时，点「选图」按文档顺序循环选中下一张图片，再打开图片设置即可改环绕、位置或删除。
- 验收：`cargo test` **23 项全绿**（新增 `exports_floating_layer_wrap`，覆盖 behind/front 导出与导入回填）；`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 430×248 图片 `wrap=behind` 时 `position:absolute / z-index:-1`，图片中心命中 `P`（正文在上层）；切 `front` 后中心命中 `IMG`，`z-index:5`，`scrollWidth==clientWidth==1440`；导出 docx 解包含 `behindDoc="1"`、`behindDoc="0"` 和 2 个 `<wp:wrapNone/>`，控制台 0 错误。
- 截图：`Review-suite/penna-layer-behind.png`、`penna-layer-front.png`、`penna-layer-popover.png`、`penna-layer-ribbon.png`。
- 重建产物：`Penna_1.16.0.exe`（4,809,216 B，SHA-256 `E65B73ADFD76FE113E552CE34E7759BE1908EACF1BB70EFEFFECEC4E8DD38330`）、`Penna_1.16.0_x64-setup.exe`（2,042,196 B，`FD15C2F71CDD0C524E2D61E379DBA9E28DB9517F5D7DFEBA2506852936A9C5BF`）。
- 边界：浮动层只按当前段落位置定位，暂不支持任意坐标拖拽与对齐锚点九宫格；底层图片需要先用「选图」或键盘上下键选中，再改回嵌入型即可点击。

*小方工作室 · Penna 1.16.0 · 浮动层次 ｜ 2026-12-07*

### 图片不透明度（1.17.0）

- 图片设置新增「不透明度」滑杆，范围 10–100%，步进 5%；画布即时透出正文与页面底色，图片尺寸不变。旋转、翻转、边框、四周环绕 / 上下型 / 浮动层均可叠加。
- 导出 docx 在 `<a:blip>` 内写 `<a:alphaModFix amt="40000"/>`（40% 对应 40000），导入时从 `amt` 回填 10–100；未设透明度时不写节点，保持干净。
- 验收：`cargo test` **24 项全绿**（新增 `exports_image_opacity`，覆盖 45% 导出与导入）；`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 420×242 图片 `opacity=40`，计算样式 `opacity:0.4`、`data-opacity=40`，滑杆值 40 / 范围 10–100、标签「40%」，`scrollWidth==clientWidth==1440`；导出 docx 解包含 `<a:alphaModFix amt="40000"/>`，控制台 0 错误。
- 截图：`Review-suite/penna-opacity.png`。
- 重建产物：`Penna_1.17.0.exe`（4,810,240 B，SHA-256 `D7A00E94D60E0BF2D0E45E48A084E8D475DCD62B8E2AAE422454B6449BDACD1F`）、`Penna_1.17.0_x64-setup.exe`（2,042,739 B，`34F3CD7C12BFFBFF77D1612C8FC0FCA8D99B992A92019F5ACBC2A1AD3C1640D6`）。
- 边界：透明度作用于整张图片（含边框），暂不支持只让图片内容透明而保留边框不透明；Word 中 alphaModFix 为图片级透明度，与画布一致。

*小方工作室 · Penna 1.17.0 · 图片不透明度 ｜ 2026-12-07*

### 图片替换与删除（1.18.0）

- 图片设置新增「替换图片 / 删除图片」。替换会读取新图并等比换算高度，保留当前宽度、左中右对齐、嵌入型 / 四周环绕 / 上下型 / 浮动层、边框和透明度；旋转、翻转和旧图缓存重置，避免把旧像素变换带到新图上。
- 删除按钮直接移除当前选中的图片，底层 / 顶层图片也能先「选图」再删，不必用方向键摸黑找。
- 替换复用插入图片的读取管线：超过 1400 px 或 1.8 MB 的图先压到 1400 px JPEG，文档不会被大图撑爆。
- 验收：`cargo test` **24 项全绿**，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 420×242、右对齐、四周环绕、1 px 边框、40% 不透明度的图片替换为 600×420 新图后，宽度仍 420、高度按比例变 294，对齐 / 环绕 / 边框 / 不透明度全部保留，旋转与翻转归零；导出 docx 仍含 `<a:alphaModFix amt="40000"/>`、`<a:ln w="12700">`、`<wp:extent cx="4000500" cy="2800350"/>`；删除后图片数量为 0，控制台 0 错误。
- 截图：`Review-suite/penna-replace.png`。
- 重建产物：`Penna_1.18.0.exe`（4,810,752 B，SHA-256 `FC8DE1783970A50C819615981F73675F304E8F1714636BE40E220E58C1E09E40`）、`Penna_1.18.0_x64-setup.exe`（2,043,455 B，`0ACAB08730EC98DF9A7E50E5BAA81CB603B5A8038A9E21B9BC87CF97F52A9BFD`）。
- 边界：替换保留「显示宽度」而不是新图原始像素；若原图宽度为空，会按版心宽度与新图比例落一个明确尺寸，保证 docx 里和屏幕一致。四周环绕的屏幕显示宽度受 52% 版心上限约束，docx 按属性宽度写入，这是沿用 1.16 的既有口径。

*小方工作室 · Penna 1.18.0 · 图片替换与删除 ｜ 2026-12-07*

### 图片边框颜色与阴影（1.19.0）

- 边框不再是固定墨黑：图片设置新增六色色板（墨黑 / 靛蓝 / 青绿 / 砖红 / 赭金 / 石墨），点色板会同时把当前无边框补成 1 px，避免「选了颜色但看不见」。
- 新增阴影三档：无 / 轻 / 重。画布用两层 `box-shadow`（描边 + 外投影），边框和阴影可叠加，透明度仍独立生效。
- 导出 docx：边框颜色写 `<a:srgbClr val="..."/>`，阴影写 `<a:effectLst><a:outerShdw .../>`；轻档 `blurRad=76200`、重档 `blurRad=152400`，与画布观感对应。导入时从 `a:ln/a:srgbClr` 回填 `borderColor`，从 `a:outerShdw@blurRad` 回填 `shadow`（≥100000 为重，其余为轻）。
- 验收：`cargo test` **25 项全绿**（新增 `exports_image_border_color_and_shadow`），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测：3 px 靛蓝边框 + 重阴影初始 `box-shadow` 为 `rgb(31,78,121) 0 0 0 3px, rgba(31,38,46,.32) 0 10px 28px`；点砖红后变 `rgb(176,58,46) 0 0 0 3px`；阴影轻档变 `rgba(31,38,46,.22) 0 4px 12px`，重档还原；`scrollWidth==clientWidth==1440`，控制台 0 错误。导出 docx 解包含 `<a:ln w="38100">`、`<a:srgbClr val="B03A2E"/>`、`<a:outerShdw blurRad="152400"...>`。
- 截图：`Review-suite/penna-border-color.png`。
- 重建产物：`Penna_1.19.0.exe`（4,814,336 B，SHA-256 `B50C4930CFCCDA88E3718FB7BFEF7C6C4A55EDFD4A543874D94E777BC7E30F15`）、`Penna_1.19.0_x64-setup.exe`（2,044,507 B，`F23FBFB9538B687D69BFEA569D1010F5B24E26A8144C17A1FECE645F5C1203E2`）。
- 边界：阴影是图片整体外投影，不随旋转角度改变方向；docx 固定 90° 向下投影，画布与 Word 观感一致。导入的任意十六进制边框色会保留，色板只对六种预设显示选中态。

*小方工作室 · Penna 1.19.0 · 图片边框颜色与阴影 ｜ 2026-12-07*

### 图片像素裁剪（1.20.0）

- 图片设置新增「裁剪图片…」，弹层内提供 1:1 / 4:3 / 3:2 / 16:9 / 3:4 / 9:16 六种比例和 3×3 取景锚点；预览按目标比例实时显示裁切范围，右下取景会真的从原图右下角取像素。
- 应用裁剪时用 canvas 按图片自然像素裁切，输出保持当前显示宽度，按目标比例重算高度；写入新 `src` 后清空 `originalSrc`、旋转与翻转，单次 transaction，可 Ctrl+Z 撤销。
- 弹层用 `createPortal` 挂到 `document.body`，避开格式条 `backdrop-filter` 形成的 fixed 包含块，弹层始终居中，不会被顶部裁掉。
- 验收：`cargo test` 25 项全绿，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 640×420 原图选 16:9 + 右下取景，输出自然像素 640×360，显示尺寸 460×259；框选前 `frame=240×240`，选 16:9 后 `360×203`，`object-position:100% 100%`；导出 docx `<wp:extent cx="4381500" cy="2466975"/>`、`image1.png` 98,026 B；`scrollWidth==clientWidth==1440`，控制台 0 错误。
- 截图：`Review-suite/penna-crop-modal.png`、`penna-crop-result.png`。

*小方工作室 · Penna 1.20.0 · 图片像素裁剪 ｜ 2026-12-07*

### 图片选择窗格（1.21.0）

- 图片设置新增「选择窗格…」，右侧浮层按文档顺序列出全部图片：缩略图、序号、宽高、环绕方式（嵌入型 / 四周环绕 / 上下型 / 衬于文字下方 / 浮于文字上方）。
- 点任意一项直接 `setNodeSelection` 选中该图，衬于文字下方、鼠标被正文拦截的图片也能一键选中；窗格保持打开，方便连续比对多张图。Esc 关闭。
- 验收：`cargo test` 25 项全绿，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 3 张图（嵌入 / behind / front）窗格显示 3 项和正确标签；点第 2 项后 `selectedFlags=[false,true,false]`，active 文案为「图片 2 / 320×200 / 衬于文字下方」；Esc 后窗格关闭；`scrollWidth==clientWidth==1440`，控制台 0 错误。
- 截图：`Review-suite/penna-pane.png`。

*小方工作室 · Penna 1.21.0 · 图片选择窗格 ｜ 2026-12-07*

### 图片替代文字（1.22.0）

- 图片设置顶部新增「替代文字」输入框，最长 160 字；画布即时写入 `img@alt`，连续键入不丢焦点。
- docx 导出写 `wp:docPr@descr` 与 `@title`，XML 特殊字符按 `&amp; / &lt; / &gt; / &quot;` 转义；导入从 `docPr` 回填 `alt` 与 `title`。
- 验收：`cargo test` 26 项全绿（新增 `exports_and_imports_image_alt_text`，覆盖 `流程 & 示意 <A>` 转义与往返），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测输入中文、`&`、`<A>` 并继续键盘追加 ` ALT`，`inputFocused=true`，节点 `alt`、输入框值、`img@alt` 三处一致；导出 docx 成功，控制台 0 错误。
- 截图：`Review-suite/penna-alt.png`。

*小方工作室 · Penna 1.22.0 · 图片替代文字 ｜ 2026-12-07*

### 图片圆角（1.23.0）

- 图片设置新增圆角三档：直角 / 小圆角 8px / 大圆角 18px；圆角与边框、阴影、透明度同时生效，`border-radius:0px` 会显式写进内联样式，不再受全局 2px 默认值影响。
- docx 导出按圆角半径写 `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val …"/></a:avLst></a:prstGeom>`，`adj = radius / min(width,height) × 100000`；导入从 `roundRect` 的 `adj` 反算半径，缺失时按 Word 默认 16667 还原。
- 验收：`cargo test` 27 项全绿（新增 `exports_and_imports_image_radius`，200×100 / 12px 圆角断言 `adj=12000` 与导入 12.0），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测直角 `border-radius:0px`，点「大圆角」后 `18px`、`data-radius=18`，3px 靛蓝边框与轻阴影的 `box-shadow` 仍完整保留；`scrollWidth==clientWidth==1440`，控制台 0 错误。
- 截图：`Review-suite/penna-radius.png`。
- 重建产物：`Penna_1.23.0.exe`（4,819,456 B，SHA-256 `3A70D8F3585D94A0CF300F6586E5EE00AE3A3258F7F441857BD0FC76912BC5FB`）、`Penna_1.23.0_x64-setup.exe`（2,047,360 B，`46A6A0B47168CE15CCA0F8DCA1EB837CA95368B93D6B3E2C6F65C602989404DF`）。
- 边界：Word 的 `roundRect` 半径按短边比例换算，极窄长图的观感可能与画布有 1–2px 差异；圆角目前只作用于图片外框，不裁剪图片内容。

*小方工作室 · Penna 1.23.0 · 图片圆角 ｜ 2026-12-07*

### 图片边框五档与阴影六色（1.24.0）

- 边框从「无 / 细 / 粗」扩成「无 / 1px / 2px / 3px / 5px」五档，补齐细线到粗框的中间层级；边框行改为等分五列，弹层内不再被挤出或截断。
- 阴影新增六色：墨黑 / 靛蓝 / 青绿 / 砖红 / 赭金 / 石墨。点色板会立即启用当前阴影（无阴影时自动落到轻档），颜色与轻 / 重两档叠加；边框颜色与阴影颜色互不干扰。
- 导出 docx：阴影颜色写 `a:outerShdw/a:srgbClr@val`，轻档 alpha 24000、重档 36000；导入从 `srgbClr` 回填 `shadowColor`，缺失或非法值回落 `#1F262E`。边框 5px 写 `a:ln@w="63500"`。
- 验收：`cargo test` **28 项全绿**（新增 `exports_and_imports_image_shadow_color`，断言 160×120 / 重阴影 / 砖红导出 `srgbClr val="B03A2E"` 与导入 `#B03A2E`），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测边框 5px + 砖红重阴影：`box-shadow` 为 `rgb(46,107,79) 0 0 0 5px, rgba(176,58,46,.32) 0 10px 28px`，`data-shadow=2`、`data-shadow-color=#B03A2E`，active 文案「5px / 重 / 阴影颜色：砖红」；五档按钮全部可见，`scrollWidth==clientWidth==1440`，控制台 0 错误；导出 docx 成功。
- 截图：`Review-suite/penna-shadow.png`。
- 重建产物：`Penna_1.24.0.exe`（4,820,992 B，SHA-256 `36AEE606D99C0CB961E4C0BC44B6AB9719DEA844AD068A30D7234EAA18A159D4`）、`Penna_1.24.0_x64-setup.exe`（2,048,232 B，`970C084B0DB66D6DB3E7F648E88C436CD319DA2448BEA50F370008D7A727863C`）。
- 边界：阴影颜色只作用于外投影，不改变边框色；5px 为最粗档，仍不提供任意线宽、线型（虚线 / 双线）；导入的自定义阴影色会保留，色板只对六种预设显示选中态。

*小方工作室 · Penna 1.24.0 · 边框五档与阴影六色 ｜ 2026-12-07*

### 图片边框线型（1.25.0）

- 边框新增四种线型：实线 / 虚线 / 点线 / 双线，与 0/1/2/3/5px 五档线宽、六色色板自由组合；无边框时点线型会自动补 1px（双线补 3px，保证双线可见）。
- 画布改用 `outline` 画边框：不占布局、不推挤正文，虚线 / 点线 / 双线都能保持真实间距，圆角、外阴影、透明度继续叠加。
- 导出 docx：虚线写 `<a:prstDash val="dash"/>`，点线写 `sysDot`，双线写 `<a:ln cmpd="dbl">`；导入按 `prstDash` 与 `cmpd` 回填 `borderStyle`。
- 验收：`cargo test` **29 项全绿**（新增 `exports_and_imports_image_border_style`，断言 3px 靛蓝虚线导出 `prstDash val="dash"` 与导入 `dashed`），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 3px 靛蓝虚线 + 砖红轻阴影：`outline` 为 `2.66667px dashed rgb(31,78,121)`，`box-shadow` 为 `rgba(176,58,46,.22) 0 4px 12px`，`data-border-style=dashed`，active 文案「虚线 / 3px」；四种线型按钮全部可见，`scrollWidth==clientWidth==1440`，控制台 0 错误；导出 docx 成功。
- 截图：`Review-suite/penna-border-style.png`。
- 重建产物：`Penna_1.25.0.exe`（4,823,552 B，SHA-256 `5CD21F6A76B210160D1DB88039593B9936C61DB021A7FD41FEBBFC17CCCF403F`）、`Penna_1.25.0_x64-setup.exe`（2,049,010 B，`D2E0957446534FADB58C4E6B87AACC001CAEA6C80EA7049180787B0AC5524238`）。
- 边界：双线在 1px 下会退化成单线，选双线会自动提到 3px；`outline` 的线型由 Chromium 绘制，Word 中 `sysDot` 的点距可能与画布略有差异；仍不提供圆点 / 方点端点与任意虚线节奏。

*小方工作室 · Penna 1.25.0 · 图片边框线型 ｜ 2026-12-07*

### 图片精确尺寸（1.26.0）

- 图片设置新增宽、高两个数字输入框，可直接填像素；宽 16–1212px、高 16–4000px，改宽自动按当前图片比例算高，改高也会反算宽，右侧常驻「等比」标记。
- 比例优先取当前图片的宽高，缺失时回退到原图自然尺寸；原有 25% / 50% / 75% / 100% / 原始五个快捷档继续保留，两套入口共用同一组 `width / height` 属性。
- 验收：`cargo test` 29 项全绿，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 460×279 图片输入宽 320 后自动变 320×194，再输入高 240 自动反算 396×240；画布计算尺寸 396×240.427px，输入框与节点属性一致；`scrollWidth==clientWidth==1440`，控制台 0 错误；导出 docx 成功。
- 截图：`Review-suite/penna-size.png`。
- 边界：数字输入只做等比缩放，不提供拉伸变形；宽度上限按两倍版心控制，避免误输入把版面撑爆。

*小方工作室 · Penna 1.26.0 · 图片精确尺寸 ｜ 2026-12-07*

### 图片微调角度（1.27.0）

- 图片设置新增「角度」滑杆，范围 -180°–180°、步进 5°，右侧实时度数 + 「归零」；只做画布旋转，不重采样像素，90° 旋转 / 翻转按钮与边框、阴影、圆角、透明度继续叠加。
- 导出 docx 写 `<a:xfrm rot="…">`，单位为 1/60000 度，15° 写 `rot="900000"`；导入把 `rot` 归一化到 -180°–180° 后回填 `angle`。
- 验收：`cargo test` **30 项全绿**（新增 `exports_and_imports_image_angle`，断言 15° 导出 `rot="900000"` 与导入 15.0），`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测 15° 时计算样式 `matrix(0.965926, 0.258819, -0.258819, 0.965926, 0, 0)`，`data-angle=15`、滑杆 15、标签 15°；图片设置弹层高度 807px、可滚动区 846px，角度行在首屏可见；`scrollWidth==clientWidth==1440`，控制台 0 错误；导出 docx 成功。
- 截图：`Review-suite/penna-angle.png`。
- 边界：任意角度旋转不改变图片占位与 docx extent，只改 `rot`；旋转后选中框仍按未旋转矩形计算，极端角度可能压到相邻文字，属 Word 同类行为。

*小方工作室 · Penna 1.27.0 · 图片微调角度 ｜ 2026-12-07*

### 文档统计面板（1.28.0）

- 状态栏「字数」改为可点按钮，弹出文档统计：字数、字符（不计空格）、字符（计空格）、段落、标题、图片、表格、页数，以及当前选区的字符数（不计空格）；再点一次或点「关闭」收起。
- 统计直接遍历当前 Tiptap 文档树，表格内段落、图片节点都计入；正文提取用 `textBetween(0, size, "\n", "\n")`，与保存 / 导出使用的文档内容同源，不做二次缓存。
- 验收：`cargo test` 30 项全绿，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 实测含 1 个标题、3 段正文、1 张图、1 张 2×2 表的文档，面板显示字数 47 / 字符 64 / 计空格 76 / 段落 7 / 标题 1 / 图片 1 / 表格 1 / 页数 1，状态栏同步「字数 47」；「关闭」后面板消失；`scrollWidth==clientWidth==1440`，控制台 0 错误。
- 截图：`Review-suite/penna-stats.png`。
- 边界：段落数包含表格单元格内的段落，与 Word「段落」口径可能相差表格内段落；统计按当前文档即时计算，不含批注、脚注和页眉页脚文本。

*小方工作室 · Penna 1.28.0 · 文档统计面板 ｜ 2026-12-07*

### 选区字数与阅读时长（1.29.1）

- 状态栏「字数 47」右侧新增选区徽标：选中文字后显示「选中 N 字」（不计空格），清空选区自动消失，不用打开统计面板也能看到。
- 统计面板新增第 9 行「阅读时长」：按 300 字 / 分钟估算，不足 150 字显示「不到 1 分钟」，其余显示「约 N 分钟」；口径与字数一致。
- 选区字数用 Tiptap `selectionUpdate` / `update` 回调维护，渲染时只读 React 状态，不再在 render 里直接读 `editor.state`；这条改动修掉了 setContent 瞬间读空 state 导致编辑器卸载的隐患。
- MCP 侧 `penna_word_count` 同步扩成字数、字符、段落、标题、图片、表格、阅读时长七项；新增字段为增量，不破坏旧调用方。实跑 `M3-导入.docx`：字数 1204 / 字符 1422 / 段落 48 / 标题 4 / 图片 1 / 表格 2 / 阅读时长「约 5 分钟」，`isError:false`。
- 验收：`cargo test` 30 项全绿，`npx tsc --noEmit`、`npx tauri build` 通过。CDP 鼠标拖选第一段后，状态栏显示「选中 29 字」，统计面板显示「选中 29 个字符（不计空格）」与「阅读时长 不到 1 分钟」；`scrollWidth==clientWidth==1440`，控制台 0 错误。
- 截图：`Review-suite/penna-stats.png`（已更新为 1.29 统计面板 + 选区徽标）。
- 边界：阅读时长是 300 字 / 分钟的粗略估算，不按英文单词或专业阅读速度区分；选区内表格、图片只计文字字符，不计图片。

*小方工作室 · Penna 1.30.0 · 最近文档单条移除 ｜ 2026-12-07*
## 1.30.0 最近文档单条移除（2026-12-07）

- 欢迎页最近文档卡新增悬停「×」，点击只从本地最近列表移除，不动磁盘上的 `.docx`；提示「已从最近文档移除，磁盘上的文件没有动」。
- 卡片从 `<button>` 改为可聚焦的 `div role="button"`，支持 Enter / 空格打开；移除按钮独立成兄弟节点，避免嵌套交互元素。
- 验收：注入两条最近文档，悬停首条时「×」可见；移除后只剩「样张二」，`localStorage["penna:recent"]` 同步只剩一条，底部提示出现，横向溢出 0。
- 发布件：`Penna_1.30.0.exe`（4,826,624 B，SHA-256 `18950D393767FEC73DA420F71550B38011DDEAF2F34816D7F9FE9440AF29CFA5`）、`Penna_1.30.0_x64-setup.exe`（2,051,752 B，`38D19D62F623B819F07459302A612F23AE6766CF656C335CA9F4137332A072E4`）。


## 1.31.0 最近文档搜索与排序（2026-12-09）

最近文档攒到七八份以后，找昨天那份就开始靠眼神。1.31 在欢迎页右侧标题行加了一个搜索框和一个排序开关。

- 搜索框按标题或完整路径匹配，不分大小写，边打边过滤，不需要回车。
- 右侧「按最近 / 按名称」一键切换：按最近沿用原来的时间倒序，按名称按中文拼音序重排，只在本次界面内生效，不改磁盘顺序。
- 页脚计数跟着变：搜索时显示 `2 / 3 份`，没搜索时仍是「最近 8 份」。
- 搜不到时给一句「没有匹配「xxx」的文档」和「清空搜索」，不会留一片空白让人以为文档被删。
- 搜索框只在最近文档超过 1 份时出现，只有一份文档的时候不占地方。

验收（本机 Windows，预置三份最近文档）：

- 输入 `penna` → 卡片由 3 张减到 2 张（M15-1.0-导出、Penna 说明），页脚显示 `2 / 3 份`。
- 输入 `zzz` → 只剩提示与「清空搜索」。
- 清空后回到 3 张；点「按最近 / 按名称」标题顺序切换。
- 截图 `Review-suite/penna-recent-search.png`。

发布件：`Penna_1.31.0.exe`（4,827,136 B，SHA-256 `4797FC9FEBB78B2B55F2E1588C0C86DC4A626DE3F23E7E8EFA7D4DFC15710F3B`）；`Penna_1.31.0_x64-setup.exe`（2,052,038 B，SHA-256 `0761DA6E40840E083DD26E47324BD90A39E5752B0A7962024247BA6A5C28291B`）。

*小方工作室 · Penna 1.31.0 · 最近文档搜索 ｜ 2026-12-09*

## 1.32.0 本地草稿兜底

编辑态每 15 秒把正文、页面设置、标题、路径和批注快照写进 `localStorage` 的 `penna.draft.v1`；正常保存成功后立刻清掉这份快照，不会越攒越多。

- 崩溃或强退后重开，欢迎页顶部出现「未保存」横幅：文档名、字数、快照时间一目了然。
- 「继续编辑」把快照装回编辑器，保留原路径与批注，状态标记为有未保存改动，按 Ctrl+S 就能落盘。
- 「丢弃」直接删掉快照，回到干净状态。
- 快照只存在本机，不联网、不上传。

## 1.33.0 真脚注域（Word 原生 footnote）

脚注不再在文末拼一段「脚注」列表，而是写进 OOXML 真正的 `word/footnotes.xml`：

- 正文里的 `footnoteRef` 导出为 `<w:footnoteReference w:id="N"/>`，Word 自动按出现顺序编号，插入/删除脚注后编号自动重排。
- `footnotes.xml` 带分隔线（`w:separator`）、续页分隔线（`w:continuationSeparator`），每条脚注带 `FootnoteReference` 字符样式与 `FootnoteText` 段落样式，字号 9pt。
- 脚注列表节点不再重复渲染；只有「有注释文本但没有引用」时才退回文末注释，并给出降级提示。
- 反向导入：读 `word/footnotes.xml`，把 `w:footnoteReference` 还原成文档里的脚注引用，脚注文本挂回 `footnoteList`，重开可继续编辑。

验收（Rust 往返测试 `exports_real_footnotes_and_roundtrips`）：

- 导出包内存在 `word/footnotes.xml`，`document.xml` 含 `<w:footnoteReference w:id="1"/>`，正文里没有静态「[1]」。
- 重新导入后 `footnoteRef` 的 `id=1`、`number=1`，`footnoteList` 里保留「这是真正的脚注文本。」。
- 31 个 Rust 单测全绿；现有标题/表格/批注/修订用例未回归。

- Microsoft Word 16.0 实际打开 `Review-suite/penna-footnote-test.docx`：`Footnotes.Count = 1`，脚注文本与写入一致，Word 未提示修复。

发布件：`Penna_1.33.0.exe`（4,843,008 B，SHA-256 `2AA4111D5403DD402CF4A9F4CBEEDE70394F1B4F28A24B0DE7FC43438EAEC3FB`）；`Penna_1.33.0_x64-setup.exe`（2,057,294 B，SHA-256 `921778E000A4DAFDEAAFF62F89EEAFCBEA3787B4C00AF05D631A0B212A5AF195`）。

*小方工作室 · Penna 1.33.0 · 真脚注域 ｜ 2026-12-09*
## 1.34.0 题注与交叉引用改成 Word 真域

之前题注导出是静态「图 1 标题」，在 Word 里不会自动编号，交叉引用也只是死文本。1.34 把这两件事都写成了域：

- 题注段落用 `Caption` 段落样式，编号部分写 `SEQ 图 \* ARABIC`（表题注写 `SEQ 表`），并给编号加书签 `_Ref_Cap_<id>_<number>`。
- 交叉引用写 `REF <书签名> \h`，书签只包住编号，所以 Word 更新后显示「图 1」而不是整段题注文字。
- 每个域都有 `begin / separate / end` 三段与缓存结果，Word 打开即使不更新也能看到编号；更新域后自动跟随增删题注。
- 导出不再产生「题注是静态文本」「交叉引用不会更新」的降级提示。

验收：

- Rust 测试 `exports_real_caption_seq_and_ref_fields`：`document.xml` 含 `SEQ 图`、`REF _Ref_Cap_fig_a_1`、`w:bookmarkStart`、`w:fldCharType="separate"`，降级列表无题注/交叉引用。
- Microsoft Word 16.0 实际打开 `Review-suite/penna-caption-fields-134.docx`：`Fields.Count = 4`，两条 `Type=12` 的 `SEQ 图 \* ARABIC`，两条 `Type=3` 的 `REF _Ref_Cap_... \h`；执行 `Fields.Update()` 后正文显示「图 1」「图 2」，题注显示「图 1　月度营收趋势」「图 2　渠道占比」，Word 未提示修复。
- 32 个 Rust 单测全绿。

发布件：`Penna_1.34.0.exe`（6,834,688 B，SHA-256 `270DEC0EF0FF4B138C2DE2B87AFCCCA03F79EC9ECF8DD060FBB2CB359DAD9219`）；`Penna_1.34.0_x64-setup.exe`（2,402,380 B，SHA-256 `AEEC890B949B31667A1FA735E2838194107638006205686DAFC3AFA96F278748`）。

*小方工作室 · Penna 1.34.0 · 真题注域 ｜ 2026-12-10*

## 1.35.0 自定义页脚文字

页面设置里一直有 `footer` 字段，Rust 导出也会写 `<w:ftr>`，但界面上只暴露「页脚页码模式」，用户改不了页脚文字。1.35 把输入口补上：

- 页眉页脚区新增「页脚」输入框，支持 `{page}` 当前页、`{pages}` 总页数两个占位符，例如「小方工作室 · 第 {page} 页」。
- 留空时继续使用下方模板（第 X 页 / 共 Y 页、仅页码）；选「关闭」时页脚与页码一起隐藏。
- 应用页面时把自定义文字写进 `page.footer`，画布页底、打印和 docx 导出共用同一份内容。
- 「A4 默认」按钮同时清空页眉、页脚和首页/奇偶设置，避免残留。

验收：打开草稿，在「布局 → 页眉页脚」把页脚写成「小方工作室 · 第 {page} 页」并应用，页底显示「小方工作室 · 第 1 页」；面板回显同一串文字（截图 `Review-suite/penna-footer-panel-135.png`、`Review-suite/penna-footer-text-135.png`）。

发布件：`Penna_1.35.0.exe`（6,835,200 B，SHA-256 `BE3D852CE1EF3908A99DF2A2DC5200A320369B0888212B684F1DDAED369B209E`）；`Penna_1.35.0_x64-setup.exe`（2,402,718 B，SHA-256 `15800E8939C6F16DC3E48CAF2BFBCD98D9D379376EE10E30BADCFA48D6C329B8`）。

*小方工作室 · Penna 1.35.0 · 自定义页脚 ｜ 2026-12-10*
