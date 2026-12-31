// 始める前に30秒で読む説明。数字はルール（shared/rules.js）から取るので、ルールを変えれば説明も変わる。
import { CALM, RULES, SNIPE } from "./shared/rules.js";
import { h, icon } from "./util.js";

const STEPS = [
  ["move", "動かす", "自分の兵士を引っぱって、物の陰で離す。陰に入ると弾が当たりにくい。敵が見えれば、兵士は自分で撃つ。"],
  ["aim", "狙い撃つ", `敵を押すと、輪が閉じ始める。閉じた瞬間にもう一度押すと大ダメージ。次に使えるのは${SNIPE.cooldown}秒後。`],
  ["tools", "道具を使う", `手榴弾${RULES.items.frag}・煙幕${RULES.items.smoke}・土のう${RULES.items.wall}。ボタンを押してから場所を押す。赤い輪が出たら、手榴弾が来るので逃げる。`],
  ["win", "勝ち負け", `敵の${RULES.soldiers}人を全員倒せば勝ち、味方が全滅したら負け。${RULES.timeLimit / 60}分たったら、残った人数（同じなら体力）が多い方の勝ち。残り${CALM.men}人以下で、弾も手榴弾も飛ばないにらみ合いが続くと、秒読みのあと、同じ決め方で早く終わる。`],
];
export const guide = () => h("section", { class: "guide" }, h("h2", {}, "30秒で分かる遊び方"), h("ol", {}, STEPS.map(([name, title, text]) => h("li", {}, icon(name), h("h3", {}, title), h("p", {}, text)))));
