"""contact sheet for review: sheet.py rawdir out.png clip:frame,frame ..."""
import sys, numpy as np
from PIL import Image
W, H = 380, 330
d, out, *items = sys.argv[1:]
ims = []
for it in items:
    n, f = it.split(':'); a = np.fromfile(f'{d}/{n}.raw', np.uint8).reshape(-1, H, W, 4)
    ims += [Image.fromarray(a[int(i)]) for i in f.split(',')]
c = min(5, len(ims)); s = Image.new('RGB', (c * W, -(-len(ims) // c) * H), (92, 120, 140))
for i, m in enumerate(ims):
    s.paste(m, (i % c * W, i // c * H), m)
s.save(out)
