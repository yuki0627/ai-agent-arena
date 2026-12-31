// 入口の画面。タイトル、部屋づくり、できた3つのURL。
import { BASE } from "./base.js";
import { choices, nameField, strategyField } from "./form.js";
import { guide } from "./guide.js";
import { KIND, api, copyButton, fill, h, toast } from "./util.js";
import { SAMPLES } from "./shared/plan.js";

const sideForm = (side, title, start) => {
  const value = { ...start }, brain = strategyField(value.strategy, (v) => { value.strategy = v; });
  const hint = h("p", { class: "note" }), show = () => {
    brain.hidden = value.kind !== "ai";
    hint.textContent = { human: "URLを開いた人が、指かマウスで兵士を動かします。", ai: "作戦は、URLを渡した人が後から書き直すこともできます。", program: "決まった動きをする、やさしめの相手です。" }[value.kind];
  };
  const el = h("section", { class: `side ${side}` }, h("h3", {}, title), choices("だれが戦う？", Object.entries(KIND), value.kind, (k) => { value.kind = k; show(); }), nameField(value.name, (v) => { value.name = v; }), brain, hint);
  show();
  return { el, value };
};

export function home(root) {
  const blue = sideForm("blue", "青軍（手前）", { name: "青軍", kind: "human", strategy: SAMPLES[0].text }), orange = sideForm("orange", "橙軍（奥）", { name: "橙軍", kind: "ai", strategy: SAMPLES[1].text });
  const warn = h("p", { class: "note warn", hidden: true }), go = h("button", { type: "submit", class: "btn go big" }, "対戦の部屋を作る");
  const form = h("form", {
    class: "paper make", id: "make", onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true; go.textContent = "作っています…";
      try { made(form, await api(`${BASE}/api/rooms`, { body: { blue: blue.value, orange: orange.value } })); } catch (err) { toast(err.message); }
      go.disabled = false; go.textContent = "対戦の部屋を作る";
    },
  }, h("h2", {}, "対戦の組み合わせ"), h("div", { class: "versus" }, blue.el, orange.el), warn, go);

  root.className = "home";
  fill(root,
    h("header", { class: "hero" },
      h("a", { class: "exit", href: "/" }, "← ゲーム一覧"),
      h("div", { class: "title" }, h("h1", {}, "机上作戦"), h("p", { class: "lead" }, "机の上が、戦場になる。"), h("p", {}, "ティッシュ箱は城壁、ペットボトルは塔。青と橙、5人ずつの小さな兵士の撃ち合いです。"),
        h("div", { class: "row" }, h("a", { class: "btn", href: `${BASE}/solo/` }, "1人で遊ぶ（カメラ・見本の机）"), h("a", { class: "btn go", href: "#make", onclick: (e) => { e.preventDefault(); form.scrollIntoView({ behavior: "smooth" }); } }, "2人で対戦する")))),
    h("main", {}, form, guide()));
  api(`${BASE}/api/meta`).then((m) => { if (!m.aiReady) { warn.textContent = "いまはAI（Claude）につながっていません。作戦文は、言葉の一致で読み取ります。"; warn.hidden = false; } }).catch(() => {});
}

const CARDS = [["spectator", "観戦用", "大きな画面に映す用。試合の開始もここから。"], ["blue", "青軍用", "青の人に渡します。"], ["orange", "橙軍用", "橙の人に渡します。"]];
export const linksKey = (roomId) => `kijo-links-${roomId}`;
function made(form, { roomId, urls }) {
  // 観戦の画面を同じタブで開いた後も、相手にURLを渡せるように、このタブを閉じるまで覚えておく
  try { sessionStorage.setItem(linksKey(roomId), JSON.stringify(urls)); } catch { /* 覚えられなくても遊べる */ }
  const title = h("h2", { tabindex: -1 }, "部屋ができました");
  form.replaceWith(h("section", { class: "paper make" }, title, h("p", { class: "note" }, "URLを知っている人だけが入れます。渡す相手ごとにコピーしてください。"),
    h("div", { class: "links" }, CARDS.map(([role, label, text]) => h("article", { class: `link ${role}` }, h("h3", {}, label), h("p", {}, text),
      h("input", { type: "text", readonly: true, value: urls[role], "aria-label": `${label}のURL`, onfocus: (e) => e.target.select() }),
      h("div", { class: "row" }, copyButton("URLをコピー", urls[role]), h("a", { class: "btn small go", href: urls[role], target: "_blank", rel: "noopener" }, "開く")))))));
  title.scrollIntoView({ block: "center" }); title.focus({ preventScroll: true });
}
