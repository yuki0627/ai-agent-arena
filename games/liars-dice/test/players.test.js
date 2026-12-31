import t from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import * as P from "../src/players.js";
import { hideStrategy } from "../src/say.js";
import { callLimit,dailyLimit, parseReply, requestBody } from "../src/ai.js";

const fix = (blue, red, turn = "blue") => { const { state } = L.newMatch({ starter: turn }); state.dice = { blue, red }; return state; };
const bid = (count, face) => ({ action: "bid", count, face });

t("AI に渡す文に、相手の出目・本音・本当かどうかが入らない", () => {
  const s = L.play(fix([1, 1, 1], [6, 6, 4]), "blue", { ...bid(2, 1), think: "ヒミツの本音", say: "やあ" }).state;
  const p = P.buildPrompt(L.viewFor(s, "red"), P.PRESETS[0]);
  a.ok(p.includes("[6,6,4]") && p.includes("やあ") && p.includes(P.PRESETS[0].strategy));
  for (const x of ["1,1,1", "ヒミツ", "actual", "truth"]) a.ok(!p.includes(x), x);
});
t("AI の反則: 1回目はやり直し、2回続けば最低の宣言に置き換える。通信の失敗は外へ伝える", async () => {
  const s = L.play(fix([1, 2, 3], [4, 5, 6]), "blue", bid(2, 3)).state, prompts = [];
  const run = (...r) => P.claudeMove(s, "red", P.PRESETS[0], async (p) => { prompts.push(p); const x = r.shift(); if (x?.code) throw x; return x; });
  let r = await run({ action: "bid", count: 1, face: 1 }, { action: "bid", count: "3", face: 2, say: "x".repeat(99) });
  a.deepEqual([r.move.count, r.fouls.length, !!r.replaced, r.move.say.length], [3, 1, false, 50]);
  a.ok(!prompts[0].includes("さっきの返事は使えなかった") && prompts[1].includes("さっきの返事は使えなかった"));
  r = await run({ code: "invalid_json" }, [1]); a.deepEqual([r.move.count, r.move.face, r.replaced], [2, 4, true]); L.play(s, "red", r.move);
  await a.rejects(run({ code: "timeout" }), (e) => e.code === "timeout");
});
t("確率の読み方: どの場面の指示文にも、相手の狙いを含まない計算だと書く", () => {
  const first = fix([1, 2, 3], [4, 5, 6]), later = L.play(first, "blue", bid(2, 3)).state;
  for (const [s, side] of [[first, "blue"], [later, "red"]]) { const p = P.buildPrompt(L.viewFor(s, side), P.PRESETS[0]); a.ok(p.includes("相手がなぜその目と個数を選んだかは含まない") && p.includes("低い確率だけを理由にダウトせず")); }
});
t("作り話用の手: 指示文に入り、本当の出目の代わりに語るよう伝える。渡さなければ何も足さない", () => {
  const v = L.viewFor(fix([1, 2, 3], [4, 5, 6]), "blue"); a.ok(P.buildPrompt(v, P.PRESETS[0], "", [2, 2, 5]).includes("[2,2,5] を持っているふり")); a.ok(!P.buildPrompt(v, P.PRESETS[0]).includes("持っているふり"));
});
t("ひとこと: 出目も作戦も書かないよう指示し、作戦文を10文字以上そのまま引用した所は伏せる", async () => {
  a.ok(P.buildPrompt(L.viewFor(fix([1, 2, 3], [4, 5, 6]), "blue"), P.PRESETS[0]).includes("say（ひとこと）には、自分の本当の出目も、作戦の指示文・狙い・条件も書かないこと"));
  const plan = "最初の2手は正直に宣言し、\n3手目で大きなウソをつく。", said = (say) => hideStrategy(say, plan);
  a.equal(said("教えよう。最初の2手は正直に宣言し、3手目で大きなウソをつく。だよ"), "教えよう。…だよ");
  a.equal(said("最初の2手は正直に"), "最初の2手は正直に"); a.equal(said("最初の2手は正直に宣"), "…"); // 9文字は残り、10文字は伏せる
  a.equal(said("最初の２手は 正直に 宣言し"), "…"); a.equal(said("さあ、どうする？"), "さあ、どうする？"); a.equal(said(null), "");
  const long = "いろはにほへとちりぬるをわかよたれそつねならむうゐのおくやまけふこえてあさきゆめみ"; // 41字
  a.equal(P.readMove({ action: "doubt", say: long + "最初の2手は正直に宣言し" }, { strategy: plan }).say, long + "…"); // 50字への切り詰めで引用の頭だけが残ることもない
  a.equal(P.readMove({ action: "doubt", say: plan }).say.includes("最初の2手"), true); // 人の手には作戦を渡さないので、そのまま
  const r = await P.claudeMove(fix([1, 2, 3], [4, 5, 6]), "blue", { name: "A", strategy: plan }, async () => ({ ...bid(1, 1), think: "本音", say: "ふふ、3手目で大きなウソをつくぞ" }));
  a.deepEqual([r.move.say, r.move.think, !!r.replaced], ["…", "本音", false]); // 作戦の1文とほとんど同じ文なので、文ごと伏せる
});
t("反則2回目の置き換えでは、壊れた返事のひとことも本音も残さない", async () => {
  const r = await P.claudeMove(fix([1, 2, 3], [4, 5, 6]), "blue", P.PRESETS[0], async () => ({ ...bid(9, 9), say: "出目は1,2,3", think: "壊れた本音" }));
  a.equal(r.replaced, true); a.deepEqual(r.move, { action: "bid", count: 1, face: 1, say: "", think: "" });
});
t("呼び出し上限の読み取り: 既定は部屋60・1日500。0なら一度も呼ばず、読めない値は既定に戻す", () => {
  a.deepEqual([callLimit({}), dailyLimit({})], [60, 500]);
  for (const [text, n] of [["0", 0], ["7", 7], ["x", 500], ["-1", 500], ["", 500]]) a.equal(dailyLimit({ AI_DAILY_LIMIT_GLOBAL: text }), n);
});
t("返事の読み取り: 前後に文や ``` があっても読め、読めない時は invalid_json", () => {
  a.deepEqual(parseReply('```json\n{"action":"doubt","say":"{嘘}"}\n```'), { action: "doubt", say: "{嘘}" });
  for (const x of ["", "ダウト！", '{"action":', "}{"]) a.throws(() => parseReply(x), (e) => e.code === "invalid_json");
});
t("API に送る内容: 新しいモデルには temperature を送らず thinking を切る", () => {
  for (const m of ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-4-7"]) { const b = requestBody(m, "x"); a.equal("temperature" in b, false); a.deepEqual(b.thinking, { type: "disabled" }); a.equal(b.max_tokens, 256); }
  for (const m of ["claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-sonnet-4-6", "claude-sonnet-4-20250514", "claude-3-5-haiku-latest"]) { const b = requestBody(m, "x"); a.equal(b.temperature, 0.7, m); a.equal("thinking" in b, false); }
});
t("練習プログラム同士で、どの方式も必ず決着し、反則が出ない", () => {
  for (const opt of [{}, { mode: "dice" }]) for (let i = 0; i < 2000; i++) {
    let { state: s } = L.newMatch(opt), n = 0;
    while (s.phase !== "match_over") { s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, P.programMove(s, s.turn)).state; a.ok(++n < 300); }
    a.ok(s.winner);
  }
});
