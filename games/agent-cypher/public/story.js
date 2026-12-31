// 対戦の記録から、自分の機体がどう勝ったか・なぜ負けたかを、短い文にする。画面には触らない。
//   言うのは、記録にそのまま残っていることだけ（だれが、何で、いつ、どの行の時に）。推測はしない。
import { TICK } from "./engine.js";

// 見せ直す場面。負けたなら自分が倒れた時、勝ったなら最後の1機が倒れた時。時間切れまで残ったなら、ない
export const lastBlow = (rec, me) => { const outs = rec.events.filter((e) => e.type === "out"); return outs.find((e) => e.who === me) ?? outs.find((e) => e.t === rec.ticks && e.by === me) ?? null; };

const WAY ={ gun: "射撃", melee: "格闘", missile: "ミサイル" }, LAST = 3 * TICK; // 倒れる前の何刻みを見るか

// rec: 対戦の記録、me: 自分の番号、names: 4機の名前、rules: 自分の作戦の文（行ごと）
export function howItWent(rec, me, names, rules) {
  const outs = rec.events.filter((e) => e.type === "out"), end = outs.find((e) => e.who === me);
  if (!end) {
    if (rec.bots.filter((b) => b.alive).length > 1) return ["時間切れまで生き残りました。順位は、撃破した数、残りHP、与えたダメージの順で決まります。"];
    const last = outs.find((e) => e.t === rec.ticks && e.by === me); // 決着の瞬間に、自分が倒した相手
    return [last ? `最後は${names[last.who]}を${WAY[last.kind]}で倒しました。` : "ほかの3機が倒れ、最後まで残りました。"];
  }
  const at = (end.t / TICK).toFixed(1);
  const out = [end.by === null ? `${at}秒、円の外にいる間にHPがなくなりました。` : `${at}秒、${names[end.by]}の${WAY[end.kind]}で倒れました。`];
  const near = new Set(rec.events.filter((e) => e.type === "hit" && e.to === me && e.t <= end.t && e.t > end.t - LAST).map((e) => e.by));
  if (near.size > 1) out.push(`倒れる前の3秒間に、${near.size}機から攻撃を受けていました。`);
  out.push(rules[end.row] ? `倒れた時に動いていたのは、${end.row + 1}行目「${rules[end.row]}」です。` : "倒れた時は、どの行にも当てはまらず、標準の動きをしていました。");
  return out;
}
