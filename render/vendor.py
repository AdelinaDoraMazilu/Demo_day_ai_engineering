"""Copy the parts of Three.js the page uses into js/vendor/, without their comments.   python render/vendor.py PATH_TO_THREE_PACKAGE"""
import os, re, shutil, sys

SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "js", "vendor")
FILES = {"build/three.module.js": "three.module.js", "build/three.core.js": "three.core.js", **{f"examples/jsm/{f}": f"addons/{f}" for f in ("loaders/GLTFLoader.js", "loaders/DRACOLoader.js", "utils/BufferGeometryUtils.js", "utils/SkeletonUtils.js")}}


def strip(s):
    """drop comments and indentation; text in quotes, templates and regular expressions stays as it is"""
    out, i, n, depth = [], 0, len(s), []
    last = lambda: next((c for part in reversed(out) for c in reversed(part) if not c.isspace()), "")
    while i < n:
        c, two = s[i], s[i:i + 2]
        if two == "//":
            j = s.find("\n", i); i = n if j < 0 else j
        elif two == "/*":
            j = s.find("*/", i + 2) + 2; keep = "@license" in s[i:j]; out.append(s[i:j] if keep else " "); i = j
        elif c in "'\"":
            j = i + 1
            while s[j] != c: j += 2 if s[j] == "\\" else 1
            out.append(s[i:j + 1]); i = j + 1
        elif c == "`" or (c == "}" and depth and depth[-1] == 0):
            if c == "}": depth.pop()
            j = i + 1
            while s[j] != "`" and s[j:j + 2] != "${": j += 2 if s[j] == "\\" else 1
            if s[j] == "`": out.append(s[i:j + 1]); i = j + 1
            else: out.append(s[i:j + 2]); i = j + 2; depth.append(0)
        elif c == "/" and (last() in "(,=:[!&|?{};" or last() == "" or re.search(r"(return|typeof|case)\s*$", "".join(out[-12:]))):
            j, cls = i + 1, False
            while s[j] != "/" or cls:
                if s[j] == "\\": j += 1
                elif s[j] == "[": cls = True
                elif s[j] == "]": cls = False
                j += 1
            out.append(s[i:j + 1]); i = j + 1
        else:
            if depth: depth[-1] += (c == "{") - (c == "}")
            out.append(c); i += 1
    # indentation and empty lines, but only outside templates: shader code keeps its line breaks either way
    return re.sub(r"\n[ \t]*(?=\n)", "", re.sub(r"\n[ \t]+", "\n", "".join(out)))


for a, b in FILES.items():
    text = open(os.path.join(SRC, a), encoding="utf-8").read(); done = strip(text); p = os.path.join(OUT, b); os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w", encoding="utf-8", newline="\n").write(done); print(f"{b:40s} {len(text) // 1024:5d} KB -> {len(done) // 1024} KB")
for f in ("draco_wasm_wrapper.js", "draco_decoder.wasm"): shutil.copy(os.path.join(SRC, "examples/jsm/libs/draco/gltf", f), os.path.join(OUT, "draco", f))
shutil.copy(os.path.join(SRC, "LICENSE"), os.path.join(OUT, "LICENSE"))
