import t from "node:test";
import a from "node:assert/strict";
import { mock } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { brawls, finishName, finisher } from "../public/director.js";
import { simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { showDefaults } from "../public/shows.js";
import { INTRO_MS, REPLAY_MS, fallenMs, msAt, replayMs, replayTick, showMs, tickAt, winMs } from "../public/timeline.js";
import { battleCues, speakMs } from "../src/commentary.js";
import { wordCues } from "../src/words.js";

const NAMES = ["アオイ", "ミナト", "ハルカ", "ソウタ"], crewOf = (i) => [i, i + 1, i + 3, i + 5].map(practiceBot);
const fight = (i, show = { focus: true, replay: true }) => ({ ...simulate(crewOf(i), 900 + i), show });

t("寄る場面: 重ならず、必ず2.5秒は引いて見せ、戦いの中に収まる", () => {
  let some = 0;
  for (let i = 0; i < 60; i++) { const r = fight(i), list = brawls(r); some += list.length > 0; list.forEach((s, k) => { a.ok(s.from >= 0 && s.to <= r.ticks && s.who.length >= 2); if (k) a.ok(s.from - list[k - 1].to >= 50); }); }
  a.ok(some >= 50, `${some}`);
});
t("時計: 演出を入れても、刻みと時刻は行き来でき、後戻りしない。倒れる瞬間だけ長くなる", () => {
  for (let i = 0; i < 20; i++) {
    const r = fight(i), plain = fight(i, undefined); let was = -1;
    for (let k = 0; k <= r.ticks; k++) { const at = msAt(r, k); a.ok(at > was); was = at; a.ok(Math.abs(tickAt(r, at) - k) < 1e-6); }
    a.equal(tickAt(r, 0), 0); a.equal(tickAt(r, 1e9), r.ticks); const more = fallenMs(r) - fallenMs(plain); a.ok(more >= 0 && more < 3000, `${more}`);
    a.equal(showMs(r) - Math.ceil(fallenMs(r)) >= 9000, !!finisher(r));
  }
});
t("決まり手: 見せ直しは一撃の前から始まり、後戻りしない。時間切れや円の外の時は、見せ直さない", () => {
  let n = 0; const names = new Set();
  for (let i = 0; i < 80; i++) { const r = fight(i), e = finisher(r); if (!e) { a.equal(replayMs(r), 0); continue; } n++; names.add(finishName(r)); a.equal(replayMs(r), REPLAY_MS); let was = -1; for (let ms = 0; ms <= REPLAY_MS; ms += 50) { const k = replayTick(r, ms); a.ok(k >= was); was = k; } a.ok(replayTick(r, 0) < e.t && was > e.t); }
  a.ok(n > 40, `${n}`); for (const x of names) a.ok(["射撃", "格闘", "ミサイル", "三連撃"].includes(x), x);
});
t("実況: 見せ直しがある時も重ならず、勝者の名前は見せ直しの後に読む", () => {
  for (let i = 0; i < 80; i++) { const r = fight(i), cues = battleCues(r, i + 1, NAMES).sort((x, y) => x.at - y.at); for (let k = 1; k < cues.length; k++) a.ok(cues[k].at >= cues[k - 1].at + cues[k - 1].lines.reduce((s, l) => s + speakMs(l.text), 0) - 1, `${i} ${JSON.stringify(cues.slice(k - 1, k + 1))}`); a.match(cues.at(-1).lines[0].text, /勝者/); a.ok(cues.at(-1).at >= winMs(r) - 501); a.equal(cues.some((c) => /決まり手は/.test(c.lines[0].text)), replayMs(r) > 0); }
});
t("作戦の言葉: 同意した人の、動いた行だけ。その行が動き始めた時刻に、間をあけて出す", () => {
  let n = 0;
  for (let i = 0; i < 60; i++) {
    const r = fight(i), crew = crewOf(i).map((c, k) => ({ open: k !== 1, rules: c.rules })), cues = wordCues(r, crew), live = cues.filter((c) => !c.words.final); n += live.length;
    for (const c of cues) { a.notEqual(c.words.who, 1); a.deepEqual(c.lines, []); a.ok(c.words.text); }
    for (const c of live) { const k = Math.round(tickAt(r, c.at) / 2), row = r.frames[k][c.words.who][7]; a.ok(row >= 0 && row < crew[c.words.who].rules.length); a.ok(c.at >= INTRO_MS && c.at < fallenMs(r)); }
    for (let k = 1; k < live.length; k++) a.ok(live[k].at - live[k - 1].at >= 4500); a.ok(cues.filter((c) => c.words.final).length <= 1);
  }
  a.ok(n / 60 >= 3, `${n / 60}`); a.deepEqual(wordCues(fight(1), crewOf(1).map((c) => ({ open: false, rules: c.rules }))), []);
});

async function cup(body) { mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); try { const s = makeServer(), r = await makeRoom(s, { mode: "cup" }); await body(r, r.tokens.host); } finally { mock.timers.reset(); } }
const MINE = "敵が近ければ思いきり殴りに行く。それ以外は近づく。";
async function enter(r, name, consent) { const p = await r.join(name); await r.post("compile", p, { text: MINE }); const x = await r.post("save", p, { text: MINE, type: "gorilla", stats: { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }, consent }); a.equal(x.status, 200, JSON.stringify(x.body)); return p; }

t("演出の設定: 司会者だけが、受付の間だけ変えられる。最初は全部の画面で同じ設定", () => cup(async (r, host) => {
  const p = await enter(r, "ア", true); a.deepEqual((await r.view(host)).show, showDefaults());
  a.equal((await r.run("show", p, { id: "words", on: false })).status, 403); a.equal((await r.run("show", host, { id: "zzz", on: false })).status, 400); a.equal((await r.run("show", host, { id: "words", on: "no" })).status, 400);
  a.equal((await r.run("show", host, { id: "words", on: false })).status, 200); a.equal((await r.view(p)).show.words, false);
  await r.run("start", host); a.equal((await r.run("show", host, { id: "words", on: true })).status, 409);
}));
t("作戦の言葉の配り方: 動いた時刻まで、記録にも画面にも出ない。同意しない人・途中で取り消した人・切った部屋では出ない", () => cup(async (r, host) => {
  const p = await enter(r, "ア", true); await enter(r, "イ", false); const watch = await r.socket(`auth ${r.tokens.watch}`), join = await r.socket(`auth ${r.tokens.join}`), got = () => watch.received.filter((m) => m.type === "words");
  await r.run("start", host); await r.run("next", host); await r.run("start", host); const { room } = r.entry.obj, seat = room.match.players.indexOf((await r.view(p)).me.id), all = room.say.cues.filter((c) => c.words);
  a.ok(all.length > 0); a.ok(all.every((c) => c.words.who === seat)); a.equal(got().length, 0); const rec = await r.record(room.match.no, r.tokens.watch); a.ok(!rec.text.includes("思いきり") && !JSON.stringify(await r.view(r.tokens.watch)).includes("思いきり"));
  while (!got().length && r.entry.obj.room.phase === "battle") await r.tick(); a.ok(got().length === 1 && Date.now() >= room.say.from + all[0].at); a.equal(got()[0].who, seat); a.ok(MINE.includes(got()[0].text)); a.ok(!join.received.some((m) => m.type === "words"));
  await r.post("consent", p, { consent: false }); while (r.entry.obj.room.phase === "battle") await r.tick(); a.equal(got().length, 1);
}));
t("決まり手の見せ直しは、準決勝と決勝だけ。切った部屋では、どの戦いにもない", async () => {
  for (const on of [true, false]) await cup(async (r, host) => {
    for (let i = 0; i < 5; i++) await enter(r, `人${i}`, false); await r.run("show", host, { id: "replay", on }); await r.run("start", host); const seen = {};
    for (let k = 0; k < 60; k++) { const v = await r.view(host); if (v.phase === "vote") break; if (v.phase === "battle") { const { match } = r.entry.obj.room, { show } = (await r.record(match.no, host)).body; (seen[match.stage] ??= new Set()).add(show.replay); await r.run("skip", host); } else await r.run(v.phase === "ready" ? "start" : "next", host); }
    a.deepEqual([...seen.qual], [false]); a.deepEqual([...seen.final], [on]);
  });
});
t("優勝を伏せる: 3戦目の点は、4位・3位・優勝の発表の時刻まで、どの画面にも送らない", () => cup(async (r, host) => {
  const p = await enter(r, "ア", false); await r.run("start", host);
  for (let k = 0; k < 60; k++) { const v = await r.view(host); if (v.phase === "vote") break; if (v.phase === "result" && v.cup.matchNo === 3) for (const who of [host, p, r.tokens.watch]) { const { match } = await r.view(who); a.ok(match.sealed && match.rows.every((x) => x.points === undefined)); } if (v.phase === "battle") await r.run("skip", host); else await r.run(v.phase === "ready" ? "start" : "next", host); }
  await r.run("next", host); const { award } = r.entry.obj.room, open = async (who) => Object.values((await r.view(who)).cup.race.open).map((x) => x.place).sort();
  a.ok(award.race < award.place4 && award.place4 < award.place3 && award.place3 < award.drum && award.drum < award.champion); a.equal((await r.view(p)).cup.race.on, false);
  for (const [key, want] of [["race", []], ["place4", [4]], ["place3", [3, 4]], ["drum", [3, 4]], ["champion", [1, 2, 3, 4]]]) { mock.timers.tick(Math.max(0, award[key] - Date.now())); for (const who of [host, p, r.tokens.watch]) a.deepEqual(await open(who), want, key); }
  const { race, champion } = (await r.view(host)).cup; a.equal(race.open[champion].place, 1); for (const x of race.rows) a.equal(x.each.length, 2); for (const x of race.rows) a.equal(race.open[x.id].points, x.each[0] + x.each[1] + race.open[x.id].last);
}));
