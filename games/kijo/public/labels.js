// 観戦の画面の、名札と声援の吹き出しの置き場所。観客が多くても、残り時間・倒した表・ほかの名札と重ねない。四角は [左, 上, 幅, 高さ]
export const MOST = 3; // 吹き出しを同時に出す数

export const hits = (a, b, gap = 2) => a[0] < b[0] + b[2] + gap && b[0] < a[0] + a[2] + gap && a[1] < b[1] + b[3] + gap && b[1] < a[1] + a[3] + gap;

// 兵士の番号と体力を、上の点数の帯（brim = その下の端）に重ねない。head = 印のいちばん上、foot = 兵士の足。下げる長さを返す。兵士が丸ごと帯の裏にいる時は null（出さない）
export const below = (head, foot, brim) => (foot <= brim ? null : Math.max(0, brim + 4 - head));

// 対戦する人の画面で、敵の印をどう描くか。aim = いま押せば狙える、hit = 引っぱっている先から撃てる、out = 撃てない、null = ふつう。
// 引っぱっている間は、行き先から撃てるかだけを見せる。lost は、狙っている敵に隠れられた時
export function markOf(id, { aim, guide, lost }) {
  if (guide?.kind === "move" && guide.to) return guide.hits.has(id) ? "hit" : "out";
  return aim?.can.includes(id) && (!aim.foe || lost) ? "aim" : null;
}

// 名札の場所。ほかの名札と重なる時は、2つ分まで上へずらす。blocks（画面の表示）に掛かる時と、空かない時は null（出さない）
export function liftTag([x, y, w, h], blocks, taken) {
  for (const up of [0, 1, 2]) { const at = [x, y - up * (h + 3), w, h]; if (blocks.some((b) => hits(at, b))) return null; if (!taken.some((b) => hits(at, b))) return at; }
  return null;
}

// 出す吹き出しを選ぶ。出すか見送るかは、届いた時に1回だけ決める（u.call.on）。毎回決め直すと、兵士が動くたびに点いたり消えたりする
export function chooseCalls(calls, blocks, tags) {
  const clear = (c) => !blocks.some((b) => hits(c.rect, b)), out = calls.filter((c) => c.u.call.on); let left = MOST - out.length;
  for (const c of calls) {
    if (c.u.call.on !== undefined) continue;
    c.u.call.on = left > 0 && clear(c) && ![...tags, ...out.map((x) => x.rect)].some((b) => hits(c.rect, b));
    if (c.u.call.on) { out.push(c); left--; }
  }
  return out.filter(clear);
}
