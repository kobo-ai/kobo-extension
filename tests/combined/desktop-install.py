"""Start the packed connector using its manifest, as a desktop host would."""
import asyncio
import json
import os
import subprocess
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


async def check_snapshot(temporary):
    with ZipFile(ROOT / 'dist' / 'kobo-extension.zip') as archive:
        archive.extractall(temporary)
    product = temporary / 'KOBO Brain.mcpb'
    subprocess.run(['node', str(Path(__file__).with_name('claude-setup.js')),
                    str(temporary / 'kobo-extension'), str(product)], check=True)
    package = temporary / 'personal installer'
    with ZipFile(product) as archive:
        snapshot = archive.read('snapshot.json')
        assert b'private-log-marker' not in snapshot
        assert {file['path'] for file in json.loads(snapshot)['files']} == {'README.md', 'notes/meeting.md'}
        archive.extractall(package)
    manifest = json.loads((package / 'manifest.json').read_text())
    assert 'user_config' not in manifest
    config = manifest['server']['mcp_config']
    params = StdioServerParameters(command=config['command'],
                                  args=[arg.replace('${__dirname}', str(package)) for arg in config['args']],
                                  env={'PATH': os.environ['PATH']})
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            assert {tool.name for tool in (await session.list_tools()).tools} == {'brain_read', 'brain_overview'}
            result = await session.call_tool('brain_read', {'path': 'notes/meeting.md'})
            assert 'café opening on Thursday' in json.loads(result.content[0].text)['text']
            overview = json.loads((await session.call_tool('brain_overview', {})).content[0].text)
            assert not overview['writable'] and len(overview['files']) == 2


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
        await check_snapshot(Path(temporary))
        print('Folder connector and Chrome-generated snapshot both passed MCP checks.')


if __name__ == '__main__':
    asyncio.run(main())
