# Penna 1.7.0 更新说明

发布日期：2026-12-04

## 新增：设计页签（对标 Word「设计」）

- **水印**：任意文字水印，内置「机密 / 草稿 / 内部资料」三个预设，可调颜色、透明度（10%–90%）、平铺开关。导出 docx 时写入真实 VML 页眉水印（`v:shape` + `v:textpath`，带 fillcolor 与 opacity），Word 打开即可看到。
- **页面边框**：无 / 方框 / 阴影 / 双线 四种，支持粗细（0.5–6 pt）与颜色。导出为 `w:pgBorders`（single / double，shadow 标记），按页面边界定位。
- **页面颜色**：任意底色或一键清除，导出为 `w:background w:color`。
- **主题**：经典 / 现代 / 暖纸 / 素墨 四套配色，一键同时套用页面颜色与边框色，主题名随文档保存。

## 新增：邮件页签（对标 Word「邮件」）

- **选择收件人**：读取标准 `.csv`（支持 BOM、CRLF、引号内逗号与双引号转义），自动解析字段名与数据行。
- **插入合并域**：字段以 `«字段»` 形式插入正文，支持多个字段混排。
- **预览结果**：逐条切换收件人，实时预览替换后的正文。
- **完成并合并**：指定输出文件夹后，按行批量生成标准 `.docx`，文件名格式 `标题-序号-姓名.docx`，每份都是独立可用的 Word 文档。

## 兼容与发布件

- 文档格式仍为标准 `.docx / .txt`，无自造后缀。
- 版本：1.7.0；exe FileVersion / ProductVersion 均为 1.7.0。
- 安装包：`Penna_1.7.0_x64-setup.exe`
- 便携包：`Penna-1.7.0-portable-win64.zip`

## 校验值（SHA-256）

```
95A2EC79FCCEC0EB69003F9C62537D599AE53896238E91D877BB2A2491EBD6B9  Penna_1.7.0_x64-setup.exe
F7DF6FC703DA0BDB384AC8A81009436A13DB80E240BFAE6763D4839BD54EBF7D  Penna-1.7.0-portable-win64.zip
C3F3F3EDDA2C7D63FBD2DC41B8BAE21FEE5EEF764EA6155249B0C9A2F55A275B  Penna.exe
```

## 验收

`scripts/e2e-1.7.mjs`：23 项断言全通过（版本串、设计四组控件、页面设置回填、docx 内 `w:background` / `w:pgBorders` / VML 水印、CSV 字段解析、预览替换、批量 2 份 docx 内容校验、三处 exe 版本与哈希一致、安装包存在、控制台 0 错误）。
