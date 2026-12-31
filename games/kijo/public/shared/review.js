// 試合の記録（last）から、勝敗を分けたことを1文、次に試すことを1文で伝える。
// 逆転など、流れが変わった出来事を先に選び、無ければ数えた結果を言う。記録にある事実だけを使い、推測は書かない。
import { RULES, other } from "./rules.js";

const ALL = Object.values(RULES.items).reduce((a, b) => a + b, 0);

// 倒れ方の分け方。上にある物ほど先に当てはめ、数が同じ時も上を選ぶ
const WAYS = [
  ["own", (f) => f.own], ["frag", (f) => f.cause === "frag"], ["snipe", (f) => f.cause === "snipe"],
  ["moving", (f) => f.moving], ["flanked", (f) => f.flanked], ["open", (f) => !f.covered], ["covered", () => true],
];
const LOST = {
  own: "味方の手榴弾で倒れた", frag: "手榴弾で倒れた", snipe: "狙い撃ちで倒れた", moving: "走っている途中で撃たれた",
  flanked: "物の陰にいたのに、横から撃たれた", open: "物の陰に入らずに撃たれた", covered: "物の陰から撃ち合って倒れた",
};
const WON = {
  frag: (n) => `手榴弾で${n}倒した`, snipe: (n) => `狙い撃ちで${n}倒した`, moving: (n) => `走っている敵を${n}倒した`, flanked: (n) => `物の陰にいる敵を、横から${n}倒した`,
  open: (n) => `物の陰にいない敵を${n}倒した`, covered: (n) => `物の陰にいる敵を、撃ち合いで${n}倒した`, own: (n) => `敵が、敵の手榴弾で${n}倒れた`,
};
// 助けられた軍は、同じ兵士が2回倒れていることがある。その時は、5人の軍が「6人」と読めないように、人数でなく回数で言う
const twice = (last, falls) => falls.some((f) => f.side === last.rescue?.side && f.number === last.rescue.number && falls.some((g) => g !== f && g.side === f.side && g.number === f.number));
const timesOf = (last, falls, n) => `${n}${twice(last, falls) ? "回" : "人"}`;
const partOf = (last, falls, n) => (twice(last, falls) ? `倒れた${falls.length}回${n === falls.length ? "とも" : `のうち${n}回は`}` : `倒れた${falls.length}人${n === falls.length ? "とも" : `のうち${n}人が`}`);

// 次に試すこと。human は操作の言葉、ai は作戦文にそのまま書ける言葉。道具の名前が付いた物は、まだ使い切っていない時だけ勧める
const HUMAN = {
  own: [["", "手榴弾は、味方から離れた敵に投げる"]], frag: [["", "赤い輪が出たら、その兵士をすぐ外へ動かす"]], blast: [["", "兵士どうしの間をあけて、物の陰に置く"]],
  snipe: [["smoke", "敵との間に煙幕を投げて、狙いをさえぎる"], ["", "物の陰から物の陰へ、こまめに動かす"]],
  moving: [["smoke", "走る前に、敵との間へ煙幕を投げる"], ["", "近くの物の陰まで、短く区切って走る"]],
  flanked: [["wall", "横の空いている所に、土のうを積む"], ["", "横にも物がある場所へ動かす"]],
  open: [["", "物のすぐ後ろまで動かしてから、撃ち合う"]], covered: [["frag", "陰から動かない敵に、手榴弾を投げる"], ["", "同じ敵を、2人で別の向きから撃つ"]],
  time: [["", "残り30秒までに、人数の差を見て攻めに出る"]], tools: [["frag", "敵が2人かたまったら、手榴弾を投げる"], ["", "撃たれている兵士の前に、煙幕を投げる"]],
};
const AI = {
  own: [["", "敵がかたまったら手榴弾"]], frag: [["", "固まらずに広がる"]], blast: [["", "固まらずに広がる"]],
  snipe: [["smoke", "撃たれたら煙幕"], ["", "慎重に守る"]], moving: [["smoke", "撃たれたら煙幕"], ["", "慎重に守る"]],
  flanked: [["frag", "敵が近づいたら手榴弾"], ["", "みんなで離れずに動く"]], open: [["wall", "最初に土のうを積む"], ["", "物陰で守る"]],
  covered: [["frag", "敵が動かない時は手榴弾"], ["", "横から回り込む"]], time: [["", "残り30秒になったら攻める"]],
  tools: [["frag", "敵が近づいたら手榴弾"], ["smoke", "撃たれたら煙幕"], ["", "最初に土のうを積む"]],
};

function tipFor(key, kind, used) {
  const table = { human: HUMAN, ai: AI }[kind]; // 練習プログラムには、次に試すことが無い
  if (!table) return null;
  // 人には残っている道具を、AI には作戦で一度も使わなかった道具を勧める
  const [, words] = table[key].find(([tool]) => !tool || (kind === "ai" ? !used[tool] : used[tool] < RULES.items[tool]));
  return kind === "ai" ? `作戦に「${words}」と書いてみる` : words;
}

const count = (falls) => {
  const n = {};
  for (const f of falls) { const [way] = WAYS.find(([, is]) => is(f)); n[way] = (n[way] ?? 0) + 1; }
  return WAYS.map(([way]) => [way, n[way] ?? 0]).sort((a, b) => b[1] - a[1])[0];
};
const biggestBlast = (falls) => Math.max(0, ...falls.map((f) => falls.filter((g) => g.cause === "frag" && !g.own && f.cause === "frag" && !f.own && g.t === f.t && g.by?.number === f.by?.number).length));

/* ---------- 流れが変わった出来事 ---------- */
const NAME = { blue: "青", orange: "橙" }, BY = { frag: "手榴弾", snipe: "狙い撃ち", shot: "銃撃" };
const STREAK = 3; // 1人でこれだけ倒したら、その兵士の働きを言う

// 倒れた順の記録を、同時に起きた分ごとに分ける。1つの手榴弾で倒れた兵士は、敵も味方も1つにまとめる
export function groupsOf(falls) {
  const blastOf = (f) => (f.cause === "frag" ? f.blast ?? `${f.t} ${f.by?.side}${f.by?.number}` : null), out = []; // blast の無い、前に保存された記録は、時刻と投げた兵士で見分ける
  for (const f of falls) { const now = out.at(-1); if (now && blastOf(f) !== null && blastOf(now[0]) === blastOf(f)) now.push(f); else out.push([f]); }
  return out;
}

// 倒れた順に人数を追い、勝った側に流れが来た所を1つ選ぶ。{ text, key } の key は、次に試すことの選び方。当てはまる物が無ければ null
// rescue は、ピンセットの救助で戻った兵士 { t, side, number }。その時から、その軍を1人増やして数える
function turnOf({ falls, winner, rescue = null }) {
  if (!winner) return null;
  const loser = other(winner), left = { blue: RULES.soldiers, orange: RULES.soldiers }, blasts = [], kills = {};
  let lead = null, flip = null, ahead = null, first = null; // first: 最初に倒した側が、最後まで並ばれなかった時の、その1人目
  const back = () => {
    const was = left[winner] - left[loser], gap = was + (rescue.side === winner ? 1 : -1), e = { f: rescue, back: true };
    left[rescue.side]++; e.score = `${left[winner]}対${left[loser]}`;
    if (gap > 0 && lead === loser) flip = e;
    if (gap <= 0) first = null;
    ahead = gap <= 0 ? null : was <= 0 ? e : ahead;
    lead = gap > 0 ? winner : gap < 0 ? loser : lead; rescue = null;
  };
  for (const [at, group] of groupsOf(falls).entries()) {
    if (rescue && group[0].t > rescue.t) back();
    const tied = left.blue === left.orange;
    for (const { side, by, own } of group) {
      left[side]--;
      if (by && !own) { const k = by.side + by.number; kills[k] = { ...by, n: (kills[k]?.n ?? 0) + 1 }; }
    }
    // 流れが勝った側に来るのは、負けた側の兵士が倒れた時。人数には、同じ爆発で倒れた味方を入れない
    const down = group.filter((f) => f.side === loser), hit = down.filter((f) => !f.own), f = hit[0] ?? down[0];
    const gap = left[winner] - left[loser], now = gap > 0 ? winner : gap < 0 ? loser : lead, e = { f, n: hit.length, score: `${left[winner]}対${left[loser]}` };
    if (e.n > 1) blasts.push(e);
    if (now === winner && lead === loser) flip = e;
    first = gap <= 0 ? null : at ? first : e;
    ahead = gap <= 0 ? null : tied && at ? e : ahead; // 並んだ所から抜け出し、最後まで追いつかれなかった
    lead = now;
    if (!left[loser]) { if (flip === e) flip = null; if (ahead === e) ahead = null; } // 最後の1発は、決着であって、流れが変わった所ではない（detailsOf が言う）
  }
  if (rescue) back(); // だれかが戻った後、だれも倒れずに終わった
  const said = ({ f, n, back }, then) => {
    if (back) return { text: `${Math.round(f.t)}秒、${NAME[f.side]}${f.number}番がピンセットで戻り、${then}`, key: null };
    const how = f.own ? `${NAME[f.side]}${f.number}番が味方の手榴弾で倒れ、${NAME[winner]}が` : `${NAME[winner]}${f.by.number}番の${n > 1 ? `手榴弾1つで${n}人倒れ、` : `${BY[f.cause]}で`}`;
    return { text: `${Math.round(f.t)}秒、${how}${then}`, key: n > 1 ? "blast" : WAYS.find(([, is]) => is(f))[0] };
  };
  const [blast] = blasts.sort((a, b) => b.n - a.n), [star] = Object.values(kills).filter((k) => k.side === winner && k.n >= STREAK).sort((a, b) => b.n - a.n);
  if (flip && !(blast?.n > 2 && blast !== flip)) return said(flip, `${flip.score}に逆転`);
  if (blast) return { text: `${Math.round(blast.f.t)}秒、${NAME[winner]}${blast.f.by.number}番の手榴弾1つで、${blast.n}人が倒れた`, key: "blast" };
  if (ahead) return said(ahead, `${ahead.score}とし、そのまま押し切った`);
  if (star) return { text: `${NAME[winner]}${star.number}番が、1人で${star.n}人を倒した`, key: null };
  return first && { ...said(first, `先に${first.f.own ? "人数で上回り" : "1人倒し"}、一度も並ばれなかった`), weak: true }; // weak: 倒れ方の集計で言えることが無い時だけ使う
}

// 時間切れの時の差。side から見て、人数か体力がいくつ違ったか
function gapOf(last, side) {
  if (last.reason !== "soldiers" && last.reason !== "hp") return null;
  const [table, unit] = last.reason === "soldiers" ? [last.left, "人"] : [last.hp, ""], gap = table[side] - table[other(side)];
  return `${last.early ? "判定" : "時間切れ"}の時、${unit ? "人数" : "体力の合計"}が敵より${Math.abs(gap)}${unit}${gap < 0 ? "少" : "多"}なかった`.replace("多なかった", "多かった");
}

// review() の1文のほかに、勝負を分けた事実を2つまで。まとめて倒れた手榴弾、倒れ方の多かった物、最後の一騎打ちの順
export function detailsOf(last, side) {
  if (!Array.isArray(last?.falls)) return [];
  const main = review(last, side, "program").text, won = last.winner === side, down = won ? other(side) : side, lost = last.falls.filter((f) => f.side === down), [way, n] = count(lost), blast = biggestBlast(lost), out = [];
  if (blast > 1 && !main.includes("手榴弾1つで")) { const f = lost.find((a) => a.cause === "frag" && !a.own && lost.filter((b) => b.t === a.t && b.cause === "frag" && !b.own && b.by?.number === a.by?.number).length === blast); out.push(`${Math.round(f.t)}秒、${NAME[other(down)]}${f.by.number}番の手榴弾1つで、${blast}人が倒れた`); }
  if (n > 1 && !/[人回]のうち|[人回]とも|\d[人回]倒した$/.test(main) && !(way === "frag" && n === blast)) out.push(won ? WON[way](timesOf(last, lost, n)) : `${partOf(last, lost, n)}、${LOST[way]}`);
  // 最後の1発の直前に、両軍とも1人だった時だけ「1対1」と言う
  const groups = groupsOf(last.falls), at = last.winner ? groups.findLastIndex((g) => g.some((f) => f.side !== last.winner)) : -1, end = groups[at]?.find((f) => f.side !== last.winner), before = groups.slice(0, Math.max(0, at)).flat();
  if (last.reason === "wipeout" && end?.by && !end.own && ["blue", "orange"].every((s) => before.filter((f) => f.side === s).length - (last.rescue?.side === s && last.rescue.t <= end.t ? 1 : 0) === RULES.soldiers - 1)) out.push(`最後は1対1。${Math.round(end.t)}秒、${NAME[end.by.side]}${end.by.number}番の${BY[end.cause]}で決着`);
  return out.slice(0, 2);
}

// kind は side の側をだれが動かしていたか（human / ai / program）。前の形で保存された記録には、何も言わない
export function review(last, side, kind) {
  if (!Array.isArray(last?.falls)) return null;
  const mine = last.falls.filter((f) => f.side === side), theirs = last.falls.filter((f) => f.side !== side), gap = gapOf(last, side);
  const seen = turnOf(last), turn = seen?.weak ? null : seen; // 見ていた試合とつながるよう、出来事を先に選ぶ。集計は、当てはまる出来事が無い時だけ
  if (last.winner === side) {
    const [way, n] = count(theirs);
    return turn ? { text: turn.text, tip: null } : { text: n && (n > 1 || !gap) ? WON[way](timesOf(last, theirs, n)) : gap ?? "先に敵を全員倒した", tip: null };
  }
  const { used } = last.sides[side], tip = (key) => tipFor(key, kind, used), [way, n] = count(mine), blast = biggestBlast(mine);
  if (turn) return { text: turn.text, tip: tip(turn.key ?? way) };
  if (blast > 1 && (way === "frag" || blast >= n)) return { text: `手榴弾1つで、${blast}人がまとめて倒れた`, tip: tip("blast") };
  const who = twice(last, mine) ? partOf(last, mine, n) : n === RULES.soldiers ? `${n}人とも` : `${RULES.soldiers}人のうち${n}人が`;
  const main = n && { text: `${who}、${LOST[way]}`, tip: tip(way) };
  if (n > 1 && n * 2 >= mine.length) return main; // 倒れた人数の半分以上が、同じ倒れ方
  if (gap) return { text: gap, tip: tip("time") };
  const left = ALL - Object.values(used).reduce((a, b) => a + b, 0);
  if (seen) return { text: seen.text, tip: tip(left * 2 > ALL ? "tools" : seen.key ?? way) };
  if (left * 2 > ALL) return { text: left === ALL ? "道具を1つも使わずに終わった" : `道具${ALL}個のうち${left}個を、使わずに終わった`, tip: tip("tools") };
  return main || { text: "人数も体力も同じまま、時間切れになった", tip: tip("time") };
}
