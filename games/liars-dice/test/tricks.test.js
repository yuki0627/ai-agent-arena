// 仕掛け（みんなで見破る・崖っぷちの変身・影が笑う・運命のサイコロ）の、サーバーと共通の計算
import t, { mock, beforeEach, afterEach } from "node:test";
import a from "node:assert/strict";
import { addCrowd, ai, human, makeRoom, makeServer, program } from "./helpers.js";
import * as L from "../src/engine.js";
import { buildPrompt } from "../src/players.js";
import { buildClientView } from "../src/view.js";
import { currentLines } from "../src/lines.js";
import { openOrder, revealPlan, FATE_MS, VOTE_MS } from "../public/reveal.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks, startOf } from "../../../site/tricks.js";

const { KEEP_MS, TOUCH_MS, STAND_IN_THINK } = await import("../src/room.js");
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
  const hidden = await audience(r); a.deepEqual([hidden.story.doubt.truth, hidden.story.doubt.actual, hidden.story.doubt.winner, hidden.result.winner, hidden.result.score], [null, null, null, null, { blue: 0, red: 0 }]);
  const real = r.obj.room.game, others = [[[1, 1, 1], [1, 1, 1]], [[6, 6, 6], [6, 6, 6]], [[1, 2, 3], [4, 5, 6]]];
  for (const [blue, red] of others) for (const truth of [true, false]) {
    const g = structuredClone(real), x = g.history.at(-1), won = truth ? x.bids.at(-1).by : x.challenge.by;
    Object.assign(x, { dice: { blue, red }, truth, actual: truth ? 6 : 0, winner: won }); g.dice = x.dice; g.score = { blue: 0, red: 0, [won]: 1 };
    r.obj.room.game = g; a.deepEqual(await audience(r), hidden, "選んでいる間は、待ち時間からも答えが分からない");
  }
  r.obj.room.game = real;
  await seats.pick(phone, id, h.truth ? "true" : "lie"); a.equal(seats.view(phone).poll.counts, null);
  r.restart(); seats.restart();
  a.equal(r.ctx.alarmAt, at + plan.vote.flip); await r.ring(); a.equal(seats.poll(id).state, "flipped");
  const shown = await audience(r); a.equal(shown.story.doubt.truth, h.truth);
  a.equal(r.ctx.alarmAt, at + plan.at[2]); r.restart(); await r.ring(); a.equal(seats.poll(id).state, "shown"); a.equal(seats.obj.people.get(1).score, 1);
  await r.ring(); a.equal(Date.now(), at + plan.next); a.equal(phaseOf(r), "bidding"); a.equal(seats.poll(id).on, false);
});

t("見破る: 優勝が決まるダウトでも、観客が選んでいる間は、鍵のない画面に試合の決着を出さない", async () => {
  const { r, seats } = await stage(); await seats.phone(1); await r.post("spectator", "start");
  r.obj.room.game.score = { blue: 2, red: 2 };
  await toDoubt(r); a.equal(phaseOf(r), "match_over");
  const hidden = await audience(r); a.deepEqual([hidden.phase, hidden.result.winner, hidden.result.score], ["reveal", null, { blue: 2, red: 2 }]);
  await r.ring(); a.equal((await audience(r)).phase, "match_over");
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

t("見破る: 観客0人・観客席がエラー・返事がない・観客席がない時は、待たずに開ける", async () => {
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
    const h = r.obj.room.game.history[0]; a.ok(!h.asked, kind);
    const plan = revealPlan({ dice: h.dice, bid: h.bids.at(-1), say: h.challenge.say, tricks: startOf(TRICKS) }); a.ok(!plan.vote);
    a.ok(Math.abs(r.ctx.alarmAt - r.obj.room.openedAt - plan.next) < 50, `${kind} 待たない`);
    s.env.CROWD_ROOM = desk ? s.env.CROWD_ROOM : undefined;
    if (kind === "none") { await r.ring(); a.equal(phaseOf(r), "bidding"); }
  }
});

t("見破る: 出番の人は、ゲームが渡した鍵で入ると答えられない。鍵は本人の画面にだけ入る", async () => {
  const { r, seats } = await stage({ blue: human("A"), red: human("B") });
  await r.post("spectator", "start");
  const blue = (await r.state("blue")).crowd, red = (await r.state("red")).crowd, spectator = (await r.state("spectator")).crowd;
  a.match(blue.key, /^[\w-]{22}$/); a.notEqual(blue.key, red.key); a.deepEqual(Object.keys(spectator), ["screen"]); a.equal(spectator.screen, seats.obj.meta.screen);
  a.ok(!("crowd" in (await audience(r))) || (await audience(r)).crowd === true);
  const me = await seats.phone(1, blue.key), guest = await seats.phone(2);
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await r.move(L.other(first), { action: "doubt" });
  a.equal(seats.view(me).poll.can, false); a.equal(seats.view(guest).poll.can, true);
  await seats.pick(me, "doubt-1-1", "lie"); a.equal(seats.view(guest).poll.total, 0);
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
  a.ok(r.obj.room.cues.length); const winner = r.obj.room.game.winner;
  await r.post("spectator", "rematch", {});
  a.deepEqual([r.obj.room.matchNo, r.obj.room.cues?.length ?? 0, r.obj.room.best], [2, 0, null]);
  a.equal(seats.obj.people.get(1).score >= 0, true); a.ok(winner);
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
