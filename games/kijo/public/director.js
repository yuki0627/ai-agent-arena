// カメラ係。対戦する人の画面では、いつも同じ位置から机を見下ろす。
// 観戦の画面では、戦っている所を追い、倒れた・爆発した瞬間に寄る。試合の始まりと決着は、どちらの画面でも動く。
import * as T from "./vendor/three.module.min.js";
import { FOCAL } from "./shared/view.js";

const DEG = 180 / Math.PI, HOME = { eye: [0, 1, 0], at: [0, 0, -0.9], fov: 2 * Math.atan(0.5 / FOCAL) * DEG }; // 操作する画面の位置
const ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
const MIDDLE = { x: 0, z: -1.05 }, NEAR = 1.7; // NEAR = 1つの所に寄る時、2人を入れる時の一番近い距離の何倍まで離れるか
// いちばん近い、敵同士の2人
function closest(units) {
  let best = null, near = 9;
  for (const a of units) if (a.side === "blue") for (const b of units) if (b.side === "orange") { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < near) { near = d; best = [a, b]; } }
  return best;
}

export class Director {
  // height(x, z) は、その場所に置いてある物の高さ
  // fog() は、いま出ている煙幕の場所の一覧
  constructor(live, height, fog = () => []) { this.live = live; this.height = height; this.fog = fog; this.eye = new T.Vector3(...HOME.eye); this.at = new T.Vector3(...HOME.at); this.fov = HOME.fov; this.mode = live ? "wide" : "home"; this.t = 0; this.turn = 0; this.shot = null; this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches; }

  set(mode, info = null) { this.aside = false; this.mode = mode; this.t = 0; this.info = info && { ...info }; this.shot = null; this.met = false; }
  // 見せ場に寄る。weight が大きい見せ場は、いまの寄りを差し替える
  cue(point, weight, seconds = 1.5) {
    if (!this.free(weight)) return;
    this.shot = { point, weight, seconds, t: 0 };
  }
  free(weight) { return this.live && !this.calm && this.mode === "wide" && !(this.shot && this.shot.t < this.shot.seconds && this.shot.weight >= weight) && !(this.rest > 0 && weight < 3); }

  // 2人を、同じ画面に入れて見せる。a が見せたい方（撃たれる兵士、最後の1人）。cut なら、すぐに切り替える
  duel(a, b, weight, seconds, cut = false) {
    if (!this.free(weight)) return;
    this.shot = { a, b, weight, seconds, t: 0, hidden: 0, fresh: true, jump: cut };
  }

  // 目から p までの間に、物がないか
  sees([ex, ey, ez], p, y = 0.06) {
    for (let i = 0; i < 26; i++) { const k = i / 27; if (this.height(mix(ex, p.x, k), mix(ez, p.z, k)) > mix(ey, (p.y ?? 0) + y, k)) return false; }
    return true;
  }

  // 目の手前で、物が画面をふさいでいる割合（0〜1）。見せたい所は見えていても、手前の箱が画面の半分を隠すことがある
  cover([ex, ey, ez], [ax, ay, az], aspect) {
    const dx = ax - ex, dz = az - ez, far = Math.hypot(dx, dz) || 1, wide = Math.hypot(far, ay - ey) * 0.3 * Math.min(aspect, 1.9);
    let shut = 0;
    for (const s of [-0.8, -0.4, 0, 0.4, 0.8]) for (const h of [0, 0.4]) {
      const x = ax - (dz / far) * s * wide, z = az + (dx / far) * s * wide, y = ay + h * wide * 0.5;
      for (let k = 0.04; k < 0.72; k += 0.06) if (this.height(mix(ex, x, k), mix(ez, z, k)) > mix(ey, y, k)) { shut++; break; }
    }
    return shut / 10;
  }
  // p の兵士が、上の表示と下の字幕を除いた、見やすい枠に入るか
  framed({ eye: [ex, ey, ez], at: [ax, ay, az], fov }, p, aspect) {
    const fx = ax - ex, fy = ay - ey, fz = az - ez, long = Math.hypot(fx, fy, fz) || 1, flat = Math.hypot(fx, fz) || 1, dx = p.x - ex, dy = 0.07 - ey, dz = p.z - ez;
    const deep = (dx * fx + dy * fy + dz * fz) / long, right = (dz * fx - dx * fz) / flat, up = (dy * flat - ((dx * fx + dz * fz) / flat) * fy) / long, tall = deep * Math.tan(fov / 2 / DEG);
    return deep > 0 && Math.abs(right) < tall * aspect * 0.84 && up < tall * 0.52 && up > -tall * 0.62;
  }
  // 目から p までの間に、煙幕があるか
  hazy([ex, ey, ez], p) {
    const dx = p.x - ex, dz = p.z - ez, long = dx * dx + dz * dz || 1;
    return this.fog().some((f) => { const k = Math.max(0, Math.min(1, ((f.x - ex) * dx + (f.z - ez) * dz) / long)); return Math.hypot(ex + dx * k - f.x, ez + dz * k - f.z) < 0.15 && mix(ey, 0.06, k) < 0.2; });
  }

  // 2人が両方とも見えて、画面に収まる向きと高さを選ぶ。near に近い向き（ふだんは右の横から。青が左、橙が右）を優先する
  pick(a, b, aspect, near = null, back = 1) {
    const m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, base = near ?? this.around(m), line = Math.atan2(b.z - a.z, b.x - a.x), one = Math.hypot(a.x - b.x, a.z - b.z) < 0.01;
    let best = null, least = 1e9;
    for (let i = 0; i < 24; i++) for (const tilt of [0.42, 0.7, 1.05]) {
      const side = (i / 24) * Math.PI * 2, view = this.stand(a, b, { side, tilt }, aspect, back), { eye, at } = view, off = Math.abs(Math.atan2(Math.sin(side - base), Math.cos(side - base)));
      let cost = off * 1.1 + (one ? 0 : Math.abs(Math.cos(side - line)) * 0.8) + tilt * 0.9 + (this.framed(view, a, aspect) ? 0 : 5) + (this.framed(view, b, aspect) ? 0 : 4);
      if (cost >= least) continue;
      cost += (this.sees(eye, a) ? 0 : 12) + (this.sees(eye, b) ? 0 : 7) + (this.sees(eye, a, 0.015) ? 0 : 1.6) + (this.sees(eye, b, 0.015) ? 0 : 1.2) + (this.hazy(eye, a) ? 3 : 0) + (this.hazy(eye, b) ? 2 : 0);
      if (cost < least) cost += this.cover(eye, at, aspect) * 9;
      if (cost < least) { least = cost; best = { side, tilt }; }
    }
    return best;
  }
  stand(a, b, { side, tilt }, aspect, back = 1) {
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, d = Math.hypot(a.x - b.x, a.z - b.z), turn = Math.abs(Math.sin(side - Math.atan2(b.z - a.z, b.x - a.x)));
    const r = Math.max(aspect < 1 ? 0.62 : 0.36, ((d / 2) * turn + 0.12) / (0.3 * Math.min(aspect, 1.9)) + (d / 2) * (1 - turn)) * back;
    return { eye: [x + Math.cos(side) * r, 0.05 + r * tilt, z + Math.sin(side) * r], at: [x, 0.055, z], fov: 36 };
  }

  // 観戦のカメラを置く向き。ゆっくり左右に回る。右の奥には本の山と鉢植えがあるので、奥を見る時ほど手前へ回り込む
  around(p) { return 0.36 + Math.sin(this.turn * 0.11) * 0.28 + Math.max(0, Math.min(0.5, (-1.25 - p.z) * 1.1)); }

  // 観戦の基本の位置。右の横から、左に青、右に橙が来る向きで、生きている兵士が全員入るように引く
  wide(units, dt, aspect) {
    const list = units.length ? units : [MIDDLE];
    let [x0, x1, z0, z1] = [9, -9, 9, -9];
    for (const u of list) { x0 = Math.min(x0, u.x); x1 = Math.max(x1, u.x); z0 = Math.min(z0, u.z); z1 = Math.max(z1, u.z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, span = Math.max(0.42, (z1 - z0) * 0.62, (x1 - x0) * 0.75 * Math.min(aspect, 1.6)), near = 1 - Math.exp(-dt * 0.9);
    this.focus ??= { x: cx, z: cz, span };
    this.focus.x = mix(this.focus.x, cx, near); this.focus.z = mix(this.focus.z, cz, near); this.focus.span = mix(this.focus.span, span, near);
    if (!this.calm) this.turn += dt;
    const f = this.focus, a = this.around(f), back = 0.52 + f.span * (aspect < 1 ? 1.8 : 0.84), up = 0.28 + f.span * 0.5 + Math.sin(this.turn * 0.17) * 0.04;
    return { eye: [f.x + Math.cos(a) * back, up, f.z + Math.sin(a) * back], at: [f.x, 0.045, f.z], fov: 38 };
  }

  // 操作する画面。戦場の横幅（スマホの 9:16 の画面）がいつも入るよう、細長い画面では縦の画角を広げる。横長の画面では、上下の表示に兵士が隠れないよう少し引く
  // 横長の画面では、細長い戦場を横から見て、画面いっぱいに使う（左が青、右が橙。上の名札と同じ並び）
  home(aspect) { return aspect > 1 ? { eye: [1.0, 1.05, -1.08], at: [aspect > 1.9 ? -0.07 : 0, 0, -1.08], fov: Math.max(aspect > 1.9 ? 54 : 51, 2 * Math.atan(0.8 / aspect) * DEG) } : { ...HOME, fov: 2 * Math.atan((0.5 / FOCAL) * Math.max(aspect > 0.9 ? 1.25 : 1, 0.5625 / aspect)) * DEG }; }

  // 戦場の全体が入る、動かない位置
  still(aspect) { const tall = aspect < 1 ? 1.45 : 1; return { eye: [Math.cos(0.3) * 1.35 * tall, 0.7 * tall, -1.1 + Math.sin(0.3) * 1.35 * tall], at: [-0.05, 0.03, -1.1], fov: 40 }; }

  goal(units, dt, aspect) {
    const t = this.calm ? 0 : this.t;
    // 端末で「視差効果を減らす」を選んだ人には、カメラを動かさない。勝ち名乗りだけは、別の固定した位置から見せる
    if (this.calm && this.mode !== "cheer") return this.live || this.mode === "orbit" ? this.still(aspect) : this.home(aspect);
    if (this.mode === "intro") { // 青 → 橙 → 全体
      const own = (s) => { const l = units.filter((u) => u.side === s), n = l.length || 1; return { x: l.reduce((v, u) => v + u.x, 0) / n, z: l.reduce((v, u) => v + u.z, 0) / n }; };
      const b = own("blue"), o = own("orange"), k = t / (this.info?.seconds ?? 4);
      const met = units.length > 0 && !this.met; this.met = units.length > 0; // 兵士が届いた瞬間に、切り替える
      if (k < 0.42) return { eye: [b.x + 0.42 - k * 0.5, 0.16 + k * 0.1, b.z - 0.42], at: [b.x, 0.07, b.z], fov: 40, cut: met || t < dt * 1.5 };
      if (k < 0.78) { const j = (k - 0.42) / 0.36; return { eye: [o.x + 0.40 - j * 0.2, 0.15 + j * 0.05, o.z + 0.44], at: [o.x, 0.07, o.z], fov: 40, cut: !this.second && (this.second = true) }; }
      const cut = this.second; this.second = false;
      return { ...(this.live ? this.wide(units, dt, aspect) : this.home(aspect)), quick: 3.2, cut };
    }
    // 決着。ここから3つは finale.js が順に切り替える
    const tall = aspect < 1 ? 1.45 : 1, first = t < dt * 1.5; // 縦長の画面では、少し下がる
    // 倒れる瞬間は、いま見ている向きのまま、倒れる兵士へゆっくり寄る。もう一度の時は、反対側に回り、撃った兵士も一緒に入れる
    if (this.mode === "last") {
      const p = this.info.point() ?? MIDDLE, a = (this.info.side ??= this.open(p, Math.atan2(this.eye.z - p.z, this.eye.x - p.x), 0.43 * tall, 0.24 * tall, aspect)), far = Math.hypot(this.eye.x - p.x, this.eye.z - p.z);
      return { eye: [p.x + Math.cos(a) * 0.43 * tall, 0.24 * tall, p.z + Math.sin(a) * 0.43 * tall], at: [p.x, 0.05, p.z], fov: 38 - t * 2.5, quick: 2.6, cut: first && far > 1.5 };
    }
    if (this.mode === "replay") {
      const p = this.info.point() ?? MIDDLE, by = this.info.by;
      if (by && (aspect > 1 || Math.hypot(p.x - by.x, p.z - by.z) < 0.35)) { this.info.view ??= this.pick(p, by, aspect, this.around(p) + 2.2); const v = { ...this.info.view, side: this.info.view.side + t * 0.06 }; return { ...this.stand(p, by, v, aspect), cut: first }; }
      const a = (this.info.side ??= this.open(p, 2.5, 0.42 * tall, 0.17 * tall, aspect)) + t * 0.12;
      return { eye: [p.x + Math.cos(a) * 0.42 * tall, 0.17 * tall, p.z + Math.sin(a) * 0.42 * tall], at: [p.x, 0.06, p.z], fov: 38, cut: first };
    }
    if (this.mode === "cheer") { // 結果の紙が出たら（aside）、紙に隠れない所へ兵士を寄せる
      const p = this.info.point, a = p.face + Math.sin(t * 0.13) * 0.22, wide = aspect > 1, d = (0.80 - Math.min(t, 6) * 0.02) * tall * (this.aside && !wide ? 1.3 : 1), right = this.aside && wide ? 0.19 : 0, low = this.aside && !wide ? -0.16 : 0.2;
      return { eye: [p.x + Math.cos(a) * d + Math.sin(a) * right, 0.20, p.z + Math.sin(a) * d - Math.cos(a) * right], at: [p.x + Math.sin(a) * right, low, p.z - Math.cos(a) * right], fov: 40, cut: first };
    }
    if (this.mode === "orbit") { const a = 0.3 + (this.calm ? 0 : Math.sin(t * 0.06) * 0.5); return { eye: [Math.cos(a) * 1.35 * tall, 0.55 * tall, -1.1 + Math.sin(a) * 1.35 * tall], at: [-0.05, 0.03, -1.1], fov: 40, cut: first }; }
    if (!this.live) return this.home(aspect);
    const w = this.wide(units, dt, aspect), s = this.shot;
    if (!s) { // 何も起きていない間は、全体と、いちばん近い敵同士のいる所とを、交互に見せる
      this.calmFor = (this.calmFor ?? 0) + dt;
      if (this.calmFor > 4) { const pair = closest(units); if (pair) this.duel(() => pair[0], () => pair[1], 1, 4.5); }
      return w;
    }
    this.calmFor = 0; s.t += dt;
    if (s.t > s.seconds) { this.shot = null; this.rest = s.weight > 1 ? 2.2 : 0; return w; }
    if (s.a) {
      const a = s.a(), b = s.b();
      const seen = () => this.stand(a, b, { ...s.view, side: s.view.side + (s.t - s.from) * 0.03 }, aspect); // ゆっくり回る分も入れた、実際に映す位置
      if (s.view) { const now = seen(), { eye, at } = now; s.hidden = this.framed(now, a, aspect) && this.framed(now, b, aspect) && this.sees(eye, a) && this.sees(eye, b) && this.cover(eye, at, aspect) < 0.35 ? 0 : s.hidden + dt; }
      const again = s.hidden > 0.5; // 動いて物の陰に入った。見える向きへ切り替える
      if (!s.view || again) { s.view = this.pick(a, b, aspect); s.from = s.t; s.hidden = again ? -1.5 : 0; }
      const g = seen(), far = this.eye.distanceTo(V.set(...g.eye)), cut = (again || (s.fresh && s.jump)) && far > 0.3; s.fresh = false;
      return { ...g, quick: 3.2, cut, free: true };
    }
    // 1つの所に寄る。遠い時や、行く途中に物がある時は、通り抜けずに切り替える
    const p = s.point, fresh = !s.view; s.view ??= this.pick(p, p, aspect, null, NEAR);
    const g = this.stand(p, p, { ...s.view, side: s.view.side + s.t * 0.05 }, aspect, NEAR), [x, y, z] = g.eye;
    return { ...g, quick: 4.5, free: true, cut: fresh && (Math.hypot(this.eye.x - x, this.eye.z - z) > 0.9 || !this.sees([this.eye.x, this.eye.y, this.eye.z], { x, y, z }, 0)) };
  }

  // 見せたいのに、いま物に隠れている兵士（2人まで）。この兵士とカメラの間の物は、机の側で透かす
  get subjects() {
    const s = this.shot, eye = [this.eye.x, this.eye.y, this.eye.z];
    const list = this.mode === "replay" ? [this.info.point(), this.info.by] : this.mode === "last" ? [this.info.point()] : this.mode === "wide" && this.live && s ? (s.a ? [s.a(), s.b()] : [s.point]) : [];
    return list.map((p) => (p && !this.sees(eye, p, 0.05) ? p : null));
  }

  // 手前の箱や本が、見せたい所をふさぐ時に、カメラを持ち上げる高さ
  lift([ex, ey, ez], [ax, ay, az]) {
    for (let up = 0; up < 0.6; up += 0.05) {
      let clear = true;
      for (let i = 0; i < 24 && clear; i++) { const k = i / 26, y = mix(ey + up, ay + 0.03, k); clear = this.height(mix(ex, ax, k), mix(ez, az, k)) < y - 0.05 * (1 - k); }
      if (clear) return up;
    }
    return 0.6;
  }

  // 倒れた兵士が、物に隠れずに見える向き。a に近い向きほどよく、手前の物が画面をふさぐ向きは避ける
  open(p, a, r, up, aspect) {
    let best = a, least = 1e9;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, 3.1]) {
      const eye = [p.x + Math.cos(a + turn) * r, up, p.z + Math.sin(a + turn) * r], cost = Math.abs(turn) * 0.5 + this.lift(eye, [p.x, 0, p.z]) * 20 + this.cover(eye, [p.x, 0.05, p.z], aspect) * 6 + (this.hazy(eye, p) ? 2 : 0);
      if (cost < least) { least = cost; best = a + turn; }
    }
    return best;
  }

  update(cam, dt, units, aspect, shake) {
    this.t += dt; this.rest = Math.max(0, (this.rest ?? 0) - dt);
    const g = this.goal(units, dt, aspect), k = g.cut || this.calm || this.mode === "home" ? 1 : 1 - Math.exp(-dt * (g.quick ?? 1.8));
    if (!this.calm && this.mode !== "home" && this.mode !== "cheer" && !g.free) g.eye[1] += this.lift(g.eye, g.at);
    this.eye.lerp(V.set(...g.eye), k); this.at.lerp(V.set(...g.at), k); this.fov = mix(this.fov, g.fov, k);
    cam.position.copy(this.eye);
    if (shake > 0.01 && !this.calm) { const n = performance.now() / 1000, s = shake * 0.012 * this.eye.distanceTo(this.at); cam.position.x += Math.sin(n * 71) * s; cam.position.y += Math.sin(n * 83 + 1) * s; cam.position.z += Math.sin(n * 67 + 2) * s; }
    this.kick = this.calm ? 0 : Math.max(0, (this.kick ?? 0) - dt * 3); // 狙い撃ちが当たった瞬間の寄り
    cam.up.set(0, 1, 0); cam.lookAt(this.at); cam.fov = this.fov * (1 - ease(this.kick) * 0.06); cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    return this.eye.distanceTo(this.at);
  }
}
const V = new T.Vector3();
