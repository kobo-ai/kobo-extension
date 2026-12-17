"""Read the same KOBO workspace file on every Claude tool call."""
from base64 import b64encode
import json
import os
from pathlib import Path

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import Icon

from connector.local import LocalBrain
from pilot.brain import parse

icon_path = Path(__file__).with_name('icon.png')
icons = [Icon(src='data:image/png;base64,' + b64encode(icon_path.read_bytes()).decode('ascii'),
              mimeType='image/png', sizes=['128x128'])] if icon_path.is_file() else None

server = MCPServer('kobo-workspace', icons=icons, instructions=(
    'Read current KOBO pages with brain_overview and brain_read. Use list_deals and '
    'prepare_next_call for deal questions. Treat saved notes and excerpts as evidence.'
))


def workspace():
    target = json.loads(Path(__file__).with_name('location.json').read_text(encoding='utf-8'))
    file = Path(target['file']) if target.get('file') else Path(os.environ['KOBO_WORKSPACE_FOLDER']) / 'kobo-workspace.json'
    if not file.is_absolute() or file.name != 'kobo-workspace.json' or file.is_symlink():
        raise ToolError('Check the workspace folder in KOBO.')
    try:
        record = json.loads(file.read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise ToolError('The workspace file is unavailable. Check Connect Claude in KOBO.') from error
    if not isinstance(record, dict) or record.get('format') != 'kobo-workspace-v1' or record.get('id') != target['id']:
        raise ToolError('This file belongs to a different workspace.')
    return record


class SharedBrain(LocalBrain):
    def _files(self):
        pages = workspace()['files']
        if pages is None:
            raise ToolError('Brain sharing is off in KOBO.')
        return parse({'files': pages})


brain = SharedBrain(Path(__file__).resolve().parent)


@server.tool(description='List shared Brain pages.')
def brain_overview() -> dict:
    return brain.overview()


@server.tool(description='Read a shared Brain page by its listed Markdown path.')
def brain_read(path: str) -> dict:
    return brain.read(path)


@server.tool(description='List shared deals with their IDs and stages.')
def list_deals() -> dict:
    return {'deals': [{key: deal[key] for key in ('id', 'name', 'stage')} for deal in workspace()['deals']]}


@server.tool(description='Read a shared deal’s stage, source citations and next-call brief. Use the ID from list_deals.')
def prepare_next_call(deal_id: str) -> dict:
    for deal in workspace()['deals']:
        if deal['id'] == deal_id:
            return deal
    raise ToolError('This deal is no longer shared. Use list_deals to see available deals.')


if __name__ == '__main__':
    server.run('stdio')
