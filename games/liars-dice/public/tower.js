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

// そのラウンドで振ったサイコロの合計。公開中の g.total は、負けた側の1個がもう減っていることがある。それを使うと、ダウトの後に揺れが変わってしまう
export const sizeOf = (g, round) => (round?.dice ? Object.values(round.dice).flat().length : g.total);

export const FLOORS = 6; // 画面に出す段の数。これを超えたら、下の段から隠す（段数は文字で出す）
// いちばん上の宣言の無理の大きさ → 揺れの角度（度）と、文字で出す揺れの大きさ（動きを減らす設定の人にも分かるように）
export const swayOf = (strain) => Math.round((0.4 + strain * 4.6) * 10) / 10;
export const shakeOf = (strain) => (strain < 0.5 ? "小" : strain < 0.9 ? "中" : "大");

// 塔が倒れる向き。ウソだった時だけ、ついた人の方へ崩れる。本当なら崩れない（null）。判定を見せる時まで使わないこと
export const fallOf = (round) => (round.truth ? null : round.bids.at(-1).by);
