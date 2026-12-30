# CodexView v1

A `.codexview` file is a ZIP archive with UTF-8 text, relative paths and two required root files. The extension and v1 schema stay the same across interface languages. This is an independent format for exported answers.

```text
field-notes.codexview
├── manifest.json
├── content.md
└── assets/
    ├── sketch.svg
    └── notes.pdf
```

```json
{
  "format": "codexview",
  "version": 1,
  "title": "Field notes",
  "created": "2026-01-01T12:00:00+00:00",
  "entry": "content.md",
  "tags": ["Study"],
  "attachments": [
    {"path": "assets/sketch.svg", "name": "sketch.svg"},
    {"path": "assets/notes.pdf", "name": "notes.pdf"}
  ]
}
```

Write Markdown with headings, emphasis, lists, tables, quotes and links. For math, use `$x^2$` inline or `$$` on separate lines around a display equation. Use a fenced `mermaid` block for diagrams. Reference bundled files with `![Sketch](assets/sketch.svg)` and `[Notes](assets/notes.pdf)`. External links still require a network connection.

## Build a file locally

Use a dedicated attachment directory. The packer includes every supported file there, including subdirectories. Omit `--assets assets` when there are no attachments.

```sh
python tools/pack.py content.md --title "Field notes" --assets assets --tag Study -o field-notes.codexview
```

In the standalone toolkit use `python pack.py`. In the plugin use `scripts/pack.py`. Use a new output path. The standalone packer can replace an existing file.

- Use 1–200 characters for the title, up to 20 tags with at most 40 characters each and up to 2 MiB of Markdown.
- Keep both total attachment size and final archive within 50 MiB. Allow at most 998 attachments. Use relative paths shorter than 240 characters with forward slashes. Avoid symbolic links and parent traversal.
- Supported files include HTML, PDF, DOCX, legacy DOC, PNG, JPEG, WebP, GIF, BMP, SVG and AVIF. Legacy DOC requires an external reader. Image decoding depends on the device. HTML preview is sanitized.
- Keep the original archive for migration. Reading preferences, folders and cached images or PDFs are local to the library.
