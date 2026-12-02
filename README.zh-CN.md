# Penbook

[English](README.md) | 简体中文

**为 Obsidian 打造的 Goodnotes 风格手写体验。**

本项目独立从零实现，与 Goodnotes 无隶属关系，也未获其认可或背书。

Penbook 是一款面向 Obsidian 桌面版和 Android 平板的本地手写笔记插件。它通过 Pointer Events 支持 S Pen / 触控笔压感输入，运行时不依赖在线服务。支持分页笔记本、无界画布以及直接对库内 PDF 进行轻量伴生批注。

界面使用 Obsidian 主题变量，适配当前主题的明暗模式。图标使用 Phosphor Icons regular 风格；圆角矩形和激光笔符号单独绘制，不使用远程图标字体。

工具栏分为两层：上层放置主要工具，下层显示当前工具的圆角设置栏。两层都支持触控滑动、触控板横向滚动和鼠标滚轮。工具栏包含笔型、三档预设笔宽、自定义笔宽、当前颜色和常用颜色，以及页面导航、搜索、选择、书写、PDF 批注、导出和页面选项。

## 截图

<p align="center">
  <img src="screenshots/01-writing-canvas.png" alt="Penbook 手写画布" width="49%" />
  <img src="screenshots/02-page-thumbnails.png" alt="Penbook 页面缩略图" width="49%" />
</p>
<p align="center">
  <img src="screenshots/03-sticky-note.png" alt="Penbook 便签" width="49%" />
  <img src="screenshots/04-object-selection.png" alt="Penbook 对象选择" width="49%" />
</p>
<p align="center">
  <img src="screenshots/05-writing.png" alt="Penbook 手写界面" width="49%" />
  <img src="screenshots/06-overall.png" alt="Penbook 工具栏概览" width="49%" />
</p>

## 开始使用

- 从 [GitHub Releases](https://github.com/Meru-tea/penbook/releases) 下载完整的 **penbook.zip**，解压后将 `penbook` 文件夹复制到库的 `.obsidian/plugins/` 目录（保留 `cmaps/`、`standard_fonts/`、`wasm/` 子目录）；也支持在 Obsidian 中通过 **BRAT** 添加 `Meru-tea/penbook` 自动更新。
- 在 Obsidian 设置 → 第三方插件中启用 **Penbook**。
- 点击左侧工具栏的钢笔图标，或在命令面板中运行 Penbook 命令新建分页笔记本或无界画布。
- 默认笔记本目录为 `手写笔记/`，可在插件设置中修改；最近选择的笔类型（含钢笔/圆珠笔/画笔分组）、颜色与笔宽会自动记忆并在下次打开时恢复。
- 可使用 S Pen / 触控笔或鼠标书写。手指默认用于平移，双指手势用于缩放；也可在工具栏菜单中开启手指书写。
- 如果操作系统通过 Pointer Events 传入笔侧键或橡皮擦端事件，Penbook 会临时切换到橡皮擦；长按笔尖约 0.7 秒也可原地切换为临时橡皮擦，抬笔自动恢复。
- 使用套索或矩形框选选中对象。拖动选区可移动对象（连续滚动模式下支持直接拖过页缝跨页转移，拖近边缘自动滚动），拖动右下角控制柄可调整大小。选区工具栏支持对齐分布、翻转、旋转、透明度、组合、锁定、图层排序和跨页转移。
- 双击文本、便签、链接、表格或闭合图形即可就地编辑。在阅读或平移模式下，点击原 PDF 链接可跳转。
- **直接批注库内 PDF**：在 Obsidian 原生 PDF 阅读器顶部标题栏点击「用 Penbook 批注 PDF」按钮、右键 PDF 文件选择「用 Penbook 批注 PDF」，或在设置中开启「默认直接用 Penbook 打开 PDF」。笔迹默认以轻量外链形式保存在隐藏目录 `.penbook-annotations/` 中（不复制整份 PDF、重命名自动跟随），随时可在顶部切回原生 PDF 阅读器，或在导出菜单中另存/写回覆盖原 PDF。
- 在页面列表中拖动可调整页面顺序；插入图片、添加/复制/旋转/删除页面等操作均保持当前滚动位置不跳回顶部。
- 导出文件保存在 `手写笔记/导出/`，Markdown 索引文件保存在笔记本目录。
- 使用“复制页面链接”或“复制嵌入链接”可在 Markdown / Canvas 中通过 `![[手写笔记/笔记本名称.penbook#页面或书签UUID]]` 实时渲染嵌入预览。

常用快捷键：`P` 切换钢笔，`E` 切换橡皮擦，`L` 切换套索，`H` 切换平移工具；`Ctrl/Cmd+Z` 撤销，`Ctrl/Cmd+Shift+Z` 重做；`Ctrl/Cmd+C/V` 使用内部选区剪贴板；`Delete` 删除选区；`PageUp/PageDown` 翻页；`Ctrl/Cmd+S` 保存；`Escape` 取消当前笔划或选区。

## 功能

- **书写与笔具记忆**：钢笔、圆珠笔、画笔、铅笔和荧光笔，采用实时曲线笔迹引擎，支持压感曲线、扁平度、稳定性、实线/虚线/点线、直线辅助、6 槽自定义常用笔快捷栏，并自动持久化记忆上次选择的笔类型、颜色与笔宽。
- **橡皮擦与书写辅助**：精细、标准和整笔画橡皮擦，支持来回涂抹擦除、仅擦除荧光笔或胶带、擦除后自动切回上一工具，以及 0.7 秒长按笔尖临时切橡皮擦。
- **图形与智能连接线**：支持停笔自动识别手绘图形（Auto Shape）与停笔微调、闭合图形内双击加文字，以及支持直线/折线/曲线路径并自动吸附跟随的智能连接线。
- **分页笔记与无界画布**：支持标准分页笔记本（含单页/连续滚动/双页布局、横竖滚动、封面与纸张画廊、内置规划模板）和无界画布模式（含小地图、视角书签、A4 参考线与分页导出）。
- **套索与跨页对象编辑**：支持自由套索与矩形框选、智能对齐参考线与网格吸附、对齐/分布/翻转、旋转缩放与图层排序；连续滚动模式下支持将选中的图片、笔迹、文本或图形直接跨页拖拽并自动滚动与换算坐标。
- **视口位置保护**：插入/粘贴图片自动落在当前可见区域并立即选中，添加、复制、删除、旋转、裁切页面及切换阅读模式均保持当前滚动位置不跳顶。
- **PDF 直接批注与移动端防闪退**：支持原 PDF 外链 + 隐藏目录（默认 `.penbook-annotations/`）伴生笔迹存储，毫秒级自动保存、移动/重命名 PDF 自动同步路径、一键在原生 PDF 与 Penbook 批注视图间切换，并支持导出带批注 PDF 或覆盖写回原 PDF；配合 `Ctrl/Cmd+F` 全文检索、标准/高清/超清画布清晰度档位及移动端显存保护机制，大幅降低平板书写大 PDF 时的内存占用。
- **原生批注互通与多样导出**：完整保留标准 PDF 批注、书签目录、页内链接与可搜索文字层，支持导出 PDF、PNG、矢量 SVG、原始文件副本、Markdown 索引以及 `![[...]]` 实时嵌入预览。
- **完全离线本地运行**：不调用外部 API、CDN 或在线识别服务。PDF 解析器、字符映射、标准字体和 WASM 资源随插件打包。

## 构建与安装

```sh
npm install
npm run build
npm run package
```

构建产物位于 `release/penbook/`。将整个目录复制到库的 `.obsidian/plugins/penbook/`，包括 `cmaps/`、`standard_fonts/` 和 `wasm/` 子目录，然后在 Obsidian 中启用插件。插件目录和笔记本也可以复制到 Android 库中使用。

## 文件格式与恢复

`format: "penbook"` 和 `version: 1` 是笔记本格式标识。每页保存纸张、背景引用、对象和文本索引。从库内导入或直接批注的 PDF 默认采用 `vaultPath` 外链引用，避免重复内嵌大体积 base64 数据，同时向下兼容历史内嵌 PDF 的 `.penbook` 文件。直接批注 PDF 时，伴生笔迹默认存放在 `.penbook-annotations/` 隐藏目录（可在设置中修改），原 PDF 在手动选择「写回覆盖原 PDF」前不会被修改。解析失败或遇到未知版本时，Penbook 会报告错误并保留原文件；发生多端同步冲突时会自动保留本地未保存笔迹并将远端版本另存为冲突备份。

笔记本修改后会延迟写入文件，关闭视图时也会保存待处理的修改。导出文件使用独立文件名，避免覆盖已有文件。笔记本文件未加密；请避免在多台设备同步尚未完成时同时编辑同一文件。

## 许可证

Penbook 使用 [MIT 许可证](LICENSE)。第三方组件仍遵循各自的许可证，详见 [第三方许可说明](THIRD_PARTY_NOTICES.md)。

感谢 [Linux.do 社区](https://linux.do) 的支持。
