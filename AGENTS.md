# AGENTS.md

本仓库为独立维护的 Obsidian 手写笔记插件 **InkFlow**（源自 MIT 协议项目 `wangcccccct/penbook` 衍生发展而来）。在此仓库内工作必须遵守以下守则。

## 必须遵守

1. **只改 `src/` 和 `styles.css`**，不要直接修改 `release/` 下的产物；产物由 `npm run build` 生成，已被 `.gitignore` 忽略。
2. **每次提交前必须跑 `npm run build`**，它包含 `tsc --noEmit` 类型检查。类型错误会导致打包失败，不允许跳过。
3. **改动手势相关代码时，必须保留以下行为**，这些是移动端修复的核心，不可回退：
   - 手势记录 `pointerType`，不同指针类型可接管已有手势；
   - 拖动提交判定对比 `original` 快照的实际位移，不依赖 `last` 坐标差；
   - `pointercancel` / `lostpointercapture` 在有位移时提交、无位移时回滚；
   - `pointerMove` 中对象写入目标是 `g.surface.page.items`，不是 `this.page.items`；
   - `pointerDown` 无条件 `preventDefault()`；
   - canvas 保持 `touch-action:none`，`.pb-stage` 保持 `touch-action:pan-y`。
4. **保持 `.inkflow` 与旧版 `.penbook` 双兼容**：新建笔记与导出默认使用 `.inkflow`，同时必须保持可打开、嵌入、搜索和迁移旧版 `.penbook` 文件、`obsidian://penbook` 链接与 `.penbook-annotations/` 批注。
5. **发版必须同步改版本号**：`manifest.json`、`package.json` 与 `versions.json` 保持一致。
6. **BRAT 只读 Release 附件**：推送版本标签（如 `0.6.0`）会自动触发 GitHub Actions 构建并发布 Release，上传 `main.js`、`manifest.json`、`styles.css` 与 `inkflow.zip`。
7. **不得提交密钥、token、个人路径**。仓库是公开的。

## 环境

- 目标设备：Android 平板 / 桌面端 Obsidian（连续滚动模式）
- 构建：`npm install` 后 `npm run build`，产物在 `release/inkflow/`
- 打包：`npm run package`（Linux / GitHub Actions 环境）
