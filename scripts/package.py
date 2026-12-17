"""Build the folder connector, the snapshot template, and the Chrome ZIP."""
import argparse
import json
import os
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
target = parser.add_mutually_exclusive_group()
target.add_argument('--web-store', choices=['draft', 'release'], help='Create the first-upload ZIP or the Drive-enabled Store release.')
target.add_argument('--drive-pilot', action='store_true', help='Build for the registered KOBO test client.')
args = parser.parse_args()
OUT = ROOT / 'dist'
OUT.mkdir(exist_ok=True)
extension = ROOT / 'extension'
desktop = ROOT / 'desktop'
manifest = json.loads((desktop / 'manifest.json').read_text())
assert manifest['version'] == json.loads((extension / 'manifest.json').read_text())['version']


def pack_connector(output, config, entry_point, modules=('connector', 'pilot')):
    files = {'manifest.json': (json.dumps(config, indent=2) + '\n').encode(),
             config['icon']: (extension / 'icons/icon-128.png').read_bytes(),
             'server.py': (desktop / entry_point).read_bytes(), 'LICENSE': (ROOT / 'LICENSE').read_bytes()}
    for name in ['pyproject.toml', 'uv.lock']:
        files[name] = (desktop / name).read_bytes()
    for folder in modules:
        for file in sorted((desktop / folder).glob('*.py')):
            files[file.relative_to(desktop).as_posix()] = file.read_bytes()
    with ZipFile(output, 'w') as archive:
        for name, content in files.items():
            archive.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)


pack_connector(OUT / 'kobo-brain.mcpb', manifest, 'server.py')
deal_manifest = json.loads(json.dumps(manifest))
deal_manifest.update(name='kobo-deal-review', display_name='KOBO Deal Review',
                     description='Read the current stage, evidence and call brief for one deal.')
deal_manifest['user_config'] = {'deal_folder': {
    'type': 'directory', 'title': 'Deal folder', 'required': True,
    'description': 'Select the same folder you chose in KOBO Deal Review.'}}
deal_manifest['server']['mcp_config']['env'] = {'KOBO_DEAL_FOLDER': '${user_config.deal_folder}'}
pack_connector(extension / 'assets' / 'deal-review.mcpb', deal_manifest, 'deal.py', modules=())

manifest.pop('user_config')
manifest['name'] = 'kobo-brain-snapshot'
manifest['display_name'] = 'KOBO Brain Snapshot'
manifest['description'] = 'Read the KOBO notes you included from Chrome.'
manifest['server']['mcp_config'].pop('env')
template = extension / 'assets' / 'snapshot-template.mcpb'
template.parent.mkdir(exist_ok=True)
pack_connector(template, manifest, 'snapshot.py')

manifest.update(name='kobo-workspace', display_name='KOBO Workspace',
                description='Read your live KOBO Brain and shared deals.')
manifest['user_config'] = {'folder': {'type': 'directory', 'title': 'KOBO folder', 'required': True,
                                      'description': 'Select the custom folder you chose in KOBO.'}}
manifest['server']['mcp_config']['env'] = {'KOBO_WORKSPACE_FOLDER': '${user_config.folder}'}
pack_connector(extension / 'assets/workspace.mcpb', manifest, 'workspace.py')

# OAuth client IDs and extension public keys are public identifiers. A local-only
# build does not request Google identity, alarm, or Google API host permissions.
chrome_manifest = json.loads((extension / 'manifest.json').read_text())
client_id = os.environ.get('KOBO_GOOGLE_CLIENT_ID')
public_key = os.environ.get('KOBO_EXTENSION_PUBLIC_KEY')
if args.web_store == 'draft':
    chrome_manifest['version'] = '0.0.0.1'
    chrome_manifest['description'] = 'Save selected passages with source links, check for hidden text, and organize your notes in a local graph and wiki.'
    client_id = None
elif args.web_store == 'release':
    pilot = json.loads((ROOT / 'scripts' / 'drive-pilot.json').read_text())
    if not client_id or client_id == pilot['client_id']:
        raise SystemExit('Set KOBO_GOOGLE_CLIENT_ID to the Chrome OAuth client registered to the Store item ID.')
    # The Store assigns the signing identity. An unpacked pilot can have a different key.
    public_key = None
elif args.drive_pilot:
    pilot = json.loads((ROOT / 'scripts' / 'drive-pilot.json').read_text())
    client_id = pilot['client_id']
    public_key = pilot['key']
if client_id:
    if not re.fullmatch(r'[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com', client_id):
        raise SystemExit('Expected the public client ID of a Chrome Extension OAuth client.')
    chrome_manifest['oauth2'] = {'client_id': client_id, 'scopes': ['https://www.googleapis.com/auth/drive.file']}
    chrome_manifest['permissions'] += ['identity', 'alarms']
    chrome_manifest['optional_host_permissions'].append('https://www.googleapis.com/*')
    if public_key:
        chrome_manifest['key'] = public_key

chrome_zip = OUT / ('kobo-drive-pilot.zip' if args.drive_pilot else 'kobo-extension.zip')
if args.web_store:
    chrome_zip = OUT / ('kobo-store-first-upload.zip' if args.web_store == 'draft' else 'kobo-store-release.zip')
with ZipFile(chrome_zip, 'w', ZIP_DEFLATED) as archive:
    archive.write(ROOT / 'LICENSE', 'LICENSE' if args.web_store else 'kobo-extension/LICENSE')
    for file in sorted(extension.rglob('*')):
        if file.is_file() and not any(part.startswith('.') for part in file.relative_to(extension).parts):
            name = file.relative_to(extension).as_posix()
            if args.web_store and name == 'INSTALL.txt':
                continue
            if not args.web_store:
                name = 'kobo-extension/' + name
            if file == extension / 'manifest.json':
                archive.writestr(name, json.dumps(chrome_manifest, indent=2))
            else:
                archive.write(file, name)
print(chrome_zip)
print('Packaged Chrome with Google Drive sync.' if client_id else 'Packaged local-only Chrome. Set KOBO_GOOGLE_CLIENT_ID for Drive sync.')
