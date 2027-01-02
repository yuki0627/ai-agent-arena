// 観戦の画面で、カメラをどこへ寄せるか。戦闘の記録から、寄る場面を先に全部決める。画面には触らない。
import { TICK } from "./engine.js";

const LINK = 2.2 * TICK, REST = 2.5 * TICK, LEAD = 14, TAIL = 16; // 打撃の間がこれより空いたら別の場面／次に寄るまでに、必ず引いて見せる時間／前後の余白
const SEEN = 10, FELL = 24; // 写っていない機体が倒れる、これだけ前に引き終え、これだけ後まで引いたままにする
const FAR = 20; // 殴り合う機体どうしがこれより離れていたら、寄っても入らない

// 寄る場面の一覧 [{ from, to, who: [番号] }]。3回以上の打撃が続いた所だけ
export function brawls(rec) {
  const list = [];
  for (const e of rec.events) {
    if (e.type !== "swing") continue;
    const s = list.findLast((x) => e.t - x.last <= LINK && (x.who.has(e.by) || x.who.has(e.to)));
    if (s) { s.last = e.t; s.n++; s.who.add(e.by).add(e.to); } else list.push({ first: e.t, last: e.t, n: 1, who: new Set([e.by, e.to]) });
  }
  const out = [], falls = rec.events.filter((e) => e.type === "out");
  for (const s of list) {
    if (s.n < 3) continue;
    let from = Math.max(0, s.first - LEAD, (out.at(-1)?.to ?? -REST) + REST); const end = Math.min(rec.ticks, s.last + TAIL);
    // 寄っている間に、写っていない機体が倒れると、見えない所で撃破が起きる。その前に引き、倒れ終わるまで寄らない
    for (const e of falls.filter((x) => !s.who.has(x.who))) { if (e.t < from - FELL || e.t > end + SEEN) continue; if (e.t - SEEN - from >= 2 * TICK) { out.push({ from, to: Math.min(end, e.t - SEEN), who: [...s.who] }); from = Math.max(e.t + FELL, e.t - SEEN + REST); } else from = Math.max(from, e.t + FELL); }
    if (end - from >= 2 * TICK) out.push({ from, to: end, who: [...s.who] });
  }
  return out;
}

const ease = (f) => f * f * (3 - 2 * f), EDGE = TICK * 0.9;
// いま、どの場面へどれだけ寄るか。{ who, k } の k は 0（引き）から1（寄り）。脱落した機体は、倒れるまで追う
export function closeUp(list, t) {
  const s = list.find((x) => t >= x.from && t <= x.to); if (!s) return null;
  return { who: s.who, k: ease(Math.min(1, (t - s.from) / EDGE, (s.to - t) / EDGE)) };
}
export const fits = (points) => points.length > 0 && Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)) < FAR * 1.4 && Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)) < FAR;

// 決まり手。最後の瞬間に相手を倒した一撃。時間切れや、円の外で終わった時は、ない
export const finisher = (rec) => rec.events.findLast((e) => e.type === "out" && e.t === rec.ticks && e.by !== null) ?? null;
export const FINISH_NAME = { gun: "射撃", melee: "格闘", missile: "ミサイル", super: "大技" };
// 決まり手だけは、3回続けた時の弾き飛ばしを別の名前で呼ぶ
export const finishName = (rec, e = finisher(rec)) => (!e ? null : e.kind !== "super" && rec.events.some((x) => x.type === "hit" && x.t === e.t && x.by === e.by && x.to === e.who && x.blow) ? "三連撃" : FINISH_NAME[e.kind]);
