// 作戦（plan.js の形）のとおりに、片方の兵士5人へ命令を出す。AI の側と練習プログラムの側で使う。
// 人と同じ order() だけを使うので、人にできないことはしない。
import { clamp, dist } from "./battlefield.js";
import { FRAG, RULES, SMOKE, SNIPE, WALL, other } from "./rules.js";

// 反応の速さと正確さ。練習プログラムは、わざと遅く・雑にしてある
// fragFrom: 手榴弾を投げ始める時刻（秒）。練習プログラムは、相手の人が操作を覚えるまで待つ
// push: だれも倒れない時間が何秒続いたら攻めを強め始め、何秒で一番強くするか。練習は動きが遅いので、早めに始める
export const SKILL = {
  ai: { think: [2.5, 5], dodge: 0.75, spread: 0.02, snipeEvery: 5, steady: 0.35, fragFrom: 0, push: [7, 10] },
  program: { think: [4.5, 9], dodge: 0.3, spread: 0.06, snipeEvery: 4, steady: 0.2, fragFrom: 15, push: [5, 9] },
};
const GAP = 5; // 同じ条件でくり返す時に、あける秒数
const CLOSE = 0.42; // これより近い敵を「近づいてきた」とみなす
// だれも倒れない時間が続いた時に、攻めを強めた先の値。強まり始める時刻と一番強くなる時刻は SKILL の push。
// want: 敵との間合い ／ guard: 物陰の大事さ ／ side: 敵の横へ出る大事さ ／ next: 次に動くまでの秒数 ／ stay: ここまで近づいて撃てるなら、止まって撃ち続ける
const PUSH = { want: 0.12, guard: 0.3, side: 2.4, next: 0.5, think: 0.25, walk: 0.8, stay: 0.3, steady: 0.8, stance: { attack: 1, balanced: 1, defend: 0.7 } }; // 守りの作戦には、弱めに効かせる
const mix = (a, b, k) => a + (b - a) * k;

export class Commander {
  constructor(battle, side, plan, skill = SKILL.ai) {
    Object.assign(this, { battle, side, plan, skill });
    this.stance = plan.stance; this.formation = plan.formation;
    this.rules = plan.rules.map((r) => ({ ...r, left: r.times, nextAt: 0 }));
    this.log = []; // どの条件が、いつ動いたか（本人の画面に出す）
    this.nextLook = 0; this.nextSnipe = 3; this.fireAt = null;
    this.minds = new Map(battle.alive(side).map((u, i) => [u.id, { flank: i % 2 === 1, thinkAt: battle.between(0.3, 2.5), dodged: new Set() }]));
    battle.team[side].focus = plan.focus;
  }

  get mine() { return this.battle.alive(this.side); }
  get foes() { return this.battle.alive(other(this.side)); }
  // 攻めの強さ 0〜1。だれかが倒れると 0 に戻る
  get push() {
    const [from, full] = this.skill.push;
    return clamp((this.battle.time - this.battle.quietFrom - from) / (full - from), 0, 1) * PUSH.stance[this.stance];
  }

  step() {
    const b = this.battle;
    if (b.result) return;
    if (this.fireAt && b.time >= this.fireAt) { b.order(this.side, { type: "fire" }); this.fireAt = null; }
    if (b.time < this.nextLook) return;
    this.nextLook = b.time + 0.2;
    if (!this.mine.length || !this.foes.length) return;
    this.dodge(); this.runRules(); this.snipe();
    for (const u of this.mine) this.think(u);
  }

  /* ---------- 条件と行動 ---------- */
  runRules() {
    for (const [i, r] of this.rules.entries()) {
      if (r.left <= 0 || this.battle.time < r.nextAt || !this.holds(r)) continue;
      if (!this.act(r)) { r.nextAt = this.battle.time + 0.6; continue; } // 投げられる相手がいない等。少し待って見直す
      r.left--; r.nextAt = this.battle.time + GAP;
      this.log.push({ rule: i, at: Math.round(this.battle.time) });
    }
  }

  holds({ when, value }) {
    const { mine, foes, battle } = this, time = battle.time;
    const power = (list) => list.length * 10 + list.reduce((n, u) => n + u.hp, 0);
    if (when === "start") return time >= 1;
    if (when === "time_after") return time >= value;
    if (when === "time_left") return RULES.timeLimit - time <= value;
    if (when === "allies_at_most") return mine.length <= value;
    if (when === "enemies_at_most") return foes.length <= value;
    if (when === "losing") return power(mine) < power(foes);
    if (when === "winning") return power(mine) > power(foes);
    if (when === "enemy_cluster") return foes.some((f) => foes.filter((o) => dist(o, f) < FRAG.radius).length >= value);
    if (when === "enemy_dug_in") return foes.some((f) => f.still > 4.5 && f.covered);
    if (when === "enemy_close") return foes.some((f) => mine.some((u) => dist(u, f) < CLOSE));
    if (when === "under_fire") return mine.some((u) => u.fear > 1.1);
    return false;
  }

  act(rule) {
    if (rule.do === "frag") return this.throwFrag(rule);
    if (rule.do === "smoke") return this.throwSmoke();
    if (rule.do === "wall") return this.buildWall();
    if (rule.do === "flank" || rule.do === "together" || rule.do === "line") this.formation = rule.do; else this.stance = rule.do;
    for (const m of this.minds.values()) m.thinkAt = Math.min(m.thinkAt, this.battle.time + this.battle.between(0, 1.2)); // 切り替えたら、すぐ動き出す
    return true;
  }

  jitter() { return this.battle.between(-this.skill.spread, this.skill.spread); }

  // 味方を巻き込まず、一番多く傷つけられる所へ投げる。動いている敵は、よけられるので避ける
  throwFrag(rule) {
    if (this.battle.time < this.skill.fragFrom) return false;
    const { mine, foes } = this, hurt = (d) => (d < FRAG.near ? 3 : d < FRAG.middle ? 2 : d < FRAG.radius ? 1 : 0);
    let best = null, score = 1.5;
    for (const f of foes) {
      if (f.state === "move" || (rule.when === "enemy_dug_in" && !(f.still > 4.5 && f.covered)) || !mine.some((u) => u.state !== "throw" && dist(u, f) < FRAG.reach)) continue;
      const near = foes.map((o) => ({ o, d: dist(o, f) })).filter((e) => e.d < FRAG.radius);
      if (rule.when === "enemy_cluster" && near.length < rule.value) continue;
      const p = { x: near.reduce((n, e) => n + e.o.x, 0) / near.length, z: near.reduce((n, e) => n + e.o.z, 0) / near.length };
      const s = foes.reduce((n, o) => n + Math.min(o.hp, hurt(dist(o, p))), 0) - 2 * mine.reduce((n, u) => n + hurt(dist(u, p)), 0);
      if (s > score) { score = s; best = p; }
    }
    return !!best && this.battle.order(this.side, { type: "frag", x: best.x + this.jitter(), z: best.z + this.jitter() }).ok;
  }

  // 一番撃たれている味方と、その味方を狙う敵の間をふさぐ
  throwSmoke() {
    const { foes } = this, u = [...this.mine].sort((a, b) => b.fear - a.fear || Number(a.covered) - Number(b.covered))[0];
    const f = foes.reduce((a, b) => (dist(a, u) < dist(b, u) ? a : b)), k = clamp(0.24 / (dist(u, f) || 1), 0.2, 0.5);
    const p = { x: u.x + (f.x - u.x) * k + this.jitter(), z: u.z + (f.z - u.z) * k + this.jitter() };
    return dist(u, p) < SMOKE.reach && this.battle.order(this.side, { type: "smoke", ...p }).ok;
  }

  // 物陰にいない味方の前に、敵へ向けて横向きに積む
  buildWall() {
    const list = this.mine.filter((u) => u.state === "hold" && !u.job).sort((a, b) => Number(a.covered) - Number(b.covered) || b.fear - a.fear);
    for (const u of list) {
      const f = this.foes.reduce((a, b) => (dist(a, u) < dist(b, u) ? a : b)), d = dist(u, f) || 1, dx = (f.x - u.x) / d, dz = (f.z - u.z) / d;
      for (const length of [0.2, 0.14]) {
        const x = u.x + dx * 0.06, z = u.z + dz * 0.06, h = length / 2;
        if (this.battle.order(this.side, { type: "wall", ax: x - dz * h, az: z + dx * h, bx: x + dz * h, bz: z - dx * h }).ok) return true;
      }
    }
    return false;
  }

  /* ---------- ひとりずつの動き ---------- */
  dodge() {
    for (const g of this.battle.nades) {
      if (g.kind !== "frag" || g.t < 0) continue;
      for (const u of this.mine) {
        const mind = this.minds.get(u.id);
        if (u.state !== "hold" || dist(u, g) > FRAG.radius || mind.dodged.has(g.id)) continue;
        mind.dodged.add(g.id);
        if (this.battle.random() > this.skill.dodge) continue;
        const away = Math.atan2(u.z - g.z, u.x - g.x);
        for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
          const x = g.x + Math.cos(away + turn) * (FRAG.radius + 0.05), z = g.z + Math.sin(away + turn) * (FRAG.radius + 0.05);
          if (this.battle.field.ok(x, z) && this.battle.order(this.side, { type: "move", id: u.id, x, z }).ok) break;
        }
        mind.thinkAt = this.battle.time + 2;
      }
    }
  }

  snipe() {
    const b = this.battle, aiming = b.team[this.side].aim;
    if (!this.plan.snipe || aiming || this.fireAt || b.time < b.team[this.side].aimReadyAt + this.skill.snipeEvery * (1 - this.push) || b.time < this.nextSnipe) return;
    this.nextSnipe = b.time + 1;
    const value = (f) => (this.plan.focus === "weak" ? -f.hp : this.plan.focus === "moving" ? Number(f.state === "move") : 0) * 2 - Math.min(...this.mine.map((u) => dist(u, f)));
    for (const f of [...this.foes].sort((p, q) => value(q) - value(p))) {
      if (!b.order(this.side, { type: "aim", id: f.id }).ok) continue;
      this.fireAt = b.time + SNIPE.close + (b.random() < mix(this.skill.steady, PUSH.steady, this.push) ? 0.1 : b.between(-0.4, 0.9)); // 毎回ぴったりにはしない
      return;
    }
  }

  think(u) {
    const b = this.battle, mind = this.minds.get(u.id), { push } = this;
    if (u.state !== "hold" || u.job || b.team[this.side].aim?.shooter === u) return;
    if (push > 0) mind.thinkAt = Math.min(mind.thinkAt, b.time + mix(this.skill.think[1], PUSH.next, push)); // 前に決めた「次に動く時刻」も早める
    if (push > 0.3 && u.peek && u.foe && !u.foe.dead && !b.smoked(u, u.foe) && dist(u, u.foe) < PUSH.stay) return;
    if (b.time < mind.thinkAt && u.blind < 2.4) return;
    if (this.mine.filter((o) => o.state === "move").length >= Math.max(1, Math.ceil(this.mine.length * 0.4))) { mind.thinkAt = b.time + 0.5; return; } // 一度に走るのは2人まで
    mind.thinkAt = b.time + b.between(...this.skill.think) * (this.stance === "attack" ? 0.7 : this.stance === "defend" ? 1.4 : 1) * mix(1, PUSH.think, push);
    const spot = this.pickSpot(u, mind);
    if (spot && dist(spot, u.home) > 0.05) b.order(this.side, { type: "move", id: u.id, x: spot.x, z: spot.z });
    u.blind = 0;
  }

  // 次に向かう物陰を選ぶ。敵から守られ、こちらからは撃て、構えに合った距離の所ほど点が高い
  pickSpot(u, mind) {
    const b = this.battle, { foes, mine, stance, formation, push } = this, near = foes.reduce((p, q) => (dist(p, u) < dist(q, u) ? p : q));
    const retreat = u.hp <= this.plan.retreatHp && mine.length > 1 && push < 0.5, flank = formation === "flank" && mind.flank;
    const usual = retreat ? 0.95 : stance === "attack" ? clamp(0.7 - b.time * 0.01, 0.3, 0.7) : stance === "defend" ? 0.95 : clamp(0.85 - b.time * 0.006, 0.45, 0.85);
    const want = mix(usual, PUSH.want, push), guard = mix(stance === "defend" || retreat ? 2.8 : 2.1, PUSH.guard, push), side = flank ? 2.8 : mix(0.8, PUSH.side, push);
    const mates = mine.filter((o) => o !== u), cx = mates.reduce((n, o) => n + o.home.x, 0) / (mates.length || 1), cz = mates.reduce((n, o) => n + o.home.z, 0) / (mates.length || 1);
    let best = null, score = -Infinity;
    for (const s of b.field.spots) {
      const walk = dist(s, u.home);
      if (walk > (stance === "attack" ? 0.8 : mix(0.55, PUSH.walk, push)) || mates.some((o) => dist(o.home, s) < 0.06)) continue;
      const covered = foes.filter((f) => b.field.covered(s.x, s.z, f)).length / foes.length;
      const flanks = foes.filter((f) => !b.field.covered(f.home.x, f.home.z, { ...s, y: 0 })).length / foes.length; // 敵の物陰の横に出られるか
      const canShoot = b.peekAt({ home: s }, near);
      let v = covered * guard + (canShoot ? 1.3 : retreat ? 0 : -0.6) + flanks * side -Math.abs(dist(s, near) - (flank ? Math.min(want, 0.4) : want)) * 2.2 - walk * 0.5 + b.between(0, 0.7);
      if (formation === "together" && mates.length) v -= Math.hypot(s.x - cx, s.z - cz) * 1.6;
      if (formation === "line" && mates.some((o) => Math.abs(o.home.x - s.x) < 0.07)) v -= 0.4;
      if (v > score) { score = v; best = s; }
    }
    return best;
  }
}
