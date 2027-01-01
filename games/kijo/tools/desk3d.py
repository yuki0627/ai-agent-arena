# 2人対戦の戦場を Blender で作る。形・光を焼き込んだ絵・戦場の升目を、同じ1回の実行から書き出すので、見た目と当たり判定がずれない。
# 使い方: blender -b -P games/kijo/tools/desk3d.py -- <絵の素材のフォルダ> [戦場] [draft] [grid] [out=<フォルダ>]
#   素材は tools/art/ にある
#   戦場は night（夜の机。何も書かない時）、breakfast（朝の食卓）、workshop（工作台）。置く物と光は tools/desks/<戦場>.py にある
#   draft を付けると、粗く速く作る。grid を付けると、升目だけを書いて終わる。out= で、public/ の代わりに書き出すフォルダを選べる
# 書き出す物: public/table/（desk.bin・desk.jpg・props.jpg）と public/shared/desk.js
#   夜の机のほかは、public/table/<戦場>/ と public/shared/desks/<戦場>.js
# 長さの単位は「スマホの画面のカメラの高さ = 1」（約45cm）。奥が +y、上が +z（画面側では奥が -z、上が +y）
import base64, json, math, os, random, struct, subprocess, sys, tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
ART, DRAFT, GRID = os.path.abspath(args[0]), "draft" in args[1:], "grid" in args[1:]
DESKS = ("night", "breakfast", "workshop")
HERE = os.path.dirname(os.path.abspath(__file__))
ID, PUBLIC = "night", os.path.join(HERE, "../public")
for a in args[1:]:
    if a in DESKS:
        ID = a
    elif a.startswith("out="):
        PUBLIC = os.path.abspath(a[4:])
    elif a not in ("draft", "grid"):
        sys.exit(f"知らない言葉: {a}")
OUT = os.path.join(PUBLIC, "table", "" if ID == "night" else ID)
SHARED = os.path.join(PUBLIC, "shared", "desk.js" if ID == "night" else f"desks/{ID}.js")
os.makedirs(OUT, exist_ok=True)
os.makedirs(os.path.dirname(SHARED), exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(7)
scene = bpy.context.scene

# 戦場の升目（public/solo/kijo/field.js と同じ）と、スマホの画面に写る範囲（public/shared/view.js と同じ）
CELL, NX, NZ, X0, Z0, HEIGHT_STEP = 0.016, 160, 160, -1.28, -2.5, 0.002
FOCAL, ASPECT = 0.72, 9 / 16
RANGE = 6.0  # 焼き込む明るさの上限。public/table.js の RANGE と合わせる
INNER = (-1.0, 0.05, 1.0, 2.05)  # 細かく焼く机の範囲（x0, y0, x1, y1）
EDGE = (-2.1, -0.35, 2.1, 2.7)  # 机の端


# ---------- 材質 ----------
GLOSS = {}  # 材質の名前 → 画面で足すつやの強さ（0〜1）


# blend=(もう1つの色, 模様の細かさ, 境目の始まり, 境目の終わり) を渡すと、2色のむらにする
def material(name, color, rough=0.6, gloss=0.0, image=None, emit=0.0, bump=0.0, scale=40, blend=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, link = m.node_tree.nodes, m.node_tree.links.new
    b = nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    if image:
        uv, tex, mix = nodes.new("ShaderNodeUVMap"), nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeMix")
        uv.uv_map = "UVMap"
        tex.image = image if isinstance(image, bpy.types.Image) else bpy.data.images.load(os.path.join(ART, image), check_existing=True)
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = 1
        mix.inputs["B"].default_value = (*color, 1)
        link(uv.outputs[0], tex.inputs["Vector"])
        link(tex.outputs["Color"], mix.inputs["A"])
        link(mix.outputs["Result"], b.inputs["Base Color"])
    if blend:
        other, fine, lo, hi = blend
        n, ramp = nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeValToRGB")
        link(nodes.new("ShaderNodeNewGeometry").outputs["Position"], n.inputs["Vector"])  # 物を1つにまとめても、模様の細かさが変わらない
        n.inputs["Scale"].default_value = fine
        n.inputs["Detail"].default_value = 6
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = lo, hi
        ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*color, 1), (*other, 1)
        link(n.outputs[0], ramp.inputs[0])
        link(ramp.outputs[0], b.inputs["Base Color"])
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


# 計算で描く模様。paint(横, 縦) は、0〜1 の位置の並びを受け取り、赤・緑・青（画面の色）を返す
def pattern(name, w, h, paint):
    u, v = np.meshgrid((np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[..., :3] = np.clip(paint(u, v), 0, 1)
    im = bpy.data.images.new(name, w, h)
    im.pixels.foreach_set(px.ravel())
    im.update()
    return im


# ---------- 形 ----------
def keep(o, m, smooth=True):
    if m:
        o.data.materials.append(m)
    for p in o.data.polygons:
        p.use_smooth = smooth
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


def cutout(center, outline, height, m, turn=0.0, bevel=0.004, top=None):
    """輪郭（左回りの点の並び）を、上へ厚くした形。top を渡すと、上の面だけ別の材質にする"""
    bm = bmesh.new()
    low = [bm.verts.new((x, y, 0)) for x, y in outline]
    bm.faces.new(low[::-1])
    high = [bm.verts.new((x, y, height)) for x, y in outline]
    lid = bm.faces.new(high)
    n = len(outline)
    for i in range(n):
        bm.faces.new((low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]))
    if bevel:
        bmesh.ops.bevel(bm, geom=[e for e in lid.edges], offset=bevel, segments=3, affect="EDGES", profile=0.5)
    x0, x1, y0, y1 = min(p[0] for p in outline), max(p[0] for p in outline), min(p[1] for p in outline), max(p[1] for p in outline)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        f.material_index = 1 if top and f.normal.z > 0.9 else 0
        for l in f.loops:
            l[uv].uv = ((l.vert.co.x - x0) / (x1 - x0), (l.vert.co.y - y0) / (y1 - y0))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    me = bpy.data.meshes.new("cutout")
    bm.to_mesh(me)
    o = bpy.data.objects.new("cutout", me)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = center, (0, 0, turn)
    keep(o, m)
    if top:
        o.data.materials.append(top)
    return o


def light(kind, where, energy, color, size, aim=None, wide=2.25):
    d = bpy.data.lights.new("light", kind)
    d.energy, d.color = energy, color
    if kind == "AREA":
        d.size = size
    else:
        d.shadow_soft_size = size
    if kind == "SPOT":
        d.spot_size, d.spot_blend = wide, 0.75
    o = bpy.data.objects.new("light", d)
    scene.collection.objects.link(o)
    o.location = where
    if aim is not None:
        o.rotation_euler = (Vector(aim) - Vector(where)).to_track_quat("-Z", "Y").to_euler()


def sky(color, strength):
    world = scene.world = bpy.data.worlds.new(ID)
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (*color, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = strength


# ---------- 戦場ごとの中身 ----------
# LAMP（主な光の場所）、field()（兵士が隠れる・よける物）、around()（戦場の外の物）、surface()（机の面の材質と、絵の貼り方）、lights()（光）を決める
JPEG = 3  # 絵の圧縮の強さ（大きいほど小さく粗い）。戦場ごとに変えられる
PROPS = 4096  # 物の絵の一辺
MARGIN = 6  # 面のまわりに色を伸ばす幅。明るい物は、広くしないと継ぎ目に黒い線がにじむ
GAP = 0.0015  # 面どうしの間隔（絵の一辺を1とした長さ）
where_ = os.path.join(HERE, "desks", f"{ID}.py")
with open(where_) as f:
    exec(compile(f.read(), where_, "exec"))

field()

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
print("FIELD", ID, "play", play, "things", len(ids))
if GRID:
    sys.stdout.flush()
    os._exit(0)

around()
props = [o for o in scene.objects if o.type == "MESH"]

# ---------- 机と部屋 ----------
board, laid = surface()


def slab(x0, y0, x1, y1):
    o = sheet(((x0 + x1) / 2, (y0 + y1) / 2, 0), x1 - x0, y1 - y0, board, 0, 0, 1, 1)
    for l in o.data.loops:
        v = o.data.vertices[l.vertex_index].co
        o.data.uv_layers["UVMap"].data[l.index].uv = laid(v.x + o.location.x, v.y + o.location.y)
    return o


a0, b0, a1, b1 = INNER
inner = slab(*INNER)
outer = [slab(EDGE[0], EDGE[1], EDGE[2], b0), slab(EDGE[0], b1, EDGE[2], EDGE[3]), slab(EDGE[0], b0, a0, b1), slab(a1, b0, EDGE[2], b1)]
rim = box(((EDGE[0] + EDGE[2]) / 2, (EDGE[1] + EDGE[3]) / 2, -0.041), (EDGE[2] - EDGE[0] + 0.02, EDGE[3] - EDGE[1] + 0.02, 0.08), board, 0, 0.02)
props += outer + [rim]
lights()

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
        bpy.ops.uv.pack_islands(margin=GAP, rotate=True, scale=True)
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
    b.margin, b.use_pass_direct, b.use_pass_indirect, b.use_pass_diffuse, b.use_pass_glossy, b.use_pass_transmission, b.use_pass_emit = MARGIN, True, True, True, False, False, True
    bpy.ops.object.bake(type="COMBINED")
    # 明るい所をつぶさないよう、0〜RANGE の明るさを 1/2.4 乗して8ビットに入れる。public/table.js が元に戻す
    px = np.empty(size * size * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = (np.clip(px, 0, RANGE) / RANGE) ** (1 / 2.4)
    px[3::4] = 1
    flat = bpy.data.images.new(name + "8", size, size)
    flat.colorspace_settings.name = "Non-Color"
    flat.pixels.foreach_set(px)
    flat.filepath_raw, flat.file_format = os.path.join(tempfile.gettempdir(), f"kijo-{ID}-{name}.png"), "PNG"
    flat.save()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", flat.filepath_raw, "-q:v", str(JPEG), os.path.join(OUT, name + ".jpg")], check=True)
    print("BAKED", name, size)


# 光は全部の物を置いたまま計算する。机の絵には物の影が、物の絵には机の照り返しが入る
table, inner = join(props), join([inner])
bake(inner, 2048 if DRAFT else 3072, "desk", False)
bake(table, 2048 if DRAFT else PROPS, "props", True)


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
