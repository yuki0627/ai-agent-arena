// ダウトの後に、カップを開ける順番と時刻（public/reveal.js）
import t from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import { programMove } from "../src/players.js";
import { openOrder, revealPlan } from "../public/reveal.js";
import { STAGE_MIN, STAGE_MS, talkMs } from "../public/presets.js";

// k 個開けた時点で、もう答えが決まっているか
const settled = (cups, k, need) => { const hits = cups.slice(0, k).filter((x) => x.hit).length; return hits >= need || hits + cups.length - k < need; };

t("開ける順番: 全部のカップを1回ずつ開け、key の1つ手前まで答えが決まらず、key で決まる。同じ出目なら同じ順番", () => {
  let late = 0, all = 0;
  for (let i = 0; i < 1500; i++) {
    let s = L.newMatch({ mode: i % 3 ? "rounds" : "dice", target: 3 }).state; while (s.phase !== "match_over") s = s.phase === "round_over" ? L.nextRound(s).state : L.play(s, s.turn, programMove(s, s.turn)).state;
    for (const r of s.history) {
      const bid = r.bids.at(-1), { cups, key } = openOrder(r.dice, bid), total = r.dice.blue.length + r.dice.red.length;
      a.equal(new Set(cups.map((x) => x.side + x.i)).size, total); a.ok(cups.every((x) => x.hit === (r.dice[x.side][x.i] === bid.face)));
      if (key) a.equal(settled(cups, key, bid.count), false); a.equal(settled(cups, key + 1, bid.count), true); a.deepEqual(openOrder(r.dice, bid), { cups, key });
      all++; if (key === total - 1) late++;
    }
  }
  a.ok(late / all > 0.55, `最後の1個まで決まらないラウンドが ${Math.round((late / all) * 100)}%`);
});

t("時刻: 仕掛けがなければ今までどおり。あれば、決まる1つの前でためを作り、全部開けてから数えて判定する", () => {
  const dice = { blue: [2, 5, 3], red: [5, 1, 5] }, bid = { count: 3, face: 5 }, say = "ウソだね";
  a.deepEqual(revealPlan({ dice, bid, say }), { cups: [], key: -1, at: STAGE_MS.map((ms) => ms + talkMs(say)), min: STAGE_MIN, next: 6600 + talkMs(say) });
  const p = revealPlan({ dice, bid, say, tricks: { cups: true } }), times = p.cups.map((x) => x.at - talkMs(say)); a.deepEqual(times, [2000, 2700, 3400, 4100, 4800, 6800]); a.equal(p.key, 5);
  a.ok(p.at.every((ms, i) => ms >= p.min[i] && (!i || ms > p.at[i - 1]))); a.ok(p.min[1] > p.cups.at(-1).at, "実況の声が早くても、最後のカップより先に数えない"); a.ok(p.next > p.at[2] + 1000);
  const early = revealPlan({ dice: { blue: [5, 5, 5], red: [5, 1, 5] }, bid: { count: 2, face: 5 }, say: "", tricks: { cups: true } }); a.equal(early.key, 2); a.equal(new Set(early.cups.slice(3).map((x) => x.at)).size, 1, "決まった後の残りは、まとめて開ける");
  a.ok(Math.max(...[1, 2, 3, 4, 5, 6].map((count) => revealPlan({ dice, bid: { count, face: 5 }, say: "", tricks: { cups: true } }).next)) <= 10_200);
});
