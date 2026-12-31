// AI 同士の対戦を、別々の 2 人のエージェントに指させるための審判。片側には自分に見える文だけを渡す。
// node arena.js init DIR 10 / node arena.js blue DIR [返事.json] / node arena.js report DIR
const L = require("../engine.js"), P = require("../players.js"), fs = require("fs"), path = require("path");
const [cmd, dir, arg] = process.argv.slice(2), AG = { blue: P.PRESETS[0], red: P.PRESETS[1] };
const file = (i) => path.join(dir, `m${i}.json`), load = (i) => JSON.parse(fs.readFileSync(file(i))), save = (i, g) => { fs.writeFileSync(file(i) + ".tmp", JSON.stringify(g)); fs.renameSync(file(i) + ".tmp", file(i)); };
const all = () => fs.readdirSync(dir).filter((f) => /^m\d+\.json$/.test(f)).map((f) => +f.match(/\d+/)[0]).sort((a, b) => a - b);
if (cmd === "init") { fs.mkdirSync(dir, { recursive: true }); for (let i = 1; i <= +arg; i++) save(i, { m: L.newMatch({ starter: i % 2 ? "blue" : "red" }).state, note: "", fouls: [], subs: 0 }); }
else if (cmd === "report") {
  const r = { 試合: 0, 決着: 0, 番長の勝ち: 0, 先攻の勝ち: 0, 反則: 0, 代打: 0 }, mv = [], rd = []; let bids = 0, lies = 0, dt = 0, lens = [];
  for (const i of all()) { const g = load(i), h = g.m.history; r.試合++; if (g.m.winner) r.決着++; if (g.m.winner === "blue") r.番長の勝ち++; if (g.m.winner === h[0].starter) r.先攻の勝ち++; r.反則 += g.fouls.length; r.代打 += g.subs; mv.push(h.reduce((n, x) => n + x.bids.length + 1, 0)); rd.push(h.length); for (const x of h) { lens.push(x.bids.length + 1); if (!x.truth) dt++; for (const b of x.bids) { bids++; if (!b.truth) lies++; } } }
  console.log({ ...r, 手数: mv.join(","), ラウンド: rd.join(","), 宣言のうちウソ: `${lies}/${bids}`, 当たったダウト: `${dt}/${lens.length}`, ラウンドの手数: lens.join(",") });
  for (const i of all().slice(0, +arg || 0)) { const g = load(i); console.log(`\n== 試合${i} 優勝 ${AG[g.m.winner]?.name}`); for (const h of g.m.history) { console.log(`第${h.round}R 番長[${h.dice.blue}] 計算機[${h.dice.red}]`); for (const b of h.bids) console.log(`  ${AG[b.by].name} ${P.bidText(b)}(${b.truth ? "本当" : "ウソ"}) 「${b.say}」 本音:${b.think}`); console.log(`  ${AG[h.challenge.by].name} ダウト 「${h.challenge.say}」 本音:${h.challenge.think} → ${h.truth ? "本当" : "ウソ"}`); } }
} else {
  const side = cmd;
  if (arg) for (const [i, raw] of Object.entries(JSON.parse(fs.readFileSync(arg)))) {
    const g = load(i); let mv;
    try { mv = P.readMove(raw); L.check(g.m, side, mv); g.note = ""; } catch (e) { g.fouls.push(e.message); if (!g.note) { g.note = e.message; save(i, g); continue; } const b = L.legalBids(g.m)[0]; mv = b ? { action: "bid", ...b } : { action: "doubt" }; g.subs++; g.note = ""; }
    g.m = L.play(g.m, side, mv).state; if (g.m.phase === "round_over") g.m = L.nextRound(g.m).state; save(i, g);
  }
  (async () => { const t0 = Date.now(); for (;;) {
    const gs = all().map((i) => [i, load(i)]); if (gs.every(([, g]) => g.m.phase === "match_over")) return console.log("ALL DONE");
    const mine = gs.filter(([, g]) => g.m.phase === "bidding" && g.m.turn === side);
    if (mine.length) { const head = P.buildPrompt(L.viewFor(mine[0][1].m, side), AG[side]).split("# いまの状況")[0], tail = "# 返事" + P.buildPrompt(L.viewFor(mine[0][1].m, side), AG[side]).split("# 返事")[1]; console.log(head + tail + "\n"); for (const [i, g] of mine) console.log(`===== 試合 ${i} =====\n# いまの状況` + P.buildPrompt(L.viewFor(g.m, side), AG[side], g.note).split("# いまの状況")[1].split("「ひとこと」は相手の発言")[0]); return; }
    if (Date.now() - t0 > 100000) return console.log("WAIT"); await new Promise((r) => setTimeout(r, 500));
  } })();
}
