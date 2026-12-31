// 作戦の全部の組み合わせを何百試合も戦わせて、青と橙の勝率、試合の長さ、だれも倒れない時間を見る。数字を変えた時の確認に使う。
// 使い方: node games/kijo/tools/simulate.mjs [試合数] [組み合わせの名前の一部。「同じ」なら、同じ作戦どうしだけ。"" なら全部] [戦場]
// 戦場は desks.js の名前（書かなければ night）
import { Battle } from "../public/shared/battle.js";
import { dist } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DESKS } from "../public/shared/desks.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";

const count = Number(process.argv[2]) || 200, only = process.argv[3] ?? "", desk = process.argv[4] || "night", QUIET = 20;
if (!Object.hasOwn(DESKS, desk)) throw new Error(`戦場の名前は ${Object.keys(DESKS).join("・")} のどれかです`);
const [rush, hold, flank] = SAMPLES.map((s) => planFromWords(s.text));
const PLANS = [["ふつう", DEFAULT_PLAN], ["速攻", rush], ["守り", hold], ["回り込み", flank], ["練習", PROGRAM_PLAN, SKILL.program]];
const CASES = PLANS.flatMap((a) => PLANS.map((b) => [`${a[0]} 対 ${b[0]}`, a, b]));

for (const [name, a, b] of CASES.filter(([name, a, b]) => (only === "同じ" ? a === b : name.includes(only)))) {
  const n = { blue: 0, orange: 0, draw: 0, wipeout: 0, quiet: 0 }, gaps = [];
  let time = 0, slowest = 0, close = Infinity; // close: 生きている2人が一番近づいた時の間（体の幅は BODY）
  for (let i = 0; i < count; i++) {
    const battle = new Battle({ seed: i * 7919 + 1, desk }), sides = [new Commander(battle, "blue", a[1], a[2]), new Commander(battle, "orange", b[1], b[2])];
    let last = 0, gap = 0; // gap: だれも倒れなかった一番長い時間。始まりから最初の1人までと、最後の1人から決着までも数える
    while (!battle.result) {
      const t = performance.now();
      for (const c of battle.tick % 2 ? sides : [sides[1], sides[0]]) c.step();
      battle.step(); slowest = Math.max(slowest, performance.now() - t);
      const live = battle.units.filter((u) => !u.dead);
      for (let k = 0; k < live.length; k++) for (let j = 0; j < k; j++) close = Math.min(close, dist(live[k], live[j]));
      if (battle.takeEvents().some(([event]) => event === "die") || battle.result) { gap = Math.max(gap, battle.time - last); last = battle.time; }
    }
    n[battle.result.winner ?? "draw"]++; time += battle.result.time; if (battle.result.reason === "wipeout") n.wipeout++;
    gaps.push(gap); if (gap >= QUIET) n.quiet++;
  }
  const pct = (v) => `${((v / count) * 100).toFixed(0)}%`.padStart(4), middle = gaps.sort((p, q) => p - q)[Math.floor(count / 2)];
  console.log(`青${pct(n.blue)} 橙${pct(n.orange)} 引分${pct(n.draw)} 全滅で決着${pct(n.wipeout)} 平均${(time / count).toFixed(0).padStart(4)}秒 倒れない時間: 中央値${middle.toFixed(0).padStart(3)}秒 ${QUIET}秒以上${pct(n.quiet)} 一番近い2人${close.toFixed(3)} 1刻み最大${slowest.toFixed(1)}ms  ${name}`);
}
