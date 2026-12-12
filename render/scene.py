"""The spaceship: docking bay, gate, stairs and observation deck, built from code in Blender 5.1.

  blender --background --factory-startup --python render/scene.py -- preview OUT_DIR [pose ...] [w=1280] [s=64] [open] [lit=1,2,3]

renders test pictures (poses: start left right back panel stairs door deck). bake.py imports this file,
bakes the light and writes the model for the web page.

Units: 1 unit = 0.5 m. x right, y from the player towards the gate, z up. The gate stands at y = 0 and is centred on z = 0."""
import json, math, os, random, sys, time
import bpy, bmesh
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
T8, C8 = math.tan(math.pi / 8), math.cos(math.pi / 8)

FLOOR, CEIL, BACK = -5.75, 6.15, -24.0        # the bay: floor, ceiling, wall behind the player
SILL = -2.24                                  # bottom of the doorway = floor of the deck
EYE = 3.3                                     # eye height above the floor (1.65 m)
START = (0, -17.0)
STEPS, TREAD, STAIR_W, STAIR_Y = 8, 0.625, 1.45, -1.25   # number of steps, depth of one, half width, where they meet the gate
ARCHES = (-3.6, -7.6, -11.6, -15.6, -19.6)

# name: colour, roughness, metal (Cycles preview only), clear coat (Cycles preview only)
PALETTE = {
    "white": ("#dde3e6", 0.38, 0, 0.2), "panel": ("#ebeff1", 0.30, 0, 0.3), "mid": ("#aebdc9", 0.40, 0, 0.2), "grey": ("#8ea3b5", 0.42, 0.2, 0),
    "blue": ("#6b8097", 0.36, 0.2, 0.2), "steel": ("#4d6077", 0.45, 0.3, 0), "dark": ("#1b2a40", 0.50, 0.2, 0), "floor": ("#93a7b8", 0.17, 0, 0.5),
    "glass": ("#101d30", 0.08, 0, 1.0), "navy": ("#0a2140", 0.62, 0, 0), "rubber": ("#26344a", 0.75, 0, 0), "deck": ("#5d7188", 0.22, 0.1, 0.4),
}
# everything that shines: index -> name, colour, strength while baking. The page can switch and tint each group.
GROUPS = {0: ("strip", "#f6faff", 9.0), **{i: (f"slot{i}", "#00b6f5", 4.2) for i in range(1, 9)}, 9: ("seam", "#00b6f5", 2.4), 10: ("conduit", "#00b6f5", 3.0),
          11: ("screen", "#43c4da", 1.6), 12: ("sign", "#3fdcf7", 1.1), 13: ("step", "#00b6f5", 3.0), 14: ("deck", "#dcefff", 5.0), 15: ("guide", "#9fe9ff", 1.2), 16: ("message", "#8ff3ff", 2.0), **{16 + i: (f"clock{i}", "#cfeaff", 0.6) for i in range(1, 9)}}

REG = []                 # every finished object: dict(o, zone, pal | group, power, kind)
BUCKET = {}              # boxes waiting to become one mesh per zone, colour and bevel
INFO = {"clocks": [None] * 8, "panels": [], "signs": []}   # positions the page needs
_zone = ["room"]


class zone:
    """with zone("gate"): everything built inside belongs to that part of the model"""
    def __init__(s, name): s.name = name
    def __enter__(s): _zone.append(s.name)
    def __exit__(s, *a): _zone.pop()


# ------------------------------------------------------------------ materials
def linear(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def material(name):
    """a palette colour, or "g3" for glow group 3"""
    if name in bpy.data.materials: return bpy.data.materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree
    if name[0] == "g" and name[1:].isdigit():
        nt.nodes.clear()
        e, o = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeOutputMaterial")
        _, color, power = GROUPS[int(name[1:])]
        e.inputs["Color"].default_value, e.inputs["Strength"].default_value = linear(color), power
        nt.links.new(e.outputs[0], o.inputs[0])
        return m
    b = nt.nodes["Principled BSDF"]
    color, rough, metal, coat = PALETTE[name]
    b.inputs["Base Color"].default_value = linear(color)
    b.inputs["Roughness"].default_value, b.inputs["Metallic"].default_value = rough, metal
    b.inputs["Coat Weight"].default_value, b.inputs["Coat Roughness"].default_value = coat, 0.12
    return m


# ------------------------------------------------------------------ geometry
def register(o, pal=None, group=None, power=1.0, kind=None):
    o.data.materials.clear(); o.data.materials.append(material(pal if pal else f"g{group}"))
    REG.append(dict(o=o, zone=_zone[-1], pal=pal, group=group, power=power, kind=kind or ("lit" if pal else "glow")))
    return o


def link(name, me):
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o


def solid(verts, faces, pal=None, group=None, power=1.0, bevel=0.0, seg=1, kind=None, name="m", closed=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    if closed:
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = link(name, me)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL"); b.width, b.segments, b.limit_method, b.angle_limit = bevel, seg, "ANGLE", math.radians(25)
        for p in me.polygons: p.use_smooth = True
        w = o.modifiers.new("normals", "WEIGHTED_NORMAL"); w.keep_sharp = True
    return register(o, pal, group, power, kind)


def prism(pts, y0, y1, pal=None, bevel=0.03, seg=2, **kw):
    """outline in the xz plane, from y0 (front) to y1 (back)"""
    n = len(pts)
    v = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    return solid(v, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], pal, bevel=bevel, seg=seg, **kw)


def band(outer, inner, y0, y1, pal=None, bevel=0.03, seg=2, closed=True, **kw):
    """frame between two outlines with the same number of points; closed=False leaves the ends open (arches)"""
    n = len(outer); v = [(x, y, z) for y in (y0, y1) for ring in (outer, inner) for x, z in ring]
    a, b, c, d = 0, n, 2 * n, 3 * n; f = []
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        f += [(a + i, a + j, b + j, b + i), (c + i, d + i, d + j, c + j), (a + i, c + i, c + j, a + j), (b + i, b + j, d + j, d + i)]
    if not closed: f += [(a, b, d, c), (a + n - 1, c + n - 1, d + n - 1, b + n - 1)]
    return solid(v, f, pal, bevel=bevel, seg=seg, **kw)


def octo(a):
    return [(a / C8 * math.cos(math.radians(22.5 + 45 * k)), a / C8 * math.sin(math.radians(22.5 + 45 * k))) for k in range(8)]


def rot(pts, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [(x * c - z * s, x * s + z * c) for x, z in pts]


def wedge(a0, a1, gap):
    """the top side of the octagon between two distances from the centre, shrunk by gap all round"""
    g = gap / C8
    return [(-(a0 + gap) * T8 + g, a0 + gap), ((a0 + gap) * T8 - g, a0 + gap), ((a1 - gap) * T8 - g, a1 - gap), (-(a1 - gap) * T8 + g, a1 - gap)]


def inset(poly, d):
    out = []
    for i in range(len(poly)):
        a, b, c = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % len(poly)])
        e1, e2 = (b - a).normalized(), (c - b).normalized()
        n1, n2 = Vector((e1.y, -e1.x)), Vector((e2.y, -e2.x)); bis = (n1 + n2).normalized()
        out.append(tuple(b + bis * (d / max(bis.dot(n1), 0.2))))
    return out


def tube(pts, r, pal=None, res=2, smooth=True, **kw):
    cu = bpy.data.curves.new("tube", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = r, res, 6; cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER" if smooth else "POLY")
    if smooth:
        sp.bezier_points.add(len(pts) - 1)
        for bp, p in zip(sp.bezier_points, pts): bp.co = p; bp.handle_left_type = bp.handle_right_type = "AUTO"
    else:
        sp.points.add(len(pts) - 1)
        for bp, p in zip(sp.points, pts): bp.co = (*p, 1)
    return register(to_mesh(cu), pal, **kw)


def to_mesh(curve, matrix=None):
    o = link("c", curve); dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o)
    if matrix: me.transform(matrix)
    return link("c", me)


FONT = None


class Wall:
    """a flat working surface: u to the right, v up, n towards the viewer"""
    def __init__(s, O, U, V):
        s.O, s.U, s.V = Vector(O), Vector(U).normalized(), Vector(V).normalized(); s.N = s.U.cross(s.V)

    def at(s, u, v, n=0.0): return s.O + s.U * u + s.V * v + s.N * n
    def move(s, u, v, n=0.0): return Wall(s.at(u, v, n), s.U, s.V)
    def matrix(s): return Matrix.Translation(s.O) @ Matrix((s.U, s.V, s.N)).transposed().to_4x4()

    def poly(s, pts, n0, n1, pal, bevel=0.02):
        """prism on the wall; same-coloured ones are collected into one mesh"""
        if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, list(pts[1:]) + [pts[0]])) < 0: pts = list(pts)[::-1]
        v, f = BUCKET.setdefault((_zone[-1], pal, bevel), ([], []))
        n, b = len(pts), len(v)
        for nn in (n1, n0): v.extend(s.at(x, y, nn) for x, y in pts)
        f.append(tuple(b + i for i in range(n))); f.extend((b + i, b + n + i, b + n + (i + 1) % n, b + (i + 1) % n) for i in range(n))

    def box(s, u, v, w, h, n0, n1, pal, ch=0.0, cc=(0, 1, 2, 3), bevel=0.02):
        """plate; ch cuts the corners listed in cc (0 bottom left, then counter-clockwise)"""
        if w <= 0.02 or h <= 0.02: return
        c = [(u, v), (u + w, v), (u + w, v + h), (u, v + h)]; ch = min(ch, w * 0.45, h * 0.45); pts = []
        for i, p in enumerate(c):
            if ch < 0.02 or i not in cc: pts.append(p); continue
            for q in (c[i - 1], c[(i + 1) % 4]):
                L = math.dist(p, q); pts.append((p[0] + (q[0] - p[0]) * ch / L, p[1] + (q[1] - p[1]) * ch / L))
        s.poly(pts, n0, n1, pal, bevel)

    def glow(s, u, v, w, h, n, group, power=1.0):
        return solid([s.at(u, v, n), s.at(u + w, v, n), s.at(u + w, v + h, n), s.at(u, v + h, n)], [(0, 1, 2, 3)], group=group, power=power, closed=False)

    def vent(s, u, v, w, h, n=0.0, pitch=0.13, pal="grey"):
        s.box(u, v, w, h, n - 0.01, n + 0.012, "dark", bevel=0)
        for k in range(int((h - 0.04) / pitch)): s.box(u + 0.05, v + 0.04 + k * pitch, w - 0.1, pitch * 0.52, n, n + 0.05, pal, bevel=0.008)

    def label(s, body, u, v, size, n=0.003, pal="navy", align="LEFT", **kw):
        return text(s.move(u, v, n), body, size, pal, align, **kw)

    def handle(s, u, v, length, n=0.0, vertical=False, pal="blue"):
        d, r = 0.17, 0.035
        P = [(0, 0, 0), (0, 0, d), (length, 0, d), (length, 0, 0)]
        tube([s.at(u + (y if vertical else x), v + (x if vertical else y), n + z) for x, y, z in P], r, pal, 1, False)

    def screen(s, u, v, w, h, n=0.0, seed=1):
        r = random.Random(seed)
        s.box(u - 0.11, v - 0.11, w + 0.22, h + 0.22, n, n + 0.17, "mid", 0.1, bevel=0.03)
        s.box(u, v, w, h, n + 0.1, n + 0.176, "glass", bevel=0)
        g = lambda x, y, a, b, p=1.0: s.glow(u + x, v + y, a, b, n + 0.18, 11, p)
        g(0.07, h - 0.13, w * 0.42, 0.055); g(w - 0.07 - w * 0.16, h - 0.13, w * 0.16, 0.055, 0.5)
        if r.random() < 0.5 and w > 0.8:                    # a bar chart next to some lines
            for k in range(6): g(0.08 + k * w * 0.075, 0.08, w * 0.05, (h - 0.34) * r.uniform(0.25, 1), 0.8)
            for k in range(int((h - 0.3) / 0.1)): g(w * 0.58, 0.08 + k * 0.1, w * r.uniform(0.12, 0.34), 0.035, 0.6)
        else:
            for k in range(int((h - 0.3) / 0.1)): g(0.08 + (0.1 if r.random() < 0.3 else 0), 0.08 + k * 0.1, w * r.uniform(0.25, 0.75), 0.035, r.choice((0.5, 0.9)))

    def drawer(s, u, v, w, h, n=0.0, label=None, pal="panel"):
        s.box(u, v, w, h, n, n + 0.14, pal, 0.14, (1, 3), 0.025)
        s.box(u + w * 0.3, v + h * 0.62, w * 0.4, 0.13, n + 0.13, n + 0.146, "dark", 0.04, bevel=0)
        s.box(u + w * 0.3, v + h * 0.62 + 0.10, w * 0.4, 0.05, n + 0.13, n + 0.19, "blue", bevel=0.012)
        if label: s.label(label, u + 0.12, v + 0.13, 0.13, n + 0.143)

    def locker(s, u, v, w, h, label, n=0.0):
        s.box(u, v, w, h, n, n + 0.13, "panel", 0.16, (2,), 0.025)
        s.box(u + 0.1, v + 0.1, w - 0.2, h - 0.2, n + 0.12, n + 0.16, "white", 0.12, (2,), 0.015)
        s.vent(u + 0.22, v + h - 0.62, w * 0.42, 0.34, n + 0.16, 0.085)
        s.handle(u + w - 0.26, v + h * 0.3, min(0.8, h * 0.35), n + 0.16, True)
        s.label(label, u + 0.22, v + 0.24, 0.17, n + 0.163); s.box(u + 0.22, v + 0.19, w * 0.5, 0.018, n + 0.15, n + 0.164, "blue", bevel=0)


def text(w, body, size, pal="navy", align="CENTER", depth=0.0, bevel=0.0, group=None, power=1.0, res=2, spacing=1.0, kind=None):
    """letters on a Wall, flat or with real depth"""
    cu = bpy.data.curves.new("text", "FONT"); cu.font = cu.font_bold = FONT; cu.body, cu.size, cu.align_x = body, size, align
    cu.resolution_u, cu.bevel_resolution, cu.space_character = res, 0, spacing
    cu.extrude, cu.bevel_depth = max(0.0, depth / 2 - bevel), bevel; cu.offset = -bevel
    if depth: cu.fill_mode = "BOTH"
    o = to_mesh(cu, w.matrix() @ Matrix.Translation((0, 0, depth / 2)))
    return register(o, pal if group is None else None, group, power, kind)


def flush():
    """turn the collected boxes into meshes"""
    for (z, pal, bevel), (v, f) in BUCKET.items():
        with zone(z): solid(v, f, pal, bevel=bevel, name=f"boxes_{z}_{pal}", closed=False)
    BUCKET.clear()


# ------------------------------------------------------------------ the bay
ROOM = [(8.7, FLOOR), (-8.7, FLOOR), (-10.6, -4.2), (-11.0, 3.0), (-8.5, CEIL), (8.5, CEIL), (11.0, 3.0), (10.6, -4.2)]   # clockwise, seen by the player


def split(x, y, w, h, r, lo, hi, out):
    """cut a rectangle into plates of different sizes"""
    if (w <= hi and h <= hi and (r.random() < 0.35 or (w < lo * 2 and h < lo * 2))) or (w < lo * 2 and h < lo * 2): return out.append((x, y, w, h))
    f = r.uniform(0.32, 0.68)
    if (w > h and w >= lo * 2) or h < lo * 2: split(x, y, w * f, h, r, lo, hi, out); split(x + w * f, y, w * (1 - f), h, r, lo, hi, out)
    else: split(x, y, w, h * f, r, lo, hi, out); split(x, y + h * f, w, h * (1 - f), r, lo, hi, out)


def cladding(s, w, h, seed, lo=0.8, hi=2.6, skip=None, flip=False, vents=0.3):
    """cover a wall with plates, vents and cover panels"""
    r, cells = random.Random(seed), []
    split(0, 0, w, h, r, lo, hi, cells)
    for x, y, cw, ch in cells:
        if flip: x = w - x - cw
        if skip and skip(x, y, cw, ch): continue
        g = 0.025; x, y, cw, ch = x + g, y + g, cw - 2 * g, ch - 2 * g
        top, pal, k = 0.06 + 0.05 * r.randrange(4), "blue" if r.random() < 0.15 else "white", r.random()
        s.box(x, y, cw, ch, 0, top, pal, min(cw, ch) * r.uniform(0.12, 0.28) if r.random() < 0.45 else 0, (r.randrange(4),))
        if k < vents and cw > 0.8 and ch > 0.5:
            vw, vh = cw * r.uniform(0.4, 0.75), min(ch * 0.6, 0.85); s.vent(x + (cw - vw) * r.uniform(0.2, 0.8), y + (ch - vh) / 2, vw, vh, top)
        elif k < 0.66 and cw > 0.7 and ch > 0.7:
            m = r.uniform(0.12, 0.22); s.box(x + m, y + m, cw - 2 * m, ch - 2 * m, top - 0.02, top + 0.05, "panel", min(cw, ch) * 0.16 if r.random() < 0.6 else 0, (r.randrange(4),), 0.016)
            if r.random() < 0.5: s.box(x + m + 0.1, y + m + 0.1, min(0.5, cw * 0.3), 0.045, top, top + 0.056, "dark", bevel=0)
        elif k < 0.72:
            for j in range(3): s.glow(x + 0.12 + j * 0.14, y + ch - 0.17, 0.08, 0.04, top + 0.006, 0, 0.2)


def side(s, y0, y1, lower, upper):
    """working surface on the left (s = -1) or right wall between two heights of the outline; returns it with its size"""
    (xa, za), (xb, zb) = lower, upper
    V = Vector((s * (xb - xa), 0, zb - za)); O = (s * xa, y0 if s < 0 else y1, za)
    return Wall(O, (0, 1 if s < 0 else -1, 0), V), y1 - y0, V.length


def bay_screens(w, L, H, seed):
    w.box(0.06, 0.06, L - 0.12, 1.5, 0, 0.1, "white", 0.2, (0, 1)); w.drawer(0.2, 0.2, L / 2 - 0.28, 1.2, 0.1, "DATA 0" + str(seed)); w.drawer(L / 2 + 0.08, 0.2, L / 2 - 0.28, 1.2, 0.1)
    w.box(0.1, 1.66, L - 0.2, 0.42, 0, 0.78, "mid", 0.1, (0, 1), 0.04)                              # console shelf
    for k in range(9):                                                                             # its buttons
        c = k in (2, 5, 6); (w.glow(0.3 + k * 0.26, 1.83, 0.15, 0.08, 0.786, 11, 0.9) if c else w.box(0.3 + k * 0.26, 1.81, 0.16, 0.11, 0.77, 0.81, "blue", bevel=0.012))
    w.box(0.06, 2.14, L - 0.12, 2.75, 0, 0.06, "blue", 0.2)
    w.screen(0.34, 2.46, L * 0.5 - 0.42, 0.95, 0.06, seed); w.screen(0.34, 3.68, L * 0.5 - 0.42, 0.85, 0.06, seed + 1); w.screen(L * 0.5 + 0.14, 2.46, L * 0.5 - 0.5, 2.07, 0.06, seed + 2)
    w.box(0.06, 4.95, L - 0.12, H - 5.0, 0, 0.13, "white", 0.22, (2, 3)); w.vent(0.3, 5.3, L * 0.45, 1.1, 0.13); w.label("TELEMETRY", L * 0.56, 5.36, 0.2, 0.133)


def bay_lockers(w, L, H, names):
    h = (H - 0.75) / 3
    for k in range(6): w.locker(0.1 + (k % 2) * (L / 2 - 0.02), 0.3 + (k // 2) * (h + 0.06), L / 2 - 0.16, h, names[k % len(names)])
    w.box(0.06, 0.04, L - 0.12, 0.22, 0, 0.1, "blue"); w.box(0.06, H - 0.24, L - 0.12, 0.2, 0, 0.1, "blue")


def bay_light(w, L, H, label):
    c = L / 2
    for u0, wd in ((0.06, c - 0.82), (c + 0.76, L - c - 0.82)): w.box(u0, 0.06, wd, 2.2, 0, 0.14, "white", 0.2, (0, 1)); w.box(u0, 2.3, wd, 2.4, 0, 0.09, "blue"); w.box(u0, 4.74, wd, H - 4.8, 0, 0.14, "white", 0.2, (2, 3))
    w.box(c - 0.74, 0.5, 1.48, H - 1.0, 0, 0.26, "panel", 0.34, bevel=0.05)
    w.box(c - 0.5, 0.85, 1.0, H - 1.7, 0.2, 0.275, "grey", 0.24, bevel=0.02); w.glow(c - 0.36, 1.15, 0.72, H - 2.3, 0.285, 0, 0.42)
    w.vent(0.16, 2.55, c - 1.05, 0.9, 0.09); w.label(label, 0.16, 0.3, 0.17, 0.143)


def bay_pipes(w, L, H, label):
    w.box(0.06, 0.06, L - 0.12, H - 0.12, 0, 0.05, "blue", 0.2)
    for k, (u, r, pal) in enumerate(((0.4, 0.13, "white"), (0.78, 0.09, "grey"), (1.08, 0.13, "white"), (L - 0.42, 0.16, "mid"))):
        tube([w.at(u, 0, 0.3), w.at(u, H, 0.3)], r, pal, 2, False)
        for v in (0.9, 2.9, 5.1): w.box(u - r - 0.06, v, 2 * r + 0.12, 0.2, 0.05, 0.3 + r + 0.05, "steel", bevel=0.02)
    w.box(1.42, 2.2, L - 2.2, 1.9, 0.05, 0.36, "white", 0.16, bevel=0.04); w.screen(1.6, 3.1, L - 2.56, 0.7, 0.3, 9); w.label(label, 1.58, 2.46, 0.17, 0.363)
    w.vent(1.42, 0.5, L - 2.2, 1.2, 0.05); w.box(1.42, 4.6, L - 2.2, 1.6, 0.05, 0.22, "panel", 0.2, (1, 3)); w.handle(1.6, 4.85, L - 2.6, 0.22)


def console(s, y0, y1, x0, h):
    """low machine against the wall"""
    X = lambda x: s * x
    prism_y = lambda pts, a, b, pal, bv: prism(pts, a, b, pal, bv, 2)
    prism_y([(X(10.5), FLOOR), (X(x0), FLOOR), (X(x0), FLOOR + h * 0.72), (X(x0 + 0.45), FLOOR + h), (X(10.5), FLOOR + h)], y0, y1, "white", 0.08)
    prism_y([(X(10.5), FLOOR), (X(x0 - 0.06), FLOOR), (X(x0 - 0.06), FLOOR + 0.32), (X(10.5), FLOOR + 0.32)], y0 - 0.06, y1 + 0.06, "blue", 0.04)
    L = y1 - y0; w = Wall((X(x0), y1 if s > 0 else y0, FLOOR), (0, -s, 0), (0, 0, 1))
    w.vent(L * 0.1, 0.5, L * 0.44, h * 0.42, 0.0, 0.11); w.box(L * 0.62, 0.5, L * 0.28, h * 0.40, 0, 0.07, "panel", 0.12, (2,)); w.label("AUX", L * 0.65, 0.56, 0.13, 0.073)
    for k in range(3): w.glow(L * 0.65 + k * 0.16, 0.5 + h * 0.3, 0.1, 0.05, 0.074, 11)


def build_room():
    low, mid, top, ceil = (8.7, FLOOR), (10.6, -4.2), (11.0, 3.0), (8.5, CEIL)
    edges = [0.0] + [v for a in ARCHES for v in (a, a - 0.95)] + [BACK]
    bays = [(edges[i + 1], edges[i]) for i in range(0, len(edges), 2)]  # (far end, near end) of every gap between arches
    for s in (-1, 1):
        for a, b in ((low, mid), (mid, top), (top, ceil)):              # dark backing that shows in the seams
            w, L, H = side(s, BACK, 0, a, b); w.box(0, 0, L, H, -0.2, -0.015, "steel", bevel=0)
        for k, (y0, y1) in enumerate(bays):
            w, L, H = side(s, y0, y1, mid, top)
            if k == 0: cladding(w, L, H, 3, 0.9, 2.4, flip=s > 0); w.move(L * (0.16 if s > 0 else 0.4), 3.9).screen(0, 0, 1.15, 0.7, 0.2, 21); w.move(L * (0.16 if s > 0 else 0.4), 2.85).screen(0, 0, 1.15, 0.62, 0.2, 22)
            elif k == 1: bay_screens(w, L, H, 3 + (s > 0))
            elif k == 2: bay_lockers(w, L, H, ("TOKENS", "CONTEXT", "AGENTS", "EVALS", "PROMPTS", "TOOLS") if s < 0 else ("SUITS", "OXYGEN", "TOOLS", "MEDICAL", "SPARES", "FOOD"))
            elif k == 3: bay_light(w, L, H, "BAY 0" + ("3" if s < 0 else "7"))
            elif k == 4: bay_pipes(w, L, H, "COOLANT" if s < 0 else "AIR")
            else: bay_lockers(w, L, H, ("CABLES", "SENSORS", "LOGS", "MODELS", "DATA", "BACKUP") if s < 0 else ("FILTERS", "WATER", "TOOLS", "SPARES", "PAPER", "COFFEE"))
            w, L, H = side(s, y0, y1, low, mid)                         # slanted skirting with covers, like the benches in the octagon photo
            w.box(0.05, 0.06, L - 0.1, H - 0.12, 0, 0.1, "white", 0.2, bevel=0.03)
            for j in range(2): w.box(0.24 + j * (L / 2 - 0.06), 0.5, L / 2 - 0.36, H - 1.0, 0.09, 0.17, "panel", 0.3, bevel=0.03)
            w.vent(0.5, H * 0.42, L / 2 - 0.9, 0.42, 0.17, 0.1); w.handle(L / 2 + 0.5, H * 0.5, L / 2 - 1.0, 0.17)
            w, L, H = side(s, y0, y1, top, ceil); cladding(w, L, H, 8 + k, 1.0, 2.8, flip=s > 0, vents=0.4)
        for px, pz, r, pal in ((10.35, 3.55, 0.11, "grey"), (10.1, 3.88, 0.07, "blue"), (9.85, 4.2, 0.11, "white")): tube([(s * px, 0, pz), (s * px, BACK, pz)], r, pal, 2, False)
        for k in range(3):
            y = -2.0 - k * 0.22; tube([(s * 10.6, y, -1.6), (s * (10.1 - k * 0.1), y - 0.3, -2.5), (s * (10.1 - k * 0.12), y - 0.1, -3.3), (s * 10.4, y, -4.1)], 0.07, "steel" if k else "grey", 2)
        for y0, y1, x0, h in ((-3.2, -1.3, 9.75, 1.5), (-7.1, -4.9, 9.15, 1.8), (-10.9, -8.9, 9.0, 2.0), (-19.1, -17.1, 9.0, 1.7)): console(s, y0, y1, x0, h)
    # ceiling
    c = Wall((-8.5, 0, CEIL), (1, 0, 0), (0, -1, 0)); c.box(0, 0, 17, -BACK, -0.2, -0.015, "steel", bevel=0)
    for k, (y0, y1) in enumerate(bays):
        for x0, wd, fl in ((0, 3.0, False), (14.0, 3.0, True)): cladding(c.move(x0, -y1), wd, y1 - y0, 21 + k, 0.9, 2.6, flip=fl)
        cladding(c.move(4.0, -y1), 4.5, y1 - y0, 61 + k, 1.0, 2.6); cladding(c.move(8.5, -y1), 4.5, y1 - y0, 61 + k, 1.0, 2.6, flip=True)
        for sx in (-1, 1):                                              # long lights in their own channel
            u = 8.5 + sx * 5.0 - 0.5; L = y1 - y0
            c.box(u, -y1 + 0.1, 1.0, L - 0.2, 0, 0.16, "mid", 0.14, bevel=0.03); c.glow(u + 0.17, -y1 + 0.3, 0.66, L - 0.6, 0.168, 0)
    # arches: they stand on the floor and carry lights in the face you see
    def arch(d0, d1, y0, y1, pal, bevel):
        rings = []
        for d in (d0, d1):
            q = inset(ROOM, d); q = [q[k] for k in (1, 2, 3, 4, 5, 6, 7, 0)]
            for e, n in ((0, 1), (-1, -2)): (x0, z0), (x1, z1) = q[e], q[n]; q[e] = (x1 + (x0 - x1) * (FLOOR - z1) / (z0 - z1), FLOOR)
            rings.append(q)
        band(rings[0], rings[1], y0, y1, pal, bevel, 2, closed=False)
    for y in ARCHES:
        arch(-0.3, 0.62, y - 0.95, y, "white", 0.07); arch(0.5, 0.80, y - 0.60, y - 0.3, "mid", 0.04)
        for face, sign in ((y - 0.962, 1), (y + 0.012, -1)):            # both faces, so it also works when you look back
            for i in (2, 4, 6):
                q = [inset(ROOM, 0.20)[i], inset(ROOM, 0.20)[(i + 1) % 8], inset(ROOM, 0.31)[(i + 1) % 8], inset(ROOM, 0.31)[i]]
                m = Vector((sum(p[0] for p in q) / 4, sum(p[1] for p in q) / 4)); q = [m + (Vector(p) - m) * 0.9 for p in q]
                solid([(p.x, face, p.y) for p in q], [(0, 1, 2, 3) if sign > 0 else (3, 2, 1, 0)], group=0, power=0.35 if i == 4 else 0.7, closed=False)
    # floor: glossy slabs, grates along the sides, light lines that feed the gate (the mockup's corner circuits)
    f = Wall((-8.7, BACK, FLOOR), (1, 0, 0), (0, 1, 0)); f.box(-0.4, 0, 18.2, -BACK, -0.3, -0.07, "dark", bevel=0)
    sx0, sx1, sy0, sy1 = 8.7 - STAIR_W, 8.7 + STAIR_W, STAIR_Y - STEPS * TREAD - BACK, STAIR_Y - BACK    # the stairs' place
    with zone("floor"):
        for ix, (x, w) in enumerate(((1.25, 1.9), (3.15, 2.85), (6.0, 5.4), (11.4, 2.85), (14.25, 1.9))):
            y, r = 0.0, random.Random(min(ix, 4 - ix) + 5)
            while y < -BACK - 0.01:
                h = min(r.choice((1.6, 2.2, 3.0)), -BACK - y); g = 0.02
                for a, b, c_, d in ([(x, y, w, h)] if ix != 2 or y + h <= sy0 or y >= sy1 else [(x, y, sx0 - x, h), (sx1, y, x + w - sx1, h)] + ([(sx0, y, sx1 - sx0, sy0 - y)] if y < sy0 else []) + ([(sx0, sy1, sx1 - sx0, y + h - sy1)] if y + h > sy1 else [])):
                    f.box(a + g, b + g, c_ - 2 * g, d - 2 * g, -0.06, 0.0, "floor", 0.3 if r.random() < 0.3 else 0, (r.randrange(4),), 0.01)
                y += h
    for x in (0.0, 16.15):                                              # grates
        f.box(x, 0, 1.25, -BACK, -0.06, -0.045, "dark", bevel=0)
        for k in range(int(-BACK / 0.2)): f.box(x + 0.06, k * 0.2 + 0.04, 1.13, 0.1, -0.05, 0.0, "steel", bevel=0.01)
        for e in (x + 0.0, x + 1.19): f.box(e, 0, 0.06, -BACK, -0.05, 0.004, "grey", bevel=0.01)
    def trace(pts, w, n=0.005):
        for a, b in zip(pts, pts[1:]):
            a, b = Vector(a), Vector(b); d = (b - a).normalized(); m = Vector((-d.y, d.x)) * w / 2; e = d * w / 2
            solid([(p.x, p.y, FLOOR + n) for p in (a - m - e, b - m + e, b + m + e, a + m - e)], [(0, 1, 2, 3)], group=10, closed=False)
    for s in (-1, 1):
        trace([(s * 3.3, -0.9), (s * 3.3, -2.0), (s * 4.6, -3.3), (s * 6.4, -3.3), (s * 7.1, -4.0), (s * 7.1, -20)], 0.07); trace([(s * 3.7, -0.9), (s * 3.7, -1.8), (s * 4.8, -2.9), (s * 7.2, -2.9)], 0.04)
    build_back()


def build_back():
    """the wall behind the player, with the (closed) door they came in through"""
    b = Wall((11.0, BACK, FLOOR), (-1, 0, 0), (0, 0, 1)); b.box(0, 0, 22, CEIL - FLOOR, -0.2, -0.015, "steel", bevel=0)
    for x0, flip in ((0.0, False), (14.0, True)):
        w = b.move(x0, 0); f = lambda u, wd: 8.0 - u - wd if flip else u
        for u, v, wd, h, pal, ch in ((0.1, 0.1, 2.3, 2.6, "white", 0.3), (0.1, 2.78, 2.3, 2.9, "white", 0), (0.1, 5.76, 2.3, 3.0, "blue", 0.3), (0.1, 8.84, 2.3, 2.96, "white", 0), (4.5, 0.1, 2.5, 3.6, "white", 0.4), (4.5, 3.78, 2.5, 3.6, "white", 0), (4.5, 7.46, 2.5, 4.34, "white", 0.4)):
            w.box(f(u, wd), v, wd, h, 0, 0.12, pal, ch, bevel=0.03); w.box(f(u + 0.22, wd - 0.44), v + 0.22, wd - 0.44, h - 0.44, 0.1, 0.17, "panel" if pal == "white" else "steel", 0.3, (0, 2), 0.02)
        w.vent(f(0.6, 1.3), 6.4, 1.3, 1.7, 0.17); w.vent(f(5.1, 1.3), 9.0, 1.3, 1.5, 0.17); w.handle(f(5.15, 1.2), 2.6, 1.2, 0.17); w.label("SECTION " + ("A" if flip else "B"), f(0.5, 1.6), 0.6, 0.24, 0.173)
        u = f(2.48, 1.94); w.box(u, 0.1, 1.94, 11.7, 0, 0.3, "mid", 0.3, bevel=0.05); w.box(u + 0.4, 1.0, 1.14, 9.9, 0.25, 0.32, "grey", 0.24, bevel=0.02); w.glow(u + 0.58, 1.35, 0.78, 9.2, 0.33, 0, 0.35)
        w.box(f(7.08, 0.9), 0.1, 0.9, 11.7, 0, 0.1, "blue", 0)
    w = b.move(8.0, 6.75); w.box(0.1, 0.1, 5.8, CEIL - FLOOR - 6.95, 0, 0.12, "white", 0.4, bevel=0.03); w.box(0.5, 0.5, 5.0, CEIL - FLOOR - 7.75, 0.1, 0.17, "panel", 0.5, (0, 2), 0.02); text(w.move(3.0, 1.55, 0.172), "LAB 01", 1.25, "navy", depth=0.02)
    ring = lambda d: [(-2.4 - d, FLOOR), (-2.4 - d, FLOOR + 4.4 + d * 0.4), (-1.4 - d * 0.4, FLOOR + 5.4 + d), (1.4 + d * 0.4, FLOOR + 5.4 + d), (2.4 + d, FLOOR + 4.4 + d * 0.4), (2.4 + d, FLOOR)]
    band(ring(0.62), ring(0.0), BACK - 0.05, BACK + 0.75, "white", 0.07, 2, closed=False); band(ring(0.95), ring(0.55), BACK - 0.05, BACK + 0.4, "mid", 0.05, 2, closed=False)
    q0, q1 = ring(0.36), ring(0.27)
    for i in range(5): solid([(x, BACK + 0.757, z) for x, z in (q0[i], q0[i + 1], q1[i + 1], q1[i])], [(3, 2, 1, 0)], group=0, power=0.7, closed=False)
    for s in (-1, 1):
        d = Wall((2.4 if s > 0 else -0.015, BACK + 0.1, FLOOR), (-1, 0, 0), (0, 0, 1))
        d.poly([(0, 0), (2.385, 0), (2.385, 5.4), (1.0, 5.4), (0, 4.4)] if s > 0 else [(0, 0), (2.385, 0), (2.385, 4.4), (1.385, 5.4), (0, 5.4)], 0, 0.18, "blue", 0.04)
        d.box(0.35, 0.5, 1.7, 1.5, 0.17, 0.25, "steel", 0.3); d.box(0.35, 2.3, 1.7, 1.8, 0.17, 0.25, "mid", 0.3)


# ------------------------------------------------------------------ the gate wall
HUD_THIN = "M14 8H36L42 14H118L122 10H205M36 8H146L152 2H206L212 8M286 62H264L258 56H182L178 60H95M264 62H154L148 68H94L88 62M6 16L14 8M6 16V50L10 54M294 54V20L290 16M286 62L294 54"
HUD_BOLD = "M234 11H240L249 2H278L293 16H286L276 7H252L243 16H238ZM66 59H60L51 68H22L7 54H14L24 63H48L57 54H62Z"


def path(d):
    """a small subset of SVG paths: M L H V Z, absolute"""
    out, cur, tok = [], None, d.replace("M", " M ").replace("L", " L ").replace("H", " H ").replace("V", " V ").replace("Z", " Z ").split()
    i, cmd = 0, None
    while i < len(tok):
        if tok[i].isalpha(): cmd = tok[i]; i += 1
        if cmd == "Z": continue
        if cmd in "ML": p = (float(tok[i]), float(tok[i + 1])); i += 2
        elif cmd == "H": p = (float(tok[i]), cur[1]); i += 1
        else: p = (cur[0], float(tok[i])); i += 1
        if cmd == "M": out.append([p]); cmd = "L"
        else: out[-1].append(p)
        cur = p
    return out


def ribbon(w, pts, width, n, group=None, pal=None, power=1.0, height=0.02):
    """a raised line on a Wall"""
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        if (b - a).length < 1e-5: continue
        d = (b - a).normalized(); m = Vector((-d.y, d.x)) * width / 2; e = d * width * 0.4
        q = [a - m - e, b - m + e, b + m + e, a + m - e]
        if pal: w.poly([tuple(p) for p in q], n, n + height, pal, 0)
        else:
            v = [w.at(p.x, p.y, n + height) for p in q] + [w.at(p.x, p.y, n) for p in q]
            solid(v, [(0, 1, 2, 3)] + [(i, 4 + i, 4 + (i + 1) % 4, (i + 1) % 4) for i in range(4)], group=group, power=power, closed=False)


def display(slot, x, y, z, hw, hh):
    """digital clock: bezel, dark glass, and the mockup's frame as light lines set into the glass. The page adds the digits."""
    w = Wall((x - hw, y, z - hh), (1, 0, 0), (0, 0, 1))
    w.box(-0.12, -0.12, 2 * hw + 0.24, 2 * hh + 0.24, -0.34, 0.02, "mid", 0.2, bevel=0.035); w.box(-0.03, -0.03, 2 * hw + 0.06, 2 * hh + 0.06, 0.0, 0.035, "steel", 0.13, bevel=0.012)
    w.box(0, 0, 2 * hw, 2 * hh, 0.0, 0.042, "glass", 0.11, bevel=0)
    m = 0.05; k = lambda p: (m + p[0] / 300 * (2 * hw - 2 * m), 2 * hh - m - p[1] / 70 * (2 * hh - 2 * m))
    for l in path(HUD_THIN): ribbon(w, [k(p) for p in l], 0.016, 0.042, slot + 17, power=0.7, height=0.012)
    for l in path(HUD_BOLD):
        v = [w.at(*k(p), n) for n in (0.058, 0.042) for p in l]; n = len(l)
        solid(v, [tuple(range(n))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)], group=slot + 17, power=0.9, name="hud")
    INFO["clocks"][slot] = {"p": [x, y - 0.046, z], "w": 2 * hw, "h": 2 * hh, "zone": _zone[-1]}


def sign(s):
    """hanging light panel with the mockup's frame and real letters"""
    x, y, z, hw, hh = s * 7.1, -6.5, 3.02, 1.66, 0.68
    w = Wall((x - hw, y, z - hh), (1, 0, 0), (0, 0, 1)); cut = lambda d, c: [(-d + c, -d), (2 * hw + d - c, -d), (2 * hw + d, -d + c), (2 * hw + d, 2 * hh + d - c), (2 * hw + d - c, 2 * hh + d), (-d + c, 2 * hh + d), (-d, 2 * hh + d - c), (-d, -d + c)]
    o, i = cut(0.15, 0.34), cut(-0.02, 0.28)
    to = lambda q: [(w.at(u, v).x, w.at(u, v).z) for u, v in q]
    band(to(o), to(i), y - 0.12, y + 0.26, "white", 0.035, 2); w.poly(cut(0.1, 0.3), -0.26, -0.16, "mid", 0.02)
    q = cut(0.0, 0.28); solid([w.at(u, v, 0.0) for u, v in q], [tuple(range(8))], group=12, closed=False)
    H, a, b, t = 2 * hh, 0.13, 2 * hw - 0.13, 0.12
    for l in ([(a, H / 2 + 0.2), (a, H - t - 0.16), (a + 0.16, H - t), (hw - 0.75, H - t), (hw - 0.65, H - t - 0.08), (hw + 0.65, H - t - 0.08), (hw + 0.75, H - t), (b - 0.16, H - t), (b, H - t - 0.16), (b, H / 2 + 0.2)],
              [(a, H / 2 - 0.2), (a, t + 0.16), (a + 0.16, t), (hw - 0.75, t), (hw - 0.65, t + 0.08), (hw + 0.65, t + 0.08), (hw + 0.75, t), (b - 0.16, t), (b, t + 0.16), (b, H / 2 - 0.2)]): ribbon(w, l, 0.03, 0.0, pal="blue", height=0.03)
    for k, body in enumerate(("AI Engineering", "Practical") if s < 0 else ("Demo Day", "2026–2027")): text(w.move(hw, hh + 0.13 - k * 0.50), body, 0.56, "navy", depth=0.018)
    for dx in (0.55, 2 * hw - 0.55): tube([tuple(w.at(dx, 2 * hh + 0.1, -0.07)), tuple(w.at(dx, CEIL - z + hh, -0.07))], 0.045, "grey", 1, False)


def badge(w, logo, width):
    """a company logo as a raised, bevelled badge; small print gets a lower relief. Colours come from assets/logos.webp"""
    h = width / logo["aspect"]
    area = lambda l: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(l, l[1:] + l[:1])) / 2
    def inside(p, l):
        c = False
        for (x0, y0), (x1, y1) in zip(l, l[1:] + l[:1]):
            if (y0 > p[1]) != (y1 > p[1]) and p[0] < (x1 - x0) * (p[1] - y0) / (y1 - y0) + x0: c = not c
        return c
    solids = [l for l in logo["loops"] if area(l) < 0]; holes = [l for l in logo["loops"] if area(l) >= 0]; parts = {True: [], False: []}
    for l in solids:
        big = (max(p[1] for p in l) - min(p[1] for p in l)) * width > 0.17 or (max(p[0] for p in l) - min(p[0] for p in l)) * width > 0.3
        parts[big] += [l] + [q for q in holes if inside(q[0], l) and abs(area(q)) < abs(area(l))]
    for big, loops in parts.items():
        if not loops: continue
        cu = bpy.data.curves.new("badge", "CURVE"); cu.dimensions = "2D"; cu.fill_mode = "BOTH"; cu.bevel_resolution = 0
        depth, bv = (0.06, 0.011) if big else (0.018, 0.0)
        cu.extrude, cu.bevel_depth, cu.offset = depth / 2 - bv, bv, -bv
        for l in loops:
            sp = cu.splines.new("POLY"); sp.points.add(len(l) - 1); sp.use_cyclic_u = True
            for q, (x, y) in zip(sp.points, l): q.co = (x * width - width / 2, y * width - h / 2, 0, 1)
        o = to_mesh(cu); uv = o.data.uv_layers.new(name="UVMap") if not o.data.uv_layers else o.data.uv_layers[0]
        U0, V0, UW, VH = logo["uv"]
        for lp in o.data.loops:
            c = o.data.vertices[lp.vertex_index].co; uv.data[lp.index].uv = (U0 + min(1, max(0, c.x / width + 0.5)) * UW, V0 - VH + min(1, max(0, c.y / h + 0.5)) * VH)
        o.data.transform(w.matrix() @ Matrix.Translation((0, 0, depth / 2)))
        for p in o.data.polygons: p.use_smooth = False
        register(o, "panel", kind="logo")


def build_gate():
    LOGOS = json.load(open(os.path.join(HERE, "build", "logos.json")))
    order = ["aclo", "memorylab", "onethird", None, "youwe", "hulo", "gasunie", "valtes"]
    with zone("gate"):
        e = Wall((-11, 0, FLOOR), (1, 0, 0), (0, 0, 1))
        for x0, wd in ((-11, 6), (5, 6)): solid([(x0, 0.06, -7), (x0 + wd, 0.06, -7), (x0 + wd, 0.06, 7), (x0, 0.06, 7)], [(0, 1, 2, 3)], "steel", closed=False)
        band(octo(8.5), octo(4.6), 0.0, 0.04, "steel", 0)
        def taken(x, y, w, h):
            cx = max(abs(x - 11 + w / 2) - w / 2, 0); cz = max(abs(y + FLOOR + h / 2) - h / 2, 0); return max(cx, cz, (cx + cz) / math.sqrt(2)) < 5.0
        cladding(e, 11, CEIL - FLOOR, 14, 0.9, 2.6, taken); cladding(e.move(11, 0), 11, CEIL - FLOOR, 14, 0.9, 2.6, lambda x, y, w, h: taken(x + 11, y, w, h), flip=True)
        for s in (-1, 1):                                              # smooth columns that carry three clocks each
            w = Wall((s * 8.17 - 2.19, 0, FLOOR), (1, 0, 0), (0, 0, 1)); H = CEIL - FLOOR; [w.box(*q, 0, 0.42, "white", bevel=0.05) for q in ((0, 0, 0.4, H), (3.98, 0, 0.4, H), (0.4, 0, 3.58, 0.95), (0.4, H - 1.0, 3.58, 1.0))]; w.box(0.24, 0.75, 3.9, 10.35, 0.36, 0.46, "mid", bevel=0.03)
            for slot, z in zip((6, 5, 4) if s < 0 else (0, 1, 2), (3.72, 0.0, -3.72)): display(slot, s * 8.17, -0.75, z, 1.95, 0.53)
            for z0 in (0.78, -2.94):
                for dx in (0.59, 3.73): w.box(dx - 0.07, z0 - FLOOR - 0.06, 0.14, 2.28, 0.45, 0.475, "grey", 0.04, bevel=0.01); w.glow(dx - 0.032, z0 - FLOOR, 0.064, 2.16, 0.482, 0)
                w.vent(1.22, z0 - FLOOR + 0.1, 1.94, 2.0, 0.46, 0.16)
        display(7, 0, -5.0, 4.55, 1.45, 0.38)                          # hangs above the gate
        for dx in (-0.9, 0.9): tube([(dx, -4.86, 5.0), (dx, -4.86, CEIL - 0.1)], 0.05, "grey", 1, False)
        # frames around the ring
        band(octo(5.72), octo(5.2), -1.05, 0.1, "white", 0.09, 3); band(octo(5.95), octo(5.6), -0.6, 0.1, "grey", 0.05, 2); band(octo(5.3), octo(4.7), -0.55, 0.0, "steel", 0.02, 1)
        band(octo(4.87), octo(4.78), -0.88, 0.0, "grey", 0.02, 1); band(octo(4.85), octo(2.3), -0.22, 0.03, "dark", 0)
        for i in range(8):
            deg = -45 * ((i + 1) % 8); g = i + 1                       # slot 1 sits upper right, the rest follow clockwise
            prism(rot(wedge(4.93, 5.15, 0.012), deg), -0.97, -0.6, group=g, bevel=0, name="tube")
            band(rot(wedge(2.53, 4.79, 0.018), deg), rot(wedge(2.53, 4.79, 0.075), deg), -0.70, -0.6, group=g, power=1.4, bevel=0)
            band(rot(wedge(2.52, 4.8, 0.07), deg), rot(wedge(2.86, 4.48, 0.07), deg), -0.80, -0.2, "mid" if i == 3 else "panel", 0.06, 2); prism(rot(wedge(2.78, 4.56, 0.05), deg), -0.845, -0.75, "grey" if i == 3 else "panel", 0.03, 2)
            for sx in (-1, 1): prism(rot([(sx * 1.25 - 0.22, 4.33), (sx * 1.25 + 0.22, 4.33), (sx * 1.25 + 0.22, 4.39), (sx * 1.25 - 0.22, 4.39)], deg), -0.852, -0.8, "dark", 0)
            (cx, cz), = rot([(0, 3.70)], deg)
            INFO["panels"].append({"corners": [[x, -0.85, z] for x, z in rot(wedge(2.52, 4.8, 0.07), deg)], "centre": [cx, -0.85, cz]})
            w = Wall((cx, -0.845, cz), (1, 0, 0), (0, 0, 1))
            if order[i]:
                L = LOGOS[order[i]]; badge(w, L, min(1.66 if i in (1, 5) else 2.1, (0.98 if order[i] == "youwe" else 0.86) * L["aspect"]))
            else: build_break(w)
        for k in range(8):                                              # clamps over the corners
            deg = 22.5 + 45 * k - 90
            prism(rot([(-0.42, 5.5), (0.42, 5.5), (0.42, 6.05), (0.24, 6.32), (-0.24, 6.32), (-0.42, 6.05)], deg), -1.2, 0.1, "mid", 0.06, 2); prism(rot([(-0.2, 5.68), (0.2, 5.68), (0.2, 5.98), (-0.2, 5.98)], deg), -1.24, -1.1, "blue", 0.03, 1)
            prism(rot([(-0.13, 5.80), (0.13, 5.80), (0.13, 5.85), (-0.13, 5.85)], deg), -1.25, -1.2, group=11, bevel=0)
        # the doorway, in two parts with a slot between them for the door
        band(octo(2.5), octo(2.24), -1.0, 0.02, "white", 0.05, 2); band(octo(2.40), octo(2.355), -1.008, -0.99, group=9, bevel=0); band(octo(2.62), octo(2.24), 0.44, 1.45, "white", 0.05, 2)
        for a in (-0.55, 0.95): band(octo(2.25), octo(2.205), a, a + 0.12, "steel", 0.01, 1)
    for s in (-1, 1):
        with zone("room"): sign(s)
    build_door(); build_stairs()


def build_break(w):
    """cup and letters, raised like the logos"""
    arc = lambda cx, cy, r, a0, a1, n=8: [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]
    k = 0.0165; cup = [(-20, 8), (12, 8)] + [(12, -6)] + arc(-1, -6, 13, 0, -90)[1:] + [(-7, -19)] + arc(-7, -6, 13, -90, -180)[1:] + [(-20, 8)]
    lines = [cup, [(12, 4), (17, 4)] + arc(17, -3, 7, 90, -90) + [(11, -10)]] + [[(x, 14), (x - 3, 17), (x - 3, 19), (x, 22), (x + 1, 25)] for x in (-12, -4, 4)]
    for l in lines: tube([tuple(w.at(x * k, y * k + 0.22, 0.02)) for x, y in l], 0.034, "panel", 1, False)
    text(w.move(0, -0.58), "BREAK", 0.56, "panel", depth=0.05, bevel=0.006, spacing=1.10)


TIP = 0.80
TEETH = (1.87, 1.12, 0.375, -0.375, -1.12, -1.87)


def build_door():
    """two leaves that meet in the mockup's zigzag; each is its own part, so the page can slide it"""
    D = 2.45; zig = [(-0.12, D)] + [p for k, z in enumerate(TEETH) for p in ((TIP * (-1) ** k, z + 0.10), (TIP * (-1) ** k, z - 0.10))] + [(0.12, -D)]; o8 = octo(D)
    for name, pts, s in (("leafL", [o8[2], o8[3], o8[4], o8[5]] + zig[::-1], -1), ("leafR", [o8[6], o8[7], o8[0], o8[1]] + zig, 1)):
        with zone(name):
            prism(pts, 0.07, 0.40, "blue", 0.035, 2); w = Wall((0, 0.07, 0), (1, 0, 0), (0, 0, 1))
            a = [(x + s * 0.05, z) for x, z in zig]; b = [(x + s * 0.13, z) for x, z in zig]; n = len(a)   # the light along the edge, slightly proud
            solid([(x, y, z) for y in (0.052, 0.07) for x, z in a + b], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)] + [(i, 2 * n + i, 2 * n + i + 1, i + 1) for i in range(n - 1)] + [(n + i, n + i + 1, 3 * n + i + 1, 3 * n + i) for i in range(n - 1)], group=9, name="seam")
            c = [(x + s * 0.30, z) for x, z in zig[1:-1]]; ribbon(w, c, 0.03, -0.004, pal="steel", height=0.012)   # a groove that follows the zigzag
            for k, z in enumerate(TEETH):                              # arrowheads outside every tip
                t = (-1) ** k
                if t != s: continue
                for off, wd in ((0.24, 0.05), (0.39, 0.028)): x0 = t * (TIP + off); ribbon(w, [(x0 - t * 0.26, z + 0.30), (x0, z), (x0 - t * 0.26, z - 0.30)], wd, 0.0, 9, height=0.018)
            cx, cz = s * 1.56, 0.375 * -s                              # gauge: one bar per finished presentation
            w.box(cx - 0.60, cz - 0.15, 1.2, 0.3, 0, 0.05, "steel", 0.06, bevel=0.015); w.box(cx - 0.56, cz - 0.11, 1.12, 0.22, 0.04, 0.056, "glass", bevel=0)
            for i in range(8):
                x0 = cx - 0.50 + i * 0.122; q = [(x0, cz - 0.075), (x0 + 0.075, cz - 0.075), (x0 + 0.115, cz + 0.075), (x0 + 0.04, cz + 0.075)]
                solid([w.at(*p, n) for n in (0.07, 0.056) for p in q], [(0, 1, 2, 3)] + [(j, 4 + j, 4 + (j + 1) % 4, (j + 1) % 4) for j in range(4)], group=i + 1, power=0.7, closed=False)


def build_stairs():
    """eight blocks that sit flush in the floor and rise into stairs; modelled in their raised position"""
    rise = (SILL - FLOOR) / (STEPS + 1)
    for i in range(STEPS):
        h = rise * (i + 1); y1 = STAIR_Y - (STEPS - 1 - i) * TREAD; y0 = y1 - TREAD
        with zone(f"step{i + 1}"):
            t = Wall((-STAIR_W, y0, FLOOR + h), (1, 0, 0), (0, 1, 0)); g = 0.014
            t.box(g, g, 2 * STAIR_W - 2 * g, TREAD - 2 * g, -h - 0.05, -0.05, "white", bevel=0); t.box(g, g, 2 * STAIR_W - 2 * g, TREAD - 2 * g, -0.05, 0, "floor", bevel=0.012)
            for k in range(3): t.box(0.2, 0.12 + k * 0.1, 2 * STAIR_W - 0.4, 0.04, -0.01, 0.006, "steel", bevel=0)
            r = Wall((-STAIR_W, y0 + g, FLOOR + h), (1, 0, 0), (0, 0, 1)); r.box(0.1, -0.115, 2 * STAIR_W - 0.2, 0.05, 0, 0.008, "dark", bevel=0); r.glow(0.14, -0.105, 2 * STAIR_W - 0.28, 0.03, 0.012, 13)
            flush()
    INFO["stairs"] = {"rise": rise, "tread": TREAD, "steps": STEPS, "w": STAIR_W, "y": STAIR_Y}
    with zone("plinth"):                                                # low stand with the break's clock; sinks before the stairs rise
        y = -7.0; prism([(-2.45, FLOOR), (2.45, FLOOR), (2.0, FLOOR + 1.28), (-2.0, FLOOR + 1.28)], y, y + 0.6, "white", 0.06, 2); display(3, 0, y - 0.05, FLOOR + 0.88, 1.3, 0.30)
        Wall((-2.06, y, FLOOR + 0.09), (1, 0, 0), (0, 0, 1)).box(0, 0, 4.12, 0.30, 0, 0.03, "glass", 0.07, bevel=0.008)
        for n, body in (("keys", "W A S D  WALK     DRAG  LOOK     CLICK A PANEL  OPEN"), ("touch", "TAP THE FLOOR  WALK    DRAG  LOOK    TAP A PANEL  OPEN"), ("pad", "STICKS  WALK AND LOOK     A  OPEN A PANEL")):
            with zone("guide_" + n): text(Wall((0, y - 0.034, FLOOR + 0.172), (1, 0, 0), (0, 0, 1)), body, 0.195, group=15, depth=0.004)
        flush()
    INFO["plinth"] = {"y0": y, "y1": y + 0.6, "w": 2.45}
    with zone("path"):                                                  # arrows in the floor that light up when the gate is open
        f = Wall((0, 0, FLOOR), (1, 0, 0), (0, 1, 0))
        for k in range(7): yy = -15.2 + k * 1.25; ribbon(f, [(-0.55, yy - 0.42), (0, yy), (0.55, yy - 0.42)], 0.085, 0.001, 13, power=0.8, height=0.004)


def build_narrow():
    """only shown on screens that are taller than wide, where the side clocks and corner signs are out of view"""
    with zone("console"):
        y, z0, w0, h0 = -12.75, FLOOR + 0.47, 3.12, 1.86; V = Vector((0, 0.42, 1.0)).normalized(); s = Wall((-w0 / 2, y, z0), (1, 0, 0), V)
        s.box(-0.16, -0.14, w0 + 0.32, h0 + 0.28, -0.34, 0.0, "white", 0.2, bevel=0.05); s.box(-0.05, -0.05, w0 + 0.1, h0 + 0.1, -0.02, 0.03, "steel", 0.1, bevel=0.015); s.box(0, 0, w0, h0, 0, 0.036, "glass", 0.07, bevel=0)
        prism([(-1.2, FLOOR), (1.2, FLOOR), (1.0, FLOOR + 1.3), (-1.0, FLOOR + 1.3)], y + 0.45, y + 0.95, "mid", 0.05, 2); prism([(-1.5, FLOOR), (1.5, FLOOR), (1.4, FLOOR + 0.22), (-1.4, FLOOR + 0.22)], y + 0.15, y + 1.2, "blue", 0.04, 2)
        flush()
    INFO["console"] = {"corner": list(s.at(0, 0, 0.041)), "up": list(V), "w": w0, "h": h0, "y0": y - 0.1, "y1": y + 1.2, "half": w0 / 2 + 0.2}
    with zone("title"):
        x, y, z, hw, hh = 0, -8.05, 4.02, 3.28, 0.74; w = Wall((x - hw, y, z - hh), (1, 0, 0), (0, 0, 1)); cut = lambda d, c: [(-d + c, -d), (2 * hw + d - c, -d), (2 * hw + d, -d + c), (2 * hw + d, 2 * hh + d - c), (2 * hw + d - c, 2 * hh + d), (-d + c, 2 * hh + d), (-d, 2 * hh + d - c), (-d, -d + c)]
        to = lambda q: [(w.at(u, v).x, w.at(u, v).z) for u, v in q]; band(to(cut(0.13, 0.3)), to(cut(-0.02, 0.25)), y - 0.12, y + 0.24, "white", 0.035, 2); w.poly(cut(0.09, 0.27), -0.24, -0.15, "mid", 0.02)
        solid([w.at(u, v, 0.0) for u, v in cut(0.0, 0.25)], [tuple(range(8))], group=12, closed=False); H, b = 2 * hh, 2 * hw
        for l in ([(0.12, H - 0.5), (0.12, H - 0.26), (0.26, H - 0.12), (hw - 0.9, H - 0.12)], [(hw + 0.9, H - 0.12), (b - 0.26, H - 0.12), (b - 0.12, H - 0.26), (b - 0.12, H - 0.5)], [(0.12, 0.5), (0.12, 0.26), (0.26, 0.12), (hw - 0.9, 0.12)], [(hw + 0.9, 0.12), (b - 0.26, 0.12), (b - 0.12, 0.26), (b - 0.12, 0.5)]): ribbon(w, l, 0.03, 0.0, pal="blue", height=0.03)
        text(w.move(hw, hh + 0.06), "AI Engineering Practical", 0.64, "navy", depth=0.018); text(w.move(hw, hh - 0.46), "Demo Day 2026–2027", 0.46, "navy", depth=0.014)
        for dx in (0.9, 2 * hw - 0.9): tube([tuple(w.at(dx, 2 * hh + 0.08, -0.06)), tuple(w.at(dx, CEIL - 0.55 - z + hh, -0.06))], 0.045, "grey", 1, False)
        flush()


# ------------------------------------------------------------------ the observation deck
DECK = [(-5.6, 1.4), (-5.6, 8.4), (-4.1, 11.4), (4.1, 11.4), (5.6, 8.4), (5.6, 1.4)]      # outline on the floor


def build_deck():
    top, head = 6.5, 7.45                                                # ceiling, and how high the windows reach above the floor
    with zone("deck"):
        f = Wall((0, 0, SILL), (1, 0, 0), (0, 1, 0)); f.poly([(x, y) for x, y in DECK], -0.3, -0.07, "dark", 0)
        with zone("deckfloor"):
            for k in range(6):
                y = 1.46 + k * 1.75
                for x, w in ((-5.5, 2.9), (-2.56, 5.12), (2.6, 2.9)):
                    if k < 4: f.box(x, y, w, 1.71, -0.06, 0, "deck", 0.25 if k % 2 else 0, (0, 2), 0.012)
            f.poly([(-5.45, 8.46), (5.45, 8.46), (4.02, 11.3), (-4.02, 11.3)], -0.06, 0, "deck", 0.012)
        for s in (-1, 1): ribbon(f, [(s * 5.2, 1.6), (s * 5.2, 8.3), (s * 3.85, 11.0)], 0.07, 0.002, 14, height=0.006)
        b = Wall((6, 1.4, SILL), (-1, 0, 0), (0, 0, 1)); tk = lambda x, y, w, h: max(max(abs(x + w / 2 - 6) - w / 2, 0), max(abs(y + SILL + h / 2) - h / 2, 0)) < 2.3    # wall around the doorway
        b.box(0, 0, 3.6, top - SILL, -0.2, -0.015, "steel", bevel=0); b.box(8.4, 0, 3.6, top - SILL, -0.2, -0.015, "steel", bevel=0); b.box(3.6, 4.6, 4.8, top - SILL - 4.6, -0.2, -0.015, "steel", bevel=0)
        cladding(b, 12, top - SILL, 44, 0.8, 2.2, tk); band(octo(2.95), octo(2.55), 1.35, 1.62, "mid", 0.05, 2)
        ring = [Vector(p) for p in DECK]
        for a, c in zip(ring, ring[1:]):                                # window walls: sill, glass, head, posts
            d = (c - a); L = d.length; w = Wall((a.x, a.y, SILL), (d.x, d.y, 0), (0, 0, 1))
            w.box(0, 0, L, 1.15, -0.5, 0.0, "white", bevel=0.06); w.box(0.2, 0.2, L - 0.4, 0.7, -0.02, 0.05, "panel", 0.16, bevel=0.025); w.box(0, 1.1, L, 0.14, -0.55, 0.12, "mid", bevel=0.04)
            w.box(0, head, L, top - SILL - head + 0.3, -0.5, 0.0, "white", bevel=0.06); w.box(0.3, head + 0.28, L - 0.6, 0.72, -0.02, 0.06, "panel", 0.2, bevel=0.025); w.glow(0.3, head + 0.07, L - 0.6, 0.07, 0.012, 14, 0.7)
            if abs(d.y) < 0.1: text(w.move(L / 2, 0.62, 0.052), "THE NETHERLANDS, THE NORTH SEA AND BRITAIN", 0.23, "navy"); text(w.move(L / 2, 0.34, 0.052), "22 MARCH 2022, FROM 420 KM.  IMAGE: NASA", 0.17, "navy")
            n = 1 if abs(d.y) < 0.1 else 3 if L > 5.5 else 1                # the front window is one wide pane
            for k in range(1, n): w.box(L * k / n - 0.09, 1.2, 0.18, head - 1.15, -0.42, -0.1, "white", bevel=0.05)
            tube([tuple(w.at(0.1, 2.0, 0.5)), tuple(w.at(L - 0.1, 2.0, 0.5))], 0.055, "grey", 2, False)      # hand rail
            for k in range(n + 1): tube([tuple(w.at(min(L - 0.15, max(0.15, L * k / n)), v, 0.5)) for v in (0, 2.0)], 0.035, "blue", 1, False)
        for p in ring[1:-1]: prism_z([(p.x + 0.42 * math.cos(math.radians(a)), p.y + 0.42 * math.sin(math.radians(a))) for a in range(0, 360, 45)], SILL, top + 0.3, "white", 0.05)
        c = Wall((-6, 13, top), (1, 0, 0), (0, -1, 0)); c.poly([(x + 6, 13 - y) for x, y in DECK][::-1], -0.3, 0, "mid", 0)
        for k in range(3): c.poly([(6 + x * (0.9 - k * 0.24), 13 - (6.0 + (y - 6.0) * (0.86 - k * 0.24))) for x, y in DECK][::-1], 0.0, 0.10 + k * 0.10, ("white", "panel", "blue")[k], 0.04)
        q = [(x * 0.74, 6.0 + (y - 6.0) * 0.70) for x, y in DECK] + [(DECK[0][0] * 0.74, 6.0 + (DECK[0][1] - 6.0) * 0.70)]; ribbon(Wall((0, 0, top - 0.11), (1, 0, 0), (0, -1, 0)), [(x, -y) for x, y in q], 0.12, 0.0, 14, height=0.02)
    with zone("message"):                                               # floats in space, sized so that it can be read through the open gate from the far end of the bay
        m = Wall((0, 16.5, 0), (1, 0, 0), (0, 0, 1)); text(m.move(0, 3.72), "Congratulations!", 1.50, depth=0.10, group=16, res=3)
        for k, t in enumerate(("You get 10 ECTS,", "invaluable experience, and", "maybe even an internship")): text(m.move(0, 2.86 - k * 0.82), t, 0.74, depth=0.05, group=16, power=0.9, res=3)


def prism_z(pts, z0, z1, pal, bevel=0.03, seg=2):
    n = len(pts); return solid([(x, y, z) for z in (z1, z0) for x, y in pts], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)], pal, bevel=bevel, seg=seg)


# ------------------------------------------------------------------ light
LIGHTS = []


def area(name, loc, target, sx, sy, power, color, where="bay"):
    l = bpy.data.lights.new(name, "AREA"); l.shape, l.size, l.size_y, l.energy, l.color = "RECTANGLE", sx, sy, power, linear(color)[:3]
    o = link(name, l); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); o.visible_camera = False
    LIGHTS.append((o, where))


def build_lights():
    area("key", (-3.5, -9, 5.6), (1.0, 0, -0.6), 5, 2.5, 520, "#f4f8ff"); area("fill", (6, -15, 2.5), (0, 0, -1), 6, 5, 260, "#c6d9ec"); area("low", (0, -13, -4.8), (0, 0, 1.5), 8, 2, 110, "#aec7de")
    area("back", (0, -17, 5.7), (0, -19, FLOOR), 9, 4, 420, "#eef4ff"); area("earthshine", (0, 24, -3), (0, 4, 1.5), 22, 12, 5200, "#b5d4ff", "deck")


def build():
    global FONT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    FONT = bpy.data.fonts.load(os.path.join(ROOT, "fonts", "chakra-petch-700.woff2"))
    build_room(); build_gate(); build_deck(); build_narrow(); flush(); build_lights()
    return REG


def parts(*zones): return [r["o"] for r in REG if r["zone"] in zones]


def pose_door(amount, stairs=None, narrow=False):
    """0 = closed, stand up, stairs down; 1 = open, stand gone, stairs up"""
    stairs = amount if stairs is None else stairs
    rise = INFO["stairs"]["rise"]
    for s, n in ((-1, "leafL"), (1, "leafR")):
        for o in parts(n): o.location.x = s * 3.55 * amount
    for i in range(STEPS):
        for o in parts(f"step{i + 1}"): o.location.z = -(1 - stairs) * rise * (i + 1)
    for o in parts("console", "title"): o.location.z = 0 if narrow else -60                # out of the way unless asked for
    for o in parts("plinth", "guide_keys", "guide_touch", "guide_pad"): o.location.z = -1.2 * amount


# ------------------------------------------------------------------ preview
def cycles(samples, w, h):
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"; p.get_devices()
    for d in p.devices: d.use = d.type == "OPTIX"
    c = sc.cycles; c.device, c.samples, c.use_denoising, c.denoiser, c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.sample_clamp_indirect = "GPU", samples, True, "OPENIMAGEDENOISE", 8, 5, 4, 6
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100; sc.view_settings.view_transform = "Standard"
    return sc


POSES = {  # position, look at, vertical field of view
    "start": ((0, -17, FLOOR + EYE), (0, 0, -0.30), 54), "tall": ((0, -17, FLOOR + EYE), (0, 0, -1.7), 80), "left": ((1.5, -13, FLOOR + EYE), (-11, -8.5, -1.5), 62), "right": ((-2, -10, FLOOR + EYE), (11, -13, -1.2), 62), "back": ((0, -7, FLOOR + EYE), (0, -24, -2.2), 58),
    "panel": ((2.6, -5.4, FLOOR + EYE + 1.6), (3.2, 0, 2.0), 42), "stairs": ((2.8, -9.5, FLOOR + EYE), (0, -1, -2.4), 55), "door": ((0, 0.6, SILL + EYE), (0, 12, 0.6), 62), "deck": ((-2.4, 3.4, SILL + EYE), (2.4, 12, 0.4), 66), "clock": ((6.6, -4.6, FLOOR + EYE + 0.5), (8.17, 0, 0), 40)}

if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    out, words = argv[1], argv[2:]; opt = dict(w.split("=") for w in words if "=" in w)
    t = time.time(); build(); os.makedirs(out, exist_ok=True)
    dg = bpy.context.evaluated_depsgraph_get(); tris = {}
    for r in REG: m = r["o"].evaluated_get(dg).to_mesh(); m.calc_loop_triangles(); tris[r["zone"]] = tris.get(r["zone"], 0) + len(m.loop_triangles)
    print(f"built in {time.time() - t:.1f}s, {len(REG)} objects, triangles {sum(tris.values())}: {tris}")
    is_open = "open" in words; pose_door(1.0 if is_open else 0.0, narrow="narrow" in words); lit = {int(x) for x in opt.get("lit", "").split(",") if x} if opt.get("lit") != "all" else set(range(1, 9))
    for g in GROUPS:
        on = g in lit if 1 <= g <= 8 else (is_open if g in (13, 16) else True)
        if f"g{g}" in bpy.data.materials: bpy.data.materials[f"g{g}"].node_tree.nodes["Emission"].inputs["Strength"].default_value = GROUPS[g][2] * (1 if on else 0.02) * (0.45 if g == 9 and not is_open else 1)
    w = int(opt.get("w", 1280)); sc = cycles(int(opt.get("s", 64)), w, round(w * float(opt.get("ratio", 9 / 16)))); sc.view_settings.exposure = float(opt.get("ev", 0.5))
    cd = bpy.data.cameras.new("cam"); cam = link("cam", cd); sc.camera = cam; cd.sensor_fit = "VERTICAL"
    for p in [w for w in words if w in POSES] or ["start"]:
        loc, at, fov = POSES[p]; cam.location = loc; cam.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); cd.angle_y = math.radians(fov)
        sc.render.filepath = os.path.join(os.path.abspath(out), p + ".png"); t = time.time(); bpy.ops.render.render(write_still=True); print(f"rendered {p} {time.time() - t:.1f}s", flush=True)
