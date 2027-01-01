// 練習相手の6人。「すぐ戦う」で1人ずつ勝ち抜く。後の相手ほど、反応が速く、狙いが正確になる。
// 作戦は、AI に任せる時と同じ日本語の文で書き、言葉の一致（plan.js）で読む。人にできないことはしない。
import { SKILL } from "./commander.js";
import { PROGRAM_PLAN, planFromWords } from "./plan.js";

// 2人目からは、固まりに手榴弾を投げるだけでは勝てないよう、散ってよける（apart・dodge）。1人目は初めての人の練習、4人目は「手榴弾で崩せ」の相手なので、入れない
// hint: 始まる前に見せる、この相手のくせ ／ level: 強さ（0 = 練習プログラム、1 = AI と同じ）／ own: その相手だけの値（SKILL の上書き）
const LIST = [
  { name: "新兵ケシゴム", hint: "動きはゆっくり。まずは慣れよう", level: 0, own: { fragFrom: 24, dodge: 0.15, think: [6, 11], snipeEvery: 7 } },
  { name: "速攻のホチキス", hint: "まっすぐ攻めてくる。物の陰で迎え撃て", level: 0.2, own: { fragFrom: 20, dodge: 0.6, apart: 1.2 }, words: "全員で一気に攻める。敵がかたまったら手榴弾を投げる。" },
  { name: "回り込みのコンパス", hint: "左右から来る。横にも目を配れ", level: 0.4, own: { fragFrom: 12, dodge: 0.6, apart: 1.2 }, words: "左右から回り込む。撃たれたら煙幕を使う。敵がかたまったら手榴弾を投げる。" },
  { name: "守りのブックエンド", hint: "土のうの裏から動かない。手榴弾で崩せ", level: 0.5, words: "最初に土のうを積んで、動かずに守る。敵が近づいてきたら手榴弾を投げる。" },
  { name: "狙い撃ちのエンピツ", hint: "狙いが正確。姿をさらすな", level: 0.7, own: { snipeEvery: 1.5, steady: 0.6, apart: 1.2 }, words: "弱った敵から狙い撃つ。敵がかたまったら手榴弾を投げる。最初に土のうを積む。" },
  { name: "隊長マグカップ", hint: "すきがない。最後の相手だ", level: 1, own: { snipeEvery: 2, steady: 0.7, dodge: 0.9, think: [2, 4], apart: 1.2 }, words: "敵がかたまったら手榴弾を投げる。撃たれたら煙幕を使う。負けている時は攻める。最初に土のうを積む。" },
];
const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => mix(v, b[i], k)) : a + (b - a) * k);

export const RIVALS = LIST.map(({ name, hint, level, own, words }) => ({
  name, hint, plan: words ? planFromWords(words) : PROGRAM_PLAN,
  skill: { ...Object.fromEntries(Object.keys(SKILL.ai).map((k) => [k, mix(SKILL.program[k], SKILL.ai[k], level)])), ...own },
}));
export const isRival = (v) => Number.isInteger(v) && v >= 0 && v < RIVALS.length;
