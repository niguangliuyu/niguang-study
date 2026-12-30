"""Package the actual final reply and only its explicitly selected attachments."""
import argparse
import datetime
import json
import pathlib
import re
import shutil
import sys
import tempfile
import urllib.parse
from pack import package, SUPPORTED, tr
from client import upload


def export(markdown, title, attachments, output):
    content = pathlib.Path(markdown).read_text(encoding='utf-8-sig')
    with tempfile.TemporaryDirectory() as temp:
        folder = pathlib.Path(temp)
        used = set()
        additional = []
        for item in attachments:
            file = pathlib.Path(item).resolve(strict=True)
            if not file.is_file() or not SUPPORTED.search(file.name):
                raise ValueError(tr(f'不支持的附件：{file.name}', f"Unsupported attachment: {file.name}"))
            name = file.name
            if name in used:
                raise ValueError(tr(f'附件重名，请先重命名：{name}', f"Duplicate attachment name. Rename first: {name}"))
            used.add(name)
            shutil.copyfile(file, folder / name)
            target = 'assets/' + name
            old_content = content
            for source in (str(file), file.as_posix(), file.as_uri(), urllib.parse.quote(file.as_posix(), safe='/:'), item):
                # Replace Markdown destinations only; ordinary prose paths are kept intact.
                content = content.replace('](' + source + ')', '](' + target + ')')
                content = content.replace('](<' + source + '>)', '](<' + target + '>)')
                content = content.replace('src="' + source + '"', 'src="' + target + '"')
            if content == old_content and target not in content:
                label = name.replace('[', '').replace(']', '')
                additional.append(f'- [{label}](<{target}>)')
        if additional:
            content += tr('\n\n## 随附文件\n\n', "\n\n## Attachments\n\n") + '\n'.join(additional) + '\n'
        data = package(content, title, folder if used else None)
        destination = pathlib.Path(output)
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists():
            raise ValueError(tr('输出文件已存在，请使用新文件名。', "File already exists. Choose a new name."))
        destination.write_bytes(data)
        return destination


def main():
    parser = argparse.ArgumentParser(description=tr('将最终回复完整打包，并按电脑管理器的授权名单同步', "Package the full reply and send it to paired receivers"))
    parser.add_argument('markdown')
    parser.add_argument('--title', required=True)
    parser.add_argument('--asset', action='append', default=[])
    parser.add_argument('--output', required=True)
    parser.add_argument('--local-only', action='store_true')
    args = parser.parse_args()
    try:
        output = export(args.markdown, args.title, args.asset, args.output)
    except Exception as error:
        print(json.dumps({'status': 'export_failed', 'reason': str(error)}, ensure_ascii=False))
        return 1
    if args.local_only:
        result = {'status': 'local_only', 'path': str(output.resolve()), 'reason': tr('用户选择仅本地保存', "Local export requested")}
    else:
        try:
            result = upload(output)
        except Exception as error:
            result = {'status': 'upload_failed', 'path': str(output.resolve()), 'reason': str(error)}
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    raise SystemExit(main())
