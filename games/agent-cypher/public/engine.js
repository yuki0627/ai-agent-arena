// 戦闘の計算。画面にも通信にも時計にも触らない純粋な関数で、同じ入力（出場機・種）なら必ず同じ結果になる。
// 使う計算は四則・大小・平方根だけ（どのブラウザでも同じ値になる）。HP とダメージは 1/100 単位の整数で持つ。
// ルールブックに数字があるもの（RULE）と、内部で決めた値（TUNE）を分けてある。釣り合いは TUNE だけで直す。
import { STANDARD } from "./rules.js";

export const TICK = 20; // 1秒の刻み
export const RULE = {
  SECONDS: 90, HP: 100, ZONE_START: 30, ZONE_STOP: 75, ZONE_DAMAGE: 5, ITEM_AT: [30, 60], ITEM_HEAL: 25, KILL_HEAL: 50,
  MISSILES: 3, HIDE_SECONDS: 10, HEAT_MAX: 100, OVERHEAT_SECONDS: 3, STAT_MIN: 10, STAT_MAX: 30, STAT_TOTAL: 100, POINTS: [5, 3, 2, 1],
  // 一騎打ち。円が縮み始めた後に残り2機になると始まる。攻撃の威力が LAST_ATTACK 倍になり、熱がいっぱいになると、過熱する代わりに次の1発が大技になる
  //   これが無いと、2機とも過熱して何も起きない時間が、残り2機の時間の15%ほどあり、10戦に1戦は20秒以上、目立つ出来事が無かった
  //   敵を倒した機体は、大技を1発持って始まる。これが無いと、戦わずに逃げ続け、残り2機になってから撃つ作戦が、見本の3機を相手に6割勝った
  // 決勝だけは「最終対決」になり、始まる時に、どちらもHPが LAST_HEAL 回復し（100まで）、熱が0・電力が満タンに戻り、ミサイルが1発は撃てる
  //   少ない方だけを回復させると、離れて戦いHPを残すチーターが、決勝でほとんど勝てなくなった（22%→11%）。30回復させて攻撃を1.25倍にすると、10戦に1戦は34秒を超えて間延びした
  LAST_HEAL: 20, LAST_ATTACK: 1.5,
};
export const TUNE = {
  zoneFrom: 30, zoneTo: 10.5, field: 33, spawn: 25, body: 1.15, itemReach: 1.9,
  speedBase: 4, speedPer: 0.1, attackBase: 0.78, attackPer: 0.011, armorBase: 1.16, armorPer: 0.008,
  sightBase: 13, sightPer: 0.5, energyBase: 30, energyPer: 3, energyBack: 6, energyRest: 0.8,
  close: 7.5, far: 13, edge: 3,
  gun: { range: 17, damage: 2.5, every: 0.5, speed: 30, heat: 10, spread: 0.085, reach: 1.25 }, // 1発を重く、間を空ける。0.35秒ごとの軽い弾では、当たっても手応えが無く、音も続きすぎた
  super: { damage: 13, melee: 18, gain: 34, ready: 0.8, speed: 24, reach: 1.8 }, // 大技。melee は格闘で出した時の威力、gain は格闘を1回当てた時にたまる熱、ready は、熱がたまってから撃つまでのため
  melee: { range: 3.4, damage: 7.2, every: 1.2, windup: 0.15, push: 5, chain: 3, within: 3, blow: 34, blowPower: 1.5, stun: 0.5, rest: 0.9 }, // 続けて3回目の打撃は、大きく弾き飛ばす
  missile: { damage: 15, every: 1.6, speed: 14, heat: 24, turn: 0.14, life: 4, reach: 1.4 },
  dash: { cost: 32, seconds: 0.3, speed: 19, every: 0.75 },
  reverse: 0.46, strafe: 0.66, lunge: 1.5, // 離れながら・横に動きながら撃つ時と、格闘で踏み込む時の速さ
  cool: 13, coolRest: 0.6,
};
// 灰色の壁4つ。中心と、幅・高さの半分（ルールブック3ページの図と同じ配置）
export const WALLS = [
  { x: -9.9, y: -12.6, w: 1.3, h: 3.45 }, { x: 12.6, y: -9.9, w: 3.45, h: 1.3 },
  { x: 9.9, y: 12.6, w: 1.3, h: 3.45 }, { x: -12.6, y: 9.9, w: 3.45, h: 1.3 },
];
export const SPAWNS = [{ x: 0, y: -TUNE.spawn }, { x: TUNE.spawn, y: 0 }, { x: 0, y: TUNE.spawn }, { x: -TUNE.spawn, y: 0 }]; // A B C D（時計回り）
// 戦場。cross がルールブックの配置で、ほかの2つは決勝の2戦目と3戦目だけで使う（README の「会場の演出」）
//   壁よりも、始まり方で試合の流れが変わる。cross は四方から近づき、duel は2組の一騎打ちから、core は中央の乱戦から始まる
//   回すか裏返すと、どの出発位置も同じ形になる。位置で有利・不利が出ないように
const turn = (list) => list.flatMap(({ x, y, w, h }) => [{ x, y, w, h }, { x: -y, y: x, w: h, h: w }, { x: -x, y: -y, w, h }, { x: y, y: -x, w: h, h: w }]);
export const ARENAS = {
  cross: { walls: WALLS, spawns: SPAWNS },
  duel: { walls: [{ x: 0, y: -9, w: 1.2, h: 5 }, { x: 0, y: 9, w: 1.2, h: 5 }], /* 壁の間は、4機が同時に来ても中央の回復に届く広さにする。狭いと、押し合ったまま動けなくなる */ spawns: [{ x: -16, y: -8 }, { x: 16, y: -8 }, { x: -16, y: 8 }, { x: 16, y: 8 }] },
  core: { walls: turn([{ x: 6.5, y: -14.5, w: 1.6, h: 1.6 }, { x: -6.5, y: -14.5, w: 1.6, h: 1.6 }]), spawns: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: -5, y: 5 }, { x: 5, y: 5 }] },
}; // A B C D の順。決勝では1戦ごとに A→B→C→D と1つずつ移る。一番遠い相手が3戦とも変わる順にしてある（近い相手が同じだと、毎回同じ2機から始まる）
export const arenaOf = (id) => ARENAS[Object.hasOwn(ARENAS, id ?? "") ? id : "cross"];
let walls = WALLS; // いま計算している戦いの壁。simulate が始めに入れ、終わったら戻す
export const STATS = ["attack", "speed", "armor", "sensor", "power"];

const len = (x, y) => Math.sqrt(x * x + y * y);
const unit = (x, y) => { const d = len(x, y); return d > 1e-9 ? { x: x / d, y: y / d } : { x: 0, y: 0 }; };
const gap = (a, b) => len(a.x - b.x, a.y - b.y);

export function random(seed) { // mulberry32
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// 観客の差し入れ。その1戦だけ、ルールの数字を変える。4機とも同じ条件で戦う
export const GIFTS = { heal: { ITEM_HEAL: 60 }, zone: { ZONE_START: 12, ZONE_STOP: 57 }, items: { ITEM_AT: [10, 20, 30, 40, 50, 60, 70, 80] } };
export const ruleOf = (gift) => (Object.hasOwn(GIFTS, gift ?? "") ? { ...RULE, ...GIFTS[gift] } : RULE);
export function zoneRadius(seconds, rule = RULE) {
  const p = Math.min(1, Math.max(0, (seconds - rule.ZONE_START) / (rule.ZONE_STOP - rule.ZONE_START)));
  return TUNE.zoneFrom + (TUNE.zoneTo - TUNE.zoneFrom) * p;
}

/* ---------- 壁 ---------- */
// 線分が箱（pad だけ太らせる）に入る割合 0〜1。当たらなければ null
function enter(ax, ay, bx, by, w, pad) {
  let t0 = 0, t1 = 1;
  for (const [a, b, c, half] of [[ax, bx, w.x, w.w + pad], [ay, by, w.y, w.h + pad]]) {
    const d = b - a, lo = c - half, hi = c + half;
    if (d > -1e-9 && d < 1e-9) { if (a <= lo || a >= hi) return null; continue; }
    let u = (lo - a) / d, v = (hi - a) / d;
    if (u > v) [u, v] = [v, u];
    if (u > t0) t0 = u;
    if (v < t1) t1 = v;
    if (t0 >= t1) return null;
  }
  return t0;
}
export function wallHit(ax, ay, bx, by, pad = 0) {
  let best = null;
  for (const w of walls) { const t = enter(ax, ay, bx, by, w, pad); if (t !== null && (best === null || t < best)) best = t; }
  return best;
}
const clear = (a, b, pad = 0) => wallHit(a.x, a.y, b.x, b.y, pad) === null;

// 目的地まで壁があれば、回り込む角を返す
function route(from, to) {
  const pad = TUNE.body * 0.9;
  if (clear(from, to, pad)) return to;
  const corners = walls.flatMap((w) => [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: w.x + sx * (w.w + TUNE.body + 0.35), y: w.y + sy * (w.h + TUNE.body + 0.35) }))));
  const seen = corners.filter((c) => gap(from, c) >= 0.05 && clear(from, c, pad));
  const shortest = (list, far) => { let best = null, cost = Infinity; for (const c of list) { const d = gap(from, c) + far(c); if (d < cost) { cost = d; best = c; } } return best; };
  const one = shortest(seen.filter((c) => gap(from, c) >= 0.5), (c) => gap(c, to) + (clear(c, to, pad) ? 0 : 12));
  if (one && clear(one, to, pad)) return one;
  // 角を1つ曲がっても目的地が見えない時は、角をつないだ道の長さで選ぶ。見えない角を一律の距離で数えると、2つの角の間を行ったり来たりして動けなくなる
  //   この時は、すぐそばの角も目指す。次の角がまだ見えない所で飛ばすと、引き返してしまう
  const rest = roads(corners, to, pad);
  return shortest(seen, (c) => rest.get(c)) ?? one ?? to; // 目的地が壁の中にあると、道が1つも無い。その時は上で選んだ角へ向かう
}
// それぞれの角から、角をつないで目的地まで行く道の長さ。行けない角は Infinity
function roads(corners, to, pad) {
  const rest = new Map(corners.map((c) => [c, clear(c, to, pad) ? gap(c, to) : Infinity]));
  for (let more = true; more;) {
    more = false;
    for (const c of corners) for (const n of corners) {
      const d = gap(c, n) + rest.get(n);
      if (d < rest.get(c) - 1e-9 && clear(c, n, pad)) { rest.set(c, d); more = true; }
    }
  }
  return rest;
}
function keepOut(b) {
  for (const w of walls) {
    const dx = b.x - w.x, dy = b.y - w.y, ox = w.w + TUNE.body - Math.abs(dx), oy = w.h + TUNE.body - Math.abs(dy);
    if (ox <= 0 || oy <= 0) continue;
    if (ox < oy) b.x += dx < 0 ? -ox : ox; else b.y += dy < 0 ? -oy : oy;
  }
  b.x = Math.min(TUNE.field, Math.max(-TUNE.field, b.x)); b.y = Math.min(TUNE.field, Math.max(-TUNE.field, b.y));
}

/* ---------- 機体 ---------- */
const sec = (s) => Math.round(s * TICK);
export function derive(stats) {
  return {
    speed: TUNE.speedBase + stats.speed * TUNE.speedPer,
    attack: TUNE.attackBase + stats.attack * TUNE.attackPer,
    guard: TUNE.armorBase - stats.armor * TUNE.armorPer,
    sight: TUNE.sightBase + stats.sensor * TUNE.sightPer,
    energy: TUNE.energyBase + stats.power * TUNE.energyPer,
  };
}
function spawnBot(f, i, p) {
  const d = derive(f.stats), face = unit(-p.x, -p.y);
  return {
    i, d, rules: f.rules?.length ? f.rules : [], x: p.x, y: p.y, vx: 0, vy: 0, fx: face.x, fy: face.y,
    hp: RULE.HP * 100, energy: d.energy, heat: 0, jam: 0, ammo: RULE.MISSILES, gunAt: 0, meleeAt: 0, missileAt: 0, dashAt: 0, dash: 0, dodge: false, dx: 0, dy: 0,
    swing: 0, swingBig: false, prey: -1, firedAt: -99, dashedAt: -99, hurtAt: -99, hurtBy: -1, side: i % 2 ? 1 : -1, seen: [null, null, null, null], roam: null,
    kills: 0, damage: 0, outAt: null, row: -1, act: "wait", used: [], shade: [], pushX: 0, pushY: 0, chain: 0, chainAt: -99, stun: 0, charged: false,
  };
}

/* ---------- その機体から見えるもの ---------- */
// 作戦の判定が読むのは、この「見えているもの」だけ。見失った敵は、最後に見た場所しか分からない
export function look(s, b) {
  const foes = [];
  for (const e of s.bots) {
    if (e === b || e.outAt !== null) continue;
    const d = gap(b, e);
    if (d <= b.d.sight && clear(b, e)) { foes.push({ i: e.i, x: e.x, y: e.y, vx: e.vx, vy: e.vy, hp: Math.ceil(e.hp / 100), d }); b.seen[e.i] = { x: e.x, y: e.y, at: s.tick }; }
  }
  // 距離もHPも同じ時は、右回りか左回りで先にいる方。番号で選ぶと、並びの早い機体だけが全員から狙われる。回る向きは、戦いの種で決める
  //   中央の向きから一回りする順に並べる。2機ずつの左右だけで比べると、3機に囲まれた時に順番が決まらない
  const c = len(b.x, b.y) > 1e-9 ? { x: -b.x, y: -b.y } : { x: 1, y: 0 }, cross = (ax, ay, bx, by) => ax * by - ay * bx;
  const back = (p) => { const k = cross(c.x, c.y, p.x - b.x, p.y - b.y); return k < 0 || (k === 0 && c.x * (p.x - b.x) + c.y * (p.y - b.y) < 0); };
  const round = (p, q) => s.hand * (back(p) - back(q) || -Math.sign(cross(p.x - b.x, p.y - b.y, q.x - b.x, q.y - b.y)));
  foes.sort((p, q) => p.d - q.d || p.hp - q.hp || round(p, q) || p.i - q.i);
  const r = len(b.x, b.y), t = s.tick / TICK;
  const incoming = s.shots.some((m) => m.by !== b.i && gap(m, b) < 7 && (m.vx * (b.x - m.x) + m.vy * (b.y - m.y)) > 0.93 * gap(m, b) * len(m.vx, m.vy));
  return {
    t, tick: s.tick, r, duel: !!s.duel, zone: zoneRadius(t, s.rule), shrinks: t >= (s.rule ?? RULE).ZONE_START, foes, item: s.item, incoming, alive: s.bots.filter((e) => e.outAt === null).length,
    hp: Math.ceil(b.hp / 100), energy: (b.energy / b.d.energy) * 100, hurt: s.tick - b.hurtAt <= TICK,
  };
}

const TEST = {
  always: () => true,
  outside_zone: (b, v) => v.r > v.zone,
  near_edge: (b, v) => v.r > v.zone - TUNE.edge,
  hp_below: (b, v, n) => v.hp <= n, hp_above: (b, v, n) => v.hp >= n,
  item_ready: (b, v) => v.item,
  enemy_visible: (b, v) => v.foes.length > 0, no_enemy: (b, v) => !v.foes.length,
  enemy_close: (b, v) => v.foes.length > 0 && v.foes[0].d <= TUNE.close,
  enemy_far: (b, v) => v.foes.length > 0 && v.foes[0].d >= TUNE.far,
  in_range: (b, v) => v.foes.length > 0 && v.foes[0].d <= TUNE.gun.range,
  enemy_hp_below: (b, v, n) => v.foes.some((e) => e.hp <= n),
  energy_below: (b, v, n) => v.energy <= n, energy_above: (b, v, n) => v.energy >= n,
  dash_short: (b) => b.energy < TUNE.dash.cost,
  heat_above: (b, v, n) => b.heat >= n, heat_below: (b, v, n) => b.heat <= n,
  overheated: (b) => b.jam > 0,
  missile_left: (b) => b.ammo > 0,
  under_fire: (b, v) => v.hurt, incoming: (b, v) => v.incoming,
  zone_shrinks: (b, v) => v.shrinks,
  time_after: (b, v, n) => v.t > n, time_before: (b, v, n) => v.t <= n,
  alive_at_most: (b, v, n) => v.alive <= n,
  duel: (b, v) => v.duel, super_ready: (b, v) => b.charged && v.tick >= b.superAt, // ためている0.8秒の間は、まだ使えない
};

function choose(b, v, target) {
  if (!v.foes.length) return null;
  if (target === "weak") return v.foes.reduce((p, q) => (q.hp < p.hp ? q : p));
  if (target === "attacker") return v.foes.find((e) => e.i === b.hurtBy) ?? v.foes[0];
  return v.foes[0];
}

/* ---------- 行動 ---------- */
const STOP = { x: 0, y: 0 };
const go = (b, to) => { const p = route(b, to); return unit(p.x - b.x, p.y - b.y); };
function sideways(b, e, v) {
  const u = unit(e.x - b.x, e.y - b.y);
  if (v.tick % 28 === 0 && len(b.vx, b.vy) < b.d.speed * 0.3) b.side = -b.side; // 壁に詰まったら向きを変える
  const p = { x: -u.y * b.side, y: u.x * b.side };
  return len(b.x + p.x * 4, b.y + p.y * 4) > v.zone - 1 ? { x: -p.x, y: -p.y } : p;
}
// 離れる向き。円の外へは逃げず、端では円に沿って回る
function backward(b, e, v) {
  const u = unit(b.x - e.x, b.y - e.y);
  if (len(b.x + u.x * 3, b.y + u.y * 3) < v.zone - 1.2) return u;
  const c = unit(b.x, b.y), turn = -c.y * u.x + c.x * u.y >= 0 ? 1 : -1;
  return unit(-c.y * turn - c.x * 0.35, c.x * turn - c.y * 0.35);
}
function keepRange(b, e, v, move, ideal) {
  if (move === "close") return e.d > 2.6 ? go(b, e) : STOP;
  if (move === "away") return e.d < TUNE.gun.range * 0.92 ? backward(b, e, v) : sideways(b, e, v);
  if (move === "side") return sideways(b, e, v);
  if (move === "stop") return STOP;
  if (e.d > ideal) return go(b, e);
  const p = sideways(b, e, v), q = e.d < ideal * 0.55 ? backward(b, e, v) : STOP;
  return unit(p.x + q.x, p.y + q.y);
}
function shelter(b, v, foe) {
  let best = null, cost = Infinity;
  for (const w of walls) {
    const u = unit(w.x - foe.x, w.y - foe.y), reach = (Math.abs(u.x) * (w.w + 2) + Math.abs(u.y) * (w.h + 2));
    const p = { x: w.x + u.x * reach, y: w.y + u.y * reach };
    if (len(p.x, p.y) > v.zone - 1) continue;
    const d = gap(b, p); if (d < cost) { cost = d; best = p; }
  }
  return best;
}
const recent = (b, v) => b.seen.reduce((best, m) => (m && v.tick - m.at < 6 * TICK && (!best || m.at > best.at) ? m : best), null);

const PACE = { get away() { return TUNE.reverse; }, get side() { return TUNE.strafe; } };
// 行動ごとに「いまできるなら、どう動くか」を返す。できない時は null で、次の行を見る
const PLAN = {
  return_zone: (b, v) => (v.r > v.zone - 2.5 ? { go: go(b, STOP) } : null),
  go_center: (b) => ({ go: len(b.x, b.y) > 2.2 ? go(b, STOP) : STOP }),
  get_item: (b, v) => (v.item ? { go: go(b, STOP) } : null),
  // 弾が届かない間は、どんな撃ち方でもまず近づく。届かない所でにらみ合ったまま、試合が止まらないようにする
  shoot: (b, v, e, r) => (e && !b.jam ? { go: e.d > TUNE.gun.range ? go(b, e) : keepRange(b, e, v, r.move ?? "auto", TUNE.gun.range * 0.8), pace: e.d > TUNE.gun.range ? undefined : PACE[r.move], fire: e.d <= TUNE.gun.range ? "gun" : null, at: e } : null),
  missile: (b, v, e, r) => (e && !b.jam && b.ammo > 0 && v.tick >= b.missileAt ? { go: keepRange(b, e, v, r.move ?? "auto", TUNE.gun.range * 0.8), pace: PACE[r.move], fire: "missile", at: e } : null),
  melee: (b, v, e) => (e && !b.jam ? { go: e.d > 2.4 ? go(b, e) : STOP, fire: e.d <= TUNE.melee.range ? "melee" : null, at: e } : null),
  dash_side: (b, v, e) => (canDash(b, v) ? { dash: e ? sideways(b, e, v) : unit(-b.fy * b.side, b.fx * b.side), at: e } : null),
  dash_away: (b, v, e) => (e && canDash(b, v) ? { dash: backward(b, e, v), at: e } : null),
  dash_in: (b, v, e) => (e && e.d > 3 && canDash(b, v) ? { dash: go(b, e), at: e } : null),
  approach: (b, v, e) => (e && e.d > 2.6 ? { go: go(b, e), at: e } : null), // 近づき終わったら、次の行へ。その場で立ち止まると、下の「近ければ格闘する」に進まず、何もしないまま倒される
  retreat: (b, v, e) => (e ? { go: backward(b, e, v), at: e } : null),
  // 隠れられるのは、1戦で合計 HIDE_SECONDS 秒まで。上限が無いと、隠れ続けて弱った最後の1機だけを倒す作戦が、4機の戦いで8割以上勝ってしまう
  hide: (b, v, e) => { if ((b.hid ?? 0) >= RULE.HIDE_SECONDS * TICK) return null; const foe = e ?? recent(b, v), p = foe && shelter(b, v, foe); return p ? { go: gap(b, p) > 0.6 ? go(b, p) : STOP } : null; },
  search: (b, v, e, r, rnd) => {
    if (e) return null; // 見つけたら、次の行へ
    const m = recent(b, v);
    if (m && gap(b, m) > 1.5) return { go: go(b, m) };
    if (!b.roam || gap(b, b.roam) < 2 || len(b.roam.x, b.roam.y) > v.zone - 2) {
      const u = unit(rnd() * 2 - 1, rnd() * 2 - 1), k = v.zone * (0.2 + 0.5 * rnd()); b.roam = { x: u.x * k, y: u.y * k };
      keepOut(b.roam); // 壁の中を行き先にすると、着けないので行き先が変わらず、壁の角で行ったり来たりする
    }
    return { go: go(b, b.roam) };
  },
  wait: (b, v, e) => ({ go: STOP, at: e }),
};
const canDash = (b, v) => b.energy >= TUNE.dash.cost && v.tick >= b.dashAt;

const fires = (b, v, r) => r.when.every((c) => TEST[c.kind](b, v, c.value));
// その行を、いま実行できるか。調べるだけなので、向きや行き先の覚え書きは元に戻す
function able(b, v, r) {
  const { side, roam } = b, foe = choose(b, v, r.target), ok = r.do === "search" ? !foe : !!PLAN[r.do](b, v, foe, r, () => 0);
  b.side = side; b.roam = roam; return ok;
}
function decide(b, v, rnd) {
  const lists = [b.rules, STANDARD];
  for (let k = 0; k < 2; k++) for (let i = 0; i < lists[k].length; i++) {
    const r = lists[k][i];
    if (!fires(b, v, r)) continue;
    const plan = PLAN[r.do](b, v, choose(b, v, r.target), r, rnd);
    if (plan && !k) for (let j = i + 1; j < b.rules.length; j++) if (fires(b, v, b.rules[j]) && able(b, v, b.rules[j])) { const m = (b.shade[j] ??= []); m[i] = (m[i] ?? 0) + 1; } // 当てはまり、実行もできたのに、上の行に先を越された回数
    if (plan) return { ...plan, row: k ? -1 : i, act: r.do };
  }
  return { go: STOP, row: -1, act: "wait" };
}

// 弾き飛ばす向きと強さ。まっすぐ押すのでなく、斜めへ飛ばして立ち位置を入れ替える。円の外や壁へは飛ばさない
//   どの向きも空いていなければ、円の中心の方へ。それも壁でふさがっていれば、近くまでにする
function blowTo(b, e, zone) {
  const u = unit(e.x - b.x, e.y - b.y), k = TUNE.melee.blow / 4, home = unit(-e.x, -e.y); // k は、押す力が弱まりきるまでに進む距離
  const ways = [[0.8, 0.6], [0.8, -0.6], [0, 1], [0, -1]].map(([c, s]) => ({ x: u.x * c - u.y * s * b.side, y: u.y * c + u.x * s * b.side }));
  for (const far of [1, 0.5, 0.25]) for (const p of [...ways, home]) {
    const to = { x: e.x + p.x * k * far, y: e.y + p.y * k * far };
    if ((p === home || len(to.x, to.y) < zone - 1) && clear(e, to, TUNE.body)) return { x: p.x * far, y: p.y * far };
  }
  return { x: 0, y: 0 };
}

/* ---------- 1戦 ---------- */
// fighters: 4機ぶんの { stats, rules, slot }。slot は出発位置 0〜3（省くと並び順）
//   arena は戦場（ARENAS の名前）。途中で待つ所がないので、壁を入れ替えても、ほかの戦いの計算とは混ざらない
//   戦場を渡した戦いは決勝で、残り2機で「最終対決」が始まる。予選と準決勝は渡さない
export function simulate(fighters, seed, gift = null, arena = null) {
  walls = arenaOf(arena).walls;
  // 計算の中の並び順は、戦いごとに種で混ぜ、記録だけ元の番号に戻す。ぶつかった時や同時の時の、先に計算した方の得が、いつも同じ番号に付かないように
  const lot = random(seed ^ 0x5bd1e995), order = fighters.map((_, i) => ({ i, k: lot() })).sort((p, q) => p.k - q.k || p.i - q.i).map((x) => x.i);
  try { return renumber(run(order.map((i) => ({ ...fighters[i], slot: fighters[i].slot ?? i })), seed, gift, arena), order); } finally { walls = WALLS; }
}
// order[k] は、計算の中で k 番だった機体の、元の番号
function renumber(rec, order) {
  const real = (k) => (Number.isInteger(k) ? order[k] : k), sorted = (list) => { const out = []; list.forEach((x, k) => { out[order[k]] = x; }); return out; };
  for (const e of rec.events) {
    for (const key of ["by", "to", "who"]) if (key in e) e[key] = real(e[key]);
    if (e.bots) e.bots = e.bots.map(real).sort((p, q) => p - q);
    if (e.shot) { e.shot.by = real(e.shot.by); e.shot.hit = real(e.shot.hit); }
  }
  for (const key of ["slots", "used", "dealt", "shade", "bots"]) rec[key] = sorted(rec[key]);
  rec.frames = rec.frames.map(sorted); for (const x of rec.ranking) x.who = real(x.who);
  return rec;
}
function run(fighters, seed, gift, arena) {
  const rnd = random(seed), s = { tick: 0, bots: fighters.map((f, i) => spawnBot(f, i, arenaOf(arena).spawns[f.slot ?? i])), shots: [], item: false, rule: ruleOf(gift), hand: seed % 2 ? 1 : -1 };
  const frames = [], events = [], add = (type, data) => events.push({ t: s.tick, type, ...data });
  let nextId = 1, lastAt = Infinity, boost = 1; // lastAt は一騎打ちが始まる刻み、boost はその後の威力の倍率
  const T = TUNE, last = RULE.SECONDS * TICK, plans = [];
  const alive = () => s.bots.filter((b) => b.outAt === null);
  const readyAt = (t) => { const at = t + sec(T.super.ready); return at % 2 ? at : at + 1; }; // 使えるようになるのは、行動を選ぶ刻み（奇数）。そうしないと、「大技が使えるなら」の行を選ぶ前に、ほかの行の射撃が大技を使ってしまう
  const charge = (b) => { b.heat = 0; b.charged = true; b.superAt = readyAt(s.tick); add("charge", { by: b.i }); }; // 大技をためる。superAt までは、射撃でも格闘でも出せない
  const snap = () => frames.push(s.bots.map((b) => (b.outAt !== null && b.outAt < s.tick ? 0 : [
    Math.round(b.x * 50), Math.round(b.y * 50), Math.round(b.fx * 9), Math.round(b.fy * 9), Math.ceil(b.hp / 100), Math.round(b.heat), Math.round((b.energy / b.d.energy) * 100),
    b.row, ACT.indexOf(b.act), (b.dodge ? 1 : 0) + (b.jam > 0 ? 2 : 0) + (b.swing > 0 ? 4 : 0) + (b.charged ? 8 : 0), b.ammo])));
  snap();

  while (s.tick < last) {
    s.tick++;
    const now = s.tick, hits = [];
    if (s.rule.ITEM_AT.includes(now / TICK) && !s.item) { s.item = true; add("item"); }

    // 1. 全機が同じ瞬間の様子を見て、行動を決める（0.1秒ごと）
    if (now % 2 === 1) {
      const live = alive();
      if (arena && live.length === 2) live.forEach((b, k) => { const e = live[1 - k]; b.seen[e.i] = { x: e.x, y: e.y, at: now }; }); // 決勝で残り2機になったら、見えない相手の居場所も分かる。2機が探し合ったまま、何十秒も戦わないことがあった
      const views = live.map((b) => look(s, b));
      live.forEach((b, k) => { if (!b.dash) plans[b.i] = decide(b, views[k], rnd); });
    }

    // 2. 全機が動く
    for (const b of alive()) {
      const p = plans[b.i];
      if (p.act === "hide") b.hid = (b.hid ?? 0) + 1;
      b.row = p.row; b.act = p.act; b.hot = b.jam > 0; b.used[p.row + 1] = (b.used[p.row + 1] ?? 0) + 1;
      if (p.dash && !b.dash && !b.stun && b.energy >= T.dash.cost && now >= b.dashAt) {
        b.dash = sec(T.dash.seconds); b.dx = p.dash.x; b.dy = p.dash.y; b.energy -= T.dash.cost; b.dashAt = now + sec(T.dash.every); b.dashedAt = now;
        add("dash", { by: b.i, row: b.row });
      }
      let wx = 0, wy = 0, grip = 0.32;
      b.dodge = b.dash > 0; // この瞬間にダッシュで動いた機体は、最後の一歩まで攻撃をよける
      if (b.dash) { b.dash--; wx = b.dx * T.dash.speed; wy = b.dy * T.dash.speed; grip = 1; }
      else if (b.stun) b.stun--; // 飛ばされている間は、自分では動けない
      else if (p.go) { const k = b.d.speed * (b.swing ? T.lunge : p.pace ?? 1); wx = p.go.x * k; wy = p.go.y * k; }
      b.vx += (wx - b.vx) * grip; b.vy += (wy - b.vy) * grip;
      b.x += (b.vx + b.pushX) / TICK; b.y += (b.vy + b.pushY) / TICK; b.pushX *= 0.8; b.pushY *= 0.8;
      keepOut(b);
      const f = p.at ? unit(p.at.x - b.x, p.at.y - b.y) : unit(b.vx, b.vy);
      if (f.x || f.y) { b.fx = f.x; b.fy = f.y; }
    }
    // 3. 全機が動き終わった位置で、格闘と射撃。並び順で有利・不利が出ないよう、押し出しは最後にまとめる
    const pushes = [], landed = [];
    for (const b of alive()) {
      const p = plans[b.i], foe = p.at ? s.bots[p.at.i] : null;
      if (b.swing) { // 振りかぶった後、当たる距離に残っていれば命中
        if (--b.swing === 0) {
          const e = s.bots[b.prey], ok = e.outAt === null && !e.dodge && gap(b, e) <= T.melee.range + 0.4 && clear(b, e);
          if (ok) landed.push([b, e]); else add("swing", { by: b.i, to: e.i, hit: false, row: b.swingRow });
        }
      } else if (p.fire && !b.stun && foe && foe.outAt === null && !b.jam && !b.dodge) {
        // 大技になるかは、振りかぶった時に決める。当たった時に決めると、用意ができる前に選ばれた格闘が、「大技が使えるなら撃つ」のための大技を使ってしまう
        if (p.fire === "melee" && now >= b.meleeAt) { b.swing = sec(T.melee.windup + rnd() * 0.2); b.prey = foe.i; b.swingRow = b.row; b.swingBig = b.charged && now >= b.superAt; b.meleeAt = now + sec(T.melee.every * (0.8 + 0.4 * rnd())); } // 少しずらす。2機が鏡のように同時に殴り続けないように
        const gun = p.fire === "gun" && now >= (b.charged ? b.superAt : b.gunAt), missile = p.fire === "missile" && now >= b.missileAt && b.ammo > 0;
        if (gun || missile) {
          const big = gun && b.charged, w = big ? T.super : gun ? T.gun : T.missile, lead = gun ? (gap(b, foe) / w.speed) * 0.75 : 0;
          const u = unit(p.at.x + p.at.vx * lead - b.x, p.at.y + p.at.vy * lead - b.y), j = gun && !big ? (rnd() + rnd() - 1) * T.gun.spread : 0, d = unit(u.x - u.y * j, u.y + u.x * j);
          const m = { id: nextId++, kind: big ? "super" : p.fire, by: b.i, row: b.row, to: foe.i, x: b.x + d.x * 1.2, y: b.y + d.y * 1.2, vx: d.x * w.speed, vy: d.y * w.speed, power: w.damage * b.d.attack * boost, ends: now + (gun ? sec((T.gun.range + 2) / w.speed) : sec(w.life)), lost: false };
          s.shots.push(m); b.firedAt = now; b.heat += w.heat ?? 0; if (big) b.charged = false; // 大技は、たまった熱を使い切った後の1発なので、熱を出さない
          if (gun) b.gunAt = now + sec(T.gun.every); else { b.missileAt = now + sec(w.every); b.ammo--; }
          m.log = { id: m.id, kind: m.kind, by: b.i, row: b.row, x: r2(m.x), y: r2(m.y), path: gun ? undefined : [] };
          add("shot", { shot: m.log });
          if (b.heat >= RULE.HEAT_MAX && boost > 1) charge(b); // 一騎打ちの間は、過熱せずに、次の1発が大技になる
          else if (b.heat >= RULE.HEAT_MAX && now !== lastAt) /* 一騎打ちが始まる刻みでは、熱が0に戻るので過熱しない */ { b.heat = RULE.HEAT_MAX; b.jam = sec(RULE.OVERHEAT_SECONDS); add("overheat", { by: b.i }); }
        }
      }
      if (b.jam && --b.jam === 0) b.heat = 0;
      else if (!b.jam && now - b.firedAt > sec(T.coolRest)) b.heat = Math.max(0, b.heat - T.cool / TICK);
      if (now - b.dashedAt > sec(T.energyRest)) b.energy = Math.min(b.d.energy, b.energy + T.energyBack / TICK);
    }
    // 同じ瞬間に当たった格闘は、受けた機体ごとにまとめて数える。3回目に届いたら、強い一撃は1機だけ（同時なら抽選）
    for (const e of new Set(landed.map(([, to]) => to))) {
      const by = landed.filter(([, to]) => to === e).map(([b]) => b), chain = (now - e.chainAt <= sec(T.melee.within) ? e.chain : 0) + by.length, ready = by.filter((b) => b.swingBig), from = ready.length ? ready : chain < T.melee.chain ? [] : by, strong = from.length ? from[from.length > 1 ? Math.floor(rnd() * from.length) : 0] : null;
      for (const b of by) {
        const blow = b === strong, big = blow && ready.includes(b); hits.push({ by: b.i, to: e.i, power: (big ? T.super.melee : T.melee.damage * (blow ? T.melee.blowPower : 1)) * b.d.attack * boost, kind: big ? "super" : "melee", row: b.swingRow, blow });
        if (big) b.charged = false; else if (boost > 1 && !b.charged) { b.heat += T.super.gain; if (b.heat >= RULE.HEAT_MAX) charge(b); } // 一騎打ちの間は、格闘を当てても熱がたまり、次の格闘が大技になる
        pushes.push([e, blow ? blowTo(b, e, zoneRadius(now / TICK, s.rule)) : strong ? { x: 0, y: 0 } : unit(e.x - b.x, e.y - b.y), blow]); // 弾き飛ばす時は、ほかの打撃で向きを変えない
        if (blow) { b.meleeAt = now + sec(T.melee.rest); b.side = -b.side; }
        add("swing", { by: b.i, to: e.i, hit: true, row: b.swingRow, ...(blow && { blow }), ...(big && { big }) });
      }
      e.chain = strong ? 0 : chain; e.chainAt = now;
    }
    for (const [e, u, blow] of pushes) { const k = blow ? T.melee.blow : T.melee.push; e.pushX += u.x * k; e.pushY += u.y * k; if (blow) { e.stun = sec(T.melee.stun); e.swing = 0; e.vx = e.vy = 0; } }
    // 機体どうしは重ならない
    // 動かす量を全部の組で先に数え、全機を同時に動かす。1組ずつ動かすと、後の組ほど動いた後の位置で数えることになる
    //   壁に押し返されて離れきれない時は、1回おきに、壁に沿って横へもずらす。横の向きは2機で反対になる
    const live = alive();
    for (let n = 0; n < 24; n++) {
      const move = live.map(() => ({ x: 0, y: 0 })); let touch = false;
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const a = live[i], b = live[j], d = gap(a, b), over = T.body * 2 - d; if (over <= 0.01) continue;
        let u = d > 1e-6 ? unit(a.x - b.x, a.y - b.y) : { x: 1, y: 0 }; touch = true;
        if (n > 2 && n % 2) u =unit(u.x - u.y * s.hand, u.y + u.x * s.hand);
        move[i].x += u.x * over / 2; move[i].y += u.y * over / 2; move[j].x -= u.x * over / 2; move[j].y -= u.y * over / 2;
      }
      if (!touch) break;
      live.forEach((b, i) => { b.x += move[i].x; b.y += move[i].y; keepOut(b); });
    }

    // 4. 弾を進める。壁で消え、よけている機体は素通りする。撃った機体が脱落していても飛び続ける
    s.shots = s.shots.filter((m) => {
      const w = T[m.kind];
      if (m.kind === "missile" && !m.lost) {
        const e = s.bots[m.to];
        if (e.outAt !== null || !clear(m, e)) m.lost = true;
        else { const u = unit(e.x - m.x, e.y - m.y), d = unit(m.vx / w.speed + u.x * w.turn, m.vy / w.speed + u.y * w.turn); m.vx = d.x * w.speed; m.vy = d.y * w.speed; if (e.dodge && gap(m, e) < 3) m.lost = true; }
      }
      const nx = m.x + m.vx / TICK, ny = m.y + m.vy / TICK, wall = wallHit(m.x, m.y, nx, ny);
      let best = null, at = wall ?? 2;
      for (const e of s.bots) {
        if (e.i === m.by || e.outAt !== null || e.dodge) continue;
        const dx = nx - m.x, dy = ny - m.y, k = Math.min(1, Math.max(0, ((e.x - m.x) * dx + (e.y - m.y) * dy) / (dx * dx + dy * dy)));
        if (len(m.x + dx * k - e.x, m.y + dy * k - e.y) <= w.reach && k < at) { at = k; best = e; }
      }
      const done = best || wall !== null || now >= m.ends, k = best || wall !== null ? at : 1;
      m.x += (nx - m.x) * k; m.y += (ny - m.y) * k;
      if (m.log.path && (now % 2 === 0 || done)) m.log.path.push(now, r2(m.x), r2(m.y));
      if (best) hits.push({ by: m.by, to: best.i, power: m.power, kind: m.kind, row: m.row, blow: m.kind === "super" });
      if (best && m.kind === "super") { const u = blowTo(s.bots[m.by], best, zoneRadius(now / TICK, s.rule)); best.pushX = u.x * T.melee.blow; best.pushY = u.y * T.melee.blow; best.stun = sec(T.melee.stun); best.swing = 0; best.vx = best.vy = 0; } // 大技も、格闘の3回目と同じように弾き飛ばす
      if (done) Object.assign(m.log, { end: now, ex: r2(m.x), ey: r2(m.y), hit: best ? best.i : wall !== null ? "wall" : null });
      return !done;
    });

    // 5. 同じ瞬間の攻撃をすべて反映 → 円の外のダメージ → 生き残りの確認
    settle(s, hits, now, rnd, add);
    for (const b of alive()) {
      if (len(b.x, b.y) > zoneRadius(now / TICK, s.rule)) b.hp = Math.max(0, b.hp - (RULE.ZONE_DAMAGE * 100) / TICK);
      if (b.hp <= 0) { b.outAt = now; add("out", { who: b.i, by: b.ko?.by ?? null, kind: b.ko?.kind ?? null, row: b.row, how: b.ko?.row ?? null, ...(b.hot && { jam: true }) }); } // jam は、行動を選んだ時に過熱していて攻撃できなかった印。row は倒れた側の行、how は倒した側が攻撃を始めた時の行
    }
    // 6. 回復。出ているのは同時に1個まで（30秒の分が残っていれば、60秒には増えない）。同時に触れたら HP の低い機体、同じなら抽選
    if (s.item) {
      const near = alive().filter((b) => len(b.x, b.y) <= T.itemReach), low = Math.min(...near.map((b) => b.hp)), ties = near.filter((b) => b.hp === low);
      if (ties.length) { const b = ties.length > 1 ? ties[Math.floor(rnd() * ties.length)] : ties[0], from = b.hp; b.hp = Math.min(RULE.HP * 100, b.hp + s.rule.ITEM_HEAL * 100); s.item = false; add("heal", { who: b.i, amount: Math.round((b.hp - from) / 100) }); }
    }
    const left = alive().length;
    // 7. 敵を倒した機体は回復する。戦わずに逃げ続けるのが一番強い、とならないように。最後の1機を決めた一撃では回復しない（残りHPの見え方を変えないため）
    if (left > 1) for (const e of s.bots) {
      const b = e.outAt === now && e.ko ? s.bots[e.ko.by] : null; if (!b || b.outAt !== null) continue;
      const from = b.hp; b.hp = Math.min(RULE.HP * 100, b.hp + RULE.KILL_HEAL * 100); if (b.hp > from) add("spoil", { who: b.i, amount: Math.round((b.hp - from) / 100) });
    }
    // 8. 一騎打ち（決勝では最終対決）。最後の撃破を見せる間を置いてから始める。円が縮む前に2機になっていたら、縮み始めるまで待つ
    if (left === 2 && lastAt === Infinity) { lastAt = Math.max(now + TICK, s.rule.ZONE_START * TICK + TICK); lastAt += lastAt % 2; } // 様子を残すのは偶数の刻みだけ。そこに合わせ、時間を止めている間に、回復した後の数字が見えるようにする
    if (now === lastAt && left === 2) {
      boost = RULE.LAST_ATTACK; s.duel = true; for (const b of alive()) Object.assign(b, { heat: 0, jam: 0, charged: b.kills > 0, superAt: readyAt(now) }, arena && { hp: Math.min(RULE.HP * 100, b.hp + RULE.LAST_HEAL * 100), energy: b.d.energy, ammo: Math.max(1, b.ammo) });
      add(arena ? "last" : "duo", { bots: alive().map((b) => b.i) });
    }
    if (now % 2 === 0 || left <= 1) snap();
    if (left <= 1) break;
  }
  for (const m of s.shots) Object.assign(m.log, { end: s.tick, ex: r2(m.x), ey: r2(m.y), hit: null });
  const bots = s.bots.map((b) => ({ alive: b.outAt === null, outAt: b.outAt, kills: b.kills, hp: b.hp, damage: b.damage }));
  return { version: 1, seed, ...(gift && { gift }), ...(arena && { arena }), ticks: s.tick, frames, events, slots: s.bots.map((b, i) => fighters[i].slot ?? i), used: s.bots.map((b) => Array.from(b.used, (n) => n ?? 0)), dealt: s.bots.map((b) => b.rules.map((_, j) => b.dealt?.[j] ?? 0)), shade: s.bots.map((b) => b.rules.map((_, j) => { const m = b.shade[j] ?? [], all = m.reduce((x, n) => x + n, 0); return all ? m.findIndex((n) => n >= all * 0.1) : -1; })), bots, ranking: rankBattle(bots, rnd) };
}
const r2 = (n) => Math.round(n * 50);
export const ACT = ["return_zone", "go_center", "get_item", "shoot", "melee", "missile", "dash_side", "dash_away", "dash_in", "approach", "retreat", "hide", "search", "wait"];

// 同じ瞬間に当たった攻撃を、受けた機体ごとにまとめて反映する（ルールブック4ページ 03）
export function settle(s, hits, now, rnd, add = () => {}) {
  for (const b of s.bots) {
    const mine = hits.filter((h) => h.to === b.i);
    if (!mine.length || b.outAt !== null) continue;
    for (const h of mine) h.dmg = Math.max(1, Math.round(h.power * b.d.guard * 100));
    const sum = mine.reduce((n, h) => n + h.dmg, 0), real = Math.min(sum, b.hp);
    const top = mine.reduce((m, h) => Math.max(m, h.dmg), 0), best = mine.filter((h) => h.dmg === top);
    const winner = best.length > 1 && real === b.hp ? best[Math.floor(rnd() * best.length)] : best[0];
    // 残り HP を超える分は除き、威力に応じて分ける。割り切れない端数は、一番大きい攻撃に付ける
    let rest = real;
    for (const h of mine) { h.share = Math.floor((real * h.dmg) / sum); rest -= h.share; }
    winner.share += rest;
    b.hp -= real; b.hurtAt = now; b.hurtBy = winner.by;
    for (const h of mine) { const from = s.bots[h.by]; from.damage += h.share; if (h.row >= 0) { from.dealt ??= []; from.dealt[h.row] = (from.dealt[h.row] ?? 0) + h.share; } add("hit", { by: h.by, to: b.i, kind: h.kind, dmg: Math.round(h.share / 10) / 10, ...(h.blow && { blow: true }) }); }
    if (b.hp <= 0) { b.ko = { by: winner.by, kind: winner.kind, row: winner.row }; s.bots[winner.by].kills++; }
  }
}

// 1戦の順位。生存 → 撃破数 → 残りHP → 与ダメージ。脱落機は遅い順 → 撃破数 → 与ダメージ。
// すべて同じなら、その機体だけで抽選し、drawn に印を付ける（画面で「抽選」と出す）
export function rankBattle(bots, rnd) {
  const key = (b) => (b.alive ? [1, b.kills, b.hp, b.damage] : [0, b.outAt, b.kills, b.damage]);
  const cmp = (p, q) => { for (let i = 0; i < 4; i++) if (p.key[i] !== q.key[i]) return q.key[i] - p.key[i]; return 0; };
  const list = bots.map((b, i) => ({ i, key: key(b), lot: rnd() }));
  const out = [...list].sort((p, q) => cmp(p, q) || p.lot - q.lot);
  return out.map((x, n) => ({ who: x.i, rank: n + 1, points: RULE.POINTS[n], drawn: list.some((y) => y !== x && cmp(x, y) === 0) }));
}

// 能力の検査。10〜30の整数が5つ、合計100
export function validStats(stats) {
  return !!stats && typeof stats === "object" && STATS.every((k) => Number.isInteger(stats[k]) && stats[k] >= RULE.STAT_MIN && stats[k] <= RULE.STAT_MAX) && STATS.reduce((n, k) => n + stats[k], 0) === RULE.STAT_TOTAL;
}
