// 作戦（plan.js の形）のとおりに、片方の兵士5人へ命令を出す。AI の側と練習プログラムの側で使う。
// 人と同じ order() だけを使うので、人にできないことはしない。
import { clamp, dist } from "./battlefield.js";
import { FRAG, LINE, RULES, SMOKE, SNIPE, WALL, other } from "./rules.js";

// 反応の速さと正確さ。練習プログラムは、わざと遅く・雑にしてある
// fragFrom: 手榴弾を投げ始める時刻（秒）。練習プログラムは、相手の人が操作を覚えるまで待つ
// push: だれも倒れない時間が何秒続いたら攻めを強め始め、何秒で一番強くするか。練習は動きが遅いので、早めに始める
// apart: 手榴弾1つでまとめて倒されないよう、味方と離れた所を選ぶ強さ。勝ち抜きの相手（rivals.js）だけが使う。書かなければ 0
export const SKILL = {
  ai: { think: [2.5, 5], dodge: 0.75, spread: 0.02, snipeEvery: 5, steady: 0.35, fragFrom: 0, push: [10, 14] },
  program: { think: [4.5, 9], dodge: 0.3, spread: 0.06, snipeEvery: 4, steady: 0.2, fragFrom: 15, push: [8, 12] },
};
const GAP = 5; // 同じ条件でくり返す時に、あける秒数
const SCATTER = 12; // apart のある相手が、始まりの固まりから早めに散る時間（秒）
const MEET = 0.3; // 走っている途中で、これより近くに敵が見えたら、止まって撃ち合う
const CLOSE = 0.42; // これより近い敵を「近づいてきた」とみなす
// だれも倒れない時間が続いた時に、攻めを強めた先の値。強まり始める時刻と一番強くなる時刻は SKILL の push。
// want: 敵との間合い ／ guard: 物陰の大事さ ／ side: 敵の横へ出る大事さ ／ next: 次に動くまでの秒数 ／ stay: ここまで近づいて撃てるなら、止まって撃ち続ける
const PUSH = { want: 0.26, guard: 0.3, side: 2.4, next: 0.5, think: 0.25, walk: 0.8, stay: 0.3, steady: 0.8, stance: { attack: 1, balanced: 1, defend: 0.7, camp: 1 } }; // 守りの作戦には、弱めに効かせる
// 「動かずに守る」側は、攻めを強め始めるのをこの秒数だけ遅らせて、先に相手を来させる。
// CAMP_LOOK 秒を過ぎても相手が出てこない時は、どちらも動かないまま長引くので、逆にこの秒数だけ早める
const CAMP_WAIT = 4, CAMP_LOOK = 9;
export const LINE = { blue: -0.9, orange: -1.4 }; // 守る側が、ふだん越えない線（z）。あいだが机の真ん中
// 右から・左から回り込む時に、順に通る所。画面で見た右と左の端で、青の側から並べてある
const LANES = { left: [{ x: -0.4, z: -0.8 }, { x: -0.53, z: -1.22 }], right: [{ x: 0.4, z: -0.68 }, { x: 0.52, z: -1.15 }] };
const laneOf = (route, i, n) => { const left = i < (route === "left" ? 2 : 1), right = i >= n - (route === "right" ? 2 : 1); return left && (route === "left" || route === "both") ? "left" : right && (route === "right" || route === "both") ? "right" : null; };
const mix = (a, b, k) => a + (b - a) * k;
// 作戦タイム（council.js）の命令ごとの構え。従来の試合では使わない
const TOLD = { attack: "attack", flank: "balanced", defend: "defend", retreat: "camp" };
const RUSH = 0.5; // 「攻める」と命令された時の、攻めの強さの下限

export class Commander {
  constructor(battle, side, plan, skill = SKILL.ai) {
    Object.assign(this, { battle, side, plan, skill });
    this.stance = plan.stance; this.formation = plan.formation;
    this.rules = plan.rules.map((r) => ({ ...r, left: r.times, nextAt: 0 }));
    this.log = []; // どの条件が、いつ動いたか（本人の画面に出す）
    this.kept = -1; // 作戦タイムで、いまの命令の元になっている決まりの番号。次の決まりが動くまで続ける（council.js の autoOrder）
    this.nextLook = 0; this.nextSnipe = 3 + battle.random() * 4; this.lull = 0; this.fireAt = null; // lull: 次に狙うまでの間の、ばらつき（秒）
    this.minds = new Map(battle.alive(side).map((u, i, all) => {
      const lane = laneOf(plan.route, i, all.length); // 通る側が決まっている時は、その端に近い兵士が回り込む
      return [u.id, { flank: lane ? true : (plan.route ?? "any") === "any" && i % 2 === 1, lane, leg: 0, tries: 0, thinkAt: battle.between(0.3, 2.5), dodged: new Set() }];
    }));
    battle.team[side].focus = plan.focus;
  }

  get mine() { return this.battle.alive(this.side); }
  get foes() { return this.battle.alive(other(this.side)); }
  // 攻めの強さ 0〜1。だれかが倒れると 0 に戻る
  get push() {
    if (this.told === "defend" || this.told === "retreat") return 0; // 守る・引くと命令された間は、長引いても、勝手に攻めない
    return this.told === "attack" ? Math.max(RUSH, this.urge) : this.urge;
  }
  get urge() {
    const rout = this.mine.length >= this.foes.length + 3 ? 0.4 : 1; // 3人以上多い側は、待たずに詰める（勝負が見えてからの間延びを防ぐ）
    const [from, full] = this.skill.push.map((v) => v * rout), { time, quietFrom } = this.battle;
    const wait = this.stance !== "camp" ? 0 : time < CAMP_LOOK || this.foesCome ? CAMP_WAIT : -CAMP_WAIT;
    return clamp((time - quietFrom - from - wait) / (full - from), 0, 1) * PUSH.stance[this.stance];
  }
  // 敵のだれかが、敵の側の線を越えて出てきているか
  get foesCome() { return this.foes.some((f) => (this.side === "blue" ? f.z > LINE.orange : f.z < LINE.blue)); }
  // 守る側の線を、どれだけ越えているか。越えていなければ 0
  beyond(p) { return Math.max(0, this.side === "blue" ? LINE.blue - p.z : p.z - LINE.orange); }

  step() {
    const b = this.battle;
    if (b.result) return;
    if (this.fireAt && b.time >= this.fireAt) { b.order(this.side, { type: "fire" }); this.fireAt = null; }
    if (b.time < this.nextLook) return;
    this.nextLook = b.time + 0.2;
    if (!this.mine.length || !this.foes.length) return;
    this.dodge(); this.meet(); this.catchUp(); this.runRules(); this.snipe();
    for (const u of this.mine) this.think(u);
  }

  /* ---------- 作戦タイムの命令 ---------- */
  // 次の命令まで、全員がこれに従う。撃つ・よける・手榴弾を投げるといった細かい動きは、いつものとおり兵士が自分で決める
  obey(order) {
    const b = this.battle;
    this.told = order; this.stance = TOLD[order]; this.formation = order === "flank" ? "flank" : "line";
    for (const m of this.minds.values()) Object.assign(m, { flank: false, lane: null, back: false, rushTo: 0, thinkAt: b.time + b.between(0, 1.2) });
    if (!this.mine.length || !this.foes.length) return;
    if (order === "flank") this.sendAround();
    else if (order === "defend") this.useTold("wall");
    else if (order === "retreat") {
      if (this.holds({ when: "under_fire" }) || this.holds({ when: "enemy_close" })) this.useTold("smoke");
      this.fallBack();
    }
  }

  // 命令に合わせて道具を使う。人が命令する側（byOrder）だけ。作戦文で任された側と練習プログラムは、使う時・回数・残す数が作戦の決まりにあるので、runRules だけで使う。
  // 同じ道具の決まりがあれば、1回使ったと数える（すぐ後に、決まりでもう1つ使わないように）
  useTold(tool) {
    if (!this.plan.byOrder || !(tool === "wall" ? this.buildWall() : this.throwSmoke())) return;
    for (const r of this.rules) if (r.do === tool) { r.left--; r.nextAt = this.battle.time + GAP; }
  }

  // 回り込む: 左右の端に一番近い1人ずつが、その端の道を通る。もう通り過ぎた所へは戻らない
  sendAround() {
    const list = [...this.mine].sort((a, b) => a.x - b.x), ahead = this.side === "blue" ? -1 : 1;
    const go = list.length > 1 ? [[list[0], "left"], [list.at(-1), "right"]] : [[list[0], list[0].x < 0 ? "left" : "right"]];
    for (const [u, lane] of go) Object.assign(this.minds.get(u.id), { flank: true, lane, tries: 0, leg: LANES[lane].filter((p) => (u.z - p.z) * ahead > 0).length });
  }

  // 引く: 全員（list）がすぐ、自分の側の物陰へ走る。途中で敵に会っても止まらない
  fallBack(list = this.mine) {
    const b = this.battle, { mine, foes } = this, back = this.side === "blue" ? 1 : -1;
    for (const u of list) {
      if (u.state === "throw") { this.minds.get(u.id).back = true; continue; } // 投げ終わるまで動けない。続きは catchUp
      const mates = mine.filter((o) => o !== u);
      let best = null, score = -Infinity;
      for (const s of b.field.spots) {
        if (this.beyond(s) || mates.some((o) => dist(o.home, s) < 0.06)) continue;
        const v = (foes.filter((f) => b.field.covered(s.x, s.z, f)).length / foes.length) * 2 + s.z * back * 0.8 - dist(s, u) * 0.6;
        if (v > score) { score = v; best = s; }
      }
      if (!best || dist(best, u.home) < 0.05 || !b.order(this.side, { type: "move", id: u.id, x: best.x, z: best.z }).ok) continue;
      Object.assign(this.minds.get(u.id), { rushTo: b.time + 3, thinkAt: b.time + 3 });
    }
  }
  // 「引く」と命令された時に投げていた兵士と、下がる途中で投げた兵士を、投げ終わったらすぐ下がらせる
  catchUp() {
    if (this.told !== "retreat") return;
    for (const u of this.mine) {
      const mind = this.minds.get(u.id);
      if (u.state === "throw") mind.back ||= this.beyond(u) > 0;
      else if (mind.back) { mind.back = false; this.fallBack([u]); }
    }
  }

  /* ---------- 条件と行動 ---------- */
  runRules() {
    for (const [i, r] of this.rules.entries()) {
      if (this.told && !Object.hasOwn(RULES.items, r.do)) continue; // 構えを変える決まりは、命令とぶつかるので、戦っている間は使わない。使うのは、作戦タイムに命令を決める時だけ（council.js の autoOrder）
      if (r.left <= 0 || this.battle.time < r.nextAt || !this.holds(r)) continue;
      if (r.keep && this.battle.team[this.side].items[r.do] <= r.keep) continue; // ほかの決まりで使った分も数えて、残すと書かれた数は残す
      if (!this.act(r)) { r.nextAt = this.battle.time + 0.6; continue; } // 投げられる相手がいない等。少し待って見直す
      r.left--; r.nextAt = this.battle.time + GAP;
      this.log.push({ rule: i, at: Math.round(this.battle.time) });
    }
  }

  // time: 比べる時刻。作戦タイムでは、誤差を除いた時刻を渡す（council.js の clockOf）
  holds({ when, value }, time = this.battle.time) {
    const { mine, foes } = this;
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
        const out = (turn) => (this.stance === "camp" ? this.beyond({ z: g.z + Math.sin(away + turn) * FRAG.radius }) : 0); // 「動かずに守る」側は、よける時も線を越えない向きから試す
        for (const turn of [0, 0.7, -0.7, 1.4, -1.4].sort((p, q) => out(p) - out(q))) {
          const x = g.x + Math.cos(away + turn) * (FRAG.radius + 0.05), z = g.z + Math.sin(away + turn) * (FRAG.radius + 0.05);
          if (this.battle.field.ok(x, z) && this.battle.order(this.side, { type: "move", id: u.id, x, z }).ok) break;
        }
        mind.thinkAt = this.battle.time + 2; mind.rushTo = this.battle.time + 1.2; // よけている間は、敵がいても止まらない
      }
    }
  }

  // 走っている途中で敵と出くわしたら、走り抜けずに、止まって撃ち合う
  meet() {
    const b = this.battle;
    for (const u of this.mine) {
      const mind = this.minds.get(u.id);
      if (u.state !== "move" || u.job || b.time < (mind.rushTo ?? 0) || !this.met(u, this.retreats(u))) continue;
      b.halt(u); mind.thinkAt = b.time + 1.6;
    }
  }
  // ahead: 下がっている途中の兵士は、行く手にいる敵だけを見る（離れていく敵の前では、止まらずに逃げ切る）
  met(u, ahead = false) { const b = this.battle, to = ahead && u.path?.[0]; return this.foes.some((f) => dist(u, f) < MEET && (!to || (to.x - u.x) * (f.x - u.x) + (to.z - u.z) * (f.z - u.z) > 0) && b.field.visible(u.x, u.z, "kneel", f) > 0.3 && !b.smoked(u, f)); }
  retreats(u) { return u.hp <= this.plan.retreatHp && this.mine.length > 1 && this.push < 0.5; } // 傷ついて、下がろうとしている

  snipe() {
    const b = this.battle, aiming = b.team[this.side].aim;
    // どちらも動かない時は、前へ出るより先に、狙い撃ちを増やす
    const push = this.stance === "camp" && !this.foesCome ? Math.max(this.push, clamp((b.time - b.quietFrom - 4) / 3, 0, 1)) : this.push;
    const heard = b.team[other(this.side)].aimReadyAt - SNIPE.cooldown; // 相手が最後に撃った時刻。直後は待って、両軍の一発が重ならないようにする
    if (!this.plan.snipe || aiming || this.fireAt || b.time < b.team[this.side].aimReadyAt + (this.skill.snipeEvery + this.lull) * (1 - push) || b.time < this.nextSnipe || (heard > 0 && b.time < heard + 1.5)) return;
    this.nextSnipe = b.time + 1;
    const value = (f) => (this.plan.focus === "weak" ? -f.hp : this.plan.focus === "moving" ? Number(f.state === "move") : 0) * 2 - Math.min(...this.mine.map((u) => dist(u, f)));
    for (const f of [...this.foes].sort((p, q) => value(q) - value(p))) {
      if (!b.order(this.side, { type: "aim", id: f.id }).ok) continue;
      this.fireAt = b.time + SNIPE.close + (b.random() < mix(this.skill.steady, PUSH.steady, push) ? 0.1 : b.between(-0.4, 0.9)); // 毎回ぴったりにはしない
      this.lull = b.between(-3, 3);
      return;
    }
  }

  think(u) {
    const b = this.battle, mind = this.minds.get(u.id), { push } = this;
    if (u.state !== "hold" || u.job || b.team[this.side].aim?.shooter === u) return;
    if (push > 0) mind.thinkAt = Math.min(mind.thinkAt, b.time + mix(this.skill.think[1], PUSH.next, push)); // 前に決めた「次に動く時刻」も早める
    if (u.peek && !this.retreats(u) && this.met(u)) return; // 目の前に敵がいる間は、動かずに撃ち合う
    if (push > 0.3 && u.peek && u.foe && !u.foe.dead && !b.smoked(u, u.foe) && dist(u, u.foe) < PUSH.stay) return;
    if (this.runLane(u, mind)) return;
    if (this.skill.apart && b.time < SCATTER && this.mine.some((o) => o !== u && dist(o.home, u.home) < FRAG.radius)) mind.thinkAt = Math.min(mind.thinkAt, b.time); // 始まりの固まりから、早めに散る
    if (this.stance === "camp" && push < 0.3 && u.covered && u.blind < 2.4 && !this.beyond(u.home)) return; // 自分の側の物陰に入ったら、動かない
    if (b.time < mind.thinkAt && u.blind < 2.4) return;
    if (this.mine.filter((o) => o.state === "move").length >= Math.max(1, Math.ceil(this.mine.length * 0.4))) { mind.thinkAt = b.time + 0.5; return; } // 一度に走るのは2人まで
    mind.thinkAt = b.time + b.between(...this.skill.think) * (this.stance === "attack" ? 0.7 : this.stance === "defend" || this.stance === "camp" ? 1.4 : 1) * mix(1, PUSH.think, push);
    const spot = this.pickSpot(u, mind);
    if (spot && dist(spot, u.home) > 0.05) b.order(this.side, { type: "move", id: u.id, x: spot.x, z: spot.z });
    u.blind = 0;
  }

  // 「右から回り込む」と書かれた側の兵士を、その端の道へ走らせる。まだ途中なら true
  runLane(u, mind) {
    const b = this.battle, points = LANES[mind.lane];
    if (!points || this.formation !== "flank" || mind.leg >= points.length) return false;
    if (u.peek && u.foe && !u.foe.dead && dist(u, u.foe) < PUSH.stay) return true; // 途中で敵に会ったら、止まって撃つ
    if (b.time < mind.thinkAt) return true;
    const p = this.side === "blue" ? points[mind.leg] : points[points.length - 1 - mind.leg];
    mind.thinkAt = b.time + 0.5;
    if (dist(u, p) < 0.12 || ++mind.tries > 4 || !b.order(this.side, { type: "move", id: u.id, ...p }).ok) { mind.leg++; mind.tries = 0; }
    return true;
  }

  // 次に向かう物陰を選ぶ。敵から守られ、こちらからは撃て、構えに合った距離の所ほど点が高い
  pickSpot(u, mind) {
    const b = this.battle, { foes, mine, stance, formation, push } = this, near = foes.reduce((p, q) => (dist(p, u) < dist(q, u) ? p : q));
    const retreat = this.retreats(u), flank = formation === "flank" && mind.flank;
    const guards = stance === "defend" || stance === "camp", stay = (flank ? 0 : stance === "camp" ? 24 : stance === "defend" ? 3 : 0) * clamp(1 - push * 1.4, 0, 1);
    const usual = retreat || guards ? 0.95 : stance === "attack" ? clamp(0.85 - b.time * 0.008, 0.42, 0.85) : clamp(0.85 - b.time * 0.006, 0.45, 0.85);
    const want = mix(usual, PUSH.want, push), guard = mix(guards || retreat ? 2.8 : 2.1, PUSH.guard, push), side = flank ? 2.8 : mix(0.8, PUSH.side, push);
    const mates = mine.filter((o) => o !== u), cx = mates.reduce((n, o) => n + o.home.x, 0) / (mates.length || 1), cz = mates.reduce((n, o) => n + o.home.z, 0) / (mates.length || 1);
    let best = null, score = -Infinity;
    for (const s of b.field.spots) {
      const walk = dist(s, u.home);
      if (walk > (stance === "attack" ? 0.8 : mix(0.55, PUSH.walk, push)) || mates.some((o) => dist(o.home, s) < 0.06)) continue;
      const covered = foes.filter((f) => b.field.covered(s.x, s.z, f)).length / foes.length;
      const flanks = foes.filter((f) => !b.field.covered(f.home.x, f.home.z, { ...s, y: 0 })).length / foes.length; // 敵の物陰の横に出られるか
      const canShoot = b.peekAt({ home: s }, near);
      let v = covered * guard + (canShoot ? 1.3 : retreat ? 0 : -0.6) + flanks * side -Math.abs(dist(s, near) - (flank ? Math.min(want, 0.5) : want)) * 2.2 - walk * 0.5 + b.between(0, 0.7);
      if (stay) v -= this.beyond(s) * stay;
      if (flank && mind.lane) v -= Math.max(0, 0.2 + (mind.lane === "left" ? s.x : -s.x)) * 2; // 回り込んだ側に残る
      if (formation === "together" && mates.length) v -= Math.hypot(s.x - cx, s.z - cz) * 1.6;
      if (this.skill.apart) v -= this.skill.apart * mates.filter((o) => dist(o.home, s) < FRAG.radius + 0.03).length;
      if (formation === "line" && mates.some((o) => Math.abs(o.home.x - s.x) < 0.07)) v -= 0.4;
      if (v > score) { score = v; best = s; }
    }
    return best;
  }
}
