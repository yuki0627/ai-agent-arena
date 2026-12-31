# 2人対戦の机を Blender で作る。形・光を焼き込んだ絵・戦場の升目を、同じ1回の実行から書き出すので、見た目と当たり判定がずれない。
# 使い方: blender -b -P games/kijo/tools/desk3d.py -- <絵の素材のフォルダ> [draft]
#   素材は tools/art/ にある。draft を付けると、粗く速く作る
# 書き出す物: public/table/（desk.bin・desk.jpg・props.jpg）と public/shared/desk.js
# 長さの単位は「スマホの画面のカメラの高さ = 1」（約45cm）。奥が +y、上が +z（画面側では奥が -z、上が +y）
import base64, json, math, os, random, struct, subprocess, sys, tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
ART, DRAFT = os.path.abspath(args[0]), "draft" in args
HERE = os.path.dirname(os.path.abspath(__file__))
OUT, SHARED = os.path.join(HERE, "../public/table"), os.path.join(HERE, "../public/shared/desk.js")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(7)
scene = bpy.context.scene

# 戦場の升目（public/solo/kijo/field.js と同じ）と、スマホの画面に写る範囲（public/shared/view.js と同じ）
CELL, NX, NZ, X0, Z0, HEIGHT_STEP = 0.016, 160, 160, -1.28, -2.5, 0.002
FOCAL, ASPECT = 0.72, 9 / 16
LAMP = Vector((-0.42, 1.42, 1.22))  # 電気スタンドの光の位置。public/table.js の LAMP と合わせる
RANGE = 6.0  # 焼き込む明るさの上限。public/table.js の RANGE と合わせる
INNER = (-1.0, 0.05, 1.0, 2.05)  # 細かく焼く机の範囲（x0, y0, x1, y1）


# ---------- 材質 ----------
GLOSS = {}  # 材質の名前 → 画面で足すつやの強さ（0〜1）


def material(name, color, rough=0.6, gloss=0.0, image=None, emit=0.0, bump=0.0, scale=40):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, link = m.node_tree.nodes, m.node_tree.links.new
    b = nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    if image:
        uv, tex, mix = nodes.new("ShaderNodeUVMap"), nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeMix")
        uv.uv_map = "UVMap"
        tex.image = bpy.data.images.load(os.path.join(ART, image), check_existing=True)
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = 1
        mix.inputs["B"].default_value = (*color, 1)
        link(uv.outputs[0], tex.inputs["Vector"])
        link(tex.outputs["Color"], mix.inputs["A"])
        link(mix.outputs["Result"], b.inputs["Base Color"])
    if emit:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    if bump:
        n, k = nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeBump")
        n.inputs["Scale"].default_value = scale
        k.inputs["Strength"].default_value = bump
        k.inputs["Distance"].default_value = 0.004
        link(n.outputs[0], k.inputs["Height"])
        link(k.outputs[0], b.inputs["Normal"])
    GLOSS[name] = gloss
    return m


# ---------- 形 ----------
def keep(o, m, smooth=True):
    if m:
        o.data.materials.append(m)
    for p in o.data.polygons:
        p.use_smooth = smooth
    return o


def apply(o):
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return o


def box(center, size, m, turn=0.0, bevel=0.006, top=None):
    """角を丸めた箱。top を渡すと、上の面だけ別の材質にする。絵は、上の面には全体、横の面には帯で貼る"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, affect="EDGES", profile=0.5)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        f.material_index = 1 if top and n.z > 0.6 else 0
        for l in f.loops:
            c = l.vert.co
            if abs(n.z) > 0.6:
                l[uv].uv = (c.x / size[0] + 0.5, c.y / size[1] + 0.5)
            else:
                l[uv].uv = ((c.x if abs(n.y) > abs(n.x) else c.y) / size[0] + 0.5, c.z / size[0] + 0.3)
    me = bpy.data.meshes.new("box")
    bm.to_mesh(me)
    o = bpy.data.objects.new("box", me)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = center, (0, 0, turn)
    keep(o, m)
    if top:
        o.data.materials.append(top)
    return o


def lathe(center, profile, m, segments=48):
    """断面（半径, 高さ）を回した形"""
    verts, faces, uvs = [], [], []
    n, tall = len(profile), max(p[1] for p in profile) or 1
    for i in range(segments + 1):
        a = i / segments * math.tau
        for r, z in profile:
            verts.append((math.cos(a) * r, math.sin(a) * r, z))
    for i in range(segments):
        for j in range(n - 1):
            a, b = i * n + j, (i + 1) * n + j
            faces.append((a, b, b + 1, a + 1))
            uvs += [(i / segments, profile[j][1] / tall), ((i + 1) / segments, profile[j][1] / tall), ((i + 1) / segments, profile[j + 1][1] / tall), (i / segments, profile[j + 1][1] / tall)]
    me = bpy.data.meshes.new("lathe")
    me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new(name="UVMap")
    for k, q in enumerate(uvs):
        layer.data[k].uv = q
    o = bpy.data.objects.new("lathe", me)
    scene.collection.objects.link(o)
    o.location = center
    keep(o, m)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    return o


def tube(points, radius, m, sides=10):
    """点をなめらかにつないだ管"""
    c = bpy.data.curves.new("tube", "CURVE")
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u, c.use_fill_caps = "3D", radius, sides // 3, 8, True
    s = c.splines.new("BEZIER")
    s.bezier_points.add(len(points) - 1)
    for p, q in zip(s.bezier_points, points):
        p.co, p.handle_left_type, p.handle_right_type = q, "AUTO", "AUTO"
    o = bpy.data.objects.new("tube", c)
    scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    o = bpy.data.objects.new("tube", me)
    scene.collection.objects.link(o)
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    me.uv_layers[0].name = "UVMap"
    return keep(o, m)


def sheet(center, w, d, m, turn=0.0, curl=0.0, nx=12, ny=12):
    """紙。curl は角のめくれの高さ"""
    verts = [((i / nx - 0.5) * w, (j / ny - 0.5) * d, curl * max(0, (i / nx + j / ny - 1.45) / 0.55) ** 2) for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    me = bpy.data.meshes.new("sheet")
    me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new(name="UVMap")
    for l in me.loops:
        v = verts[l.vertex_index]
        layer.data[l.index].uv = (v[0] / w + 0.5, v[1] / d + 0.5)
    o = bpy.data.objects.new("sheet", me)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = center, (0, 0, turn)
    return keep(o, m)


# ---------- 戦場になる物（兵士が隠れる・よける） ----------
white, cream = material("china", (0.86, 0.83, 0.76), 0.22, 0.9), material("pages", (0.80, 0.72, 0.56), 0.9)
box((-0.20, 1.02, 0.065), (0.50, 0.25, 0.13), material("tissuebox", (1, 1, 1), 0.55, 0.15, "tissue.jpg"), 0.22, 0.006)
slot = sheet((-0.20, 1.02, 0.1308), 0.26, 0.055, material("slot", (0.02, 0.02, 0.03), 0.9), 0.22)
soft = material("tissue", (0.95, 0.95, 0.94), 0.95)
puff = sheet((-0.20, 1.02, 0.128), 0.21, 0.10, soft, 0.22, 0, 24, 14)  # 引き出しかけの紙
for v in puff.data.vertices:
    u, w = v.co.x / 0.105, v.co.y / 0.05
    v.co.z = 0.075 * (1 - u * u) ** 0.7 * (1 - abs(w) ** 1.5 * 0.75) + 0.012 * math.sin(u * 9 + w * 3) * (1 - u * u)
    v.co.y *= 0.45 + 0.35 * math.sin(u * 5)

mug = [(0.0, 0.0), (0.070, 0.0), (0.080, 0.006), (0.0845, 0.02), (0.085, 0.19), (0.083, 0.198), (0.079, 0.198), (0.0775, 0.19), (0.0765, 0.03), (0.0, 0.026)]
lathe((0.30, 0.80, 0), mug, white, 56)
lathe((0.30, 0.80, 0), [(0.0852, 0.066), (0.0858, 0.068), (0.0858, 0.122), (0.0852, 0.124)], material("band", (0.03, 0.13, 0.36), 0.25, 0.8), 56)
lathe((0.30, 0.80, 0.178), [(0.0775, 0), (0.05, 0.0004), (0, 0.0006)], material("coffee", (0.035, 0.012, 0.004), 0.08, 1.0), 40)
tube([(0.380, 0.80, 0.160), (0.430, 0.80, 0.158), (0.455, 0.80, 0.105), (0.425, 0.80, 0.050), (0.378, 0.80, 0.040)], 0.0125, white)

red = material("cover", (0.36, 0.035, 0.03), 0.6, 0.2, None, 0, 0.25, 160)
book = Matrix.Translation((0.33, 1.45, 0)) @ Matrix.Rotation(-0.3, 4, "Z")
box((0.33, 1.45, 0.0045), (0.47, 0.34, 0.009), red, -0.3, 0.003)
p = book @ Vector((-0.004, 0, 0.035))
box(p, (0.445, 0.322, 0.054), cream, -0.3, 0.002)
lid = box((0.33, 1.45, 0.0655), (0.47, 0.34, 0.009), red, -0.3, 0.003, material("bookart", (1, 1, 1), 0.55, 0.25, "book.jpg"))
for l in lid.data.uv_layers["UVMap"].data:  # 表紙の絵は縦長なので、本の向きに合わせて回す
    l.uv = (l.uv.y, 1 - l.uv.x)
box(book @ Vector((-0.232, 0, 0.035)), (0.010, 0.34, 0.066), red, -0.3, 0.004)

paper = material("note", (0.97, 0.95, 0.90), 0.9, 0, "note.jpg")
sheet((-0.42, 0.60, 0.0035), 0.34, 0.46, paper, 0.12, 0.012, 16, 16)
sheet((-0.435, 0.592, 0.0015), 0.34, 0.46, material("under", (0.80, 0.79, 0.74), 0.9), 0.19)

black = material("remote", (0.018, 0.019, 0.023), 0.42, 0.45)
turn, at = 0.5, Vector((0.05, 0.47, 0))
box(at + Vector((0, 0, 0.020)), (0.38, 0.095, 0.038), black, turn, 0.011)
keys = [material("key", (0.42, 0.42, 0.44), 0.5, 0.3), material("keyred", (0.72, 0.04, 0.03), 0.45, 0.4), material("keyblue", (0.05, 0.25, 0.65), 0.45, 0.4)]
for i in range(4):
    for j in range(8):
        if j == 6:
            continue
        q = Matrix.Rotation(turn, 4, "Z") @ Vector((-0.155 + j * 0.044, -0.028 + i * 0.0186, 0))
        box(at + q + Vector((0, 0, 0.0405)), (0.024, 0.0115, 0.005), keys[1 if j == 0 and i == 3 else 2 if j == 7 and i < 2 else 0], turn, 0.002)

glass = material("bottle", (0.015, 0.16, 0.075), 0.08, 1.0)
lathe((-0.52, 1.55, 0), [(0, 0), (0.068, 0), (0.0745, 0.008), (0.075, 0.03), (0.075, 0.25), (0.070, 0.285), (0.045, 0.325), (0.030, 0.355), (0.028, 0.41), (0.033, 0.413), (0.033, 0.425), (0, 0.425)], glass, 48)
lathe((-0.52, 1.55, 0.075), [(0.0758, 0), (0.0762, 0.002), (0.0762, 0.135), (0.0758, 0.137)], material("label", (0.95, 0.9, 0.8), 0.7, 0.1, "tissue.jpg"), 48)
lathe((-0.52, 1.55, 0.405), [(0, 0), (0.036, 0), (0.036, 0.024), (0.033, 0.029), (0, 0.029)], material("cap", (0.75, 0.52, 0.12), 0.3, 0.9), 32)

pen = Matrix.Translation((0.02, 0.74, 0.012)) @ Matrix.Rotation(1.1, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Translation((0, 0, -0.17))
for profile, m in [([(0, 0.0), (0.0025, 0.0), (0.009, 0.030), (0.011, 0.034), (0.011, 0.20), (0, 0.20)], material("pen", (0.02, 0.06, 0.42), 0.2, 0.9)), ([(0.0, 0.20), (0.0125, 0.20), (0.0125, 0.335), (0.009, 0.342), (0, 0.342)], material("pencap", (0.02, 0.03, 0.12), 0.2, 0.9))]:
    lathe((0, 0, 0), profile, m, 20).matrix_world = pen

yellow = material("postit", (0.95, 0.72, 0.07), 0.85)
box((0.12, 1.12, 0.009), (0.12, 0.12, 0.018), yellow, 0.4, 0.001)
sheet((0.121, 1.121, 0.0185), 0.12, 0.12, yellow, 0.44, 0.02)

# ---------- 升目 ----------
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
ids, cells, play = {}, bytearray(), 0
tilt = math.hypot(1, 0.9)
for r in range(NZ):
    for c in range(NX):
        x, y = X0 + (c + 0.5) * CELL, -(Z0 + (r + 0.5) * CELL)
        hit, at_, _, _, o, _ = scene.ray_cast(graph, Vector((x, y, 2)), Vector((0, 0, -1)))
        high = min(255, round(at_.z / HEIGHT_STEP)) if hit else 0
        # 机の面にある点が、スマホの画面のどこに写るか
        depth = (y * 0.9 + 1) / tilt
        u, v = x / depth * FOCAL / ASPECT + 0.5, 0.5 - (y - 0.9) / tilt / depth * FOCAL
        inside = 0.2 <= depth <= 2 and 0.045 < u < 0.955 and 0.12 < v < 0.87
        play += inside
        cells.append(high)
        cells.append((ids.setdefault(o.name, len(ids) + 1) % 127 + 1 if high * HEIGHT_STEP > 0.012 else 0) + (128 if inside else 0))
with open(SHARED, "w") as f:
    f.write('// 机の升目。tools/desk3d.py が、画面に出す机と同じ形から作るので、手で直さない\nexport const DESK =\n  "%s";\n' % base64.b64encode(cells).decode())
print("FIELD play", play, "things", len(ids))

# ---------- 戦場の外の物（観戦の画面の奥行き。兵士は入らない） ----------
brass, dark = material("brass", (0.55, 0.33, 0.09), 0.3, 0.9), material("lampgreen", (0.02, 0.10, 0.075), 0.28, 0.9)
lathe((-1.12, 1.92, 0), [(0, 0), (0.19, 0), (0.20, 0.012), (0.19, 0.028), (0.05, 0.045), (0.03, 0.06), (0, 0.06)], dark, 48)
tube([(-1.12, 1.92, 0.04), (-1.12, 1.92, 0.75), (-1.02, 1.85, 1.22), (-0.72, 1.62, 1.42), (LAMP.x - 0.02, LAMP.y + 0.02, 1.40)], 0.017, brass)
shade = lathe((LAMP.x, LAMP.y, 1.18), [(0.23, 0.0), (0.205, 0.075), (0.13, 0.17), (0.05, 0.215), (0.0, 0.22)], dark, 48)
lathe((LAMP.x, LAMP.y, 1.18), [(0.226, 0.002), (0.20, 0.073), (0.126, 0.166), (0.0, 0.21)], material("lampin", (1.0, 0.80, 0.48), 0.6, 0, None, 1.6), 48)
bulb = lathe((LAMP.x, LAMP.y, 1.215), [(0, 0), (0.035, 0.008), (0.05, 0.035), (0.03, 0.08), (0, 0.09)], material("bulb", (1.0, 0.86, 0.6), 0.5, 0, None, 9), 24)

spines = [(0.02, 0.12, 0.22), (0.44, 0.25, 0.05), (0.10, 0.20, 0.13), (0.45, 0.40, 0.32), (0.30, 0.03, 0.05)]
z = 0.0
for i, c in enumerate(spines):  # 積んだ本
    h, w, d, a = 0.05 + random.random() * 0.035, 0.52 - random.random() * 0.08, 0.38 - random.random() * 0.05, random.uniform(-0.16, 0.16)
    m = material(f"spine{i}", c, 0.6, 0.25, None, 0, 0.2, 140)
    where = Vector((1.18, 1.72, z))
    box(where + Vector((0, 0, h / 2)), (w - 0.012, d - 0.012, h - 0.014), cream, a, 0.002)
    for k in (0.004, h - 0.004):
        box(where + Vector((0, 0, k)), (w, d, 0.008), m, a, 0.002)
    box(where + Matrix.Rotation(a, 4, "Z") @ Vector((0, -d / 2 + 0.004, h / 2)), (w, 0.008, h), m, a, 0.003)
    z += h

clay, leaf = material("clay", (0.42, 0.15, 0.07), 0.85, 0.05, None, 0, 0.3, 60), [material(f"leaf{i}", c, 0.5, 0.35) for i, c in enumerate([(0.05, 0.20, 0.07), (0.08, 0.27, 0.10), (0.04, 0.16, 0.08)])]
lathe((1.22, 1.73, z), [(0, 0), (0.075, 0), (0.105, 0.13), (0.112, 0.13), (0.112, 0.16), (0.098, 0.16), (0.094, 0.14), (0, 0.135)], clay, 36)
for ring, (n, tilt_, long) in enumerate([(11, 0.35, 0.19), (9, 0.8, 0.17), (6, 1.15, 0.13)]):  # 多肉植物
    for i in range(n):
        o = sheet((0, 0, 0), long, 0.06, leaf[(i + ring) % 3], 0, 0, 8, 4)
        for v in o.data.vertices:
            k = v.co.x / long + 0.5
            v.co = Vector((k * long, v.co.y * math.sin(min(1, k * 1.15 + 0.12) * math.pi) ** 0.7 * 1.2, 0.035 * k * k + abs(v.co.y) * 0.5))
        o.matrix_world = Matrix.Translation((1.22, 1.73, z + 0.14)) @ Matrix.Rotation(i / n * math.tau + ring * 0.3, 4, "Z") @ Matrix.Rotation(-tilt_, 4, "Y")
        o.data.materials[0].use_backface_culling = False

steel = material("cup", (0.05, 0.10, 0.17), 0.3, 0.8)
lathe((0.86, 2.12, 0), [(0, 0), (0.085, 0), (0.088, 0.005), (0.088, 0.24), (0.081, 0.24), (0.081, 0.01), (0, 0.01)], steel, 40)
for i, c in enumerate([(0.75, 0.10, 0.03), (0.03, 0.35, 0.65), (0.80, 0.55, 0.05), (0.03, 0.03, 0.03), (0.10, 0.40, 0.15), (0.65, 0.65, 0.62)]):
    a, m = i / 6 * math.tau, material(f"pencil{i}", c, 0.4, 0.5)
    foot, tip = Vector((0.86 - math.cos(a) * 0.03, 2.12 - math.sin(a) * 0.03, 0.02)), Vector((0.86 + math.cos(a) * 0.085, 2.12 + math.sin(a) * 0.085, 0.34 + random.random() * 0.12))
    tube([foot, tip], 0.0095, m, 8)
    lathe((0, 0, 0), [(0.0095, 0), (0.0035, 0.024), (0, 0.032)], cream, 8).matrix_world = Matrix.Translation(tip) @ (tip - foot).to_track_quat("Z", "Y").to_matrix().to_4x4()

tin, tinlid = material("tin", (0.10, 0.17, 0.09), 0.45, 0.6), material("tinart", (0.85, 0.95, 0.75), 0.45, 0.5, "tissue.jpg")
box((-1.34, 1.42, 0.075), (0.40, 0.30, 0.15), tin, 1.35, 0.02)  # 兵隊の入っていた缶と、立てかけたふた。観戦のカメラの前をふさがないよう、向こう側に置く
o = box((0, 0, 0), (0.42, 0.32, 0.03), tin, 0, 0.012, tinlid)
o.matrix_world = Matrix.Translation((-1.56, 1.42, 0.145)) @ Matrix.Rotation(1.35, 4, "Z") @ Matrix.Rotation(1.12, 4, "X")
box((-1.34, 1.42, 0.151), (0.36, 0.26, 0.002), material("tinin", (0.03, 0.035, 0.03), 0.8), 1.35, 0)

biscuit = material("biscuit", (0.62, 0.36, 0.13), 0.95, 0, None, 0, 0.8, 70)
lathe((-1.12, 0.98, 0), [(0, 0.012), (0.10, 0.010), (0.19, 0.030), (0.225, 0.042), (0.228, 0.047), (0.19, 0.037), (0.10, 0.018), (0, 0.018)], white, 56)
for i, (x, y, h) in enumerate([(-0.05, 0.02, 0.03), (0.07, 0.05, 0.034), (0.01, -0.06, 0.042), (0.02, 0.03, 0.062)]):
    lathe((-1.12 + x, 0.98 + y, h), [(0, 0), (0.066, 0), (0.073, 0.008), (0.068, 0.018), (0, 0.022)], biscuit, 28)
ruler = material("ruler", (0.72, 0.52, 0.24), 0.5, 0.4)
box((0.88, 0.40, 0.005), (0.72, 0.07, 0.008), ruler, 1.35, 0.002)
box((-0.95, 0.42, 0.02), (0.14, 0.07, 0.04), material("eraser", (0.88, 0.88, 0.86), 0.9), -0.5, 0.006)
box((-0.915, 0.401, 0.0205), (0.075, 0.073, 0.043), material("sleeve", (0.03, 0.12, 0.45), 0.7, 0.2), -0.5, 0.004)
box((0.10, 2.32, 0.012), (0.80, 0.26, 0.024), black, 0.06, 0.008)  # キーボード
for i in range(15):
    for j in range(5):
        q = Matrix.Rotation(0.06, 4, "Z") @ Vector((-0.364 + i * 0.052, -0.098 + j * 0.049, 0))
        box(Vector((0.10, 2.32, 0.029)) + q, (0.043, 0.040, 0.012), material(f"cap{j}", (0.05, 0.055, 0.065), 0.55, 0.3) if i == 0 else bpy.data.materials[f"cap{j}"], 0.06, 0.003)

props = [o for o in scene.objects if o.type == "MESH"]

# ---------- 机と部屋 ----------
walnut = material("wood", (1.55, 1.55, 1.5), 0.5, 0.35, "wood.jpg")


def slab(x0, y0, x1, y1):
    o = sheet(((x0 + x1) / 2, (y0 + y1) / 2, 0), x1 - x0, y1 - y0, walnut, 0, 0, 1, 1)
    for l in o.data.loops:
        v = o.data.vertices[l.vertex_index].co
        o.data.uv_layers["UVMap"].data[l.index].uv = ((v.x + o.location.x) / 2.7 + 0.5, (v.y + o.location.y) / 1.8 + 0.1)
    return o


a0, b0, a1, b1 = INNER
EDGE = (-2.1, -0.35, 2.1, 2.7)
inner = slab(*INNER)
outer = [slab(EDGE[0], EDGE[1], EDGE[2], b0), slab(EDGE[0], b1, EDGE[2], EDGE[3]), slab(EDGE[0], b0, a0, b1), slab(a1, b0, EDGE[2], b1)]
rim = box(((EDGE[0] + EDGE[2]) / 2, (EDGE[1] + EDGE[3]) / 2, -0.041), (EDGE[2] - EDGE[0] + 0.02, EDGE[3] - EDGE[1] + 0.02, 0.08), walnut, 0, 0.02)
props += outer + [rim]


def light(kind, where, energy, color, size, aim=None):
    d = bpy.data.lights.new("light", kind)
    d.energy, d.color = energy, color
    if kind == "AREA":
        d.size = size
    else:
        d.shadow_soft_size = size
    if kind == "SPOT":
        d.spot_size, d.spot_blend = 2.25, 0.75
    o = bpy.data.objects.new("light", d)
    scene.collection.objects.link(o)
    o.location = where
    if aim is not None:
        o.rotation_euler = (Vector(aim) - Vector(where)).to_track_quat("-Z", "Y").to_euler()


light("SPOT", LAMP + Vector((0, 0, -0.06)), 62, (1.0, 0.80, 0.56), 0.055, (LAMP.x + 0.30, LAMP.y - 0.28, 0))
light("AREA", (1.6, 4.2, 2.2), 22, (0.34, 0.52, 1.0), 2.4, (0, 1, 0))  # 窓の夜の明かり
light("AREA", (2.6, -1.4, 2.4), 7, (0.5, 0.65, 1.0), 2.2, (0, 1, 0))
world = scene.world = bpy.data.worlds.new("night")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.08, 0.17, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.55

# ---------- 光を焼き込む ----------
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = "GPU"
except TypeError:
    print("GPU なしで計算します")
scene.cycles.samples = 96 if DRAFT else 900
scene.cycles.max_bounces = 6


def join(objects):
    for o in scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def bake(o, size, name, unwrap):
    for x in scene.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    layer = o.data.uv_layers.new(name="bake")
    o.data.uv_layers.active = layer
    if unwrap:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0015, area_weight=0.0, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        # 戦場にある物は細かく、戦場の外の物はほどほどに、遠い机の面は粗くする
        layer = o.data.uv_layers["bake"]
        for p in o.data.polygons:
            c = p.center
            near = a0 < c.x < a1 and b0 < c.y < b1 and c.z > 0.0005 and math.hypot(c.x - LAMP.x, c.y - LAMP.y) > 0.01
            k = 2.6 if near else 0.32 if o.material_slots[p.material_index].name == "wood" else 1
            for i in p.loop_indices:
                layer.data[i].uv *= k
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(margin=0.0015, rotate=True, scale=True)
        bpy.ops.object.mode_set(mode="OBJECT")
        layer = o.data.uv_layers["bake"]
    else:
        for l in o.data.loops:
            v = o.data.vertices[l.vertex_index].co
            layer.data[l.index].uv = ((v.x - a0) / (a1 - a0), (v.y - b0) / (b1 - b0))
    im = bpy.data.images.new(name, size, size, float_buffer=True)
    im.colorspace_settings.name = "Linear Rec.709"
    for slot_ in o.material_slots:
        n = slot_.material.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = im
        slot_.material.node_tree.nodes.active = n
    b = scene.render.bake
    b.margin, b.use_pass_direct, b.use_pass_indirect, b.use_pass_diffuse, b.use_pass_glossy, b.use_pass_transmission, b.use_pass_emit = 6, True, True, True, False, False, True
    bpy.ops.object.bake(type="COMBINED")
    # 明るい所をつぶさないよう、0〜RANGE の明るさを 1/2.4 乗して8ビットに入れる。public/table.js が元に戻す
    px = np.empty(size * size * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = (np.clip(px, 0, RANGE) / RANGE) ** (1 / 2.4)
    px[3::4] = 1
    flat = bpy.data.images.new(name + "8", size, size)
    flat.colorspace_settings.name = "Non-Color"
    flat.pixels.foreach_set(px)
    flat.filepath_raw, flat.file_format = os.path.join(tempfile.gettempdir(), name + ".png"), "PNG"
    flat.save()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", flat.filepath_raw, "-q:v", "3", os.path.join(OUT, name + ".jpg")], check=True)
    print("BAKED", name, size)


# 光は全部の物を置いたまま計算する。机の絵には物の影が、物の絵には机の照り返しが入る
table, inner = join(props), join([inner])
bake(inner, 2048 if DRAFT else 3072, "desk", False)
bake(table, 2048 if DRAFT else 4096, "props", True)


# ---------- 形を書き出す ----------
def dump(o):
    me = o.data
    me.calc_loop_triangles()
    layer, seen, index = me.uv_layers["bake"].data, {}, []
    pos, nor, uv, gloss = [], [], [], []
    for t in me.loop_triangles:
        g = GLOSS.get(me.materials[t.material_index].name.split(".")[0], 0)
        for l in t.loops:
            v, n, q = me.vertices[me.loops[l].vertex_index].co, me.corner_normals[l].vector, layer[l].uv
            key = (round(v.x, 5), round(v.y, 5), round(v.z, 5), round(n.x, 2), round(n.y, 2), round(n.z, 2), round(q.x, 5), round(q.y, 5), g)
            if key not in seen:
                seen[key] = len(seen)
                pos += [v.x, v.z, -v.y]
                nor += [round(max(-1, min(1, k)) * 127) for k in (n.x, n.z, -n.y)]
                uv += [round(max(0, min(1, k)) * 65535) for k in (q.x, q.y)]
                gloss.append(round(g * 255))
            index.append(seen[key])
    return pos, nor, uv, gloss, index


def pad(b):
    return b + b"\0" * (-len(b) % 4)


parts, body = [], b""
for name, o in (("desk", inner), ("props", table)):
    pos, nor, uv, gloss, index = dump(o)
    n = len(gloss)
    parts.append({"name": name, "verts": n, "index": len(index)})
    body += struct.pack(f"<{n * 3}f", *pos) + struct.pack(f"<{len(index)}I", *index) + pad(struct.pack(f"<{n * 2}H", *uv)) + pad(struct.pack(f"<{n * 3}b", *nor)) + pad(bytes(gloss))
head = json.dumps(parts).encode()
head += b" " * (-len(head) % 4)
with open(os.path.join(OUT, "desk.bin"), "wb") as f:
    f.write(struct.pack("<I", len(head)) + head + body)
print("MESH", parts, len(body))
