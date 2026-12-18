"""Allow one unpacked KOBO extension to call the installed Mac beta."""
import json, os, re, sys, tempfile
from pathlib import Path
if len(sys.argv) != 3 or not re.fullmatch('[a-p]{32}', sys.argv[1]):
    sys.exit('Usage: python3 register.py EXTENSION_ID "/path/to/KOBO Brain.app"')
host = Path(sys.argv[2]).resolve() / 'Contents/MacOS/KOBOHost'
if not host.is_file() or not os.access(host, os.X_OK):
    sys.exit('Install the Mac app first.')
name = 'com.kobonow.brain'
directory = Path.home() / 'Library/Application Support/Google/Chrome/NativeMessagingHosts'
directory.mkdir(exist_ok=True, parents=True)
with tempfile.NamedTemporaryFile('w', dir=directory, delete=False) as file:
    json.dump(dict(name=name, description='Save web captures to KOBO Brain', path=str(host),
                   type='stdio', allowed_origins=['chrome-extension://' + sys.argv[1] + '/']), file)
os.replace(file.name, directory / (name + '.json'))
