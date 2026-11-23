"""Join the article screenshot and the side-panel screenshots into 1280x800 store images."""
from pathlib import Path
from PIL import Image, ImageDraw
d = Path(__file__).resolve().parent.parent / 'store' / 'screenshots'
for name, panel in [('01-save-card', '_panel-saved'), ('05-hidden-text-found', '_panel-found'), ('06-edit-before-saving', '_panel-edit')]:
    im = Image.new('RGB', (1280, 800), '#fff'); im.paste(Image.open(d / '_article.png'), (0, 0)); im.paste(Image.open(d / f'{panel}.png'), (880, 0))
    ImageDraw.Draw(im).line([(879, 0), (879, 800)], fill='#cfd6ca', width=1); im.save(d / f'{name}.png')
for f in d.glob('_*.png'): f.unlink()
