// 仕掛け（みんなで見破る・崖っぷちの変身・影が笑う・運命のサイコロ）の、サーバーと共通の計算
import t, { mock, beforeEach, afterEach } from "node:test";
import a from "node:assert/strict";
import { addCrowd, ai, deviceOf, human, makeRoom, makeServer, program } from "./helpers.js";
import * as L from "../src/engine.js";
import { buildPrompt } from "../src/players.js";
import { buildClientView } from "../src/view.js";
import { currentLines } from "../src/lines.js";
import { openOrder, revealPlan, FATE_MS, VOTE_MS } from "../public/reveal.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks, startOf } from "../../../site/tricks.js";

const { KEEP_MS, MAX_SEATS, TOUCH_MS, STAND_IN_THINK, seatOf } = await import("../src/room.js");
const realFetch = globalThis.fetch;
beforeEach(() => { mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 }); for (const k of ["log", "warn", "error"]) mock.method(console, k, () => {}); });
afterEach(() => { mock.timers.reset(); mock.restoreAll(); globalThis.fetch = realFetch; });

const BOTS = { blue: program("A"), red: program("B") }, OFF = Object.fromEntries(TRICKS.map((x) => [x.id, false]));
const only = (...ids) => ({ ...OFF, ...Object.fromEntries(ids.map((id) => [id, true])) });
const idle = (r) => { a.equal(r.obj.room.nextAt, null); a.ok(!r.obj.room.cues?.length); a.equal(r.ctx.alarmAt, r.obj.room.usedAt + KEEP_MS + TOUCH_MS); };
const phaseOf = (r) => r.obj.room.game.phase;
const toDoubt = async (r) => { while (phaseOf(r) === "bidding") await r.ring(); return r.obj.room.game.history.at(-1); };
// 試合が終わって、後から送る合図も全部済むまで進める。onRing は1回ごとに呼ぶ
async function finish(r, onRing = async () => {}) {
  for (let i = 0; i < 300; i++) { if (phaseOf(r) === "match_over" && !r.obj.room.cues?.length) return; await r.ring(); await onRing(); }
  throw new Error("終わらない");
}
async function stage(body = {}, { crowd = true } = {}) {
  const s = makeServer(), desk = crowd ? addCrowd(s) : null, r = await makeRoom(s, { ...BOTS, ...body });
  return { s, desk, r, seats: desk?.of(r.roomId) };
}
const audience = (r) => r.send("GET", "state", "audience", null).then((x) => x.body);

t("仕掛けの一覧: 最初の設定。影が笑うは、カップ・見破るとは一緒に使えない。運命のサイコロはルールの変化", () => {
  a.deepEqual(startOf(TRICKS), { cups: true, crowd: true, tower: true, edge: true, shadow: false, fate: false });
  a.deepEqual(mergeTricks(TRICKS, null, { shadow: true }), { cups: false, crowd: false, tower: true, edge: true, shadow: true, fate: false });
  a.equal(mergeTricks(TRICKS, only("shadow"), { crowd: true }).shadow, false); a.deepEqual(TRICKS.filter((x) => x.rule).map((x) => x.id), ["fate"]);
});

t("時刻: 観客に聞いた時は5秒ぶん後ろへ。運命のサイコロは最後に開く。カップがオフでも同じ", () => {
  const dice = { blue: [2, 5, 3], red: [5, 1, 5] }, bid = { count: 3, face: 5 }, say = "ウソだね", shift = (p) => ({ at: p.at.map((x) => x + VOTE_MS), min: p.min.map((x) => x + VOTE_MS), next: p.next + VOTE_MS });
  for (const cups of [true, false]) {
    const tricks = { cups }, base = revealPlan({ dice, bid, say, tricks }), asked = revealPlan({ dice, bid: { ...bid, asked: true }, say, tricks });
    a.deepEqual({ at: asked.at, min: asked.min, next: asked.next }, shift(base)); a.deepEqual(asked.vote, { ms: VOTE_MS, flip: VOTE_MS }); a.ok(!("vote" in base) && !("fate" in base));
    a.ok(asked.vote.flip <= asked.min[0], "実況の声が早くても、めくる前に開け始めない"); if (cups) a.ok(asked.cups[0].at >= asked.vote.flip + 1000);
    const fate = revealPlan({ dice: { ...dice, fate: [5] }, bid: { ...bid, count: 4 }, say, tricks });
    a.equal(fate.fate.hit, true);
    if (cups) { a.equal(fate.cups.length, 7); a.deepEqual([fate.cups.at(-1).side, fate.key], ["fate", 6]); a.deepEqual(fate.fate, fate.cups.at(-1)); a.ok(fate.cups.every((x, i) => !i || x.at >= fate.cups[i - 1].at)); a.ok(fate.min[1] > fate.fate.at); }
    else { a.deepEqual(fate.cups, []); a.equal(fate.fate.at, base.at[0] + FATE_MS); a.equal(fate.at[1], base.at[1] + FATE_MS); a.equal(fate.next, base.next + FATE_MS); a.ok(fate.at[1] > fate.fate.at); }
  }
});

t("開ける順番: 運命のサイコロがあっても、7個を1回ずつ開ける。運命の目で決まる時は、最後まで決まらない", () => {
  const settled = (cups, k, need) => { const hits = cups.slice(0, k).filter((x) => x.hit).length; return hits >= need || hits + cups.length - k < need; };
  let decides = 0;
  for (let n = 0; n < 6 ** 4; n++) {
    const roll = (i) => (Math.floor(n / 6 ** i) % 6) + 1, dice = { blue: [roll(0), 2, 3], red: [roll(1), roll(2), 4], fate: [roll(3)] };
    for (let count = 1; count <= 7; count++) {
      const bid = { count, face: 1 }, { cups, key } = openOrder(dice, bid), hits = cups.filter((x) => x.hit).length;
      a.equal(new Set(cups.map((x) => x.side + x.i)).size, 7); a.deepEqual([cups.at(-1).side, key], ["fate", 6]); a.ok(cups.slice(0, 6).every((x) => x.hit === (dice[x.side][x.i] === 1)));
      if (dice.fate[0] === 1 && hits === count) { decides++; a.equal(settled(cups, 6, count), false, `${n} ${count}`); }
    }
  }
  a.ok(decides > 0);
});

t("伏せている情報: 相手の出目と運命の目を何に変えても、開ける前の画面・読み上げの文・AI への指示文は変わらない", () => {
  const tricks = { ...only("cups", "crowd", "tower", "edge", "fate") };
  const at = (mine, theirs, fate, kinds, over = {}) => {
    const g = L.newMatch({ starter: "red", target: 3 }).state; g.dice = { blue: mine, red: theirs }; g.fate = fate; g.score = { blue: 2, red: 2 };
    const played = L.play(g, "red", { action: "bid", count: 4, face: 5, say: "どうだ", think: "本音" }).state;
    const room = { id: "r".repeat(22), ready: {}, matchNo: 1, rev: 3, aiCalls: 0, stats: null, crowd: { screen: "s", seats: {} }, game: played, config: { mode: "rounds", tricks: { ...tricks, ...over }, sides: { blue: { name: "あお", kind: kinds, strategy: "" }, red: { name: "あか", kind: kinds, strategy: "" } } } };
    const views = Object.fromEntries(["spectator", "blue", "red", "audience"].map((role) => [role, buildClientView(room, role)]));
    return { views, lines: currentLines(room), prompt: buildPrompt(L.viewFor(played, "blue"), room.config.sides.blue) };
  };
  for (const kind of ["human", "ai"]) {
    const base = at([1, 2, 3], [4, 5, 6], 1, kind);
    a.equal(base.views.spectator.game.fate.value, null); a.equal(base.views.blue.game.total, 7); a.match(base.prompt, /運命のサイコロ/); a.match(base.prompt, /合計7個/); a.match(base.prompt, /相手のサイコロ: 3個/);
    for (let fate = 2; fate <= 6; fate++) a.deepEqual(at([1, 2, 3], [4, 5, 6], fate, kind), base, "運命の目は、観戦の画面にも出ない");
    for (const theirs of [[5, 5, 5], [1, 1, 1]]) {
      const other = at([1, 2, 3], theirs, 3, kind);
      for (const role of ["blue", "audience"]) a.deepEqual(other.views[role], base.views[role]);
      a.deepEqual(other.lines, base.lines); a.equal(other.prompt, base.prompt);
    }
  }
  // 影が笑うが働いている時は、観戦の画面にだけ、いまの宣言がウソかを渡す
  const on = { fate: false, shadow: true, cups: false, crowd: false }, lie = at([1, 2, 3], [4, 6, 6], undefined, "program", on), truth = at([5, 5, 3], [5, 5, 6], undefined, "program", on);
  a.deepEqual([lie.views.spectator.shadow, truth.views.spectator.shadow], [{ lie: true }, { lie: false }]);
  for (const role of ["blue", "red", "audience"]) a.ok(!("shadow" in lie.views[role]));
});

t("どの組み合わせでも、試合は最後まで進む。観客のスマホ4台が、毎回答える", async () => {
  const sets = [only(...TRICKS.map((x) => x.id).filter((id) => id !== "shadow")), only("shadow", "tower", "edge", "fate"), OFF, ...TRICKS.map((x) => only(x.id))];
  for (const tricks of sets) for (const mode of ["rounds", "dice"]) {
    const { r, seats } = await stage({ mode, tricks }), phones = [];
    for (let i = 0; i < 4; i++) phones.push(await seats.phone(i));
    await r.post("spectator", "start");
    let asked = 0, last = "";
    await finish(r, async () => {
      const open = [...seats.obj.polls.values()].find((x) => x.slot === "now" && x.on && x.state === "open");
      if (!open || open.id === last) return;
      last = open.id; asked++;
      for (const [i, ws] of phones.entries()) await seats.pick(ws, open.id, i % 2 ? "true" : "lie");
    });
    const g = r.obj.room.game, label = `${JSON.stringify(tricks)} ${mode}`;
    a.equal(asked, tricks.crowd ? g.history.length : 0, label);
    a.equal(g.history.filter((h) => h.asked).length, asked, label);
    const view = await r.state("spectator"), best = view.best ?? [];
    if (tricks.crowd) { a.ok(best.length <= 3, label); a.equal(seats.view(phones[0]).me.score + seats.view(phones[1]).me.score, g.history.length, "2人のどちらかが毎回当たる"); }
    else a.deepEqual(best, [], label);
    idle(r);
  }
});

t("見破る: ダウトで聞き、途中の割れ方は出さず、開ける直前にめくって、判定の時刻に点が入る。休止をはさんでも続く", async () => {
  const { r, seats } = await stage(), phone = await seats.phone(1);
  await r.post("spectator", "start");
  const h = await toDoubt(r), id = `doubt-1-${h.round}`, plan = revealPlan({ dice: h.dice, bid: h.bids.at(-1), say: h.challenge.say, tricks: startOf(TRICKS) }), at = r.obj.room.openedAt;
  a.equal(h.asked, true); a.equal(h.bids.at(-1).asked, true); a.ok(plan.vote);
  a.deepEqual([seats.poll(id).state, seats.poll(id).ms, seats.poll(id).except], ["open", VOTE_MS, []], "人が出ていなければ、全員が答えられる");
  const lines = (await r.state("spectator")).lines; a.equal(lines.find((x) => x.id.endsWith("-open")).after, plan.at[0], "答えを、声が先に言わない");
  await seats.pick(phone, id, h.truth ? "true" : "lie"); a.equal(seats.view(phone).poll.counts, null);
  r.restart(); seats.restart();
  a.equal(r.ctx.alarmAt, at + plan.vote.flip); await r.ring(); a.equal(seats.poll(id).state, "flipped");
  a.equal(r.ctx.alarmAt, at + plan.at[2]); r.restart(); await r.ring(); a.equal(seats.poll(id).state, "shown"); a.equal(seats.obj.people.get(1).score, 1);
  await r.ring(); a.equal(Date.now(), at + plan.next); a.equal(phaseOf(r), "bidding"); a.equal(seats.poll(id).on, false);
});

t("見破る: 観客が選んでいる間は、答えが何でも、手元・鍵のない画面・読み上げに届く物は同じ。選び終わると手元に届く", async () => {
  for (const mode of ["rounds", "dice"]) for (const last of [false, true]) {
    const { r, seats } = await stage({ blue: human("A"), red: human("B"), mode, tricks: only("cups", "crowd", "edge", "fate") }), phone = await seats.phone(1); await r.post("spectator", "start");
    const g0 = r.obj.room.game, foe = L.other(g0.turn); g0.dice = { blue: [1, 2, 3], red: [4, 5, 6] };
    if (last) { g0.fate = 5; if (mode === "rounds") g0.score = { blue: 2, red: 2 }; else { g0.count = { blue: 1, red: 1 }; g0.dice = { blue: [1], red: [4] }; } }
    const hand = await r.socket(foe); await r.move(g0.turn, { action: "bid", count: 2, face: 5, say: "ある" }); await r.move(foe, { action: "doubt", say: "ない" });
    const got = async (g) => { r.obj.room.game = g; const v = {}; for (const role of ["blue", "red", "audience"]) { v[role] = await (role === "audience" ? audience(r) : r.state(role)); } v.again = (await r.post("blue", "rematch", {})).body; v.sound = await Promise.all(["count", "verdict", "winner"].map(async (x) => (await r.send("GET", `voice/1-1-${x}`, foe)).status)); return JSON.parse(JSON.stringify(v)); };
    const real = r.obj.room.game, held = await got(real), h = real.history.at(-1), size = h.dice.blue.length;
    a.equal(real.phase, last ? "match_over" : "round_over"); a.deepEqual(held.sound, [404, 404, 404]);
    for (const role of ["blue", "red"]) {
      const v = held[role]; a.deepEqual([v.phase, v.hold, v.game.winner, v.game.dice[L.other(role)], v.game.history.at(-1).winner, v.stats.matchEndedAt], ["reveal", true, null, null, null, null]);
      a.deepEqual(v.game.dice[role], h.dice[role]); a.deepEqual(v.game.score, g0.score); a.deepEqual(v.game.count, { blue: size, red: size }); a.ok(v.lines.some((x) => x.id.endsWith("-open"))); a.ok(!v.lines.some((x) => /count|verdict|winner/.test(x.id)));
    }
    a.deepEqual(Object.keys(held.audience).sort(), ["crowd", "now", "rev", "role", "roomId"]);
    // 相手の出目・運命の目・勝ち負けを変えても、それぞれの手元へ送る物は変わらない
    for (const side of ["blue", "red"]) for (const truth of [true, false]) {
      const g = structuredClone(real), x = g.history.at(-1), won = truth ? x.bids.at(-1).by : x.challenge.by, dice = { ...x.dice, [L.other(side)]: Array(size).fill(truth ? 5 : 1) };
      const score = { ...g0.score }, count = { blue: size, red: size }; if (mode === "rounds") score[won] += 1; else { score[won] = (g0.score[won] ?? 0) + 1; count[L.other(won)] -= 1; }
      Object.assign(x, { dice, truth, actual: truth ? 3 : 0, winner: won, ...(x.fate && { fate: truth ? 5 : 2 }) }); Object.assign(g, { dice, score, count, winner: last ? won : null });
      for (const over of [false, true]) { g.phase = over ? "match_over" : "round_over"; g.winner = over ? won : null; const now = await got(g); for (const k of [side, "audience", "again", "sound"]) a.deepEqual(now[k], held[k], `${mode} ${last} ${side} ${truth} ${over} ${k}`); }
    }
    r.obj.room.game = real; const seen = seats.view(phone).poll; a.deepEqual([seen.answer, seen.counts, seen.state], [null, null, "open"]);
    const before = hand.received.length; await r.ring(); const v = hand.received.slice(before).filter((m) => m.type === "state").at(-1).view;
    a.deepEqual([v.hold, v.phase, v.game.history.at(-1).truth], [undefined, last ? "match_over" : "reveal", h.truth], "めくる時刻に、部屋から届く");
    a.deepEqual(Object.keys(await audience(r)).length, 5);
  }
});

t("開ける順番: 運命の目が何でも、手元のサイコロの順番は同じ", () => {
  for (let count = 1; count <= 7; count++) {
    const order = (fate) => openOrder({ blue: [1, 2, 5], red: [3, 4, 6], fate: [fate] }, { count, face: 5 }).cups.map((x) => x.side + x.i);
    for (let fate = 1; fate <= 6; fate++) a.deepEqual(order(fate), order(1));
  }
});

t("まとめて開ける時: 運命のサイコロを見せるまで、個数を読まない", async () => {
  const { r } = await stage({ tricks: only("fate") }, { crowd: false }); await r.post("spectator", "start"); r.obj.room.game.score = { blue: 2, red: 2 }; r.obj.room.game.fate = 3;
  const h = await toDoubt(r), plan = revealPlan({ dice: { ...h.dice, fate: [3] }, bid: h.bids.at(-1), say: h.challenge.say, tricks: only("fate") });
  a.equal(currentLines(r.obj.room).find((x) => x.id.endsWith("-count")).after, plan.fate.at);
});

t("読み上げ: どの目の、1〜7個の宣言も読める", () => {
  for (let face = 1; face <= 6; face++) for (let count = 1; count <= 7; count++) {
    const g = L.newMatch({ starter: "blue", target: 3 }).state; g.fate = 1; const room = { matchNo: 1, config: { tricks: only("fate"), sides: BOTS }, game: L.play(g, "blue", { action: "bid", count, face }).state };
    a.match(currentLines(room)[0].text, /^\S+が、\S+。$/); a.doesNotMatch(currentLines(room)[0].text, /undefined/);
  }
});

// 観客席の、決まった呼び出しだけを失敗させる
const breakDesk = (s, fails) => { const real = s.env.CROWD_ROOM; s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => (...x) => (fails(m, x) ? Promise.reject(new Error("x")) : real.getByName(name)[m](...x)) }) }; };

t("見破る: 正解の合図が届かなくても、送り直して点が入る。何度も届かなければあきらめ、試合は進む", async () => {
  for (const times of [1, 2, Infinity]) {
    const { s, r, seats } = await stage(), phone = await seats.phone(1); await r.post("spectator", "start");
    let left = times; breakDesk(s, (m) => m === "show" && left-- > 0);
    const h = await toDoubt(r); await seats.pick(phone, "doubt-1-1", h.truth ? "true" : "lie");
    while (r.obj.room.game.history.length < 2) { await r.ring(); r.restart(); }
    a.equal(seats.obj.people.get(1).score >= 1, times !== Infinity, String(times)); await finish(r); idle(r);
  }
});

t("勝者予想: 締め切りの合図が届かなくても、送り直して締め切る", async () => {
  const { s, r, seats } = await stage({ tricks: only("crowd") }), phone = await seats.phone(1); await seats.pick(phone, "win-1", "blue");
  let left = 1; breakDesk(s, (m) => m === "close" && left-- > 0); const tv = await r.socket("spectator"); await r.post("spectator", "start"); a.equal(seats.poll("win-1").state, "open");
  await r.ring(); a.equal(seats.poll("win-1").state, "closed"); a.equal(tv.received.filter((m) => m.type === "state").at(-1).view.votes.blue, 1, "開いている会場の画面にも届く");
});

t("勝者予想: 締め切りの送り直しは3回まで。その前にダウトまで進んでも、送り直しは消えない", async () => {
  let calls = 0; const one = await stage({ tricks: only("crowd") }); breakDesk(one.s, (m) => m === "close" && ++calls); await one.r.post("spectator", "start");
  while (one.r.obj.room.cues?.length) await one.r.ring(); a.equal(calls, 4, "最初の1回と、送り直し3回");
  for (const tricks of [only("crowd"), only()]) {
    const { s, r, seats } = await stage({ blue: human("A"), red: human("B"), tricks: only("crowd") }); let left = tricks.crowd ? 2 : 1; breakDesk(s, (m) => m === "close" && left-- > 0);
    await r.post("spectator", "start"); r.obj.room.config.tricks = tricks; const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
    a.equal(seats.poll("win-1").state, "open"); await r.ring(); a.equal(seats.poll("win-1").state, "closed", JSON.stringify(tricks));
  }
});

t("勝者予想: 締め切りが届かないまま試合が始まっても、始まった後に変えた票と、新しく入れた票は数えない", async () => {
  const { s, r, seats } = await stage({ tricks: only() }), [one, two, three] = [await seats.phone(1), await seats.phone(2), await seats.phone(3)];
  await seats.pick(one, "win-1", "blue"); await seats.pick(three, "win-1", "red"); let left = 2; breakDesk(s, (m) => m === "close" && left-- > 0); await r.post("spectator", "start");
  mock.timers.tick(300); await seats.pick(one, "win-1", "red"); await seats.pick(two, "win-1", "red"); a.equal(seats.poll("win-1").picks.size, 3, "締め切りが届くまでは、観客席は受け付けている");
  r.restart(); seats.restart(); await r.ring(); a.equal(seats.poll("win-1").state, "open", "1回目の送り直しも届かない"); await seats.pick(three, "win-1", "blue"); await r.ring(); a.equal(seats.poll("win-1").state, "closed");
  a.deepEqual(Object.fromEntries(seats.poll("win-1").picks), { 1: "blue", 3: "red" }); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red, votes.total], [1, 1, 2]);
  a.deepEqual([one, two, three].map((ws) => seats.view(ws).stay.pick), ["blue", null, "red"], "スマホにも、数えた答えが出る");
});

t("勝者予想: 締め切りが、送り直しも含めて1度も届かなくても、正解を出す時に締め切りの時刻へ戻し、始まった後の票は数えない", async () => {
  const { s, r, seats } = await stage({ tricks: only() }), [one, two, three] = [await seats.phone(1), await seats.phone(2), await seats.phone(3)];
  await seats.pick(one, "win-1", "blue"); await seats.pick(three, "win-1", "red"); let calls = 0; breakDesk(s, (m) => m === "close" && ++calls); await r.post("spectator", "start");
  while (r.obj.room.cues?.length) await r.ring(); a.equal(calls, 4); a.equal(seats.poll("win-1").state, "open");
  await seats.pick(one, "win-1", "red"); await seats.pick(two, "win-1", "red"); a.equal(seats.poll("win-1").picks.size, 3); r.restart(); seats.restart();
  while (phaseOf(r) !== "match_over") await r.ring(); await seats.pick(three, "win-1", "blue"); r.restart(); await finish(r);
  a.equal(seats.poll("win-1").state, "shown"); a.deepEqual(Object.fromEntries(seats.poll("win-1").picks), { 1: "blue", 3: "red" });
  r.restart(); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red, votes.total, votes.right], [1, 1, 2, 1]); idle(r);
});

t("勝者予想: 名前と特別ルールを変えた時の聞き直しが届かなければ、変える前の票は数えない。締め切りが1度も届かなくても同じ。聞き直しが届けば数える", async () => {
  for (const [asks, closes] of [[1, 0], [1, Infinity], [0, 0]]) {
    const { s, r, seats } = await stage({ tricks: only() }), phone = await seats.phone(1); await seats.pick(phone, "win-1", "blue"); let noAsk = asks, noClose = closes; breakDesk(s, (m) => (m === "ask" && noAsk-- > 0) || (m === "close" && noClose-- > 0));
    await r.post("spectator", "config", { blue: { name: "C" }, tricks: { fate: true } }); a.deepEqual([seats.poll("win-1").options[0].label, seats.poll("win-1").picks.size], asks ? ["A", 1] : ["C", 0]); if (!asks) await seats.pick(phone, "win-1", "blue"); r.restart(); seats.restart();
    const label = `${asks} ${closes}`; await r.post("spectator", "start"); if (!closes) a.equal(seats.poll("win-1").state, "closed", label); await finish(r); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red], [asks ? 0 : 1, 0], label); a.equal(seats.poll("win-1").picks.size, asks ? 0 : 1, label); a.notEqual(seats.poll("win-1").state, "open", label); idle(r);
  }
});

t("勝者予想: 名前を変える前に見ていた質問への答えが、遅れて届いても、変えた後の予想には数えない。聞き直しが届いていない時も同じ。変えた後に選び直せば数える", async () => {
  for (const [asks, again] of [[0, false], [0, true], [1, false]]) {
    const { s, r, seats } = await stage({ tricks: only() }), phone = await seats.phone(1), old = seats.view(phone).stay.ask, label = `${asks} ${again}`; a.ok(old); let left = asks; breakDesk(s, (m) => m === "ask" && left-- > 0);
    await r.post("spectator", "config", { blue: { name: "C" }, tricks: { fate: true } }); const now = seats.view(phone).stay.ask; a.equal(now === old, !!asks, label); await seats.pick(phone, "win-1", "blue", old); a.equal(seats.poll("win-1").picks.size, asks, label);
    if (again) { await seats.pick(phone, "win-1", "red", now); await seats.pick(phone, "win-1", "blue", old); } r.restart(); seats.restart(); await r.post("spectator", "start"); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red], [0, again ? 1 : 0], label);
  }
});

t("勝者予想: 遅れた質問が、締め切りの後に届いても、受付は始まらない。届く前の、変える前の質問への票は数えない", async () => {
  // 最初に送った質問だけを、late を呼ぶまで観客席に届けない
  const hold = (s) => { const real = s.env.CROWD_ROOM, x = { late: null }; s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => (...args) => { if (m !== "ask" || x.late) return real.getByName(name)[m](...args); x.late = () => real.getByName(name).ask(...args); return new Promise(() => {}); } }) }; return x; };
  const wait = async (work) => { let done = false; const out = work.finally(() => { done = true; }); while (!done) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(100); } return out; };
  // 1度聞いた後の、聞き直しが遅れた時
  const { s, r, seats } = await stage({ tricks: only() }), phone = await seats.phone(1), again = hold(s); await wait(r.post("spectator", "config", { blue: { name: "C" } })); a.ok(again.late);
  await seats.pick(phone, "win-1", "blue"); await r.post("spectator", "start"); a.equal(seats.poll("win-1").state, "closed"); a.equal(await again.late(), null);
  a.deepEqual([seats.poll("win-1").state, seats.poll("win-1").picks.get(1)], ["closed", undefined]); await seats.pick(phone, "win-1", "red"); a.equal(seats.poll("win-1").picks.size, 0); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red], [0, 0]);
  // 最初の質問が、試合が始まるまで届かなかった時
  const two = makeServer(), desk = addCrowd(two), first = hold(two), room = await wait(makeRoom(two, { ...BOTS, tricks: only() })), other = desk.of(room.roomId); await room.post("spectator", "start");
  other.restart(); a.equal(await first.late(), null); a.equal(other.poll("win-1"), undefined); await finish(room); idle(room);
});

t("再戦: カップを開け終わるまでは受け付けない。予約と重なっても、合図は1回ずつ送る", async () => {
  const { s, r, desk, seats } = await stage(), phone = await seats.phone(1); await r.post("spectator", "start"); r.obj.room.game.score = { blue: 2, red: 2 };
  const h = await toDoubt(r); a.equal(phaseOf(r), "match_over"); a.equal((await r.post("spectator", "rematch", {})).body.error.code, "not_over"); a.equal(seats.poll("doubt-1-1").state, "open");
  await seats.pick(phone, "doubt-1-1", h.truth ? "true" : "lie"); await r.ring();
  let open; const gate = new Promise((ok) => { open = ok; }), real = s.env.CROWD_ROOM; s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { const out = await real.getByName(name)[m](...x); if (m === "show") await gate; return out; } }) };
  const ringing = r.ring(); while (!desk.calls.includes("show")) await new Promise((ok) => setImmediate(ok));
  mock.timers.setTime(r.obj.room.openedAt + 40_000 - 1); const again = r.post("spectator", "rematch", { edit: true }); await new Promise((ok) => setImmediate(ok)); open(); await ringing; a.equal((await again).status, 200);
  a.deepEqual([desk.calls.filter((m) => m === "show").length, seats.obj.people.get(1).score], [2, 1], "ダウトと勝者予想で1回ずつ");
});

t("次の日に「次の試合へ」を押しても、観客席を開き直して、予想を受け付ける", async () => {
  const { r, seats } = await stage(); await r.post("spectator", "start"); await finish(r); const old = r.obj.room.crowd.screen;
  mock.timers.tick(26 * 3_600_000); await seats.obj.alarm(); a.equal(seats.obj.meta, null);
  await r.post("spectator", "rematch", { edit: true }); a.equal(seats.poll("win-2").state, "open"); a.notEqual((await r.state("spectator")).crowd.screen, old);
});

t("準備完了: 前のルールを見て押した物は受け付けない。同じルールを送り直しても、外れない。返事を待つ間に相手が抜けても始まる", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }); const seen = "rounds";
  await r.post("spectator", "config", { tricks: { fate: true } }); const late = await r.post("blue", "start", { seen }); a.deepEqual([late.status, late.body.error.code, r.obj.room.ready.blue], [409, "rules_changed", false]);
  await r.post("blue", "start", { seen: "rounds fate" }); a.equal(r.obj.room.ready.blue, true); await r.post("spectator", "config", { mode: "rounds" }); a.equal(r.obj.room.ready.blue, true); await r.post("spectator", "config", { mode: "dice" }); a.equal(r.obj.room.ready.blue, false);
  const two = await stage({ blue: human("A"), red: program("B") }), blue = await two.r.socket("blue"), red = await two.r.socket("red"); a.ok(blue);
  await two.r.post("blue", "start"); a.equal(two.r.obj.room.game, null, "赤の画面が開いている間は待つ");
  let open; const gate = new Promise((ok) => { open = ok; }), real = two.s.env.CROWD_ROOM; two.s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "ask") await gate; return real.getByName(name)[m](...x); } }) };
  const saving = two.r.post("red", "config", { name: "C" }); while (!two.r.obj.busy) await new Promise((ok) => setImmediate(ok));
  red.close(1000); red.peer.readyState = 3; await two.r.obj.webSocketClose(red.peer); open(); await saving; a.ok(two.r.obj.room.game, "残った青だけで始まる");
  const three = await stage({ blue: human("A"), red: program("B") }), tv = await three.r.socket("spectator"); await three.r.post("blue", "start"); let go; const wait = new Promise((ok) => { go = ok; }), desk = three.s.env.CROWD_ROOM; three.s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "ask") await wait; return desk.getByName(name)[m](...x); } }) };
  const naming = three.r.post("spectator", "config", { red: { name: "C" } }); while (!three.r.obj.busy) await new Promise((ok) => setImmediate(ok)); tv.close(1000); tv.peer.readyState = 3; await three.r.obj.webSocketClose(tv.peer); go(); await naming; a.equal(three.r.obj.room.game, null, "会場の画面を閉じただけでは始まらない");
});

t("見本の戦い: 作った時から観客席があり、最後まで進む", async () => {
  const s = makeServer(), desk = addCrowd(s);
  const [, roomId] = (await s.call("POST", "/api/watch", {})).body.url.match(/\/r\/([\w-]{22})\//), seats = desk.of(roomId), phone = await seats.phone(1), room = s.open(roomId), state = () => room.obj.room;
  a.equal(state().config.demo, true); a.ok(state().crowd.screen);
  let asked = 0, last = "";
  for (let i = 0; i < 300 && !(state().game.phase === "match_over" && !state().cues?.length); i++) {
    mock.timers.tick(Math.max(0, room.ctx.alarmAt - Date.now())); await room.obj.alarm();
    const open = [...seats.obj.polls.values()].find((x) => x.slot === "now" && x.on && x.state === "open");
    if (open && open.id !== last) { last = open.id; asked++; await seats.pick(phone, open.id, "lie"); }
  }
  a.equal(asked, state().game.history.length); a.ok(asked > 0);
  a.equal(state().nextAt, null); a.ok(!state().cues?.length);
});

t("見破る: 質問は届いたのに、返事だけが遅れた時も、選び終わるまで手元に答えを渡さず、点も入る", async () => {
  const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), phone = await seats.phone(1); await r.post("spectator", "start");
  const first = r.obj.room.game.turn, foe = L.other(first), real = s.env.CROWD_ROOM; await r.move(first, { action: "bid", count: 2, face: 3 });
  s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { const out = await real.getByName(name)[m](...x); return m === "ask" ? new Promise(() => {}) : out; } }) };
  let done = false; const moved = r.move(foe, { action: "doubt" }).finally(() => { done = true; }); while (!done) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(100); } await moved;
  const h = r.obj.room.game.history[0]; a.equal(seats.poll("doubt-1-1").state, "open"); for (const side of [first, foe]) { const v = await r.state(side); a.equal(v.hold, true); a.equal(v.game.history[0].truth, null); }
  await seats.pick(phone, "doubt-1-1", h.truth ? "true" : "lie"); await r.ring(); await r.ring(); a.equal(seats.obj.people.get(1).score, 1); a.equal((await r.state(foe)).game.history[0].truth, h.truth);
});

t("見破る: 質問が3秒遅れて届き、締め切りの合図も届かない時も、手元に答えが出た後の回答は受け付けない", async () => {
  const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), phone = await seats.phone(1); await r.post("spectator", "start");
  const first = r.obj.room.game.turn, foe = L.other(first), real = s.env.CROWD_ROOM; await r.move(first, { action: "bid", count: 2, face: 3 });
  s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "ask") await new Promise((ok) => setTimeout(ok, 3000)); if (m === "close") throw new Error("x"); return real.getByName(name)[m](...x); } }) };
  let done = false; const moved = r.move(foe, { action: "doubt" }).finally(() => { done = true; }); while (!done) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(100); } await moved;
  while (!seats.poll("doubt-1-1")) { mock.timers.tick(100); await new Promise((ok) => setImmediate(ok)); } a.equal(seats.view(phone).poll.state, "open");
  mock.timers.setTime(r.obj.room.openedAt + VOTE_MS); a.equal((await r.state(foe)).hold, undefined); await seats.pick(phone, "doubt-1-1", "lie"); a.equal(seats.poll("doubt-1-1").picks.size, 0);
});

t("見破る: 観客席がエラー・返事がない・見ている人がいない・観客席がない時も、試合は進む。いないと分かれば待たない", async () => {
  for (const kind of ["empty", "error", "slow", "none"]) {
    const s = makeServer(), desk = kind === "none" ? null : addCrowd(s), r = await makeRoom(s, { blue: human("A"), red: human("B") });
    await r.post("spectator", "start");
    const first = r.obj.room.game.turn, foe = L.other(first); await r.move(first, { action: "bid", count: 2, face: 3 });
    if (kind === "error") s.env.CROWD_ROOM = { getByName: () => new Proxy({}, { get: () => async () => { throw new Error("x"); } }) };
    if (kind === "slow") s.env.CROWD_ROOM = { getByName: () => new Proxy({}, { get: () => () => new Promise(() => {}) }) };
    let done = false; const rev = (await r.state(foe)).rev, moved = r.post(foe, "move", { rev, action: "doubt" }).finally(() => { done = true; });
    if (kind === "slow") {
      while (!r.obj.busy) await new Promise((ok) => setImmediate(ok));
      a.equal((await r.post(foe, "move", { rev, action: "doubt" })).status, 409, "聞いている間は、次の操作を受けない");
      while (!done) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(100); }
    }
    a.equal((await moved).status, 200, kind);
    const h = r.obj.room.game.history[0], unsure = kind === "error" || kind === "slow"; a.equal(!!h.asked, unsure, kind);
    const plan = revealPlan({ dice: h.dice, bid: h.bids.at(-1), say: h.challenge.say, asked: unsure, tricks: startOf(TRICKS) }); a.equal(!!plan.vote, unsure);
    a.ok(Math.abs(r.obj.room.nextAt - r.obj.room.openedAt - plan.next) < 50, kind);
    if (unsure) { let live = true; const ringing = (async () => { while (phaseOf(r) !== "bidding") await r.ring(); })().finally(() => { live = false; }); while (live) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(100); } await ringing; }
    s.env.CROWD_ROOM = desk ? s.env.CROWD_ROOM : undefined;
    if (kind === "none") { await r.ring(); a.equal(phaseOf(r), "bidding"); }
  }
});

t("見破る: 手元から届いた番号の端末は、先に観客席を開いていても答えられない。会場の鍵は観戦の画面だけに入る", async () => {
  const { r, seats } = await stage({ blue: human("A"), red: human("B") }), key = "p".repeat(22), me = await seats.phone(1, key), guest = await seats.phone(2);
  await r.socket("blue", undefined, key); a.deepEqual(r.obj.room.crowd.seats, {}, "試合の前は、まだ登録しない");
  await r.post("spectator", "start"); a.deepEqual(r.obj.room.crowd.seats, { blue: [key] }, "開いたままの手元は、始まった時に登録される"); r.restart();
  a.equal((await r.state("blue")).crowd, true); a.deepEqual((await r.state("spectator")).crowd, { screen: seats.obj.meta.screen }); a.ok(!JSON.stringify([await r.state("spectator"), await r.state("red"), await audience(r)]).includes(key), "端末の番号は、だれにも渡さない");
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
  a.equal(seats.view(me).poll.can, false); a.equal(seats.view(guest).poll.can, true);
  await seats.pick(me, "doubt-1-1", "lie"); a.equal(seats.view(guest).poll.total, 0);
});

// 裏で送っている、観客席への知らせが届くのを待つ
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((ok) => setImmediate(ok)); };
const registered = (r, side, key) => !!r.obj.room.crowd.seats[side]?.includes(key);

t("端末の登録: 番号を言わない手元（前の版の画面もふくむ）には、HTTP のどの操作でも、WebSocket でも、状態を1つも渡さず、手も進めない", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }), old = (method, action, side, data, seat = null) => r.send(method, action, side, undefined, data, seat);
  const refused = async (why) => {
    for (const side of L.SIDES) for (const seat of [null, "短い", "x".repeat(23)]) for (const [method, action, data] of [["GET", "state"], ["GET", "voice/1-start"], ["POST", "config", { name: "C" }], ["POST", "start", {}], ["POST", "move", { rev: r.obj.room.rev, action: "bid", count: 1, face: 1 }], ["POST", "rematch", {}]]) {
      const x = await old(method, action, side, data, seat && encodeURIComponent(seat)); a.deepEqual([x.status, x.body], [401, { error: { code: "old_client", message: "画面が新しくなりました。ページを再読み込みしてください" } }], `${why} ${side} ${action} ${seat}`);
    }
    for (const side of L.SIDES) for (const seat of [null, "短い"]) { const ws = await r.socket(side, undefined, seat); a.deepEqual([ws.code, ws.received], [4401, []], `${why} ${side} ${seat}`); }
  };
  await refused("試合前"); a.equal(r.obj.room.game, null); await r.post("spectator", "start"); await refused("宣言中"); a.equal(r.obj.room.game.bids.length, 0); a.deepEqual(r.obj.room.crowd.seats, {});
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await refused("2手目");
  a.equal((await r.state("spectator")).phase, "bidding"); a.equal((await audience(r)).crowd, true, "観戦と観客の画面には、番号はいらない");
});

t("端末の登録: 番号を言う前から開いていた接続（前の版で名乗った物）には、配信でも sync でも送らずに切る", async () => {
  for (const how of ["broadcast", "sync"]) {
    const { r } = await stage({ blue: human("A"), red: human("B") }), ws = await r.socket("blue"); ws.peer.serializeAttachment({ role: "blue" }); const before = ws.received.length;
    if (how === "broadcast") await r.post("spectator", "start"); else await r.say(ws, "sync"); a.deepEqual([ws.received.length, ws.code], [before, 4401], how);
  }
});

t("端末の登録: 出目が届いた時には、HTTP でも WebSocket でも手を指した時でも、必ず登録が済んでいる", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }), key = (n) => String(n).repeat(22), holds = (v, side) => !!v.game?.dice[side];
  // 状態を返す直前の保存を見る。登録より先に出目を組み立てていれば、ここで分かる
  const real = r.obj.viewOf; let seen = 0; r.obj.viewOf = function (role) { const v = real.call(this, role); if (L.SIDES.includes(role) && holds(v, role)) { seen++; const saved = JSON.parse(r.ctx.db.prepare("SELECT progress FROM room").get().progress).crowd.seats; a.ok(saved[role]?.length, `${role} の登録が、保存もされている`); } return v; };
  await r.post("spectator", "start"); const first = r.obj.room.game.turn, foe = L.other(first);
  const got = await r.send("GET", "state", first, undefined, undefined, key(1)); a.ok(holds(got.body, first)); a.ok(registered(r, first, key(1)), "HTTP だけでも登録される");
  const moved = await r.send("POST", "move", first, undefined, { rev: r.obj.room.rev, action: "bid", count: 2, face: 3 }, key(2)); a.equal(moved.status, 200); a.ok(registered(r, first, key(2)), "手を指した端末");
  const ws = await r.socket(foe, undefined, key(3)); a.ok(holds(ws.received[0].view, foe)); a.ok(registered(r, foe, key(3)), "WebSocket の最初の状態"); a.ok(seen >= 3);
  for (const k of [1, 2]) await r.send("GET", "state", first, undefined, undefined, key(k)); a.deepEqual(r.obj.room.crowd.seats[first], [key(1), key(2)], "同じ番号は1つと数える");
});

t("端末の登録: HTTP で状態を見ただけで、WebSocket につながなくても、その端末の観客席からは答えられない。質問の後に見た時は、もう選んだ答えも消える", async () => {
  for (const when of ["前", "後"]) {
    const { r, seats } = await stage({ blue: human("A"), red: human("B") }), key = "h".repeat(22), id = "doubt-1-1", me = await seats.phone(1, key), guest = await seats.phone(2); await r.post("spectator", "start");
    const first = r.obj.room.game.turn, peek = async () => { a.ok((await r.send("GET", "state", first, undefined, undefined, key)).body.game.dice[first]); await settle(); };
    if (when === "前") await peek(); await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
    for (const ws of [me, guest]) await seats.pick(ws, id, "lie"); if (when === "後") { a.equal(seats.poll(id).picks.size, 2); await peek(); await seats.pick(me, id, "true"); }
    a.deepEqual([...seats.poll(id).picks.keys()], [2], when); a.equal(seats.view(me).poll.can, false);
  }
});

t("端末の登録: 次の試合が始まると登録し直す。開いたままの手元にも、HTTP で始めた手元にも、新しい出目を渡す前に登録する", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }), tab = "t".repeat(22), late = "l".repeat(22), ws = await r.socket("blue", undefined, tab); await r.post("spectator", "start"); r.obj.room.game.score = { blue: 2, red: 2 };
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" }); await finish(r); a.ok(registered(r, first, deviceOf(first)));
  const again = await r.send("POST", "rematch", "red", undefined, {}, late); a.deepEqual([again.status, again.body.matchNo, again.body.game.dice.red.length], [200, 2, 3]);
  const last = ws.received.at(-1).view; a.deepEqual([last.matchNo, last.game.dice.blue.length], [2, 3]); a.deepEqual(r.obj.room.crowd.seats, { blue: [tab], red: [late] }, "前の試合だけの端末は残らない");
});

t("端末の登録: 上限を超えた端末には、登録しないまま状態を渡さない。もう登録した端末は続けられる", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }), key = (n) => String(n).padStart(22, "z"); await r.post("spectator", "start");
  for (let i = 0; i < MAX_SEATS; i++) a.equal((await r.send("GET", "state", "blue", undefined, undefined, key(i))).status, 200);
  const over = await r.send("GET", "state", "blue", undefined, undefined, key(999)); a.deepEqual([over.status, over.body.error.code, "game" in over.body], [429, "seat_full", false]); const ws = await r.socket("blue", undefined, key(999)); a.deepEqual([ws.code, ws.received], [4429, []]);
  a.equal(r.obj.room.crowd.seats.blue.length, MAX_SEATS); a.equal((await r.send("GET", "state", "blue", undefined, undefined, key(0))).status, 200); a.equal((await r.socket("blue", undefined, key(1))).code, null);
});

t("端末の登録: 鍵の違う人は、番号を言っても登録されない。AI の側の手元にも出目が届くので、その端末も答えられない", async () => {
  const { r, seats } = await stage(), key = "b".repeat(22), fake = "f".repeat(22), me = await seats.phone(1, key), guest = await seats.phone(2, fake); await r.post("spectator", "start");
  a.equal((await r.send("GET", "state", "blue", r.tokens.red, undefined, fake)).status, 401); a.equal((await r.socket("blue", "x", fake)).code, 4401); a.deepEqual(r.obj.room.crowd.seats, {}, "ほかの人の端末を、勝手に外せない");
  a.ok((await r.send("GET", "state", "blue", undefined, undefined, key)).body.game.dice.blue); await toDoubt(r); a.deepEqual([seats.view(me).poll.can, seats.view(guest).poll.can], [false, true]);
});

t("端末の番号の読み方: 番号は4つまで。最後の apart は、まだ残せていない印。ほかの形は、試合の前でも断る", async () => {
  const [one, two] = ["1", "2"].map((x) => x.repeat(22)), { r } = await stage({ blue: human("A"), red: human("B") });
  a.deepEqual([seatOf(one), seatOf(`${one},${two},${one},apart`)], [{ keys: [one], apart: false }, { keys: [one, two], apart: true }]);
  for (const bad of ["apart", `${one},`, `apart,${one}`, `${one},short`, Array(5).fill(one).join(",")]) { a.equal(seatOf(bad), null, bad); a.equal((await r.send("GET", "state", "blue", undefined, undefined, bad)).status, 401, bad); a.equal((await r.socket("blue", undefined, bad)).code, 4401, bad); } a.equal(seatOf(null), null);
});

t("見破る: 番号を残せていない手元がある間は、それより後に観客席へ入った人は答えられない。残せたと分かると、言われた番号を全部外し、ほかの人は答えられる。休止しても続く", async () => {
  for (const when of ["試合前", "試合中"]) {
    const { r, seats } = await stage({ blue: human("A"), red: human("B") }), [one, two] = ["1", "2"].map((x) => x.repeat(22)), early = await seats.phone(1), can = (...list) => list.map((ws) => seats.view(ws).poll.can); mock.timers.tick(10);
    const doubt = async () => { const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" }); };
    if (when === "試合中") await r.post("spectator", "start"); const ws = await r.socket("blue", undefined, `${one},apart`); mock.timers.tick(10); const same = await seats.phone(2, two), guest = await seats.phone(3);
    if (when === "試合前") await r.post("spectator", "start"); a.deepEqual(r.obj.room.crowd.seats, { blue: [one] }); r.restart(); seats.restart();
    await doubt(); a.deepEqual(can(early, same, guest), [true, false, false], when); for (const p of [early, same, guest]) await seats.pick(p, "doubt-1-1", "lie"); a.deepEqual([...seats.poll("doubt-1-1").picks.keys()], [1]);
    while (phaseOf(r) !== "bidding") await r.ring(); for (const bad of ["{", '{"type":"seat"}', '{"type":"seat","seat":"x"}']) await r.say(ws, bad); a.equal(ws.code, null); a.ok(r.obj.room.crowd.loose[one]);
    await r.say(ws, JSON.stringify({ type: "seat", seat: `${one},${two}` })); a.deepEqual(r.obj.room.crowd.loose, {}); a.ok(registered(r, "blue", one) && registered(r, "blue", two)); await doubt(); a.deepEqual(can(early, same, guest), [true, false, true], when);
  }
});

t("見破る: 質問の後に開いた手元が番号を残せていない時も、その後に入った人の答えは数えない。除外が1度も届かなくても、点は入らない", async () => {
  for (const broken of [false, true]) {
    const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), id = "doubt-1-1", early = await seats.phone(1); await r.post("spectator", "start"); const first = r.obj.room.game.turn;
    await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" }); if (broken) breakDesk(s, (m) => m === "exclude");
    mock.timers.tick(10); await r.socket(first, undefined, `${"1".repeat(22)},apart`); mock.timers.tick(10); const same = await seats.phone(2, "2".repeat(22)); a.equal(seats.view(same).poll.can, broken);
    const answer = r.obj.room.game.history[0].truth ? "true" : "lie"; for (const ws of [early, same]) await seats.pick(ws, id, answer); while (seats.poll(id).state !== "shown") await r.ring(); a.deepEqual([1, 2].map((n) => seats.obj.people.get(n).score), [1, 0], `${broken}`);
  }
});

t("見破る: 質問が始まった後に手元を開いた端末も、答えられなくなり、もう選んでいた答えは消える。1回届かなくても送り直す。休止しても続く", async () => {
  for (const lost of [0, 1]) {
    const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), key = "q".repeat(22), id = "doubt-1-1", me = await seats.phone(1, key), guest = await seats.phone(2); await r.post("spectator", "start");
    const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
    for (const ws of [me, guest]) await seats.pick(ws, id, "lie"); a.equal(seats.poll(id).picks.size, 2); r.restart();
    let left = lost; breakDesk(s, (m) => m === "exclude" && left-- > 0); await r.socket(first, undefined, key);
    a.deepEqual([...seats.poll(id).picks.keys()], [2]); a.deepEqual([seats.view(me).poll.can, seats.view(guest).poll.can], [false, true]);
    seats.restart(); await seats.pick(me, id, "true"); a.deepEqual([...seats.poll(id).picks.keys()], [2]);
  }
});

t("見破る: 除外が、送り直しも含めて1度も届かなくても、つなぎ直した時に送り直す。つなぎ直さなくても、出場者に点は入らない", async () => {
  for (const back of [true, false]) {
    const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), key = "q".repeat(22), id = "doubt-1-1", me = await seats.phone(1, key), guest = await seats.phone(2); await r.post("spectator", "start");
    const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
    let broken = true, calls = 0; breakDesk(s, (m) => m === "exclude" && !!++calls && broken); const sit = () => r.socket(first, undefined, key), hands = [deviceOf(first), key];
    await sit(); a.equal(calls, 4, "最初の1回と、送り直し3回"); a.deepEqual(r.obj.room.crowd.seats[first], hands, "端末の登録は済んでいる");
    const answer = r.obj.room.game.history[0].truth ? "true" : "lie"; for (const ws of [me, guest]) await seats.pick(ws, id, answer); a.equal(seats.poll(id).picks.size, 2); r.restart(); broken = false;
    if (back) {
      await sit(); a.equal(calls, 5); a.deepEqual([...seats.poll(id).picks.keys()], [2]); await seats.pick(me, id, answer); a.equal(seats.poll(id).picks.size, 1); a.equal(seats.view(me).poll.can, false);
      r.restart(); await sit(); a.equal(calls, 5, "届いた後は、つなぎ直しても送らない"); a.deepEqual(r.obj.room.crowd.seats[first], hands);
    }
    while (seats.poll(id).state !== "shown") await r.ring(); a.deepEqual([1, 2].map((n) => seats.obj.people.get(n).score), [0, 1], `つなぎ直し: ${back}`);
  }
});

t("見破る: 質問が観客席に届く前に、手元の番号が届いた時も、その端末は答えられない", async () => {
  const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }), key = "q".repeat(22), me = await seats.phone(1, key); await seats.phone(2); await r.post("spectator", "start");
  const first = r.obj.room.game.turn, real = s.env.CROWD_ROOM; await r.move(first, { action: "bid", count: 2, face: 3 });
  let open; const gate = new Promise((ok) => { open = ok; }); s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "ask") await gate; return real.getByName(name)[m](...x); } }) };
  const moved = r.move(L.other(first), { action: "doubt" }); while (!r.obj.asking) await new Promise((ok) => setImmediate(ok));
  await r.socket(first, undefined, key); open(); await moved; a.equal(r.obj.asking, null); a.equal(seats.view(me).poll.can, false); await seats.pick(me, "doubt-1-1", "lie"); a.equal(seats.poll("doubt-1-1").picks.size, 0);
});

t("見破る: 見ている人がいなくても、質問を片付けられなければ、締め切るまで答えを伏せる。答えが出た後に来た人は答えられない", async () => {
  const { s, r, seats } = await stage({ blue: human("A"), red: human("B") }); await r.post("spectator", "start"); let left = 1; breakDesk(s, (m) => m === "clear" && left-- > 0);
  const first = r.obj.room.game.turn, foe = L.other(first); await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(foe, { action: "doubt" });
  a.equal(left, 0); a.equal(seats.poll("doubt-1-1").on, true); a.equal(r.obj.room.game.history[0].asked, true); for (const side of [first, foe]) { const v = await r.state(side); a.deepEqual([v.hold, v.game.history[0].truth], [true, null]); }
  await r.ring(); a.equal((await r.state(foe)).hold, undefined); a.equal(seats.poll("doubt-1-1").state, "flipped"); const late = await seats.phone(1); await seats.pick(late, "doubt-1-1", "lie"); a.equal(seats.poll("doubt-1-1").picks.size, 0);
  while (phaseOf(r) !== "bidding") await r.ring(); a.equal(seats.poll("doubt-1-1").on, false);
  // 片付けられた時は、待たずに開ける。その時には、もう答えられない
  const ok = await stage({ blue: human("A"), red: human("B") }); await ok.r.post("spectator", "start"); const turn = ok.r.obj.room.game.turn; await ok.r.move(turn, { action: "bid", count: 2, face: 3 }); await ok.r.move(L.other(turn), { action: "doubt" });
  a.equal(ok.r.obj.room.game.history[0].asked, undefined); a.equal(ok.seats.poll("doubt-1-1").on, false); await ok.seats.pick(await ok.seats.phone(1), "doubt-1-1", "lie"); a.equal(ok.seats.poll("doubt-1-1").picks.size, 0);
});

t("勝者予想: 質問は届いたのに返事だけが失われても、始まる時に締め切り、それまでの予想を数える。締め切りも届かなければ送り直す", async () => {
  for (const lost of [0, 1]) {
    const s = makeServer(), desk = addCrowd(s), real = s.env.CROWD_ROOM; let left = lost;
    s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "close" && left-- > 0) throw new Error("x"); const out = await real.getByName(name)[m](...x); if (m === "ask" && x[0].stay) throw new Error("返事だけが失われた"); return out; } }) };
    const r = await makeRoom(s, { ...BOTS, tricks: only() }), seats = desk.of(r.roomId), phone = await seats.phone(1); a.equal(seats.poll("win-1").state, "open"); await seats.pick(phone, "win-1", "blue"); r.restart();
    await r.post("spectator", "start"); if (lost) { a.equal(seats.poll("win-1").state, "open"); await r.ring(); }
    a.equal(seats.poll("win-1").state, "closed"); await seats.pick(phone, "win-1", "red"); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red], [1, 0]);
    await finish(r); a.deepEqual([seats.poll("win-1").state, seats.poll("win-1").answer], ["shown", r.obj.room.game.winner]); idle(r);
  }
});

t("勝者予想: 質問の返事と、締め切りが1度も届かなくても、正解を出す時に締め切る。始まった後の票は数えず、試合の後は投票できない", async () => {
  const s = makeServer(), desk = addCrowd(s), real = s.env.CROWD_ROOM; let broken = true, closes = 0;
  s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => async (...x) => { if (m === "close" && broken) { closes++; throw new Error("x"); } const out = await real.getByName(name)[m](...x); if (m === "ask" && broken) throw new Error("返事だけが失われた"); return out; } }) };
  const r = await makeRoom(s, { ...BOTS, tricks: only() }), seats = desk.of(r.roomId), [one, two] = [await seats.phone(1), await seats.phone(2)]; await seats.pick(one, "win-1", "blue");
  await r.post("spectator", "start"); while (r.obj.room.cues?.length) await r.ring(); a.deepEqual([closes, r.obj.room.crowd.vote.unsure, seats.poll("win-1").state], [4, true, "open"]);
  broken = false; for (const ws of [one, two]) await seats.pick(ws, "win-1", "red"); a.equal(seats.poll("win-1").picks.size, 2, "締め切りが届くまでは、観客席は受け付けている"); r.restart(); seats.restart();
  await finish(r); a.deepEqual([seats.poll("win-1").state, seats.poll("win-1").answer], ["shown", r.obj.room.game.winner]); for (const ws of [one, two]) await seats.pick(ws, "win-1", "red"); a.deepEqual([...seats.poll("win-1").picks], [[1, "blue"]]);
  r.restart(); const { votes } = await r.state("spectator"); a.deepEqual([votes.blue, votes.red, votes.total], [1, 0, 1]); a.equal(r.obj.room.crowd.vote.unsure, undefined); idle(r);
});

t("勝者予想: 質問が本当に届いていなかった時も、試合は最後まで進む。正解の合図は、ほかの合図を待たせず、送り直しの後であきらめる。設定を変えると聞き直す", async () => {
  const s = makeServer(), desk = addCrowd(s); let broken = true; breakDesk(s, (m) => m === "ask" && broken); const r = await makeRoom(s, { ...BOTS, tricks: only() }), seats = desk.of(r.roomId); a.equal(seats.poll("win-1"), undefined);
  await r.post("spectator", "start"); while (phaseOf(r) !== "match_over") await r.ring(); a.deepEqual(r.obj.room.cues.map((x) => x.do), ["end", "show"]);
  await finish(r); idle(r); a.equal(desk.calls.filter((m) => m === "show").length, 4, "最初の1回と、送り直し3回"); a.equal((await r.state("spectator")).votes.total, 0);
  await r.post("spectator", "rematch", { edit: true }); a.equal(seats.poll("win-2"), undefined); broken = false; await r.post("spectator", "config", { blue: { name: "C" } }); a.equal(seats.poll("win-2").state, "open"); a.equal(r.obj.room.crowd.vote.unsure, undefined);
});

t("勝者予想: 観客席で聞き、始まる時に締め切る。終わると当たりが分かり、次の試合も聞き直せる", async () => {
  const { r, seats } = await stage({ tricks: only("crowd") }), phones = [await seats.phone(1), await seats.phone(2), await seats.phone(3)];
  a.deepEqual([seats.poll("win-1").slot, seats.poll("win-1").secret, seats.poll("win-1").options.map((x) => x.label)], ["stay", false, ["A", "B"]]);
  a.equal((await r.post("audience", "vote", { voter: "v".repeat(22), side: "blue", match: 1 })).body.error.code, "vote_closed");
  await r.post("spectator", "config", { red: { name: "新しい名" } }); a.equal(seats.poll("win-1").options[1].label, "新しい名");
  for (const [i, ws] of phones.entries()) await seats.pick(ws, "win-1", i ? "blue" : "red");
  await r.post("spectator", "start");
  a.deepEqual((await r.state("spectator")).votes, { open: false, blue: 2, red: 1, total: 3, right: null });
  await finish(r);
  const winner = r.obj.room.game.winner;
  a.deepEqual([seats.poll("win-1").state, seats.poll("win-1").answer], ["shown", winner]); a.equal((await r.state("spectator")).votes.right, winner === "blue" ? 2 : 1); idle(r);
  await r.post("spectator", "rematch", { edit: true }); a.equal(seats.poll("win-2").state, "open"); a.equal((await r.state("spectator")).votes.total, 0);
  await r.post("spectator", "start"); await finish(r); await r.post("spectator", "rematch", {}); a.equal((await r.state("spectator")).votes.total, 0); a.equal(seats.poll("win-2").on, false);
});

t("勝者予想と見破る: 合図が残っているうちに次の試合を始めても、先に送ってから進む", async () => {
  const { r, seats } = await stage(), phone = await seats.phone(1);
  await seats.pick(phone, "win-1", "blue"); await r.post("spectator", "start");
  while (phaseOf(r) !== "match_over") await r.ring();
  a.ok(r.obj.room.cues.length); const winner = r.obj.room.game.winner, h = r.obj.room.game.history.at(-1); await seats.pick(phone, `doubt-1-${h.round}`, h.truth ? "true" : "lie"); a.equal(seats.poll(`doubt-1-${h.round}`).picks.size, 1);
  const { score } = seats.obj.people.get(1); mock.timers.tick(20_000);
  await r.post("spectator", "rematch", {});
  a.deepEqual([r.obj.room.matchNo, r.obj.room.cues?.length ?? 0, r.obj.room.best], [2, 0, null]);
  a.equal(seats.obj.people.get(1).score, score + 1); a.ok(winner);
  await finish(r); idle(r);
});

t("崖っぷち: あと1敗の側だけを渡し、開けている間は、そのラウンドの前の形のまま", () => {
  const room = (g, on = true) => ({ id: "r", ready: {}, matchNo: 1, rev: 1, game: g, config: { mode: g.opt.mode, tricks: { edge: on }, sides: { blue: program("A"), red: program("B") } } });
  const edge = (g, role = "spectator") => buildClientView(room(g), role).edge;
  const g = L.newMatch({ starter: "blue", target: 3 }).state; g.dice = { blue: [1, 1, 1], red: [1, 1, 1] };
  a.deepEqual(edge(g), []); g.score = { blue: 2, red: 1 }; a.deepEqual(edge(g), ["red"]); a.deepEqual(edge(g, "blue"), ["red"]);
  const over = L.play(L.play(g, "blue", { action: "bid", count: 6, face: 6 }).state, "red", { action: "doubt" }).state;
  a.equal(over.score.red, 2); a.deepEqual(edge(over), ["red"], "結果が出る前に変身しない"); a.deepEqual(edge(L.nextRound(over).state), ["blue", "red"]);
  const d = L.newMatch({ starter: "blue", mode: "dice" }).state; d.count = { blue: 1, red: 2 }; d.dice = { blue: [1], red: [1, 1] }; a.deepEqual(edge(d), ["blue"]);
  a.ok(!("edge" in buildClientView(room(g, false), "spectator")));
});

t("影が笑う: 人が入る試合では、オンでも働かない", async () => {
  for (const [sides, works] of [[BOTS, true], [{ blue: ai("A"), red: program("B") }, true], [{ blue: human("A"), red: program("B") }, false], [{ blue: program("A"), red: human("B") }, false]]) {
    const { r } = await stage({ ...sides, tricks: only("shadow") }, { crowd: false });
    await r.post("spectator", "start");
    for (const role of ["spectator", "blue", "red"]) a.equal("shadow" in (await r.state(role)), works && role === "spectator");
  }
});

t("代打ちの手の本音は、決まった文", async () => {
  const { r } = await stage({ blue: human("A"), red: human("B") }, { crowd: false });
  await r.post("spectator", "start"); const { rev } = await r.state("spectator");
  a.equal((await r.post("spectator", "standin", { rev })).body.game.bids[0].think, STAND_IN_THINK);
  const other = await stage({ blue: ai("A"), red: ai("B") }, { crowd: false }); await other.r.post("spectator", "start"); await other.r.ring();
  a.equal(other.r.obj.room.game.bids[0].think, STAND_IN_THINK);
});

t("運命のサイコロ: 並んだ最後のラウンドだけ入り、宣言の上限・確率・判定に数える。目は開けるまで出ない", async () => {
  const { r } = await stage({ tricks: only("cups", "fate") }, { crowd: false });
  await r.post("spectator", "start");
  const set = (blue, red) => { r.obj.room.game.score = { blue, red }; };
  await toDoubt(r); set(2, 1); await r.ring(); a.ok(!r.obj.room.game.fate, "並んでいない時は入らない"); a.ok(!("fate" in (await r.state("spectator")).game));
  set(0, 0); await toDoubt(r); set(2, 2); await r.ring();
  const g = r.obj.room.game; a.ok(g.fate >= 1 && g.fate <= 6); a.equal(L.total(g), 7);
  for (const role of ["spectator", "blue", "red"]) { const v = await r.state(role); a.deepEqual([v.game.total, v.game.fate], [7, { value: null }], role); a.ok(v.game.bids.every((b) => !("actual" in b))); }
  r.restart();
  const h = await toDoubt(r), bid = h.bids.at(-1); a.equal(h.fate, g.fate);
  a.equal(h.actual, [...h.dice.blue, ...h.dice.red, h.fate].filter((d) => d === bid.face).length);
  const v = await r.state("blue"); a.deepEqual(v.game.fate, { value: h.fate }); a.deepEqual(v.game.history.at(-1).dice.fate, [h.fate]); a.equal(v.game.history.at(-1).fate, h.fate);
  a.equal(phaseOf(r), "match_over"); idle(r);
  const s = L.newMatch({ target: 3 }).state; s.fate = 2; s.phase = "round_over"; s.history = [{ winner: "blue" }]; a.ok(!("fate" in L.nextRound(s).state), "次のラウンドに持ち越さない");
});
