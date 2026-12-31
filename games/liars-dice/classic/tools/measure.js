// 練習プログラム同士の計測（AI の計測ではない）
const L = require("../engine.js"), P = require("../players.js");
for (const [name, opt] of [["2本先取", {}], ["減る方式", { mode: "dice" }]]) {
  const N = 20000, turns = []; let st = 0, rounds = 0, rs = 0, truth = 0;
  for (let i = 0; i < N; i++) {
    let { state: s } = L.newMatch(opt), first = s.starter, n = 0;
    while (s.phase !== "match_over") s.phase === "round_over" ? (s = L.nextRound(s).state) : (s = L.play(s, s.turn, P.programMove(s, s.turn)).state, n++);
    turns.push(n); rounds += s.history.length; if (s.winner === first) st++;
    for (const h of s.history) { if (h.winner === h.starter) rs++; if (h.truth) truth++; }
  }
  turns.sort((a, b) => a - b);
  console.log(name, { 決着: N + "/" + N, 平均手数: (turns.reduce((a, b) => a + b) / N).toFixed(1), 中央: turns[N / 2], p95: turns[(N * 0.95) | 0], 最大: turns.at(-1), 平均ラウンド: (rounds / N).toFixed(2), 試合の先攻勝率: (st / N).toFixed(3), ラウンドの先攻勝率: (rs / rounds).toFixed(3), ダウト時に本当: (truth / rounds).toFixed(3) });
}
