// ライアーズダイスの進行と判定。画面にも AI にも依存しない。
// 状態は JSON にそのまま保存できる。変化はすべて events（下の一覧）で返すので、見た目は後から差し替えられる。
//   match_start {starter} / round_start {round, starter, dice}
//   bid {by, count, face, say, think, truth, actual}      truth・actual は観客用（相手には渡さない）
//   challenge {by, say, think}
//   reveal {bid, by, challenger, actual, truth}           truth: true=本当 / false=ウソ
//   die_lost {who, left}（mode:"dice" の時だけ）
//   round_end {winner, loser, score} / match_end {winner, score}
(function (root) {
  "use strict";
  const SIDES = ["blue", "red"];
  const other = (s) => (s === "blue" ? "red" : "blue");
  const FACES = 6;

  class RuleError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  // mode "rounds": 各自 dice 個のまま、target 本先取。 mode "dice": 負けるたびに 1 個減り、0 個になったら負け。
  function newMatch(opt = {}, rng = Math.random) {
    const o = { dice: 3, target: 2, mode: "rounds", ...opt };
    const starter = o.starter || (rng() < 0.5 ? "blue" : "red");
    const s = {
      opt: { dice: o.dice, target: o.target, mode: o.mode }, phase: "bidding", round: 0, starter, turn: starter,
      score: { blue: 0, red: 0 }, count: { blue: o.dice, red: o.dice },
      dice: { blue: [], red: [] }, bids: [], history: [], winner: null,
    };
    const events = [{ type: "match_start", starter }, deal(s, starter, rng)];
    return { state: s, events };
  }

  function deal(s, starter, rng) {
    s.round += 1; s.phase = "bidding"; s.starter = starter; s.turn = starter; s.bids = [];
    for (const p of SIDES) s.dice[p] = Array.from({ length: s.count[p] }, () => 1 + Math.floor(rng() * FACES)).sort((a, b) => a - b);
    return { type: "round_start", round: s.round, starter, dice: { blue: [...s.dice.blue], red: [...s.dice.red] } };
  }

  const total = (s) => s.count.blue + s.count.red;
  const lastBid = (s) => s.bids[s.bids.length - 1] || null;
  const countFace = (s, face) => [...s.dice.blue, ...s.dice.red].filter((d) => d === face).length;

  // 個数を増やすか、同じ個数のまま大きい目にする
  const higher = (a, b) => !b || a.count > b.count || (a.count === b.count && a.face > b.face);

  // この目で言える最小の個数。言えなければ null
  function minCount(s, face) {
    const b = lastBid(s);
    const n = !b ? 1 : face > b.face ? b.count : b.count + 1;
    return n <= total(s) ? n : null;
  }

  function legalBids(s) {
    const out = [];
    for (let c = 1; c <= total(s); c++) for (let f = 1; f <= FACES; f++) if (higher({ count: c, face: f }, lastBid(s))) out.push({ count: c, face: f });
    return out;
  }

  function check(s, side, m) {
    if (s.phase !== "bidding") throw new RuleError("not_bidding", "いまは宣言できません");
    if (side !== s.turn) throw new RuleError("not_your_turn", "相手の番です");
    if (m.action === "doubt") {
      if (!lastBid(s)) throw new RuleError("nothing_to_doubt", "まだ宣言がないので、ダウトは言えません");
      return;
    }
    if (m.action !== "bid") throw new RuleError("unknown_action", "宣言かダウトのどちらかを選んでください");
    if (!Number.isInteger(m.face) || m.face < 1 || m.face > FACES) throw new RuleError("bad_face", "目は1から6です");
    if (!Number.isInteger(m.count) || m.count < 1 || m.count > total(s)) throw new RuleError("bad_count", `個数は1から${total(s)}です`);
    if (!higher(m, lastBid(s))) { const b = lastBid(s); throw new RuleError("not_higher", `「${b.face}が${b.count}個以上」より上げてください（個数を増やすか、同じ個数で大きい目）`); }
  }

  // move = {action:"bid"|"doubt", count, face, say, think}。違反なら RuleError を投げ、状態は変わらない
  function play(state, side, move) {
    check(state, side, move);
    const s = JSON.parse(JSON.stringify(state)), ev = [];
    const say = String(move.say || ""), think = String(move.think || "");
    if (move.action === "bid") {
      const actual = countFace(s, move.face);
      const b = { by: side, count: move.count, face: move.face, say, think, truth: actual >= move.count, actual };
      s.bids.push(b); s.turn = other(side); ev.push({ type: "bid", ...b });
      return { state: s, events: ev };
    }
    const bid = lastBid(s), actual = countFace(s, bid.face), truth = actual >= bid.count;
    const winner = truth ? bid.by : side, loser = other(winner);
    ev.push({ type: "challenge", by: side, say, think });
    ev.push({ type: "reveal", bid: { count: bid.count, face: bid.face }, by: bid.by, challenger: side, actual, truth });
    s.score[winner] += 1;
    s.history.push({ round: s.round, starter: s.starter, dice: JSON.parse(JSON.stringify(s.dice)), bids: s.bids, challenge: { by: side, say, think }, actual, truth, winner });
    if (s.opt.mode === "dice") { s.count[loser] -= 1; ev.push({ type: "die_lost", who: loser, left: s.count[loser] }); }
    ev.push({ type: "round_end", winner, loser, score: { ...s.score } });
    const over = s.opt.mode === "dice" ? s.count[loser] === 0 : s.score[winner] >= s.opt.target;
    if (over) { s.phase = "match_over"; s.winner = winner; ev.push({ type: "match_end", winner, score: { ...s.score } }); }
    else s.phase = "round_over";
    return { state: s, events: ev };
  }

  // 次のラウンドは、負けた側が先に宣言する
  function nextRound(state, rng = Math.random) {
    if (state.phase !== "round_over") throw new RuleError("not_round_over", "ラウンドが終わっていません");
    const s = JSON.parse(JSON.stringify(state));
    return { state: s, events: [deal(s, other(s.history[s.history.length - 1].winner), rng)] };
  }

  // 自分の出目だけを知っている時に「face が count 個以上」が本当である確率（相手の宣言は考えに入れない）
  function probability(own, unknown, count, face) {
    const need = count - own.filter((d) => d === face).length;
    if (need <= 0) return 1;
    if (need > unknown) return 0;
    let p = 0;
    for (let k = need; k <= unknown; k++) { let c = 1; for (let i = 0; i < k; i++) c = (c * (unknown - i)) / (i + 1); p += c * Math.pow(1 / 6, k) * Math.pow(5 / 6, unknown - k); }
    return p;
  }

  // 片方から見えるものだけを取り出す。相手の出目・本音・本当かどうかは入れない
  function viewFor(s, side) {
    const pub = (b) => ({ by: b.by === side ? "me" : "you", count: b.count, face: b.face, say: b.say });
    return {
      side, mode: s.opt.mode, target: s.opt.target, round: s.round, own: [...s.dice[side]], unknown: s.count[other(side)], total: total(s),
      score: { me: s.score[side], you: s.score[other(side)] }, bids: s.bids.map(pub), last: lastBid(s) ? pub(lastBid(s)) : null, legal: legalBids(s),
      past: s.history.map((h) => ({ round: h.round, mine: h.dice[side], yours: h.dice[other(side)], bids: h.bids.map(pub), doubtBy: h.challenge.by === side ? "me" : "you", truth: h.truth, won: h.winner === side })),
    };
  }

  const api = { SIDES, other, RuleError, newMatch, play, nextRound, check, minCount, legalBids, lastBid, probability, viewFor, total, countFace };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LiarsDice = api;
})(typeof self !== "undefined" ? self : this);
