// 元の classic/（claude.ai 版）と、同じ乱数で同じ試合になることを確かめる。元のファイルは読むだけ。
import t from "node:test";
import a from "node:assert/strict";
import { createRequire } from "node:module";
import * as L from "../src/engine.js";
import * as P from "../src/players.js";

const require = createRequire(import.meta.url);
const L0 = require("../classic/engine.js"), P0 = require("../classic/players.js");
const rngFrom = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };

// オンライン版だけの行を取り除く。どの行も、ちょうど1回だけ入っていること
function withoutOnlineRules(prompt, cover) {
  const rules = P.onlineRules(cover), lines = prompt.split("\n");
  for (const rule of rules) a.equal(lines.filter((x) => x === rule).length, 1, rule);
  return lines.filter((x) => !rules.includes(x)).join("\n");
}

function record(E, Q, seed, mode) {
  const rng = rngFrom(seed), log = [], online = Q === P, cover = online && seed % 3 ? [2, 2, 5] : undefined; let { state: s } = E.newMatch({ mode }, rng);
  while (s.phase !== "match_over") {
    if (s.phase === "round_over") { s = E.nextRound(s, rng).state; continue; }
    const prompt = Q.buildPrompt(E.viewFor(s, s.turn), Q.PRESETS[seed % 4], seed % 2 ? "理由" : "", cover);
    log.push(online ? withoutOnlineRules(prompt, cover) : prompt);
    s = E.play(s, s.turn, Q.programMove(s, s.turn, rng)).state;
  }
  return { s, log };
}
t("元の版と、試合の経過も、オンライン版だけの行を除いた AI への指示文も一致する", () => {
  for (const mode of ["rounds", "dice"]) for (let seed = 0; seed < 200; seed++) a.deepEqual(record(L, P, seed, mode), record(L0, P0, seed, mode));
  a.deepEqual(P.PRESETS.map(({ name, strategy }) => ({ name, strategy })), P0.PRESETS);
  a.deepEqual([P.onlineRules().length, P.onlineRules([1]).length], [2, 3]); // 足した行はこれだけ
});
