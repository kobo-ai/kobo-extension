"""Build the folder connector, the snapshot template, and the Chrome ZIP."""
import argparse
import json
import os
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--drive-pilot', action='store_true', help='Build for the registered KOBO test client.')
args = parser.parse_args()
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

# OAuth client IDs and extension public keys are public identifiers. A local-only
# build does not request Google identity, alarm, or Google API host permissions.
chrome_manifest = json.loads((extension / 'manifest.json').read_text())
client_id = os.environ.get('KOBO_GOOGLE_CLIENT_ID')
public_key = os.environ.get('KOBO_EXTENSION_PUBLIC_KEY')
if args.drive_pilot:
    pilot = json.loads((ROOT / 'scripts' / 'drive-pilot.json').read_text())
    client_id = pilot['client_id']
    public_key = pilot['key']
if client_id:
    if not re.fullmatch(r'[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com', client_id):
        raise SystemExit('Expected the public client ID of a Chrome Extension OAuth client.')
    chrome_manifest['oauth2'] = {'client_id': client_id, 'scopes': ['https://www.googleapis.com/auth/drive.file']}
    chrome_manifest['permissions'] += ['identity', 'alarms']
    chrome_manifest['optional_host_permissions'] = ['https://www.googleapis.com/*']
    if public_key:
        chrome_manifest['key'] = public_key

chrome_zip = OUT / ('kobo-drive-pilot.zip' if args.drive_pilot else 'kobo-extension.zip')
with ZipFile(chrome_zip, 'w', ZIP_DEFLATED) as archive:
    for file in sorted(extension.rglob('*')):
        if file.is_file() and not any(part.startswith('.') for part in file.relative_to(extension).parts):
            name = 'kobo-extension/' + file.relative_to(extension).as_posix()
            if file == extension / 'manifest.json':
                archive.writestr(name, json.dumps(chrome_manifest, indent=2))
            else:
                archive.write(file, name)
print('Packaged Chrome with Google Drive sync.' if client_id else 'Packaged local-only Chrome. Set KOBO_GOOGLE_CLIENT_ID for Drive sync.')
