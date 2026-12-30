"""Generate self-contained preview fixtures. No network or third-party libraries."""
import io
import pathlib
import tempfile
import zipfile
from pack import package

ROOT = pathlib.Path(__file__).resolve().parents[1]


def make_pdf():
    stream = b"BT /F1 24 Tf 60 750 Td (niguang Study) Tj 0 -48 Td /F1 12 Tf (This PDF is bundled locally.) Tj 0 -24 Td (Read it even when your phone is offline.) Tj ET"
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>", b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream"]
    result = b"%PDF-1.4\n"; offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(result)); result += f"{i} 0 obj\n".encode() + obj + b"\nendobj\n"
    start = len(result)
    result += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(f"{x:010d} 00000 n \n".encode() for x in offsets[1:])
    result += f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF".encode()
    return result


def make_docx(english=False):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/_rels/document.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        z.writestr("word/styles.xml", '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>')
        doc = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>把回答变成自己的资料</w:t></w:r></w:p><w:p><w:r><w:t>这是一份随展示包保存的 Word 文档。断网后，依然可以阅读正文。</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>原文件完整保留，可导出到 Word 或 WPS 编辑。</w:t></w:r></w:p><w:sectPr/></w:body></w:document>'
        if english:
            doc = doc.replace('把回答变成自己的资料', 'Reading notes').replace(
                '这是一份随展示包保存的 Word 文档。断网后，依然可以阅读正文。',
                'This Word document travels with your notes. Read it offline.').replace(
                '原文件完整保留，可导出到 Word 或 WPS 编辑。', 'Export the original file to edit it in Word or WPS.')
        z.writestr("word/document.xml", doc)
    return buffer.getvalue()


CONTENT = r"""一段值得保存的回答，不应该只剩下纯文字。这里把**排版、公式、图片和附件**放在同一份资料里，让你在手机上继续阅读。

> **阅读提示**
>
> 这份示例中的正文、图片和附件都已经打包。打开飞行模式后，仍然可以正常查看。

## 01 · 让内容有清楚的层次

标题让你快速找到重点，**粗体强调关键结论**，*斜体补充语气*。还可以使用 <mark>高亮标记</mark>、分隔线和引用框。

### 适合保存什么？

- 一份反复查阅的学习笔记
- 一个从想法走向实现的产品方案
- 一次包含图示、公式和文档的完整解答

| 内容 | 阅读方式 | 是否需要网络 |
| :--- | :--- | :--- |
| 正文、公式、图片 | 应用内直接阅读 | 无需联网 |
| PDF、Word、HTML | 点击随附文件 | 无需联网 |
| 外部网页 | 点击链接跳转 | 需要联网 |

## 02 · 公式，也能好好呈现

行内公式，例如 $E = mc^2$，可以自然地融入一段说明。较长的推导则单独排列：

$$
\hat{x} = \frac{1}{N}\sum_{i=1}^{N} x_i
$$

公式字体已经随应用保存，无需从网上加载。

## 03 · 图片跟着内容走

![从 Codex 回答到手机离线阅读的流程](assets/阅读流程.svg)

点击图片可以单独查看。图片使用包内相对路径，不依赖电脑上的临时文件地址。

## 04 · 从阅读到使用

这份回答还附带了一份 [HTML 说明](assets/说明.html)、一份 [PDF 文件](assets/阅读示例.pdf)，以及一份 [Word 笔记](assets/笔记.docx)。点击即可预览，原文件也可以单独导出。

也可以打开外部链接，例如 [OpenAI 官网](https://openai.com/)。网页需要网络，已经打包的资料不需要。

> **留住内容，也留住主动权。**
>
> 不用账号，不上传对话。定期导出展示包，换手机时再导入即可。
"""


CONTENT_EN = r"""Keep **text, equations, images and files** together. Open this sample again in airplane mode to see what stays on your phone.

![From a reply to a book](assets/guide.svg)

## A formula you can take with you

A train covers 120 km in 90 minutes. Convert the time to hours before finding the average speed.

$$
v = \frac{d}{t} = \frac{120}{1.5} = 80\;\text{km/h}
$$

| Distance | Time | Speed |
| --- | --- | --- |
| 120 km | 1.5 h | 80 km/h |
| 120 km | 2 h | 60 km/h |

> **Try it yourself**
> Change the formula size in Reading settings. The original equation stays intact.

## Open an attachment

Read the [HTML guide](assets/guide.html), [PDF handout](assets/guide.pdf) or [Word notes](assets/notes.docx). An [external website](https://openai.com/) still needs an internet connection.

## Choose a format

Share the original package for interactive reading. Choose a PDF for a long answer or a portrait or landscape image for a quick preview.
"""


def main():
    with tempfile.TemporaryDirectory() as temp:
        assets = pathlib.Path(temp)
        (assets / "阅读流程.svg").write_text('''<svg xmlns="http://www.w3.org/2000/svg" width="960" height="310" viewBox="0 0 960 310"><rect width="960" height="310" rx="18" fill="#edf1e7"/><text x="44" y="52" font-family="sans-serif" font-size="14" letter-spacing="3" fill="#647a55">SAVE ONCE. READ ANYWHERE.</text><g font-family="sans-serif" text-anchor="middle"><rect x="45" y="94" width="230" height="139" rx="13" fill="#fff" stroke="#d6dfcb"/><rect x="365" y="94" width="230" height="139" rx="13" fill="#fff" stroke="#d6dfcb"/><rect x="685" y="94" width="230" height="139" rx="13" fill="#48664a"/><text x="160" y="143" font-size="16" fill="#7c8d70">01</text><text x="160" y="185" font-size="23" fill="#29352a">Codex 回答</text><text x="480" y="143" font-size="16" fill="#7c8d70">02</text><text x="480" y="185" font-size="23" fill="#29352a">完整展示包</text><text x="800" y="143" font-size="16" fill="#bed0ac">03</text><text x="800" y="185" font-size="23" fill="#fff">手机离线阅读</text></g><path d="M292 163h52m-12-9 12 9-12 9M612 163h52m-12-9 12 9-12 9" fill="none" stroke="#8d9e7d" stroke-width="2"/><text x="480" y="275" font-family="sans-serif" font-size="13" text-anchor="middle" fill="#728168">正文 · 图片 · 公式 · 附件</text></svg>''', encoding="utf-8")
        (assets / "说明.html").write_text('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>展示包说明</title><body><h1>一份完整的回答</h1><p>HTML 附件可以保存标题、<strong>粗体</strong>、段落和图片。</p><blockquote>这是本地静态阅读预览。</blockquote><img src="阅读流程.svg" alt="阅读流程"><p><a href="https://openai.com/">打开 OpenAI 官网</a></p></body></html>', encoding="utf-8")
        (assets / "阅读示例.pdf").write_bytes(make_pdf())
        (assets / "笔记.docx").write_bytes(make_docx())
        output = ROOT / "public" / "demo.codexview"
        output.parent.mkdir(exist_ok=True)
        output.write_bytes(package(CONTENT, "让好回答，完整地留下来", assets, ["使用入门", "阅读示例"]))
        en = assets / "en"
        en.mkdir()
        svg = (assets / "阅读流程.svg").read_text(encoding="utf-8")
        for zh, label in [("Codex 回答", "Codex reply"), ("完整展示包", "One package"),
                          ("手机离线阅读", "Offline reading"), ("正文 · 图片 · 公式 · 附件", "Text · Images · Math · Files")]:
            svg = svg.replace(zh, label)
        (en / "guide.svg").write_text(svg, encoding="utf-8")
        (en / "guide.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8"><title>Guide</title><body><h1>Offline reading</h1><p>Both the page and the diagram are in this package.</p><img src="guide.svg" alt="Reading workflow"></body></html>', encoding="utf-8")
        (en / "guide.pdf").write_bytes(make_pdf())
        (en / "notes.docx").write_bytes(make_docx(english=True))
        output.with_name("sample.en.codexview").write_bytes(
            package(CONTENT_EN, "A field guide to offline reading", en, ["Guide", "Example"]))
        print(output)
        with zipfile.ZipFile(ROOT / "public" / "codexview-toolkit.zip", "w", zipfile.ZIP_DEFLATED) as z:
            z.write(ROOT / "docs" / "FORMAT.en.md", "FORMAT.en.md")
            z.writestr("README.txt", "Read FORMAT.en.md and run python pack.py --help. Python standard library only.")
            z.write(ROOT / "tools" / "pack.py", "pack.py")
            z.write(ROOT / "docs" / "FORMAT.md", "FORMAT.md")
            z.writestr("使用说明.txt", "把整个 ZIP 交给能生成文件的 Codex，并要求：请阅读 FORMAT.md，将完整回答、实际图片与附件使用 pack.py 打包成 .codexview 文件。工具只使用 Python 标准库，无需安装依赖。\n示例：python pack.py content.md --title 我的笔记 --assets assets --tag 学习 --output 我的笔记.codexview\n")


if __name__ == "__main__":
    main()
