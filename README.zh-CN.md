# InkFlow

[English](README.md) | 简体中文

**为 Obsidian 打造的流畅本地手写笔记本、无界画布与 PDF 直接批注插件。**

InkFlow 是独立维护的开源项目（最初基于 MIT 协议项目 [wangcccccct/penbook](https://github.com/wangcccccct/penbook) 衍生演进），与 Goodnotes 无隶属关系，也未获其认可或背书。

InkFlow 面向 Obsidian 桌面版和 Android 平板打造，通过 Pointer Events 支持 S Pen / 触控笔压感输入，运行时完全本地、不依赖任何在线服务。新建笔记本使用 `.inkflow` 后缀，同时**全面双兼容**旧版 `.penbook` 笔记、嵌入链接、协议链接与 PDF 伴生批注。

界面跟随 Obsidian 主题变量，自动适配明暗模式。工具栏分为两层：上层放置主要工具，下层显示当前工具的圆角设置栏，均支持触控滑动、触控板横向滚动和鼠标滚轮。

## 截图

<p align="center">
  <img src="screenshots/01-writing-canvas.png" alt="InkFlow 手写画布" width="49%" />
  <img src="screenshots/02-page-thumbnails.png" alt="InkFlow 页面缩略图" width="49%" />
</p>
<p align="center">
  <img src="screenshots/03-sticky-note.png" alt="InkFlow 便签" width="49%" />
  <img src="screenshots/04-object-selection.png" alt="InkFlow 对象选择" width="49%" />
</p>
<p align="center">
  <img src="screenshots/05-writing.png" alt="InkFlow 手写界面" width="49%" />
  <img src="screenshots/06-overall.png" alt="InkFlow 工具栏概览" width="49%" />
</p>

## 开始使用

- 从 [GitHub Releases](https://github.com/Meru-tea/inkflow/releases) 下载完整的 **inkflow.zip**，解压后将 `inkflow` 文件夹复制到库的 `.obsidian/plugins/` 目录（保留 `cmaps/`、`standard_fonts/`、`wasm/` 子目录）；也支持在 Obsidian 中通过 **BRAT** 添加 `Meru-tea/inkflow` 自动更新。
- 在 Obsidian 设置 → 第三方插件中启用 **InkFlow**（如需保留旧 Penbook 配置，可将原 `.obsidian/plugins/penbook/data.json` 复制到 `.obsidian/plugins/inkflow/data.json`）。
- 点击左侧工具栏的钢笔图标，或在命令面板中运行 InkFlow 命令新建分页笔记本（`.inkflow`）或无界画布。
- 默认笔记本目录为 `手写笔记/`，可在插件设置中修改；最近选择的笔类型（含钢笔/圆珠笔/画笔分组）、颜色与笔宽会自动记忆并在下次打开时恢复。
- 可使用 S Pen / 触控笔或鼠标书写。手指默认用于平移，双指手势用于缩放；也可在工具栏菜单中开启手指书写。
- 如果操作系统通过 Pointer Events 传入笔侧键或橡皮擦端事件，InkFlow 会临时切换到橡皮擦；长按笔尖约 0.7 秒也可原地切换为临时橡皮擦，抬笔自动恢复。
- 使用套索或矩形框选选中对象。拖动选区可移动对象（连续滚动模式下支持直接拖过页缝跨页转移，拖近边缘自动滚动），拖动右下角控制柄可调整大小。
- 双击文本、便签、链接、表格或闭合图形即可就地编辑。在阅读或平移模式下，点击原 PDF 链接可跳转。
- **直接批注库内 PDF**：在 Obsidian 原生 PDF 阅读器顶部标题栏点击「用 InkFlow 批注 PDF」按钮、右键 PDF 文件选择「用 InkFlow 批注 PDF」，或在设置中开启「默认直接用 InkFlow 打开 PDF」。笔迹默认以轻量外链形式保存在隐藏目录 `.inkflow-annotations/` 中（不复制整份 PDF、重命名自动跟随，且自动兼容读取旧 `.penbook-annotations/` 批注），随时可在顶部切回原生 PDF 阅读器，或在导出菜单中另存/写回覆盖原 PDF。
- 在页面列表中拖动可调整页面顺序；插入/粘贴图片、添加/复制/旋转/删除页面等操作均保持当前滚动位置不跳回顶部。
- 导出文件保存在 `手写笔记/导出/`，Markdown 索引文件保存在笔记本目录。
- 使用“复制页面链接”或“复制嵌入链接”可在 Markdown / Canvas 中通过 `![[手写笔记/笔记本名称.inkflow#页面或书签UUID]]` 实时渲染嵌入预览（同时兼容旧 `.penbook` 文件、`obsidian://penbook` 链接与 ```` ```penbook ```` 代码块）。

常用快捷键：`P` 切换钢笔，`E` 切换橡皮擦，`L` 切换套索，`H` 切换平移工具；`Ctrl/Cmd+Z` 撤销，`Ctrl/Cmd+Shift+Z` 重做；`Ctrl/Cmd+Shift+V` 使用内部选区剪贴板（`Ctrl/Cmd+V` 保留给系统剪贴板）；`Delete` 删除选区；`PageUp/PageDown` 翻页；`Ctrl/Cmd+F` 全文搜索；`Ctrl/Cmd+S` 保存；`Escape` 取消当前笔划或选区。

## 功能亮点

- **书写与笔具记忆**：钢笔、圆珠笔、画笔、铅笔和荧光笔，采用实时曲线笔迹引擎，支持压感曲线、扁平度、稳定性、实线/虚线/点线、直线辅助、6 槽自定义常用笔快捷栏，并自动持久化记忆上次选择的笔类型、颜色与笔宽。
- **橡皮擦与书写辅助**：精细、标准和整笔画橡皮擦，支持来回涂抹擦除、仅擦除荧光笔或胶带、擦除后自动切回上一工具，以及 0.7 秒长按笔尖临时切橡皮擦。
- **图形与智能连接线**：支持停笔自动识别手绘图形（Auto Shape）与停笔微调、闭合图形内双击加文字，以及支持直线/折线/曲线路径并自动吸附跟随的智能连接线。
- **分页笔记与无界画布**：支持标准分页笔记本（含单页/连续滚动/双页布局、横竖滚动、封面与纸张画廊、内置规划模板）和无界画布模式（含小地图、视角书签、A4 参考线与分页导出）。
- **套索与跨页对象编辑**：支持自由套索与矩形框选、智能对齐参考线与网格吸附、对齐/分布/翻转、旋转缩放与图层排序；连续滚动模式下支持将选中的图片、笔迹、文本或图形直接跨页拖拽并自动滚动与换算坐标。
- **视口位置保护**：插入/粘贴图片自动落在当前可见区域并立即选中，添加、复制、删除、旋转、裁切页面及切换阅读模式均保持当前滚动位置不跳顶。
- **PDF 直接批注与移动端防闪退**：支持原 PDF 外链 + 隐藏目录（默认 `.inkflow-annotations/`）伴生笔迹存储，毫秒级自动保存、移动/重命名 PDF 自动同步路径、一键在原生 PDF 与 InkFlow 批注视图间切换，并支持导出带批注 PDF 或覆盖写回原 PDF；配合 `Ctrl/Cmd+F` 全文检索、标准/高清/超清画布清晰度档位及移动端显存保护机制，大幅降低平板书写大 PDF 时的内存占用。
- **原生批注互通与多样导出**：完整保留标准 PDF 批注、书签目录、页内链接与可搜索文字层，支持导出 PDF、PNG、矢量 SVG、原始文件副本、Markdown 索引以及 `![[...]]` 实时嵌入预览。
- **完全离线本地运行**：不调用外部 API、CDN 或在线识别服务。PDF 解析器、字符映射、标准字体和 WASM 资源随插件打包。

## 构建与安装

```sh
npm install
npm run build
npm run package
```

构建产物位于 `release/inkflow/`。将整个目录复制到库的 `.obsidian/plugins/inkflow/`，包括 `cmaps/`、`standard_fonts/` 和 `wasm/` 子目录，然后在 Obsidian 中启用插件。

## 文件格式与双兼容说明

`format: "inkflow"` 与 `version: 1` 是 InkFlow 的默认笔记本格式标识，同时完整兼容读取和编辑旧版 `format: "penbook"` 的 `.penbook` 文件。从库内导入或直接批注的 PDF 默认采用 `vaultPath` 外链引用，避免重复内嵌大体积 base64 数据，同时向下兼容历史内嵌 PDF 的文件。直接批注 PDF 时，伴生笔迹默认存放在 `.inkflow-annotations/` 隐藏目录（自动兼容读取 `.penbook-annotations/` 中的旧批注），原 PDF 在手动选择「写回覆盖原 PDF」前不会被修改。发生多端同步冲突时会自动保留本地未保存笔迹并将远端版本另存为 `.sync-conflict-*.inkflow` 冲突备份。

## 许可证与致谢

InkFlow 使用 [MIT 许可证](LICENSE)，最初基于 [wangcccccct/penbook](https://github.com/wangcccccct/penbook)（MIT 许可证）衍生演进。第三方组件仍遵循各自的许可证，详见 [第三方许可说明](THIRD_PARTY_NOTICES.md)。
