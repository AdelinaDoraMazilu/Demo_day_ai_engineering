"""The pictures shown while the room loads: the view from the starting point, lights off.

  python -m http.server 8765 --bind 127.0.0.1     (in the project folder, keep it running)
  python render/poster.py                         (needs Pillow and websocket-client)"""
import io, os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from shots import Chrome

c = Chrome()
try:
    for name, w, h in (("poster", 1920, 1080), ("poster-tall", 820, 1774)):
        c.open("http://127.0.0.1:8765/?lights=off", w // (2 if h > w else 1), h // (2 if h > w else 1), 2 if h > w else 1)
        c.js("new Promise((r) => { setTimeout(r, 1500); })")
        p = os.path.join(HERE, "..", "assets", name + ".webp"); Image.open(io.BytesIO(c.picture())).convert("RGB").save(p, quality=72, method=6); print(name, os.path.getsize(p) // 1024, "KB")
finally: c.close()
