// 設定の入力（種別・名前・作戦文）。部屋を作る画面と、部屋の準備画面で使う。
import { h } from "./util.js";
import { COUNCIL } from "./shared/council.js";
import { DESKS, DESK_CHOICES } from "./shared/desks.js";
import { LIMITS, SAMPLES } from "./shared/plan.js";

let serial = 0;
export function choices(label, options, value, onchange) {
  const name = `choice${++serial}`;
  return h("fieldset", { class: "choices" }, h("legend", {}, label), h("div", { class: "options" }, options.map(([key, text]) =>
    h("label", {}, h("input", { type: "radio", name, value: key, checked: key === value, onchange: () => onchange(key) }), h("span", {}, text)))));
}

// 戦場を選ぶ欄。update(選んだ物) で、ほかの画面での変更を映す
export function deskField(value, onchange) {
  const box = h("div", {}), note = h("p", { class: "note" }), el = h("div", { class: "desks" }, box, note); let shown;
  const update = (v) => { if (v === shown) return; shown = v; box.replaceChildren(choices("戦場", DESK_CHOICES, v, (k) => { say(k); shown = k; onchange(k); })); say(v); };
  const say = (v) => { note.textContent = DESKS[v]?.note ?? "1試合ごとに、次の戦場へ替わります。"; };
  update(value); return { el, update };
}

// 作戦タイムを使うか（はじめは「なし」）。update(使うか) で、ほかの画面での変更を映す
export function timeField(value, onchange) {
  const box = h("div", {}), note = h("p", { class: "note" }), el = h("div", { class: "times" }, box, note); let shown;
  const say = (on) => { note.textContent = on ? `${COUNCIL.every}秒戦うごとに試合を止め、両軍が${COUNCIL.think}秒以内に命令と「読み」を出します。兵士は命令に従って自分で動き、手での操作はしません。` : "止めずに、ふつうに戦います。"; };
  const update = (on) => { if (on === shown) return; shown = on; box.replaceChildren(choices("作戦タイム", [["off", "なし"], ["on", "あり（お試し）"]], on ? "on" : "off", (k) => { shown = k === "on"; say(shown); onchange(shown); })); say(on); };
  update(value); return { el, update };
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
