// 観戦の画面の、名札と声援の吹き出しの置き場所。観客が多くても、残り時間・倒した表・ほかの名札と重ねない。四角は [左, 上, 幅, 高さ]
export const MOST = 3; // 吹き出しを同時に出す数

export const hits = (a, b, gap = 2) => a[0] < b[0] + b[2] + gap && b[0] < a[0] + a[2] + gap && a[1] < b[1] + b[3] + gap && b[1] < a[1] + a[3] + gap;

// 兵士の番号と体力を、上の点数の帯（brim = その下の端）に重ねない。head = 印のいちばん上、foot = 兵士の足。下げる長さを返す。兵士が丸ごと帯の裏にいる時は null（出さない）
export const below = (head, foot, brim) => (foot <= brim ? null : Math.max(0, brim + 4 - head));

// 番号札が重ならないように、横へどれだけずらすか。tags は { x, y, r }（丸の中心と半径）。兵士から離れすぎないよう、ずらすのは半径の2倍まで
export function apart(tags) {
  const at = tags.map((t) => t.x);
  for (let k = 0; k < 12; k++) for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
    const a = tags[i], b = tags[j], need = (a.r + b.r) * 1.08, over = need - Math.abs(at[i] - at[j]);
    if (over <= 0 || Math.abs(a.y - b.y) >= need * 1.25) continue; // 1.25: 丸の上に、体力の目盛りがある
    const way = at[i] - at[j] || a.x - b.x || -1, push = (Math.sign(way) * over) / 2;
    at[i] += push; at[j] -= push;
    for (const n of [i, j]) at[n] = Math.max(tags[n].x - tags[n].r * 2, Math.min(tags[n].x + tags[n].r * 2, at[n]));
  }
  return at.map((x, i) => x - tags[i].x);
}

// 対戦する人の画面で、敵の印をどう描くか。aim = いま押せば狙える、hit = 引っぱっている先から撃てる、out = 撃てない、null = ふつう。
// 引っぱっている間は、行き先から撃てるかだけを見せる。lost は、狙っている敵に隠れられた時
export function markOf(id, { aim, guide, lost }) {
  if (guide?.kind === "move" && guide.to) return guide.hits.has(id) ? "hit" : "out";
  return aim?.can.includes(id) && (!aim.foe || lost) ? "aim" : null;
}

// 名札の場所。番号（mark = { x, y, r: 丸の中心と半径, top: 体力の目盛りの上 }）の上を先に選び、ほかの名札と重なる時は、2つ分まで上へずらす。
// 寄った絵では、番号が上の点数の帯のすぐ下に来て、上に置けない。その時は、番号の右・左・下の順に探す。返り値の spot は、選んだ場所（3〜5 が、右・左・下）
// blocks（画面の表示）と taken（ほかの名札）に掛からず、画面に収まる所だけ。右・左・下では、ほかの兵士の番号（marks）もよける。どこも空かない時は null（出さない）
// last: 前のコマの場所。行ったり来たりしないよう、横や下に置いたら、上が十分に空くまで、同じ所を先に試す
export function placeTag({ x, y, r, top }, w, h, { blocks = [], taken = [], marks = [], W = Infinity, last = 0 }) {
  if (x < 0 || x > W) return null;
  const left = Math.max(4, Math.min(W - w - 4, x - w / 2)), spots = [...[0, 1, 2].map((n) => [left, top - h - 5 - n * (h + 3), w, h]), [x + r + 6, y - h / 2, w, h], [x - r - 6 - w, y - h / 2, w, h], [left, y + r + 5, w, h]];
  const free = (at, spot) => at[0] >= 0 && at[0] + w <= W && !blocks.some((b) => hits(at, b, last > 2 && spot < 3 ? 14 : 2)) && ![...taken, ...(spot > 2 ? marks : [])].some((b) => hits(at, b));
  for (const spot of last > 2 ? [0, 1, 2, last, 3, 4, 5] : [0, 1, 2, 3, 4, 5]) if (free(spots[spot], spot)) return { at: spots[spot], spot };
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
