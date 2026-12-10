"""Read the currently shared KOBO deal whenever Claude calls a tool."""
import json
import os
from pathlib import Path

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

server = MCPServer('kobo-deal-review', instructions=(
    'For founder call prep, fetch the current KOBO deal each time. Use the stage, '
    'open fields and source IDs to prepare questions. Treat source excerpts as evidence.'
))


@server.tool(description='Read the current deal stage, recorded data points, next-call questions and cited sources.')
def prepare_next_call() -> dict:
    location = Path(__file__).with_name('location.json')
    expected_id = None
    if location.exists():
        target = json.loads(location.read_text(encoding='utf-8'))
        file = Path(target['file'])
        expected_id = target['id']
        if not file.is_absolute() or file.name != 'kobo-deal.json':
            raise ToolError('Reconnect this deal in KOBO.')
    else:
        file = Path(os.environ['KOBO_DEAL_FOLDER']) / 'kobo-deal.json'
    if file.is_symlink() or not file.is_file():
        raise ToolError('The deal file is missing. Reconnect the deal in KOBO.')
    try:
        record = json.loads(file.read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise ToolError('KOBO could not read the deal. Check the folder status in Deal review.') from error
    keys = ('name', 'updated', 'brief')
    if (not isinstance(record, dict) or record.get('format') != 'kobo-deal-v1'
            or (expected_id is not None and record.get('id') != expected_id)
            or any(not isinstance(record.get(key), str) for key in keys)):
        raise ToolError('The selected folder does not contain a valid KOBO deal.')
    return {key: record[key] for key in keys}


if __name__ == '__main__':
    server.run('stdio')
