"""Read one tenant's brain files and build the /brain overview and zip.

File contents come from a user's volume and are data only: paths are checked
against a strict pattern here, and the zip is built on the host.
"""
import io
import re
import time
import zipfile

SEGMENT = r'[A-Za-z0-9][A-Za-z0-9._-]{0,79}'
PATH = re.compile(rf'(?:{SEGMENT}/){{0,3}}{SEGMENT}\.md')
LINK = re.compile(r'\[\[([^\[\]|#\n]{1,120})(?:[|#][^\[\]\n]{0,120})?\]\]')
MAX_FILES, MAX_BYTES = 200, 64_000_000

class BrainError(Exception):
    pass


def parse(listing):
    """Validate the helper output. Returns [(path, text, mtime)] sorted by path."""
    if not isinstance(listing, dict) or listing.get('error') or not isinstance(listing.get('files'), list):
        raise BrainError('brain_unavailable')
    files, total = [], 0
    for item in listing['files'][:MAX_FILES + 1]:
        path, text, mtime = item.get('path'), item.get('text'), item.get('mtime')
        if (not isinstance(path, str) or not PATH.fullmatch(path) or not isinstance(text, str)
                or not isinstance(mtime, (int, float))):
            continue  # Skip anything that is not a plainly named Markdown file.
        total += len(text.encode())
        files.append((path, text, float(mtime)))
    if len(files) > MAX_FILES or total > MAX_BYTES:
        raise BrainError('brain_too_large')
    return sorted(files)


def links(files):
    """Count wikilinks that point at an existing brain file."""
    names = {path[:-3] for path, _, _ in files}
    return sum(1 for path, text, _ in files for target in LINK.findall(text)
               if target.strip().removesuffix('.md') in names and target.strip().removesuffix('.md') != path[:-3])


def overview(files, *, clock=time.gmtime):
    if not files:
        return 'Your brain is empty so far. Tell me about your company and I will set it up.'
    folders = {}
    for path, _, _ in files:
        if '/' in path:
            top = path.split('/', 1)[0]
            folders[top] = folders.get(top, 0) + 1
    changed = time.strftime('%d %b %Y, %H:%M UTC', clock(max(m for _, _, m in files)))
    count = lambda n, word: f'{n} {word}' + ('' if n == 1 else 's')
    lines = [f'Your brain: {count(len(files), "file")} in {count(len(folders), "folder")}, '
             f'{count(links(files), "link")}. Last change {changed}.']
    if folders:
        lines.append(' · '.join(f'{name}/ {n}' for name, n in sorted(folders.items())))
    lines.append("It's yours. The zip holds plain Markdown and opens in any editor, including Obsidian.")
    return '\n'.join(lines)


def archive(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as bundle:
        for path, text, mtime in files:
            info = zipfile.ZipInfo('brain/' + path, time.gmtime(max(mtime, 315532800))[:6])
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            bundle.writestr(info, text)
    return buffer.getvalue()
