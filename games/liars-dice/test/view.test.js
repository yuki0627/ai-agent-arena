// 秘密情報が外へ出ないことの確認。
import t from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import { PRESETS, programMove } from "../src/players.js";
import { buildClientView } from "../src/view.js";

const SECRET = { blue: "青だけの極秘作戦を最後まで貫く", red: "赤だけの極秘作戦を最後まで貫く" };
const makeRoom = (game, kinds = { blue: "ai", red: "ai" }) => ({
  id: "room", tokens: { spectator: "TOKEN-S", blue: "TOKEN-B", red: "TOKEN-R" }, ready: { blue: false, red: false }, matchNo: 1, rev: 3, aiCalls: 2, game,
  config: { mode: "rounds", sides: { blue: { name: "あお", kind: kinds.blue, strategy: SECRET.blue }, red: { name: "あか", kind: kinds.red, strategy: SECRET.red } } },
  stats: { startedAt: 1000, endedAt: null, moves: 1, rounds: 0, ai: { calls: 2, fallbacks: 0, turns: 2, totalMs: 300, minMs: 100, maxMs: 200, model: "m" } },
});
const game = (blue, red, turn = "blue") => { const { state } = L.newMatch({ starter: turn }); state.dice = { blue, red }; return state; };
const say = (side, count, face) => ({ action: "bid", count, face, say: `${side}の発言`, think: `${side}の本音` });
const keysOf = (x, out = new Set()) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (!Array.isArray(x)) out.add(k); keysOf(v, out); } return out; };

for (const me of L.SIDES) {
  const foe = L.other(me);
  t(`宣言中の ${me}: 相手の出目・本音・作戦と、truth/actual が届かない`, () => {
    let g = game([1, 2, 3], [4, 5, 6], foe);
    g = L.play(g, foe, say(foe, 1, 2)).state; g = L.play(g, me, say(me, 1, 3)).state; g = L.play(g, foe, say(foe, 1, 4)).state;
    const v = buildClientView(makeRoom(g, { blue: "human", red: "human" }), me), text = JSON.stringify(v);
    a.equal(v.phase, "bidding"); a.equal(v.game.dice[foe], null); a.deepEqual(v.game.dice[me], g.dice[me]); a.equal(v.game.count[foe], 3);
    a.ok(!text.includes(JSON.stringify(g.dice[foe]))); a.ok(!text.includes(`${foe}の本音`)); a.ok(!text.includes(SECRET[foe]));
    a.ok(text.includes(`${foe}の発言`)); a.ok(text.includes(`${me}の本音`)); a.ok(text.includes(SECRET[me]));
    const keys = keysOf(v); for (const k of ["truth", "actual", "tokens"]) a.ok(!keys.has(k), k);
    a.ok(!("think" in v.game.bids[0]) && !("strategy" in v.players[foe]) && !("intro" in v.players[foe]) && !("aiUsage" in v) && !("votes" in v));
  });
  t(`${me} への表示は、相手の出目・本音・作戦を何に変えても1文字も変わらない`, () => {
    const at = (foeDice, thought, plan) => {
      let g = game([1, 2, 3], [1, 2, 3], foe); g.dice[foe] = foeDice;
      g = L.play(g, foe, { ...say(foe, 2, 5), think: thought }).state;
      const r = makeRoom(g, { blue: "human", red: "human" }); r.config.sides[foe].strategy = plan; return JSON.stringify(buildClientView(r, me));
    };
    const base = at([1, 1, 1], "A", "作戦A");
    for (let x = 0; x < 216; x++) a.equal(at([x % 6, Math.floor(x / 6) % 6, Math.floor(x / 36)].map((d) => d + 1), "本音" + x, "作戦" + x), base);
  });
}
t("ダウトの後は出目と本当かどうかが全員に公開され、次のラウンドが始まると新しい出目はまた隠れる", () => {
  let g = game([1, 1, 1], [6, 6, 6]); g = L.play(g, "blue", say("blue", 3, 2)).state; g = L.play(g, "red", { action: "doubt", say: "ウソだ", think: "red の読み" }).state;
  for (const role of ["blue", "red", "spectator"]) {
    const v = buildClientView(makeRoom(g), role);
    a.equal(v.phase, "reveal"); a.equal(v.game.turn, null); a.deepEqual(v.game.dice, { blue: [1, 1, 1], red: [6, 6, 6] });
    a.equal(v.game.bids[0].truth, false); a.equal(v.game.history[0].challenge.say, "ウソだ");
  }
  const n = L.nextRound(g).state; n.dice = { blue: [2, 3, 4], red: [3, 4, 5] };
  const b = buildClientView(makeRoom(n), "blue"), r = buildClientView(makeRoom(n), "red");
  a.equal(b.game.dice.red, null); a.equal(r.game.dice.blue, null); a.ok(!JSON.stringify(b).includes("[3,4,5]") && !JSON.stringify(r).includes("[2,3,4]"));
  a.deepEqual(b.game.history[0].dice.red, [6, 6, 6]);
});
t("公開中・次のラウンド・試合終了・history のどこでも、相手の本音は届かない。自分のものと、観戦者には届く", () => {
  // どのラウンドも、両者が1回ずつ宣言してから、先に宣言した側がダウトする
  const thought = (side, round, act) => `【${side}の本音 ${round}-${act}】`, seen = new Set();
  const inspect = (g) => {
    const said = [...g.bids, ...g.history.flatMap((h) => [...h.bids, h.challenge])]; seen.add(g.phase);
    for (const role of ["spectator", ...L.SIDES]) {
      const v = buildClientView(makeRoom(g), role), text = JSON.stringify(v);
      for (const x of said) a.equal(text.includes(x.think), role === "spectator" || role === x.by, `${role} ${g.phase} ${x.think}`);
      for (const x of [...v.game.bids, ...v.game.history.flatMap((h) => [...h.bids, h.challenge])]) a.equal("think" in x, role === "spectator" || role === x.by);
    }
  };
  let g = game([1, 1, 1], [6, 6, 6]);
  while (g.phase !== "match_over") {
    if (g.phase === "round_over") { g = L.nextRound(g).state; g.dice = { blue: [1, 1, 1], red: [6, 6, 6] }; inspect(g); }
    const first = g.turn, foe = L.other(first), n = g.round;
    for (const [side, move] of [[first, { action: "bid", count: 1, face: 1 }], [foe, { action: "bid", count: 6, face: 6 }], [first, { action: "doubt" }]]) { g = L.play(g, side, { ...move, say: "ふふ", think: thought(side, n, move.action) }).state; inspect(g); }
  }
  a.deepEqual([...seen].sort(), ["bidding", "match_over", "round_over"]); a.deepEqual(new Set(g.history.map((h) => h.challenge.by)), new Set(L.SIDES));
});
t("観戦者: 両方の出目・本音・本当かどうかが見え、作戦とトークンと作り話用の手は届かない", () => {
  const room = makeRoom(L.play(game([1, 2, 3], [4, 5, 6]), "blue", say("blue", 2, 1)).state); room.covers = { at: "1-1", blue: [2, 2, 5], red: [3, 3, 3] };
  const v = buildClientView(room, "spectator"), text = JSON.stringify(v);
  a.deepEqual(v.game.dice, { blue: [1, 2, 3], red: [4, 5, 6] }); a.deepEqual([v.game.bids[0].truth, v.game.bids[0].actual, v.game.bids[0].think], [false, 1, "blueの本音"]);
  a.ok(!text.includes("極秘") && !text.includes("TOKEN-") && !text.includes("covers") && !text.includes("[2,2,5]") && !text.includes("[3,3,3]")); a.equal(v.stats.aiStats.avgLatencyMs, 150); a.deepEqual(v.aiUsage.used, 2);
});
t("作戦の中身: 本人以外のどの役割の表示も、作戦を何に変えても1文字も変わらない（冒頭も出さない）", () => {
  for (const g of [null, L.play(game([1, 2, 3], [4, 5, 6]), "blue", say("blue", 2, 1)).state]) for (const role of ["spectator", "audience", "red"]) {
    const at = (plan) => { const r = makeRoom(g); r.config.sides.blue.strategy = plan; return JSON.stringify(buildClientView(r, role)); };
    a.equal(at("短い作戦"), at("まったく別の、長い作戦。".repeat(20)), role);
  }
});
t("キャッチコピー: 本人が書いたもの、なければ見本のもの、どちらもなければ種別のもの。全員に見える", () => {
  const at = (side, role = "red") => { const r = makeRoom(null); Object.assign(r.config.sides.blue, side); return buildClientView(r, role).players.blue; };
  for (const role of ["spectator", "red", "blue", "audience"]) a.equal(at({ intro: "口だけ番長" }, role).catch, "口だけ番長");
  const [p] = PRESETS; a.equal(at({ name: p.name }).catch, p.catch); a.equal(at({ name: p.name, intro: "自作" }).catch, "自作");
  const own = at({ name: "自作の名前" }).catch; a.ok(own && own !== p.catch); a.notEqual(at({ name: p.name, kind: "human" }).catch, p.catch);
  a.equal(at({}, "spectator").intro, ""); a.equal(at({ intro: "x" }, "blue").intro, "x"); // 前からある部屋には intro がない。入力欄の値は本人とホストにだけ渡す
});
t("観客: 出目・ひとこと・本音は、いつの場面でも届かない。届くのは名前・勝ち数・予想と、対戦する2人がもう知っている宣言・判定だけ", () => {
  const at = (dice, bid, thought) => JSON.stringify(buildClientView(makeRoom(L.play(game(dice, [4, 5, 6]), "blue", { ...say("blue", ...bid), think: thought }).state), "audience", { votes: { blue: 2, red: 1 } }));
  a.equal(at([1, 2, 3], [2, 5], "A"), at([6, 6, 6], [2, 5], "B"));
  for (let i = 0; i < 40; i++) {
    let s = L.newMatch({ mode: i % 2 ? "dice" : "rounds" }).state;
    while (s.phase !== "match_over") {
      s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, programMove(s, s.turn)).state;
      const v = buildClientView(makeRoom(s), "audience", { votes: { blue: 2, red: 1 } }), keys = keysOf(v); for (const k of ["dice", "bids", "history", "think", "say", "strategy", "intro", "tokens", "game", "stats"]) a.ok(!keys.has(k), k);
      if (s.phase === "bidding") for (const k of ["truth", "actual"]) a.ok(!keys.has(k), k); a.equal(v.votes.open, false); a.equal(v.votes.right, s.phase === "match_over" ? { blue: 2, red: 1 }[s.winner] : null); a.equal(v.result.winner, s.winner);
    }
  }
});
t("予想の数: 観戦者と観客にだけ渡し、対戦する2人には渡さない", () => {
  const info = { votes: { blue: 3, red: 1 } }, room = makeRoom(null);
  for (const role of ["spectator", "audience"]) a.deepEqual(buildClientView(room, role, info).votes, { open: true, blue: 3, red: 1, total: 4, right: null });
  for (const role of L.SIDES) a.ok(!("votes" in buildClientView(room, role, info)));
});
t("試合前: 相手の作戦は届かない。知らない役割は断る", () => {
  const v = buildClientView(makeRoom(null), "blue"); a.equal(v.phase, "lobby"); a.equal(v.game, null); a.ok(!JSON.stringify(v).includes(SECRET.red));
  for (const x of ["", "host", undefined, "__proto__"]) a.throws(() => buildClientView(makeRoom(null), x));
});
t("300試合のどの瞬間でも、プレイヤーに相手の本音が出ず、宣言中は相手の出目・truth・actual も出ない", () => {
  for (let i = 0; i < 300; i++) {
    let s = L.newMatch({ mode: i % 2 ? "dice" : "rounds" }).state;
    while (s.phase !== "match_over") {
      s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, programMove(s, s.turn)).state;
      for (const me of L.SIDES) {
        const v = buildClientView(makeRoom(s, { blue: "human", red: "human" }), me);
        for (const x of [...v.game.bids, ...v.game.history.flatMap((h) => [...h.bids, h.challenge])]) a.equal("think" in x, x.by === me);
        if (s.phase !== "bidding") continue;
        a.equal(v.game.dice[L.other(me)], null);
        for (const b of v.game.bids) a.ok(!("truth" in b) && !("actual" in b) && (b.by === me || !("think" in b)));
        a.equal(!!v.options, s.turn === me);
      }
    }
  }
});
