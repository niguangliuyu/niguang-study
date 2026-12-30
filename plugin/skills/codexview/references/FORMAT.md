# CodexView 展示包格式 v1

`.codexview` 是一个 UTF-8 文件名的标准 ZIP。无需 OpenAI API，也无需服务器。

```text
我的回答.codexview
├── manifest.json
├── content.md
└── assets/
    ├── 图示.png
    ├── 报告.pdf
    ├── 笔记.docx
    └── 页面.html
```

`manifest.json` 示例：

```json
{
  "format": "codexview",
  "version": 1,
  "title": "我的学习笔记",
  "created": "2026-11-23T10:00:00+08:00",
  "entry": "content.md",
  "tags": ["学习"],
  "attachments": [
    {"path": "assets/图示.png", "name": "图示.png"},
    {"path": "assets/报告.pdf", "name": "报告.pdf"}
  ]
}
```

正文支持 Markdown 标题、粗体、斜体、引用框、列表、表格、行内代码、代码块、分隔线、图片和链接。支持基础安全 HTML（如 `<mark>`、`<strong>`、`<small>`）。不保留任意 CSS、脚本、嵌入网页和网页应用。

数学公式使用 `$E=mc^2$`，或单独行的 `$$` 包住多行 LaTeX。代码块中的 `$` 不被当成公式。公式通过本地 KaTeX 渲染，其支持范围不同于完整 LaTeX。

图片写作 `![说明](assets/图示.png)`，附件写作 `[查看报告](assets/报告.pdf)`。使用相对路径，必须实际打包。HTML 附件内图片路径相对于 HTML 所在目录。外部图片不自动联网加载；外部 HTTP(S) 链接可以手动打开。

附件支持 HTML、PDF、DOCX、DOC、PNG、JPEG、WEBP、GIF、BMP、SVG、AVIF。图片能否解码取决于手机 WebView 的格式支持。DOCX 提供内容预览，复杂分页、样式、图表可能有差异；DOC 仅保留原文件，导出后用 Word/WPS 打开。PDF 使用本地 PDF.js 渲染；加密 PDF 当前不提供密码输入。HTML 为清洗后的静态内容预览。

上限：压缩包 50 MB、展开后累计 150 MB、正文 2 MB、文件 1000 个、标题 200 字符、标签 20 个且各 40 字符。不允许绝对路径、反斜杠、冒号和 `..` 路径段。全部时间应使用含时区的 ISO 8601 字符串。

## 让 Codex 生成展示包

把本说明和 `tools/pack.py` 放在 Codex 能读取的项目中，然后要求：

> 请将本次完整回答保存成 content.md，保留标题、加粗、表格、引用、公式。将需要的图片、HTML、PDF、Word 原文件收集到 assets/，正文使用包内相对路径。运行 tools/pack.py 输出 .codexview 文件。缺失素材必须明确说明，不要把电脑绝对路径当附件，也不要只输出纯文字。

运行：

```powershell
python tools/pack.py content.md --title "我的学习笔记" --assets assets --tag 学习 --output 我的学习笔记.codexview
```

导入后可以再次导出，原始附件字节不变。应用里修改标题或标签会更新包内 manifest。它不是 Codex 官方聊天导出格式，也不自动读取 Codex 的私人历史数据库。已有纯文字无法凭空恢复缺失素材。

## 阅读与分享

阅读器支持本地 Mermaid 围栏代码块渲染、流程图放大、宽表格和长公式横向滑动。正文、公式、图片大小以及昼夜配色由本机控制。可分享原始包、图片型 PDF、竖版长图或横版长图。长图分段前会提示。文件夹与生成的分享版本保存在本机，不写入 v1 包。
