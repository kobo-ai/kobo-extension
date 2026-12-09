"""Exercise the packed connector against a brief written by the Chromium extension."""
import asyncio
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[2]


async def check(root):
    with ZipFile(ROOT / 'dist/kobo-extension.zip') as archive:
        archive.extractall(root)
    extension = root / 'kobo-extension'
    package = root / 'connector'
    with ZipFile(extension / 'assets/deal-review.mcpb') as archive:
        archive.extractall(package)
    folder = root / 'deal'
    folder.mkdir()
    file = folder / 'kobo-deal.json'
    subprocess.run(['node', 'tests/deals.test.js', str(extension)], cwd=ROOT, check=True,
                   env={**os.environ, 'KOBO_TEST_DEAL_FILE': str(file)})
    manifest = json.loads((package / 'manifest.json').read_text())
    config = manifest['server']['mcp_config']
    assert config['env'] == {'KOBO_DEAL_FOLDER': '${user_config.deal_folder}'}
    params = StdioServerParameters(command=config['command'],
                                  args=[arg.replace('${__dirname}', str(package)) for arg in config['args']],
                                  env={'KOBO_DEAL_FOLDER': str(folder), 'PATH': os.environ['PATH']})
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            assert [tool.name for tool in (await session.list_tools()).tools] == ['prepare_next_call']
            first = await session.call_tool('prepare_next_call', {})
            assert not first.is_error
            brief = json.loads(first.content[0].text)['brief']
            assert 'Traction: 18 paying accounts [S1]' in brief and 'Beta confidential' not in brief
            record = json.loads(file.read_text())
            record['brief'] = 'New evidence from the follow-up call.'
            file.write_text(json.dumps(record))
            second = await session.call_tool('prepare_next_call', {})
            assert json.loads(second.content[0].text)['brief'] == record['brief']
            file.unlink()
            assert (await session.call_tool('prepare_next_call', {})).is_error


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temporary:
        asyncio.run(check(Path(temporary)))
    print('PASS packed deal connector: browser output, scoped MCP tool, same-session refresh and missing file')
