import t from "node:test";
import a from "node:assert/strict";
import { mock } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { brawls, finishName, finisher } from "../public/director.js";
import { GIFTS as ruled, ruleOf, simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { GIFTS, showDefaults } from "../public/shows.js";
import { CRY_MS, DUEL_MS, INTRO_MS, REPLAY_MS, cryPart, fallenMs, msAt, replayMs, replayTick, showMs, tickAt, winMs } from "../public/timeline.js";
import { soundTrack } from "../public/track.js";
import { joinRoom } from "../public/util.js";
import { battleCues, speakMs } from "../src/commentary.js";
import { wordCues } from "../src/words.js";

const NAMES = ["アオイ", "ミナト", "ハルカ", "ソウタ"], crewOf = (i) => [i, i + 1, i + 3, i + 5].map(practiceBot);
const fight = (i, show = { focus: true, replay: true }) => ({ ...simulate(crewOf(i), 900 + i), show });

t("寄る場面: 重ならず、必ず2.5秒は引いて見せ、戦いの中に収まる", () => {
  let some = 0;
  for (let i = 0; i < 60; i++) { const r = fight(i), list = brawls(r); some += list.length > 0; list.forEach((s, k) => { a.ok(s.from >= 0 && s.to <= r.ticks && s.who.length >= 2); if (k) a.ok(s.from - list[k - 1].to >= 50); }); }
  a.ok(some >= 50, `${some}`);
});
t("寄る場面: 寄っている間に、写っていない機体は倒れない", () => {
  let falls = 0;
  for (let i = 0; i < 300; i++) { const r = fight(i); for (const e of r.events) if (e.type === "out") { falls++; for (const s of brawls(r)) a.ok(s.to > s.from + 39 && (e.t < s.from || e.t >= s.to + 10 || s.who.includes(e.who)), `種${i} ${e.t} ${JSON.stringify(s)}`); } }
  a.ok(falls > 400, `${falls}`);
});
t("時計: 演出を入れても、刻みと時刻は行き来でき、後戻りしない。倒れる瞬間だけ長くなる", () => {
  for (let i = 0; i < 20; i++) {
    const r = fight(i), plain = fight(i, undefined); let was = -1;
    for (let k = 0; k <= r.ticks; k++) { const at = msAt(r, k); a.ok(at > was); was = at; a.ok(Math.abs(tickAt(r, at) - k) < 1e-6); }
    a.equal(tickAt(r, 0), 0); a.equal(tickAt(r, 1e9), r.ticks); const more = fallenMs(r) - fallenMs(plain); a.ok(more >= 0 && more < 3000, `${more}`);
    a.equal(showMs(r) - Math.ceil(fallenMs(r)) >= REPLAY_MS + 3000,!!finisher(r));
  }
});
const near = (got, want) => a.ok(got !== null && Math.abs(got - want) < 1e-6, `${got} ${want}`);
t("掛け声: 出た時刻から2秒だけ見せる。遅れて届いた物は残りだけになり、2秒を過ぎていれば見せない", () => {
  const r = { ticks: 400, events: [], bots: [{ alive: true }, { alive: true }] }, at = INTRO_MS + 3000;
  a.equal(cryPart(r, at, at), 0); near(cryPart(r, at, at + 1500), 0.75); near(cryPart(r, at, at + CRY_MS - 1), 1 - 1 / CRY_MS);
  for (const late of [CRY_MS, CRY_MS + 1, 8000, 60000]) a.equal(cryPart(r, at, at + late), null, `${late}`); a.equal(cryPart(r, at, at - 1), null);
});
t("掛け声: 最終対決の紹介の間は隠し、終わってから続きを見せる。紹介の長さは、2秒に数えない", () => {
  const r = { ticks: 400, events: [{ type: "last", t: 100, bots: [0, 1] }], bots: [{ alive: true }, { alive: true }] }, from = msAt(r, 100), to = msAt(r, 101); near(to - from, DUEL_MS);
  // 紹介の途中で出た掛け声は、紹介の後に2秒ぶん全部
  for (const ms of [from + 1000, from + 1500, to - 1]) a.equal(cryPart(r, from + 1000, ms), null); near(cryPart(r, from + 1000, to + 100), 100 / CRY_MS); a.equal(cryPart(r, from + 1000, to + CRY_MS + 1), null);
  // 紹介の直前に出た掛け声は、見せた分を引いた残り
  near(cryPart(r, from - 500, from - 100), 400 / CRY_MS); a.equal(cryPart(r, from - 500, from + 10), null); near(cryPart(r, from - 500, to + 100), 600 / CRY_MS); a.equal(cryPart(r, from - 500, to + CRY_MS - 499), null);
  // 紹介より前に終わった物は、紹介の後に出直さない。後に出た物は、いつもどおり
  a.equal(cryPart(r, from - 5000, to + 100), null); near(cryPart(r, to + 300, to + 1300), 1000 / CRY_MS); a.equal(cryPart(r, to + 300, to + 300 + CRY_MS + 1), null);
});
// 画面の通信（joinRoom）を、作り物の fetch と WebSocket で動かす。端末の時計は、サーバーより5秒遅れている
//   trip は、問い合わせの行きと帰りにかかる時間（引数で渡すのは、最初の問い合わせの分）。push(lag) は、lag ミリ秒前に送られた状態の知らせが、いま届いたことにする
//   pass(ms) で時間が進む。経過（performance.now）と端末の時計（Date）は別々で、Date だけを変えると、端末の時計を変えたことになる
async function online(body, trip = [50, 50]) {
  const start = Date.UTC(2027, 0, 9); mock.timers.enable({ apis: ["Date"], now: start });
  let ws, rev = 0, up = 0; const net = { ahead: 5000, trip }, pass = (ms) => { up += ms; mock.timers.tick(ms); }, server = () => start + up + net.ahead, state = (now) => ({ rev: ++rev, step: 1, now });
  const fake = {
    performance: { now: () => up },
    document: { hidden: false, body: { classList: { add() {}, remove() {} } } }, location: { protocol: "https:", host: "arena.test" }, addEventListener() {}, removeEventListener() {},
    WebSocket: class { constructor() { ws = this; } send() {} close() {} },
    fetch: async () => { pass(net.trip[0]); const view = state(server()); pass(net.trip[1]); return { ok: true, json: async () => ({ view }) }; },
  }, real = Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  try {
    const api = joinRoom("room", "token", () => {}, () => {}); await new Promise((done) => setImmediate(done)); a.ok(ws, "つながった");
    await body({ api, net, server, pass, push: (lag) => ws.onmessage({ data: JSON.stringify({ type: "view", view: state(server() - lag) }) }), off: () => api.now() - server() });
  } finally {
    ws?.onclose({ code: 4001 }); // 繰り返しの確認を止める
    for (const [k, was] of real) if (was) Object.defineProperty(globalThis, k, was); else delete globalThis[k];
    mock.timers.reset();
  }
}
t("画面の時計: 状態の知らせが何秒遅れて届いても巻き戻らず、6秒前の掛け声を新しい物として見せない", () => online(({ api, server, push, off }) => {
  const r = { ticks: 400, events: [], bots: [{ alive: true }, { alive: true }] }, startsAt = server() - INTRO_MS - 9000, at = server() - 6000 - startsAt; a.equal(off(), 0);
  for (const lag of [6000, 80, 30000, 500, 6000]) { const was = api.now(); push(lag); a.ok(api.now() >= was, `${lag}`); a.ok(Math.abs(off()) <= 50, `${lag} ${off()}`); a.equal(cryPart(r, at, api.now() - startsAt), null, `${lag}`); }
  push(0); a.ok(off() >= 0 && off() <= 50, `${off()}`); // すぐ届いた知らせでは、ずれが広がらない
}));
t("画面の時計: 操作や問い合わせの返事が6秒遅れても、巻き戻らない", () => online(async ({ api, net, off }) => {
  net.trip = [20, 6000]; await api.post("roar", { word: 0 }); a.ok(Math.abs(off()) <= 50, `${off()}`);
  await api.refresh(); a.ok(Math.abs(off()) <= 50, `${off()}`);
}));
t("画面の時計: 最初の問い合わせの行きが遅くて進みすぎても、合わせ直す時に巻き戻らず、3秒前の掛け声をもう一度見せない", async () => {
  // drift は、合わせ直すまでに、端末の経過がサーバーより進んだ分。少しのずれなら、巻き戻さずに待つ
  for (const drift of [0, 200]) await online(async ({ api, net, server, pass, off }) => {
    const r = { ticks: 400, events: [], bots: [{ alive: true }, { alive: true }] }, startsAt = server() - INTRO_MS - 9000; a.equal(off(), 1475);
    let was = api.now(); const at = was - 3000 - startsAt; a.equal(cryPart(r, at, was - startsAt), null);
    const check = (when) => { const now = api.now(); a.ok(now >= was, `${drift} ${when} ${now - was}`); a.equal(cryPart(r, at, now - startsAt), null, `${drift} ${when}`); was = now; };
    net.ahead -= drift; net.trip = [50, 50]; await api.refresh(); check("合わせ直した直後");
    for (let ms = 100; ms <= 3000; ms += 100) { pass(100); check(ms); }
    a.ok(Math.abs(off()) <= 50, `${drift} ${off()}`); // 待っている間に追いつき、その後は正しく進む
  }, [3000, 50]);
});
t("画面の時計: 端末が休んでいて経過が遅れた時も、サーバーの時計が大きく戻った時も、合わせ直す", () => online(async ({ api, net, push, off }) => {
  net.ahead += 10000; push(80); a.equal(off(), -80); // 端末が10秒休んでいた。知らせだけで追いつく
  net.ahead -= 20000; await api.refresh(); a.ok(Math.abs(off()) <= 50, `${off()}`); // サーバーの時計が戻った。問い合わせの往復で分かる
}));
t("画面の時計: 掛け声の途中で端末の時計を進めても戻しても、再生は飛ばず、終わった掛け声が合わせ直した後に出直さない", async () => {
  for (const turn of [200, 10000, 120000, -10000]) await online(async ({ api, server, pass, push, off }) => {
    const r = { ticks: 400, events: [], bots: [{ alive: true }, { alive: true }] }, startsAt = server() - INTRO_MS - 9000, at = server() - 500 - startsAt, part = () => cryPart(r, at, api.now() - startsAt); near(part(), 500 / CRY_MS);
    mock.timers.setTime(Date.now() + turn); a.equal(off(), 0, `${turn}`); near(part(), 500 / CRY_MS); // 変えた直後も、同じ所のまま
    await api.refresh(); a.equal(off(), 0, `${turn}`); near(part(), 600 / CRY_MS); // 往復の100ミリ秒だけ進む
    pass(CRY_MS); a.equal(part(), null, `${turn}`); push(80); a.equal(part(), null, `${turn}`); await api.refresh(); a.equal(part(), null, `${turn}`);
  });
});
t("決まり手: 見せ直しは一撃の前から始まり、後戻りしない。時間切れや円の外の時は、見せ直さない", () => {
  let n = 0; const names = new Set();
  for (let i = 0; i < 80; i++) { const r = fight(i), e = finisher(r); if (!e) { a.equal(replayMs(r), 0); continue; } n++; names.add(finishName(r)); a.equal(replayMs(r), REPLAY_MS); let was = -1; for (let ms = 0; ms <= REPLAY_MS; ms += 50) { const k = replayTick(r, ms); a.ok(k >= was); was = k; } a.ok(replayTick(r, 0) < e.t && was > e.t); }
  a.ok(n > 40, `${n}`); for (const x of names) a.ok(["射撃", "格闘", "ミサイル", "三連撃", "大技"].includes(x), x);
});
t("実況: 見せ直しがある時も重ならず、勝者の名前は見せ直しの後に読む", () => {
  for (let i = 0; i < 80; i++) { const r = fight(i), cues = battleCues(r, i + 1, NAMES).sort((x, y) => x.at - y.at); for (let k = 1; k < cues.length; k++) a.ok(cues[k].at >= cues[k - 1].at + cues[k - 1].lines.reduce((s, l) => s + speakMs(l.text), 0) - 1, `${i} ${JSON.stringify(cues.slice(k - 1, k + 1))}`); a.match(cues.at(-1).lines[0].text, /勝者/); a.ok(cues.at(-1).at >= winMs(r) - 501); a.equal(cues.some((c) => /決まり手は/.test(c.lines[0].text)), replayMs(r) > 0); }
});
t("音: 銃声は間引き、格闘と撃破の音は全部残す。実況は、長く黙らない", () => {
  let quiet = []; for (let i = 0; i < 40; i++) {
    const r = fight(i), track = soundTrack(r, crewOf(i)), guns = track.filter((x) => x.name.startsWith("gun")); for (let k = 1; k < guns.length; k++) a.ok(guns[k].at - guns[k - 1].at >= 260);
    a.equal(track.filter((x) => x.name === "out").length, r.events.filter((e) => e.type === "out").length); a.ok(track.filter((x) => x.name.startsWith("melee-")).length >= r.events.filter((e) => e.type === "swing" && e.hit).length);
    const cues = battleCues(r, i + 1, NAMES); let was = INTRO_MS, long = 0; for (const c of cues) { if (c.at > INTRO_MS) long = Math.max(long, c.at - was); was = c.at + speakMs(c.lines[0].text); } quiet.push(long);
  } quiet = quiet.sort((x, y) => x - y); a.ok(quiet[20] < 9000 && quiet.at(-1) < 14000, `${quiet[20]} ${quiet.at(-1)}`);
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
// 決勝の2戦目までの順位を書き換えて、優勝が決まっている点差（10点と5点）か、まだ決まっていない点差（8点と6点）にする
function fixLead(cup, decided) {
  const [one, two] = cup.matches.filter((m) => m.stage === "final"), ids = [...one.players], order = (m, list) => { const rows = [...m.ranking].sort((x, y) => x.rank - y.rank), old = rows.map((x) => x.who); list.forEach((id, k) => { rows.find((x) => x.who === m.players.indexOf(id)).rank = k + 1; }); m.ranking.sort((x, y) => x.rank - y.rank); a.equal(old.length, 4); };
  const [w, x, y, z] = ids; order(one, [w, x, y, z]); order(two, decided ? [w, y, x, z] : [x, y, z, w]);
}
t("優勝を伏せる: 2戦目までの点差で優勝が決まっている時は、3戦目の点を伏せず、もったいぶらない", () => cup(async (r, host) => {
  await enter(r, "ア", false); await r.run("start", host); let seen = false;
  for (let k = 0; k < 60; k++) { const v = await r.view(host); if (v.phase === "vote") break; if (v.phase === "ready" && v.cup.matchNo === 3) fixLead(r.entry.obj.room.cup, true); if (v.phase === "result" && v.cup.matchNo === 3) { seen = true; a.ok(!v.match.sealed && v.match.rows.every((x) => x.points > 0)); } if (v.phase === "battle") await r.run("skip", host); else await r.run(v.phase === "ready" ? "start" : "next", host); }
  a.ok(seen); await r.run("next", host); const { award } = r.entry.obj.room; a.equal(award.race, undefined); a.equal(award.drum, undefined); a.ok(award.champion > 0);
}));
t("優勝を伏せる: 決まっていたはずの1位が3戦目で反則になったら、伏せて発表する形に戻る", () => cup(async (r, host) => {
  await enter(r, "ア", false); await r.run("start", host); let seen = false;
  for (let k = 0; k < 60; k++) {
    const v = await r.view(host); if (v.phase === "vote") break; if (v.phase === "ready" && v.cup.matchNo === 3) fixLead(r.entry.obj.room.cup, true);
    if (v.phase === "result" && v.cup.matchNo === 3) { seen = true; const top = r.entry.obj.room.cup.matches.find((m) => m.stage === "final").players[0]; a.ok(!v.match.sealed); await r.run("dq", host, { id: top, dq: true }); a.ok((await r.view(host)).match.sealed); }
    if (v.phase === "battle") await r.run("skip", host); else await r.run(v.phase === "ready" ? "start" : "next", host);
  }
  a.ok(seen); await r.run("next", host); const { award } = r.entry.obj.room; a.ok(award.race && award.drum > award.race);
}));
t("優勝を伏せる: 3戦目の点は、4位・3位・優勝の発表の時刻まで、どの画面にも送らない",() => cup(async (r, host) => {
  const p = await enter(r, "ア", false); await r.run("start", host);
  for (let k = 0; k < 60; k++) { const v = await r.view(host); if (v.phase === "vote") break; if (v.phase === "ready" && v.cup.matchNo === 3) fixLead(r.entry.obj.room.cup, false); if (v.phase === "result" && v.cup.matchNo === 3) for (const who of [host, p, r.tokens.watch]) { const { match } = await r.view(who); a.ok(match.sealed && match.rows.every((x) => x.points === undefined)); } if (v.phase === "battle") await r.run("skip", host); else await r.run(v.phase === "ready" ? "start" : "next", host); }
  await r.run("next", host); const { award } = r.entry.obj.room, open = async (who) => Object.values((await r.view(who)).cup.race.open).map((x) => x.place).sort();
  a.ok(award.race < award.place4 && award.place4 < award.place3 && award.place3 < award.drum && award.drum < award.champion); a.equal((await r.view(p)).cup.race.on, false);
  for (const [key, want] of [["race", []], ["place4", [4]], ["place3", [3, 4]], ["drum", [3, 4]], ["champion", [1, 2, 3, 4]]]) { mock.timers.tick(Math.max(0, award[key] - Date.now())); for (const who of [host, p, r.tokens.watch]) a.deepEqual(await open(who), want, key); }
  const { race, champion } = (await r.view(host)).cup; a.equal(race.open[champion].place, 1); for (const x of race.rows) a.equal(x.each.length, 2); for (const x of race.rows) a.equal(race.open[x.id].points, x.each[0] + x.each[1] + race.open[x.id].last);
}));

/* ---------- 観客席（声援と差し入れ） ---------- */
const settled = async (r) => { for (let n = -1; n !== r.entry.ctx.waits.length;) { n = r.entry.ctx.waits.length; await Promise.all(r.entry.ctx.waits); } };
// 5人の大会（予選2組）。出番でない人が必ずいる
async function party(body, { gift = true, seats = true } = {}) {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  try {
    const s = makeServer({ crowd: seats }), r = await makeRoom(s, { mode: "cup" }), host = r.tokens.host, people = [], sit = []; for (let i = 0; i < 5; i++) people.push(await enter(r, `人${i}`, false));
    await r.run("show", host, { id: "gift", on: gift }); for (const p of people) sit.push(await r.socket(`auth ${p}`)); await r.run("start", host); await settled(r); await r.run("next", host);
    const ids = []; for (const p of people) ids.push((await r.view(p)).me.id); const desk = () => s.seat(`agent-cypher:${r.roomId}`), idle = () => people.filter((_, i) => !r.entry.obj.room.match.players.includes(ids[i])), busy = () => people.filter((_, i) => r.entry.obj.room.match.players.includes(ids[i]));
    await body({ s, r, host, people, ids, desk, idle, busy, pick: (token, option) => { const { polls, people: all } = desk().obj, p = [...all.values()].find((x) => x.who === ids[people.indexOf(token)]); desk().obj.pick({ send() {}, deserializeAttachment: () => ({ role: "phone", person: p.id }) }, p, { poll: [...polls.keys()].at(-1), option }); } });
  } finally { mock.timers.reset(); }
}
t("差し入れ: 出番でない人だけに鍵が届き、10秒後に一番多い物で戦いが始まる。再試合でも、同じ条件で戦う", () => party(async ({ r, host, idle, busy, pick, people, ids }) => {
  await r.run("start", host); await settled(r); let v = await r.view(host); a.equal(v.phase, "gift"); a.equal(v.gift.until - Date.now(), 10000); a.equal(v.gift.picked, null); a.match(v.crowd.key, /^[\w-]{22}$/);
  const keys = new Set(); for (const p of idle()) { const { crowd } = await r.view(p); a.ok(crowd.key && crowd.key !== v.crowd.key); keys.add(crowd.key); } a.equal(keys.size, idle().length); for (const p of busy()) a.equal((await r.view(p)).crowd, undefined, "出場する人は選べない");
  a.equal((await r.view(r.tokens.watch)).crowd.key, v.crowd.key); for (const p of idle()) pick(p, "zone"); for (const p of busy()) pick(p, "heal"); while (r.entry.obj.room.match.gift === undefined) await r.tick(); v = await r.view(host); a.equal(v.phase, "gift"); a.equal(v.gift.picked, "zone");
  await r.ring(); v = await r.view(host); a.equal(v.phase, "battle"); a.equal(v.match.gift, "zone"); const first = (await r.record(v.match.no, host)).body; a.equal(first.gift, "zone");
  await r.run("skip", host); await r.run("redo", host); await r.run("start", host); v = await r.view(host); a.equal(v.phase, "battle", "投票は、1つの戦いに1回だけ"); a.equal((await r.record(v.match.no, host)).body.gift, "zone"); a.ok(people.length && ids.length);
}));
t("差し入れ: 会場のQRコードから入った人の票は、何台ぶんあっても数えない", () => party(async ({ r, host, idle, desk, pick }) => {
  const guests = Array.from({ length: 5 }, (_, i) => desk().obj.add(`guest-${i}`, `客${i}`)); await r.run("start", host); await settled(r);
  const vote = (p, option) => desk().obj.pick({ send() {}, deserializeAttachment: () => ({ role: "phone", person: p.id }) }, p, { poll: [...desk().obj.polls.keys()].at(-1), option });
  for (const p of guests) vote(p, "heal"); pick(idle()[0], "zone"); while (r.entry.obj.room.match.gift === undefined) await r.tick(); a.equal((await r.view(host)).gift.picked, "zone");
}));
t("差し入れ: 会場に出す票数は、数えた票だけ。締め切るまでは、どの画面にも票数を送らない", () => party(async ({ r, host, idle, desk, pick }) => {
  const guests = Array.from({ length: 3 }, (_, i) => desk().obj.add(`guest-${i}`, `客${i}`)); await r.run("start", host); await settled(r);
  for (const p of guests) desk().obj.pick({ send() {}, deserializeAttachment: () => ({ role: "phone", person: p.id }) }, p, { poll: [...desk().obj.polls.keys()].at(-1), option: "heal" });
  pick(idle()[0], "zone"); a.equal((await r.view(host)).gift.votes, null); while (r.entry.obj.room.match.gift === undefined) await r.tick();
  a.deepEqual((await r.view(r.tokens.watch)).gift.votes, { zone: 1 }); a.equal([...desk().obj.polls.values()].at(-1).state, "closed", "観客席では、数えない票の混ざった割れ方を見せない");
}));
t("差し入れ: 締め切りの途中で部屋が止まっても、次の予約が残っている", () => party(async ({ r, host, s, desk }) => {
  await r.run("start", host); await settled(r); const { obj, ctx } = r.entry; mock.timers.tick(10000); let free; const hold = new Promise((done) => { free = done; }), close = desk().obj.close.bind(desk().obj); desk().obj.close = async (...x) => { await hold; return close(...x); };
  ctx.alarmAt = null; const run = obj.alarm(); await new Promise((done) => setImmediate(done)); a.equal(ctx.alarmAt, Date.now() + 5000); free(); await run; a.ok(s);
}));
t("差し入れ: 自動の締め切りの返事が遅れても、司会者が先に締め切った戦いを、もう一度始めない", () => party(async ({ r, host, desk }) => {
  await r.run("start", host); await settled(r); const { obj } = r.entry; mock.timers.tick(10000); let free, first = true; const hold = new Promise((done) => { free = done; }), close = desk().obj.close.bind(desk().obj);
  desk().obj.close = async (...x) => { if (first) { first = false; await hold; } return close(...x); };
  const late = obj.alarm(); await new Promise((done) => setImmediate(done)); await r.run("skip", host); const was = await r.view(host); a.equal(was.phase, "battle"); free(); await late;
  const v = await r.view(host); a.equal(v.step, was.step); a.equal(v.match.no, was.match.no); a.equal(v.match.startsAt, was.match.startsAt);
}));
t("作戦の言葉: 前の作りの同意しかない人の画面では、同意の欄は空。今の欄で選んだ時だけ、戦闘中に出る", () => cup(async (r, host) => {
  const p = await enter(r, "ア", true); a.equal((await r.view(p)).me.consent, true); delete r.entry.obj.room.players[0].live; const { me } = await r.view(p); a.equal(me.consent, false);
  // 画面は、受け取った同意の欄をそのまま送る。保存し直しただけの人の文は、戦闘中に出ない
  const again = await r.post("save", p, { text: MINE, type: "gorilla", stats: me.loadout.stats, consent: me.consent }); a.equal(again.status, 200, JSON.stringify(again.body));
  await r.run("start", host); await r.run("next", host); await r.run("start", host); a.equal((await r.view(host)).phase, "battle"); a.equal(r.entry.obj.room.say.cues.filter((c) => c.words).length, 0);
}));
t("作戦の公開: 前の作りの同意しかない人の作戦は、保存し直さずに始めても、だれにも届かない", async () => {
  const s = makeServer(), r = await makeRoom(s, { mode: "battle", name: "ア" }), p = r.tokens.player; const b = await r.join("イ"); await r.post("compile", p, { text: MINE }); await r.post("save", p, { text: MINE, type: "gorilla", stats: { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }, consent: true });
  const me = r.entry.obj.room.players.find((x) => x.loadout?.text === MINE); delete me.live; await r.run("start", p); await r.run("skip", p); a.equal((await r.view(p)).me.consent, false); a.ok(!JSON.stringify(await r.view(b)).includes(MINE));
  me.live = true; a.ok(JSON.stringify(await r.view(b)).includes(MINE));
});
t("作戦の言葉: 標準の動きで始めた格闘を、書いた行の動きとして出さない", () => {
  const stats = { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }, rules = [{ when: [{ kind: "time_before", value: 4 }], do: "melee", source: "4秒まで格闘する" }];
  for (let s = 0; s < 60; s++) {
    const rec = simulate([{ stats, rules }, ...[0, 0, 0].map(() => ({ stats, rules: [] }))], s), own = rec.events.some((e) => e.type === "swing" && e.by === 0 && e.row === 0);
    if (!own) a.equal(wordCues(rec, [{ open: true, rules }, ...[0, 0, 0].map(() => ({ open: false, rules: [] }))]).length, 0, `種${s}`);
  }
});
t("作戦の言葉: 格闘とダッシュの文も、動きに合わせて出る", () => {
  const stats = { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }, seen = { melee: 0, dash: 0 };
  const rules = [{ when: [{ kind: "enemy_close" }], do: "melee", source: "近ければ格闘する" }, { when: [{ kind: "enemy_far" }], do: "dash_in", source: "遠ければダッシュで近づく" }, { when: [{ kind: "always" }], do: "approach", source: "近づく" }];
  for (let s = 0; s < 40; s++) {
    const rec = simulate([{ stats, rules }, ...[0, 0, 0].map(() => ({ stats, rules: [] }))], s);
    for (const { at, words } of wordCues(rec, [{ open: true, rules }, ...[0, 0, 0].map(() => ({ open: false, rules: [] }))])) {
      const type = words.final ? null : words.text.includes("格闘") ? "melee" : words.text.includes("ダッシュ") ? "dash" : null; if (!type) continue;
      seen[type]++; const now = tickAt(rec, at); a.ok(rec.events.some((e) => (type === "dash" ? e.type === "dash" : e.type === "swing") && e.by === 0 && Math.abs(e.t - now) <= 9), `種${s} ${type}`);
    }
  } a.ok(seen.melee > 5 && seen.dash > 5, JSON.stringify(seen));
});
t("作戦の言葉: 撃つ・殴る・ダッシュの文は、本当にその動きが始まるまで出ない", () => {
  const fire = [{ when: [{ kind: "time_after", value: 6 }], do: "missile", source: "6秒以降ミサイルを撃つ" }, { when: [{ kind: "enemy_close" }], do: "melee", source: "敵が近ければ格闘する" }], stats = { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }; let n = 0;
  for (let s = 0; s < 40; s++) {
    const rec = simulate([{ stats, rules: fire }, ...[0, 0, 0].map(() => ({ stats, rules: [] }))], s);
    for (const c of wordCues(rec, [{ open: true, rules: fire }, ...[0, 0, 0].map(() => ({ open: false, rules: [] }))])) if (!c.words.final && c.words.text.includes("ミサイル")) { n++; a.ok(rec.events.some((e) => e.type === "shot" && e.shot.by === 0 && e.shot.kind === "missile" && e.t <= tickAt(rec, c.at) + 1), `種${s}`); }
  } a.ok(n > 5, `${n}`);
});
t("効いた一行: 割合は、標準の動きも含めた全部のダメージに対するもの。同意していない人・反則の人の分は出ない", () => cup(async (r, host) => {
  const p = await enter(r, "ア", true); await r.run("start", host); await r.run("next", host); await r.run("start", host); await r.run("skip", host); const { room } = r.entry.obj, m = room.match, i = m.players.indexOf("p1");
  m.stats[i].damage = 1000; m.dealt[i] = m.dealt[i].map((_, k) => (k ? 0 : 400)); const best = async () => (await r.view(host)).match.rows.find((x) => x.id === "p1").best;
  a.equal((await best()).share, 40); m.dq = [i]; a.equal(await best(), undefined); m.dq = []; await r.post("consent", p, { consent: false }); a.equal(await best(), undefined);
}));
t("効いた一行: だれにもダメージを与えなかった機体には出さない", () => cup(async (r, host) => {
  await enter(r, "ア", true); await r.run("start", host); await r.run("next", host); await r.run("start", host); await r.run("skip", host); const m = r.entry.obj.room.match, i = m.players.indexOf("p1");
  m.stats[i].damage = 0; m.dealt[i] = m.dealt[i].map(() => 0); a.ok(m.dealt[i].length > 0); const v = await r.view(host), row = v.match.rows.find((x) => x.id === "p1"); a.equal(row.damage, 0); a.equal(row.best, undefined); a.ok(!JSON.stringify(v).includes('"share":null'));
}));
t("差し入れ: 投票なしで始めた戦いは、再試合でも投票しない", () => party(async ({ r, host }) => {
  const { obj } = r.entry, was = obj.askGift; obj.askGift = async () => false; await r.run("start", host); a.equal((await r.view(host)).phase, "battle"); obj.askGift = was;
  await r.run("skip", host); await r.run("redo", host); await r.run("start", host); a.equal((await r.view(host)).phase, "battle");
}));
t("戦いの記録には順位点を入れない。決勝3戦目の点は、記録からも読めない", () => cup(async (r, host) => {
  await enter(r, "ア", false); await r.run("start", host); await r.run("next", host); await r.run("start", host); const { body } = await r.record(r.entry.obj.room.match.no, r.tokens.watch); a.equal(body.ranking.length, 4); a.ok(body.ranking.every((x) => x.points === undefined && x.rank));
}));
t("作戦の言葉: 前の作りの同意（戦闘中を含まない）で保存した部屋では、戦闘中に出さない", () => cup(async (r, host) => {
  await enter(r, "ア", true); const { room } = r.entry.obj; delete room.players[0].live; await r.run("start", host); await r.run("next", host); await r.run("start", host); a.equal(r.entry.obj.room.say.cues.filter((c) => c.words).length, 0);
}));
t("作戦の言葉: 元の文が分からない行は出さない。決まり手の文は、その攻撃を始めた時の行", () => {
  let n = 0; for (let i = 0; i < 80; i++) {
    const r = fight(i), crew = crewOf(i), e = finisher(r); a.deepEqual(wordCues(r, crew.map((c) => ({ open: true, rules: c.rules.map(({ source, ...x }) => x) }))), []);
    const last = wordCues(r, crew.map((c) => ({ open: true, rules: c.rules }))).find((c) => c.words.final); if (!e) { a.equal(last, undefined); continue; }
    const act = crew[e.by].rules[e.how].do; a.ok({ gun: ["shoot"], melee: ["melee"], missile: ["missile"], super: ["shoot", "melee"] }[e.kind].includes(act), `${e.kind} ${act}`); n++;
  } a.ok(n > 40);
});
t("作戦の言葉: 見せ直しの途中から開いた画面にも、決まり手の文が届く", () => cup(async (r, host) => {
  await enter(r, "ア", true); await r.socket(`auth ${r.tokens.watch}`); await r.run("start", host); await r.run("next", host); await r.run("start", host); const { room } = r.entry.obj, who = room.match.players.findIndex((id) => id === "p1");
  room.say = { from: Date.now() - 3000, next: 1, cues: [{ at: 0, cut: false, lines: [], words: { who, text: "見せ直しの文", final: true } }] }; const late = await r.socket(`auth ${r.tokens.watch}`); a.deepEqual(late.received.filter((m) => m.type === "words").map((m) => m.text), ["見せ直しの文"]);
  const join = await r.socket(`auth ${r.tokens.join}`); a.ok(!join.received.some((m) => m.type === "words")); room.players[0].live = false; const off = await r.socket(`auth ${r.tokens.watch}`); a.ok(!off.received.some((m) => m.type === "words"));
}));
t("差し入れ: だれも選ばない時・切ってある時・観客席につながらない時は、待たずに、いつもの条件で始まる", async () => {
  await party(async ({ r, host }) => { await r.run("start", host); await settled(r); a.equal((await r.view(host)).phase, "gift"); await r.ring(); const v = await r.view(host); a.equal(v.phase, "battle"); a.equal((await r.record(v.match.no, host)).body.gift, undefined); });
  await party(async ({ r, host }) => { await r.run("start", host); a.equal((await r.view(host)).phase, "battle"); }, { gift: false });
  await party(async ({ r, host, idle }) => { await r.run("start", host); a.equal((await r.view(host)).phase, "battle"); a.equal((await r.view(idle()[0])).crowd, undefined); }, { seats: false });
  await party(async ({ r, host }) => { await r.run("start", host); await settled(r); await r.run("skip", host); a.equal((await r.view(host)).phase, "battle", "司会者は早く締め切れる"); });
});
t("声援: 出番でない人は始まりから、出場した人は脱落した後から送れる。戦いが終わると片付く", () => party(async ({ r, host, idle, busy, desk, people, ids }) => {
  await r.run("start", host); await settled(r); const { room } = r.entry.obj, { match } = room, pad = desk().obj.meta.cheer; a.deepEqual(pad.options.map((x) => x.id), match.players); a.ok(pad.options.every((x) => x.color));
  for (const p of idle()) a.ok((await r.view(p)).crowd.key); const outs = busy().map((p) => [p, match.outs[ids[people.indexOf(p)]]]).sort((x, y) => (x[1] ?? 1e15) - (y[1] ?? 1e15)); a.ok(outs.some((x) => x[1]));
  a.ok(!JSON.stringify(await r.view(host)).includes("outs")); for (const [p, at] of outs) { if (!at || Date.now() < at) a.equal((await r.view(p)).crowd, undefined); if (at && at < room.nextAt) { mock.timers.tick(Math.max(0, at - Date.now())); // 2機が同時に落ちることがある
 a.ok((await r.view(p)).crowd.key); } }
  await r.run("skip", host); await settled(r); a.equal(desk().obj.meta.cheer, null); for (const p of people) a.equal((await r.view(p)).crowd, undefined);
}, { gift: false }));
t("差し入れの数字は、画面の説明と同じ。戦いは最後まで計算できる", () => {
  a.deepEqual(GIFTS.map((g) => g.id), Object.keys(ruled)); a.match(GIFTS[0].note, new RegExp(`${ruleOf().ITEM_HEAL}から${ruleOf("heal").ITEM_HEAL}に`)); a.match(GIFTS[1].note, new RegExp(`${ruleOf().ZONE_START}秒ではなく${ruleOf("zone").ZONE_START}秒`)); a.equal(ruleOf("items").ITEM_AT.every((x, i) => x === (i + 1) * 10), true); a.equal(ruleOf("zzz"), ruleOf());
  for (const g of Object.keys(ruled)) { const r = simulate(crewOf(3), 77, g); a.equal(r.gift, g); a.ok(r.ranking.length === 4); a.deepEqual(r, simulate(crewOf(3), 77, g)); } a.equal(simulate(crewOf(3), 77).gift, undefined);
});
