"""Look at the page at every screen shape, and report loading time, speed and errors.

  python -m http.server 8765 --bind 127.0.0.1          (in the project folder, keep it running)
  python render/shots.py http://127.0.0.1:8765/ OUT_DIR          (needs websocket-client)

Chrome uses the laptop's weaker graphics chip here, which makes it a fair stand-in for a visitor's laptop."""
import base64, json, os, shutil, subprocess, sys, tempfile, time, urllib.request
import websocket

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
SIZES = {  # name: width, height, pixel density
    "ultrawide-32x9": (5120, 1440, 1), "ultrawide-21x9": (3440, 1440, 1), "desktop": (1920, 1080, 1), "laptop": (1366, 768, 1), "laptop-16x10": (2560, 1600, 1),
    "projector-4x3": (1024, 768, 1), "square": (1000, 1000, 1), "phone-sideways": (844, 390, 3), "tablet": (820, 1180, 2), "phone": (390, 844, 3), "phone-small": (360, 640, 3)}


class Chrome:
    def __init__(self, port=9391):
        self.profile = tempfile.mkdtemp(prefix="shots_")
        self.proc = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={self.profile}", "--remote-allow-origins=*", "--no-first-run", "--hide-scrollbars", "about:blank"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(80):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json")); break
            except OSError: time.sleep(0.25)
        self.ws = websocket.create_connection([t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"], timeout=120)
        self.n, self.errors = 0, []
        for domain in ("Page", "Runtime", "Log"): self.call(domain + ".enable")

    def call(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            d = json.loads(self.ws.recv())
            if d.get("id") == self.n: return d.get("result", d)
            if d.get("method") == "Runtime.exceptionThrown": self.errors.append(str(d["params"]["exceptionDetails"].get("exception", {}).get("description"))[:300])
            if d.get("method") == "Log.entryAdded" and d["params"]["entry"]["level"] == "error": self.errors.append(d["params"]["entry"]["text"] + " " + d["params"]["entry"].get("url", ""))

    def js(self, code): return self.call("Runtime.evaluate", expression=code, awaitPromise=True, returnByValue=True).get("result", {}).get("value")

    def open(self, url, w, h, density=1):
        self.errors.clear()
        self.call("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=density, mobile=False)
        t = time.time(); self.call("Page.navigate", url=url)
        while time.time() - t < 20 and not self.js("document.documentElement.dataset.ready"): time.sleep(0.1)
        self.js("document.fonts.ready.then(() => 1)"); time.sleep(0.6)
        return time.time() - t - 0.6

    def picture(self): return base64.b64decode(self.call("Page.captureScreenshot", format="png")["data"])

    def shot(self, path): open(path, "wb").write(self.picture())

    def key(self, code):
        for kind in ("keyDown", "keyUp"): self.call("Input.dispatchKeyEvent", type=kind, code=code, key=code[-1])

    def close(self):
        self.ws.close(); self.proc.terminate(); self.proc.wait(15); time.sleep(0.5); shutil.rmtree(self.profile, ignore_errors=True)


if __name__ == "__main__":
    url, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    c = Chrome()
    SPEED = """(() => { const s = demo.stage, gl = s.renderer.getContext(), px = new Uint8Array(4), done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); s.draw(); done(); const t = performance.now(); for (let i = 0; i < 20; i++) s.draw(); done();
        return ((performance.now() - t) / 20).toFixed(1) + " ms at " + s.live.w + "x" + s.live.h + ", still " + s.W + "x" + s.H })()"""
    try:
        for name, (w, h, density) in SIZES.items():
            secs = c.open(url + "?lights=off", w, h, density); c.js("new Promise((r) => { [0, 1, 2].forEach((i) => demo.toggle(i, true)); setTimeout(r, 1400); })"); c.shot(os.path.join(out, name + ".png"))
            idle = c.js("(async () => { const a = demo.stage.drawn; await new Promise((r) => setTimeout(r, 700)); return demo.stage.drawn - a })()"); speed = c.js(SPEED)
            c.js("new Promise((r) => { for (let i = 3; i < 8; i++) demo.toggle(i, true); setTimeout(r, 8500); })"); c.shot(os.path.join(out, name + "-open.png"))
            c.js("new Promise((r) => { demo.player.enter(); setTimeout(r, 5600); })"); c.shot(os.path.join(out, name + "-deck.png"))
            print(f"{name:16s} {w}x{h} @{density}x  ready {secs:.1f}s  redraw {speed}  redraws while idle: {idle}" + (f"  ERRORS {c.errors}" if c.errors else ""), flush=True)
    finally: c.close()
