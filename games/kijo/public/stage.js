// 戦場の絵。サーバーから届く場面（1秒に10回）の間をなめらかにつなぎ、机の上に兵士と煙を描く。
// 兵士の動きと煙は、1人用（solo/kijo/）と同じ物を使う。
import * as T from "./vendor/three.module.min.js";
import { CELL, NX, NZ, X0, Z0, cast } from "./solo/kijo/field.js";
import { FX } from "./solo/kijo/fx.js";
import { loadSoldier } from "./solo/kijo/soldier.js";
import { BASE } from "./base.js";
import { Director } from "./director.js";
import { Drops } from "./drops.js";
import { Finale, REACH, blown } from "./finale.js";
import { apart, below, chooseCalls, markOf, placeTag } from "./labels.js";
import { Lens } from "./lens.js";
import { lessonOf } from "./lesson.js";
import { LIFE, Proof } from "./proof.js";
import { puffLook } from "./puff.js";
import { loadTable, tapeEdge } from "./table.js";
import { paint, sandbag } from "./toy.js";
import { Tweezers } from "./tweezers.js";
import { Battlefield, cellIndex, dist, rowsOf } from "./shared/battlefield.js";
import { DESKS } from "./shared/desks.js";
import { DROP, FRAG, RULES, SIDES, SNIPE, SOLDIER } from "./shared/rules.js";

const ASSETS = `${BASE}/solo/`, DELAY = 0.14, STRIDE = 0.07; // DELAY は、少し過去を描くと、通信が揺れてもなめらかに見える
const TILT = new T.Quaternion(), AXIS = new T.Vector3();
const LESSON = 9500, CHEER = 1600; // 引っぱる練習の案内と、声援の吹き出しを出しておく長さ（ミリ秒）
const COLOR = { blue: "#38b6ff", orange: "#ff7a2e" }, WHITE = "#fff", GOLD = "#ffd34d";
const TEAM = { blue: "b", orange: "o" }; // 1人用の部品での呼び名
const POINT = new T.Vector3();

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
    this.fans = new Map(); this.covers = () => []; this.mapAt = null; this.said = []; this.brim = 0; // brim: 上の点数の帯の、下の端（room.js が置く） ／ said: いま出している吹き出し ／ fans: 兵士 → 推している人の名前（seats.js が置く） ／ covers: 画面の表示がある所の四角（room.js が置く） ／ mapAt: 左下の図の四角
    this.tape = []; this.near = true; // tape: 答え合わせで見せる、1試合の分の場面。near: 見どころに寄る（仕掛けの設定。room.js が切り替える）
    this.pops = []; this.history = []; this.alone = {}; this.fell = null; this.finale = null; this.lesson = null;
    this.proof = new Proof(); this.shields = []; // 自分の指示が効いた印
    this.aim = null; this.goals = new Map(); this.onevent = () => {}; this.onframe = () => {}; this.onlay = () => {}; this.ontick = () => {}; this.onskip = () => {}; this.onlast = () => {}; this.quiet = false; this.held = false; // onlast: 決着の一発へ寄り始めた ／ held: 作戦タイムで、試合が止まっている（room.js が入れる）
    this.at = this.skipped = -1; this.prize = null; // skipped: 最後に飛ばした場面の時刻、prize: ぴったりだった自分の狙い撃ちを、サーバーが受けた時刻
    this.size = 1; this.rate = 1; this.sharp = 1; this.slow = 0; // rate = 時間の速さ、sharp = 描く細かさ（重い端末では下げる）
    this.stamps = new Map(); document.fonts?.addEventListener("loadingdone", () => this.stamps.clear()); // 書体が届いたら、文字の絵を作り直す
    this.setupScene();
    new ResizeObserver(() => this.resize()).observe(box);
  }

  setupScene() {
    const gl = (this.gl = new T.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance" }));
    gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.toneMapping = T.NoToneMapping;
    const scene = (this.scene = new T.Scene()), cam = (this.cam = new T.PerspectiveCamera(50, 1, 0.04, 14));
    // 机に焼き込んだ光と同じ向きから、兵士を照らす。色と強さは、戦場ごとに setDesk() で入れる
    const lamp = new T.SpotLight(0xffffff, 0, 0, 1, 0.7, 2), hemi = new T.HemisphereLight(0xffffff, 0xffffff, 0), back = new T.DirectionalLight(0xffffff, 0), front = new T.DirectionalLight(0xffffff, 0);
    this.lights = { lamp, hemi, back, front }; lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0008; lamp.shadow.normalBias = 0.004; lamp.shadow.radius = 3;
    back.position.set(1.6, 1.8, -4.2); front.position.set(2.4, 1.4, 1.6);
    scene.add(hemi, lamp, lamp.target, back, front);
    this.fx = new FX(scene, cam, this.sounds);
    this.haze = puffLook(this.fx.pm.material);
    this.small = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 600;
    this.lens = new Lens(gl, this.small); this.director = new Director(!this.me, (x, z) => this.height(x, z), () => this.fx.em ?? []);
    const bag = sandbag(); this.fx.bg = bag.shape; this.fx.bm = bag.look;
    this.tweezers = new Tweezers(this); this.drops = new Drops(this); // 仕掛け「ピンセットの救助」「観客が机に物を落とす」
  }

  // カメラがよける物の高さ。土のうは、積み終わる前から、積み終えた高さで数える
  height(x, z) {
    const i = cellIndex(x, z), wall = this.field.walls.some(({ a, b }) => { const dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a.x + dx * k - x, a.z + dz * k - z) < 0.025; }) ? 0.075 : 0;
    const far = DESKS[this.field.desk].big.find((b) => Math.hypot(b[0] - x, b[1] - z) < b[2]);
    return Math.max(i < 0 ? 0 : this.field.H[i], wall, far?.[3] ?? 0);
  }

  // 戦場を替える。地形も絵も明かりも、読み込めた時に一度に入れ替わる。それまでは waiting が true
  setDesk(id) {
    if (this.desk === id) return;
    this.desk = id; this.lay(id);
  }
  get waiting() { return !this.table || this.field.desk !== this.desk; }
  lay(id) {
    const { files, look } = DESKS[id], { lamp, hemi, back, front } = this.lights, base = `${BASE}/table/${files}`;
    const turn = (this.turn = (this.turn ?? 0) + 1), old = () => this.turn !== turn || this.closed; // old = 読み込んでいる間に、また替わった
    const spare = this.spare?.id === id ? this.spare.job : null; if (!spare) this.toss(); this.spare = null; // 先に組み立ててあれば、すぐ入れ替わる
    this.onlay();
    (spare ?? loadTable(base, look)).then((table) => {
      if (old()) return table.dispose();
      this.table?.dispose(); this.table = table; this.drops.clear(); this.field = new Battlefield(id); this.plan = null; this.tweezers.suit(id); if (this.walls) this.applyWalls(this.walls); if (this.lesson) this.lesson.unit = null; // 待つ間に積まれた土のうを移し、練習の行き先は選び直す
      this.scene.add(table.root); table.root.add(tapeEdge(this.field, look.lamp, { CELL, NX, NZ, X0, Z0 }));
      lamp.color.set(look.sun[0]); lamp.intensity = look.sun[1]; lamp.angle = look.sun[2]; lamp.position.set(...look.lamp); lamp.target.position.set(...look.aim);
      lamp.shadow.camera.near = look.far[0]; lamp.shadow.camera.far = look.far[1]; lamp.shadow.camera.updateProjectionMatrix();
      hemi.color.set(look.hemi[0]); hemi.groundColor.set(look.hemi[1]); hemi.intensity = look.hemi[2];
      back.color.set(look.back[0]); back.intensity = look.back[1]; front.color.set(look.front[0]); front.intensity = look.front[1];
      this.haze.tint.value.set(...look.smoke); this.haze.lamp.value.set(...look.lamp);
      this.onlay(); this.laid?.(); // 最初の戦場が置けるまで、load() が待っている
    }).catch(() => { if (!old()) setTimeout(() => { if (!old()) this.lay(id); }, 3000); }); // 通信が切れた時は、読み込み直す
  }
  // 次の試合の戦場を、先に端末へ取っておく
  fetchDesk(id) {
    if (this.fetched?.id === id || this.desk === id) return;
    const job = (this.fetched = { id }); // 取っている途中か、取り終えた戦場
    Promise.all(["desk.bin", "desk.jpg", "props.jpg", "night.jpg"].map((f) => fetch(`${BASE}/table/${DESKS[id].files}${f}`).then((r) => { if (!r.ok) throw new Error("desk"); return r.arrayBuffer(); }))).catch(() => { if (this.fetched === job) this.fetched = null; });
  }

  // 結果の紙を見ている間に、次の戦場を組み立てておく。決着の場面の途中でやると、動きが引っかかる。スマホでは絵の分のメモリーが足りなくなるので、GPU へは送らない
  readyDesk(id) {
    if (this.desk === id || this.spare?.id === id) return;
    this.toss();
    const spare = (this.spare = { id, job: loadTable(`${BASE}/table/${DESKS[id].files}`, DESKS[id].look) });
    spare.job.then((table) => { if (this.spare === spare && !this.small) table.warm(this.gl); }).catch(() => { if (this.spare === spare) this.spare = null; }); // 使う時に、読み込み直す
  }
  toss() { this.spare?.job.then((table) => table.dispose(), () => {}); this.spare = null; } // 使わなくなった、組み立て済みの戦場を捨てる

  async load() {
    await Promise.all([loadSoldier(ASSETS), this.table || new Promise((go) => { this.laid = go; })]);
    this.resize(); this.before = performance.now(); this.ready = true;
    requestAnimationFrame((t) => this.paintOne(t));
  }
  // 1コマ。途中で問題が起きても絵が止まったままにならないよう、描く前に次のコマを予約する。問題は記録に出す（毎コマ続くことがあるので、同じ物は1回だけ）
  paintOne(t) {
    if (this.closed) return;
    requestAnimationFrame((next) => this.paintOne(next));
    const dt = (t - this.before) / 1000; this.before = t;
    try { this.pace(dt); this.draw(Math.min(0.1, Math.max(0, dt))); } catch (e) {
      this.troubles ??= new Set(); if (this.troubles.has(String(e))) return;
      this.troubles.add(String(e)); console.error("kijo_draw_error", e);
    }
  }

  // 重い端末では、描く細かさを少しずつ下げて、動きのなめらかさを守る。
  // 下げても速くならない時（省電力で毎秒30コマに抑えられている等）は、元の細かさに戻して、もう触らない
  pace(dt) {
    if (document.hidden || dt > 0.25 || this.settled) return;
    this.slow = this.slow * 0.97 + dt * 0.03;
    const now = performance.now();
    if (this.slow < 0.024 || now < (this.paced ?? 0)) return;
    if (this.before30 && this.slow > this.before30 * 0.9) { this.sharp = 1; this.settled = true; return this.resize(); }
    if (this.sharp < 0.5) { this.settled = true; return; }
    this.before30 = this.slow; this.paced = now + 3000; this.sharp *= 0.72; this.resize();
  }

  resize() {
    const { width, height } = this.box.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    if (!width || !height) return;
    this.W = width; this.H = height;
    const fine = Math.min(dpr, Math.sqrt((this.small ? 1.5e6 : 3.7e6) / (width * height))) * this.sharp;
    this.gl.setPixelRatio(fine); this.gl.setSize(width, height, false); this.lens.resize(Math.round(width * fine), Math.round(height * fine));
    this.over.width = width * dpr; this.over.height = height * dpr; this.dpr = dpr;
  }

  /* ---------- 位置の変換 ---------- */
  // 机の上の点が、画面のどこに写るか。3つ目はカメラからの奥行き
  screen(x, y, z) {
    POINT.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse);
    const depth = -POINT.z;
    if (depth < 0.05) return null;
    POINT.applyMatrix4(this.cam.projectionMatrix);
    return [((POINT.x + 1) / 2) * this.W, ((1 - POINT.y) / 2) * this.H, depth];
  }
  // その兵士の体が、画面の中に写っているか
  onscreen(u) { const p = this.screen(u.x, u.y + this.tall * 0.5, u.z); return !!p && p[0] > 0 && p[0] < this.W && p[1] > 0 && p[1] < this.H; }
  // 画面の点が指している、机の上の場所
  ground(px, py) {
    const from = this.cam.position, d = POINT.set((px / this.W) * 2 - 1, 1 - (py / this.H) * 2, 0.5).unproject(this.cam).sub(from).normalize();
    return cast(this.field, [from.x, from.y, from.z], [d.x, d.y, d.z]);
  }

  /* ---------- 見せ方 ---------- */
  // lobby = 準備の間、intro = 始まりの紹介、play = 試合、end = 決着（flow は finale.js に渡す { winner, say, done }）
  show(name, info) {
    this.finale?.dispose(); this.finale = null; this.replaying = 0; this.rate = 1; this.marks = name === "play";
    if (name !== "play") { this.aim = null; this.guide = null; this.locked = false; this.hush = 0; } // 狙ったまま時間切れになることがある
    if (name === "lobby") this.reset();
    if (name === "end") this.finale = new Finale(this, info);
    else this.director.set(name === "play" ? (this.me ? "home" : "wide") : name === "lobby" ? "orbit" : name, info);
  }
  cutTo() { this.dark = 1; } // 場面の変わり目。いったん暗くして、明ける
  // 覚えておいた最後の数秒を、もう一度流す
  replay(history, seconds, rate) {
    const end = history.at(-1).t, frames = history.filter((f) => f.t >= end - seconds);
    this.reset(); this.history = history;
    this.frames = frames.map((f, i) => (i ? f : { ...f, events: [] })); this.now = frames[0].t; this.last = frames.at(-1); this.replaying = rate; this.rate = rate;
  }
  // 答え合わせの1場面。命令が動いた（at）少し前から、最後に倒した時（fell。倒していなければ null）の少し後まで
  span(at, fell) {
    const from = at - 0.6, to = fell === null ? at + 3 : fell + 1.2;
    return { length: to - from, frames: this.tape.filter((f) => f.t >= from && f.t <= to) };
  }
  // その場面を流せるか。通信が切れて、途中や倒した所が抜けた場面は流さない（1秒は、push が「抜けた」とみなす間と同じ）
  taped(at, fell) {
    const { frames } = this.span(at, fell);
    return frames[0]?.t <= at && frames.at(-1).t >= (fell ?? at + 1) - 0.1 && frames.every((f, i) => !i || f.t - frames[i - 1].t <= 1);
  }
  // 試合の途中の場面を流す。返り値は、流す秒数。場面が無ければ、何もせずに 0
  clip(at, fell) {
    const { length, frames } = this.span(at, fell); if (!frames.length) return 0;
    this.finale?.dispose(); this.finale = null; this.marks = true; this.alone = {};
    this.replay(frames, length, 1); this.cutTo(); this.director.set("wide"); this.director.focus = null;
    for (const f of frames) this.foresee(f);
    return length + 0.6;
  }
  // 最後の場面に戻す。この後に show("end") で、結果の紙の後ろの場面にする
  endClip() {
    const end = this.tape.at(-1);
    this.reset(); this.marks = false; this.replaying = 0; this.rate = 1;
    if (end) { this.frames = [{ ...end, events: [] }]; this.last = end; this.now = end.t; this.settleAll(); }
  }
  // 結果の画面で開き直すと、兵士の場面はもう届かない。記録で分かる、勝って残った兵士だけを立たせる（置き場所は finale.js）
  stand(side, numbers) {
    for (const number of numbers) { const u = { id: `${side}-${number}`, side, team: TEAM[side], number, x: 0, y: 0, z: 0, yaw: 0, st: "hold", post: "stand", hp: RULES.hp, dead: 0, kick: 0, one: null, to: null }; this.units.set(u.id, u); this.fx.spawn(u); paint(u); }
  }
  // 残りの場面を全部進めて、最後の姿にする
  settleAll() {
    this.replaying = 0; this.quietly = true;
    while (this.frames.length) this.apply(this.frames.shift());
    this.quietly = false; this.tweezers.clear();
    for (const g of this.nades.values()) this.gone(g);
    this.nades.clear(); this.fx.em = [];
    for (const w of this.field.walls) w.busy = false; // 積みかけの土のうの音と砂ぼこりを止める
    for (const u of this.units.values()) if (u.dead) u.skin.t = 9;
  }
  inside(p) { return this.field.play[cellIndex(p.x, p.z)] === 1; }
  list(side) { return [...this.units.values()].filter((u) => !u.dead && (!side || u.side === side)); }

  gone(g) { g.ring?.material.dispose(); this.fx.gone(g); } // 警告の輪の色は、1つごとに作られている

  /* ---------- サーバーから届いた場面 ---------- */
  reset() {
    this.tweezers.clear(); this.drops.clear();
    for (const u of this.units.values()) this.fx.drop(u);
    for (const g of this.nades.values()) this.gone(g);
    this.director.reel.clear(); this.closing = false; this.blast = null; this.slowly = 0; this.at = this.skipped = -1; this.prize = null; this.struck = this.fine = false; // at: 描き終えた場面の時刻
    this.units.clear(); this.nades.clear(); this.pops = []; this.frames = []; this.history = []; this.alone = {}; this.now = null; this.last = null; this.first = false; this.aim = null; this.goals = new Map(); this.guide = null; this.proof = new Proof(); this.shields = [];
    this.walls = null; this.field.walls = []; this.field.remap(); this.fx.clear(); this.fx.em = [];
  }

  push(frame) {
    if (this.last && frame.t < this.last.t) { this.reset(); this.tape = []; } // 次の試合が始まった
    // 隠れたタブでは描画が止まる。通信が切れていた時も同じで、たまった演出は流さず、最新の場面から描き直す
    const skipped = document.hidden || this.frames.length > 40 || (this.last && frame.t - this.last.t > 1);
    if (skipped) { this.frames = []; this.history = []; this.first = false; frame = { ...frame, events: [] }; this.director.reel.forget(frame.t); this.skipped = frame.t; this.proof = new Proof(); this.shields = []; this.onskip(); }
    this.history.push(frame); if (this.history.length > 40) this.history.shift(); // 決着の後に、もう一度見せる分
    if (!this.me) { this.tape.push(frame); if (this.tape.length > 1600) this.tape.shift(); }
    this.frames.push(frame); this.last = frame; this.lastAt = performance.now();
    if (this.now === null || Math.abs(frame.t - DELAY - this.now) > (this.me ? 0.5 : 1)) this.now = frame.t - DELAY;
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
        this.units.set(id, u); this.fx.spawn(u); paint(u);
      }
      if (u.dead && u.lay && dist(u.lay, { x, z }) > 0.01) Object.assign(u, { x, z, y, fly: null }); // 見ていない間に、戻って別の所でまた倒れた
      u.lay = state === "dead" ? { x, z } : null; u.facing = u.to?.yaw ?? u.yaw; // facing: 1つ前の場面の向き。倒れた場面では、もう倒れる向きに変わっている
      Object.assign(u, { st: state, post, hp, from: { x: u.x, z: u.z, y: u.y, yaw: u.yaw }, to: { x, z, y, yaw } });
    }
    for (const u of this.units.values()) if (u.dead && u.st !== "dead") this.revive(u); // ピンセットで戻った。知らせ（back）が届いていなくても、場面だけで分かる
    this.tweezers.set(f.rescue); this.drops.set(f.drops, f.t);
    this.applyWalls(this.walls = f.walls);
    const seen = new Set();
    for (const [id, kind, s, x0, z0, x, z, t, fl, by] of f.nades) {
      seen.add(id);
      const g = this.nades.get(id);
      if (g) { if (g.t < 0 || t > g.fl) g.t = t; continue; }
      const side = SIDES[s], danger = side !== (this.me ?? "blue"); // 赤い輪 = 自分に向けて投げられた物。観戦では橙の物
      this.nades.set(id, { id, kind, side, team: danger ? "o" : "b", x0, z0, y0: SOLDIER.height, x, z, t, fl, by: this.units.get(by), m: null });
      if (kind === "frag") this.director.burst({ x, z }, 2.2); // 落ちる所へ、先に寄る
    }
    for (const [id, g] of this.nades) if (!seen.has(id)) { this.gone(g); this.nades.delete(id); }
    if (!this.first) { this.first = true; this.fx.em = f.smokes.map(([x, z, t]) => ({ x, z, t })); }
    this.drawing = f.t;
    for (const e of f.events) this.play(e);
    if (this.live) for (const u of this.proof.frame(f.t, this.units, this.foes, this.goals, this.field)) this.hidden(u);
    if (this.prize !== null && f.t > this.prize + 0.5) this.prize = null; // 当たった場面を飛ばした。次の狙い撃ちには付けない
    // 見ていない間に倒れた兵士は、演出なしで倒れた姿にする
    for (const u of this.units.values()) if (u.st === "dead" && !u.dead) { Object.assign(u, u.to, { dead: 1, to: null }); u.skin.play("dieB", 0); u.skin.t = 9; paint(u); }
    // どちらかが最後の1人になったら、その兵士の肩越しに見せる
    for (const s of SIDES) {
      const left = this.list(s), foes = this.list(SIDES.find((q) => q !== s));
      if (left.length !== 1 || this.alone[s]) continue;
      this.alone[s] = true;
      if (foes.length) this.director.duel(() => left[0], () => foes.filter((q) => !q.dead).sort((a, b) => dist(a, left[0]) - dist(b, left[0]))[0] ?? foes[0], 4, 3.4);
    }
    this.at = f.t;
    if (!this.replaying && !this.finale) this.onframe(f); // 上の人数や時計は、絵と同じ時に変える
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
    const [name, id, ...a] = e, u = this.units.get(id), fx = this.fx; let plan = name === "back" ? this.saving : null; // plan: この出来事を映すカメラの予定
    if (name === "back" && u?.dead) this.revive(u); // 戻ったのと同じ場面で、また倒れた時
    if (this.quietly && name !== "die") return;
    if (name === "shot" && u) {
      this.shooter = u;
      fx.shot(u, { x: a[0], y: a[1], z: a[2] }, a[3], a[4]); this.table.flash({ x: u.x, y: 0.09, z: u.z }, a[4] ? 0.5 : 0.09);
      if (a[4]) { // 狙い撃ち。当たった時だけ、一瞬止める
        this.struck = a[3] === "body";
        this.fine = this.struck && this.prize !== null && u.side === this.me && this.drawing > this.prize; if (this.fine) this.prize = null; // fine: いま描いたのが、ぴったりだった自分の狙い撃ち
        if (this.struck) { this.table.flash({ x: a[0], y: 0.1, z: a[2] }, 1.2); if (!this.me && this.near && !this.finale && !this.director.calm) this.slowly = 0.55; if (!this.director.calm) { this.freeze = this.fine ? 0.26 : 0.11; this.director.kick = 1; } if (this.fine) this.sounds.play("perfect", { delay: 0.05 }); }
      }
    }
    else if (name === "hit" && u) {
      const lost = (u.shown ?? RULES.hp) - a[0]; u.shown = a[0];
      const by = this.blast && this.now - this.blast.at < 0.15 ? this.blast : this.shooter ?? u, far = Math.max(0.01, dist(u, by));
      if (!(u.reel?.t < 0.15)) u.reel = { t: 0, x: (u.x - by.x) / far, z: (u.z - by.z) / far, deep: this.struck || lost > 1 ? 0.42 : 0.24 };
      fx.hit(u); u.hurtAt = performance.now(); this.sounds.play("hit", { pan: fx.pan(u) });
      this.pops.push({ x: u.x, y: u.y + this.tall * 1.25, z: u.z, text: `-${lost}`, big: this.struck, prize: this.struck && this.fine, side: u.side, t: 0 }); this.struck = this.fine = false;
    }
    else if (name === "die" && u) { u.dead = 0.001; u.die = a[0]; u.st = "dead"; u.to = null; fx.die(u); u.skin.rate = 1.35; u.fade = 0.32; this.fell = { x: u.x, z: u.z }; this.fling(u); this.sounds.play("fall", { pan: fx.pan(u) }); }
    else if (name === "throw" && u) { fx.anim(u, "throw"); this.sounds.play("throw", { pan: fx.pan(u) }); }
    else if (name === "boom") { this.blast = { x: a[0], z: a[1], at: this.now }; for (const q of this.units.values()) if (q.dead && q.fellAt > this.now - 0.15) this.fling(q); fx.boom({ x: a[0], z: a[1] }); this.table.flash({ x: a[0], y: 0.07, z: a[1] }, 3); this.director.burst({ x: a[0], z: a[1] }, 1.4); }
    else if (name === "smoke") fx.smoke({ x: a[0], z: a[1] });
    else if (name === "back" && u) { this.sounds.step(fx.pan(u)); for (let i = 0; i < 8; i++) { const r = (i / 8) * 6.28; fx.puff({ x: u.x, y: 0.01, z: u.z, vx: Math.cos(r) * 0.16, vy: 0.03, vz: Math.sin(r) * 0.16, s: 0.01, gs: 0.06, a: 0.4, life: 0.5, c: [0.78, 0.73, 0.66] }); } } // 置かれた所の、小さなほこり
    else if (name === "shadow") { const q = this.drops.items.get(id); if (q) { const to = { x: q.x, z: q.z }; this.director.follow((plan = { point: () => to, to, peak: q.at, until: q.at + 1.2, back: () => 1.25, sharp: true })); this.sounds.play("throw", { pan: fx.pan(q) }); } }
    else if (name === "crumble") { const w = this.field.walls.find((q) => q.id === id); if (w) fx.crumble(w, a[0]); }
    const live = u && this.live; if (live && name === "shot") this.stopped(u, a);
    const won = live && name === "die" && u.side !== this.me ? this.proof.kill(this.drawing, this.units.get(a[1]), { x: u.x, z: u.z, yaw: u.facing }) : null; // won: 自分の指示が効いて倒した時の一言
    if (!this.replaying && !this.finale) this.director.tell(plan, () => this.onevent(name, { unit: u, args: a, id, won }));
  }

  /* ---------- 自分の指示が効いた印（proof.js） ---------- */
  get live() { return !!this.me && this.marks && !this.quietly && !this.replaying && !this.finale; } // 対戦する人の、いま進んでいる試合
  get foes() { return this.list(SIDES.find((s) => s !== this.me)); }
  // 引っぱって動かした兵士が、物の陰に着いた。腰を落として止まる
  hidden(u) {
    u.sit = 0; this.shields.push({ u, kind: "cover", text: "隠れた", t: 0 }); this.sounds.play("bag", { gain: 0.5, pan: this.fx.pan(u) });
    for (let i = 0; i < 6; i++) { const r = (i / 6) * 6.28; this.fx.puff({ x: u.x, y: 0.008, z: u.z, vx: Math.cos(r) * 0.13, vy: 0.03, vz: Math.sin(r) * 0.13, s: 0.008, gs: 0.06, a: 0.45, life: 0.45, c: [0.78, 0.73, 0.66] }); }
  }
  // 敵の弾を、物が止めた。守られた兵士がいれば、当たった所に火花と盾を出す
  stopped(by, [x, y, z, what]) {
    const u = by.side !== this.me && what === "wall" ? this.proof.block(this.drawing, by, { x, z }, this.list(this.me)) : null;
    if (!u) return;
    this.shields.push({ u, kind: "block", text: "防いだ", x, y, z, t: 0 });
    for (let i = 0; i < 7; i++) { const r = (i / 7) * 6.28; this.fx.puff({ x, y: Math.max(0.01, y), z, vx: Math.cos(r) * 0.22, vy: 0.12 + (i % 3) * 0.08, vz: Math.sin(r) * 0.22, s: 0.007, gs: -0.01, add: 1, a: 1, life: 0.28, c: [2.6, 1.9, 0.8], in: 0 }); }
  }

  // 倒れた兵士が、ピンセットで戻った。倒れた時に付けた物を全部外し、置かれた所から始める
  revive(u) {
    this.tweezers.release(u);
    Object.assign(u, u.to, { dead: 0, die: null, fly: null, fellAt: 0, one: null, kick: 0, shown: u.hp, hurtAt: 0, walked: null });
    u.skin.root.rotation.set(0, u.yaw, 0); u.skin.play("kneel", 0.2); paint(u);
    this.alone[u.side] = false;
  }
  // ピンセットが倒れた兵士の上に来た。人数が動いた一発を見せ終わってから、カメラを向けて知らせる（tweezers.js が呼ぶ）
  lifting(u) {
    this.director.follow((this.saving = { from: { x: u.x, z: u.z }, ...this.tweezers.plan() }));
    if (!this.replaying && !this.finale) this.director.tell(this.saving, () => this.onevent("lift", { unit: u, args: [], id: u.id }));
  }

  // 手榴弾で倒れた兵士は、おもちゃの兵士らしく宙を舞う。絵だけの動きで、勝ち負けには関わらない
  fling(u) {
    u.fellAt = this.now;
    const b = this.blast, d = b && dist(u, b);
    if (this.quietly || this.director.calm || !b || this.now - b.at > 0.15 || d > REACH) return;
    const k = 0.42 / Math.max(0.05, d), up = 0.95 + Math.random() * 0.35;
    u.fly = { vx: (u.x - b.x) * k + (Math.random() - 0.5) * 0.1, vz: (u.z - b.z) * k + (Math.random() - 0.5) * 0.1, vy: up, spin: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 4) };
  }
  // 宙を舞う兵士を進める。物にぶつかったらその手前に落ち、上に乗れる高さなら乗る
  soar(u, dt) {
    const f = u.fly, x = u.x + f.vx * dt, z = u.z + f.vz * dt, i = cellIndex(x, z), floor = i < 0 ? 0 : this.field.H[i];
    if (floor < u.y + 0.01 && this.inside({ x, z })) { u.x = x; u.z = z; f.floor = floor; } else { f.vx *= -0.2; f.vz *= -0.2; }
    f.vy -= 3.4 * dt; u.y += f.vy * dt; u.yaw += f.spin * dt;
    if (u.y > (f.floor ?? 0) || f.vy > 0) return;
    u.y = f.floor ?? 0; f.vy *= -0.3; f.vx *= 0.45; f.vz *= 0.45; f.spin *= 0.3;
    if (f.vy < 0.12) u.fly = null;
  }

  // 届いたばかりの場面から、少し先に起きることを知る。撃つ兵士と倒れる兵士へ、起きる前にカメラを向けておく（観戦だけ。room.js が、場面をその分だけ遅らせて渡す）
  foresee(f) {
    const { reel, calm } = this.director, at = (id) => { const r = f.units.find((u) => u[0] === id); return r && { id, side: SIDES[r[1]], x: r[2], z: r[3], y: r[4], yaw: r[5] }; };
    if (!this.near || (calm && this.replaying)) return;
    const died = f.events.filter((e) => e[0] === "die"), sniped = f.events.find((e) => e[0] === "shot" && e[6] && e[5] === "body");
    const last = died.findLast(([, id]) => { const side = f.units.find((u) => u[0] === id)?.[1]; return f.units.every((u) => u[1] !== side || u[6] === "dead"); }); // 試合を決めた一発で倒れた兵士
    for (const e of calm ? died.filter((d) => d === last) : died) { // 動きを減らす設定では、試合を決めた一発だけに寄る。head: 倒れた時に、頭がある所
      const [, id, clip, by] = e, p = at(id), way = clip === "dieB" ? -0.1 : 0.1;
      if (p) reel.book({ ...p, t: f.t, last: e === last, blown: !calm && blown(f, p), by: by ? at(by) : null, head: { x: p.x + Math.sin(p.yaw) * way, z: p.z + Math.cos(p.yaw) * way } });
    }
    if (sniped && !died.length && !calm) reel.book({ t: f.t, x: sniped[2], z: sniped[4], y: this.field.floor(sniped[2], sniped[4]), by: at(sniped[1]) }, true);
  }

  advance(dt) {
    for (const u of this.units.values()) {
      if (u.fly) this.soar(u, dt);
      if (u.fade > 0 && (u.fade -= dt) <= 0) paint(u); // 倒れ始めてから色を沈める。先に色だけ変わると、立ったまま止まって見える
    }
    if (this.now === null) return;
    const lag = this.replaying || this.finale ? 0 : this.serverTime() - DELAY - this.now;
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

  // 見せ場では、時間をゆっくり進めたり、止めたりする。遅れた分は、その後に少しずつ取り戻す（advance）。
  // ここと advance・push を変えて遅れが増えたら、スマホへ知らせるのを待つ長さ（../src/fans.js の SEEN）も測り直す
  stretch(real) {
    let dt = real * this.rate;
    if (this.slowly > 0 && !this.finale) { this.slowly -= real; dt *= 0.35; } // 観戦では、狙い撃ちが当たった瞬間をゆっくり見せる
    if (this.freeze > 0) { this.freeze -= real; dt = 0; }
    if (this.held && !this.finale && this.last && this.now >= this.last.t) dt = 0; // 作戦タイム。届いている場面を描き終えた所で、兵士も煙も止める（カメラだけは動く）
    return dt;
  }

  draw(real) {
    const dt = this.stretch(real); this.director.near = this.near;
    this.finale?.update(real);
    this.advance(dt); this.ontick();
    this.fx.quiet = this.quiet; this.dark = ["intro", "wide"].includes(this.director.mode) && !this.units.size ? 1 : Math.max(0, (this.dark ?? 0) - real * 2.6); // 兵士が届くまでは、幕を開けない
    if (this.onopen && this.dark < 1 && !this.waiting) { this.onopen(); this.onopen = null; }
    this.director.clock = this.now ?? 0;
    const focus = this.director.update(this.cam, real, this.list(), this.W / this.H, this.fx.shake);
    this.approach();
    this.grow(real);
    this.haze.thin.value += ((this.director.clouded ? 0.22 : 1) - this.haze.thin.value) * Math.min(1, real * 7); // 倒れる所が煙の中の時は、煙を薄くする
    for (const w of this.field.walls) if (w.busy) this.fx.work(w, dt);
    this.fx.update(dt, { F: this.field, u: [...this.units.values()], gr: [...this.nades.values()] });
    this.rock(real);
    this.tweezers.update(dt); if (this.now !== null) this.drops.update(this.now);
    if (this.finale) for (const g of this.nades.values()) if (g.ring) g.ring.visible = false; // 決着の場面では、操作のための輪は出さない
    this.scene.updateMatrixWorld(true);
    this.table.update(this.cam, real);
    const foe = this.aim?.foe && this.units.get(this.aim.foe), at = foe && !foe.dead && this.screen(foe.x, foe.y + this.tall * 0.5, foe.z);
    this.hush = Math.max(0, Math.min(1, (this.hush ?? 0) + (at ? real * 5 : -real * 6))); if (at) this.spot = at;
    this.lens.render(this.scene, this.cam, { focus, blur: this.director.mode === "home" ? 0.25 : 0.75, punch: this.director.calm ? 0 : Math.max(0, this.fx.shake - 0.4), fade: this.dark, spot: this.hush > 0 && this.spot ? [this.spot[0] / this.W, 1 - this.spot[1] / this.H, this.hush * 0.72] : null });
    this.pen.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.pen.clearRect(0, 0, this.W, this.H);
    if (this.marks) { this.drawGoals(); this.drawMarks(); this.drawPops(real); this.drawShields(real); this.drawLesson(); this.drawGuide(); this.drawAim(); if (!this.me && this.near && !this.replaying) this.drawMap(); }
    else if (this.finale?.step === 0) { this.pops = this.pops.filter((p) => p.prize); this.drawPops(real); } // 最後の一発がぴったりだった時の、金の輪だけは見せる
  }

  // 決着の一発へ寄り始めたことを、1試合に1回だけ知らせる
  approach() { if (!this.closing && this.director.film?.men.some((p) => p.last)) { this.closing = true; this.onlast(); } }

  // 弾が当たった兵士は、撃たれた向きへ、台座ごと傾いて戻る
  rock(dt) {
    for (const u of this.units.values()) {
      const r = u.reel, { rotation, quaternion } = u.skin.root;
      if (!r) continue;
      r.t += dt; rotation.set(0, u.yaw, 0);
      const k = r.t / 0.3; if (k >= 1 || u.dead) { u.reel = null; continue; }
      const a = r.deep * (k < 0.2 ? k / 0.2 : (1 - (k - 0.2) / 0.8) * Math.cos((k - 0.2) * 7)) * (this.director.calm ? 0.4 : 1);
      quaternion.premultiply(TILT.setFromAxisAngle(AXIS.set(r.z, 0, -r.x), a));
    }
  }

  // 操作する画面では、机の全体を見下ろすので兵士が小さい。絵だけを大きくして、だれがどこにいるかを読めるようにする（当たりの計算は変わらない）
  grow(dt) {
    const want = this.me && this.marks ? (this.W < this.H ? 1.32 : this.H < 500 ? 1.6 : 1.42) : 1;
    this.size += (want - this.size) * Math.min(1, dt * 4);
    for (const u of this.units.values()) {
      const k = this.high(u) / 1.85, { scale } = u.skin.root; scale.setScalar(k); // 1.85 は、元の人形の背の高さ
      if (u.sit >= 0 && u.sit < 0.32 && !this.director.calm) { u.sit += dt; const low = Math.sin(Math.min(1, u.sit / 0.32) * Math.PI) * 0.2; scale.set(k * (1 + low * 0.5), k * (1 - low), k * (1 + low * 0.5)); } // 物の陰に着いた時、ぐっと沈んで戻る
    }
  }
  get tall() { return SOLDIER.height * this.size; }
  // 縦長の画面では、奥にいる敵が小さくなりすぎるので、敵だけもう少し大きく描く
  high(u) { return this.tall * (this.me && this.marks && this.W < this.H && u.side !== this.me ? 1.2 : 1); }

  /* ---------- 兵士の印・下見・照準 ---------- */
  // 物の陰にいても見失わないよう、頭の上にいつも印を出す。自分の兵士は番号つきで大きく
  drawMarks() {
    const g = this.pen, now = performance.now(), calls = [], tags = [], blocks = this.fans.size ? [...this.covers(), ...(this.mapAt ? [this.mapAt] : [])] : []; // blocks: 名札と吹き出しを重ねない所
    const state = { aim: this.aim, guide: this.guide, lost: this.lost };
    const rows = [];
    for (const u of this.list().sort((a, b) => a.z - b.z)) {
      const p = this.screen(u.x, u.y + this.high(u) * (u.post === "prone" ? 0.45 : u.post === "duck" ? 0.72 : 1.08), u.z);
      if (!p) continue;
      const own = u.side === this.me, mark = own || !this.me ? null : markOf(u.id, state), size = Math.max(own ? 9 : 6, (this.H * (own ? 0.0125 : this.me ? 0.0095 : 0.0175)) / Math.sqrt(p[2])) * (mark === "aim" || mark === "hit" ? 1.35 : 1), tip = own || !this.me ? 1.35 : mark === "aim" ? 2.3 : mark === "hit" ? 1.95 : 1, rise = size * (1 + tip) + 6, down = below(p[1] - rise, this.screen(u.x, u.y, u.z)?.[1] ?? p[1], this.brim), y = p[1] - size + down; // rise: 印の先から、体力の目盛りの上まで
      if (down !== null) rows.push({ u, p, own, mark, size, tip, y });
    }
    const round = rows.filter((r) => r.own || !this.me), slides = apart(round.map((r) => ({ x: r.p[0], y: r.y, r: r.size }))); // 番号札どうしが重なる時は、横へずらす。急に飛ばないよう、少しずつ
    round.forEach((r, i) => { const { u } = r; u.slide = (u.slide ?? slides[i]) + (slides[i] - (u.slide ?? slides[i])) * 0.25; r.p[0] += u.slide; });
    for (const { u, p, own, mark, size, tip, y } of rows) {
      const c = this.cam.position;
      if (mark === "aim" || mark === "hit") this.foeMark(mark, p[0], y - size * 0.35, size);
      g.globalAlpha = mark === "out" ? 0.4 : !mark && this.field.ray(c.x, c.y, c.z, u.x, u.y + SOLDIER.height * 0.5, u.z) < 0.98 ? (this.me ? 0.62 : 0.34) : 1; // 物の陰にいる兵士の印は、薄くする
      g.fillStyle = now - (u.hurtAt ?? 0) < 160 ? WHITE : COLOR[u.side]; g.strokeStyle = "#0b0f12"; g.lineWidth = 2;
      g.beginPath();
      if (own || !this.me) g.arc(p[0], y - size * 0.35, size, 0, 7); else { g.moveTo(p[0] - size, y - size); g.lineTo(p[0] + size, y - size); g.lineTo(p[0], y + size * 0.5); g.closePath(); }
      g.stroke(); g.fill();
      if (own || !this.me) this.text(String(u.number), p[0], y - size * 0.35, size * 1.35, "#0b0f12");
      const w = size * 0.62, top = y - size * tip - 6; // 残り体力
      for (let i = 0; i < RULES.hp; i++) { g.fillStyle = i < u.hp ? WHITE : "#0009"; g.fillRect(p[0] + (i - RULES.hp / 2) * (w + 2) + 1, top, w, Math.max(4, size * 0.3)); }
      // 推しの人の名前。声援が届いている間は、金色の輪が広がる
      const fans = !this.me && !u.dead && this.fans.get(`${u.side}-${u.number}`);
      if (fans) {
        const t = fans.length > 2 ? `${fans[0]} ほか${fans.length - 1}人` : fans.join("・"), s = this.stamp(t, "#0b0f12", 0), k = Math.max(15, size * 1.05) / s.size, wide = s.c.width * k, tall = Math.max(15, size * 1.05) * 1.25, on = Math.max(0, 1 - (now - (u.cheerAt ?? -9e9)) / 700);
        const marks = rows.filter((r) => r.u !== u).map((r) => [r.p[0] - r.size, r.y - r.size * r.tip - 6, r.size * 2, r.size * (r.tip + 0.65) + 6]);
        const put = placeTag({ x: p[0], y: y - size * 0.35, r: size, top }, wide + 8, tall, { blocks, taken: [...tags, ...this.said.filter((c) => c.u !== u).map((c) => c.rect)], marks, W: this.W, last: u.spot }), at = put?.at; u.spot = put?.spot ?? 0;
        if (at) { tags.push(at); g.fillStyle = on ? GOLD : "#fff6e0"; g.beginPath(); g.roundRect(...at, 4); g.fill(); g.drawImage(s.c, at[0] + 4, at[1] + tall / 2 - (s.c.height * k) / 2 + tall * 0.03, wide, s.c.height * k); }
        if (on) { g.globalAlpha = on; g.strokeStyle = GOLD; g.lineWidth = 3; g.beginPath(); g.arc(p[0], y - size * 0.35, size * (1.2 + (1 - on) * (this.director.calm ? 0.3 : 1.6)), 0, 7); g.stroke(); }
        const said = (now - (u.cheerAt ?? -9e9)) / CHEER; // 声援の吹き出し。名札の上に、送った人の名前と一緒に出す
        if (said < 1) calls.push(this.callOf(u, p[0], (put?.spot < 3 ? at[1] : put ? top : top - tall - 5) - 8, said));
      }
      g.globalAlpha = 1;
    }
    this.said = chooseCalls(calls, blocks, tags); for (const c of this.said) this.drawCall(c); // 吹き出しは、ほかの兵士の印に隠れないよう、最後に描く
  }
  // 敵の印の周り。いま押せば狙える敵は、金色の照準。引っぱっている先から撃てる敵は、白い四つ角の枠。色が見分けられなくても、形で分かる
  foeMark(mark, x, y, size) {
    const g = this.pen, r = size * 1.5, line = () => { for (const [color, width] of [["#0b0f12", 6], [mark === "aim" ? GOLD : WHITE, 3]]) { g.strokeStyle = color; g.lineWidth = width; g.stroke(); } };
    g.lineCap = "butt"; g.beginPath();
    if (mark === "aim") for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; g.moveTo(x + Math.cos(a + 0.35) * r, y + Math.sin(a + 0.35) * r); g.arc(x, y, r, a + 0.35, a + Math.PI / 2 - 0.35); g.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); g.lineTo(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 1.3); }
    else for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.moveTo(x + i * r * 0.45, y + j * r); g.lineTo(x + i * r, y + j * r); g.lineTo(x + i * r, y + j * r * 0.45); }
    line();
  }
  // 狙っている間に、物の陰に入られた
  get lost() { const foe = this.units.get(this.aim?.foe), by = this.units.get(this.aim?.by); return !!foe && !!by && this.field.visible(by.x, by.z, by.post, foe) <= 0; }
  callOf(u, x, y, said) {
    const size = Math.max(20, this.H * 0.036), a = this.stamp(u.call.name, "#5a4300", 0), b = this.stamp(u.call.word, "#0b0f12", 0), ka = (size * 0.62) / a.size, kb = size / b.size, w = Math.max(a.c.width * ka, b.c.width * kb) + 14, h = size * 1.95;
    return { u, x, said, size, a, b, ka, kb, rect: [Math.max(6, Math.min(this.W - w - 6, x - w / 2)), y - h, w, h] };
  }
  drawCall({ x, said, size, a, b, ka, kb, rect: [left, top, w, h] }) {
    const g = this.pen, pop = this.director.calm ? 1 : Math.min(1, 0.7 + said * 5);
    g.save(); g.globalAlpha = Math.min(1, (1 - said) * 5); g.translate(x, top + h); g.scale(pop, pop); g.translate(-x, -top - h);
    g.fillStyle = GOLD; g.strokeStyle = "#0b0f12"; g.lineWidth = 3; g.beginPath(); g.roundRect(left, top, w, h, 9); g.stroke(); g.fill(); g.beginPath(); g.moveTo(x - 8, top + h - 1); g.lineTo(x + 8, top + h - 1); g.lineTo(x, top + h + 7); g.fill();
    g.drawImage(a.c, left + (w - a.c.width * ka) / 2, top + size * 0.4 - (a.c.height * ka) / 2, a.c.width * ka, a.c.height * ka); g.drawImage(b.c, left + (w - b.c.width * kb) / 2, top + size * 1.26 - (b.c.height * kb) / 2, b.c.width * kb, b.c.height * kb); g.restore();
  }
  // 声援が届いた。同じ兵士の吹き出しは、読めるように、0.7秒は替えない
  cheer({ side, number }, word, name) {
    const u = [...this.units.values()].find((v) => v.side === side && v.number === number), now = performance.now();
    if (!u || u.dead || !this.marks || now - (u.cheerAt ?? -9e9) < 700) return;
    u.cheerAt = now; u.call = { word, name };
  }

  // 左下の小さな図。机を真上から見た形で、兵士の場所と、いま映している所を見せる。向きは観戦のカメラに合わせる（左が青、右が橙）
  drawMap() {
    const g = this.pen, f = this.field, cut = (this.plan ??= this.mapOf()), w = Math.max(110, Math.min(this.W * 0.17, this.H * 0.3)), k = w / cut.c.width, h = cut.c.height * k, x0 = Math.max(12, this.W * 0.016), y0 = this.H - h - Math.max(14, this.H * 0.03);
    const at = (p) => [x0 + ((cut.z1 - p.z) / CELL) * k, y0 + ((p.x - cut.x0) / CELL) * k];
    this.mapAt = [x0 - 6, y0 - 6, w + 12, h + 12]; g.globalAlpha = 0.86; g.fillStyle = "#0b1014"; g.beginPath(); g.roundRect(...this.mapAt, 6); g.fill(); g.drawImage(cut.c, x0, y0, w, h); g.globalAlpha = 1;
    for (const b of f.walls) { const p = at(b.a), q = at(b.b); g.strokeStyle = "#e8cf9b"; g.lineWidth = Math.max(2, w * 0.018); g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); }
    const eye = this.director.at, [cx, cy] = at({ x: Math.max(cut.x0, Math.min(cut.x1, eye.x)), z: Math.max(cut.z0, Math.min(cut.z1, eye.z)) }); // 映している所の輪は、寄っているほど小さい
    const r = Math.max(w * 0.09, Math.min(w * 0.34, (this.director.eye.distanceTo(eye) * 0.3 / CELL) * k));
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); g.fillStyle = "#ffffff1f"; g.strokeStyle = WHITE; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.stroke(); g.restore();
    for (const u of this.units.values()) { const [x, y] = at(u); g.globalAlpha = u.dead ? 0.4 : 1; g.fillStyle = u.dead ? "#8a8a8a" : COLOR[u.side]; g.strokeStyle = "#0b0f12"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, Math.max(3.5, w * 0.022), 0, 7); g.fill(); g.stroke(); }
    g.globalAlpha = 1;
  }
  // 机の形を1回だけ絵にする。歩ける所は茶色、置いてある物は明るい色
  mapOf() {
    const { play, base } = this.field; let c0 = NX, c1 = 0, r0 = NZ, r1 = 0;
    for (let i = 0; i < NX * NZ; i++) if (play[i]) { const c = i % NX, r = Math.floor(i / NX); c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r); }
    const c = document.createElement("canvas"); c.width = r1 - r0 + 1; c.height = c1 - c0 + 1;
    const g = c.getContext("2d");
    for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) { const i = r * NX + q, tall = base.H[i]; g.fillStyle = !play[i] && tall < 0.03 ? "#1a1512" : tall < 0.03 ? "#5b3a26" : tall < 0.09 ? "#a8906c" : "#d8c9a4"; g.fillRect(r1 - r, q - c0, 1, 1); }
    return { c, x0: X0 + c0 * CELL, x1: X0 + (c1 + 1) * CELL, z0: Z0 + r0 * CELL, z1: Z0 + (r1 + 1) * CELL };
  }

  // 自分の兵士が、いまどこへ向かっているか
  drawGoals() {
    const g = this.pen;
    for (const [id, to] of this.goals) {
      const u = this.units.get(id);
      if (!u || u.dead) continue;
      const a = this.screen(u.x, 0.006, u.z), b = this.screen(to.x, 0.006, to.z);
      if (!a || !b) continue;
      g.globalAlpha = 0.55; g.strokeStyle = COLOR[this.me]; g.lineWidth = 2.5; g.setLineDash([3, 7]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]);
      this.ring(to.x, to.z, 0.03, COLOR[this.me], 2.5); g.globalAlpha = 1;
    }
  }

  // 受けた傷の数字。狙い撃ちは大きく
  drawPops(dt) {
    for (const p of this.pops) {
      p.t += dt;
      const q = this.screen(p.x, p.y, p.z), g = this.pen, k = Math.min(1, p.t / 0.12);
      if (!q) continue;
      if (p.prize && p.t < 0.6) { // ぴったりのごほうび。当たった所から、金色の輪と光の筋が広がる
        const e = 1 - (1 - p.t / 0.6) ** 3, r = this.H * (this.director.calm ? 0.08 : 0.03 + 0.15 * e), cy = q[1] + this.H * 0.03;
        g.globalAlpha = 1 - p.t / 0.6; g.strokeStyle = GOLD; g.lineWidth = 10 * (1 - e) + 2; g.beginPath(); g.arc(q[0], cy, r, 0, 7); g.stroke(); g.beginPath();
        for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; g.moveTo(q[0] + Math.cos(a) * r * 1.12, cy + Math.sin(a) * r * 1.12); g.lineTo(q[0] + Math.cos(a) * r * 1.45, cy + Math.sin(a) * r * 1.45); }
        g.stroke(); g.globalAlpha = 1;
      }
      const size = Math.max(p.big ? 34 : 17, this.H * (p.big ? 0.062 : 0.03) / Math.sqrt(q[2])) * (p.big ? 1.7 - 0.7 * k : 1), side = size * 0.7, x = Math.min(this.W - side, Math.max(side, q[0])), y = Math.max(this.brim + side + 34, this.me && p.big ? this.H * (this.W < this.H ? 0.32 : 0.46) : 0, q[1] - 22) - p.t * 34; // 画面の端と、上に出る字幕・見出しに隠れない所へ寄せる
      const s = this.stamp(p.text, p.big ? GOLD : WHITE, 1), z = size / s.size;
      g.globalAlpha = Math.min(1, (1.1 - p.t) * 3); g.drawImage(s.c, x - (s.c.width * z) / 2, y - (s.c.height * z) / 2, s.c.width * z, s.c.height * z); g.globalAlpha = 1;
    }
    this.pops = this.pops.filter((p) => p.t < 1.05);
  }

  // 自分の指示が効いた印。緑の盾と短い言葉。「隠れた」は兵士の横に、「防いだ」は弾が当たった所に出す
  drawShields(dt) {
    const g = this.pen, size = Math.max(15, Math.min(26, this.H * 0.022)), calm = this.director.calm;
    for (const s of this.shields) {
      s.t += dt; const { u } = s, p = s.kind === "block" ? this.screen(s.x, s.y, s.z) : this.screen(u.x, u.y + this.tall * 0.6, u.z);
      if (!p || u.dead) { s.t = 9; continue; }
      const pop = calm ? 1 : s.t < 0.1 ? 0.5 + s.t * 7 : Math.max(1, 1.2 - (s.t - 0.1) * 2), text = this.stamp(s.text, "#a9f5c8", 1), k = size / text.size, wide = size * 1.5 + text.c.width * k, x = Math.max(wide / 2 + 4, Math.min(this.W - wide / 2 - 4, p[0] + (s.kind === "block" ? 0 : (p[0] > this.W * 0.7 ? -1 : 1) * (wide / 2 + size)))), y = Math.max(this.brim + size * 2, p[1] - (s.kind === "block" ? size * 1.4 : 0) - (calm ? 0 : s.t * 10));
      g.save(); g.globalAlpha = Math.min(1, (LIFE[s.kind] - s.t) * 4); g.translate(x - wide / 2 + size * 0.7, y); g.scale(pop, pop);
      g.beginPath(); g.moveTo(0, -size * 0.8); g.lineTo(size * 0.62, -size * 0.52); g.lineTo(size * 0.62, size * 0.05); g.quadraticCurveTo(size * 0.55, size * 0.62, 0, size * 0.88); g.quadraticCurveTo(-size * 0.55, size * 0.62, -size * 0.62, size * 0.05); g.lineTo(-size * 0.62, -size * 0.52); g.closePath();
      g.lineJoin = "round"; g.strokeStyle = "#0b0f12"; g.lineWidth = 6; g.stroke(); g.fillStyle = "#7fe0a7"; g.fill(); g.strokeStyle = WHITE; g.lineWidth = 2; g.stroke(); g.restore();
      g.globalAlpha = Math.min(1, (LIFE[s.kind] - s.t) * 4); g.drawImage(text.c, x - wide / 2 + size * 1.5, y - (text.c.height * k) / 2, text.c.width * k, text.c.height * k); g.globalAlpha = 1;
    }
    this.shields = this.shields.filter((s) => s.t < LIFE[s.kind]);
  }

  // 初めての人への手本。まだ一度も動かしていない間、指が兵士を物の陰まで引っぱって見せる。lesson は room.js が {} を入れ、動かしたら消す。from は、初めて描いた時刻
  drawLesson() {
    if (!this.lesson || this.guide || this.armed || this.waiting || !this.last) return; // 道具を持っている間は「投げる場所を押す」の案内に譲る
    const mine = this.list(this.me), foes = this.list(SIDES.find((s) => s !== this.me));
    if (!mine.length || !foes.length) return;
    this.lesson.from ??= performance.now(); // 戦場の読み込みを待った時間は、数えない
    if (performance.now() - this.lesson.from > LESSON) { this.lesson = null; return; } // ずっと出していると、戦場をふさぐ
    if (!this.lesson.unit || this.lesson.unit.dead) {
      const way = lessonOf(this.field, mine, foes, this.cam.position); if (!way) { this.lesson = null; return; }
      this.lesson = { ...this.lesson, ...way };
    }
    const { unit, to } = this.lesson, g = this.pen, k = ((performance.now() - this.lesson.from) / 1900) % 1, go = Math.max(0, Math.min(1, (k - 0.15) / 0.6)), e = go * go * (3 - 2 * go);
    const a = this.screen(unit.x, unit.y + 0.06, unit.z), b = this.screen(to.x, 0.006, to.z);
    if (!a || !b) return;
    const x = a[0] + (b[0] - a[0]) * e, y = a[1] + (b[1] - a[1]) * e;
    this.ring(unit.x, unit.z, 0.05, GOLD, 3); this.ring(to.x, to.z, 0.045, GOLD, 3, "#ffd34d33");
    g.strokeStyle = GOLD; g.lineWidth = 4; g.lineCap = "round"; g.setLineDash([2, 9]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
    g.globalAlpha = k > 0.88 ? (1 - k) / 0.12 : 1; // 指先
    g.fillStyle = "#fff"; g.strokeStyle = "#0b0f12"; g.lineWidth = 3; g.save(); g.translate(x, y); g.rotate(-0.35); g.beginPath(); g.roundRect(-9, -4, 18, 46, 9); g.fill(); g.stroke(); g.beginPath(); g.arc(0, 5, go > 0 && go < 1 ? 15 : 9, 0, 7); g.lineWidth = 2; g.strokeStyle = "#ffffffcc"; g.stroke(); g.restore();
    const low = Math.max(a[1], b[1]) + 62; // 横向きのスマホでは、下のボタンの帯に沈むので、行き先の右に出す
    g.globalAlpha = 1; if (low < this.H - 90) this.tag("引っぱって、物の陰で離す", (a[0] + b[0]) / 2, low); else this.tag("引っぱって、物の陰で離す", Math.max(a[0], b[0]) + 130, b[1]);
  }

  text(t, x, y, size, color) {
    const s = this.stamp(t, color, 0), k = size / s.size;
    this.pen.drawImage(s.c, x - (s.c.width * k) / 2, y + size * 0.06 - (s.c.height * k) / 2, s.c.width * k, s.c.height * k);
  }
  // 文字は先に絵にしておき、大きさを変えて貼る。遠近で毎コマ大きさが変わる文字をそのまま書くと、字形を毎回作り直して、コマ数が大きく落ちる
  stamp(t, color, edge) {
    const key = `${t}|${color}|${edge}`, found = this.stamps.get(key);
    if (found) return found;
    const size = 64, font = `900 ${size}px "Noto Sans JP", sans-serif`, c = document.createElement("canvas"), g = c.getContext("2d");
    g.font = font; c.width = Math.ceil(g.measureText(t).width + size * 0.5); c.height = Math.ceil(size * 1.6);
    g.font = font; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
    if (edge) { g.strokeStyle = "#0b0f12"; g.lineWidth = size * 0.2; g.strokeText(t, c.width / 2, c.height / 2); }
    g.fillStyle = color; g.fillText(t, c.width / 2, c.height / 2);
    const made = { c, size }; this.stamps.set(key, made); return made;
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
      const open = foes.filter((f) => !this.field.covered(q.to.x, q.to.z, f)); // 撃たれる向きを、赤い線で見せる
      g.strokeStyle = "#ff5a3c"; g.lineWidth = 3; g.globalAlpha = 0.85;
      for (const f of open) { const k = Math.min(0.5, 0.16 / Math.max(0.01, dist(q.to, f))), a = this.screen(q.to.x + (f.x - q.to.x) * k * 0.3, 0.01, q.to.z + (f.z - q.to.z) * k * 0.3), b = this.screen(q.to.x + (f.x - q.to.x) * k, 0.01, q.to.z + (f.z - q.to.z) * k); if (a && b) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); } }
      g.globalAlpha = 1;
      this.tag(`${q.hits.size ? `${q.hits.size}人を撃てる` : "撃てる敵なし"}・${!open.length ? "敵から見えない" : open.length === foes.length ? "丸見え" : `${open.length}人に見られる`}`, p[0], p[1] - this.H * 0.085);
    }
    if (q.kind === "frag" && q.at) { this.ring(q.at.x, q.at.z, FRAG.radius, q.ok ? GOLD : "#999", 3, q.ok ? "#ffd34d33" : "#9993"); this.ring(q.at.x, q.at.z, FRAG.near, q.ok ? "#ff5a3c" : "#999", 2); if (q.why || q.own) this.note(q.at, q.why ?? "味方も巻き込む！"); }
    if (q.kind === "smoke" && q.at) { this.ring(q.at.x, q.at.z, 0.17, q.ok ? WHITE : "#999", 3, "#ffffff44"); if (q.why) this.note(q.at, q.why); }
    if (q.kind === "wall" && q.a) {
      const a = this.screen(q.a.x, 0.03, q.a.z), b = this.screen(q.b.x, 0.03, q.b.z);
      g.lineCap = "round"; g.strokeStyle = "#0b0f12"; g.lineWidth = 18; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.strokeStyle = q.ok ? "#e8cf9b" : "#999"; g.lineWidth = 13; g.stroke();
      if (q.why) this.note({ x: (q.a.x + q.b.x) / 2, z: (q.a.z + q.b.z) / 2 }, q.why);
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
    // late: ぴったりを過ぎてから、狙いが解けるまでの進み具合（0〜1）
    const over = SNIPE.close + SNIPE.perfect, late = Math.min(1, Math.max(0, (held - over) / (SNIPE.giveUp - over)));
    return { ...a, held, late, close:Math.min(1, Math.max(0, held / SNIPE.close)), perfect: held >= SNIPE.close - 0.1 && held <= SNIPE.close + SNIPE.perfect };
  }
  drawAim() {
    const a = this.aimState(), foe = a && this.units.get(a.foe), by = a && this.units.get(a.by);
    if (!foe || foe.dead) return;
    const lost = this.lost;
    const p = this.screen(foe.x, foe.y + this.tall * 0.5, foe.z), q = by && this.screen(by.x, by.y + this.tall * 0.6, by.z), g = this.pen, r = Math.max(26, this.H * 0.04), color = lost ? "#8d9296" : a.perfect ? GOLD : WHITE;
    if (!p) return;
    if (q) { g.strokeStyle = "#ffffff88"; g.lineWidth = 2; g.setLineDash([4, 6]); g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(p[0], p[1]); g.stroke(); g.setLineDash([]); }
    g.globalAlpha = 1 - a.late * 0.75; // 過ぎた後は、輪がまた開きながら薄れていく
    for (const [radius, width] of [[r, a.perfect ? 7 : 3], [r * (1 + 1.9 * (1 - a.close) + 1.4 * a.late), 4]]) {
      g.beginPath(); g.arc(p[0], p[1], radius, 0, 7); g.strokeStyle = "#0b0f12"; g.lineWidth = width + 4; g.stroke(); g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }
    g.globalAlpha = 1;
    g.beginPath(); g.arc(p[0], p[1], 4, 0, 7); g.fillStyle = COLOR[foe.side]; g.fill(); g.strokeStyle = "#0b0f12"; g.lineWidth = 2; g.stroke(); // 味方と重なっている時も、だれを狙っているか分かるように
    if (lost) { this.tag(a.can.some((id) => id !== a.foe) ? "隠れた。照準の付いた敵を押す" : "隠れた。待つと威力が落ちる", p[0], p[1] - r - 22); this.locked = false; return; }
    if (a.late > 0.04) this.tag("今撃つと、威力は半分", p[0], p[1] - r - 22);
    if (a.perfect) { this.tag("いま！",p[0], p[1] - r - 22); if (!this.locked) this.sounds.play("lock"); }
    this.locked = a.perfect;
  }
}
