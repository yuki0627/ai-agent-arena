# 朝の食卓。横の窓から朝日が入る、布を掛けた食卓。tools/desk3d.py が読み込む
# 地形: 真ん中は皿・パン・オレンジの低い物ばかりで、よく見通せる。左右には背の高い箱とびんが並び、その外側を回り込める
LAMP = Vector((-2.55, 2.55, 2.35))  # 朝日の場所（左の奥の窓）
MARGIN, GAP, JPEG = 24, 0.003, 5


def ring(r, wave, n, steps=40, seed=0.0):
    """少し波打つ輪"""
    return [((r + wave * math.sin(i / steps * math.tau * n + seed) + wave * 0.6 * math.sin(i / steps * math.tau * (n + 2) + seed * 2)) * math.cos(i / steps * math.tau), (r + wave * math.sin(i / steps * math.tau * n + seed)) * math.sin(i / steps * math.tau)) for i in range(steps)]


def plate(x, y, r, m, trim):
    lathe((x, y, 0), [(0, 0.008), (r * 0.55, 0.007), (r * 0.62, 0.010), (r * 0.96, 0.024), (r, 0.027), (r * 0.985, 0.030), (r * 0.64, 0.017), (r * 0.56, 0.014), (0, 0.014)], m, 56)
    lathe((x, y, 0), [(r * 0.90, 0.0268), (r * 0.90, 0.0274), (r * 0.955, 0.0294), (r * 0.955, 0.0288)], trim, 56)


def bread(where, size, crumb, crust, turn, lean=(0.0, 0.0)):
    """山形の食パン1枚。lean は横と縦の傾き"""
    k = size / 0.17
    shape = [(-0.070, -0.080), (0.070, -0.080), (0.078, -0.072), (0.078, 0.030), (0.086, 0.045), (0.086, 0.064), (0.070, 0.082), (0.035, 0.088), (0.0, 0.082), (-0.035, 0.088), (-0.070, 0.082), (-0.086, 0.064), (-0.086, 0.045), (-0.078, 0.030), (-0.078, -0.072)]
    o = cutout((0, 0, 0), [(x * k, y * k) for x, y in shape], 0.031, crust, 0, 0.005)
    face = cutout((0, 0, 0), [(x * k * 0.90, y * k * 0.90) for x, y in shape], 0.0322, crumb, 0, 0.0015)
    for p in (o, face):
        p.matrix_world = Matrix.Translation(where) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(lean[0], 4, "X") @ Matrix.Rotation(lean[1], 4, "Y")


def upright(center, w, h, m, turn, face):
    """箱の横の面に、絵を1枚貼る。face は面の向き（上から見た角度）、turn は絵を回す角度"""
    o = sheet((0, 0, 0), w, h, m, 0, 0, 1, 1)
    o.matrix_world = Matrix.Translation(center) @ Matrix.Rotation(face, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Rotation(turn, 4, "Z")


def cutlery(x, y, turn, m, kind):
    at = Matrix.Translation((x, y, 0.004)) @ Matrix.Rotation(turn, 4, "Z")
    if kind == "spoon":
        tube([(0, -0.17, 0.003), (0, -0.05, 0.004), (0, 0.07, 0.006)], 0.0042, m, 9).matrix_world = at
        o = lathe((0, 0, 0), [(0, -0.004), (0.5, -0.002), (0.85, 0.002), (1, 0.006), (0.94, 0.007), (0.6, 0.002), (0, 0.0)], m, 28)
        o.matrix_world = at @ Matrix.Translation((0, 0.115, 0.004)) @ Matrix.Diagonal((0.031, 0.050, 1, 1))
        return
    shape = [(-0.005, -0.17), (0.005, -0.17), (0.0035, 0.03), (0.020, 0.065), (0.022, 0.16), (0.015, 0.16), (0.0135, 0.10), (0.0085, 0.10), (0.0075, 0.16), (0.0005, 0.16), (-0.0005, 0.10), (-0.0055, 0.10), (-0.0065, 0.16), (-0.0135, 0.16), (-0.015, 0.10), (-0.020, 0.10), (-0.0215, 0.16), (-0.028, 0.16), (-0.024, 0.065), (-0.0035, 0.03)]
    cutout((0, 0, 0), shape, 0.005, m, 0, 0.001).matrix_world = at


# ---------- 戦場になる物 ----------
def field():
    global white, trim, crumb, crust, silver, rind, cloth_blue
    white, trim = material("china", (0.88, 0.88, 0.86), 0.2, 0.75), material("trim", (0.10, 0.36, 0.52), 0.25, 0.7)
    crumb = material("crumb", (0.90, 0.68, 0.36), 0.9, 0, None, 0, 0.6, 130, ((0.60, 0.28, 0.08), 45, 0.36, 0.74))
    crust = material("crust", (0.38, 0.14, 0.035), 0.85, 0.05, None, 0, 0.4, 60)
    silver = material("silver", (0.50, 0.52, 0.54), 0.25, 1.0)
    rind = material("rind", (0.92, 0.30, 0.015), 0.5, 0.45, None, 0, 0.35, 220)

    # 左の壁: 横に倒したシリアルの箱
    turn = 0.10
    at = Matrix.Translation((-0.36, 1.13, 0)) @ Matrix.Rotation(turn, 4, "Z")
    card = material("cereal", (0.93, 0.62, 0.02), 0.55, 0.2)
    box((-0.36, 1.13, 0.135), (0.115, 0.42, 0.27), card, turn, 0.004)
    art = material("cerealart", (1, 1, 1), 0.5, 0.25, "cereal.jpg")
    upright(at @ Vector((0.0580, 0, 0.135)), 0.262, 0.412, art, math.pi / 2, turn + math.pi / 2)
    upright(at @ Vector((-0.0580, 0, 0.135)), 0.262, 0.412, art, math.pi / 2, turn - math.pi / 2)
    flake = material("flake", (0.86, 0.46, 0.08), 0.8, 0.05, None, 0, 0.8, 90)

    # 右の壁: 牛乳パックと、いちごのジャム
    turn = -0.16
    at = Matrix.Translation((0.375, 1.27, 0)) @ Matrix.Rotation(turn, 4, "Z")
    pack, print_ = material("pack", (0.90, 0.91, 0.91), 0.5, 0.25), material("milkart", (1, 1, 1), 0.45, 0.3, "milk.jpg")
    w, tall = 0.135, 0.235
    box((0.375, 1.27, tall / 2), (w, w, tall), pack, turn, 0.003)
    for i in range(4):
        a = turn + i * math.pi / 2
        o = sheet((0, 0, 0), w * 0.985, tall * 0.98, print_, 0, 0, 1, 1)
        for l in o.data.uv_layers["UVMap"].data:
            l.uv = (l.uv.x * 0.6 + 0.2, l.uv.y)
        o.matrix_world = at @ Matrix.Rotation(i * math.pi / 2, 4, "Z") @ Matrix.Translation((0, -w / 2 - 0.0006, tall / 2)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    cap = material("milkcap", (0.03, 0.24, 0.66), 0.35, 0.6)
    roof = bpy.data.meshes.new("roof")  # 三角の屋根と、上のとじしろ
    k, up = w / 2 - 0.002, 0.052
    roof.from_pydata([(-k, -k, 0), (k, -k, 0), (k, k, 0), (-k, k, 0), (-k, 0, up), (k, 0, up), (-k * 0.45, 0, up * 0.75), (k * 0.45, 0, up * 0.75)], [], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 7), (1, 7, 5), (7, 2, 5), (3, 0, 6), (0, 4, 6), (6, 4, 3)])
    roof.uv_layers.new(name="UVMap")
    o = bpy.data.objects.new("roof", roof)
    scene.collection.objects.link(o)
    keep(o, pack, False).matrix_world = at @ Matrix.Translation((0, 0, tall - 0.001))
    box(at @ Vector((0, 0, tall + up + 0.011)), (w - 0.004, 0.006, 0.026), cap, turn, 0.001)

    jar = [(0, 0), (0.054, 0), (0.060, 0.006), (0.061, 0.02), (0.061, 0.096), (0.055, 0.108), (0.050, 0.112), (0, 0.112)]
    lathe((0.375, 0.985, 0), jar, material("jamglass", (0.40, 0.012, 0.012), 0.08, 1.0), 48)
    label = lathe((0.375, 0.985, 0.022), [(0.0616, 0), (0.0620, 0.001), (0.0620, 0.064), (0.0616, 0.065)], material("jamlabel", (1, 1, 1), 0.75, 0.05, "jam.jpg"), 48)
    for l in label.data.uv_layers["UVMap"].data:  # びんを1周するあいだに、絵を3回くり返す
        l.uv = (l.uv.x * 3, l.uv.y * 0.5 + 0.12)
    lathe((0.375, 0.985, 0.110), [(0, 0), (0.056, 0), (0.0575, 0.003), (0.0575, 0.020), (0.054, 0.024), (0, 0.024)], material("jamlid", (0.90, 0.88, 0.80), 0.35, 0.6), 40)

    # 真ん中: 目玉焼きの皿。またいで歩ける
    plate(0.015, 1.13, 0.185, white, trim)
    eggwhite, yolk = material("eggwhite", (0.93, 0.92, 0.86), 0.35, 0.6), material("yolk", (0.95, 0.42, 0.01), 0.2, 0.9)
    for x, y, s in ((-0.045, 1.155, 0.4), (0.072, 1.10, 2.1)):
        cutout((x, y, 0.013), ring(0.060, 0.007, 4, 36, s), 0.007, eggwhite, 0, 0.003)
        lathe((x, y, 0.018), [(0.027, 0), (0.0255, 0.006), (0.019, 0.011), (0.010, 0.0135), (0, 0.014)], yolk, 28)
    leaf = material("parsley", (0.07, 0.30, 0.04), 0.7, 0.1)
    for i in range(7):
        a = i * 0.9
        cutout((-0.02 + math.cos(a) * 0.014, 1.05 + math.sin(a) * 0.014, 0.013 + (i % 3) * 0.003), ring(0.013, 0.004, 5, 14, i), 0.004, leaf, a, 0.001)

    # 青の側の低い物: トーストの皿
    plate(-0.115, 0.775, 0.150, white, trim)
    bread((-0.135, 0.765, 0.016), 0.19, crumb, crust, 0.35)
    bread((-0.095, 0.790, 0.047), 0.19, crumb, crust, -0.12, (0.05, -0.06))
    butter = material("butter", (0.96, 0.76, 0.26), 0.45, 0.4)
    # 橙の側の低い物: パンを切る板。上は平らで、旗を立てる
    ash = material("ash", (0.62, 0.36, 0.16), 0.6, 0.2, grain((0.87, 0.70, 0.49), (0.76, 0.56, 0.35)))
    ash.node_tree.nodes["Mix"].inputs["B"].default_value = (1, 1, 1, 1)
    a = -0.14
    box((0.085, 1.475, 0.032), (0.42, 0.27, 0.064), ash, a, 0.012)
    # 半分に切ったオレンジと、丸ごとのオレンジ
    pulp = material("pulp", (1, 1, 1), 0.4, 0.5, citrus())
    for x, y, s in ((0.205, 0.785, 0.3), (-0.215, 1.50, 1.1)):
        lathe((x, y, 0), [(0, 0), (0.030, 0.002), (0.055, 0.016), (0.070, 0.040), (0.0735, 0.066), (0.0715, 0.069), (0, 0.069)], rind, 40)
        o = cutout((x, y, 0.069), [(0.0715 * math.cos(i / 40 * math.tau), 0.0715 * math.sin(i / 40 * math.tau)) for i in range(40)], 0.0008, pulp, s, 0)
    # 角砂糖とバター。手前と奥の小さな陰
    sugar = material("sugar", (0.95, 0.94, 0.91), 0.9, 0, None, 0, 0.4, 300)
    for x, y, z, t in ((0.030, 0.640, 0, 0.2), (0.072, 0.655, 0, 0.9), (0.052, 0.648, 0.034, 0.5)):
        box((x, y, z + 0.0170), (0.036, 0.036, 0.034), sugar, t, 0.003)
    box((-0.30, 0.655, 0.005), (0.19, 0.11, 0.010), white, 0.25, 0.004)
    box((-0.30, 0.655, 0.038), (0.135, 0.066, 0.058), butter, 0.25, 0.005)
    for x, y, z, t in ((0.235, 1.665, 0, 0.1), (0.275, 1.650, 0, 0.8), (-0.02, 1.665, 0, 0.4), (-0.062, 1.672, 0, 1.2), (-0.04, 1.668, 0.034, 0.7), (0.255, 1.660, 0.034, 0.5)):
        box((x, y, z + 0.0170), (0.036, 0.036, 0.034), sugar, t, 0.003)
    cutlery(0.30, 0.600, -0.45, silver, "spoon")
    # こぼれたシリアル。小さく薄いので、踏んで歩ける
    rnd = random.Random(3)
    for i in range(46):
        x, y = rnd.uniform(-0.62, 0.45), rnd.uniform(0.45, 1.80)
        if i < 24:
            r, a = rnd.random() ** 0.6 * 0.17, rnd.uniform(0, math.tau)
            x, y = -0.31 + math.cos(a) * r, 0.83 + math.sin(a) * r * 0.7
        cutout((x, y, 0.001), ring(rnd.uniform(0.010, 0.016), 0.003, 3, 12, rnd.random() * 6), 0.006, flake, rnd.random() * 6, 0.002)


def grain(light_, dark_):
    """板の木目"""
    def paint(u, v):
        w = np.sin(v * 38 + np.sin(u * 4 + v * 11) * 1.3 + np.sin(v * 17 + u) * 2.6) * 0.5 + 0.5
        fine = np.sin(v * 380 + np.sin(u * 7) * 3) * 0.5 + 0.5
        k = (w * 0.75 + fine * 0.25)[..., None] ** 1.3
        return np.array(light_) * (1 - k) + np.array(dark_) * k
    return pattern("grain", 512, 512, paint)


def citrus():
    """オレンジの切り口"""
    def paint(u, v):
        x, y = u * 2 - 1, v * 2 - 1
        r, a = np.hypot(x, y), np.arctan2(y, x)
        wedge = np.abs(((a / math.tau * 10) % 1) - 0.5) * 2  # 房の境目で 1
        skin = np.clip((wedge * r - (r - 0.075)) / 0.035, 0, 1)
        skin = np.maximum(skin, np.clip((r - 0.84) / 0.03, 0, 1))
        juice = 0.95 + 0.05 * np.sin(a * 90 + np.sin(r * 14) * 2) * np.clip(r * 1.5, 0, 1)
        flesh = np.stack([0.99 * juice, 0.60 * juice, 0.12 * juice], -1)
        out = flesh * (1 - skin[..., None]) + np.array((0.99, 0.90, 0.68)) * skin[..., None]
        edge = np.clip((r - 0.93) / 0.03, 0, 1)[..., None]
        return out * (1 - edge) + np.array((0.96, 0.55, 0.10)) * edge
    return pattern("citrus", 512, 512, paint)


# ---------- 戦場の外の物 ----------
def around():
    glass = material("vase", (0.42, 0.68, 0.70), 0.1, 1.0)
    stem, petals, heart = material("stem", (0.10, 0.34, 0.06), 0.6, 0.1), [material("petal", (0.95, 0.93, 0.88), 0.7), material("petaly", (0.96, 0.68, 0.05), 0.7)], material("heart", (0.85, 0.42, 0.02), 0.9)
    vx, vy = -1.16, 1.86  # 花びん
    lathe((vx, vy, 0), [(0, 0), (0.085, 0), (0.105, 0.03), (0.112, 0.10), (0.085, 0.20), (0.058, 0.27), (0.066, 0.31), (0.060, 0.31), (0.052, 0.27), (0, 0.24)], glass, 44)
    rnd = random.Random(5)
    for i in range(9):
        a, lean, tall = i * 2.4, 0.10 + 0.17 * ((i * 7) % 9) / 8, 0.52 + rnd.random() * 0.22
        tip = Vector((vx + math.cos(a) * lean, vy + math.sin(a) * lean, tall))
        tube([(vx + math.cos(a) * 0.02, vy + math.sin(a) * 0.02, 0.22), (vx + math.cos(a) * lean * 0.5, vy + math.sin(a) * lean * 0.5, tall * 0.68), tip], 0.0055, stem, 8)
        face = Matrix.Translation(tip) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(0.35 + lean * 2.5, 4, "Y")
        for j in range(9):
            o = cutout((0, 0, 0), [(0.012, -0.008), (0.045, -0.017), (0.070, -0.010), (0.074, 0.0), (0.070, 0.010), (0.045, 0.017), (0.012, 0.008)], 0.003, petals[i % 2], 0, 0)
            o.matrix_world = face @ Matrix.Rotation(j / 9 * math.tau, 4, "Z") @ Matrix.Rotation(-0.22, 4, "Y")
        lathe((0, 0, 0), [(0.021, 0), (0.018, 0.008), (0, 0.013)], heart, 16).matrix_world = face
        if i % 2:
            o = sheet((0, 0, 0), 0.15, 0.05, stem, 0, 0, 6, 2)
            for v in o.data.vertices:
                k = v.co.x / 0.15 + 0.5
                v.co = Vector((k * 0.15, v.co.y * math.sin(min(1, k + 0.08) * math.pi), 0.05 * k - 0.07 * k * k))
            o.matrix_world = Matrix.Translation((vx + math.cos(a) * lean * 0.4, vy + math.sin(a) * lean * 0.4, tall * 0.6)) @ Matrix.Rotation(a + 0.8, 4, "Z") @ Matrix.Rotation(-0.4, 4, "Y")

    # マグ、オレンジの鉢、シリアルの鉢、クロワッサンの皿
    mint = material("mug", (0.24, 0.58, 0.50), 0.25, 0.8)
    lathe((0.72, 2.16, 0), [(0, 0), (0.070, 0), (0.082, 0.008), (0.086, 0.03), (0.086, 0.19), (0.083, 0.197), (0.078, 0.19), (0.077, 0.04), (0, 0.03)], mint, 48)
    lathe((0.72, 2.16, 0.165), [(0.0785, 0), (0.05, 0.0004), (0, 0.0006)], material("latte", (0.52, 0.30, 0.14), 0.4, 0.5), 32)
    tube([(0.80, 2.16, 0.155), (0.85, 2.16, 0.152), (0.875, 2.16, 0.10), (0.845, 2.16, 0.048), (0.80, 2.16, 0.04)], 0.0125, mint)
    lathe((-0.12, 2.36, 0), [(0, 0), (0.10, 0), (0.11, 0.015), (0.20, 0.09), (0.235, 0.15), (0.228, 0.152), (0.19, 0.10), (0.10, 0.03), (0, 0.025)], trim, 56)
    for x, y, z in ((-0.20, 2.32, 0.115), (-0.05, 2.30, 0.115), (-0.12, 2.44, 0.12), (-0.12, 2.35, 0.215)):
        lathe((x, y, z), [(0.078 * math.sin(k / 14 * math.pi), -0.076 * math.cos(k / 14 * math.pi)) for k in range(14)] + [(0.004, 0.074), (0, 0.072)], rind, 32)
    lathe((-1.12, 1.02, 0), [(0, 0), (0.09, 0), (0.10, 0.012), (0.17, 0.07), (0.195, 0.125), (0.188, 0.127), (0.16, 0.075), (0, 0.06)], white, 52)
    lathe((-1.12, 1.02, 0.088), [(0.172, 0), (0.1, 0.0004), (0, 0.0006)], material("milk", (0.93, 0.93, 0.90), 0.3, 0.6), 40)
    flake = bpy.data.materials["flake"]
    for i in range(60):
        r, a = rnd.random() ** 0.5 * 0.145, rnd.uniform(0, math.tau)
        o = cutout((-1.12 + math.cos(a) * r, 1.02 + math.sin(a) * r, 0.088 + rnd.random() * 0.010), ring(rnd.uniform(0.013, 0.019), 0.004, 3, 10, i), 0.006, flake, i, 0.002)
        o.rotation_euler = (rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), i)
    cutlery(-0.86, 1.00, 0.25, silver, "spoon")
    plate(1.15, 1.80, 0.23, white, trim)
    baked = material("croissant", (0.72, 0.33, 0.07), 0.55, 0.25, None, 0, 0.3, 40, ((0.42, 0.14, 0.02), 60, 0.40, 0.66))
    for x, y, t in ((1.10, 1.84, 0.4), (1.21, 1.75, 2.2)):
        for j in range(7):
            u = j / 6 * 2 - 1
            r = 0.052 * (1 - abs(u) ** 1.7 * 0.72)
            o = lathe((0, 0, 0), [(0, -0.022), (r * 0.8, -0.018), (r, 0.0), (r * 0.86, 0.016), (0, 0.021)], baked, 20)
            a = u * 1.15
            o.matrix_world = Matrix.Translation((x, y, 0.016 + r * 0.8)) @ Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((math.sin(a) * 0.095, math.cos(a) * 0.075 - 0.06, 0)) @ Matrix.Rotation(-a, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Y")
    # 右の手前: ナプキンの上のナイフとフォーク
    napkin = material("napkin", (0.90, 0.52, 0.42), 0.95, 0, stripes())
    napkin.node_tree.nodes["Mix"].inputs["B"].default_value = (1, 1, 1, 1)
    box((0.93, 0.74, 0.006), (0.26, 0.40, 0.010), napkin, -0.10, 0.004, napkin)
    cutlery(0.90, 0.75, -0.10, silver, "fork")
    cutout((0.98, 0.74, 0.012), [(-0.006, -0.17), (0.007, -0.17), (0.007, 0.0), (0.012, 0.03), (0.012, 0.15), (0.004, 0.172), (-0.006, 0.172)], 0.005, silver, -0.10, 0.0015)
    # 窓の桟。机には映らず、光の帯だけを落とす
    frame = material("frame", (0.8, 0.8, 0.78), 0.7)
    globals()["shades"] = []
    way = (Vector((0.05, 1.05, 0)) - LAMP).normalized()
    right = way.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(way)
    middle = LAMP + way * 1.35
    for off, w, h in ((right * -0.50, 0.05, 3.0), (right * 0.62, 0.05, 3.0), (up * 0.52, 3.0, 0.05), (up * -0.50, 3.0, 0.05)):
        o = box((0, 0, 0), (w, h, 0.02), frame, 0, 0)
        o.matrix_world = Matrix.Translation(middle + off) @ Matrix((right, up, -way)).transposed().to_4x4()
        shades.append(o)


def stripes():
    def paint(u, v):
        k = ((np.abs((u * 9) % 1 - 0.5) < 0.17) * 1.0)[..., None]
        weave = (0.97 + 0.03 * np.sin(u * 900) * np.sin(v * 1300))[..., None]
        return (np.array((0.97, 0.94, 0.88)) * (1 - k) + np.array((0.93, 0.55, 0.47)) * k) * weave
    return pattern("stripes", 512, 512, paint)


# 布の食卓。生成りの地に、淡い若草色の格子
def surface():
    def paint(u, v):
        def band(t):
            return 1 / (1 + np.exp((np.abs((t * 4) % 1 - 0.5) - 0.25) * 160))
        x, y = band(u), band(v)
        k = (x + y) / 2
        rng = np.random.default_rng(2)
        weave = 0.965 + 0.025 * np.sin(u * math.tau * 256) * np.sin(v * math.tau * 256) + rng.random(u.shape) * 0.02
        base, tint = np.array((0.965, 0.945, 0.885)), np.array((0.64, 0.81, 0.62))
        return (base * (1 - k[..., None]) + tint * k[..., None]) * weave[..., None]
    m = material("wood", (0.92, 0.92, 0.92), 0.95, 0.0, pattern("gingham", 2048, 2048, paint), 0, 0.12, 26)
    return m, lambda x, y: (x / 0.72 + 0.5, y / 0.72)


def lights():
    for o in shades:  # 桟は影だけに使い、書き出さない
        props.remove(o)
    aim = (0.05, 1.05, 0)
    light("SPOT", LAMP, 330, (1.0, 0.89, 0.71), 0.05, aim, 1.5)
    light("AREA", (-2.4, 1.2, 2.4), 24, (0.72, 0.86, 1.0), 2.2, (0, 1, 0))  # 窓の空の明かり
    light("AREA", (2.4, 0.2, 2.6), 11, (1.0, 0.95, 0.86), 2.6, (0, 1, 0))  # 部屋の壁の照り返し
    sky((0.74, 0.84, 1.0), 0.18)
