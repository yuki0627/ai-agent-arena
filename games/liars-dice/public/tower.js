// 「ウソの塔」の形の計算。描くのは画面の側。
// 入れてよいのは、その場の全員に見えていること（宣言と、サイコロの合計の数）だけ。
// 揺れの大きさを出目から決めると、塔を見ればウソかどうかが分かってしまう。

// だれの出目も知らない人から見て、n 個のサイコロのうち count 個以上がその目になる確率
export function chanceOf(n, count) {
  let p = 0;
  for (let k = Math.max(0, count); k <= n; k++) { let c = 1; for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1); p += c * (1 / 6) ** k * (5 / 6) ** (n - k); }
  return p;
}

// 宣言1つに、ブロック1個。strain は無理の大きさ（0 = まずある、1 = まずない）。大きいほど大きく揺らす
export const towerOf = ({ bids, total }) => bids.map((b) => ({ by: b.by, count: b.count, face: b.face, strain: 1 - chanceOf(total, b.count) }));

// 塔が倒れる向き。ウソだった時だけ、ついた人の方へ崩れる。本当なら崩れない（null）。判定を見せる時まで使わないこと
export const fallOf = (round) => (round.truth ? null : round.bids.at(-1).by);
