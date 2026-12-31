// ダウトの後に、カップを開ける順番と、場面が進む時刻。サーバー（次のラウンドまでの長さ）と、全部の画面が、同じ計算をする。
// どの画面でも同じ順番・同じ時刻になるよう、乱数は使わない
import { STAGE_MIN, STAGE_MS, talkMs } from "./presets.js";

const SIDES = ["blue", "red"];
const CUP_MS = 700; // カップを1つ開ける間隔
const HOLD_MS = 2000; // 勝負が決まる1つの前の、ため
const REST_MS = 500; // 決まった後に残ったカップを、まとめて開けるまで

// 開ける順番。勝負がなるべく最後まで決まらないように並べる。
// 宣言が本当の時は、足りる1個（need 個目の当たり）を、外れを全部開けた後に回す。ウソの時は、もう足りないと決まる外れを、当たりを全部開けた後に回す。
// 返り値: cups = [{ side, i, hit }]、key = 勝負が決まる1つが何番目か（0から）
export function openOrder(dice, bid) {
  const all = Array.from({ length: Math.max(dice.blue.length, dice.red.length) }, (_, i) => SIDES.filter((s) => i < dice[s].length).map((side) => ({ side, i, hit: dice[side][i] === bid.face }))).flat();
  const hits = all.filter((x) => x.hit), misses = all.filter((x) => !x.hit), truth = hits.length >= bid.count;
  const last = truth ? hits.slice(bid.count - 1) : misses.slice(all.length - bid.count); // 決まる1つと、その後
  const first = all.filter((x) => !last.includes(x));
  return { cups: [...first, ...last], key: first.length };
}

// 時刻は、ダウトからのミリ秒。at = [開け始める, 数える, 判定, 優勝]、min = 実況の声が早い時に、早めてよい所まで、next = 次のラウンドまで
export function revealPlan({ dice, bid, say, tricks }) {
  const talk = talkMs(say), add = (list) => list.map((ms) => ms + talk);
  if (!tricks?.cups) return { cups: [], key: -1, at: add(STAGE_MS), min: STAGE_MIN, next: STAGE_MS[2] + 1600 + talk };
  const { cups, key } = openOrder(dice, bid), from = STAGE_MS[0] + talk, decided = from + (key ? (key - 1) * CUP_MS + HOLD_MS : 0);
  const times = cups.map((x, i) => ({ ...x, at: i < key ? from + i * CUP_MS : i === key ? decided : decided + REST_MS })), done = times.at(-1).at;
  return { cups: times, key, at: [from, done + 700, done + 1800, done + 4400], min: [from, done + 400, done + 1000, done + 2600], next: done + 3400 };
}
