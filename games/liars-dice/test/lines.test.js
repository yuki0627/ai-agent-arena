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
  s = bid(s, 3, 1, "どうだ"); a.deepEqual(currentLines(room(s)), [{ id: "2-1-1", voice: first, text: "さんが、いっこ。" }, { id: "2-1-1-say", voice: first, text: "どうだ" }]);
  s = bid(s, 4, 2, ""); a.deepEqual(currentLines(room(s)), [{ id: "2-1-2", voice: second, text: "よんが、にこ。" }]);
  s = L.play(s, s.turn, { action: "doubt", say: "ウソだね", think: "本音です" }).state; const h = s.history[0];
  const [doubt, why, open, count, verdict, winner, ...rest] = currentLines(room(s)); a.deepEqual(rest, []); a.deepEqual([doubt, why], [{ id: "2-1-doubt", voice: first, text: "ダウト！" }, { id: "2-1-doubt-say", voice: first, text: "ウソだね" }]); a.deepEqual([open.id, open.voice], ["2-1-open", "host"]); a.match(open.text, /オープン/);
  a.equal(count.text, h.actual ? `あったのは、${h.actual}個！` : "ひとつもない！"); a.equal(verdict.id, "2-1-verdict"); a.equal(/ウソだ/.test(verdict.text), !h.truth); a.deepEqual(winner, { id: "2-1-winner", voice: "host", text: `${sides[h.winner].name}の勝ち！ 優勝に、王手！`, tone: "excited", typed: true });
  s = L.nextRound(s).state; a.deepEqual(currentLines(room(s)), [], "次のラウンドの始まりで、勝者を読む声を止めない");
  a.equal(findLine(room(s), "2-1-1").text, "さんが、いっこ。"); for (const id of ["1-1-1", "2-1-9", "2-9-1", "", undefined, "constructor"]) a.equal(findLine(room(s), id), null);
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
t("名前: 人が自由に付けた名前が入る文だけ、別の上限で数える", () => {
  const { state } = L.newMatch({ mode: "rounds" }), at = (blue, red) => currentLines({ ...room(state), config: { sides: { blue: { name: blue }, red: { name: red } } } }).map((x) => x.typed); a.deepEqual(at("ハッタリ番長", "プレイヤーB"), [undefined, undefined]); a.deepEqual(at("ハッタリ番長", "じゆうな名前"), [undefined, true]);
  let s = { ...state, starter: "blue", turn: "blue", dice: { blue: [1, 1, 1], red: [2, 2, 2] } }; s = L.play(bid(s, 1, 3, ""), "red", { action: "doubt", say: "" }).state; const last = (blue, red) => currentLines({ ...room(s), config: { sides: { blue: { name: blue }, red: { name: red } } } }).at(-1).typed; a.deepEqual([last("ハッタリ番長", "じゆう"), last("じゆう", "ハッタリ番長")], [undefined, true], "文に入る名前だけを見る");
});
t("勝者の文: あと1回で決まる時は、それも言う。数字が入る文には札を付けない", () => {
  const win = (mode, dice, face, count) => (s) => { s = { ...s, starter: "blue", turn: "blue", dice }; return L.play(bid(s, face, count, ""), "red", { action: "doubt", say: "" }).state; }, winner = (s) => currentLines(room(s)).at(-1), six = { blue: [1, 1, 1], red: [2, 2, 2] };
  let s = win("rounds", six, 1, 3)(L.newMatch({ mode: "rounds" }).state); a.equal(winner(s).text, "あおの勝ち！ 優勝に、王手！"); s = win("rounds", six, 6, 3)(L.nextRound(s).state); a.equal(winner(s).text, "あかが、追いついた！ 次で決まる！"); a.equal(winner(win("rounds", six, 1, 3)(L.nextRound(s).state)).text, "優勝は、あお！");
  s = L.newMatch({ mode: "rounds", target: 3 }).state; const said = []; for (const face of [1, 6, 1, 6, 1]) { s = win("rounds", six, face, 3)(s.round > 1 || s.phase === "round_over" ? L.nextRound(s).state : s); said.push(winner(s).text); } // 3本先取
  a.deepEqual(said, ["あおの勝ち！", "あかが、追いついた！", "あおの勝ち！ 優勝に、王手！", "あかが、追いついた！ 次で決まる！", "優勝は、あお！"]);
  s = win("dice", six, 1, 3)(L.newMatch({ mode: "dice" }).state); a.equal(winner(s).text, "あおの勝ち！"); s = win("dice", { blue: [1, 1, 1], red: [2, 2] }, 1, 3)(L.nextRound(s).state); a.deepEqual([winner(s).text, winner(s).tone], ["あおの勝ち！ あかは、残り1個！", undefined]);
});
t("100試合: 番号は重ならず、優勝は最後の1回だけ。本音は1文字も入らない", () => {
  for (let i = 0; i < 100; i++) {
    let s = L.newMatch({ mode: i % 2 ? "dice" : "rounds" }).state; const seen = new Map();
    while (s.phase !== "match_over") { s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, { ...programMove(s, s.turn), think: "ほんね" }).state; for (const x of currentLines(room(s))) { a.ok(!seen.has(x.id), x.id); seen.set(x.id, x); a.deepEqual(findLine(room(s), x.id), x); } }
    const all = [...seen.values()]; a.ok(all.every((x) => !x.text.includes("undefined"))); a.equal(all.filter((x) => x.text.startsWith("優勝は")).length, 1); a.ok(all.at(-1).text.includes("優勝")); a.ok(!JSON.stringify(all).includes("ほんね")); a.ok(all.every((x) => [...x.text].length <= 120));
  }
});
t("人が書いたひとことには、印のない古い試合でも、種別を変えた後でも typed が付く。宣言と、AI のひとことには付かない", () => {
  const as = (game, kind) => ({ ...room(game), config: { sides: { blue: { name: "あお", kind }, red: { name: "あか", kind } } } }), marks = (r) => ["2-1-1", "2-1-1-say", "2-1-doubt", "2-1-doubt-say"].map((id) => !!findLine(r, id).typed);
  let s = bid(L.newMatch({ mode: "rounds" }).state, 3, 2, "じゆうな文"); s = L.play(s, s.turn, { action: "doubt", say: "じゆうな文" }).state; a.deepEqual(marks(as(s, "ai")), [false, false, false, false]); a.deepEqual(marks(as(s, "human")), [false, true, false, true]);
  s.history[0].bids[0].typed = s.history[0].challenge.typed = true; a.deepEqual(marks(as(s, "ai")), [false, true, false, true]);
});
t("字幕と札: 画面に出す文には演技の札が入らず、数字を言う文には札を付けない", () => {
  let s = L.newMatch({ mode: "rounds" }).state; const all = [...currentLines(room(s))]; s = bid(s, 3, 3, "どうだ"); all.push(...currentLines(room(s))); s = L.play(s, s.turn, { action: "doubt", say: "" }).state; all.push(...currentLines(room(s)));
  for (const x of all) { a.ok(!/[[\]]/.test(x.text)); if (/[0-9]/.test(x.text)) a.equal(x.tone, undefined, x.text); } a.ok(all.some((x) => x.tone));
});
t("音声: 部屋が出した文だけを、鍵のある人に返す。観客・知らない番号・画面から送った文には作らない", async () => {
  const asked = [], VOICE_DESK = { getByName: () => ({ speak: async (x) => { asked.push(x); return { audio: new Uint8Array([1, 2, 3]) }; } }) };
  const s = makeServer({ ELEVENLABS_API_KEY: "test-key-not-real", VOICE_DESK }), r = await makeRoom(s, { blue: human("あお"), red: human("あか") }); await r.post("spectator", "start");
  const { turn } = (await r.state("spectator")).game; await r.move(turn, { action: "bid", count: 2, face: 3, say: "どうだ" });
  const v = await r.state("spectator"), [line, typed] = v.lines; a.equal(line.text, "さんが、にこ。");
  a.deepEqual(typed, { id: `${line.id}-say`, voice: turn, text: "どうだ", typed: true }); await r.send("GET", `voice/${typed.id}`, "spectator"); a.equal(asked.pop().typed, true, "人が書いた文は、別の上限で数える"); a.deepEqual((await r.state("red")).lines, v.lines); a.ok(!("lines" in (await r.state("audience"))));
  r.restart(); for (const role of ["spectator", "blue"]) a.equal((await r.send("GET", `voice/${line.id}`, role)).status, 200); a.deepEqual(asked[0], { room: `liars-dice:${r.roomId}`, voice: turn, text: line.text, tone: undefined, typed: false }); a.equal(asked.length, 2);
  a.equal((await r.send("GET", "voice/hello", "spectator")).status, 200);
  a.equal((await r.send("GET", "voice/1-1-9", "spectator")).status, 404); a.equal((await r.send("GET", `voice/${line.id}`, "spectator", "x")).status, 401); a.equal((await r.send("GET", `voice/${line.id}`, "audience", null)).status, 403);
  a.equal((await r.send("POST", `voice/${line.id}`, "spectator", undefined, { text: "好きな文" })).status, 405); a.equal((await r.send("GET", "voice", "spectator")).status, 404); a.equal(asked.length, 3);
});
t("音声: キーがなければ 503 を返し、試合はそのまま続く", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  const r = await makeRoom(makeServer(), { blue: program("あ"), red: program("い") }); await r.post("spectator", "start"); await r.ring();
  const [line] = (await r.state("spectator")).lines, x = await r.send("GET", `voice/${line.id}`, "spectator"); a.deepEqual([x.status, x.body.error.code], [503, "off"]); await r.ring(); a.notEqual((await r.state("spectator")).lines[0]?.id, line.id);
});
