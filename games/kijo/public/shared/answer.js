// 作戦の答え合わせ。作戦の命令が動いた後に、その軍が何人倒したかを数える。
// 命令のおかげで倒したとは言い切れないので、画面では「その後に倒した」とだけ書く。
export const SPAN = 6; // 命令が動いてから、何秒までの分を数えるか

// log は [{ do, at }]（動いた順。at は秒を丸めた値）、falls は倒れた記録。log と同じ並びで、倒した人数を返す。
// 手榴弾で倒した分は手榴弾の命令に、それ以外は手榴弾でない命令に付ける。1人は、直前の命令1つだけに付ける
export function countAfter(log, falls, side) {
  const out = log.map(() => 0);
  for (const f of falls) {
    if (f.own || f.by?.side !== side) continue;
    const i = log.findLastIndex((o) => (o.do === "frag") === (f.cause === "frag") && o.at <= f.t + 0.5 && f.t - o.at <= SPAN);
    if (i >= 0) out[i]++;
  }
  return out;
}

// その命令で倒したと分かるのは、手榴弾だけ（countAfter）。「守りに切り替える」などに人数を添えると、切り替えたおかげで倒したように読めるので、画面に出さない
export const earned = (act) => act.startsWith("手榴弾");
// 場面に添える文。数えていない時（勝ち抜きの部屋）は、何も言わない
export const after = (n) => (n === undefined ? "" : n ? `その後、${n}人倒した` : "その後、だれも倒れなかった");

const FINAL = { frag: "手榴弾", snipe: "狙い撃ち", shot: "一発" };
// 命令が動かなかった勝った側（人が動かした時など）の場面。最後に倒した所を、少し前から見せる。when は無い
function finalOf(winner, falls) {
  const f = falls.findLast((v) => !v.own && v.by?.side === winner); if (!f) return [];
  const at = Math.max(0, f.t - 2); return [{ side: winner, when: null, do: `${f.by.number}番の${FINAL[f.cause]}`, at, downs: falls.filter((v) => !v.own && v.by?.side === winner && v.t >= at && v.t <= f.t).length }];
}

// その場面の中で、最後に倒した時刻。だれも倒していなければ null。敵が自分たちの手榴弾で倒れた分は数えない
// 命令の場面（when がある）は、countAfter と同じ分け方で選ぶ。手榴弾が飛んでいる間の銃撃で倒した分を選ぶと、爆発の前に場面が終わる
export function fellAt({ side, when, do: act, at, downs }, falls = []) {
  return (downs && falls.filter((f) => !f.own && f.by?.side === side && (!when || (f.cause === "frag") === earned(act)) && f.t >= at - 0.6 && f.t <= at + SPAN + 0.6).slice(0, downs).at(-1)?.t) || null;
}

// 答え合わせで見せる場面。倒した人数の多い順に選び、起きた順に並べる。同じ命令は、いちばん多く倒した1回だけ。勝った側の場面を、必ず1つは入れる
// orders は { when, do, at: [], downs: [] } ／ ok(時刻, 場面): その場面を流せるか
export function scenesOf(sides, { limit = 4, winner = null, falls = [], ok = () => true } = {}) {
  const most = (a, b) => (b.downs ?? 0) - (a.downs ?? 0) || a.at - b.at, first = (a, b) => a.at - b.at;
  const all = Object.entries(sides).flatMap(([side, { orders = [] }]) => orders.flatMap((o) => o.at.map((at, i) => ({ side, when: o.when, do: o.do, at, downs: o.downs?.[i] })).filter((s) => ok(s.at, s)).sort(most).slice(0, 1))).sort(most);
  const hits = all.filter((s) => s.downs), picks = hits.length ? hits.slice(0, limit) : all.slice(0, 1); // 倒した場面があれば、それだけを見せる。無ければ、最初に動いた命令を1つ
  if (winner && !picks.some((s) => s.side === winner)) { const mine = all.filter((s) => s.side === winner), [own] = [...mine.filter((s) => s.downs), ...finalOf(winner, falls).filter((s) => ok(s.at, s)), ...mine]; if (own) picks.splice(limit - 1, 1, own); }
  return picks.sort(first);
}

// いちばん多く倒した命令。1人も倒していなければ null
export function bestOrder(sides) {
  const all = Object.entries(sides).flatMap(([side, { orders = [] }]) => orders.map((o) => ({ side, when: o.when, do: o.do, downs: (o.downs ?? []).reduce((a, b) => a + b, 0) })));
  const [best] = all.sort((a, b) => b.downs - a.downs);
  return best?.downs ? best : null;
}
