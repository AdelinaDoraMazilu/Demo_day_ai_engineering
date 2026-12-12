"""Bake the light into the model and write what the web page needs.

  blender --background --factory-startup --python render/bake.py -- [draft] [only=gate,room,deck,move,env,model]

Every surface gets a place in one of four light maps. The lamps that can be switched are baked one by one, so the
page can mix them live: light = base + sum(lamp state x lamp map). Results go to render/build/ as .npy files and
assets/room.glb; pack.py turns the .npy files into pictures."""
import hashlib, json, math, os, random, sys, time
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scene as S

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
DRAFT = "draft" in argv
ONLY = next((a[5:].split(",") for a in argv if a.startswith("only=")), None)
want = lambda n: not ONLY or n in ONLY
BUILD = os.path.join(S.HERE, "build"); os.makedirs(BUILD, exist_ok=True)

MOVING = ["leafL", "leafR", "plinth", "console", "title"] + [f"step{i + 1}" for i in range(S.STEPS)]
MAPS = {"gate": (2048, ["gate"]), "room": (2048, ["room", "floor"]), "deck": (1024, ["deck", "deckfloor"]), "move": (1024, MOVING)}
PAL = list(S.PALETTE)
SAMPLES = {"base": 64, "lamp": 48} if DRAFT else {"base": 256, "lamp": 256}      # the base is baked at twice its size and averaged down
T0 = time.time()
say = lambda *a: print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


# ------------------------------------------------------------------ collect
def grab(r):
    """arrays of one finished object, modifiers applied"""
    o = r["o"]; ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh(); n, p, l = len(me.vertices), len(me.polygons), len(me.loops)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    start, total, vi, nor = np.empty(p, np.int32), np.empty(p, np.int32), np.empty(l, np.int32), np.empty(l * 3, np.float32)
    me.polygons.foreach_get("loop_start", start); me.polygons.foreach_get("loop_total", total); me.loops.foreach_get("vertex_index", vi); me.corner_normals.foreach_get("vector", nor)
    uv = np.zeros((l, 2), np.float32)
    if r["kind"] == "logo": b = np.empty(l * 2, np.float32); me.uv_layers[0].data.foreach_get("uv", b); uv = b.reshape(-1, 2)
    if r["kind"] == "glow": uv[:] = (r["group"] / 32, r["power"] / 2)
    m = np.array(o.matrix_world)[:3, :3]; co = co @ m.T + np.array(o.matrix_world.translation)
    ev.to_mesh_clear()
    return dict(co=co, start=start, total=total, vi=vi, nor=nor.reshape(-1, 3), uv=uv, r=r)


def merge(items):
    """one set of arrays from many; every polygon remembers its colour, part and kind"""
    v0 = l0 = 0; out = {k: [] for k in ("co", "start", "total", "vi", "nor", "uv", "pal", "part", "kind")}
    for g in items:
        n = len(g["total"]); out["co"].append(g["co"]); out["start"].append(g["start"] + l0); out["total"].append(g["total"]); out["vi"].append(g["vi"] + v0); out["nor"].append(g["nor"]); out["uv"].append(g["uv"])
        out["pal"].append(np.full(n, PAL.index(g["r"]["pal"]) if g["r"]["pal"] else -1)); out["part"].append(np.full(n, PARTS.index(g["r"]["zone"]))); out["kind"].append(np.full(n, ("lit", "logo", "glow").index(g["r"]["kind"])))
        v0 += len(g["co"]); l0 += len(g["vi"])
    return sound({k: np.concatenate(v) for k, v in out.items()})


def sound(A):
    """without faces Blender would reject (a corner used twice, or the same face twice), so every list keeps the same order"""
    n = len(A["total"]); face = np.repeat(np.arange(n), A["total"]); order = np.lexsort((A["vi"], face)); v, f = A["vi"][order], face[order]
    bad = np.zeros(n, bool); bad[f[1:][(v[1:] == v[:-1]) & (f[1:] == f[:-1])]] = True; bad |= A["total"] < 3; seen_, first = set(), np.concatenate([[0], np.cumsum(A["total"])[:-1]])
    for i in range(n):
        k = v[first[i]:first[i] + A["total"][i]].tobytes()
        if k in seen_: bad[i] = True
        seen_.add(k)
    return keep(A, ~bad) if bad.any() else A


def keep(A, mask):
    """only the polygons in mask"""
    idx = np.nonzero(mask)[0]; loops = np.concatenate([np.arange(s, s + t) for s, t in zip(A["start"][idx], A["total"][idx])]) if len(idx) else np.zeros(0, int)
    used, vi = np.unique(A["vi"][loops], return_inverse=True); total = A["total"][idx]
    B = dict(co=A["co"][used], vi=vi.astype(np.int32), total=total, start=np.concatenate([[0], np.cumsum(total)[:-1]]).astype(np.int32), nor=A["nor"][loops], uv=A["uv"][loops], pal=A["pal"][idx], part=A["part"][idx], kind=A["kind"][idx])
    if "lm" in A: B["lm"] = A["lm"][loops]
    return B


def mesh(name, A):
    me = bpy.data.meshes.new(name); me.vertices.add(len(A["co"])); me.vertices.foreach_set("co", A["co"].astype(np.float32).ravel()); me.loops.add(len(A["vi"])); me.loops.foreach_set("vertex_index", A["vi"])
    me.polygons.add(len(A["total"])); me.polygons.foreach_set("loop_start", A["start"]); me.polygons.foreach_set("loop_total", A["total"]); me.polygons.foreach_set("use_smooth", np.ones(len(A["total"]), bool)); me.update(calc_edges=True)
    if me.validate(clean_customdata=False) or len(me.polygons) != len(A["total"]): raise SystemExit(f"{name}: Blender changed the mesh, its light map would not fit")
    me.normals_split_custom_set(A["nor"].tolist())
    return me


def centres(A):
    s = np.add.reduceat(A["co"][A["vi"]], A["start"], axis=0); return s / A["total"][:, None]


def face_normals(A):
    a, b, c = (A["co"][A["vi"][A["start"] + k]] for k in range(3)); n = np.cross(b - a, c - a); bad = np.linalg.norm(n, axis=1) < 1e-9
    n[bad] = A["nor"][A["start"][bad]]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def seen(A, bvh, views):
    """which polygons can be seen from at least one place where the player can stand"""
    C, N = centres(A), face_normals(A); ok = np.zeros(len(C), bool); V = [Vector(v) for v in views]; rnd = random.Random(1)
    for i in range(len(C)):
        n = Vector(N[i]); pts = [Vector(C[i])]; s, t = A["start"][i], A["total"][i]; corner = [Vector(A["co"][j]) for j in A["vi"][s:s + t]]
        for k in range(min(t, 4)): pts.append(pts[0].lerp(corner[k * t // min(t, 4)], 0.88))
        size = max((c - pts[0]).length for c in corner)
        if size > 1.2:                                                  # a large surface can be visible in just a few gaps: look in many places
            for _ in range(min(400, int(size * size * 14))): a, b = rnd.choice(corner), rnd.choice(corner); pts.append(pts[0].lerp(a.lerp(b, rnd.random()), rnd.random() ** 0.5))
        for p in pts:
            q = p + n * 0.006
            for v in V:
                d = v - q
                if d.dot(n) <= 0.01: continue
                L = d.length; h = bvh.ray_cast(q, d / L, L - 0.02)
                if h[0] is None: ok[i] = True; break
            if ok[i]: break
        if ok[i] and rnd.random() < 0.02: rnd.shuffle(V)
    return ok


# ------------------------------------------------------------------ light maps
def cut_rings(uv, me, total):
    """frames and arches unwrap into big hollow rings; cut those into eight pieces that pack tightly"""
    n, l = len(total), len(uv); vi = np.empty(l, np.int32); me.loops.foreach_get("vertex_index", vi); start = np.concatenate([[0], np.cumsum(total)[:-1]]); poly = np.repeat(np.arange(n), total)
    key = np.stack([vi, np.round(uv[:, 0] * 2e4).astype(np.int64), np.round(uv[:, 1] * 2e4).astype(np.int64)], 1); _, node = np.unique(key, axis=0, return_inverse=True); node = node.ravel()
    lab = np.arange(n)
    while True:                                                         # spread the smallest number through everything that touches
        m = np.full(node.max() + 1, n); np.minimum.at(m, node, lab[poly]); new = np.minimum.reduceat(m[node], start)
        if (new == lab).all(): break
        lab = new
    x, y = uv[:, 0], uv[:, 1]; nxt = np.arange(l) + 1; nxt[start + total - 1] = start; area = np.abs(np.add.reduceat(x * y[nxt] - x[nxt] * y, start)) / 2
    isl, idx = np.unique(lab, return_inverse=True); k = len(isl); lo, hi = np.full((k, 2), 1e9), np.full((k, 2), -1e9); np.minimum.at(lo, idx[poly], uv); np.maximum.at(hi, idx[poly], uv)
    fill = np.bincount(idx, area) / np.maximum((hi - lo).prod(1), 1e-12); big = (hi - lo).max(1) > 0.35 * np.sort((hi - lo).max(1))[-1]; hollow = (fill < 0.42) & big & (np.bincount(idx) > 6)
    c = np.add.reduceat(uv, start, axis=0) / total[:, None] - (lo + hi)[idx] / 2; sector = np.floor((np.degrees(np.arctan2(c[:, 1], c[:, 0])) + 22.5) / 45) % 8
    span = (hi - lo).max() * 3; shift = np.where(hollow[idx], (sector + 1) * span, 0); out = uv.copy(); out[:, 0] += shift[poly]; out[:, 1] += np.where(hollow[idx], idx * 0.0, 0)[poly]
    say(f"   cut {int(hollow.sum())} rings"); return out


def unwrap(o, size, boost):
    """give every surface its own place in the light map"""
    me = o.data; lm = me.uv_layers.new(name="lm"); me.uv_layers.active = lm
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(64), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(me.loops) * 2, np.float32); lm = me.uv_layers["lm"]; lm.data.foreach_get("uv", uv); uv = uv.reshape(-1, 2); total = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_total", total)
    uv = cut_rings(uv * np.repeat(boost, total)[:, None], me, total); lm.data.foreach_set("uv", uv.astype(np.float32).ravel())
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=2.2 / size, shape_method="CONVEX"); bpy.ops.object.mode_set(mode="OBJECT")
    b = np.empty(len(me.loops) * 2, np.float32); me.uv_layers["lm"].data.foreach_get("uv", b); return b.reshape(-1, 2)   # looked up again: switching modes moves the data


def bake_material():
    m = bpy.data.materials.new("bake"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    a = nt.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Col"; d = nt.nodes.new("ShaderNodeBsdfDiffuse"); o = nt.nodes.new("ShaderNodeOutputMaterial"); t = nt.nodes.new("ShaderNodeTexImage"); t.name = "target"
    nt.links.new(a.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], o.inputs[0]); nt.nodes.active = t; t.select = True
    return m


def bake(o, size, samples):
    """light that arrives on every texel, without the surface colour"""
    sc = bpy.context.scene; img = bpy.data.images.new("bake", size, size, float_buffer=True, alpha=True); img.colorspace_settings.name = "Non-Color"
    m = o.data.materials[0]; m.node_tree.nodes["target"].image = img; m.node_tree.nodes.active = m.node_tree.nodes["target"]
    sc.cycles.samples = samples; sc.cycles.use_denoising = False; b = sc.render.bake; b.use_pass_direct = b.use_pass_indirect = True; b.use_pass_color = False; b.margin = 0; b.use_clear = True
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="DIFFUSE"); px = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(px); bpy.data.images.remove(img)
    return np.nan_to_num(px.reshape(size, size, 4)[::-1], nan=0.0, posinf=0.0, neginf=0.0)


def mask(zone_, *names):
    """which texels belong to these moving parts"""
    o, A = OBJ[zone_], DATA[zone_]; c = o.data.color_attributes["Col"]; was = np.empty(len(A["vi"]) * 4, np.float32); c.data.foreach_get("color", was)
    m = np.repeat(np.isin(A["part"], [PARTS.index(n) for n in names]).astype(np.float32), A["total"]); c.data.foreach_set("color", np.repeat(m, 4)); o.data.update()
    size = int(MAPS[zone_][0] * scale); sc = bpy.context.scene; img = bpy.data.images.new("mask", size, size, float_buffer=True); img.colorspace_settings.name = "Non-Color"; o.data.materials[0].node_tree.nodes["target"].image = img
    sc.render.bake.use_clear = True; b = sc.render.bake; b.use_pass_direct = b.use_pass_indirect = False; b.use_pass_color = True; b.margin = 0; sc.cycles.samples = 1; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type="DIFFUSE")
    px = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(px); bpy.data.images.remove(img); c.data.foreach_set("color", was); o.data.update(); return px.reshape(size, size, 4)[::-1, :, 0] > 0.5


def dim(power):
    """white light at a fraction of its normal strength"""
    n = f"g0 x {power:.2f}"; m = bpy.data.materials.get(n)
    if not m: m = bpy.data.materials["g0"].copy(); m.name = n
    m.node_tree.nodes["Emission"].inputs["Strength"].default_value = bpy.data.materials["g0"].node_tree.nodes["Emission"].inputs["Strength"].default_value * power; return m


def light(groups, areas=(), world=0.0):
    """switch on only these glow groups and area lights"""
    for g, (_, _, power) in S.GROUPS.items():
        if f"g{g}" in bpy.data.materials: bpy.data.materials[f"g{g}"].node_tree.nodes["Emission"].inputs["Strength"].default_value = power if g in groups else 0.0
    for r in S.REG:
        if r["kind"] == "glow": r["o"].hide_render = r["group"] not in groups
        if r["kind"] == "glow" and r["power"] != 1 and r["group"] == 0: r["o"].data.materials[0] = dim(r["power"])
    for l, where in S.LIGHTS: l.hide_render = where not in areas


def pose(amount, stairs=None, narrow=False):
    """move the doors, stairs and stand, both the lit parts and their lamps"""
    stairs = amount if stairs is None else stairs; S.pose_door(amount, stairs, narrow); A = DATA["move"]; co = A["co"].copy(); vp = np.zeros(len(co), int); vp[A["vi"]] = np.repeat(A["part"], A["total"]); rise = S.INFO["stairs"]["rise"]
    for i, n in enumerate(PARTS):
        if n == "leafL": co[vp == i, 0] -= 3.55 * amount
        elif n == "leafR": co[vp == i, 0] += 3.55 * amount
        elif n == "plinth": co[vp == i, 2] -= 1.2 * amount
        elif n in ("console", "title") and not narrow: co[vp == i, 2] -= 60   # furniture for tall screens must not shade the normal room
        elif n.startswith("step"): co[vp == i, 2] -= (1 - stairs) * rise * int(n[4:])
    OBJ["move"].data.vertices.foreach_set("co", co.astype(np.float32).ravel()); OBJ["move"].data.update()


# ------------------------------------------------------------------ run
S.build(); say("scene built"); PARTS = sorted({r["zone"] for r in S.REG}); raw = [grab(r) for r in S.REG]
solid = merge([g for g in raw if g["r"]["kind"] != "glow"]); static = ~np.isin(solid["part"], [PARTS.index(n) for n in MOVING])
bvh = BVHTree.FromPolygons([tuple(v) for v in solid["co"]], [tuple(solid["vi"][s:s + t]) for s, t, k in zip(solid["start"], solid["total"], static) if k])
eye = S.FLOOR + S.EYE
views = [(x, y, z) for x in (-7.6, -3.8, 0, 3.8, 7.6) for y in (-22.6, -19, -16, -13, -10, -7, -4.5, -2.2) for z in (eye, S.FLOOR + 0.12)] + [(0, y, S.FLOOR + S.EYE + max(0, y + 6.25) / 5 * 3.0) for y in (-6, -4, -2)] \
      + [(x, y, z) for x, y in ((0, 0), (0, 2), (-4.4, 3), (4.4, 3), (-4.4, 7.5), (4.4, 7.5), (0, 6), (-2, 10), (2, 10)) for z in (S.SILL + S.EYE, S.SILL + 0.15)]
DATA, OBJ, M, NEW = {}, {}, bake_material(), []
for name, (size, members) in MAPS.items():
    A = merge([g for g in raw if g["r"]["zone"] in members and g["r"]["kind"] != "glow"]); n = len(A["total"])
    if name != "move": A = keep(A, seen(A, bvh, views))
    me = mesh(name, A); o = S.link("map_" + name, me); me.materials.append(M); OBJ[name] = o
    col = np.array([S.linear(S.PALETTE[p][0]) for p in PAL], np.float32)[A["pal"]]
    if name == "gate":                                                  # logos: their average brightness is close enough for bounced light
        col[A["kind"] == 1] = (0.12, 0.12, 0.14, 1)
    c = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER"); c.data.foreach_set("color", np.repeat(col, A["total"], axis=0).ravel())
    boost = np.where(np.isin(A["pal"], [PAL.index("steel"), PAL.index("dark")]), 0.35, 1.0)
    if name == "gate": boost = np.where(A["kind"] == 1, 2.2, np.where(A["pal"] == PAL.index("panel"), 1.7, boost))
    # the layout of a light map is kept for as long as the geometry stays the same, so separate runs always fit together
    key = hashlib.sha1(b"".join(np.round(A[k], 4).tobytes() for k in ("co", "vi", "total")) + boost.tobytes()).hexdigest()[:16]; f = os.path.join(BUILD, f"layout_{name}.npz"); old = np.load(f) if os.path.exists(f) else None
    if old is not None and str(old["key"]) == key: lm = old["lm"]; me.uv_layers.new(name="lm").data.foreach_set("uv", lm.astype(np.float32).ravel())
    else: lm = unwrap(o, size, boost); np.savez(f, key=key, lm=lm); NEW.append(name)
    A["lm"] = lm; DATA[name] = A; area3d = sum(p.area for p in me.polygons); say(f"{name}: {len(A['total'])} of {n} faces can be seen, {area3d:.0f} square units")
for r in S.REG:
    if r["kind"] != "glow": r["o"].hide_render = True
S.cycles(64, 64, 64); bpy.context.scene.cycles.max_bounces = bpy.context.scene.cycles.diffuse_bounces = 10; bpy.context.scene.render.film_transparent = False

if ONLY and [n for n in NEW if n not in ONLY]: sys.exit(f"The shape of {NEW} changed, so its light has to be baked again: add it to only=")
WHITE, BAY, DECKG = {0, 10, 11, 12, 15}, ("bay",), {14, 11}
scale = 0.5 if DRAFT else 1


def run(zone_, name, samples, mono=None):
    # lamps are soft light: half the resolution is plenty
    size = int(MAPS[zone_][0] * scale) // (2 if mono else 1); a = bake(OBJ[zone_], size * 2, samples).reshape(size, 2, size, 2, 4); k = (a[..., 3:] > 0).sum((1, 3)); a = np.concatenate([(a[..., :3] * (a[..., 3:] > 0)).sum((1, 3)) / np.maximum(k, 1), k > 0], 2)
    rgb = a[..., :3]; cover = a[..., 3:] > 0
    out = rgb[..., 2:3] if mono == "blue" else rgb.mean(2, keepdims=True) if mono else rgb
    np.save(os.path.join(BUILD, f"{zone_}_{name}.npy"), np.concatenate([out, cover], 2).astype(np.float16)); say(f"{zone_} {name}: average {float(rgb[cover[..., 0]].mean()):.3f}")


for z in ("gate", "room", "move"):
    if not want(z): continue
    up = 1.0 if z == "move" else 0.0                                    # the stairs' own light is baked while they are raised
    pose(0.0, up); light(WHITE, BAY)
    if z == "move":                                                     # the stand would shade the first step, but it is gone by the time the stairs are up
        A = DATA["move"]; co = np.empty(len(A["co"]) * 3, np.float32); OBJ["move"].data.vertices.foreach_get("co", co); co = co.reshape(-1, 3); vp = np.zeros(len(co), int); vp[A["vi"]] = np.repeat(A["part"], A["total"]); co[vp == PARTS.index("plinth"), 2] -= 1.4; OBJ["move"].data.vertices.foreach_set("co", co.ravel()); OBJ["move"].data.update()
    run(z, "base", SAMPLES["base"], None)
    if z == "move": pose(0.0, 0.0, True); run(z, "stand", SAMPLES["base"], None); a, b = (np.load(os.path.join(BUILD, f"move_{n}.npy")) for n in ("base", "stand")); k = mask("move", "plinth", "console", "title"); a[k] = b[k]; np.save(os.path.join(BUILD, "move_base.npy"), a); pose(0.0, up)
    for k, group in enumerate([(1, 2, 3), (4, 8), (5, 6, 7)] if z == "room" else [(i,) for i in range(1, 10)]): light(set(group)); run(z, f"lamp{k + 1}", SAMPLES["lamp"], "blue")   # the far walls only need right, middle, left
    pose(1.0); light(DECKG | {13}, ("deck",)); run(z, "lamp10", SAMPLES["lamp"], "grey")   # what the open gate and the stairs' lights add
    if z == "move": pose(0.0, narrow=True)                              # and how the stairs change the light: raised for the room, flush for the steps themselves
    light(WHITE, BAY); run(z, "other", SAMPLES["base"], "grey"); pose(0.0)
if want("deck"):
    pose(0.0); light(DECKG | {16}, ("deck",)); run("deck", "base", SAMPLES["base"], None)
    pose(1.0); light(WHITE | set(range(1, 10)), BAY); run("deck", "lamp1", SAMPLES["lamp"], "grey"); pose(0.0)

if want("env"):                                                         # what shiny surfaces reflect: one picture of the bay, lamps off and on, one of the deck
    for o in OBJ.values(): o.hide_render = True
    for r in S.REG: r["o"].hide_render = False
    sc = S.cycles(64 if DRAFT else 256, 1024, 512); cd = bpy.data.cameras.new("pano"); cam = S.link("pano", cd); sc.camera = cam; cd.type = "PANO"
    try: cd.panorama_type = "EQUIRECTANGULAR"
    except AttributeError: cd.cycles.panorama_type = "EQUIRECTANGULAR"
    cam.rotation_euler = (math.pi / 2, 0, 0); sc.view_settings.view_transform = "Raw"; sc.view_settings.exposure = 0; sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_depth = "16"
    for l, _ in S.LIGHTS: l.visible_camera = True
    for n, loc, groups, areas, p in (("env_bay", (0, -10, -1.2), WHITE, BAY, 0.0), ("env_lit", (0, -10, -1.2), set(range(1, 10)), (), 0.0), ("env_deck", (0, 6, 1.0), DECKG, (), 0.0)):
        pose(p); light(groups, areas); cam.location = loc; sc.render.filepath = os.path.join(BUILD, n + ".exr"); bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath); im.colorspace_settings.name = "Non-Color"; px = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(px); np.save(os.path.join(BUILD, n + ".npy"), px.reshape(im.size[1], im.size[0], 4)[::-1, :, :3].astype(np.float16)); say(n)

if want("model"):                                                       # the model itself, split into the parts the page moves or treats differently
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    plain = bpy.data.materials.new("plain"); ROUGH = np.array([S.PALETTE[p][1] for p in PAL]); tris = 0
    def part(name, A, logo=False, glow=False):
        global tris
        if not len(A["total"]): return
        me = mesh(name, A); o = S.link(name, me); me.materials.append(plain); loops = A["total"]
        if logo or glow: u = me.uv_layers.new(name="a"); u.data.foreach_set("uv", A["uv"].astype(np.float32).ravel())
        if not glow:
            u = me.uv_layers.new(name="lm"); u.data.foreach_set("uv", A["lm"].astype(np.float32).ravel()); col = np.array([S.linear(S.PALETTE[p][0]) for p in PAL], np.float32)[A["pal"]]; col[:, 3] = ROUGH[A["pal"]]
            c = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER"); c.data.foreach_set("color", np.repeat(col, loops, axis=0).ravel()); me.color_attributes.active_color = c
        me.calc_loop_triangles(); tris += len(me.loop_triangles)
    sel = lambda A, *names: np.isin(A["part"], [PARTS.index(n) for n in names])
    G, RO, D, MV = DATA["gate"], DATA["room"], DATA["deck"], DATA["move"]
    part("gate", keep(G, G["kind"] == 0)); part("logos", keep(G, G["kind"] == 1), logo=True); part("room", keep(RO, sel(RO, "room"))); part("floor", keep(RO, sel(RO, "floor"))); part("deck", keep(D, sel(D, "deck"))); part("deckfloor", keep(D, sel(D, "deckfloor")))
    for n in MOVING: part(n, keep(MV, sel(MV, n)))
    glows = merge([g for g in raw if g["r"]["kind"] == "glow"]); still = sel(glows, "room", "gate", "deck", "floor"); vis = np.ones(len(still), bool); vis[still] = seen(keep(glows, still), bvh, views)
    part("glow", keep(glows, still & vis), glow=True)
    for n in MOVING + ["message", "path", "guide_keys", "guide_touch", "guide_pad"]: part("glow_" + n, keep(glows, sel(glows, n)), glow=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(S.ROOT, "assets", "room.glb"), export_format="GLB", export_apply=False, export_yup=True, export_materials="NONE", export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False, export_normals=True, export_tangents=False,
                              export_texcoords=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7, export_draco_position_quantization=15, export_draco_normal_quantization=10, export_draco_texcoord_quantization=14, export_draco_color_quantization=10)
    json.dump({**S.INFO, "floor": S.FLOOR, "sill": S.SILL, "eye": S.EYE, "start": S.START, "back": S.BACK, "deck": S.DECK}, open(os.path.join(S.ROOT, "assets", "room.json"), "w"))
    say(f"model: {tris} triangles, {os.path.getsize(os.path.join(S.ROOT, 'assets', 'room.glb')) / 1024:.0f} KB")
say("done")
