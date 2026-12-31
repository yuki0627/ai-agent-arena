// 画面いっぱいの演出（ダウト！・優勝）と、振動、音を出すかの質問、短い遊び方。対戦・観戦・予想の画面で使う。
import { h, svg } from "./util.js";
import { beast } from "./art.js";

const COLORS = ["#ffcf4a", "#00d4ff", "#ff3366", "#3ddc97", "#eef3ff"];
// 紙吹雪。位置と遅れは番号から決める
const confetti = () => svg(`<svg class="confetti" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${Array.from({ length: 60 }, (_, i) => `<rect x="${(i * 37) % 100}" y="-6" width="1.1" height="2.4" fill="${COLORS[i % COLORS.length]}" style="animation-delay:${((i * 53) % 100) / 50}s;animation-duration:${2.2 + ((i * 29) % 100) / 60}s"/>`).join("")}</svg>`);

export const clearShow = () => { for (const e of document.querySelectorAll?.(".shout, .finale, .vs") ?? []) e.remove(); };

// 画面いっぱいの一言。操作の邪魔をしないよう、押しても後ろに届く
export function shout(side, name) {
  clearShow();
  const box = h("div", { class: `shout ${side}`, "aria-hidden": "true" }, beast(side), h("strong", {}, "ダウト！"), h("span", {}, name));
  document.body.append(box); setTimeout(() => box.remove(), 1500);
}

// 優勝の演出。押すか、時間がたつと消えて、試合のまとめが見える
export function finale({ side, title, name, score, lost = false }) {
  clearShow();
  const box = h("button", { type: "button", class: `finale ${side} ${lost ? "beaten" : ""}`, "aria-label": `${title} ${name}。押すと試合のまとめへ進みます`, onclick: () => box.remove() },
    !lost && confetti(), h("span", { class: "title" }, title), beast(side), h("strong", {}, name), h("span", { class: "score" }, score), h("small", {}, "押すと、試合のまとめへ"));
  document.body.append(box); setTimeout(() => box.remove(), 6500);
}

// スマホを震わせる。できない端末（iPhone など）では何も起きない
export const buzz = (pattern) => { try { globalThis.navigator?.vibrate?.(pattern); } catch { /* 震えないだけ */ } };

// 手元の端末は、最初は音を出さない。まだ選んでいない人にだけ、入った時に聞く
export function askSound(sfx) {
  if (sfx.chosen()) return null;
  const pick = (label, cls, on) => h("button", { type: "button", class: `btn small ${cls}`, onclick: () => { sfx.turn(on); box.remove(); } }, label);
  const box = h("div", { class: "ask" }, h("p", {}, "この端末から、効果音を出しますか？"), h("div", { class: "row" }, pick("出さない", "plain", false), pick("🔔 音を出す", "gold", true)));
  return box;
}

export const howto = () => h("section", { class: "howto" }, h("h3", {}, "遊び方"), h("ol", {},
  h("li", {}, "自分のサイコロだけを見て、「2人の合計で、5が2個以上ある」のように宣言します。ウソでもOK。"),
  h("li", {}, "次の人は、個数を増やすか、同じ個数で目を大きくします。ウソだと思ったら「ダウト！」。"),
  h("li", {}, "全部開けて数えます。宣言が本当なら宣言した人、ウソならダウトした人の勝ち。1の目も、ふつうの目として数えます。")));
