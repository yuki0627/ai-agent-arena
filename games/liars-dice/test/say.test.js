// AI の「ひとこと」から、作戦と出目がこぼれるのを減らす処理。防ぎきれない例も、そのまま書いておく。
import t from "node:test";
import a from "node:assert/strict";
import * as L from "../src/engine.js";
import { claudeMove } from "../src/players.js";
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
t("防ぎきれない例: 数字の書き方まで変えた言い換えは、そのまま通る（README に書いてある）", () => {
  a.equal(echoesStrategy("確率が四割未満ならダウトします", "確率で判断する。相手の宣言が本当である確率が4割を切ったらダウト。"), false);
});
