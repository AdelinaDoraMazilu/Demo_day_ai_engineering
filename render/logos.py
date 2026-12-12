"""Trace the company logos into outlines, so Blender can build them as raised badges.

  python render/logos.py          (needs Pillow, numpy and scipy)

Reads logos/, writes render/build/logos.json (outlines) and assets/logos.webp (their colours).
Run it again when a logo changes, then build the room again. memorylab.png is the SVG drawn at 1940 pixels."""
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FILES = {"aclo": "logos/aclo_logo.png", "memorylab": "render/source/memorylab.png", "onethird": "logos/onethird_logo.webp", "youwe": "logos/youwe_logo.png",
         "hulo": "logos/hulo_logo.png", "gasunie": "logos/gasunie_logo.webp", "valtes": "logos/valtes_logo.png"}
WIDTH = 1800          # every logo is traced at this width
TOLERANCE = 0.55      # how far, in those pixels, the simplified outline may stray
ATLAS = (1024, 1024)


def outlines(a, level=0.5):
    """closed outlines of a > level, with corners placed between pixels (marching squares)"""
    a = np.pad(a, 1)
    h, w = a.shape
    inside = a > level
    code = inside[:-1, :-1] * 8 + inside[:-1, 1:] * 4 + inside[1:, 1:] * 2 + inside[1:, :-1] * 1
    # edges of a cell: 0 top, 1 right, 2 bottom, 3 left; the shape stays on the left hand side
    link = {1: [(3, 2)], 2: [(2, 1)], 3: [(3, 1)], 4: [(1, 0)], 5: [(3, 0), (1, 2)], 6: [(2, 0)], 7: [(3, 0)],
            8: [(0, 3)], 9: [(0, 2)], 10: [(0, 1), (2, 3)], 11: [(0, 1)], 12: [(1, 3)], 13: [(1, 2)], 14: [(2, 3)]}
    edge = lambda y, x, e: (("h", y, x), ("v", y, x + 1), ("h", y + 1, x), ("v", y, x))[e]

    def point(key):
        kind, y, x = key
        p, q = a[y, x], (a[y, x + 1] if kind == "h" else a[y + 1, x])
        t = (level - p) / (q - p) if q != p else 0.5
        return (x + t - 1, y - 1.0) if kind == "h" else (x - 1.0, y + t - 1)

    after = {}
    for y, x in zip(*np.nonzero((code > 0) & (code < 15))):
        for e0, e1 in link[int(code[y, x])]: after[edge(y, x, e0)] = edge(y, x, e1)
    loops = []
    while after:
        start, k = next(iter(after.items())); del after[start]
        loop = [point(start)]
        while k != start:
            loop.append(point(k)); k = after.pop(k)
        loops.append(np.array(loop))
    return loops


def simplify(p, tol):
    """Douglas-Peucker on a closed outline"""
    i = int(np.argmax(((p - p[0]) ** 2).sum(1)))
    def run(q):
        if len(q) < 3: return q[:1]
        d = q[-1] - q[0]; n = np.hypot(*d) or 1
        off = np.abs(d[0] * (q[:, 1] - q[0, 1]) - d[1] * (q[:, 0] - q[0, 0])) / n
        k = int(np.argmax(off))
        return q[:1] if off[k] < tol else np.vstack([run(q[:k + 1]), run(q[k:])])
    return np.vstack([run(p[:i + 1]), run(np.vstack([p[i:], p[:1]]))])


os.makedirs(os.path.join(HERE, "build"), exist_ok=True)
atlas, out, y = Image.new("RGB", ATLAS), {}, 0
for name, file in FILES.items():
    im = Image.open(os.path.join(ROOT, file)).convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox())
    im = im.resize((WIDTH, round(WIDTH * im.height / im.width)), Image.LANCZOS)
    rgba = np.asarray(im).astype(float)
    alpha = ndimage.gaussian_filter(rgba[..., 3] / 255, 1.1)
    loops = [simplify(l, TOLERANCE) for l in outlines(alpha) if len(l) > 12]
    loops = [l for l in loops if len(l) >= 3]
    # spread the colours outwards, so the sides of the badge never pick up the transparent background
    _, (iy, ix) = ndimage.distance_transform_edt(rgba[..., 3] < 235, return_indices=True)
    tw = ATLAS[0] - 8 if name != "youwe" else 200
    th = round(tw * im.height / im.width)
    if name != "youwe": tw, th = round(tw * 0.5), round(th * 0.5)
    tile = Image.fromarray(rgba[iy, ix, :3].astype(np.uint8)).resize((tw + 8, th + 8), Image.LANCZOS)
    col, row = (0, 1)[len(out) % 2], len(out) // 2
    x0, y0 = col * 512, row * 250
    atlas.paste(tile, (x0, y0))
    out[name] = {"aspect": im.width / im.height, "uv": [(x0 + 4) / ATLAS[0], 1 - (y0 + 4) / ATLAS[1], tw / ATLAS[0], th / ATLAS[1]],
                 # unit box: x 0..1 to the right, y 0..1/aspect upwards
                 "loops": [[[round(px / WIDTH, 5), round((im.height - py) / WIDTH, 5)] for px, py in l] for l in loops]}
    print(f"{name:10s} {im.width}x{im.height}  {len(loops)} outlines, {sum(map(len, loops))} points, tile {tw}x{th}")
atlas.save(os.path.join(ROOT, "assets", "logos.webp"), quality=90, method=6)
json.dump(out, open(os.path.join(HERE, "build", "logos.json"), "w"))
