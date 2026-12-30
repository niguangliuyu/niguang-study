"""Build source archives from a reviewed Git commit, excluding local and generated files."""
from pathlib import Path
import io
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "release"


def distributable(file):
    if file.name.startswith('.env') and file.name not in ('.env.example', '.env.ip.example'):
        return False
    return file.name not in ('local.properties', 'sender.json') and file.suffix not in (
        '.log', '.pyc', '.sqlite3', '.db', '.keystore', '.jks', '.key', '.pem', '.p12')


def main():
    OUTPUT.mkdir(exist_ok=True)
    rev = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    for name, paths in {
        'source': [],
        'plugin': ['.agents', 'plugin', 'tools/install-plugin.ps1', 'LICENSE', 'README.md', 'README.zh-CN.md'],
        'relay': ['relay', 'deploy', '.dockerignore', 'docs', 'LICENSE', 'README.md', 'README.zh-CN.md'],
    }.items():
        data = subprocess.check_output(['git', 'archive', '--format=zip', rev, *paths], cwd=ROOT)
        with zipfile.ZipFile(io.BytesIO(data)) as files:
            if not all(distributable(Path(path)) for path in files.namelist()):
                raise ValueError('Check the committed files for private configuration')
        output = OUTPUT / f'niguang-study-{name}.zip'
        output.write_bytes(data)
        print(output)


if __name__ == '__main__':
    main()
