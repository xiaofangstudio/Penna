# Penna 1.1.0 发布说明

> 小方工作室 · Papyra 办公套件之三 · 2026-11-28

1.1.0 补齐图片旋转与翻转，并保证导出 `.docx` 与屏幕所见一致。

## 新增

- 图片设置新增：顺时针 / 逆时针 90°、水平翻转、垂直翻转、还原。
- 变换烘焙进像素后替换图片 `src`，同时保留 `originalSrc` 供还原；不依赖 Word 不支持的自由变换。
- 旋转后同步 `width / height`，90° 时宽高互换，版面占位不跳变。

## 兼容

- 节点新增 `rotation / flipH / flipV / originalSrc`；旧文档没有这些字段时按未变换处理。
- `.docx` 只嵌入当前烘焙后的图片，`wp:extent` 与屏幕宽高一致；Word / WPS 打开即为最终方向。

## 验收

- `npm run build` PASS（184 modules）。
- `scripts/e2e-image-transform.mjs` 13 PASS / 0 FAIL；导出 101,863 B，`wp:extent` 1,905,000×3,171,825 EMU，媒体 PNG 240×400。
- 截图：`review-features/penna-image-transform.png`。

## 文件

- `Penna.exe`：Windows x64 发布件
- `Penna_1.1.0_x64-setup.exe`：NSIS 安装包
- `Penna-1.1.0-portable-win64.zip`：便携包（exe + LICENSE）

未签名。Windows SmartScreen 首次运行可能提示。
