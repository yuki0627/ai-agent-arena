// 型の釣り合いを、練習プログラム同士の多数回の対戦で測る。 node games/agent-cypher/tools/balance.mjs [回数] [戦場]
import { RULE, TICK, simulate } from "../public/engine.js";
import { STANDARD_LOADOUT, TYPE_IDS, presetLoadout, typeName } from "../public/presets.js";
import { STANDARD } from "../public/rules.js";

const LOADOUT = (k) => (k === "standard" ? STANDARD_LOADOUT : presetLoadout(k));
// plan: own=型ごとの見本の作戦 / same=全機が標準の作戦 / mixed=型と作戦をばらばらに組み合わせる
// arena: 戦場（engine.js の ARENAS の名前）
export function measure(rounds, plan = "own", arena = null) {
  const ids = [...TYPE_IDS, "standard"], stat = Object.fromEntries(ids.map((k) => [k, { n: 0, win: 0, points: 0, kills: 0 }]));
  const kinds = { gun: 0, melee: 0, missile: 0, super: 0 }, secs = []; let timeouts = 0, zoneOuts = 0, outs = 0, seed = 1;
  // 7種類から4種類を選ぶ35通りを、出発位置を回しながら同じ回数ずつ
  const sets = []; for (let m = 0; m < 128; m++) { const p = ids.filter((_, i) => m >> i & 1); if (p.length === 4) sets.push(p); }
  for (let r = 0; r < rounds; r++) for (const p of sets) {
    const pick = p.map((_, i) => p[(i * (r % 2 ? 3 : 1) + r) % 4]), rules = (k, i) => (plan === "own" ? LOADOUT(k).rules : plan === "same" ? STANDARD : LOADOUT(ids[(seed * 3 + i * 2 + r) % 7]).rules);
    const res = simulate(pick.map((k, i) => ({ stats: LOADOUT(k).stats, rules: rules(k, i) })), seed++, null, arena);
    for (const x of res.ranking) { const t = stat[pick[x.who]]; t.n++; t.points += x.points; t.win += x.rank === 1; t.kills += res.bots[x.who].kills; }
    for (const e of res.events) { if (e.type === "hit") kinds[e.kind] += e.dmg; if (e.type === "out") { outs++; zoneOuts += e.by === null; } }
    secs.push(res.ticks / TICK); timeouts += res.bots.filter((b) => b.alive).length > 1;
  }
  secs.sort((a, b) => a - b);
  const total = kinds.gun + kinds.melee + kinds.missile + kinds.super, n = secs.length;
  return { n, stat, median: secs[n >> 1], p10: secs[Math.floor(n * 0.1)], p90: secs[Math.floor(n * 0.9)], timeout: timeouts / n, zone: zoneOuts / outs, share: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, v / total])) };
}
if (process.argv[1]?.endsWith("balance.mjs")) for (const [plan, title] of [["own", "型ごとの見本の作戦"], ["mixed", "型と作戦をばらばらに組み合わせる"], ["same", "全機が標準の作戦"]]) {
  const t0 = performance.now(), m = measure(Number(process.argv[2]) || 40, plan, process.argv[3]), pc = (x) => `${(x * 100).toFixed(1)}%`;
  console.log(`\n## ${title}  ${m.n}戦  1戦の計算 ${((performance.now() - t0) / m.n).toFixed(1)}ms`);
  console.log("| 型 | 1位になった割合 | 平均の順位点 | 平均の撃破数 |\n|---|---|---|---|");
  for (const [k, x] of Object.entries(m.stat)) console.log(`| ${typeName(k)} | ${pc(x.win / x.n)} | ${(x.points / x.n).toFixed(2)} | ${(x.kills / x.n).toFixed(2)} |`);
  console.log(`決着まで: 中央値 ${m.median.toFixed(1)}秒（10%点 ${m.p10.toFixed(1)}・90%点 ${m.p90.toFixed(1)}）  時間切れ ${pc(m.timeout)}  円外での脱落 ${pc(m.zone)}  与ダメージの内訳 射撃 ${pc(m.share.gun)}・格闘 ${pc(m.share.melee)}・ミサイル ${pc(m.share.missile)}・大技 ${pc(m.share.super)}上限 ${RULE.SECONDS}秒`);
}
