// 元の classic/（claude.ai 版）と、同じ乱数で同じ試合になることを確かめる。元のファイルは読むだけ。
import t from "node:test";
import a from "node:assert/strict";
import { createRequire } from "node:module";
import * as L from "../src/engine.js";
import * as P from "../src/players.js";

const require = createRequire(import.meta.url);
const L0 = require("../classic/engine.js"), P0 = require("../classic/players.js");
const rngFrom = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };

function record(E, Q, seed, mode) {
  const rng = rngFrom(seed), log = []; let { state: s } = E.newMatch({ mode }, rng);
  while (s.phase !== "match_over") {
    if (s.phase === "round_over") { s = E.nextRound(s, rng).state; continue; }
    const prompt = Q.buildPrompt(E.viewFor(s, s.turn), Q.PRESETS[seed % 4], seed % 2 ? "理由" : "");
    if (Q.SAY_RULE) a.ok(prompt.endsWith("\n" + Q.SAY_RULE)); // オンライン版だけの1行。これを除けば同じ文になる
    log.push(Q.SAY_RULE ? prompt.slice(0, -Q.SAY_RULE.length - 1) : prompt);
    s = E.play(s, s.turn, Q.programMove(s, s.turn, rng)).state;
  }
  return { s, log };
}
t("元の版と、試合の経過も、秘密を守る1行を除いた AI への指示文も一致する", () => {
  for (const mode of ["rounds", "dice"]) for (let seed = 0; seed < 200; seed++) a.deepEqual(record(L, P, seed, mode), record(L0, P0, seed, mode));
  a.deepEqual(P.PRESETS.map(({ name, strategy }) => ({ name, strategy })), P0.PRESETS);
});
