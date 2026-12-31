// 対戦の記録から、自分の機体がどう勝ったか・なぜ負けたかを、短い文にする。画面には触らない。
import { TICK } from "./engine.js";

const WAY = { gun: "射撃", melee: "格闘", missile: "ミサイル" }, LAST = 3 * TICK; // 倒れる前の何刻みを見るか
const top = (count) => Object.entries(count).sort((a, b) => b[1] - a[1])[0];

// rec: 対戦の記録、me: 自分の番号、names: 4機の名前、rules: 自分の作戦の文（行ごと）
export function howItWent(rec, me, names, rules) {
  const end = rec.events.find((e) => e.type === "out" && e.who === me), hits = rec.events.filter((e) => e.type === "hit"), out = [];
  if (!end) {
    const last = rec.events.filter((e) => e.type === "out" && e.by === me).at(-1), alone = rec.bots.filter((b) => b.alive).length === 1;
    if (!alone) return ["時間切れまで生き残りました。順位は、撃破した数、残りHP、与えたダメージの順で決まります。"];
    const blow = last && hits.filter((e) => e.by === me && e.to === last.who && e.t <= last.t).at(-1);
    return [blow ? `最後は${names[last.who]}を${WAY[blow.kind]}で倒しました。` : "ほかの3機が倒れ、最後まで残りました。"];
  }
  const at = (end.t / TICK).toFixed(1), taken = hits.filter((e) => e.to === me && e.t <= end.t), blow = taken.filter((e) => e.by === end.by).at(-1);
  out.push(end.by === null ? `${at}秒、円の外にいる間にHPがなくなりました。` : `${at}秒、${names[end.by]}の${WAY[blow?.kind] ?? "攻撃"}で倒れました。`);
  const near = new Set(taken.filter((e) => e.t > end.t - LAST).map((e) => e.by)); if (near.size > 1) out.push(`最後の3秒は、${near.size}機から同時に攻撃されていました。`);
  // 倒れる前の3秒に、いちばん長く動いていた行
  const count = {}; for (let k = Math.max(0, Math.floor((end.t - LAST) / 2)); k <= Math.floor(end.t / 2) && k < rec.frames.length; k++) { const row = rec.frames[k][me]?.[7]; if (row !== undefined) count[row] = (count[row] ?? 0) + 1; }
  const row = top(count); if (row) out.push(Number(row[0]) < 0 || !rules[row[0]] ? "その時は、どの行にも当てはまらず、標準の動きをしていました。" : `その時に動いていたのは、${Number(row[0]) + 1}行目「${rules[row[0]]}」です。`);
  return out;
}
