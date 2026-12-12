"""The view from the deck: the real Earth on 22 March 2022, seen from 420 km above Denmark, looking west
across the North Sea to Britain and the Atlantic, with the Netherlands below on the left.   python render/earth.py

Pictures: NASA Worldview / GIBS, VIIRS Suomi NPP corrected reflectance (free to use, credit NASA). They are laid on a globe,
seen through a simple atmosphere, and saved as the part of the sky that shows the Earth: assets/earth.webp"""
import io, os, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__)); CACHE = os.path.join(HERE, "build", "earth"); os.makedirs(CACHE, exist_ok=True)
DAY, LAYER = "2022-03-22", "VIIRS_SNPP_CorrectedReflectance_TrueColor"
R, H = 6371.0, 420.0
LAT, LON, HEADING = 56.4, 11.6, 247.0        # where the station is, and which way the deck looks
RISE = 5.0                                   # the horizon stands this many degrees above eye height, so it shows through the gate
AZ, EL = (-128.0, 128.0), (-52.0, 9.0)       # the part of the sky that is saved, in degrees
WIDTH = 5600


def tile(box, w, h):
    f = os.path.join(CACHE, f"{LAYER[:10]}_{DAY}_{box[0]}_{box[1]}_{box[2]}_{box[3]}_{w}.jpg")
    if not os.path.exists(f):
        q = dict(SERVICE="WMS", REQUEST="GetMap", VERSION="1.3.0", LAYERS=LAYER, CRS="EPSG:4326", BBOX=",".join(map(str, box)), WIDTH=w, HEIGHT=h, FORMAT="image/jpeg", TIME=DAY)
        open(f, "wb").write(urllib.request.urlopen("https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?" + urllib.parse.urlencode(q), timeout=120).read())
    return np.asarray(Image.open(f).convert("RGB"))


def area(lat0, lat1, lon0, lon1, step, res):
    """a map stitched from tiles of step degrees, res degrees per pixel; first row is the north"""
    n = round(step / res); rows = []
    for la in np.arange(lat1 - step, lat0 - 1e-6, -step): rows.append(np.concatenate([tile((round(la, 3), round(lo, 3), round(la + step, 3), round(lo + step, 3)), n, n) for lo in np.arange(lon0, lon1 - 1e-6, step)], 1))
    return np.concatenate(rows, 0)


far = area(30, 78, -48, 48, 12, 0.012); near = area(48, 60, -12, 18, 6, 0.004); print("maps", far.shape, near.shape)
to_linear = lambda a: (a.astype(np.float32) / 255) ** 2.2


def sample(img, box, lat, lon):
    la0, la1, lo0, lo1 = box; y, x = (la1 - lat) / (la1 - la0) * img.shape[0] - 0.5, (lon - lo0) / (lo1 - lo0) * img.shape[1] - 0.5
    return np.stack([ndimage.map_coordinates(img[..., c], [y, x], order=1, mode="nearest") for c in range(3)], -1)


w, h = WIDTH, round(WIDTH * (EL[1] - EL[0]) / (AZ[1] - AZ[0])); az, el = np.meshgrid(np.radians(np.linspace(*AZ, w)), np.radians(np.linspace(EL[1], EL[0], h)))
x, y, z = np.cos(el) * np.sin(az), np.cos(el) * np.cos(az), np.sin(el); dip = np.arccos(R / (R + H)); t = dip + np.radians(RISE)
la, lo, hd = map(np.radians, (LAT, LON, HEADING)); up = np.array([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)]); north = np.array([-np.sin(la) * np.cos(lo), -np.sin(la) * np.sin(lo), np.cos(la)]); east = np.array([-np.sin(lo), np.cos(lo), 0])
fwd, right = north * np.cos(hd) + east * np.sin(hd), east * np.cos(hd) - north * np.sin(hd)
D = x[..., None] * right + (y * np.cos(t) + z * np.sin(t))[..., None] * fwd + (z * np.cos(t) - y * np.sin(t))[..., None] * up; O = up * (R + H)
b = D @ O; disc = b * b - ((R + H) ** 2 - R * R); hit = (disc > 0) & (b < 0); s = np.where(hit, -b - np.sqrt(np.maximum(disc, 0)), 0); P = O + D * s[..., None]; n = P / np.linalg.norm(P, axis=-1, keepdims=True)
lat, lon = np.degrees(np.arcsin(np.clip(n[..., 2], -1, 1))), np.degrees(np.arctan2(n[..., 1], n[..., 0]))
ground = sample(to_linear(far), (30, 78, -48, 48), lat, lon); k = np.clip(np.minimum(np.minimum(lat - 48, 60 - lat) / 0.8, np.minimum(lon + 12, 18 - lon) / 0.8), 0, 1)[..., None]
m = k[..., 0] > 0; close = np.zeros_like(ground); close[m] = sample(to_linear(near), (48, 60, -12, 18), lat[m], lon[m]); ground = ground * (1 - k) + close * k
# cooler and a touch brighter than the raw pictures, in line with the ship
ground = ground * np.array([0.88, 1.0, 1.18]) * 1.15 + np.array([0.004, 0.012, 0.028])
# air: more of it lies between you and the ground towards the horizon, and it glows pale blue
cos = np.clip(-(D * n).sum(-1), 0.0, 1); mass = 1 / (cos + 0.15 * (93.885 - np.degrees(np.arccos(cos))) ** -1.253); T = np.exp(-np.array([0.030, 0.060, 0.125]) * mass[..., None] * 1.15); sky = np.array([0.50, 0.74, 1.0]) * 0.92
earth = ground * T + sky * (1 - T)
low = np.sqrt(np.maximum((R + H) ** 2 - b * b, 0)) - R; limb = (1 - np.exp(-np.array([7.0, 15.0, 42.0]) * np.exp(-np.maximum(low, 0)[..., None] / 7.6))) * sky * np.array([0.94, 1.0, 1.06])
out = np.where(hit[..., None], earth, np.where((b < 0)[..., None], limb, 0)); out = np.clip(out, 0, None); out = np.where(out > 0.8, 0.8 + 0.2 * (1 - np.exp(-(out - 0.8) / 0.2)), out)
im = Image.fromarray((np.clip(out, 0, 1) ** (1 / 2.2) * 255 + np.random.default_rng(1).uniform(0.1, 0.9, out.shape)).clip(0, 255).astype(np.uint8)); p = os.path.join(os.path.dirname(HERE), "assets", "earth.webp"); im.save(p, quality=82, method=6)
im.resize((w // 2, h // 2), Image.LANCZOS).save(p.replace("earth.webp", "earth-small.webp"), quality=80, method=6); print(im.size, os.path.getsize(p) // 1024, "KB, small", os.path.getsize(p.replace("earth.webp", "earth-small.webp")) // 1024, "KB")
