"""Packs rendered frames + hand-drawn props into src/cat.pak, and writes the sprite sheet PNG/JSON.
pak: 'CATP' u32 nclips u32 nframes, then clips {char[16], u32 first, u32 count, f32 fps, u32 loop, f32 dist}
     then frames {i16 dx, dy, w, h, u32 off, size}, then PNG bytes. dx,dy = top-left relative to the ground point."""
import sys, io, json, math, struct
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
W, H, OX, OY = 380, 330, 190, 268   # OY is a little under the rig's zero so the near paws touch the floor
raw, here = sys.argv[1], sys.argv[2]

def enc(im, ox, oy, colors=160):
    a = np.array(im); ys, xs = np.nonzero(a[..., 3] > 4)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    c = im.crop((x0, y0, x1, y1)); b = io.BytesIO()
    c.quantize(colors, Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG).save(b, 'PNG', optimize=True) if colors else c.save(b, 'PNG', optimize=True)
    return (int(x0) - ox, int(y0) - oy, int(x1 - x0), int(y1 - y0)), b.getvalue(), c

def clip_job(n):
    a = np.fromfile(f'{raw}/{n}.raw', np.uint8).reshape(-1, H, W, 4)
    return [enc(Image.fromarray(f), OX, OY, 255) for f in a]

def draw(w, h, fn):
    k = 8; im = Image.new('RGBA', (w * k, h * k)); fn(ImageDraw.Draw(im), k, im); return im.resize((w, h), Image.LANCZOS)

def props():
    out = {}
    def heart(d, k, im):
        P = [(16 * math.sin(t) ** 3, -(13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))) for t in np.linspace(0, 2 * math.pi, 90)]
        d.polygon([((14 + x * .78) * k, (13 + y * .78) * k) for x, y in P], fill=(255, 104, 138, 255)); d.ellipse([7 * k, 6 * k, 11 * k, 9 * k], fill=(255, 214, 224, 255))
    out['p_heart'] = [draw(28, 28, heart)]
    def z(d, k, im):
        for w, c in ((5, (255, 255, 255, 230)), (2.6, (92, 112, 190, 255))): d.line([(5 * k, 5 * k), (16 * k, 5 * k), (5 * k, 17 * k), (16 * k, 17 * k)], fill=c, width=int(w * k), joint='curve')
    out['p_zzz'] = [draw(22, 23, z)]
    def anger(d, k, im):
        for sx in (-1, 1):
            for sy in (-1, 1): d.line([((13 + sx * 10) * k, (13 + sy * 3.5) * k), ((13 + sx * 4) * k, (13 + sy * 4) * k), ((13 + sx * 3.5) * k, (13 + sy * 10) * k)], fill=(226, 58, 58, 255), width=3 * k, joint='curve')
    out['p_anger'] = [draw(26, 26, anger)]
    def pawp(d, k, im):
        c = (84, 70, 78, 175); d.ellipse([6 * k, 9 * k, 16 * k, 17 * k], fill=c)
        for x, y in ((3, 7), (7.5, 3), (13, 3), (17.5, 7)): d.ellipse([x * k, y * k, (x + 4) * k, (y + 5.4) * k], fill=c)
    out['p_paw'] = [draw(24, 20, pawp)]
    def scr(d, k, im):
        for i in range(4):
            x = 8 + i * 13; P = [((x + 7 * math.sin(t * 1.4 + i)) * k, (6 + t * 74) * k) for t in np.linspace(0, 1, 40)]
            for j, (a, b) in enumerate(P):
                w = 2.3 * math.sin(math.pi * (j + 1) / 42) + .3
                d.ellipse([a - (w + .9) * k, b - w * k, a + (w - .2) * k, b + w * k], fill=(250, 250, 255, 200)); d.ellipse([a - w * k * .5, b - w * k, a + w * k, b + w * k], fill=(48, 44, 56, 215))
    out['p_scratch'] = [draw(66, 88, scr)]
    def yarn(a):
        def f(d, k, im):
            R = 19; c = 21; m = Image.new('L', im.size); ImageDraw.Draw(m).ellipse([(c - R) * k, (c - R) * k, (c + R) * k, (c + R) * k], fill=255)
            t = Image.new('RGBA', im.size, (206, 58, 92, 255)); q = ImageDraw.Draw(t)
            for g, (rot, col) in enumerate(((0, (240, 104, 134, 255)), (62, (226, 78, 112, 255)), (118, (250, 132, 156, 255)))):
                th = math.radians(rot + a)
                for i in range(-7, 8):
                    if g and abs(i) > 3: continue
                    P = []
                    for s in np.linspace(-1, 1, 30):
                        x, y = s * R * 1.1, i * 2.7 + 5 * (1 - s * s) * (1 if g != 1 else -1); P.append(((c + x * math.cos(th) - y * math.sin(th)) * k, (c + x * math.sin(th) + y * math.cos(th)) * k))
                    q.line(P, fill=(168, 38, 72, 255), width=int(2.5 * k)); q.line(P, fill=col, width=int(1.6 * k))
            sh = Image.fromarray(np.fromfunction(lambda y, x, ch: np.clip(1.12 - .5 * (((x / k - c + 6) ** 2 + (y / k - c + 7) ** 2) / 560), .5, 1.12), (im.height, im.width, 1)).repeat(3, 2).astype(np.float32).clip(0, 1).__mul__(255).astype(np.uint8))
            rgb = (np.array(t)[..., :3].astype(float) * np.array(sh) / 255).astype(np.uint8)
            im.paste(Image.fromarray(rgb).convert('RGBA'), (0, 0), m)
        return draw(42, 42, f)
    out['p_yarn'] = [yarn(i * 15) for i in range(24)]
    def mug(d, k, im):
        d.ellipse([27 * k, 13 * k, 41 * k, 29 * k], outline=(58, 128, 140, 255), width=4 * k)
        d.rounded_rectangle([5 * k, 6 * k, 33 * k, 37 * k], 6 * k, fill=(74, 156, 168, 255)); d.rounded_rectangle([8 * k, 10 * k, 13 * k, 33 * k], 2 * k, fill=(142, 206, 214, 255))
        d.ellipse([5 * k, 3 * k, 33 * k, 11 * k], fill=(222, 240, 242, 255)); d.ellipse([8 * k, 4.4 * k, 30 * k, 10 * k], fill=(92, 58, 40, 255))
        for x, y, r in ((19, 25, 3.4), (14.6, 20.6, 1.6), (17.6, 18.4, 1.7), (21, 18.4, 1.7), (24, 20.6, 1.6)): d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=(240, 250, 250, 255))
    m = draw(44, 40, mug); sq = Image.new('RGBA', (60, 60)); sq.paste(m, (8, 10))
    out['p_mug'] = [sq.rotate(-i * 15, Image.BICUBIC) for i in range(24)]
    def shard(i):
        def f(d, k, im):
            r = np.random.RandomState(i + 3); P = [((8 + r.uniform(3.5, 7) * math.cos(a)) * k, (8 + r.uniform(3.5, 7) * math.sin(a)) * k) for a in np.linspace(0, 5.2, 4)]
            d.polygon(P, fill=[(74, 156, 168, 255), (142, 206, 214, 255), (222, 240, 242, 255)][i % 3])
        return draw(16, 16, f)
    out['p_shard'] = [shard(i) for i in range(6)]
    return out

if __name__ == '__main__':
    clips = [l.split() for l in open(f'{raw}/clips.txt')]; idx = []; frames = []; blob = b''; art = {}
    with ProcessPoolExecutor(4) as ex: res = list(ex.map(clip_job, [c[0] for c in clips]))
    pr = props()
    for (n, k, fps, loop, dist), fr in zip(clips, res): art[n] = fr; idx.append((n, len(frames), int(k), float(fps), int(loop), float(dist))); frames += fr
    for n, ims in pr.items():
        fr = []
        for im in ims:
            b = io.BytesIO(); im.save(b, 'PNG', optimize=True); fr.append(((-(im.width // 2), -(im.height // 2), im.width, im.height), b.getvalue(), im))
        idx.append((n, len(frames), len(fr), 0., 0, 0.)); frames += fr
    head = b'CATP' + struct.pack('<II', len(idx), len(frames)) + b''.join(struct.pack('<16sIIfIf', n.encode(), a, k, f, l, d) for n, a, k, f, l, d in idx)
    off = len(head) + 16 * len(frames); tab = b''
    for r, b, _ in frames: tab += struct.pack('<hhhhII', *r, off, len(b)); off += len(b)
    open(f'{here}/src/cat.pak', 'wb').write(head + tab + b''.join(b for _, b, _ in frames))
    # human-readable sprite sheet: one row per clip, uniform cells
    cols = max(int(c[1]) for c in clips); s = Image.new('RGBA', (cols * W // 2, len(clips) * H // 2)); meta = {}
    for y, c in enumerate(clips):
        for x, (r, _, im) in enumerate(art[c[0]]):
            cell = Image.new('RGBA', (W, H)); cell.paste(im, (r[0] + OX, r[1] + OY)); s.paste(cell.resize((W // 2, H // 2), Image.LANCZOS), (x * W // 2, y * H // 2))
        meta[c[0]] = dict(row=y, frames=int(c[1]), fps=float(c[2]), loop=bool(int(c[3])))
    s.quantize(256, Image.Quantize.FASTOCTREE).save(f'{here}/sprites/cat-spritesheet.png', optimize=True)
    json.dump(dict(cell=[W // 2, H // 2], ground=[OX // 2, OY // 2], clips=meta), open(f'{here}/sprites/cat-spritesheet.json', 'w'), indent=1)
    print(len(frames), 'frames', off // 1024, 'KB')
    f = Image.fromarray(np.fromfile(f'{raw}/turn.raw', np.uint8).reshape(-1, H, W, 4)[6]).crop((150, 130, 242, 222))
    bg = Image.new('RGBA', (368, 368)); ImageDraw.Draw(bg).ellipse([4, 4, 364, 364], fill=(36, 163, 177, 255)); big = f.resize((368, 368), Image.LANCZOS)
    face = Image.alpha_composite(bg, big); mask = Image.new('L', (368, 368)); ImageDraw.Draw(mask).ellipse([4, 4, 364, 364], fill=255); face.putalpha(mask)
    face.resize((256, 256), Image.LANCZOS).save(f'{here}/src/cat.ico', sizes=[(s, s) for s in (16, 20, 24, 32, 48, 64, 128, 256)])
