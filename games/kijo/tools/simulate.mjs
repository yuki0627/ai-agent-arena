// 作戦の全部の組み合わせを何百試合も戦わせて、青と橙の勝率、試合の長さ、だれも倒れない時間を見る。数字を変えた時の確認に使う。
// 使い方: node games/kijo/tools/simulate.mjs [試合数] [組み合わせの名前の一部。「同じ」なら、同じ作戦どうしだけ。"" なら全部] [救助] [戦場]
// 「救助」と付けると、仕掛け「ピンセットの救助」のオフとオンを、同じ種どうしで比べる。戦場は desks.js の名前（書かなければ night）。救助なしで戦場だけ選ぶ時は、"" を書く
import { Battle } from "../public/shared/battle.js";
import { dist } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DESKS } from "../public/shared/desks.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";
import { RESCUE, SIDES, other } from "../public/shared/rules.js";

const count = Number(process.argv[2]) || 200, only = process.argv[3] ?? "", desk = process.argv[5] || "night", QUIET = 20;
if (!Object.hasOwn(DESKS, desk)) throw new Error(`戦場の名前は ${Object.keys(DESKS).join("・")} のどれかです`);
const [rush, hold, flank] = SAMPLES.map((s) => planFromWords(s.text));
const PLANS = [["ふつう", DEFAULT_PLAN], ["速攻", rush], ["守り", hold], ["回り込み", flank], ["練習", PROGRAM_PLAN, SKILL.program]];
const CASES = PLANS.flatMap((a) => PLANS.map((b) => [`${a[0]} 対 ${b[0]}`, a, b]));
const pct = (v, all = count) => `${all ? ((v / all) * 100).toFixed(0) : "-"}%`.padStart(4);

function fight([, a, b], i, rescue, seen) {
  const battle = new Battle({ seed: i * 7919 + 1, rescue, desk }), sides = [new Commander(battle, "blue", a[1], a[2]), new Commander(battle, "orange", b[1], b[2])];
  while (!battle.result) {
    const t = performance.now();
    for (const c of battle.tick % 2 ? sides : [sides[1], sides[0]]) c.step();
    battle.step(); seen(battle, performance.now() - t);
  }
  return battle;
}

function plain(one) {
  const n = { blue: 0, orange: 0, draw: 0, wipeout: 0, quiet: 0 }, gaps = [];
  let time = 0, slowest = 0, close = Infinity; // close: 生きている2人が一番近づいた時の間（体の幅は BODY）
  for (let i = 0; i < count; i++) {
    let last = 0, gap = 0; // gap: だれも倒れなかった一番長い時間。始まりから最初の1人までと、最後の1人から決着までも数える
    const battle = fight(one, i, false, (battle, ms) => {
      slowest = Math.max(slowest, ms);
      const live = battle.units.filter((u) => !u.dead);
      for (let k = 0; k < live.length; k++) for (let j = 0; j < k; j++) close = Math.min(close, dist(live[k], live[j]));
      if (battle.takeEvents().some(([event]) => event === "die") || battle.result) { gap = Math.max(gap, battle.time - last); last = battle.time; }
    });
    n[battle.result.winner ?? "draw"]++; time += battle.result.time; if (battle.result.reason === "wipeout") n.wipeout++;
    gaps.push(gap); if (gap >= QUIET) n.quiet++;
  }
  const middle = gaps.sort((p, q) => p - q)[Math.floor(count / 2)];
  console.log(`青${pct(n.blue)} 橙${pct(n.orange)} 引分${pct(n.draw)} 全滅で決着${pct(n.wipeout)} 平均${(time / count).toFixed(0).padStart(4)}秒 倒れない時間: 中央値${middle.toFixed(0).padStart(3)}秒 ${QUIET}秒以上${pct(n.quiet)} 一番近い2人${close.toFixed(3)} 1刻み最大${slowest.toFixed(1)}ms  ${one[0]}`);
}

// 先に2人差をつけられた側が勝つ割合が、オンで5割を大きく下回らなければ「わざと負けて助けてもらう方が得」になっている
function rescued(one) {
  for (const on of [false, true]) {
    const n = { blue: 0, orange: 0, turned: 0, behind: 0, behindWon: 0, helped: 0, helpedWon: 0, caught: 0 };
    let time = 0;
    for (let i = 0; i < count; i++) {
      let lead = 0, turned = false, behind = null, back = false;
      const battle = fight(one, i, on, (b) => {
        const left = SIDES.map((s) => b.alive(s).length), now = Math.sign(left[0] - left[1]);
        if (now) { turned ||= !!lead && now !== lead; lead = now; }
        if (Math.abs(left[0] - left[1]) >= RESCUE.gap && Math.min(...left)) behind ??= other(now > 0 ? "blue" : "orange");
        if (b.takeEvents().some(([event]) => event === "back")) { back = true; if (left[0] === left[1] || (now > 0 ? "blue" : "orange") === b.rescued.side) n.caught++; } // 戻った時に、もう人数で追いついていた
      });
      const { winner, time: seconds } = battle.result;
      time += seconds; if (winner) n[winner]++; if (turned) n.turned++;
      if (behind) { n.behind++; if (winner === behind) n.behindWon++; }
      if (back) { n.helped++; if (winner === battle.rescued.side) n.helpedWon++; }
    }
    console.log(`${on ? "オン" : "オフ"} 青${pct(n.blue)} 橙${pct(n.orange)} 平均${(time / count).toFixed(0).padStart(4)}秒 優勢の入れかわり${pct(n.turned)} 先に${RESCUE.gap}人差をつけられた側の勝ち${pct(n.behindWon, n.behind)}（${n.behind}試合） 助けられた側の勝ち${pct(n.helpedWon, n.helped)}（${n.helped}試合。うち戻った時に人数で並んだか上回った ${n.caught}）  ${one[0]}`);
  }
}

for (const one of CASES.filter(([name, a, b]) => (only === "同じ" ? a === b : name.includes(only)))) (process.argv[4] === "救助" ? rescued : plain)(one);
