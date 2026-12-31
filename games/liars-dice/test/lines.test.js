// 読み上げ: 読む文の組み立てと、音声の受け渡し。ElevenLabs の受付は、頼まれた文を記録するだけの代用品にする。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import { programMove } from "../src/players.js";
import { currentLines, findLine } from "../src/lines.js";
import { human, makeRoom, makeServer, program } from "./helpers.js";

const sides = { blue: { name: "あお" }, red: { name: "あか" } };
const room = (game) => ({ game, matchNo: 2, config: { sides } });
const bid = (s, face, count, say) => L.play(s, s.turn, { action: "bid", face, count, say, think: "本音です" }).state;

t("宣言・ダウト・判定の文: 数字は読み間違えない書き方で、言った人の声になる。始まりと判定は実況", () => {
  let s = L.newMatch({ mode: "rounds" }).state; a.deepEqual(currentLines(room(s)).map((x) => [x.id, x.voice]), [["2-start", "host"], ["2-names", "host"]]); a.equal(findLine(room(s), "2-names").text, "あおと、あかの対決！"); a.deepEqual(currentLines(room(null)), []);
  const first = s.turn, second = L.other(first);
  s = bid(s, 3, 1, "どうだ"); a.deepEqual(currentLines(room(s)), [{ id: "2-1-1", voice: first, text: "さんが、1個！ どうだ" }]);
  s = bid(s, 4, 2, ""); a.deepEqual(currentLines(room(s)), [{ id: "2-1-2", voice: second, text: "よんが、にこ！" }]);
  s = L.play(s, s.turn, { action: "doubt", say: "ウソだね", think: "本音です" }).state; const h = s.history[0];
  const [doubt, open, count, verdict, winner, ...rest] = currentLines(room(s)); a.deepEqual(rest, []); a.deepEqual(doubt, { id: "2-1-doubt", voice: first, text: "ダウト！ ウソだね" }); a.deepEqual([open.id, open.voice], ["2-1-open", "host"]); a.match(open.text, /オープン/);
  a.equal(count.text, h.actual ? `あったのは、${["", "1個", "にこ", "さんこ", "よんこ", "ごこ", "ろっこ"][h.actual]}！` : "ひとつもない！"); a.equal(verdict.id, "2-1-verdict"); a.equal(/ウソだ/.test(verdict.text), !h.truth); a.deepEqual(winner, { id: "2-1-winner", voice: "host", text: `${sides[h.winner].name}の勝ち！` });
  s = L.nextRound(s).state; a.deepEqual(currentLines(room(s)), [], "次のラウンドの始まりで、勝者を読む声を止めない");
  a.equal(findLine(room(s), "2-1-1").text, "さんが、1個！ どうだ"); for (const id of ["1-1-1", "2-1-9", "2-9-1", "", undefined, "constructor"]) a.equal(findLine(room(s), id), null);
});
t("実況: 出目だけが違う試合では、開けるまでの文がまったく同じ。種類は番号で決まり、偏らない", () => {
  const moves = [[1, 1], [2, 1], [3, 1], [4, 2], [5, 3], [6, 3], [6, 6]], seen = new Set();
  for (let i = 0; i < 200; i++) {
    const texts = [[[1, 1, 1], [6, 6, 6]], [[2, 3, 4], [2, 5, 5]]].map(([blue, red]) => {
      let s = L.newMatch({ mode: "rounds" }).state; s = { ...s, starter: "blue", turn: "blue", dice: { blue, red } }; const out = [];
      for (const [face, count] of moves) { s = bid(s, face, count, ""); out.push(currentLines({ ...room(s), matchNo: i })); }
      return out;
    });
    a.deepEqual(texts[0], texts[1]); a.deepEqual(texts[0].map((x) => x.filter((y) => y.voice === "host").length), [0, 0, 0, 1, 1, 0, 0]);
    for (const x of texts[0].flat()) if (x.voice === "host") seen.add(x.text);
  }
  a.equal(seen.size, 6);
});
t("人が書いたひとことは、印のない古い試合でも、種別を変えた後でも、サーバーの声で読む文に入らない", () => {
  const as = (game, kind) => ({ ...room(game), config: { sides: { blue: { name: "あお", kind }, red: { name: "あか", kind } } } });
  let s = bid(L.newMatch({ mode: "rounds" }).state, 3, 2, "じゆうな文"); s = L.play(s, s.turn, { action: "doubt", say: "じゆうな文", think: "" }).state;
  const served = (r) => ["2-1-1", "2-1-1-say", "2-1-doubt", "2-1-doubt-say", "2-1-winner"].map((id) => findLine(r, id)?.text ?? null);
  const safe = ["さんが、にこ！", null, "ダウト！", null]; a.deepEqual(served(as(s, "human")).slice(0, 4), safe);
  s.history[0].bids[0].typed = s.history[0].challenge.typed = true; a.deepEqual(served(as(s, "ai")).slice(0, 4), safe);
  a.deepEqual(currentLines(as(s, "ai")).map((x) => [x.id, !!x.local]), [["2-1-doubt", false], ["2-1-doubt-say", true], ["2-1-open", false], ["2-1-count", false], ["2-1-verdict", false], ["2-1-winner", false]]);
});
t("100試合: 番号は重ならず、優勝は最後の1回だけ。本音は1文字も入らない", () => {
  for (let i = 0; i < 100; i++) {
    let s = L.newMatch({ mode: i % 2 ? "dice" : "rounds" }).state; const seen = new Map();
    while (s.phase !== "match_over") { s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, { ...programMove(s, s.turn), think: "ほんね" }).state; for (const x of currentLines(room(s))) { a.ok(!seen.has(x.id), x.id); seen.set(x.id, x); a.deepEqual(findLine(room(s), x.id), x); } }
    const all = [...seen.values()]; a.ok(all.every((x) => !x.text.includes("undefined"))); a.equal(all.filter((x) => x.text.includes("優勝")).length, 1); a.ok(all.at(-1).text.includes("優勝")); a.ok(!JSON.stringify(all).includes("ほんね")); a.ok(all.every((x) => [...x.text].length <= 120));
  }
});
t("音声: 部屋が出した文だけを、鍵のある人に返す。観客・知らない番号・画面から送った文には作らない", async () => {
  const asked = [], VOICE_DESK = { getByName: () => ({ speak: async (x) => { asked.push(x); return { audio: new Uint8Array([1, 2, 3]) }; } }) };
  const s = makeServer({ ELEVENLABS_API_KEY: "test-key-not-real", VOICE_DESK }), r = await makeRoom(s, { blue: human("あお"), red: human("あか") }); await r.post("spectator", "start");
  const { turn } = (await r.state("spectator")).game; await r.move(turn, { action: "bid", count: 2, face: 3, say: "どうだ" });
  const v = await r.state("spectator"), [line, typed] = v.lines; a.equal(line.text, "さんが、にこ！");
  a.deepEqual(typed, { id: `${line.id}-say`, voice: turn, text: "どうだ", local: true }, "人が書いた文は、ブラウザの声だけで読む"); a.equal((await r.send("GET", `voice/${typed.id}`, "spectator")).status, 404); a.equal(asked.length, 0); a.deepEqual((await r.state("red")).lines, v.lines); a.ok(!("lines" in (await r.state("audience"))));
  r.restart(); for (const role of ["spectator", "blue"]) a.equal((await r.send("GET", `voice/${line.id}`, role)).status, 200); a.deepEqual(asked[0], { room: `liars-dice:${r.roomId}`, voice: turn, text: line.text }); a.equal(asked.length, 2);
  a.equal((await r.send("GET", "voice/hello", "spectator")).status, 200);
  a.equal((await r.send("GET", "voice/1-1-9", "spectator")).status, 404); a.equal((await r.send("GET", `voice/${line.id}`, "spectator", "x")).status, 401); a.equal((await r.send("GET", `voice/${line.id}`, "audience", null)).status, 403);
  a.equal((await r.send("POST", `voice/${line.id}`, "spectator", undefined, { text: "好きな文" })).status, 405); a.equal((await r.send("GET", "voice", "spectator")).status, 404); a.equal(asked.length, 3);
});
t("音声: キーがなければ 503 を返し、試合はそのまま続く", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  const r = await makeRoom(makeServer(), { blue: program("あ"), red: program("い") }); await r.post("spectator", "start"); await r.ring();
  const [line] = (await r.state("spectator")).lines, x = await r.send("GET", `voice/${line.id}`, "spectator"); a.deepEqual([x.status, x.body.error.code], [503, "off"]); await r.ring(); a.notEqual((await r.state("spectator")).lines[0]?.id, line.id);
});
