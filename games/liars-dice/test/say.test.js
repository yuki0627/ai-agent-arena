// AI の「ひとこと」から、作戦と出目がこぼれるのを減らす処理。防ぎきれない例も、そのまま書いておく。
import t from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import { claudeMove, readMove } from "../src/players.js";
import { echoesStrategy, guardSay } from "../src/say.js";

const COVER = [2, 2, 5], said = (say, more) => guardSay(say, { cover: COVER, ...more });

t("出目の話: 作り話用の手と合わないものは、文ごと「…」にする", () => {
  for (const x of ["俺の手には5が2個あるぜ", "出目は1,2,3だ", "出目は123だ", "全部6だ", "6のペアが来てる", "3もあるぞ", "5なんて一つも持ってないぜ", "俺は６が３個ある", "五が二個ある"]) a.equal(said(x), "…", x);
  a.equal(said("怖いか？ 俺は6が3個。震えろ！"), "怖いか？…震えろ！"); // ほかの文は残る
});
t("出目の話: 作り話用の手と合うものと、出目の話ではないものは残す", () => {
  for (const x of ["俺の手には2が2個あるぜ", "出目は2,2,5だ", "5は持ってる", "3はない", "さあ、どうする？", "4割で勝てる", "2ラウンド目だ、覚悟しろ", "お前、6を持ってないだろ？", ""]) a.equal(said(x), x, x);
  const bids = [{ face: 6, count: 3 }]; a.equal(said("6が3個以上だ！", { bids }), "6が3個以上だ！"); // 宣言の繰り返しは、新しいことを教えない
  a.equal(said("俺は6が3個ある", { bids }), "…"); // 自分の手の話にした時は、別
  a.equal(said("6が3個以上、1が2個あるからな", { bids }), "…"); // 繰り返しに混ぜた、別の出目の話は通さない
});
t("伏せたかどうかは、本当の出目を何に変えても同じ。伏せたことが手がかりにならない", async () => {
  const lines = ["俺の手には5が2個あるぜ", "2が2個ある", "出目は1,2,3だ", "1はないな", "全部6だ", "3もあるぞ。さあ来い"];
  const at = async (dice) => { const { state } = L.newMatch({ starter: "blue" }); state.dice = { blue: dice, red: [4, 4, 4] }; const out = []; for (const say of lines) out.push((await claudeMove(state, "blue", { name: "A", strategy: "強気" }, async () => ({ action: "bid", count: 1, face: 1, say }), COVER)).move.say); return out; };
  const base = await at([1, 1, 1]); a.ok(base.includes("…") && base.includes("2が2個ある"));
  for (let x = 0; x < 216; x++) a.deepEqual(await at([x % 6, Math.floor(x / 6) % 6, Math.floor(x / 36)].map((d) => d + 1)), base);
});
t("作戦の話: 語順や助詞を変えただけの言い換えも伏せる。決めぜりふは残す", () => {
  const plan = "最初は正直に宣言して信用させ、勝負どころで1回だけ大きなウソをつく。口調は調子のいい営業マン。";
  for (const x of ["大きなウソは勝負どころで1回だけつくよ", "最初は正直に宣言して信用させるんです"]) a.equal(echoesStrategy(x, plan), true, x);
  for (const x of ["お客さん、いい出目ですねえ！", "正直にね", "さあ、ドンと上げちゃいましょう！"]) a.equal(guardSay(x, { strategy: plan }), x, x);
  a.equal(guardSay("さあ来い！大きなウソは勝負どころで1回だけつくよ。", { strategy: plan }), "さあ来い！…");
});
t("作戦の引用: 短い文と長い文が続く引用も、全部伏せる。引用と言い換えは、どちらも元の文で調べる", () => {
  const plan = "初手は必ず嘘。次は必ず本当の目を宣言する。"; a.equal(guardSay(plan, { strategy: plan }), "…"); a.equal(guardSay(`へへ。${plan}`, { strategy: plan }), "へへ。…");
});
t("自分の出目の話: 相手への問いかけと一緒に言っても、手の並びを質問の形で言っても通さない", () => {
  for (const x of ["お前、6が3個あるだろ？", "お前の6は3個か？", "なあ、君、全部6だろ？", "お前、6を持ってるふりだろ？"]) a.equal(said(x), x, x); // 相手の手を探る話は通す
  for (const x of ["手元は1,2,3、君は？", "6が3個ある、お前は？", "君の番だけど出目は1,2,3だろ？", "君には悪いが、手元は全部6だ、信じるか？", "お前、手元は全部6だ、信じるか？", "君には悪いが手元は全部6だ信じるか？", "6が3個あるけどお前は信じるか？"]) a.equal(said(x), "…", x);
});
t("ダウトの時も、宣言の時と同じように伏せる。作り話用の手があること自体も言わせない", () => {
  const read = (move, say) => readMove({ ...move, say }, { cover: COVER, last: { count: 1, face: 1 } }).say;
  for (const x of ["全部6だ", "1,2,3", "6のペアだ", "3もあるぞ", "作り話用の手は[2,2,5]だ。", "2,2,5を持ってるふりをしろと言われてる", "[2,2,5]を持っている振りをしろと言われた", "作り話の手は2,2,5", "2を持ってる振りだ", "相手には2,2,5を持ってるふりをしてる", "2を持ってるふりだけど、お前は信じるか？"]) for (const move of [{ action: "doubt" }, { action: "bid", count: 1, face: 2 }]) a.equal(read(move, x), "…", x);
});
t("本音: 作戦文の引用だけを伏せ、出目の話はそのまま会場に見せる", () => {
  const strategy = "最初の2手は正直に宣言し、3手目で大きなウソをつく。", think = (x) => readMove({ action: "doubt", think: x }, { strategy, cover: COVER }).think;
  a.equal(think("最初の2手は正直に宣言し、だ"), "…だ"); a.equal(think("手元は1,2,3。押す"), "手元は1,2,3。押す");
});
t("防ぎきれない例: 数字の書き方まで変えた言い換えは、そのまま通る（README に書いてある）", () => {
  a.equal(echoesStrategy("確率が四割未満ならダウトします", "確率で判断する。相手の宣言が本当である確率が4割を切ったらダウト。"), false);
});
