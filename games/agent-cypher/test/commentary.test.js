import t from "node:test";
import a from "node:assert/strict";
import { mock } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { POOL, battleCues, resultCue, speakMs, spoken } from "../src/commentary.js";
import { simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { INTRO_MS, fightMs, msAt, showMs, tickAt } from "../public/timeline.js";

const NAMES = ["アオイ", "ミナト", "ハルカ", "ソウタ"];
const fight = (i) => simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 900 + i);
const texts = (cues) => cues.flatMap((c) => c.lines.map((l) => l.text));

t("再生の時刻: 刻み → ミリ秒は、ミリ秒 → 刻みの逆になる", () => {
  const r = fight(3); for (let k = 0; k <= r.ticks; k += 7) a.ok(Math.abs(tickAt(r, msAt(r, k)) - k) < 1e-6);
});
t("実況: 100戦のどれでも、開始・決着・勝者があり、時刻の順で重ならず、最後の撃破より前に勝者を言わない", () => {
  const kinds = new Set(); let total = 0;
  for (let i = 0; i < 100; i++) {
    const r = fight(i), cues = battleCues(r, i + 1, NAMES), end = INTRO_MS + fightMs(r); total += cues.length;
    for (const c of cues) for (const l of c.lines) { a.equal(l.voice, "host"); a.ok([...l.text].length <= 40); a.ok(!l.local); kinds.add(l.id.replace(/^\d+-|\d+$/g, "")); }
    for (let k = 1; k < cues.length; k++) a.ok(cues[k].at >= cues[k - 1].at + cues[k - 1].lines.reduce((n, l) => n + speakMs(l.text), 0) - 1, `${i}: ${JSON.stringify(cues.slice(k - 1, k + 1))}`);
    a.ok(cues.at(-1).at >= end); a.ok(cues.at(-1).at < showMs(r)); a.ok(cues.at(-1).lines[0].text.endsWith(` 勝者、${NAMES[r.ranking[0].who]}！`));
    a.ok(!texts(cues.slice(0, -1)).some((x) => x.includes("勝者"))); a.ok(texts(cues).filter((x) => x.includes("あとがない")).length <= 2); a.equal(new Set(cues.flatMap((c) => c.lines.map((l) => l.id))).size, texts(cues).length);
    for (const c of cues) { const m = c.lines[0].id.match(/-out(\d+)$/); if (m) a.ok(c.at >= msAt(r, +m[1]) - 1); }
  }
  const calm = { ...practiceBot(1), rules: [{ when: [{ kind: "near_edge" }], do: "return_zone" }, { when: [{ kind: "always" }], do: "wait" }] }; for (const c of battleCues(simulate([calm, calm, calm, calm], 3), 1, NAMES)) for (const l of c.lines) kinds.add(l.id.replace(/^\d+-|\d+$/g, "")); // 90秒まで続く試合
  for (const k of ["open", "go", "first", "big", "out", "soon", "zone", "low", "hurry", "finish"]) a.ok(kinds.has(k), k); a.ok(total / 100 >= 7);
});
t("実況: 1文字が何文字にも伸びる名前でも、読む長さは増えない", () => { a.ok([...spoken("㍿".repeat(12))].length <= 16); a.equal(spoken("アオイ"), "アオイ"); a.equal(spoken("!!!", "fox"), "フォックス"); });
t("実況: 同じ戦いなら同じ文。残り2機の時は一騎打ちを伝える。1位と2位は名前で読む", () => {
  const r = fight(1); a.deepEqual(battleCues(r, 1, NAMES), battleCues(r, 1, NAMES));
  let duel = 0; for (let i = 0; i < 60; i++) { const f = fight(i), duo = f.events.find((e) => e.type === "duo"), said = battleCues(f, i, NAMES).filter((c) => c.lines.some((l) => POOL.duel.includes(l.text))); duel += said.length; for (const c of said) a.ok(Math.abs(c.at - msAt(f, duo.t)) < 1000); } a.ok(duel >= 30, `${duel}`); // 始まる瞬間に言う
  a.equal(resultCue(1, [2, 0, 1, 3].map((who) => ({ who })), false, NAMES).lines[0].text, "1位、ハルカ。2位、アオイ。");
  a.match(resultCue(1, [0, 1, 3, 2].map((who) => ({ who, dq: who === 2 })), true, NAMES).lines[0].text, /2位、ミナト。ハルカは、反則。$/);
});
t("実況の配り方: 時刻が来るまで、どの画面にも、どの問い合わせにも文が出ない。後からつないだ画面には済んだ分が届かない", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  try {
    const s = makeServer(), r = await makeRoom(s, { mode: "battle", name: "ユキ", type: "fox" }), me = r.tokens.player, watch = await r.socket(`auth ${r.tokens.watch}`), join = await r.socket(`auth ${r.tokens.join}`);
    await r.run("start", me); const { say } = r.entry.obj.room, said = () => watch.received.filter((m) => m.type === "say");
    a.equal(said().length, 0); a.ok(say.cues.length > 4); const cues = structuredClone(say.cues);
    for (let k = 0; k < cues.length; k++) {
      if (k === 2) r.restart(); await r.tick();
      a.equal(Date.now(), say.from + cues[k].at); a.deepEqual(said().map((m) => m.lines), cues.slice(0, k + 1).map((c) => c.lines)); a.equal(said().at(-1).step, (await r.view(me)).step);
      for (const key of [me, r.tokens.host, r.tokens.watch]) a.ok(!JSON.stringify(await r.view(key)).includes("host\",\"text"));
    }
    const late = await r.socket(`auth ${r.tokens.watch}`); a.ok(!late.received.some((m) => m.type === "say"));
    await r.ring(); a.equal((await r.view(me)).phase, "result"); a.match(said().at(-1).lines[0].text, /^1位、/); a.ok(!join.received.some((m) => m.type === "say"));
    await r.run("again", me); await r.run("skip", me); a.equal(said().at(-1).cut, true); a.match(said().at(-1).lines[0].text, /^1位、/); // 早送りしたら、残りの実況は出ない
    a.equal(r.entry.obj.nextCueAt(), Infinity);
  } finally { mock.timers.reset(); }
});
t("大会の実況: 戦いの前に4機を名前で紹介し、進出と優勝を伝える", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  try {
    const s = makeServer(), r = await makeRoom(s, { mode: "cup" }), host = r.tokens.host, watch = await r.socket(`auth ${r.tokens.watch}`); for (const x of "アイウエオカキクケ") await r.join(`参加${x}`); await r.run("start", host); let intros = 0, v;
    for (v = await r.view(host); v.phase !== "champion"; v = await r.view(host)) {
      if (v.phase === "ready") { const { lines } = watch.received.filter((m) => m.type === "say").at(-1); a.equal(lines.length, 5); v.match.players.forEach((id, i) => a.ok(lines[i + 1].text.includes(v.entrants.find((e) => e.id === id).name))); intros++; }
      await r.run(v.phase === "ready" ? "start" : v.phase === "battle" ? "skip" : "next", host);
    }
    while (Date.now() < v.cup.award.champion) await r.tick(); v = await r.view(host);
    const all = watch.received.filter((m) => m.type === "say").flatMap((m) => m.lines.map((l) => l.text)); a.equal(intros, 15);
    for (const w of ["予選、エー組！", "予選、イー組！", "準決勝、ビー組！", "いよいよ、決勝です！", "準決勝へ進む機体が、出そろいました！", "決勝へ進む機体が、決まりました！", ...(v.cup.award.drum ? ["そして、優勝は……"] : []),`${v.entrants.find((e) => e.id === v.cup.champion).name}！ おめでとうございます！`]) a.ok(all.includes(w), w);
  } finally { mock.timers.reset(); }
});
t("聞く画面がない時は、実況のために起きない。途中でつないだら、次の実況から始まる", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  try {
    const s = makeServer(), r = await makeRoom(s, { mode: "battle", name: "ユキ", type: "fox" }), me = r.tokens.player; await r.run("start", me);
    const { nextAt, say } = r.entry.obj.room; a.equal(r.entry.ctx.alarmAt, nextAt); mock.timers.tick(say.from + 5700 - Date.now()); // 「試合開始」の合図のすぐ後につなぐ
    const w = await r.socket(`auth ${r.tokens.watch}`); a.ok(r.entry.ctx.alarmAt < nextAt); for (let i = 0; i < 4; i++) await r.tick();
    const said = w.received.filter((m) => m.type === "say"); a.ok(said.length > 0); a.ok(!said.some((m) => m.lines[0].id.endsWith("-open") || m.lines[0].id.endsWith("-go")));
  } finally { mock.timers.reset(); }
});
t("反則で順位が変わったら、直した順位を読み直す。同じ指定が二重に届いても1回だけ", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  try {
    const s = makeServer(), r = await makeRoom(s, { mode: "cup" }), host = r.tokens.host, w = await r.socket(`auth ${r.tokens.watch}`), said = () => w.received.filter((m) => m.type === "say");
    await r.join("ア"); await r.run("start", host); await r.run("next", host); await r.run("start", host); await r.ring(); const id = (await r.view(host)).match.rows[0].id, n = said().length;
    await r.run("dq", host, { id, dq: true }); await r.run("dq", host, { id, dq: true }); a.equal(said().length, n + 1); a.match(said().at(-1).lines[0].text, /反則。$/); a.equal(said().at(-1).cut, true);
  } finally { mock.timers.reset(); }
});
