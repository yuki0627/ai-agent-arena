import t from "node:test";
import a from "node:assert/strict";
import { mock } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { battleCues, fixedLines, spoken } from "../src/commentary.js";
import { createPreparer, remember } from "../src/say.js";
import { simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";

const KEY = "test-key-not-real";
// 読み上げの受付の代用品。頼まれた文を覚え、決まった音声を返す
function fakeDesk(answer = () => ({ audio: new Uint8Array([1, 2, 3]) })) {
  const asked = []; let busy = 0, most = 0;
  const speak = async (x) => { busy++; most = Math.max(most, busy); asked.push(x); await null; busy--; return answer(x, asked.length); };
  return { asked, most: () => most, VOICE_DESK: { getByName: () => ({ speak }) } };
}
const settle = (r) => Promise.all(r.entry.ctx.waits);
const clock = async (run) => { mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); try { await run(); } finally { mock.timers.reset(); } };

t("声の名前: 記号は読まない。記号だけなら機体の型で呼ぶ", () => {
  a.equal(spoken("[excited]太郎"), "excited 太郎"); a.equal(spoken("ゆき★"), "ゆき"); a.equal(spoken("<break>"), "break"); a.equal(spoken("🎉🎉", "fox"), "フォックス"); a.equal(spoken("練習機 ニャー"), "練習機 ニャー");
});
t("決まった文: 名前が入らず、重ならず、実際の試合で読む文を全部含む", () => {
  const all = new Set(fixedLines().map((l) => l.text)); a.equal(all.size, fixedLines().length); a.ok(![...all].some((x) => [...x].length > 40));
  for (let i = 0; i < 60; i++) for (const c of battleCues(simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 900 + i), i, ["ア", "イ", "ウ", "エ"])) for (const l of c.lines) if (!/[アイウエ](?:が、|、|！)/.test(l.text)) a.ok(all.has(l.text), l.text);
});
t("先に作る: 1つずつ頼み、同じ文は1回。後から頼まれた文を先に作る。続けて失敗したら残りをやめ、次の試合でまた試す", async () => {
  const line = (text, x) => ({ id: text, voice: "host", text, ...x }), said = (d) => d.asked.map((x) => x.text).join("");
  const ok = fakeDesk(), add = createPreparer(ok, "r"), first = add([line("い"), line("い"), line("ろ"), line("は"), line("人の文", { local: true }), null]); add([line("に"), line("は")]);
  a.equal(await first, true); a.equal(said(ok), "いにはろ"); a.deepEqual(ok.asked[0], { room: "agent-cypher:r", voice: "host", text: "い", tone: undefined, typed: false }); a.equal(ok.most(), 1);
  const redo = fakeDesk(), later = createPreparer(redo, "r"), wait = later([{ ...line("あ"), id: "3-a" }, { ...line("い"), id: "3-b" }, { ...line("う"), id: "fixed-1" }]); later.drop("3-"); await wait; a.equal(said(redo), "あう"); // 無効にした試合の残りは作らない。作り始めた物と、決まった文は作る
  const full = fakeDesk((x) => (x.typed ? { error: "typed_limit" } : { audio: new Uint8Array(1) })); await createPreparer(full, "r")([line("名1", { typed: true }), line("名2", { typed: true }), line("い")]); a.equal(said(full), "名1い"); // 名前の分を使い切っても、決まった文は作る
  const bad = fakeDesk(() => { throw new Error("x"); }), again = createPreparer(bad, "r"); a.equal(await again([..."いろはにほ"].map((x) => line(x))), false); a.equal(said(bad), "いろは"); await again([line("へ")]); a.equal(said(bad), "いろはへ");
  const off = fakeDesk(() => ({ error: "daily_limit" })); a.equal(await createPreparer(off, "r")([line("い"), line("ろ")]), false); a.equal(said(off), "い");
});
t("配った文の控え: 新しい順に30まで。同じ id は新しい方だけ", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `${i}` })), said = remember(many, [{ id: "3", text: "new" }]);
  a.equal(said.length, 30); a.equal(said[0].text, "new"); a.equal(said.filter((x) => x.id === "3").length, 1);
});
t("音声の受付: 時刻が来る前の文は、司会者にも渡さない。来た後は、場面が変わっても渡せる", () => clock(async () => {
  let n = 1; const dice = mock.method(crypto, "getRandomValues", (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < b.length; i++) { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; b[i] = n >>> 24; } return a; }); // 展開しだいで、名前の入らない文が1つも出ない戦いがある。いつも同じ展開にする
  try {
  const desk = fakeDesk(), s = makeServer({ ELEVENLABS_API_KEY: KEY, VOICE_DESK: desk.VOICE_DESK }), r = await makeRoom(s, { mode: "battle", name: "ユキ", type: "fox" }), me = r.tokens.player;
  const get = (id, token = r.tokens.watch) => s.call("GET", `/api/rooms/${r.roomId}/voice/${id}`, token);
  await r.socket(`auth ${r.tokens.watch}`); await r.run("start", me); const cues = structuredClone(r.entry.obj.room.say.cues), finish = cues.at(-1).lines[0];
  await settle(r); for (const x of desk.asked) a.equal(x.typed, x.text.includes("ユキ"), x.text); a.ok(desk.asked.some((x) => x.typed) && desk.asked.some((x) => !x.typed)); // 参加者の名前が入る文だけ、人の文の上限で数える
  a.ok(desk.asked.some((x) => x.text === finish.text)); // 決着の文は、始まった時にサーバーの中で作り終えている
  for (const token of [r.tokens.host, r.tokens.watch, me]) { const res = await get(finish.id, token); a.equal(res.status, 404); a.ok(!res.text.includes("勝者")); }
  await r.tick(); a.equal((await get(cues[0].lines[0].id)).status, 200); a.equal((await get(cues[1].lines[0].id)).status, 404);
  await r.ring(); a.equal((await r.view(me)).phase, "result"); a.equal((await get(finish.id)).status, 200);
  a.equal((await get(finish.id, r.tokens.join)).status, 404); a.equal((await get(finish.id, null)).status, 401); a.equal((await get("nothing")).status, 404); a.equal((await s.call("POST", `/api/rooms/${r.roomId}/voice/${finish.id}`, r.tokens.watch, {})).status, 405);
  r.restart(); a.equal((await get(finish.id)).status, 200); // 休止から戻った後も
  for (const key of [me, r.tokens.host, r.tokens.watch]) a.ok(!JSON.stringify(await r.view(key)).includes("said"));
  } finally { dice.mock.restore(); }
}));
t("キーがない時: 先に作らず、503 を返して、試合は進む", () => clock(async () => {
  const desk = fakeDesk(), s = makeServer({ VOICE_DESK: desk.VOICE_DESK }), r = await makeRoom(s, { mode: "battle", name: "ユキ", type: "fox" }); await r.socket(`auth ${r.tokens.watch}`);
  await r.run("start", r.tokens.player); await r.tick(); const id = r.entry.obj.room.said[0].id, res = await s.call("GET", `/api/rooms/${r.roomId}/voice/${id}`, r.tokens.watch);
  a.equal(res.status, 503); a.equal(res.body.error.code, "off"); a.equal(desk.asked.length, 0); a.equal(r.entry.ctx.waits.length, 0); await r.ring(); a.equal((await r.view(r.tokens.player)).phase, "result");
}));
t("大会: 次の組の紹介と優勝の文を、その場面より前に作り始める。音声の受付が落ちていても大会は進む", () => clock(async () => {
  const desk = fakeDesk(() => { throw new Error("down"); }), s = makeServer({ ELEVENLABS_API_KEY: KEY, VOICE_DESK: desk.VOICE_DESK }), r = await makeRoom(s, { mode: "cup" }), host = r.tokens.host, w = await r.socket(`auth ${r.tokens.watch}`);
  for (const x of "アイウエオ") await r.join(`参加${x}`); await r.run("start", host); await settle(r); a.ok(desk.asked.some((x) => x.text === "予選、エー組！"));
  let v; for (v = await r.view(host); v.phase !== "champion"; v = await r.view(host)) { if (v.phase === "vote") { await settle(r); a.ok(desk.asked.some((x) => x.text.endsWith("！ おめでとうございます！"))); } await r.run(v.phase === "ready" ? "start" : v.phase === "battle" ? "skip" : "next", host); }
  // 表彰は、時間を置いて発表する。最後が優勝
  const said = () => w.received.filter((m) => m.type === "say").map((m) => m.lines[0]), { award } = v.cup; a.ok(award.champion - Date.now() > 3000); a.ok(!said().some((x) => x.id === "cup-champion"));
  while (Date.now() < award.champion) await r.tick(); a.equal(said().at(-1).id, "cup-champion"); a.equal(said().at(-2).id === "cup-drum", !!award.drum); // 2戦目までに優勝が決まっていた時は、溜めの文が無い
}));
