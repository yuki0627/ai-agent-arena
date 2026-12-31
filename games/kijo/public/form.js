// 設定の入力（種別・名前・作戦文）。部屋を作る画面と、部屋の準備画面で使う。
import { h } from "./util.js";
import { LIMITS, SAMPLES } from "./shared/plan.js";

let serial = 0;
export function choices(label, options, value, onchange) {
  const name = `choice${++serial}`;
  return h("fieldset", { class: "choices" }, h("legend", {}, label), h("div", { class: "options" }, options.map(([key, text]) =>
    h("label", {}, h("input", { type: "radio", name, value: key, checked: key === value, onchange: () => onchange(key) }), h("span", {}, text)))));
}

export function nameField(value, oninput) {
  return h("label", { class: "field" }, h("span", {}, "名前"), h("input", { type: "text", value, maxlength: LIMITS.name, autocomplete: "off", oninput: (e) => oninput(e.target.value) }));
}

export function strategyField(value, oninput) {
  const count = h("span", { class: "counter" });
  const area = h("textarea", { rows: 5, maxlength: LIMITS.strategy, value, placeholder: "例: 最初に土のうを積む。敵がかたまったら手榴弾を投げる。残り30秒になったら攻める。" });
  const update = () => { count.textContent = `${[...area.value].length} / ${LIMITS.strategy}字`; oninput(area.value); };
  area.addEventListener("input", update);
  count.textContent = `${[...value].length} / ${LIMITS.strategy}字`;
  return h("div", { class: "brain" },
    h("label", { class: "field" }, h("span", {}, "作戦（日本語で自由に） ", count), area),
    h("div", { class: "chips" }, h("span", {}, "見本を入れる"), SAMPLES.map((s) => h("button", { type: "button", onclick: () => { area.value = s.text; update(); } }, s.title))));
}
