// 戦場の地形: どこを歩けるか、どこに隠れられるか、弾が通るか。サーバーと画面の両方で使う。
import { CELL, NX, NZ, X0, Z0, cellAt, heightAt, hitRay } from "../solo/kijo/field.js";
import { DESKS } from "./desks.js";
import { FRAG, SOLDIER, WALL } from "./rules.js";
import { HEIGHT_STEP } from "./view.js";

const N = NX * NZ, METER = SOLDIER.height / 1.85;
const LOW = 0.046; // これより低い物は、またいで歩ける
// 姿勢ごとの、目の高さと頭のてっぺんの高さ
const EYE = { stand: 1.41 * METER, kneel: 1.03 * METER, prone: 0.34 * METER, duck: 0.6 * METER, run: 1.3 * METER };
const TOP = { stand: 1.72 * METER, kneel: 1.3 * METER, prone: 0.42 * METER, duck: 0.95 * METER, run: 1.7 * METER };

export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const milli = (v) => Math.round(v * 1000) / 1000; // 画面へ送る時と同じ丸め方（battle.js の snapshot）
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const pointOf = (k) => ({ x: X0 + ((k % NX) + 0.5) * CELL, z: Z0 + (Math.floor(k / NX) + 0.5) * CELL });

const read = new Map(); // 机は一度だけ読み解いて、全部の試合で使い回す
function readDesk(id) {
  if (read.has(id)) return read.get(id);
  const text = atob(DESKS[id].grid), H = new Float32Array(N), lab = new Int16Array(N), play = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    H[k] = text.charCodeAt(k * 2) * HEIGHT_STEP;
    const b = text.charCodeAt(k * 2 + 1);
    lab[k] = b & 127; play[k] = b >> 7;
  }
  read.set(id, { H, lab, play }); return read.get(id);
}

export class Battlefield {
  // desk は、戦場の名前（desks.js）
  constructor(desk = "night") {
    const base = readDesk(desk); this.desk = desk;
    this.base = base;
    this.play = base.play;
    this.H = base.H.slice(); // 土のうも含めた高さ
    this.lab = base.lab.slice(); // 0 は床、1〜 は机の物、1000〜 は土のう
    this.walls = [];
    this.drops = []; // 観客が落とした物 { cells, h }
    this.kept = null; // もうすぐ物が落ちてくる升目。土のうを置かせない
    this.wallId = 0;
    this.remap();
  }

  /* ---------- 土のう ---------- */
  // 高さの地図に書き込むので、隠れる・弾を防ぐ・よけて歩くは、机の物と同じに働く
  remap() {
    this.H.set(this.base.H); this.lab.set(this.base.lab);
    for (const d of this.drops) for (const k of d.cells) { this.H[k] = Math.max(this.H[k], d.h); this.lab[k] ||= 126; }
    for (const w of this.walls) {
      w.rows = rowsOf(w.hp);
      const h = WALL.heights[w.rows];
      if (h <= LOW) continue;
      for (const k of w.cells) { this.H[k] = Math.max(this.H[k], h); this.lab[k] ||= 1000 + w.id; }
    }
    this.findWalkable(); this.findSpots();
  }

  // a から b へ引いた線が通る升目。置けない所が混ざっていれば null。先に、画面へ送る時と同じ丸め方で丸めるので、置く前の下見・サーバー・送られてきた画面の3つで、同じ升目になる
  wallCells(from, to) {
    const [a, b] = [from, to].map((p) => ({ x: milli(p.x), z: milli(p.z) }));
    const cells = new Set(), dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1, n = Math.ceil((length / CELL) * 2);
    for (let i = 0; i <= n; i++) for (const o of [-0.011, 0, 0.011]) {
      const k = cellAt(a.x + (dx * i) / n - (dz / length) * o, a.z + (dz * i) / n + (dx / length) * o);
      if (k < 0) return null; // 机の外
      cells.add(k);
    }
    const list = [...cells], free = list.filter((k) => this.play[k] && this.base.H[k] < LOW && !this.kept?.includes(k) && !this.drops.some((d) => d.cells.includes(k)) && !this.walls.some((w) => w.cells.includes(k)));
    return free.length < list.length * 0.85 ? null : list;
  }

  /* ---------- 観客が落とす物 ---------- */
  // (x,z) に yaw の向きで置いた、w×d の物の升目
  dropCells(x, z, yaw, [w, d]) {
    const c = Math.cos(yaw), s = Math.sin(yaw), cells = [];
    for (let k = 0; k < N; k++) { const p = pointOf(k), a = p.x - x, b = p.z - z; if (Math.abs(a * c - b * s) <= w / 2 && Math.abs(a * s + b * c) <= d / 2) cells.push(k); }
    return cells;
  }
  // middle の近くで、置いても道をふさがない所。bad(p) が true の所は避ける。random は 0〜1 の乱数
  dropPlace(size, middle, random, bad = () => false) {
    const [, , h] = size, list = [], r = milli; // 先に丸めておくと、画面でも同じ升目になる
    // 正面の弾を防ぐよう横向きに置く。狭くて入らない時のために、ほかの向き（turn 1）も後ろに並べておく
    for (const turn of [0, 1]) for (let i = -8; i <= 8; i++) for (let j = -6; j <= 6; j++) { const p = { x: r(middle.x + i * 0.05), z: r(middle.z + j * 0.05) }; list.push({ ...p, yaw: r((random() - 0.5) * (turn ? Math.PI : 0.9)), rank: turn * 9 + Math.hypot(p.x - middle.x, (p.z - middle.z) * 1.6) + random() * 0.12 }); }
    const before = this.area; let tries = 0;
    for (const { x, z, yaw } of list.sort((a, b) => a.rank - b.rank)) {
      if (bad({ x, z })) continue;
      const cells = this.dropCells(x, z, yaw, size);
      if (!cells.length || cells.some((k) => !this.play[k] || this.H[k] > 0.02 || this.walls.some((w) => w.cells.includes(k)))) continue; // 置いたばかりの土のうは、まだ高さに出ない
      if (++tries > 6) return null;
      for (const k of cells) this.H[k] = h; // 歩ける広さだけを、置いた形で数え直して、すぐ戻す
      this.findWalkable(); const open = this.area > (before - cells.length * 3) * 0.95; // 周りの1升ぶんは、体が入らないので歩けなくなる
      for (const k of cells) this.H[k] = this.base.H[k];
      this.findWalkable();
      if (open) return { x, z, yaw, cells, h };
    }
    return null;
  }

  // 置いて、歩ける広さが大きく減らない（道をふさがない）時だけ残す。hp は 1 から始まり、兵士が積み上げる
  addWall(a, b, side) {
    const cells = this.wallCells(a, b);
    if (!cells) return null;
    const before = this.area;
    const wall = { id: ++this.wallId, side, a, b, cells, hp: 100, rows: 0, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, len: dist(a, b) };
    this.walls.push(wall); this.remap();
    const open = this.area > before * 0.8;
    wall.hp = 1; this.remap();
    if (open) return wall;
    this.removeWall(wall);
    return null;
  }

  removeWall(wall) { this.walls = this.walls.filter((w) => w !== wall); this.remap(); }

  /* ---------- 歩ける所・隠れる所 ---------- */
  findWalkable() {
    const { H, play } = this, walk = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      if (!play[k]) continue;
      const c = k % NX;
      let ok = 1;
      for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) {
        const q = k + j * NX + i;
        if (q < 0 || q >= N || c + i < 0 || c + i >= NX || H[q] > LOW) { ok = 0; break; }
      }
      walk[k] = ok;
    }
    // 離れ小島に入らないよう、一番広い続きの床だけを使う
    const group = new Int32Array(N), stack = new Int32Array(N);
    let best = 0, bestId = 0, id = 0;
    for (let k = 0; k < N; k++) {
      if (!walk[k] || group[k]) continue;
      let sp = 0, n = 0;
      id++; stack[sp++] = k; group[k] = id;
      while (sp) {
        const q = stack[--sp];
        n++;
        for (const d of [1, -1, NX, -NX]) { const e = q + d; if (e >= 0 && e < N && walk[e] && !group[e]) { group[e] = id; stack[sp++] = e; } }
      }
      if (n > best) { best = n; bestId = id; }
    }
    for (let k = 0; k < N; k++) if (group[k] !== bestId) walk[k] = 0;
    this.walk = walk; this.area = best;
  }

  // 物のふちに沿って、隠れる場所を並べる
  findSpots() {
    const spots = [];
    for (let r = 2; r < NZ - 2; r++) for (let c = 2; c < NX - 2; c++) {
      const k = r * NX + c;
      if (!this.walk[k]) continue;
      let n = 0, wall = false;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const q = k + j * NX + i;
        if (this.lab[q] && this.H[q] > 0.05) { n++; wall ||= this.lab[q] >= 1000; }
      }
      if (n < 3) continue;
      const p = pointOf(k);
      if (!spots.some((s) => dist(s, p) < 0.055)) spots.push({ ...p, wall });
    }
    this.spots = spots;
  }

  ok(x, z) { const k = cellAt(x, z); return k >= 0 && this.walk[k] === 1; }

  // p から、(x,z) に置いてある机の物のふちまでの長さ。物の形は、続いている高い升目から読み取る
  away(p, x, z) {
    const start = cellAt(x, z), known = (this.base.things ??= new Map());
    if (!known.has(start)) {
      const cells = new Set([start]);
      for (const k of cells) for (const d of [1, -1, NX, -NX]) if (this.base.H[k + d] > LOW) cells.add(k + d);
      known.set(start, [...cells].map(pointOf));
    }
    return Math.min(...known.get(start).map((q) => dist(p, q)));
  }

  // (x,z) に一番近い、立てる場所。free を渡すと、それも満たす所を探す
  near(x, z, reach = 0.5, free = () => true) {
    if (this.ok(x, z) && free({ x, z })) return { x, z };
    for (let r = CELL; r < reach; r += CELL) for (let a = 0; a < 6.28; a += 0.4) {
      const p = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
      if (this.ok(p.x, p.z) && free(p)) return p;
    }
    return null;
  }

  clear(a, b, shut) {
    const n = Math.ceil((dist(a, b) / CELL) * 1.7);
    for (let i = 1; i < n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
      if (!this.ok(x, z) || shut?.has(cellAt(x, z))) return false;
    }
    return true;
  }

  // 物をよけて歩く道（A*）。行けなければ null。shut は、通らない升目（ほかの兵士が立っている所）
  path(from, to, shut) {
    const a = this.near(from.x, from.z), b = this.near(to.x, to.z);
    if (!a || !b) return null;
    if (this.clear(a, b, shut)) return [b];
    const start = cellAt(a.x, a.z), goal = cellAt(b.x, b.z), gx = goal % NX, gz = Math.floor(goal / NX);
    const cost = new Float32Array(N).fill(1e9), from_ = new Int32Array(N), heap = new Heap();
    cost[start] = 0; from_[start] = -1; heap.push(start, 0);
    let found = false;
    while (heap.size) {
      const k = heap.pop();
      if (k === goal) { found = true; break; }
      const c = k % NX, r = Math.floor(k / NX);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const e = k + j * NX + i;
        if ((!i && !j) || c + i < 0 || c + i >= NX || e < 0 || e >= N || !this.walk[e] || shut?.has(e)) continue;
        if (i && j && (!this.walk[k + i] || !this.walk[k + j * NX])) continue; // 角は斜めに抜けない
        const v = cost[k] + (i && j ? 1.414 : 1);
        if (v < cost[e] - 1e-4) { cost[e] = v; from_[e] = k; heap.push(e, v + Math.hypot(c + i - gx, r + j - gz)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = goal; k >= 0; k = from_[k]) cells.unshift(pointOf(k));
    const out = []; // まっすぐ行ける所は、間の点を省く
    for (let i = 0; i < cells.length - 1;) {
      let j = Math.min(cells.length - 1, i + 60);
      while (j > i + 1 && !this.clear(cells[i], cells[j], shut)) j--;
      out.push(cells[j]); i = j;
    }
    return out.length ? out : [b];
  }

  /* ---------- 見える・当たる ---------- */
  // 弾が物に当たるまでの割合（0〜1）。何にも当たらなければ 2
  // g で爆発した手榴弾が、u の兵士に与える傷。物の陰なら軽くなる
  blast(g, u) {
    const d = dist(u, g), damage = d > FRAG.radius ? 0 : d < FRAG.near ? 3 : d < FRAG.middle ? 2 : 1;
    return Math.max(0, damage && this.ray(g.x, 0.05, g.z, u.x, 0.06, u.z) <= 1 ? damage - 2 : damage);
  }
  ray(ax, ay, az, bx, by, bz) { return hitRay(this, ax, ay, az, bx, by, bz); }
  floor(x, z) { const h = heightAt(this, x, z); return h > 0.012 && h <= 0.05 ? h : 0; }
  // (x,z) に post の姿勢で立つと、相手の体がどれだけ見えるか（0〜1）
  visible(x, z, post, foe, foePost = foe.post) {
    const y = this.floor(x, z) + EYE[post];
    let n = 0;
    for (const k of [0.92, 0.62, 0.3]) if (this.ray(x, y, z, foe.x, foe.y + TOP[foePost] * k, foe.z) > 1) n++;
    return n / 3;
  }
  // (x,z) は、相手から撃たれても物が守ってくれる場所か
  covered(x, z, foe) { return this.ray(foe.x, (foe.y || 0) + EYE.stand, foe.z, x, 0.055, z) <= 1; }
}

export const rowsOf = (hp) => (hp <= 0 ? 0 : Math.ceil((hp / 100) * 3 - 1e-6));
export { EYE, TOP, cellAt as cellIndex };

class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(value, key) {
    const a = this.items;
    let i = a.length;
    a.push(null);
    while (i) { const p = (i - 1) >> 1; if (a[p].key <= key) break; a[i] = a[p]; i = p; }
    a[i] = { value, key };
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1].key < a[c].key) c++;
        if (a[c].key >= last.key) break;
        a[i] = a[c]; i = c;
      }
      a[i] = last;
    }
    return top.value;
  }
}
