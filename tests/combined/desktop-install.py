"""Start the packed connector using its manifest, as a desktop host would."""
import asyncio
import json
import os
from pathlib import Path
import tempfile
from zipfile import ZipFile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[2]


async def check_install(package, brain, allow_writes):
    manifest = json.loads((package / 'manifest.json').read_text())
    config = manifest['server']['mcp_config']
    values = {
        '${__dirname}': str(package),
        '${user_config.brain_folder}': str(brain),
        '${user_config.allow_writes}': str(allow_writes).lower(),
    }
    parameters = StdioServerParameters(
        command=config['command'],
        args=[values.get(arg, arg) for arg in config['args']],
        env={**{key: values[value] for key, value in config['env'].items()},
             'PATH': os.environ['PATH'], 'KOBO_STATE': str(brain.parent / 'state')},
    )
    async with stdio_client(parameters) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            assert len((await session.list_tools()).tools) == 6
            overview = json.loads((await session.call_tool('brain_overview', {})).content[0].text)
            assert 'README.md' in overview['files'] and overview['writable'] == allow_writes
            note = brain / 'notes' / 'meeting.md'
            result = await session.call_tool('brain_write', {'path': 'notes/meeting.md', 'text': 'Meeting on Thursday.'})
            if allow_writes:
                assert note.read_text().strip() == 'Meeting on Thursday.'
            else:
                assert 'read_only' in json.loads(result.content[0].text)['error'] and not note.exists()


async def main():
    with tempfile.TemporaryDirectory() as temporary:
        package = Path(temporary) / 'installed connector'
        brain = Path(temporary) / 'Example Brain'
        brain.mkdir()
        (brain / 'README.md').write_text('# Example brain\n')
        with ZipFile(ROOT / 'dist' / 'kobo-brain.mcpb') as archive:
            archive.extractall(package)
        await check_install(package, brain, False)
        await check_install(package, brain, True)
        print('Packaged connector passed read-only and writable MCP sessions.')


if __name__ == '__main__':
    asyncio.run(main())
