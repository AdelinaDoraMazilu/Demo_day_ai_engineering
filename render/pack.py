"""Turn the baked light (render/build/*.npy) into the pictures in assets/light/.   python render/pack.py

base light      value = 4 * pixel^2
switchable      value = scale * pixel^2, three lamps to a picture; the scales are written to assets/light.json
"other" light   how much brighter or darker a place gets when the stairs move: value = 2 * pixel"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); B = os.path.join(HERE, "build"); OUT = os.path.join(ROOT, "assets", "light"); os.makedirs(OUT, exist_ok=True)
PEAK = 4.0; total = 0; scales = {}
load = lambda n: np.load(os.path.join(B, n + ".npy")).astype(np.float32)


def fill(v, ok):
    """spread known values into the unused space between the islands: exact next to them, smooth further away"""
    levels = [(v * ok[..., None], ok.astype(np.float32))]
    while levels[-1][1].shape[0] > 4:
        a, w = levels[-1]; h = a.shape[0] // 2; levels.append((a.reshape(h, 2, h, 2, -1).sum((1, 3)), w.reshape(h, 2, h, 2).sum((1, 3))))
    a, w = levels[-1]; up = a / np.maximum(w, 1e-6)[..., None]
    for a, w in levels[-2::-1]:
        up = up.repeat(2, 0).repeat(2, 1); k = np.minimum(w, 1)[..., None]; up = np.where(w[..., None] > 0, a / np.maximum(w, 1e-6)[..., None], up)
    _, (iy, ix) = ndimage.distance_transform_edt(~ok, return_indices=True); near = ndimage.distance_transform_edt(~ok) < 5
    return np.where((near & ~ok)[..., None], v[iy, ix], up)


def clean(v, ok, black=0.003):
    """texels that ended up inside another object are black; take the light from next door"""
    lum = v.max(2); bad = ok & (lum < black); good = ok & ~bad
    if not good.any(): return v
    d, (iy, ix) = ndimage.distance_transform_edt(~good, return_indices=True); m = bad & (d < 2.6); v = v.copy(); v[m] = v[iy, ix][m]; return v


def save(a, name, quality, size=None):
    global total
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + np.random.default_rng(1).uniform(0.2, 0.8, a.shape)).astype(np.uint8))
    if size and im.width > size: im = im.resize((size, round(size * im.height / im.width)), Image.BOX)
    p = os.path.join(OUT, name + ".webp"); im.save(p, quality=quality, method=6, use_sharp_yuv=True); total += os.path.getsize(p); print(f"{name:10s} {im.width}x{im.height} {os.path.getsize(p) / 1024:5.0f} KB")


for z in ("gate", "room", "move", "deck"):
    b = load(z + "_base"); ok = b[..., -1] > 0.5; base = clean(b[..., :3], ok); grey = base.mean(2, keepdims=True)
    save(np.sqrt(fill(base, ok) / PEAK), z, 91)
    names = {"deck": ["lamp1"], "room": ["lamp1", "lamp2", "lamp3", "lamp10"]}.get(z, [f"lamp{i}" for i in range(1, 11)]); L, S = [], []
    for n in names:
        a = load(f"{z}_{n}"); k = a[..., -1] > 0.5; l = fill(a[..., :1], k)[..., 0]; l = ndimage.gaussian_filter(l, 1.0) if z == "room" else l; S.append(max(0.02, float(np.percentile(l[k], 99.7)))); L.append(np.sqrt(np.clip(l / S[-1], 0, 1)))
    if z != "deck":                                                     # both at the same, smaller size
        a = load(z + "_other"); k = a[..., -1] > 0.5; q = base.shape[0] // a.shape[0]; w = ok.reshape(k.shape[0], q, k.shape[0], q).sum((1, 3)); g = (grey[..., 0] * ok).reshape(k.shape[0], q, k.shape[0], q).sum((1, 3)) / np.maximum(w, 1); good = k & (w > 0) & (g > 0.012)
        r = np.where(good, a[..., 0] / np.maximum(g, 0.012), 1.0); r = ndimage.median_filter(np.clip(r / 2, 0, 1), 3); L.append(fill(r[..., None], k)[..., 0])
    while len(L) % 3: L.append(np.zeros_like(L[0]))
    for k in range(0, len(L), 3): save(np.dstack(L[k:k + 3]), f"{z}_{'abcd'[k // 3]}", 86)
    scales[z] = [round(v, 4) for v in S]
for n in ("env_bay", "env_lit", "env_deck"):
    a = load(n); save(np.sqrt(np.clip(ndimage.gaussian_filter(a, (0.6, 0.6, 0)), 0, 8) / 8), n, 88)
json.dump({"peak": PEAK, "lamps": scales}, open(os.path.join(ROOT, "assets", "light.json"), "w"))
print(f"total {total / 1024:.0f} KB")
