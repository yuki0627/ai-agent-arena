# 工作台。作業灯の下の、傷のある合板の作業台。tools/desk3d.py が読み込む
# 地形: 工具箱と積んだ角材にはさまれた、狭い通路が真ん中を通る。左右の外側に、低い物の間を抜ける回り道がある
LAMP = Vector((0.30, 1.80, 1.34))  # 作業灯の電球（奥の真上）
MARGIN, GAP = 24, 0.003


def lying(o, x, y, z, turn):
    """立てて作った棒を、横に倒して置く"""
    o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    return o


def can(x, y, r, h, wall, lid, paint=None, bail=0.6):
    """ペンキ缶。paint を渡すと、ふたを開けて中のペンキを見せる"""
    lathe((x, y, 0), [(0, 0), (r * 0.97, 0), (r * 1.02, 0.004), (r * 0.985, 0.010), (r * 0.985, h - 0.012), (r * 1.03, h - 0.006), (r * 1.02, h), (r * 0.86, h), (r * 0.84, h - 0.008), (r * 0.84, h - 0.03 if paint else h - 0.006), (0, h - 0.03 if paint else h - 0.006)], lid, 48)
    lathe((x, y, 0), [(r * 0.990, 0.016), (r * 0.994, 0.017), (r * 0.994, h - 0.020), (r * 0.990, h - 0.019)], wall, 48)
    if paint:
        lathe((x, y, h - 0.026), [(r * 0.84, 0), (r * 0.4, 0.0005), (0, 0.0006)], paint, 36)
    a = bail  # 取っ手の針金は、横へ倒してある
    c, s = math.cos(a), math.sin(a)
    pts = [(-r * 1.03, 0, h * 0.80), (-r * 0.75, -r * 0.82, h * 0.52), (0, -r * 1.16, h * 0.36), (r * 0.75, -r * 0.82, h * 0.52), (r * 1.03, 0, h * 0.80)]
    tube([(x + px * c - py * s, y + px * s + py * c, z) for px, py, z in pts], 0.0028, steel, 6)


def screw(x, y, turn, long=0.05):
    lying(lathe((0, 0, 0), [(0, 0), (0.0022, 0.004), (0.0034, long * 0.3), (0.0034, long * 0.92), (0.0085, long), (0, long)], brass, 10), x, y, 0.0060, turn)


def driver(x, y, turn, m, z=0.0):
    lying(lathe((0, 0, 0), [(0, 0), (0.016, 0.004), (0.021, 0.02), (0.021, 0.10), (0.014, 0.125), (0.016, 0.135), (0, 0.137)], m, 16), x, y, 0.021 + z, turn)
    lying(lathe((0, 0, 0), [(0, 0.13), (0.0058, 0.13), (0.0058, 0.30), (0.003, 0.315), (0, 0.315)], steel, 10), x, y, 0.021 + z, turn)


# ---------- 戦場になる物 ----------
def field():
    global steel, brass, red, pine, oak, chrome, rubber
    steel, brass = material("steel", (0.40, 0.42, 0.44), 0.3, 0.9), material("brass", (0.62, 0.42, 0.14), 0.3, 0.8)
    chrome, rubber = material("chrome", (0.55, 0.57, 0.60), 0.2, 1.0), material("rubber", (0.025, 0.026, 0.030), 0.7, 0.2)
    red = material("toolred", (0.62, 0.035, 0.02), 0.35, 0.65)
    pine = material("pine", (1, 1, 1), 0.7, 0.1, timber((0.90, 0.72, 0.47), (0.78, 0.55, 0.30), 1))
    oak = material("oak", (1, 1, 1), 0.65, 0.15, timber((0.66, 0.44, 0.25), (0.50, 0.30, 0.15), 4))

    # 左の壁: 工具箱
    x, y, a = -0.215, 1.13, 0.05
    at = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(a, 4, "Z")
    box((x, y, 0.060), (0.185, 0.50, 0.120), red, a, 0.008)
    box((x, y, 0.143), (0.193, 0.508, 0.042), red, a, 0.012)
    box((x, y, 0.121), (0.189, 0.504, 0.004), rubber, a, 0)
    tube([at @ Vector(p) for p in ((0, -0.105, 0.160), (0, -0.095, 0.192), (0, 0.0, 0.200), (0, 0.095, 0.192), (0, 0.105, 0.160))], 0.0085, rubber)
    for t in (-0.13, 0.13):  # 留め金
        for side in (1, -1):
            box(at @ Vector((side * 0.0975, t, 0.118)), (0.006, 0.042, 0.040), chrome, a, 0.002)
    for t in (-0.246, 0.246):
        for side in (-0.080, 0.080):
            box(at @ Vector((side, t, 0.060)), (0.030, 0.014, 0.112), steel, a, 0.003)

    # 右の壁: 積んだ角材
    rnd = random.Random(4)
    for i, (dx, z, long, t) in enumerate(((-0.044, 0.0, 0.53, 0.0), (0.044, 0.0, 0.50, 0.01), (-0.040, 0.045, 0.47, -0.02), (0.046, 0.045, 0.52, 0.015), (0.004, 0.090, 0.44, 0.05))):
        o = box((0.222 + dx, 1.15 + rnd.uniform(-0.012, 0.012), z + 0.0222), (0.084, long, 0.044), pine if i % 3 else oak, -0.04 + t, 0.003)
        along(o, i * 0.37)

    # 通路の入口と出口の低い物: 角材の切れ端と、厚い板（上は平らで、旗を立てる）
    along(box((0.020, 0.705, 0.032), (0.27, 0.090, 0.064), pine, 0.12, 0.003), 0.2)
    along(box((-0.225, 0.655, 0.030), (0.110, 0.070, 0.060), oak, -0.5, 0.003), 0.8)
    along(box((0.275, 0.720, 0.030), (0.120, 0.070, 0.060), oak, 0.35, 0.003), 0.45)
    plank = box((0.030, 1.550, 0.033), (0.40, 0.25, 0.066), oak, 0.07, 0.004)
    along(plank, 0.5)

    # 左の回り道: 巻き尺と、小さなペンキ缶
    tape = material("tape", (0.93, 0.62, 0.02), 0.4, 0.5)
    box((-0.415, 0.800, 0.043), (0.105, 0.062, 0.086), tape, 0.5, 0.016)
    q = Matrix.Translation((-0.415, 0.800, 0)) @ Matrix.Rotation(0.5, 4, "Z")
    for side in (1, -1):
        o = lathe((0, 0, 0), [(0, 0.0325), (0.030, 0.0325), (0.031, 0.030), (0.031, 0.0), (0, 0.0)], rubber, 28)
        o.matrix_world = q @ Matrix.Translation((0, 0, 0.044)) @ Matrix.Rotation(side * math.pi / 2, 4, "X")
    box(q @ Vector((0.10, 0.012, 0.0055)), (0.11, 0.020, 0.003), tape, 0.5, 0)
    box(q @ Vector((0.156, 0.012, 0.0065)), (0.004, 0.024, 0.012), steel, 0.5, 0.001)
    can(-0.470, 1.385, 0.058, 0.125, material("canblue", (0.03, 0.30, 0.55), 0.45, 0.4), steel)

    # 右の回り道: ペンキ缶と、積み木
    can(0.430, 0.900, 0.060, 0.130, material("cangreen", (0.16, 0.46, 0.20), 0.45, 0.4), steel, None, 2.2)
    along(box((0.475, 1.375, 0.041), (0.082, 0.082, 0.082), pine, 0.35, 0.004), 0.7)
    along(box((0.400, 1.475, 0.029), (0.120, 0.058, 0.058), oak, -0.5, 0.004), 0.1)

    # またいで歩ける物: カッターマット、レンチ、ねじ、鉛筆
    mat = material("mat", (1, 1, 1), 0.75, 0.1, cutting())
    sheet((0.02, 0.62, 0.0040), 0.66, 0.46, mat, -0.05, 0, 1, 1)
    cutout((0.02, 0.62, 0), [(-0.332, -0.232), (0.332, -0.232), (0.332, 0.232), (-0.332, 0.232)], 0.0036, material("matedge", (0.02, 0.17, 0.12), 0.8, 0.05), -0.05, 0.001)
    wrench(0.005, 1.17, 1.35)
    for x, y, t in ((-0.03, 0.99, 0.4), (0.05, 1.33, 2.2), (0.04, 0.93, 1.5), (-0.36, 1.60, 0.9), (0.33, 0.70, 2.9), (-0.44, 1.10, 1.9), (0.40, 1.14, 0.2), (-0.17, 0.62, 5.0), (0.44, 1.65, 4.0)):
        screw(x, y, t)
    for profile, m in (([(0, 0), (0.0025, 0.007)], rubber), ([(0.0025, 0.007), (0.0085, 0.026)], pine), ([(0.0085, 0.026), (0.0085, 0.24), (0, 0.24)], material("pencil", (0.80, 0.13, 0.03), 0.45, 0.4))):
        lying(lathe((0, 0, 0), profile, m, 12), 0.20, 0.50, 0.0122, 1.1)


def along(o, shift):
    """角材の木目を、長い方の向きにそろえる。shift で、材ごとに違う所の木目を使う"""
    size = o.dimensions
    flip = size.y > size.x
    for p in o.data.polygons:
        for i in p.loop_indices:
            v = o.data.vertices[o.data.loops[i].vertex_index].co
            a, b = (v.y, v.x) if flip else (v.x, v.y)
            if abs(p.normal.z) < 0.6:
                b = v.z + 0.31
            o.data.uv_layers["UVMap"].data[i].uv = (a * 1.1 + shift, b * 1.9 + shift * 1.7)


def wrench(x, y, turn):
    """両口のレンチ"""
    def jaw(cx, r, a, flip):
        pts = [(0.55, 0.42), (0.95, 0.40), (0.80, 0.80), (0.20, 1.0), (-0.55, 0.85), (-0.95, 0.42)]
        ends = pts + [(p, -q) for p, q in pts[::-1]]
        ends = [(-0.05, 0.40)] + ends + [(-0.05, -0.40)]
        c, s = math.cos(a), math.sin(a)
        return [(cx + flip * (px * c - py * s) * r, flip * (px * s + py * c) * r) for px, py in ends]
    cutout((x, y, 0.002), jaw(0.125, 0.032, 0.26, 1), 0.012, chrome, turn, 0.002)
    cutout((x, y, 0.002), jaw(-0.125, 0.027, 0.26, -1), 0.012, chrome, turn, 0.002)
    cutout((x, y, 0.003), [(-0.105, -0.010), (0.100, -0.012), (0.100, 0.012), (-0.105, 0.010)], 0.009, chrome, turn, 0.003)


def timber(light_, dark_, seed):
    def paint(u, v):
        x, y = u * math.tau, v * math.tau  # どの向きにも、継ぎ目なくくり返す
        w = np.sin(y * 5 + np.sin(x + seed) * 1.0 + np.sin(y * 2 + x + seed) * 1.8) * 0.5 + 0.5
        fine = np.sin(y * 67 + np.sin(x * 2 + seed) * 3 + np.sin(y * 8) * 4) * 0.5 + 0.5
        k = np.clip(w ** 2 * 0.75 + fine * 0.30, 0, 1)
        for a, b in ((0.22, 0.31), (0.74, 0.66)):  # 節
            d = np.hypot((u - a) * 1.0, (v - b) * 2.2)
            k = np.maximum(k, np.exp(-(d / 0.030) ** 2) * 1.5)
        k = np.clip(k, 0, 1.2)[..., None]
        return np.array(light_) * (1 - k) + np.array(dark_) * k
    return pattern(f"timber{seed}", 1024, 1024, paint)


def cutting():
    """カッターマット。緑の地に、白い方眼"""
    def paint(u, v):
        x, y = u * 33, v * 23  # 2cm ごとの升
        def rule(t, w):
            return np.clip(1.6 - np.abs((t + 0.5) % 1 - 0.5) / w, 0, 1)
        inside = (x > 1) & (x < 32) & (y > 1) & (y < 22)
        k = np.maximum(rule(x, 0.028), rule(y, 0.028)) * 0.22
        k = np.maximum(k, np.maximum(rule((x - 1) / 5, 0.009), rule((y - 1) / 5, 0.009)) * 0.62) * inside
        k = np.maximum(k, ((np.abs(x - 1) < 0.045) | (np.abs(x - 32) < 0.045)) & (y > 1) & (y < 22))
        k = np.maximum(k, ((np.abs(y - 1) < 0.045) | (np.abs(y - 22) < 0.045)) & (x > 1) & (x < 32))
        rng = np.random.default_rng(6)
        for _ in range(26):  # 切り跡
            px, py, a, long = rng.uniform(2, 31), rng.uniform(2, 21), rng.uniform(0, math.pi), rng.uniform(1.5, 8)
            s, t = (x - px) * np.cos(a) + (y - py) * np.sin(a), -(x - px) * np.sin(a) + (y - py) * np.cos(a)
            k = np.maximum(k, (np.abs(t) < 0.022) * (np.abs(s) < long / 2) * 0.30)
        k = k[..., None]
        return np.array((0.10, 0.44, 0.35)) * (1 - k) + np.array((0.80, 0.90, 0.82)) * k
    return pattern("cutting", 1650, 1150, paint)


# ---------- 戦場の外の物 ----------
def around():
    dark = material("lampgray", (0.10, 0.12, 0.13), 0.35, 0.8)
    # 作業灯。奥の端に留めた腕が、上へ回り込む
    box((0.62, 2.60, 0.03), (0.16, 0.12, 0.10), dark, 0, 0.01)
    tube([(0.62, 2.60, 0.05), (0.62, 2.60, 0.70), (0.60, 2.52, 1.30), (0.46, 2.26, 1.56), (LAMP.x + 0.02, LAMP.y + 0.03, 1.50)], 0.018, dark)
    lathe((LAMP.x, LAMP.y, 1.24), [(0.25, 0.0), (0.225, 0.06), (0.14, 0.15), (0.075, 0.20), (0.06, 0.28), (0, 0.29)], material("lampshade", (0.75, 0.33, 0.02), 0.3, 0.8), 48)
    lathe((LAMP.x, LAMP.y, 1.24), [(0.246, 0.002), (0.221, 0.058), (0.136, 0.146), (0.0, 0.19)], material("lampin", (1.0, 0.92, 0.78), 0.6, 0, None, 1.6), 48)
    lathe((LAMP.x, LAMP.y, 1.275), [(0, 0), (0.035, 0.008), (0.05, 0.035), (0.03, 0.08), (0, 0.09)], material("bulb", (1.0, 0.94, 0.80), 0.5, 0, None, 9), 24)

    # 左の奥: 開けたペンキ缶と、はけ。乾いた木片の山
    yellow = material("paint", (0.93, 0.60, 0.03), 0.15, 1.0)
    can(-1.10, 1.76, 0.150, 0.300, material("canwhite", (0.80, 0.79, 0.74), 0.5, 0.35), steel, yellow, 0.4)
    deep = lambda x: 0.035 + sum(d * max(0, 1 - ((x - c) / w) ** 2) ** 0.35 for c, w, d in ((-0.022, 0.009, 0.045), (0.000, 0.010, 0.135), (0.022, 0.008, 0.080)))
    drip = [(0.032, 0.0), (-0.032, 0.0)] + [(-0.032 + i * 0.001, -deep(-0.032 + i * 0.001)) for i in range(65)]
    o = cutout((0, 0, 0), drip, 0.004, yellow, 0, 0)
    o.matrix_world = Matrix.Translation((-1.10 + 0.150 * math.cos(-0.75), 1.76 + 0.150 * math.sin(-0.75), 0.298)) @ Matrix.Rotation(-0.75 + math.pi / 2, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    brush = Matrix.Translation((-0.93, 1.42, 0.022)) @ Matrix.Rotation(0.8, 4, "Z")
    cutout((0, 0, 0), [(-0.016, -0.20), (0.016, -0.20), (0.020, -0.12), (0.014, -0.05), (0.040, 0.0), (-0.040, 0.0), (-0.014, -0.05), (-0.020, -0.12)], 0.018, red, 0, 0.005).matrix_world = brush @ Matrix.Translation((0, 0, -0.008))
    box((0, 0, 0), (0.086, 0.050, 0.028), chrome, 0, 0.004).matrix_world = brush @ Matrix.Translation((0, 0.024, 0))
    box((0, 0, 0), (0.080, 0.085, 0.024), material("bristle", (0.93, 0.60, 0.03), 0.9, 0, None, 0, 0.9, 200, ((0.16, 0.09, 0.04), 100, 0.52, 0.62)), 0, 0.008).matrix_world = brush @ Matrix.Translation((0, 0.090, 0))

    # 左: のこぎり
    blade = [(-0.30, 0.0)] + [(-0.30 + i * 0.01, 0.0 if i % 2 else 0.010) for i in range(1, 60)] + [(0.30, 0.0), (0.30, 0.045), (-0.30, 0.13)]
    turn = 1.45
    cutout((-1.12, 0.98, 0.004), blade, 0.004, chrome, turn, 0)
    grip = [(-0.46, 0.02), (-0.43, -0.02), (-0.33, -0.01), (-0.28, 0.02), (-0.28, 0.12), (-0.33, 0.15), (-0.40, 0.15), (-0.45, 0.12)]
    hole = [(-0.425, 0.035), (-0.36, 0.030), (-0.35, 0.105), (-0.41, 0.110)]
    cutout((-1.12, 0.98, 0), grip, 0.030, oak, turn, 0.008)
    cutout((-1.12, 0.98, 0.0302), hole, 0.0006, rubber, turn, 0)

    # 奥: 金づち、ねじの入ったびん、ドライバー
    handle = lathe((0, 0, 0), [(0, 0), (0.021, 0.004), (0.024, 0.05), (0.017, 0.16), (0.016, 0.36), (0, 0.36)], oak, 16)
    lying(handle, -0.26, 2.32, 0.030, 1.75)
    head = Matrix.Translation((-0.26, 2.32, 0.030)) @ Matrix.Rotation(1.75, 4, "Z")
    box((0, 0, 0), (0.17, 0.042, 0.042), steel, 0, 0.006).matrix_world = head @ Matrix.Translation((0, -0.345, 0))
    lathe((0, 0, 0), [(0, 0), (0.030, 0), (0.033, 0.005), (0.033, 0.026), (0, 0.030)], steel, 24).matrix_world = head @ Matrix.Translation((0.075, -0.345, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    lathe((1.02, 2.10, 0), [(0, 0), (0.080, 0), (0.088, 0.010), (0.088, 0.15), (0.074, 0.172), (0, 0.172)], material("jar", (0.42, 0.55, 0.55), 0.08, 1.0, None, 0, 0, 40, ((0.50, 0.34, 0.12), 130, 0.45, 0.55)), 44)
    lathe((1.02, 2.10, 0.170), [(0, 0), (0.080, 0), (0.081, 0.004), (0.081, 0.030), (0, 0.032)], red, 40)
    driver(0.86, 1.68, 0.5, red)
    driver(0.98, 1.74, 0.62, material("handleblue", (0.03, 0.20, 0.50), 0.35, 0.6))
    # 右の手前: 紙やすりと、曲がった尺
    grit = material("sand", (0.50, 0.24, 0.09), 1.0, 0, None, 0, 0.9, 500)
    sheet((0.98, 0.70, 0.003), 0.30, 0.38, grit, 0.22, 0.035, 14, 14)
    square = [(-0.02, -0.02), (0.36, -0.02), (0.36, 0.025), (0.025, 0.025), (0.025, 0.52), (-0.02, 0.52)]
    cutout((0.74, 1.02, 0.001), square, 0.006, steel, -0.10, 0.001)
    along(box((1.22, 1.36, 0.040), (0.34, 0.12, 0.080), pine, 0.6, 0.004), 0.3)
    along(box((1.20, 1.38, 0.105), (0.26, 0.10, 0.050), oak, 0.9, 0.004), 0.6)
    along(box((-1.42, 1.30, 0.045), (0.12, 0.50, 0.090), pine, 0.2, 0.004), 0.9)
    along(box((-1.40, 1.36, 0.120), (0.10, 0.38, 0.060), oak, -0.1, 0.004), 0.4)
    # かんなくず
    shaving, rnd = material("shaving", (0.88, 0.66, 0.38), 0.85), random.Random(8)
    for x, y in ((-0.80, 0.62), (-0.74, 0.70), (-0.86, 0.74), (0.72, 0.58), (0.66, 1.92), (-0.72, 2.02), (-0.62, 2.10), (0.10, 2.28), (0.20, 2.36)):
        long, wide, turns, a = 46, 0.034, rnd.uniform(1.2, 2.1), rnd.uniform(0, 6)
        o = sheet((x, y, 0), 1, 1, shaving, a, 0, long, 1)
        for v in o.data.vertices:
            k = v.co.x + 0.5
            t, r = k * turns * math.tau, 0.016 + 0.012 * k
            v.co = Vector((math.sin(t) * r, v.co.y * wide + k * 0.05, 0.030 - math.cos(t) * r))
    for i in range(16):
        screw(rnd.uniform(0.70, 1.30), rnd.uniform(1.86, 2.02), rnd.uniform(0, 6), rnd.choice((0.04, 0.05, 0.06)))


def surface():
    return material("wood", (0.80, 0.76, 0.70), 0.75, 0.1, "plywood.jpg"), lambda x, y: (x / 2.4 + 0.5, y / 1.6 + 0.04)


def lights():
    light("SPOT", LAMP + Vector((0, 0, -0.06)), 66, (1.0, 0.86, 0.68), 0.05, (0.04, 1.10, 0), 2.35)
    light("AREA", (-2.6, 0.6, 2.4), 17, (0.62, 0.80, 1.0), 2.0, (0, 1, 0))  # 高い窓の、昼の弱い明かり
    light("AREA", (1.6, -1.6, 2.4), 15, (0.84, 0.92, 1.0), 2.2, (0, 0.8, 0))
    sky((0.42, 0.52, 0.60), 0.20)
