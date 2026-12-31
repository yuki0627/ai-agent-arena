// カメラ係。対戦する人の画面では、いつも同じ位置から机を見下ろす。
// 観戦の画面では、戦っている所を追い、倒れた・爆発した瞬間に寄る。試合の始まりと決着は、どちらの画面でも動く。
import * as T from "./vendor/three.module.min.js";
import { FOCAL } from "./shared/view.js";

const DEG = 180 / Math.PI, HOME = { eye: [0, 1, 0], at: [0, 0, -0.9], fov: 2 * Math.atan(0.5 / FOCAL) * DEG }; // 操作する画面の位置
const ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
const MIDDLE = { x: 0, z: -1.05 };
// いちばん近い、敵同士の2人
function closest(units) {
  let best = null, near = 9;
  for (const a of units) if (a.side === "blue") for (const b of units) if (b.side === "orange") { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < near) { near = d; best = [a, b]; } }
  return best;
}

export class Director {
  // height(x, z) は、その場所に置いてある物の高さ
  constructor(live, height) { this.live = live; this.height = height; this.eye = new T.Vector3(...HOME.eye); this.at = new T.Vector3(...HOME.at); this.fov = HOME.fov; this.mode = live ? "wide" : "home"; this.t = 0; this.turn = 0; this.shot = null; this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches; }

  set(mode, info = null) { this.aside = false; this.mode = mode; this.t = 0; this.info = info && { ...info }; this.shot = null; this.met = false; }
  // 見せ場に寄る。weight が大きい見せ場は、いまの寄りを差し替える
  cue(point, weight, seconds = 1.5, foe = null) {
    if (!this.live || this.calm || this.mode !== "wide") return;
    if (this.shot && this.shot.t < this.shot.seconds && this.shot.weight >= weight) return;
    if (this.rest > 0 && weight < 3) return;
    this.shot = { point, weight, seconds, foe, t: 0 };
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
  home(aspect) { return { ...HOME, fov: 2 * Math.atan((0.5 / FOCAL) * Math.max(aspect > 0.9 ? 1.25 : 1, 0.5625 / aspect)) * DEG }; }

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
    if (this.mode === "last") { const p = this.info.point() ?? MIDDLE, a = (this.info.side ??= this.open(p, 0.6, 0.43 * tall, 0.24 * tall)); return { eye: [p.x + Math.cos(a) * 0.43 * tall, 0.24 * tall, p.z + Math.sin(a) * 0.43 * tall], at: [p.x, 0.05, p.z], fov: 38 - t * 2.5, quick: 5, cut: first && Math.abs(a - 0.6) > 1.2 }; }
    if (this.mode === "replay") { const p = this.info.point() ?? MIDDLE, a = (this.info.side ??= this.open(p, 2.5, 0.42 * tall, 0.17 * tall)) + t * 0.12; return { eye: [p.x + Math.cos(a) * 0.42 * tall, 0.17 * tall, p.z + Math.sin(a) * 0.42 * tall], at: [p.x, 0.06, p.z], fov: 38, cut: first }; }
    if (this.mode === "cheer") { // 結果の紙が出たら（aside）、紙に隠れない所へ兵士を寄せる
      const p = this.info.point, a = 0.92 + Math.sin(t * 0.13) * 0.22, wide = aspect > 1, d = (0.80 - Math.min(t, 6) * 0.02) * tall * (this.aside && !wide ? 1.3 : 1), right = this.aside && wide ? 0.19 : 0, low = this.aside && !wide ? -0.16 : 0.2;
      return { eye: [p.x + Math.cos(a) * d + Math.sin(a) * right, 0.20, p.z + Math.sin(a) * d - Math.cos(a) * right], at: [p.x + Math.sin(a) * right, low, p.z - Math.cos(a) * right], fov: 40, cut: first };
    }
    if (this.mode === "orbit") { const a = 0.3 + (this.calm ? 0 : Math.sin(t * 0.06) * 0.5); return { eye: [Math.cos(a) * 1.35 * tall, 0.55 * tall, -1.1 + Math.sin(a) * 1.35 * tall], at: [-0.05, 0.03, -1.1], fov: 40, cut: first }; }
    if (!this.live) return this.home(aspect);
    const w = this.wide(units, dt, aspect), s = this.shot;
    if (!s) { // 何も起きていない間は、全体と、いちばん近い敵同士のいる所とを、交互に見せる
      this.calmFor = (this.calmFor ?? 0) + dt;
      if (this.calmFor > 5 && !this.calm) { const pair = closest(units); if (pair) this.shot = { point: () => ({ x: (pair[0].x + pair[1].x) / 2, z: (pair[0].z + pair[1].z) / 2 }), wide: Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z), weight: 1, seconds: 4.5, foe: null, t: 0 }; }
      return w;
    }
    this.calmFor = 0; s.t += dt;
    if (s.t > s.seconds) { this.shot = null; this.rest = s.weight > 1 ? 2.2 : 0; return w; }
    if (s.wide !== undefined) { const p = s.point(), a = this.around(p), r = 0.34 + s.wide * 0.95; return { eye: [p.x + Math.cos(a) * r, 0.17 + s.wide * 0.4, p.z + Math.sin(a) * r], at: [p.x, 0.05, p.z], fov: 38, quick: 2.2 }; }
    if (s.foe) { // 最後の1人の肩越しに、敵の側を見る
      const u = s.point, f = s.foe(), d = Math.hypot(f.x - u.x, f.z - u.z) || 1, dx = (f.x - u.x) / d, dz = (f.z - u.z) / d;
      return { eye: [u.x - dx * 0.30 - dz * 0.09, 0.235, u.z - dz * 0.30 + dx * 0.09], at: [u.x + dx * 0.35, 0.07, u.z + dz * 0.35], fov: 42, quick: 3.4 };
    }
    const p = typeof s.point === "function" ? s.point() : s.point, k = 0.62;
    return { eye: w.eye.map((v, i) => mix(v, [p.x + 0.30, 0.16, p.z + 0.10][i], k)), at: [p.x, 0.05, p.z], fov: 36, quick: 4.5 };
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

  // 倒れた兵士が、物に隠れずに見える向き。a に近い向きから順に試す
  open(p, a, r, up) {
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, 3.1]) if (!this.lift([p.x + Math.cos(a + turn) * r, up, p.z + Math.sin(a + turn) * r], [p.x, 0, p.z])) return a + turn;
    return a;
  }

  update(cam, dt, units, aspect, shake) {
    this.t += dt; this.rest = Math.max(0, (this.rest ?? 0) - dt);
    const g = this.goal(units, dt, aspect), k = g.cut || this.calm || this.mode === "home" ? 1 : 1 - Math.exp(-dt * (g.quick ?? 1.8));
    if (!this.calm && this.mode !== "home" && this.mode !== "cheer") g.eye[1] += this.lift(g.eye, g.at);
    this.eye.lerp(V.set(...g.eye), k); this.at.lerp(V.set(...g.at), k); this.fov = mix(this.fov, g.fov, k);
    cam.position.copy(this.eye);
    if (shake > 0.01 && !this.calm) { const n = performance.now() / 1000, s = shake * 0.012 * this.eye.distanceTo(this.at); cam.position.x += Math.sin(n * 71) * s; cam.position.y += Math.sin(n * 83 + 1) * s; cam.position.z += Math.sin(n * 67 + 2) * s; }
    this.kick = this.calm ? 0 : Math.max(0, (this.kick ?? 0) - dt * 3); // 狙い撃ちが当たった瞬間の寄り
    cam.up.set(0, 1, 0); cam.lookAt(this.at); cam.fov = this.fov * (1 - ease(this.kick) * 0.06); cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    return this.eye.distanceTo(this.at);
  }
}
const V = new T.Vector3();
