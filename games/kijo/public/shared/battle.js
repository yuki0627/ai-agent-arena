// 戦闘の計算。位置と判断だけを持ち、絵や音は画面側（public/stage.js）に任せる。
// 部屋（サーバー）が step() で少しずつ進め、起きたことを events に積む。青と橙に同じ計算を使う。
import { Battlefield, EYE, TOP, cellIndex, clamp, dist, pointOf, rowsOf } from "./battlefield.js";
import { CALM, DROP, FRAG, LINE, RESCUE, RULES, SIDES, SMOKE, SNIPE, SOLDIER, STEP, WALL, other } from "./rules.js";
import { onScreen } from "./view.js";
import { CELL } from "../solo/kijo/field.js";

const LABEL = { frag: "手榴弾", smoke: "煙幕", wall: "土のう" };
const no = (reason) => ({ ok: false, reason });
const EASY = { stand: 1, kneel: 0.8, prone: 0.45, duck: 0.6, run: 0.5 }; // 姿勢ごとの、撃たれた時の当たりやすさ

export const BODY = 0.06; // 生きている兵士どうしの間に、必ずあける長さ（体の幅くらい）
const APART = 0.13; // 敵どうしの間にあける長さ。銃が相手の体に重ならないだけ離す
const NEAR = 0.34, NEAR_HIT = 0.14; // これより近い撃ち合いは、隠れずに撃ち続ける。0.16 近づくまでに、当たりやすさが NEAR_HIT まで上がる
const AIM = 0.74; // ふだんの1発の当たりやすさ。1つの試合が45秒より短くならないよう、simulate.mjs で決めた
const TURNS = [0, 0.5, 1, 1.5, -0.5, -1, -1.5, 2.2, -2.2]; // 前がふさがっている時に試す向き。だれもが同じ側へよけるので、すれ違える

// 種つきの乱数。同じ種なら同じ試合になるので、テストで確かめられる
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class Battle {
  // rescue: 仕掛け「ピンセットの救助」を使うか。使わない時は、乱数の順番も届く場面も、仕掛けが無い時と同じ
  constructor({ seed = 1, start = START, rescue = false, desk = "night" } = {}) {
    this.canRescue = rescue; this.rescue = null; this.rescued = null; // rescue: いま助けている兵士 ／ rescued: 助けた記録
    this.random = seeded(seed); this.falling = null; // falling: 落ちてくる途中の物
    this.field = new Battlefield(desk);
    this.time = 0; this.tick = 0; this.nextId = 0;
    this.units = []; this.nades = []; this.smokes = []; this.events = [];
    this.result = null;
    this.falls = []; this.quietFrom = 0; // falls: だれが、だれに、どう倒されたか ／ quietFrom: 最後にだれかが倒れた時刻
    this.shotAt = 0; this.closeAt = 0; // shotAt: 最後に弾か手榴弾が飛んだ時刻（煙幕と土のうは数えない） ／ closeAt: にらみ合いの秒読みが終わる時刻（0 は、秒読みをしていない）
    this.team = Object.fromEntries(SIDES.map((side) => [side, {
      items: { ...RULES.items }, used: { frag: 0, smoke: 0, wall: 0 }, focus: "near", aim: null, aimReadyAt: 0,
      stats: { shots: 0, hits: 0, kills: 0, snipes: 0, snipeHits: 0 },
    }]));
    for (const side of SIDES) for (const p of startLine(this.field, start[side], RULES.soldiers, (seed >>> 3) % LINES.length)) this.addUnit(side, p);
  }

  between(lo, hi) { return lo + this.random() * (hi - lo); }
  emit(...event) { this.events.push(event); if (event[0] === "shot" || event[0] === "boom" || (event[0] === "throw" && event[3] === "frag")) this.shotAt = this.time; }
  takeEvents() { const e = this.events; this.events = []; return e; }
  alive(side) { return this.units.filter((u) => !u.dead && u.side === side); }
  smoked(a, b) {
    return this.smokes.some((s) => {
      const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((s.x - a.x) * dx + (s.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z) < SMOKE.radius * 0.8;
    });
  }

  addUnit(side, p) {
    this.units.push({
      id: ++this.nextId, side, number: this.units.filter((u) => u.side === side).length + 1, kills: 0, x: p.x, z: p.z, y: 0, yaw: side === "blue" ? Math.PI : 0, hp: RULES.hp, dead: false,
      state: "hold", post: "kneel", // state: hold=その場で戦う move=走る throw=投げる
      home: { ...p }, path: null, foe: null, peek: null, retarget: 0, phase: 0, wait: this.between(0, 1.4), burst: 0,
      fear: 0, still: 0, blind: 0, covered: false, job: null, throwing: 0, jam: 0,
    });
  }

  /* ---------- 命令（人も AI も練習プログラムも、同じ入口を使う） ---------- */
  order(side, cmd) {
    if (this.result) return no("試合は終わっています");
    if (cmd.type === "move") return this.orderMove(side, cmd);
    if (cmd.type === "frag" || cmd.type === "smoke") return this.orderThrow(side, cmd);
    if (cmd.type === "wall") return this.orderWall(side, cmd);
    if (cmd.type === "repair") return this.orderRepair(side, cmd);
    if (cmd.type === "aim") return this.orderAim(side, cmd);
    if (cmd.type === "fire") return this.orderFire(side);
    if (cmd.type === "cancel") { this.endAim(side); return { ok: true }; }
    return no("分からない操作です");
  }

  orderMove(side, { id, x, z }) {
    const u = this.alive(side).find((v) => v.id === id);
    if (!u) return no("その兵士は動けません");
    if (u.state === "throw") return no("投げ終わるまで動けません");
    const p = this.field.near(x, z, 0.16);
    if (!p || !this.moveUnit(u, p)) return no("そこへは行けません");
    return { ok: true };
  }

  moveUnit(u, p) {
    const goal = this.openSpot(u, p), path = this.field.path(u, goal, this.bodies(u)) ?? this.field.path(u, goal);
    if (!path) return false;
    if (this.team[u.side].aim?.shooter === u) this.endAim(u.side);
    u.path = path; u.state = "move"; u.peek = null; u.job = null; u.home = { ...path.at(-1) }; u.still = 0; u.blind = 0; u.jam = 0;
    return true;
  }

  // p のすぐ近くで、ほかの兵士の場所と重ならない所。敵の行き先は使わない（どこへ向かうかが、相手に伝わってしまうため）
  openSpot(u, p) {
    const taken = this.units.filter((o) => o !== u && !o.dead).map((o) => (o.side === u.side ? [o.home, BODY] : [o, APART]));
    return this.field.near(p.x, p.z, 0.16, (q) => taken.every(([o, room]) => dist(o, q) >= room)) ?? p;
  }

  // 一番近くて届く兵士が投げる
  orderThrow(side, { type, x, z }) {
    const team = this.team[side], reach = type === "frag" ? FRAG.reach : SMOKE.reach;
    if (!team.items[type]) return no(`${LABEL[type]}はもうありません`);
    if (!this.field.play[cellIndex(x, z)]) return no("机の外には投げられません");
    const u = this.alive(side).filter((v) => v.state !== "throw" && dist(v, { x, z }) <= reach).sort((a, b) => dist(a, { x, z }) - dist(b, { x, z }))[0];
    if (!u) return no("遠すぎて、だれも届きません");
    if (team.aim?.shooter === u) this.endAim(side);
    const d = dist(u, { x, z }), flight = clamp(0.5 + d * 0.45, 0.55, 1);
    team.items[type]--; team.used[type]++;
    u.state = "throw"; u.throwing = 1.07; u.path = null; u.peek = null; u.job = null; u.yaw = Math.atan2(x - u.x, z - u.z); u.home = { ...(this.field.near(u.x, u.z) || u) };
    const g = { id: ++this.nextId, kind: type, side, by: u, x0: u.x, z0: u.z, x, z, t: -0.62, flight, fuse: type === "frag" ? FRAG.fuse : 0.3 };
    this.nades.push(g);
    this.emit("throw", u.id, g.id, type);
    return { ok: true };
  }

  orderWall(side, { ax, az, bx, bz }) {
    const team = this.team[side], a = { x: ax, z: az }, b = { x: bx, z: bz };
    if (!team.items.wall) return no("土のうはもうありません");
    if (dist(a, b) < WALL.min * 0.95 || dist(a, b) > WALL.max * 1.05) return no("土のうの長さが合いません");
    const middle = { x: (ax + bx) / 2, z: (az + bz) / 2 };
    if (!this.alive(side).some((u) => dist(u, middle) <= WALL.reach)) return no("近くに兵士がいません");
    const wall = this.field.addWall(a, b, side);
    if (!wall) return no("ここには置けません");
    if (!this.sendWorker(side, wall)) { this.field.removeWall(wall); return no("手の空いた兵士がいません"); }
    this.settle();
    team.items.wall--; team.used.wall++;
    this.emit("wall", wall.id, side);
    return { ok: true };
  }

  orderRepair(side, { id }) {
    const wall = this.field.walls.find((w) => w.id === id && w.side === side);
    if (!wall || wall.hp >= 100) return no("直せる土のうがありません");
    return this.sendWorker(side, wall) ? { ok: true } : no("手の空いた兵士がいません");
  }

  // 敵と反対の側から積む兵士を1人選んで向かわせる
  sendWorker(side, wall) {
    const foes = this.alive(other(side)), l = wall.len || 1;
    let nx = -(wall.b.z - wall.a.z) / l, nz = (wall.b.x - wall.a.x) / l;
    const ex = foes.reduce((s, f) => s + f.x, 0) / (foes.length || 1), ez = foes.reduce((s, f) => s + f.z, 0) / (foes.length || 1);
    if (nx * (ex - wall.x) + nz * (ez - wall.z) > 0) { nx = -nx; nz = -nz; }
    const free = this.alive(side).filter((u) => u.state !== "throw" && !u.job && this.team[side].aim?.shooter !== u).sort((a, b) => dist(a, wall) - dist(b, wall));
    for (const u of free) for (const r of [0.045, 0.06, 0.08]) {
      const p = { x: wall.x + nx * r, z: wall.z + nz * r };
      if (!this.field.ok(p.x, p.z)) continue;
      if (dist(u, p) < 0.03) { u.home = p; u.job = wall; return u; }
      if (this.moveUnit(u, p)) { u.job = wall; return u; }
    }
    return null;
  }

  /* ---------- 狙い撃ち ---------- */
  orderAim(side, { id }) {
    const team = this.team[side], foe = this.alive(other(side)).find((u) => u.id === id);
    if (!foe) return no("その敵はもういません");
    if (this.time < team.aimReadyAt) return no(`狙い撃ちは、あと${Math.ceil(team.aimReadyAt - this.time)}秒`);
    const shooter = this.pickShooter(side, foe);
    if (!shooter) return no(this.whyNoShot(side, foe));
    this.endAim(side);
    team.aim = { shooter, foe, from: this.time, place: this.peekAt(shooter, foe) };
    return { ok: true };
  }

  // 狙える兵士がいない訳。次に何をすればよいかが分かるように言う
  whyNoShot(side, foe) {
    const [free, busy] = [true, false].map((idle) => this.alive(side).filter((u) => (u.state === "hold" && !u.job) === idle));
    if (free.some((u) => this.peekAt(u, foe))) return "煙幕で見えません。晴れるのを待つ";
    if (!free.length || busy.some((u) => this.field.visible(u.x, u.z, "stand", foe) > 0.3 && !this.smoked(u, foe))) return "見える兵士が動いています。止まるのを待つ";
    return "物の陰で、だれからも見えません。兵士を動かす";
  }

  pickShooter(side, foe) {
    let best = null, score = -Infinity;
    for (const u of this.alive(side)) {
      if (u.state !== "hold" || u.job) continue;
      const place = this.peekAt(u, foe);
      if (!place || this.smoked(u, foe)) continue;
      const s = place.seen * 1.2 - dist(u, foe) * 0.6;
      if (s > score) { score = s; best = u; }
    }
    return best;
  }

  orderFire(side) {
    const team = this.team[side], aim = team.aim;
    if (!aim) return no("だれも狙っていません");
    const { shooter: u, foe } = aim, held = this.time - aim.from, seen = this.field.visible(u.x, u.z, u.post, foe);
    if (seen <= 0) { this.endAim(side); team.aimReadyAt = this.time + SNIPE.again; return no("物の陰に隠れられた。すぐに狙い直せる"); } // 押す瞬間に見えなくなったのは、撃つ人のせいではない
    const perfect = held >= SNIPE.close - 0.1 && held <= SNIPE.close + SNIPE.perfect;
    const chance = this.smoked(u, foe) ? 0.1 : held >= SNIPE.close - 0.1 ? (perfect ? 1 : 0.7) : 0.2 + 0.5 * (held / SNIPE.close);
    const hit = this.random() < chance;
    this.endAim(side);
    team.aimReadyAt = this.time + SNIPE.cooldown; team.stats.snipes++;
    const y = u.y + EYE[u.post];
    let x = foe.x, z = foe.z, hy = foe.y + TOP[foe.post] * (perfect ? 0.86 : 0.6), what = "body";
    if (!hit) ({ x, y: hy, z, what } = this.miss(u, y, x + this.between(-0.03, 0.03), hy, z + this.between(-0.03, 0.03), 1.3));
    this.emit("shot", u.id, x, hy, z, what, true);
    foe.fear = Math.min(2.5, foe.fear + 0.5);
    if (hit) { team.stats.snipeHits++; this.hurt(foe, perfect ? SNIPE.perfectDamage : SNIPE.damage, u, foe.x - u.x, foe.z - u.z, "snipe"); }
    return { ok: true, hit, perfect: hit && perfect, when: perfect ? null : held < SNIPE.close ? "early" : "late" };
  }

  endAim(side) {
    const aim = this.team[side].aim;
    if (aim) { aim.shooter.phase = 0; aim.shooter.wait = 0.5; }
    this.team[side].aim = null;
  }

  /* ---------- 撃つ・傷つく ---------- */
  // 立つ・しゃがむ・半歩横へ出る のうち、相手が見える構え方を探す
  peekAt(u, foe) {
    const h = u.home;
    for (const post of ["kneel", "stand"]) {
      const seen = this.field.visible(h.x, h.z, post, foe);
      if (seen > 0.3) return { x: h.x, z: h.z, post, seen };
    }
    const dx = foe.x - h.x, dz = foe.z - h.z, l = Math.hypot(dx, dz) || 1;
    let best = null;
    for (const r of [0.045, -0.045, 0.08, -0.08]) {
      const x = h.x - (dz / l) * r, z = h.z + (dx / l) * r;
      if (!this.field.ok(x, z)) continue;
      const seen = this.field.visible(x, z, "kneel", foe);
      if (seen > (best ? best.seen + 0.2 : 0.3)) best = { x, z, post: "kneel", seen };
    }
    return best;
  }

  // だれを撃つか。作戦の「狙う相手」で、点の付け方が変わる
  pickFoe(u) {
    const focus = this.team[u.side].focus;
    let best = null, score = -Infinity;
    for (const foe of this.alive(other(u.side))) {
      const place = this.peekAt(u, foe);
      let s = -dist(u, foe) * (focus === "near" ? 2.4 : 1.4) + (place ? 1.6 : 0) + (foe === u.foe ? 0.35 : 0) + (place && dist(u, foe) < NEAR ? 2 : 0);
      s += (RULES.hp - foe.hp) * (focus === "weak" ? 0.9 : 0.25) + (foe.state === "move" ? (focus === "moving" ? 1.4 : 0.4) : 0);
      if (this.smoked(u, foe)) s -= 2;
      if (s > score) { score = s; best = foe; u.peek = place; }
    }
    return best;
  }

  shoot(u, foe) {
    const y = u.y + EYE[u.post], d = dist(u, foe), seen = this.field.visible(u.x, u.z, u.post, foe), stats = this.team[u.side].stats;
    let chance = AIM * SOLDIER.hitRate * EASY[foe.post] * (clamp(1.2 - d * 0.62, 0.22, 1.1) + Math.max(0, 0.25 - d) * 4) * (u.fear > 1 ? 0.6 : 1) * (0.25 + 0.75 * seen);
    if (this.smoked(u, foe)) chance *= 0.12;
    chance += (NEAR_HIT - chance) * clamp((NEAR - d) / 0.16, 0, 1); // 目の前の敵には、姿勢や煙に関係なく当たる
    const hit = seen > 0 && this.random() < chance, j = hit ? 0.006 : 0.035;
    const tx = foe.x + this.between(-j, j), tz = foe.z + this.between(-j, j), body = foe.y + TOP[foe.post] * 0.6;
    stats.shots++;
    if (hit) { stats.hits++; this.emit("shot", u.id, tx, body, tz, "body", false); this.hurt(foe, 1, u, foe.x - u.x, foe.z - u.z, "shot"); return; }
    const at = this.miss(u, y, tx, Math.max(0.004, body + this.between(-0.06, 0.03)), tz, 1 + this.random() * 0.5);
    this.emit("shot", u.id, at.x, at.y, at.z, at.what, false);
    if (at.what === "wall") this.hitWalls(at.x, at.z, WALL.bulletDamage, false);
    foe.fear = Math.min(2.5, foe.fear + 0.13);
  }

  // 外れた弾が、物か床のどこに当たるか
  miss(u, y, x, hy, z, k) {
    const to = { x: u.x + (x - u.x) * k, y: Math.max(0, y + (hy - y) * k), z: u.z + (z - u.z) * k };
    const w = this.field.ray(u.x, y, u.z, to.x, to.y, to.z);
    if (w <= 1) return { x: u.x + (to.x - u.x) * w, y: y + (to.y - y) * w, z: u.z + (to.z - u.z) * w, what: "wall" };
    return { ...to, what: to.y < 0.012 ? "floor" : "air" };
  }

  hurt(u, damage, by, dx, dz, cause) {
    if (u.dead) return;
    u.hp = Math.max(0, u.hp - damage); u.fear = Math.min(2.5, u.fear + 0.9);
    this.emit("hit", u.id, u.hp);
    if (u.hp) return;
    this.recordFall(u, by, cause);
    u.dead = true; u.path = null; u.job = null; u.state = "dead";
    if (this.team[u.side].aim?.shooter === u) this.endAim(u.side);
    for (const side of SIDES) if (this.team[side].aim?.foe === u) this.endAim(side);
    if (by && by.side !== u.side) this.team[by.side].stats.kills++;
    const fall = this.fallOf(u, dx, dz);
    u.yaw = fall.yaw;
    this.emit("die", u.id, fall.clip, by && by.side !== u.side ? by.id : 0);
  }

  // 試合の後に「何が効いたか」を伝えるための記録。物陰にいたかは、顔を出した位置ではなく、隠れている位置で見る
  recordFall(u, by, cause) {
    const moving = u.state === "move", at = moving ? u : u.home, own = by?.side === u.side, covered = !!by && this.field.covered(at.x, at.z, by);
    this.falls.push({
      t: Math.round(this.time * 10) / 10, side: u.side, number: u.number, by: by ? { side: by.side, number: by.number } : null, cause, covered, moving, own,
      flanked: !moving && !covered && !own && u.covered && by !== u.foe, // 向き合っていた敵からは隠れていたのに、別の敵に横から撃たれた
      ...(cause === "frag" && { blast: this.blast }), // どの手榴弾か。同じ爆発で倒れた敵と味方を、1つの出来事として読むため
    });
    this.quietFrom = this.time;
    if (by && !own) by.kills++;
  }
  // 一番多く倒した兵士。同じ数なら、勝った側、生き残った方、先にその数になった方の順に選ぶ
  best() {
    const found = new Map();
    for (const [at, { by, own }] of this.falls.entries()) {
      if (!by || own) continue;
      const key = by.side + by.number, kills = (found.get(key)?.kills ?? 0) + 1;
      found.set(key, { ...by, kills, at });
    }
    const won = (m) => Number(m.side === this.result?.winner), alive = (m) => Number(this.units.some((u) => !u.dead && u.side === m.side && u.number === m.number));
    const [best] = [...found.values()].sort((a, b) => b.kills - a.kills || won(b) - won(a) || alive(b) - alive(a) || a.at - b.at);
    return best ? { side: best.side, number: best.number, kills: best.kills } : null;
  }

  // 撃たれた向きに倒れる。物にめり込む時は、空いている向きへずらす
  fallOf(u, dx, dz) {
    const first = Math.sin(u.yaw) * dx + Math.cos(u.yaw) * dz < 0 ? "dieB" : "dieF";
    const open = (yaw, sign) => [0.05, 0.09, 0.13].every((r) => this.field.floor(u.x + Math.sin(yaw) * r * sign, u.z + Math.cos(yaw) * r * sign) < 0.03
      && this.field.H[cellIndex(u.x + Math.sin(yaw) * r * sign, u.z + Math.cos(yaw) * r * sign)] < 0.03);
    for (const o of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6]) for (const clip of [first, first === "dieB" ? "dieF" : "dieB"])
      if (open(u.yaw + o, clip === "dieB" ? -1 : 1)) return { clip, yaw: u.yaw + o };
    return { clip: first, yaw: u.yaw };
  }

  // 弾は1つの土のうを、爆風は近くの土のう全部を崩す
  hitWalls(x, z, damage, blast) {
    let changed = false;
    for (const w of [...this.field.walls]) {
      const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, t = clamp(((x - w.a.x) * dx + (z - w.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(w.a.x + dx * t - x, w.a.z + dz * t - z);
      if (d > (blast ? 0.15 : 0.028)) continue;
      const rows = w.rows;
      w.hp = Math.max(0, w.hp - damage * (blast ? 1 - d / 0.3 : 1));
      if (rowsOf(w.hp) !== rows) { this.emit("crumble", w.id, rows - rowsOf(w.hp)); changed = true; }
      if (!blast) break;
    }
    if (!changed) return;
    this.field.walls = this.field.walls.filter((w) => w.hp > 0);
    this.field.remap(); this.settle();
  }

  // 土のうが増えて立てなくなった兵士を、すぐ横へずらす
  settle() {
    for (const u of this.units) if (!u.dead && u.state !== "move" && !this.field.ok(u.home.x, u.home.z)) { const p = this.openSpot(u, u.home); if (this.field.ok(p.x, p.z)) { u.home = p; u.phase = 0; } }
  }

  explode(g) {
    this.emit("boom", g.id, g.x, g.z);
    for (const u of this.units) {
      if (u.dead) continue;
      if (dist(u, g) > FRAG.radius) continue;
      const left = this.field.blast(g, u);
      if (left > 0) { this.blast = g.id; this.hurt(u, left, g.by, u.x - g.x, u.z - g.z, "frag"); }
      u.fear = 2.4;
    }
    this.hitWalls(g.x, g.z, WALL.fragDamage, true);
  }

  /* ---------- 進める ---------- */
  step(dt = STEP) {
    if (this.result) return;
    this.time += dt; this.tick++;
    for (const s of this.smokes) s.t += dt;
    this.smokes = this.smokes.filter((s) => s.t < SMOKE.seconds);
    for (const g of this.nades) {
      g.t += dt;
      if (g.t <= g.flight + g.fuse) continue;
      g.done = true;
      if (g.kind === "frag") this.explode(g);
      else { this.smokes.push({ x: g.x, z: g.z, t: 0 }); this.emit("smoke", g.id, g.x, g.z); }
    }
    this.nades = this.nades.filter((g) => !g.done);
    // 先に動く側が得をしないよう、1刻みごとに順番を入れ替える
    const list = this.tick % 2 ? this.units : [...this.units].reverse();
    for (const u of list) if (!u.dead) { u.fear = Math.max(0, u.fear - dt * 0.75); this.stepUnit(u, dt); }
    for (const side of SIDES) { const aim = this.team[side].aim; if (aim && this.time - aim.from > SNIPE.giveUp) this.endAim(side); }
    if (this.canRescue || this.rescue) this.stepRescue();
    if (this.falling && this.time >= this.falling.at) this.land();
    this.judge();
  }

  /* ---------- 仕掛け「観客が机に物を落とす」 ---------- */
  // 両軍の間の、空いた所を選んで影を出す。落とせる所がなければ false。落ちる所は、観客にも対戦する人にも、影が出るまで分からない。
  // 真ん中そのものだと、人数が減って離れた時に、だれもいない所へ落ちる。どちらかの軍を抽選で選び（片方だけの得にしない）、真ん中にいちばん近い兵士の、いちばん近い敵の側（front）に落とす
  drop(kind) {
    if (this.result || this.falling || !Object.hasOwn(DROP.things, kind)) return false;
    const sides = SIDES.map((s) => this.alive(s)); if (sides.some((l) => !l.length)) return false;
    const mean = (l, k) => l.reduce((n, u) => n + u[k], 0) / l.length, middle = { x: (mean(sides[0], "x") + mean(sides[1], "x")) / 2, z: (mean(sides[0], "z") + mean(sides[1], "z")) / 2 };
    const closest = (list, p) => list.reduce((a, b) => (dist(b, p) < dist(a, p) ? b : a)), who = this.random() < 0.5 ? 0 : 1, u = closest(sides[who], middle), foe = closest(sides[1 - who], u), part = Math.min(0.5, DROP.front / Math.max(dist(u, foe), 0.01));
    const aim = { x: u.x + (foe.x - u.x) * part, z: u.z + (foe.z - u.z) * part };
    const place = this.field.dropPlace(DROP.things[kind].size, aim, this.random, (p) => this.units.some((u) => u.dead && dist(u, p) < 0.12) || (this.rescue && dist(this.rescue.to, p) < 0.2));
    if (!place) return false;
    this.falling = { ...place, id: ++this.nextId, kind, at: this.time + DROP.warn }; this.field.kept = place.cells;
    this.emit("shadow", this.falling.id, kind);
    return true;
  }
  // 物が落ちた。下にいた兵士は倒れず、近くの空いた所へ押し出される
  land() {
    const d = this.falling, f = this.field, pushed = []; this.falling = null; f.kept = null; f.drops.push(d); f.remap();
    for (const u of this.units) {
      if (u.dead) continue;
      if (!f.ok(u.x, u.z)) {
        const p = f.near(u.x, u.z, 0.4, (q) => this.units.every((o) => o === u || o.dead || dist(o, q) >= BODY)) ?? f.near(u.x, u.z, 0.6); if (!p) continue;
        if (d.cells.includes(cellIndex(u.x, u.z))) pushed.push(u.id);
        if (this.team[u.side].aim?.shooter === u) this.endAim(u.side);
        Object.assign(u, { x: p.x, z: p.z, y: f.floor(p.x, p.z), peek: null, phase: 0, wait: 0.5 });
        if (u.state !== "move") u.home = { ...p };
      } else if (this.team[u.side].aim?.shooter === u && !f.ok(this.team[u.side].aim.place.x, this.team[u.side].aim.place.z)) this.endAim(u.side);
      const { job } = u; // 道を選び直しても、土のうを積む仕事は続ける
      if (u.state === "move" && !this.moveUnit(u, u.home)) { u.state = "hold"; u.path = null; u.home = { ...(f.near(u.x, u.z) ?? u) }; }
      u.job = job;
      if (u.peek && !f.ok(u.peek.x, u.peek.z)) { u.peek = null; u.phase = 0; }
    }
    this.settle(); this.emit("landed", d.id, d.kind, pushed);
  }

  /* ---------- 仕掛け「ピンセットの救助」 ---------- */
  // 差がついたら始め、delay 秒後に戻す。途中で差が縮んでも、降りてきたピンセットは最後まで助ける。
  // その前に決着したら、戻さない。乱数は使わない
  stepRescue() {
    const r = this.rescue, u = r?.unit;
    if (!r) {
      const side = SIDES.find((s) => this.alive(s).length && this.alive(other(s)).length - this.alive(s).length >= RESCUE.gap);
      if (!side || this.time + RESCUE.delay >= RULES.timeLimit) return;
      const { number } = this.falls.find((f) => f.side === side), unit = this.units.find((v) => v.side === side && v.number === number); // 一番長く倒れている兵士
      this.canRescue = false; this.rescue = { unit, from: this.time, to: this.landing(unit), done: false };
      this.emit("rescue", unit.id);
      return;
    }
    const held = this.time - r.from + 1e-6;
    if (r.done) { if (held >= RESCUE.delay + RESCUE.leave) this.rescue = null; return; }
    // 運ぶ間に敵や味方が動いたら、置く所を選び直す。下ろし始めた後は、重なる時だけ、すぐ横へずらす
    if (held < RESCUE.delay - RESCUE.lower) { if (!this.roomy(r.to) || this.exposed(r.to, u.side)) r.to = this.landing(u, r.to); }
    else if (!this.roomy(r.to)) r.to = this.field.near(r.to.x, r.to.z, 0.2, (p) => this.roomy(p)) ?? this.landing(u, r.to);
    if (held < RESCUE.delay || !this.alive(u.side).length) return;
    const foe = this.alive(other(u.side)).sort((a, b) => dist(a, r.to) - dist(b, r.to))[0];
    Object.assign(u, {
      x: r.to.x, z: r.to.z, y: this.field.floor(r.to.x, r.to.z), yaw: foe ? Math.atan2(foe.x - r.to.x, foe.z - r.to.z) : u.yaw, hp: RESCUE.hp, dead: false,
      state: "hold", post: "kneel", home: { ...r.to }, path: null, foe: null, peek: null, retarget: 0, phase: 0, wait: 0.8, burst: 0, fear: 0, still: 0, blind: 0, covered: false, job: null, throwing: 0, jam: 0,
    });
    r.done = true; this.rescued = { t: Math.round(this.time * 10) / 10, side: u.side, number: u.number };
    this.emit("back", u.id);
  }

  // 戻す所。自軍側の物陰のうち、守られていない敵が少なく、敵から遠い所
  landing(u, now = null) {
    const foes = this.alive(other(u.side)), own = this.field.spots.filter((p) => (u.side === "blue" ? p.z > LINE.blue : p.z < LINE.orange) && this.roomy(p));
    const score = (p) => Math.min(0.8, ...foes.map((f) => dist(f, p))) * 2 - this.exposed(p, u.side) * 1.5 - (this.units.some((o) => o !== u && o.dead && dist(o, p) < 0.1) ? 1 : 0) + (now && dist(now, p) < 0.02 ? 0.3 : 0);
    let best = null, top = -Infinity;
    for (const p of own) { const s = score(p); if (s > top) { top = s; best = p; } }
    best ??= this.field.near(0, u.side === "blue" ? -0.45 : -1.85, 1, (p) => this.roomy(p)) ?? u; // 物陰が全部ふさがっていたら、始まりの列の近く
    return { x: best.x, z: best.z };
  }
  // p にいると、すぐに撃たれる敵の数。物陰でも、近すぎる敵からは守られない
  exposed(p, side) { return this.alive(other(side)).filter((f) => dist(f, p) < NEAR * 2 || !this.field.covered(p.x, p.z, f)).length; }
  // ほかの兵士・物・土のう・落ちてくる手榴弾のどれにも重ならないか
  roomy(p) {
    return this.field.ok(p.x, p.z) && this.units.every((o) => o.dead || (dist(o, p) >= BODY && dist(o.home, p) >= BODY))
      && !this.field.walls.some((w) => w.cells.some((k) => dist(pointOf(k), p) < 0.035)) && !this.nades.some((g) => g.kind === "frag" && dist(g, p) < FRAG.radius + 0.03);
  }

  judge() {
    const left = Object.fromEntries(SIDES.map((s) => [s, this.alive(s).length]));
    const hp = Object.fromEntries(SIDES.map((s) => [s, this.alive(s).reduce((n, u) => n + u.hp, 0)]));
    const wiped = SIDES.some((s) => !left[s]);
    const lead = left.blue - left.orange || hp.blue - hp.orange;
    if (!lead || left.blue + left.orange > CALM.men || this.time - this.shotAt < CALM.wait) this.closeAt = 0; else if (this.time + CALM.count < RULES.timeLimit) this.closeAt ||= this.time + CALM.count; // 時間切れの方が早い時は、始めない
    const early = this.closeAt > 0 && this.time >= this.closeAt && this.time < RULES.timeLimit;
    if (!wiped && !early && this.time < RULES.timeLimit) return;
    this.result = {
      early: early && !wiped, // 時間を残して、にらみ合いの判定で終わった
      winner: lead > 0 ? "blue" : lead < 0 ? "orange" : null, left, hp, time: this.time,
      reason: !lead ? "draw" : wiped ? "wipeout" : left.blue !== left.orange ? "soldiers" : "hp",
    };
  }

  turn(u, yaw, speed, dt) {
    const d = Math.atan2(Math.sin(yaw - u.yaw), Math.cos(yaw - u.yaw));
    u.yaw += clamp(d, -speed * dt, speed * dt);
    return Math.abs(d);
  }
  // (x,z) に動いても、ほかの兵士の体に重ならないか。もう近すぎる時は、離れる向きだけを許す
  roomAt(u, p) {
    return this.units.every((o) => { if (o === u || o.dead) return true; const d = dist(o, p); return d >= (o.side === u.side ? BODY : APART) || d > dist(o, u); });
  }
  // 着いたら true。ほかの兵士がいて進めない時も、そこで戦えるように true
  slide(u, p, speed, dt) {
    const d = dist(u, p);
    if (d < 0.004) return true;
    const s = Math.min(d, speed * dt), q = { x: u.x + ((p.x - u.x) / d) * s, z: u.z + ((p.z - u.z) / d) * s };
    if (!this.roomAt(u, q)) return true;
    Object.assign(u, q);
    return d - s < 0.004;
  }

  stepUnit(u, dt) {
    if (u.state === "throw") { u.throwing -= dt; if (u.throwing <= 0) { u.state = "hold"; u.phase = 0; u.wait = 0.4; } return; }
    u.y += (this.field.floor(u.x, u.z) - u.y) * Math.min(1, dt * 12);
    if (u.state === "move") return this.stepRun(u, dt);
    u.still += dt;
    if (u.job) return this.stepWork(u, dt);
    const aim = this.team[u.side].aim;
    if (aim?.shooter === u) {
      this.slide(u, aim.place, 0.38, dt); u.post = aim.place.post;
      this.turn(u, Math.atan2(aim.foe.x - u.x, aim.foe.z - u.z), 14, dt);
      return;
    }
    this.stepFight(u, dt);
  }

  stepRun(u, dt) {
    const go = SOLDIER.runSpeed * dt, next = u.path[0], d = dist(u, next), ahead = Math.atan2(next.x - u.x, next.z - u.z);
    u.post = "run";
    if (d <= go && this.roomAt(u, next)) {
      u.x = next.x; u.z = next.z; u.path.shift(); this.turn(u, ahead, 12, dt);
      if (!u.path.length) this.arrive(u);
      return;
    }
    // ほかの兵士が前にいたら、横へよけて進む
    const inside = this.field.ok(u.x, u.z), way = TURNS.find((t) => {
      const p = { x: u.x + Math.sin(ahead + t) * go, z: u.z + Math.cos(ahead + t) * go };
      return (!t || !inside || this.field.ok(p.x, p.z)) && this.roomAt(u, p);
    });
    this.turn(u, ahead + (way ?? 0), 12, dt);
    if (way !== undefined) { u.x += Math.sin(ahead + way) * go; u.z += Math.cos(ahead + way) * go; }
    if (way === 0) { u.jam = Math.max(0, u.jam - dt); return; }
    // よけた後は、元の道が物にふさがれていることがある。進めない時も、立っている兵士を避ける道を探し直す
    const before = u.jam;
    u.jam += way === undefined ? dt : dt / 2;
    if (u.path.length === 1 && d < BODY * 1.5 && way === undefined) return this.arrive(u);
    if (u.jam > 0.8) return this.arrive(u); // 細い道で向かい合った時など。あきらめて、ここで戦う
    if (Math.floor(u.jam / 0.2) === Math.floor(before / 0.2) && (way === undefined || this.field.clear(u, next))) return;
    const path = this.field.path(u, u.home, this.bodies(u));
    if (path) u.path = path; else if (way === undefined) this.arrive(u);
  }
  // 走るのをやめて、その場で戦う
  halt(u) { if (u.state === "move" && !u.job) { u.path = [{ x: u.x, z: u.z }]; this.arrive(u); } }
  arrive(u) {
    if (u.path?.length) u.home = this.field.ok(u.x, u.z) ? { x: u.x, z: u.z } : this.openSpot(u, u);
    u.state = "hold"; u.path = null; u.phase = 0; u.wait = 0.25; u.post = "duck"; u.jam = 0;
  }
  // 立ち止まっている兵士がふさいでいる升目
  bodies(u) {
    const shut = new Set();
    for (const o of this.units) {
      if (o === u || o.dead || o.state === "move") continue;
      const r = o.side === u.side ? BODY : APART;
      for (let x = -r; x <= r; x += CELL / 2) for (let z = -r; z <= r; z += CELL / 2) if (Math.hypot(x, z) < r) shut.add(cellIndex(o.x + x, o.z + z));
    }
    return shut;
  }

  stepWork(u, dt) {
    const w = u.job;
    if (!this.field.walls.includes(w) || w.hp >= 100 || dist(u, w) > 0.17) { u.job = null; u.phase = 0; u.wait = 0.3; return; }
    u.post = "duck"; this.turn(u, Math.atan2(w.x - u.x, w.z - u.z), 9, dt);
    const rows = w.rows;
    w.hp = Math.min(100, w.hp + dt * 60);
    if (rowsOf(w.hp) !== rows) { this.field.remap(); this.settle(); }
  }

  // 陰に隠れる(0) → 顔を出して構える(1) → 続けて撃つ(2) をくり返す
  stepFight(u, dt) {
    u.retarget -= dt;
    if (u.retarget <= 0 || !u.foe || u.foe.dead) { u.retarget = this.between(0.35, 0.55); u.foe = this.pickFoe(u); }
    const foe = u.foe;
    if (!foe) { u.post = "kneel"; return; }
    u.covered = this.field.covered(u.home.x, u.home.z, foe);
    u.blind = u.peek ? 0 : u.blind + dt;
    u.wait -= dt;
    const off = this.turn(u, Math.atan2(foe.x - u.x, foe.z - u.z), 9, dt), near = !!u.peek && dist(u, foe) < NEAR;
    if (near && u.phase === 0) u.wait = Math.min(u.wait, 0.15); // 目の前の敵とは、隠れて待たずに、すぐ撃ち合う
    if (u.phase === 0) {
      const back = near || this.slide(u, u.home, 0.17, dt);
      u.post = u.covered ? "duck" : u.fear > 0.7 && !near ? "prone" : "kneel";
      if (back && u.wait <= 0 && u.peek && (near || (u.fear < 1.9 && !this.smoked(u, foe)))) { u.phase = 1; u.stand = u.peek; u.wait = near ? 0.15 : this.between(0.28, 0.48); }
    } else if (u.phase === 1) {
      const there = this.slide(u, u.stand, 0.17, dt);
      u.post = !near && !u.covered && u.fear > 0.7 && this.field.visible(u.x, u.z, "prone", foe) > 0.3 ? "prone" : u.stand.post;
      if (there && u.wait <= 0 && off < 0.25) { u.phase = 2; u.burst = SOLDIER.burst[0] + Math.floor(this.random() * (SOLDIER.burst[1] - SOLDIER.burst[0] + 1)); u.wait = 0; }
    } else if (u.wait <= 0 && off < 0.4) {
      if (u.burst-- <= 0 || (u.fear > 2 && !near)) { u.phase = 0; u.wait = u.covered ? this.between(0.75, 1.5) : this.between(0.5, 1); }
      else { this.shoot(u, foe); u.wait = SOLDIER.shotGap; }
    }
  }

  /* ---------- 配る形 ---------- */
  // 画面に送る、いまの場面。数字は通信量を減らすため丸める
  snapshot() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return {
      t: r(this.time), closeAt: r(this.closeAt),
      units: this.units.map((u) => [u.id, u.side === "blue" ? 0 : 1, r(u.x), r(u.z), r(u.y), r(u.yaw), u.state, u.post, u.hp]),
      nades: this.nades.map((g) => [g.id, g.kind, g.side === "blue" ? 0 : 1, r(g.x0), r(g.z0), r(g.x), r(g.z), r(g.t), r(g.flight), g.by.id]),
      walls: this.field.walls.map((w) => [w.id, w.side === "blue" ? 0 : 1, r(w.a.x), r(w.a.z), r(w.b.x), r(w.b.z), Math.round(w.hp), this.units.some((u) => u.job === w) ? 1 : 0]),
      smokes: this.smokes.map((s) => [r(s.x), r(s.z), r(s.t)]),
      items: Object.fromEntries(SIDES.map((s) => [s, { ...this.team[s].items }])),
      // 観客が落とした物 [番号, 種類, x, z, 向き, 落ちるまでの秒数（机にあれば0）]
      ...((this.falling || this.field.drops.length) && { drops: [...this.field.drops, ...(this.falling ? [this.falling] : [])].map((d) => [d.id, d.kind, r(d.x), r(d.z), r(d.yaw), d === this.falling ? r(Math.max(0.001, d.at - this.time)) : 0]) }),
      // 助けている間だけ付ける。[兵士, 始まった時刻, 置く所の x, z]。途中から開いた画面も、これだけでピンセットを描ける
      ...(this.rescue && !this.result && { rescue: [this.rescue.unit.id, r(this.rescue.from), r(this.rescue.to.x), r(this.rescue.to.z)] }),
    };
  }
  // 走っている兵士の行き先 [番号, x, z]。相手に読まれないよう、その側の本人にだけ送る
  goalsOf(side) {
    const r = (v) => Math.round(v * 1000) / 1000;
    return this.alive(side).filter((u) => u.state === "move").map((u) => [u.id, r(u.home.x), r(u.home.z)]);
  }
  // 狙い撃ちの様子。狙っている本人にだけ送る
  aimOf(side) {
    const { aim, aimReadyAt } = this.team[side], r = (v) => Math.round(v * 100) / 100;
    return { readyAt: r(aimReadyAt), foe: aim?.foe.id ?? 0, by: aim?.shooter.id ?? 0, from: r(aim?.from ?? 0) };
  }
}

/* ---------- 始まりの並び ---------- */
// 画面のたての位置（0 が上、1 が下）。青は手前、橙は奥に、横一列に並ぶ
export const START = { blue: 0.71, orange: 0.16 };

// 並び方は3通り。両軍とも同じ並びで始める。[横の位置, 相手の方へ出る長さ]
const LINES = [
  null, // 横一列。両軍とも、同じ向きに互い違いになる
  [[0.2, 0], [0.35, 0.07], [0.5, 0.14], [0.65, 0.07], [0.8, 0]], // 真ん中が前
  [[0.12, 0.1], [0.25, 0.03], [0.5, 0], [0.75, 0.03], [0.88, 0.1]], // 両端に2人ずつ
];
function startLine(field, v, count, shape) {
  const open = [];
  field.walk.forEach((ok, k) => { if (ok) { const p = pointOf(k); open.push({ ...p, at: onScreen(p.x, 0, p.z) }); } });
  const out = [], nearest = (far) => open.reduce((best, p) => { const d = far(p) + out.filter((q) => dist(q, p) < 0.075).length * 0.6; return d < best[0] ? [d, p] : best; }, [Infinity, null])[1];
  const onLine = (u, w) => nearest((p) => Math.hypot((p.at.u - u) * 0.7, (p.at.v - w) * 1.6)), toFoe = v > 0.45 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    let p;
    if (!shape) p = onLine(0.14 + (0.72 * i) / Math.max(1, count - 1), v + (i % 2) * 0.035);
    else { const [u, ahead] = LINES[shape][i], base = onLine(u, v), to = { x: base.x, z: base.z + toFoe * ahead }; p = nearest((q) => dist(q, to)); } // 奥は画面では縮んで見えるので、前へ出る長さは、机の上の長さで決める
    out.push({ x: p.x, z: p.z });
  }
  return out;
}
