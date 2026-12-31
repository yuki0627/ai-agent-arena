// 同じ作戦どうし・違う作戦どうしを何百試合も戦わせて、青と橙の勝率と試合の長さを見る。数字を変えた時の確認に使う。
// 使い方: node games/kijo/tools/simulate.mjs [試合数] [組み合わせの名前の一部]
import { Battle } from "../public/shared/battle.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";

const count = Number(process.argv[2]) || 200, only = process.argv[3] ?? "";
const [rush, hold, flank] = SAMPLES.map((s) => planFromWords(s.text));
const CASES = [
  ["ふつう 対 ふつう", DEFAULT_PLAN, DEFAULT_PLAN], ["速攻 対 速攻", rush, rush], ["速攻 対 守り", rush, hold], ["守り 対 速攻", hold, rush], ["回り込み 対 守り", flank, hold], ["守り 対 回り込み", hold, flank],
  ["守り 対 守り", hold, hold], ["ふつう 対 練習", DEFAULT_PLAN, PROGRAM_PLAN, SKILL.ai, SKILL.program], ["練習 対 練習", PROGRAM_PLAN, PROGRAM_PLAN, SKILL.program, SKILL.program],
];
for (const [name, a, b, sa = SKILL.ai, sb = SKILL.ai] of CASES.filter(([name]) => name.includes(only))) {
  const n = { blue: 0, orange: 0, draw: 0, wipeout: 0 };
  let time = 0, slowest = 0;
  for (let i = 0; i < count; i++) {
    const battle = new Battle({ seed: i * 7919 + 1 }), sides = [new Commander(battle, "blue", a, sa), new Commander(battle, "orange", b, sb)];
    while (!battle.result) { const t = performance.now(); for (const c of battle.tick % 2 ? sides : [sides[1], sides[0]]) c.step(); battle.step(); battle.takeEvents(); slowest = Math.max(slowest, performance.now() - t); }
    n[battle.result.winner ?? "draw"]++; time += battle.result.time; if (battle.result.reason === "wipeout") n.wipeout++;
  }
  const pct = (v) => `${((v / count) * 100).toFixed(0)}%`.padStart(4);
  console.log(`青${pct(n.blue)} 橙${pct(n.orange)} 引分${pct(n.draw)} 全滅で決着${pct(n.wipeout)} 平均${(time / count).toFixed(0).padStart(4)}秒 1刻み最大${slowest.toFixed(1)}ms  ${name}`);
}
