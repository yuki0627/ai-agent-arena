import t from "node:test";
import a from "node:assert/strict";
import { cupShape } from "../public/presets.js";
import { advance, cupMatches, cupSize, drawGroups, favorites, newCup, qualifiers, scored, sortRows, stageMatches, totals } from "../src/cup.js";
import { ARENAS, random } from "../public/engine.js";

const ids = (n, p = "p") => Array.from({ length: n }, (_, i) => `${p}${i}`);
const finish = (m, order, kills = [0, 0, 0, 0], damage = [0, 0, 0, 0]) => { m.ranking = order.map((who, i) => ({ who, rank: i + 1, points: [5, 3, 2, 1][i], drawn: false })); m.stats = kills.map((k, i) => ({ kills: k, damage: damage[i], hp: 0, outAt: 1 })); };

t("組み分け: 20人を4人ずつ5組に、重なりなく分ける。人が少なくても1つの組に固まらない", () => {
  for (let n = 1; n <= 20; n++) for (let s = 0; s < 10; s++) {
    const g = drawGroups(ids(n), ids(20 - n, "b"), random(s)), people = g.map((x) => x.filter((id) => id[0] === "p").length);
    a.ok(g.every((x) => x.length === 4)); a.equal(new Set(g.flat()).size, 20); a.ok(Math.max(...people) - Math.min(...people) <= 1);
  }
});
t("大会の順番: 予選10戦 → 準決勝2戦 → 決勝3戦。修正は、予選2戦目・準決勝・決勝の各戦の前だけ", () => {
  const rnd = random(4), c = newCup(ids(20), [], rnd), log = []; let phase = "ready";
  while (phase !== "vote") {
    const m = c.matches[c.at];
    if (phase === "ready") { finish(m, [0, 1, 2, 3]); log.push(m.id); phase = "result"; }
    else { const to = advance(c, phase, rnd); if (to.phase === "edit") log.push(`edit${to.who.length}`); phase = to.phase; }
  }
  a.deepEqual(log, [..."01234"].flatMap((g) => [`qual-${g}-0`, "edit4", `qual-${g}-1`]).concat("edit8", "semi-0-0", "semi-1-0", "edit4", "final-0-0", "edit4", "final-0-1", "edit4", "final-0-2"));
  a.equal(new Set(c.semis).size, 8); a.equal(new Set(c.finalists).size, 4); a.ok(c.finalists.includes(c.champion));
  for (const g of c.groups) a.ok(c.semis.includes(g[0])); // 各組1位は必ず進む
  a.equal(c.semis.filter((id) => c.groups.some((g) => g[1] === id)).length, 3);
  a.deepEqual(stageMatches(c, "qual", 0).map((m) => m.slots), [[0, 1, 2, 3], [2, 3, 0, 1]]); // 2戦目は反対側
  turns(stageMatches(c, "final"));
});
// 決勝は、時計回りに1つずつ。最初の位置は抽選で、画面に出る並びからは分からない
function turns(list) { const [one, two, three] = list.map((m) => m.slots); a.deepEqual([...one].sort(), [0, 1, 2, 3]); a.deepEqual(two, one.map((s) => (s + 1) % 4)); a.deepEqual(three, one.map((s) => (s + 2) % 4)); }
t("決勝の3戦は、戦場が変わり、一番遠い所から始まる相手も毎回変わる", () => {
  const list = newCup(ids(4), [], random(5)).matches; a.deepEqual(list.map((m) => m.arena), ["cross", "duel", "core"]);
  const far = list.map((m) => [0, 1, 2, 3].map((i) => { const at = (k) => ARENAS[m.arena].spawns[m.slots[k]], d = (k) => Math.hypot(at(i).x - at(k).x, at(i).y - at(k).y); return [0, 1, 2, 3].sort((p, q) => d(q) - d(p))[0]; }));
  for (let i = 0; i < 4; i++) a.equal(new Set(far.map((f) => f[i])).size, 3, `${i}番の一番遠い相手 ${far.map((f) => f[i])}`);
});
t("決勝の開始位置は、進出の画面の並びとは別の抽選", () => {
  const seen = new Set(); for (let s = 0; s < 60; s++) seen.add(newCup(ids(4), [], random(s)).matches[0].slots.join("")); a.ok(seen.size > 12, `${seen.size}通り`);
});
t("小さい大会: 8機は2組の予選から上位2人ずつが決勝へ。4機は決勝だけ。画面の案内も同じ区切り", () => {
  const run = (n) => { const rnd = random(n), c = newCup(ids(n), [], rnd), log = []; let phase = "ready"; while (phase !== "vote") { const m = c.matches[c.at]; if (phase === "ready") { finish(m, [0, 1, 2, 3]); log.push(m.id); phase = "result"; } else phase = advance(c, phase, rnd).phase; } return { c, log }; };
  const eight = run(8), four = run(4), last = ["final-0-0", "final-0-1", "final-0-2"];
  a.deepEqual(eight.log, ["qual-0-0", "qual-0-1", "qual-1-0", "qual-1-1", ...last]); a.deepEqual([...eight.c.finalists].sort(), eight.c.groups.flatMap((g) => g.slice(0, 2)).sort()); a.equal(cupMatches(eight.c), 7);
  a.deepEqual(four.log, last); a.equal(cupMatches(four.c), 3); turns(four.c.matches);
  for (let n = 1; n <= 20; n++) a.ok(cupSize(n) >= n && cupSize(n) % 4 === 0 && cupShape(n).includes({ 4: "全3戦", 8: "全7戦", 20: "全15戦" }[cupSize(n)]), `${n}人`);
});
t("同点: 合計点 → 撃破数 → 与ダメージ → 最終戦の順位 → 抽選", () => {
  const row = (id, points, kills, damage, last) => ({ id, points, kills, damage, last }), lots = { a: 3, b: 1, c: 2, d: 0, e: 9 };
  const got = sortRows([row("a", 5, 1, 9, 2), row("b", 5, 1, 9, 1), row("c", 5, 2, 0, 4), row("d", 6, 0, 0, 4), row("e", 5, 1, 10, 4)], lots);
  a.deepEqual(got.map((r) => r.id), ["d", "c", "e", "b", "a"]); a.ok(got.every((r) => !r.drawn));
  const tie = sortRows([row("a", 5, 1, 9, 2), row("b", 5, 1, 9, 2)], lots); a.deepEqual(tie.map((r) => [r.id, r.drawn]), [["b", true], ["a", true]]);
});
t("合計: 2戦の順位点・撃破・与ダメージを足し、位置ではなく参加者ごとに数える", () => {
  const c = newCup(ids(20), [], random(1)), [m1, m2] = stageMatches(c, "qual", 0), g = c.groups[0]; finish(m1, [0, 1, 2, 3], [2, 1, 0, 0], [300, 200, 0, 0]); finish(m2, [3, 0, 1, 2], [0, 0, 1, 2], [0, 50, 0, 90]);
  a.deepEqual(totals([m1, m2], c.lots).map((r) => [r.id, r.points, r.kills, r.damage, r.last]), [[g[0], 8, 2, 300, 2], [g[3], 6, 2, 90, 1], [g[1], 5, 1, 250, 3], [g[2], 3, 1, 0, 4]]);
});
t("反則: その機体は0点になり、下の順位が繰り上がる", () => {
  const c = newCup(ids(20), [], random(1)), m = c.matches[0]; finish(m, [2, 0, 1, 3], [1, 0, 3, 0], [1, 2, 3, 4]); m.dq = [2];
  a.deepEqual(scored(m).map((r) => [r.who, r.rank, r.points, r.kills]), [[0, 1, 5, 1], [1, 2, 3, 0], [3, 3, 2, 0], [2, 4, 0, 0]]);
});
t("2位の上位3人は、成績の順に選ぶ", () => {
  const c = newCup(ids(20), [], random(9)); c.groups.forEach((_, g) => stageMatches(c, "qual", g).forEach((m) => finish(m, [0, 1, 2, 3], [0, g, 0, 0])));
  a.deepEqual(qualifiers(c).seconds, [4, 3, 2].map((g) => c.groups[g][1]));
});
t("人気賞: 最多得票。同じ票数なら共同受賞、0票なら該当なし", () => { a.deepEqual(favorites({ a: "x", b: "y", c: "x", d: "y", e: "z" }).winners.sort(), ["x", "y"]); a.deepEqual(favorites({}).winners, []); });
