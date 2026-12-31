// 近づいた機体が重なって1つの塊に見えないよう、描く位置だけを左右へ離す。戦いの計算には使わない。
//   list: [{ i, x, y }]（戦場での位置）、min: 左右に空けたい幅、count: 機体の数。返すのは、機体の番号ごとの x のずらす量
export function spreadBodies(list, min, count) {
  const at = [...list].sort((a, b) => a.x - b.x || a.i - b.i).map((p) => ({ ...p, to: p.x })), out = Array(count).fill(0);
  for (let pass = 0; pass < 6; pass++) for (let k = 1; k < at.length; k++) for (let j = 0; j < k; j++) {
    const short = min - (at[k].to - at[j].to); if (Math.abs(at[k].y - at[j].y) < min && short > 0) { at[k].to += short / 2; at[j].to -= short / 2; }
  }
  for (const p of at) out[p.i] = p.to - p.x;
  return out;
}
