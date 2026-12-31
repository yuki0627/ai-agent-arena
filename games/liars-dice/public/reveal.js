// ダウトの後に、どのサイコロをどの順番と時刻で見せるか。サーバー（src/view.js）と画面（public/room.js）が同じ計算をする。
// 入れる物は、開けた後の情報だけ（出目、宣言、ダウトのひとこと）。
//   bid.asked … このダウトを、観客に聞いた（開ける前に、答える時間を足す）
//   dice.fate … 運命のサイコロ [目]（最後に開ける）
import { STAGE_MIN, STAGE_MS, talkMs } from "./presets.js";

const SIDES = ["blue", "red"];
const CUP_MS = 700; // 1つ開ける間
const HOLD_MS = 2000; // 結果が決まる最後の1個の前のため
const REST_MS = 500; // 決まった後、残りをまとめて開けるまで
export const VOTE_MS = 5000; // 観客が「ウソ」「本当」を選ぶ長さ
export const FATE_MS = 1000; // まとめて開ける時に、運命のサイコロだけを後から開けるまで

// カップを開ける順番。最後の1個まで結果が決まらないように並べる。
// 本当なら「当たり」の count 個目を、ウソなら「もう count 個に届かない」と決まる外れを、いちばん後ろへ回す。
// 運命のサイコロがある時は、それが最後。手元の6個は、運命のサイコロの目の分を引いた数で並べる
// 返り値: cups = [{ side, i, hit }]、key = 長いためを入れる番号（結果が決まる1個か、運命のサイコロ）
export function openOrder(dice, bid) {
  const all = Array.from({ length: Math.max(dice.blue.length, dice.red.length) }, (_, i) => SIDES.filter((s) => i < dice[s].length).map((side) => ({ side, i, hit: dice[side][i] === bid.face }))).flat();
  const fate = dice.fate?.length ? { side: "fate", i: 0, hit: dice.fate[0] === bid.face } : null;
  const need = Math.max(1, bid.count - (fate?.hit ? 1 : 0));
  const hits = all.filter((x) => x.hit), misses = all.filter((x) => !x.hit), truth = hits.length >= need;
  const last = truth ? hits.slice(need - 1) : misses.slice(Math.max(0, all.length - need));
  const first = all.filter((x) => !last.includes(x));
  const cups = [...first, ...last, ...(fate ? [fate] : [])];
  return { cups, key: fate ? cups.length - 1 : first.length };
}

// ダウトからの時刻（ミリ秒）。
//   cups = [{ side, i, hit, at }]（まとめて開ける時は空）、key = 長いためを入れるカップの番号（まとめて開ける時は -1）
//   at = [開け始める, 数える, 判定, 優勝]、min = 実況の声が早い時に早めてよい所、next = 次のラウンドまで
//   vote = { ms, flip }（観客に聞いた時だけ。ms の間は答えを受け付け、flip で名札をめくる）
//   fate = { hit, at, … }（運命のサイコロがある時だけ。開ける時刻）
export function revealPlan({ dice, bid, say, tricks }) {
  const talk = talkMs(say), wait = bid.asked ? VOTE_MS : 0, vote = wait ? { vote: { ms: VOTE_MS, flip: VOTE_MS } } : {};
  const fate = dice.fate?.length ? dice.fate[0] === bid.face : null;
  if (!tricks?.cups) {
    const extra = fate === null ? 0 : FATE_MS, late = (ms, i) => (i ? ms + extra : ms);
    const at = STAGE_MS.map((ms) => ms + talk + wait).map(late);
    return { cups: [], key: -1, at, min: STAGE_MIN.map((ms) => ms + wait).map(late), next: STAGE_MS[2] + 1600 + talk + wait + extra, ...vote, ...(fate !== null && { fate: { hit: fate, at: at[0] + extra } }) };
  }
  const { cups, key } = openOrder(dice, bid), from = STAGE_MS[0] + talk + wait, decided = from + (key ? (key - 1) * CUP_MS + HOLD_MS : 0);
  const times = cups.map((x, i) => ({ ...x, at: i < key ? from + i * CUP_MS : i === key ? decided : decided + REST_MS })), done = times.at(-1).at;
  return { cups: times, key, at: [from, done + 700, done + 1800, done + 4400], min: [from, done + 400, done + 1000, done + 2600], next: done + 3400, ...vote, ...(fate !== null && { fate: times.at(-1) }) };
}
