const t = require("node:test"), a = require("node:assert/strict");
const L = require("../engine.js"), P = require("../players.js");
const seq = (...x) => { let i = 0; return () => x[i++ % x.length]; };
const fix = (blue, red, turn = "blue", opt = {}) => { const { state } = L.newMatch({ starter: turn, ...opt }); state.dice = { blue, red }; state.count = { blue: blue.length, red: red.length }; return state; };
const bid = (count, face) => ({ action: "bid", count, face }), doubt = { action: "doubt" };
const code = (f, c) => a.throws(f, (e) => e instanceof L.RuleError && e.code === c);

t("上げ方: 個数を増やすか、同じ個数で大きい目だけ", () => {
  let s = L.play(fix([1, 2, 3], [4, 5, 6]), "blue", bid(2, 3)).state;
  for (const b of [bid(2, 3), bid(2, 2), bid(1, 6)]) code(() => L.play(s, "red", b), "not_higher");
  L.play(s, "red", bid(2, 4)); L.play(s, "red", bid(3, 1));
  a.equal(L.minCount(s, 4), 2); a.equal(L.minCount(s, 3), 3); a.equal(L.legalBids(s).length, 3 + 6 * 4);
});
t("範囲外・整数でない・知らない手は反則で、状態は変わらない", () => {
  const s = fix([1, 2, 3], [4, 5, 6]), before = JSON.stringify(s);
  code(() => L.play(s, "blue", bid(1, 7)), "bad_face"); code(() => L.play(s, "blue", bid(1, 0)), "bad_face"); code(() => L.play(s, "blue", bid(1, 2.5)), "bad_face");
  code(() => L.play(s, "blue", bid(7, 1)), "bad_count"); code(() => L.play(s, "blue", bid(0, 1)), "bad_count"); code(() => L.play(s, "blue", bid(NaN, 1)), "bad_count");
  code(() => L.play(s, "blue", { action: "pass" }), "unknown_action"); code(() => L.play(s, "red", bid(1, 1)), "not_your_turn"); code(() => L.play(s, "blue", doubt), "nothing_to_doubt");
  a.equal(JSON.stringify(s), before);
});
t("ダウト: ウソなら言った側が勝ち、ちょうど・多ければ宣言した側が勝ち", () => {
  for (const [n, truth, win] of [[1, true, "blue"], [2, true, "blue"], [3, false, "red"]]) {
    const r = L.play(L.play(fix([5, 5, 1], [2, 3, 6]), "blue", bid(n, 5)).state, "red", doubt);
    const rv = r.events.find((e) => e.type === "reveal");
    a.deepEqual([rv.truth, rv.actual, r.state.history[0].winner], [truth, 2, win]);
  }
});
t("相手の手札の目も数える・1 はワイルドではない", () => {
  let r = L.play(L.play(fix([5, 1, 1], [5, 1, 5]), "blue", bid(3, 5)).state, "red", doubt); a.equal(r.state.history[0].truth, true);
  r = L.play(L.play(fix([5, 1, 1], [5, 1, 5]), "blue", bid(4, 5)).state, "red", doubt); a.equal(r.state.history[0].truth, false);
});
t("いちばん上の宣言（6が6個）の次はダウトしかない", () => {
  const s = L.play(fix([1, 2, 3], [4, 5, 6]), "blue", bid(6, 6)).state;
  a.equal(L.legalBids(s).length, 0); a.equal(L.minCount(s, 6), null); code(() => L.play(s, "red", bid(6, 6)), "not_higher");
  a.equal(L.play(s, "red", doubt).state.phase, "round_over");
});
t("2本先取で終わり、負けた側が次の先攻", () => {
  let s = L.play(L.play(fix([1, 1, 1], [2, 2, 2]), "blue", bid(6, 6)).state, "red", doubt).state;
  a.equal(s.phase, "round_over"); code(() => L.play(s, "blue", bid(1, 1)), "not_bidding");
  s = L.nextRound(s, seq(0.1)).state; a.equal(s.turn, "blue"); a.equal(s.round, 2); a.equal(s.bids.length, 0);
  const r = L.play(L.play(s, "blue", bid(6, 6)).state, "red", doubt);
  a.equal(r.state.winner, "red"); a.equal(r.state.phase, "match_over"); a.deepEqual(r.events.at(-1), { type: "match_end", winner: "red", score: { blue: 0, red: 2 } });
  code(() => L.nextRound(r.state), "not_round_over"); code(() => L.play(r.state, "blue", bid(1, 1)), "not_bidding");
});
t("サイコロが減る方式: 0個で決着し、合計の個数も減る", () => {
  let s = fix([1, 1, 1], [2, 2, 2], "blue", { mode: "dice" }), ev;
  for (let i = 3; i > 0; i--) {
    ({ state: s, events: ev } = L.play(L.play(s, "blue", bid(L.total(s), 6)).state, "red", doubt));
    a.deepEqual(ev.find((e) => e.type === "die_lost"), { type: "die_lost", who: "blue", left: i - 1 });
    if (i > 1) { s = L.nextRound(s, seq(0.1, 0.3)).state; a.equal(s.dice.blue.length, i - 1); a.equal(L.total(s), 3 + i - 1); }
  }
  a.equal(s.winner, "red");
});
t("確率は総当たりと一致する", () => {
  for (const own of [[5, 5, 1], [2, 3, 4], [6, 6, 6]]) for (let f = 1; f <= 6; f++) for (let c = 1; c <= 6; c++) {
    let n = 0; for (let x = 0; x < 216; x++) { const d = [x % 6, Math.floor(x / 6) % 6, Math.floor(x / 36)].map((k) => k + 1); if ([...own, ...d].filter((k) => k === f).length >= c) n++; }
    a.ok(Math.abs(L.probability(own, 3, c, f) - n / 216) < 1e-9);
  }
});
t("Claude に渡す文に、相手の出目・本音・本当かどうかが入らない", () => {
  const s = fix([1, 1, 1], [6, 6, 4]); 
  const s2 = L.play(s, "blue", { ...bid(2, 1), think: "ヒミツの本音", say: "やあ" }).state;
  const p = P.buildPrompt(L.viewFor(s2, "red"), P.PRESETS[0]);
  a.ok(p.includes("[6,6,4]") && p.includes("やあ")); a.ok(!p.includes("1,1,1") && !p.includes("ヒミツ") && !p.includes("actual") && !p.includes("truth"));
  a.ok(!JSON.stringify(L.viewFor(s2, "red")).includes("1,1,1"));
});
t("Claude の反則: 1回目はやり直し、2回続けば最低の宣言に置き換える。通信の失敗は外へ伝える", async () => {
  const s = L.play(fix([1, 2, 3], [4, 5, 6]), "blue", bid(2, 3)).state, run = (...r) => P.claudeMove(s, "red", P.PRESETS[0], async () => { const x = r.shift(); if (x instanceof Error || x?.code) throw x; return x; });
  let r = await run({ action: "bid", count: 1, face: 1 }, { action: "bid", count: "3", face: 2, say: "x".repeat(99) });
  a.deepEqual([r.move.count, r.fouls.length, !!r.replaced, r.move.say.length], [3, 1, false, 50]);
  r = await run({ code: "invalid_json" }, [1]); a.deepEqual([r.move.count, r.move.face, r.replaced], [2, 4, true]); L.play(s, "red", r.move);
  await a.rejects(run({ code: "rate_limited" }), (e) => e.code === "rate_limited");
});
t("練習プログラム同士で、どの方式も必ず決着し、反則が出ない", () => {
  for (const opt of [{}, { mode: "dice" }]) for (let i = 0; i < 3000; i++) {
    let { state: s } = L.newMatch(opt), n = 0;
    while (s.phase !== "match_over") { s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, P.programMove(s, s.turn)).state; a.ok(++n < 300); }
    a.ok(s.winner);
  }
});
