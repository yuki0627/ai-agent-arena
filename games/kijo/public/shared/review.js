// 試合の記録（last）から、勝敗を分けたことを1文、次に試すことを1文で伝える。数えられた事実だけから選び、推測は書かない。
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
  frag: (n) => `手榴弾で${n}人倒した`, snipe: (n) => `狙い撃ちで${n}人倒した`, moving: (n) => `走っている敵を${n}人倒した`, flanked: (n) => `物の陰にいる敵を、横から${n}人倒した`,
  open: (n) => `物の陰にいない敵を${n}人倒した`, covered: (n) => `物の陰にいる敵を、撃ち合いで${n}人倒した`, own: (n) => `敵が、敵の手榴弾で${n}人倒れた`,
};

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

// 時間切れの時の差。side から見て、人数か体力がいくつ違ったか
function gapOf(last, side) {
  if (last.reason !== "soldiers" && last.reason !== "hp") return null;
  const [table, unit] = last.reason === "soldiers" ? [last.left, "人"] : [last.hp, ""], gap = table[side] - table[other(side)];
  return `時間切れの時、${unit ? "人数" : "体力の合計"}が敵より${Math.abs(gap)}${unit}${gap < 0 ? "少" : "多"}なかった`.replace("多なかった", "多かった");
}

// kind は side の側をだれが動かしていたか（human / ai / program）。前の形で保存された記録には、何も言わない
export function review(last, side, kind) {
  if (!Array.isArray(last?.falls)) return null;
  const mine = last.falls.filter((f) => f.side === side), theirs = last.falls.filter((f) => f.side !== side), gap = gapOf(last, side);
  if (last.winner === side) {
    const [way, n] = count(theirs);
    return { text: n && (n > 1 || !gap) ? WON[way](n) : gap ?? "先に敵を全員倒した", tip: null };
  }
  const { used } = last.sides[side], tip = (key) => tipFor(key, kind, used), [way, n] = count(mine), blast = biggestBlast(mine);
  if (blast > 1 && (way === "frag" || blast >= n)) return { text: `手榴弾1つで、${blast}人がまとめて倒れた`, tip: tip("blast") };
  const main = n && { text: `${n === RULES.soldiers ? `${n}人とも` : `${RULES.soldiers}人のうち${n}人が`}、${LOST[way]}`, tip: tip(way) };
  if (n > 1 && n * 2 >= mine.length) return main; // 倒れた人数の半分以上が、同じ倒れ方
  if (gap) return { text: gap, tip: tip("time") };
  const left = ALL - Object.values(used).reduce((a, b) => a + b, 0);
  if (left * 2 > ALL) return { text: `道具${ALL}個のうち${left}個を、使わずに終わった`, tip: tip("tools") };
  return main || { text: "人数も体力も同じまま、時間切れになった", tip: tip("time") };
}
