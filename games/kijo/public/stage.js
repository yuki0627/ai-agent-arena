// 戦場の絵。サーバーから届く場面（1秒に10回）の間をなめらかにつなぎ、机の写真の上に兵士と煙を描く。
// 兵士・煙は、1人用（solo/kijo/）と同じ物を使う。
import * as T from "./vendor/three.module.min.js";
import { CELL, NX, NZ, X0, Z0, build, cast } from "./solo/kijo/field.js";
import { FX } from "./solo/kijo/fx.js";
import { loadSoldier } from "./solo/kijo/soldier.js";
import { camPos, tr3 } from "./solo/kijo/track.js";
import { BASE } from "./base.js";
import { Battlefield, cellIndex, dist, rowsOf } from "./shared/battlefield.js";
import { FRAG, RULES, SIDES, SNIPE, SOLDIER } from "./shared/rules.js";
import { ASPECT, FOCAL, POSE } from "./shared/view.js";

const ASSETS = `${BASE}/solo/`, DELAY = 0.14, STRIDE = 0.07; // 少し過去を描くと、通信が揺れてもなめらかに見える
const COLOR = { blue: "#38b6ff", orange: "#ff7a2e" }, WHITE = "#fff", GOLD = "#ffd34d";
const TEAM = { blue: "b", orange: "o" }; // 1人用の部品での呼び名

export class Stage {
  // me は自分の側（観戦なら null）。sounds は sounds.js の効果音
  constructor(box, me, sounds) {
    this.me = me; this.box = box; this.sounds = sounds;
    this.canvas = document.createElement("canvas"); this.over = document.createElement("canvas");
    this.over.className = "over"; box.append(this.canvas, this.over);
    this.pen = this.over.getContext("2d");
    this.field = new Battlefield();
    this.units = new Map(); this.nades = new Map(); this.frames = []; this.now = null; this.last = null;
    this.guide = null; // 操作の下見（control.js が置く）
    this.aim = null; this.goals = new Map(); this.onevent = () => {}; this.ontick = () => {}; this.quiet = false;
    this.setupScene();
    new ResizeObserver(() => this.resize()).observe(box);
  }

  setupScene() {
    const gl = (this.gl = new T.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" }));
    gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.toneMapping = T.NoToneMapping;
    const scene = (this.scene = new T.Scene()), cam = (this.cam = new T.PerspectiveCamera(50, ASPECT, 0.02, 30));
    const { R: r, t } = POSE, n = 0.03, f = 20;
    cam.matrixAutoUpdate = false;
    cam.matrixWorldInverse.set(r[0], r[1], r[2], t[0], -r[3], -r[4], -r[5], -t[1], -r[6], -r[7], -r[8], -t[2], 0, 0, 0, 1);
    cam.matrix.copy(cam.matrixWorldInverse).invert(); cam.matrixWorld.copy(cam.matrix); cam.position.setFromMatrixPosition(cam.matrix); cam.matrixWorldNeedsUpdate = false;
    cam.projectionMatrix.set((2 * FOCAL) / ASPECT, 0, 0, 0, 0, 2 * FOCAL, 0, 0, 0, 0, -(f + n) / (f - n), (-2 * f * n) / (f - n), 0, 0, -1, 0);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const sun = new T.DirectionalLight(0xfff4e2, 2.5);
    sun.position.set(-1.1, 2.4, 0.3); sun.target.position.set(0, 0, -0.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.3, far: 5 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.002; sun.shadow.radius = 3;
    scene.add(new T.HemisphereLight(0xffffff, 0x9c8468, 1.55), sun, sun.target);
    this.fx = new FX(scene, cam, this.sounds);
  }

  async load() {
    const [photo, bin] = await Promise.all([new T.TextureLoader().loadAsync(`${ASSETS}desk.jpg`), fetch(`${ASSETS}desk.bin`).then((r) => { if (!r.ok) throw new Error("desk"); return r.arrayBuffer(); }), loadSoldier(ASSETS)]);
    photo.generateMipmaps = false; photo.minFilter = T.LinearFilter;
    const back = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      uniforms: { t: { value: photo } }, depthTest: false, depthWrite: false,
      vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: "uniform sampler2D t;varying vec2 u;void main(){gl_FragColor=vec4(texture2D(t,u).rgb,1.);}",
    }));
    back.frustumCulled = false; back.renderOrder = -100; this.scene.add(back);
    const [min, max] = new Float32Array(bin, 0, 2), depth = Float32Array.from(new Uint16Array(bin, 8), (v) => min + (v / 65535) * (max - min));
    this.addOccluder(build(depth, 224, 392, FOCAL * 392, POSE));
    this.resize(); this.before = performance.now();
    const loop = (t) => { if (this.closed) return; this.draw(Math.min(0.1, (t - this.before) / 1000)); this.before = t; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // 写真に写っている物の形をした「見えない板」。後ろの兵士を隠し、影を受ける
  addOccluder(f) {
    const { w, h, X, yy, iz, D, S } = f, index = [], near = (a, b) => Math.abs(D[a] - D[b]) / S < 0.05 * Math.max(0.3, iz[a]) + 0.03;
    for (let v = 1; v < h - 2; v++) for (let u = 1; u < w - 2; u++) {
      const a = v * w + u, b = a + 1, c = a + w, d = c + 1;
      if (iz[a] < 0.2 || Math.max(yy[a], yy[b], yy[c], yy[d]) < 0.026) continue;
      if (near(a, b) && near(a, c) && near(b, c)) index.push(a, c, b);
      if (near(b, c) && near(b, d) && near(c, d)) index.push(b, c, d);
    }
    const shape = new T.BufferGeometry();
    shape.setAttribute("position", new T.BufferAttribute(X, 3)); shape.setIndex(index); shape.computeVertexNormals();
    const shade = new T.Mesh(shape, new T.ShadowMaterial({ opacity: 0.34, color: 0x120a04, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    const hide = new T.Mesh(shape, new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }));
    const floor = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShadowMaterial({ opacity: 0.42, color: 0x120a04 }));
    floor.rotation.x = -Math.PI / 2; floor.position.z = -1.5; floor.receiveShadow = shade.receiveShadow = true;
    shade.renderOrder = 1; hide.renderOrder = -20; shade.frustumCulled = hide.frustumCulled = false;
    this.scene.add(shade, hide, floor);
  }

  resize() {
    const { width, height } = this.box.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    if (!width || !height) return;
    this.W = width; this.H = height;
    this.gl.setPixelRatio(dpr); this.gl.setSize(width, height, false);
    this.over.width = width * dpr; this.over.height = height * dpr; this.dpr = dpr;
  }

  /* ---------- 位置の変換 ---------- */
  screen(x, y, z) {
    const { R: r, t } = POSE, d = r[6] * x + r[7] * y + r[8] * z + t[2], f = FOCAL * this.H;
    return d < 0.03 ? null : [(f * (r[0] * x + r[1] * y + r[2] * z + t[0])) / d + this.W / 2, (f * (r[3] * x + r[4] * y + r[5] * z + t[1])) / d + this.H / 2, d];
  }
  // 画面の点が指している、机の上の場所
  ground(px, py) {
    const q = tr3(POSE.R), f = FOCAL * this.H, a = (px - this.W / 2) / f, b = (py - this.H / 2) / f;
    return cast(this.field, camPos(POSE), [q[0] * a + q[1] * b + q[2], q[3] * a + q[4] * b + q[5], q[6] * a + q[7] * b + q[8]]);
  }
  inside(p) { return this.field.play[cellIndex(p.x, p.z)] === 1; }
  list(side) { return [...this.units.values()].filter((u) => !u.dead && (!side || u.side === side)); }

  /* ---------- サーバーから届いた場面 ---------- */
  reset() {
    for (const u of this.units.values()) this.fx.drop(u);
    for (const g of this.nades.values()) this.fx.gone(g);
    this.units.clear(); this.nades.clear(); this.frames = []; this.now = null; this.last = null; this.first = false; this.aim = null; this.goals = new Map(); this.guide = null;
    this.field.walls = []; this.field.remap(); this.fx.clear(); this.fx.em = [];
  }

  push(frame) {
    if (this.last && frame.t < this.last.t) this.reset(); // 次の試合が始まった
    // 隠れたタブでは描画が止まる。通信が切れていた時も同じで、たまった演出は流さず、最新の場面から描き直す
    const skipped = document.hidden || this.frames.length > 40 || (this.last && frame.t - this.last.t > 1);
    if (skipped) { this.frames = []; this.first = false; frame = { ...frame, events: [] }; }
    this.frames.push(frame); this.last = frame; this.lastAt = performance.now();
    if (this.now === null || Math.abs(frame.t - DELAY - this.now) > 0.5) this.now = frame.t - DELAY;
  }

  // いまの、サーバーの試合の時刻（見込み）
  serverTime() { return this.last ? this.last.t + Math.min(0.3, (performance.now() - this.lastAt) / 1000) : 0; }

  apply(f) {
    const numbers = [0, 0]; // 兵士の番号は、倒れた兵士も含めた並び順
    for (const [id, s, x, z, y, yaw, state, post, hp] of f.units) {
      let u = this.units.get(id);
      numbers[s]++;
      if (!u) {
        const side = SIDES[s];
        u = { id, side, team: TEAM[side], x, z, y, yaw, dead: 0, kick: 0, one: null, number: numbers[s] };
        this.units.set(id, u); this.fx.spawn(u);
      }
      Object.assign(u, { st: state, post, hp, from: { x: u.x, z: u.z, y: u.y, yaw: u.yaw }, to: { x, z, y, yaw } });
    }
    this.applyWalls(f.walls);
    const seen = new Set();
    for (const [id, kind, s, x0, z0, x, z, t, fl, by] of f.nades) {
      seen.add(id);
      const g = this.nades.get(id);
      if (g) { if (g.t < 0 || t > g.fl) g.t = t; continue; }
      const side = SIDES[s], danger = side !== (this.me ?? "blue"); // 赤い輪 = 自分に向けて投げられた物。観戦では橙の物
      this.nades.set(id, { id, kind, side, team: danger ? "o" : "b", x0, z0, y0: SOLDIER.height, x, z, t, fl, by: this.units.get(by), m: null });
    }
    for (const [id, g] of this.nades) if (!seen.has(id)) { this.fx.gone(g); this.nades.delete(id); }
    if (!this.first) { this.first = true; this.fx.em = f.smokes.map(([x, z, t]) => ({ x, z, t })); }
    for (const e of f.events) this.play(e);
    // 見ていない間に倒れた兵士は、演出なしで倒れた姿にする
    for (const u of this.units.values()) if (u.st === "dead" && !u.dead) { Object.assign(u, u.to, { dead: 1, to: null }); u.skin.play("dieB", 0); }
    this.at = f.t;
  }

  applyWalls(rows) {
    const old = new Map(this.field.walls.map((w) => [w.id, w])), next = [];
    let changed = old.size !== rows.length;
    for (const [id, s, ax, az, bx, bz, hp, busy] of rows) {
      let w = old.get(id);
      if (!w) {
        const a = { x: ax, z: az }, b = { x: bx, z: bz };
        w = { id, side: SIDES[s], a, b, cells: this.field.wallCells(a, b) ?? [], x: (ax + bx) / 2, z: (az + bz) / 2, len: dist(a, b), rows: 0 };
        changed = true;
      }
      if (rowsOf(hp) !== w.rows) changed = true;
      w.hp = hp; w.busy = busy; next.push(w);
    }
    this.field.walls = next;
    if (changed) this.field.remap();
  }

  play(e) {
    const [name, id, ...a] = e, u = this.units.get(id), fx = this.fx;
    if (name === "shot" && u) fx.shot(u, { x: a[0], y: a[1], z: a[2] }, a[3], a[4]);
    else if (name === "hit" && u) { fx.hit(u); u.hurtAt = performance.now(); this.sounds.play("hit", { pan: fx.pan(u) }); }
    else if (name === "die" && u) { u.dead = 0.001; u.die = a[0]; u.st = "dead"; u.to = null; fx.die(u); this.sounds.play("fall", { pan: fx.pan(u) }); }
    else if (name === "throw" && u) { fx.anim(u, "throw"); this.sounds.play("throw", { pan: fx.pan(u) }); }
    else if (name === "boom") fx.boom({ x: a[0], z: a[1] });
    else if (name === "smoke") fx.smoke({ x: a[0], z: a[1] });
    else if (name === "crumble") { const w = this.field.walls.find((q) => q.id === id); if (w) fx.crumble(w, a[0]); }
    this.onevent(name, { unit: u, args: a, id });
  }

  advance(dt) {
    if (this.now === null) return;
    const lag = this.serverTime() - DELAY - this.now;
    this.now += dt * (1 + Math.max(-0.3, Math.min(0.5, lag))); // 遅れたら少し速く、進みすぎたら少し遅く
    while (this.frames.length && this.frames[0].t <= this.now) this.apply(this.frames.shift());
    const next = this.frames[0], strides = [];
    for (const u of this.units.values()) {
      if (u.dead || !u.to) continue;
      const row = next?.units.find((r) => r[0] === u.id);
      if (!row) { Object.assign(u, u.to); continue; }
      const k = Math.max(0, Math.min(1, (this.now - this.at) / (next.t - this.at || 1))), turn = Math.atan2(Math.sin(row[5] - u.to.yaw), Math.cos(row[5] - u.to.yaw));
      u.x = u.to.x + (row[2] - u.to.x) * k; u.z = u.to.z + (row[3] - u.to.z) * k; u.y = u.to.y + (row[4] - u.to.y) * k; u.yaw = u.to.yaw + turn * k;
      if (u.st !== "move") { u.walked = null; continue; }
      u.walked ??= { x: u.x, z: u.z };
      if (dist(u, u.walked) > STRIDE) { u.walked = { x: u.x, z: u.z }; strides.push(u); }
    }
    if (strides.length) this.sounds.step(this.fx.pan(strides[0])); // 何人走っていても、足音は一度に1つ
    for (const g of this.nades.values()) g.t += dt;
  }

  draw(dt) {
    this.advance(dt); this.ontick();
    this.fx.quiet = this.quiet;
    for (const w of this.field.walls) if (w.busy) this.fx.work(w, dt);
    this.fx.update(dt, { F: this.field, u: [...this.units.values()], gr: [...this.nades.values()] });
    this.scene.updateMatrixWorld(true);
    this.gl.render(this.scene, this.cam);
    const shake = this.fx.shake > 0.01 ? this.fx.shake * 5 : 0;
    this.box.style.transform = shake && !matchMedia("(prefers-reduced-motion: reduce)").matches ? `translate(${(Math.random() - 0.5) * shake}px, ${(Math.random() - 0.5) * shake}px)` : "";
    this.pen.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.pen.clearRect(0, 0, this.W, this.H);
    this.drawMarks(); this.drawGuide(); this.drawAim();
  }

  /* ---------- 兵士の印・下見・照準 ---------- */
  // 物の陰にいても見失わないよう、頭の上にいつも印を出す。自分の兵士は番号つきで大きく
  drawMarks() {
    const g = this.pen, now = performance.now();
    for (const u of this.list().sort((a, b) => a.z - b.z)) {
      const p = this.screen(u.x, u.y + SOLDIER.height * (u.post === "prone" ? 0.45 : u.post === "duck" ? 0.72 : 1.08), u.z);
      if (!p) continue;
      const own = u.side === this.me, size = Math.max(own ? 9 : 6, (this.H * (own ? 0.0125 : this.me ? 0.0095 : 0.012)) / Math.sqrt(p[2])), y = p[1] - size;
      g.fillStyle = now - (u.hurtAt ?? 0) < 160 ? WHITE : COLOR[u.side]; g.strokeStyle = "#0b0f12"; g.lineWidth = 2;
      g.beginPath();
      if (own || !this.me) g.arc(p[0], y - size * 0.35, size, 0, 7); else { g.moveTo(p[0] - size, y - size); g.lineTo(p[0] + size, y - size); g.lineTo(p[0], y + size * 0.5); g.closePath(); }
      g.stroke(); g.fill();
      if (own || !this.me) this.text(String(u.number), p[0], y - size * 0.35, size * 1.35, "#0b0f12");
      const w = size * 0.62, top = y - size * (own || !this.me ? 1.35 : 1) - 6; // 残り体力
      for (let i = 0; i < RULES.hp; i++) { g.fillStyle = i < u.hp ? WHITE : "#0009"; g.fillRect(p[0] + (i - RULES.hp / 2) * (w + 2) + 1, top, w, 4); }
    }
  }

  text(t, x, y, size, color) {
    const g = this.pen;
    g.font = `900 ${size}px "Noto Sans JP", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = color; g.fillText(t, x, y + size * 0.06);
  }
  // 床の上の円（遠近に合わせてつぶれる）
  ring(x, z, r, color, width = 3, fill = null) {
    const g = this.pen;
    g.beginPath();
    for (let a = 0; a <= 6.4; a += 0.2) { const p = this.screen(x + Math.cos(a) * r, 0.004, z + Math.sin(a) * r); if (p) g.lineTo(p[0], p[1]); }
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.strokeStyle = color; g.lineWidth = width; g.stroke();
  }

  drawGuide() {
    const q = this.guide, g = this.pen;
    if (!q) return;
    if (q.kind === "select" || q.kind === "move") this.ring(q.unit.x, q.unit.z, 0.045, WHITE, 3);
    if (q.kind === "move" && q.to) {
      const foes = this.list(this.me === "blue" ? "orange" : "blue"), covers = (p) => foes.filter((f) => this.field.covered(p.x, p.z, f)).length / (foes.length || 1);
      for (const s of this.field.spots) { // 近くの物陰。緑は安全、赤は丸見え
        const p = this.screen(s.x, 0.01, s.z), d = p ? Math.hypot(p[0] - q.x, p[1] - q.y) : 999;
        if (d > this.H * 0.16) continue;
        const c = covers(s);
        g.globalAlpha = 1 - (d / (this.H * 0.16)) * 0.7; g.fillStyle = c > 0.66 ? "#7fe0a7" : c > 0.3 ? "#f3efe6" : "#ff5a3c"; g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); g.globalAlpha = 1;
      }
      g.strokeStyle = WHITE; g.lineWidth = 4; g.lineJoin = "round"; g.setLineDash([10, 7]); g.beginPath();
      for (const s of [q.unit, ...(q.path ?? [])]) { const p = this.screen(s.x, 0.006, s.z); if (p) g.lineTo(p[0], p[1]); }
      g.stroke(); g.setLineDash([]);
      const c = covers(q.to), p = this.screen(q.to.x, 0.004, q.to.z);
      this.ring(q.to.x, q.to.z, 0.045, c > 0.66 ? "#7fe0a7" : c > 0.3 ? WHITE : "#ff5a3c", 4);
      this.tag(c > 0.66 ? "安全" : c > 0.3 ? "半分かくれる" : "丸見え", p[0], p[1] - this.H * 0.085);
    }
    if (q.kind === "frag" && q.at) { this.ring(q.at.x, q.at.z, FRAG.radius, q.ok ? GOLD : "#999", 3, q.ok ? "#ffd34d33" : "#9993"); this.ring(q.at.x, q.at.z, FRAG.near, q.ok ? "#ff5a3c" : "#999", 2); if (!q.ok) this.note(q.at, "届きません"); }
    if (q.kind === "smoke" && q.at) { this.ring(q.at.x, q.at.z, 0.17, q.ok ? WHITE : "#999", 3, "#ffffff44"); if (!q.ok) this.note(q.at, "届きません"); }
    if (q.kind === "wall" && q.a) {
      const a = this.screen(q.a.x, 0.03, q.a.z), b = this.screen(q.b.x, 0.03, q.b.z);
      g.lineCap = "round"; g.strokeStyle = "#0b0f12"; g.lineWidth = 18; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.strokeStyle = q.ok ? "#e8cf9b" : "#999"; g.lineWidth = 13; g.stroke();
      if (!q.ok) this.note({ x: (q.a.x + q.b.x) / 2, z: (q.a.z + q.b.z) / 2 }, "置けません");
    }
  }
  note(at, text) { const p = this.screen(at.x, 0.01, at.z); this.tag(text, p[0], p[1]); }
  tag(text, x, y) {
    const g = this.pen, size = 15;
    g.font = `900 ${size}px "Noto Sans JP", sans-serif`;
    const w = g.measureText(text).width + 18;
    g.fillStyle = "#0b0f12dd"; g.beginPath(); g.roundRect(Math.max(4, Math.min(this.W - w - 4, x - w / 2)), y - 14, w, 28, 5); g.fill();
    this.text(text, Math.max(4 + w / 2, Math.min(this.W - w / 2 - 4, x)), y, size, WHITE);
  }

  // 照準。外の輪が内の輪に重なった時が「ぴったり」
  aimState() {
    const a = this.aim;
    if (!a?.foe) return null;
    const held = this.serverTime() - a.from;
    return { ...a, held, close: Math.min(1, Math.max(0, held / SNIPE.close)), perfect: held >= SNIPE.close - 0.1 && held <= SNIPE.close + SNIPE.perfect };
  }
  drawAim() {
    const a = this.aimState(), foe = a && this.units.get(a.foe), by = a && this.units.get(a.by);
    if (!foe || foe.dead) return;
    const p = this.screen(foe.x, foe.y + SOLDIER.height * 0.5, foe.z), q = by && this.screen(by.x, by.y + SOLDIER.height * 0.6, by.z), g = this.pen, r = Math.max(26, this.H * 0.04), color = a.perfect ? GOLD : WHITE;
    if (q) { g.strokeStyle = "#ffffff88"; g.lineWidth = 2; g.setLineDash([4, 6]); g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(p[0], p[1]); g.stroke(); g.setLineDash([]); }
    for (const [radius, width] of [[r, a.perfect ? 7 : 3], [r * (1 + 1.9 * (1 - a.close)), 4]]) {
      g.beginPath(); g.arc(p[0], p[1], radius, 0, 7); g.strokeStyle = "#0b0f12"; g.lineWidth = width + 4; g.stroke(); g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }
    if (a.perfect) { this.tag("いま！", p[0], p[1] - r - 22); if (!this.locked) this.sounds.play("lock"); }
    this.locked = a.perfect;
  }
}
