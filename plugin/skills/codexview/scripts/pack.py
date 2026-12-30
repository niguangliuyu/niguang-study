#!/usr/bin/env python3
"""Create .codexview packages using Python's standard library only."""
import argparse
import locale
import os
import datetime
import json
import pathlib
import re
import zipfile


def tr(zh, en):
    """Use the requested interface language, then the system locale."""
    lang = os.getenv("CODEXVIEW_LANG") or locale.getlocale()[0] or "en"
    return zh if lang.lower().startswith(("zh", "chinese")) else en


SUPPORTED = re.compile(r"\.(html?|pdf|docx?|png|jpe?g|webp|gif|bmp|svg|avif)$", re.I)
LIMIT = 50 * 1024 * 1024


def package(content, title, assets=None, tags=None):
    import io
    if not title.strip() or len(title) > 200:
        raise ValueError(tr('标题应为 1–200 个字符', "Title must be 1\u2013200 characters"))
    tags = tags or []
    if len(tags) > 20 or any(len(t) > 40 for t in tags):
        raise ValueError(tr('最多 20 个标签，每个最多 40 个字符', "Use up to 20 tags of at most 40 characters each"))
    if len(content.encode("utf-8")) > 2 * 1024 * 1024:
        raise ValueError(tr('正文超过 2 MB', "Body exceeds 2 MB"))
    files = {}
    if assets:
        root = pathlib.Path(assets).resolve()
        if not root.is_dir():
            raise ValueError(tr('附件目录不存在', "Attachment directory does not exist"))
        for file in sorted(root.rglob("*")):
            if file.is_symlink():
                raise ValueError(tr(f'不允许符号链接：{file}', f"Symbolic links are not allowed: {file}"))
            if not file.is_file():
                continue
            if not file.resolve().is_relative_to(root):
                raise ValueError(tr('附件路径超出目录', "Attachment path outside directory"))
            path = "assets/" + file.relative_to(root).as_posix()
            if not SUPPORTED.search(path):
                raise ValueError(tr(f'不支持的附件：{file.name}', f"Unsupported attachment: {file.name}"))
            if len(path) >= 240 or any(c in path for c in "\\:"):
                raise ValueError(tr(f'附件路径不合法或过长：{path}', f"Invalid or long attachment path: {path}"))
            if file.stat().st_size + sum(map(len, files.values())) > LIMIT:
                raise ValueError(tr('附件总大小超过 50 MB', "Combined attachments exceed 50 MB"))
            files[path] = file.read_bytes()
    if len(files) > 998:
        raise ValueError(tr('包内文件最多 1000 个', "Limit of 1,000 files per package"))
    manifest = {
        "format": "codexview", "version": 1, "title": title.strip(),
        "created": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "entry": "content.md", "tags": tags,
        "attachments": [{"path": path, "name": path.split("/")[-1]} for path in files],
    }
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        archive.writestr("content.md", content)
        for path, data in files.items():
            archive.writestr(path, data)
    if len(output.getvalue()) > LIMIT:
        raise ValueError(tr('展示包超过 50 MB', "Package exceeds 50 MB"))
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=tr('打包 Codex 回答，完整保留正文和附件', "Package a Codex reply with its attachments"))
    parser.add_argument("markdown", type=pathlib.Path)
    parser.add_argument("--title", required=True)
    parser.add_argument("--assets", type=pathlib.Path)
    parser.add_argument("--tag", action="append", default=[])
    parser.add_argument("--output", "-o", type=pathlib.Path, required=True)
    args = parser.parse_args()
    try:
        data = package(args.markdown.read_text(encoding="utf-8-sig"), args.title, args.assets, args.tag)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(data)
    except (OSError, ValueError) as error:
        parser.exit(1, tr(f'打包失败：{error}\n', f"Packaging failed: {error}\n"))
    print(tr(f'已生成：{args.output.resolve()}（{len(data):,} 字节）', f"Created {args.output.resolve()} ({len(data):,} bytes)"))


if __name__ == "__main__":
    main()
