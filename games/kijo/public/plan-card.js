// 兵士への命令書。作戦文がどう読み取られたかを、書いた本人にだけ見せる。
import { h } from "./util.js";

const SOURCE = { claude: "AI（Claude）が作戦文を読み取りました", words: "言葉の一致で読み取りました", default: "作戦文が空なので、標準の作戦で戦います" };
const AUTO = "作戦文に使いどころが書かれていないので、自動で決めました";

export function planCard(plan) {
  const { rules, unread = [] } = plan;
  return h("section", {}, h("h2", {}, "兵士への命令書"), h("p", { class: "summary" }, plan.summary),
    h("dl", {}, plan.basics.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
    rules.length ? h("ol", {}, rules.map((r) => h("li", {}, h("span", {}, r.when), h("b", {}, r.do, r.auto && h("small", { class: "auto", title: AUTO }, "自動"))))) : h("p", {}, "道具は使わず、構えだけで戦います。"),
    rules.some((r) => r.auto) && plan.source !== "default" && h("p", { class: "note" }, "「自動」は、使いどころが書かれていなかったので、こちらで決めた命令です。"),
    plan.fires && h("p", { class: "note" }, "「撃つ」は、伝わっています。兵士は、撃てる敵を自動で撃ちます。"),
    unread.length > 0 && h("div", { class: "unread" }, h("h3", {}, "伝わらなかった文"), unread.map((text) => h("p", {}, `「${text}」`)), h("p", { class: "note" }, "この部分は、書いたとおりには兵士に伝わっていません。言い方を変えると、伝わることがあります。")),
    h("p", { class: `source ${plan.source}` }, SOURCE[plan.source] + (plan.reason ? `（${plan.reason}のため）` : "")));
}
