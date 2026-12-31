// 1人分の設定欄。部屋を作る画面と、試合前の画面の両方で使う。
import { KIND, h } from "./util.js";
import { LIMITS, PRESETS } from "./presets.js";
import { draft } from "./draft.js";

let serial = 0;
export function choices(legend, options, value, onpick) {
  const group = `g${++serial}`;
  return h("fieldset", { class: "choices" }, h("legend", {}, legend), h("div", { class: "options" }, options.map(([v, label]) =>
    h("label", {}, h("input", { type: "radio", name: group, value: v, checked: v === value, onchange: () => onpick(v) }), h("span", {}, label)))));
}
// 選ばれているものを、外から変える（onpick は呼ばれない）
export const choose = (fieldset, value) => { for (const x of fieldset.querySelectorAll("input")) x.checked = x.value === value; };
// 入力中の欄を外から書き換えないための確認。欄から離れた後に、もう一度合わせる
export const editing = (el) => el.contains(document.activeElement);

// secret: 作戦が設定済みだが見せない時（観戦画面のホスト）。何か書いた時だけ上書きする
export function fighterForm(side, agent, { title, secret = false, onchange = () => {} }) {
  const data = draft({ name: agent.name, kind: agent.kind, strategy: agent.strategy ?? "", intro: agent.intro ?? "" }), { now } = data;
  const edit = (patch) => { data.edit(patch); sync(); onchange(); };
  const name = h("input", { type: "text", maxlength: LIMITS.name, value: now.name, autocomplete: "off" });
  const intro = h("input", { type: "text", maxlength: LIMITS.intro, value: now.intro, autocomplete: "off", placeholder: "例: 口だけで勝ってみせる" });
  const plan = h("textarea", { maxlength: LIMITS.strategy, rows: 4, value: now.strategy, placeholder: secret ? "設定済みの作戦は隠しています。書くと上書きします" : "例: 最初の2手は正直に。3手目で大きなウソをつく" });
  const left = h("span", { class: "counter" }), chips = PRESETS.map((p) => h("button", { type: "button", onclick: () => { name.value = p.name; plan.value = p.strategy; edit({ name: p.name, strategy: p.strategy }); } }, p.name));
  const brain = h("div", { class: "brain" }, h("div", { class: "chips", role: "group", "aria-label": "作戦の見本" }, chips), h("label", { class: "field" }, h("span", {}, "作戦 ", left), plan));
  const note = h("p", { class: "note" });
  function sync() {
    brain.hidden = now.kind !== "ai" && !editing(plan); // 作戦を書いている途中で欄ごと消さない
    left.textContent = `${plan.value.length} / ${LIMITS.strategy}字`;
    note.textContent = { human: "URLを開いた人が、自分で宣言とダウトを決めます。", ai: "", program: "確率と乱数だけで動きます。AIは使いません。" }[now.kind]; note.hidden = !note.textContent;
    chips.forEach((b, i) => b.setAttribute("aria-pressed", String(plan.value === PRESETS[i].strategy)));
  }
  name.addEventListener("input", () => edit({ name: name.value }));
  intro.addEventListener("input", () => edit({ intro: intro.value }));
  plan.addEventListener("input", () => edit({ strategy: plan.value }));
  // 人が戦うのに、AI の見本の名前のままにしない。AI に戻したら、作戦の見本の名前に戻す
  const guest = side === "blue" ? "プレイヤーA" : "プレイヤーB";
  function rename(kind) {
    const preset = PRESETS.find((p) => (kind === "ai" ? now.name === guest && p.strategy === now.strategy : p.name === now.name)), next = kind === "ai" ? preset?.name : kind === "human" && preset ? guest : null;
    return next ? { name: (name.value = next) } : {};
  }
  const kinds = choices("だれが戦う？", ["ai", "human", "program"].map((k) => [k, KIND[k]]), now.kind, (kind) => edit({ kind, ...rename(kind) }));
  const el = h("section", { class: `fighter ${side}` }, h("h3", {}, title), kinds, h("label", { class: "field" }, h("span", {}, "名前"), name),
    h("label", { class: "field" }, h("span", {}, "キャッチコピー ", h("small", {}, "相手と会場に見えます。空でもOK")), intro), brain, note);
  sync();
  return {
    el,
    value: () => ({ ...now }), // 部屋を作る時の、全部の項目
    take: () => data.take((k) => secret && k === "strategy" && !now.strategy), // 変えた項目だけ
    settle: data.settle,
    // サーバーの値に合わせる。フォーカスのある欄だけはそのままにし、離れた後にもう一度呼ばれた時に合わせる
    update(latest) {
      const fields = { name, intro, kind: kinds, strategy: plan };
      data.merge(latest, (k) => editing(fields[k]));
      if (name.value !== now.name) name.value = now.name;
      if (intro.value !== now.intro) intro.value = now.intro;
      if (plan.value !== now.strategy) plan.value = now.strategy;
      choose(kinds, now.kind); sync();
    },
  };
}
