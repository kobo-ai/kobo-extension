"""Build the folder connector, the snapshot template, and the Chrome ZIP."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
OUT.mkdir(exist_ok=True)
extension = ROOT / 'extension'
desktop = ROOT / 'desktop'
manifest = json.loads((desktop / 'manifest.json').read_text())
assert manifest['version'] == json.loads((extension / 'manifest.json').read_text())['version']


def pack_connector(output, config, entry_point):
    files = {'manifest.json': (json.dumps(config, indent=2) + '\n').encode(),
             'server.py': (desktop / entry_point).read_bytes(), 'LICENSE': (ROOT / 'LICENSE').read_bytes()}
    for name in ['pyproject.toml', 'uv.lock']:
        files[name] = (desktop / name).read_bytes()
    for folder in ['connector', 'pilot']:
        for file in sorted((desktop / folder).glob('*.py')):
            files[file.relative_to(desktop).as_posix()] = file.read_bytes()
    with ZipFile(output, 'w') as archive:
        for name, content in files.items():
            archive.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)


pack_connector(OUT / 'kobo-brain.mcpb', manifest, 'server.py')
manifest.pop('user_config')
manifest['name'] = 'kobo-brain-snapshot'
manifest['display_name'] = 'KOBO Brain Snapshot'
manifest['description'] = 'Read the KOBO notes you included from Chrome.'
manifest['server']['mcp_config'].pop('env')
template = extension / 'assets' / 'snapshot-template.mcpb'
template.parent.mkdir(exist_ok=True)
pack_connector(template, manifest, 'snapshot.py')

with ZipFile(OUT / 'kobo-extension.zip', 'w', ZIP_DEFLATED) as archive:
    for file in sorted(extension.rglob('*')):
        if file.is_file() and not any(part.startswith('.') for part in file.relative_to(extension).parts):
            archive.write(file, 'kobo-extension/' + file.relative_to(extension).as_posix())
