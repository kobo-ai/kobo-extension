"""Read the notes included in a personal KOBO installer."""
import json
from pathlib import Path

from connector.desktop import build
from connector.local import LocalBrain
from pilot.brain import parse


class SnapshotBrain(LocalBrain):
    def __init__(self, path):
        super().__init__(path.parent)
        self.pages = parse(json.loads(path.read_text(encoding='utf-8')))

    def _files(self):
        return self.pages


if __name__ == '__main__':
    store = SnapshotBrain(Path(__file__).resolve().with_name('snapshot.json'))
    build(store, snapshot=True).run('stdio')
