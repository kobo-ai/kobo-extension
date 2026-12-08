"""Build the Chrome ZIP and Claude Desktop bundle from release sources."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
OUT.mkdir(exist_ok=True)
extension = ROOT / 'extension'
desktop = ROOT / 'desktop'
version = json.loads((extension / 'manifest.json').read_text())['version']
assert json.loads((desktop / 'manifest.json').read_text())['version'] == version

with ZipFile(OUT / 'kobo-extension.zip', 'w', ZIP_DEFLATED) as archive:
    for file in sorted(extension.rglob('*')):
        if file.is_file() and not any(part.startswith('.') for part in file.relative_to(extension).parts):
            archive.write(file, 'kobo-extension/' + file.relative_to(extension).as_posix())

with ZipFile(OUT / 'kobo-brain.mcpb', 'w', ZIP_DEFLATED) as archive:
    for name in ['manifest.json', 'server.py', 'pyproject.toml', 'uv.lock']:
        archive.write(desktop / name, name)
    for folder in ['connector', 'pilot']:
        for file in sorted((desktop / folder).glob('*.py')):
            archive.write(file, file.relative_to(desktop))
    archive.write(ROOT / 'LICENSE', 'LICENSE')
