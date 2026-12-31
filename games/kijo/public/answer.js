// 作戦の答え合わせ。結果の紙の中の「見せる」の欄と、観戦の画面で流す場面。
// 作戦の文は、作戦を書いた人が全員「見せる」を押した後にだけ、サーバーから届く（view.answer.texts）。
import { SIDE_NAME, fill, h } from "./util.js";
import { after, bestOrder, earned, fellAt, scenesOf } from "./shared/answer.js";

const paperOf = (view, s) => h("section", { class: `side ${s}` }, h("h3", {}, view.sides[s].name, h("small", {}, "が書いた作戦")), h("p", { class: "words" }, view.answer.texts[s] || "（何も書かずに、AIに任せた）"));

// 結果の紙の中の欄。press は「見せる」、watch は場面を流す（観戦の画面だけ）
export function answerBox({ press, watch }) {
  const el = h("section", { class: "answer", hidden: true });
  const show = h("button", { type: "button", class: "btn", onclick: () => press(show) }, "作戦を見せる"), play = watch && h("button", { type: "button", class: "btn", onclick: watch }, "場面を見る");
  return {
    el, update(view) {
      const a = view.answer;
      el.hidden = !a;
      if (!a) return;
      const wait = a.need.filter((s) => !a.shown.includes(s)).map((s) => `${SIDE_NAME[s]}軍`).join("と");
      if (a.texts) fill(el, h("h2", {}, "作戦の答え合わせ"), h("div", { class: "versus" }, a.need.map((s) => paperOf(view, s))), play);
      else fill(el, h("h2", {}, "作戦の答え合わせ"), h("p", { class: "note" }, a.can ? "書いた作戦の文を、全員の画面に出します。作戦を書いた人が全員押すまでは、だれにも見えません。" : `${wait}の人が「見せる」を押すと、作戦の文が出ます。`), a.can && show);
    },
  };
}

// 観戦の画面で、作戦の文 → 命令が動いた場面 → いちばん多く倒した命令、の順に見せる。最後まで行くか「結果へ」を押すと done
export function answerShow({ view, stage, done }) {
  const { winner, falls } = view.last, scenes = scenesOf(view.last.sides, { limit: 3, winner, falls, ok: (at, s) => stage.taped(at, fellAt(s, falls)) }), best = bestOrder(Object.fromEntries(Object.entries(view.last.sides).map(([s, { orders = [] }]) => [s, { orders: orders.filter((o) => earned(o.do)) }]))), el = h("div", { class: "reveal" });
  let step = -1, timer = 0, over = false;
  const next = h("button", { type: "button", class: "btn go", onclick: () => go() }, "次へ"), skip = h("button", { type: "button", class: "btn", onclick: () => end() }, "結果へ");
  const end = () => { if (over) return; over = true; clearTimeout(timer); el.remove(); stage.endClip(); done(); };
  const put = (seconds, ...kids) => { fill(el, ...kids, h("div", { class: "row" }, skip, next)); clearTimeout(timer); timer = setTimeout(go, seconds * 1000); };
  function go() {
    if (over) return;
    step++;
    if (step === 0) {
      const long = Math.max(...Object.values(view.answer.texts).map((t) => t.length)); // 動かない画面なので、長い文でも5秒まで。文は、後で結果の紙でも読める
      return put(Math.min(5, 4 + long / 60),h("h2", {}, "作戦の答え合わせ"), h("div", { class: "scripts" }, view.answer.need.map((s) => paperOf(view, s))));
    }
    const s = scenes[step - 1];
    if (s) {
      const seconds = stage.clip(s.at, fellAt(s, falls)), told = h("em", {}, " ");
      if (!seconds) return go(); // 流せる場面が無い
      if (s.when && earned(s.do)) setTimeout(() => { told.textContent = after(s.downs); }, Math.max(1, seconds - 1.6) * 1000);
      el.classList.add("scene");
      return put(seconds, h("div", { class: `order ${s.side}` }, h("small", {}, `${Math.round(s.at)}秒　${view.sides[s.side].name}${s.when ? "の作戦" : "が、最後に倒した所"}`), h("b", {}, s.when ? `${s.when} → ${s.do}` : s.do), told));
    }
    if (step === scenes.length + 1 && best) { el.classList.add("scene"); return put(4, h("div", { class: `order best ${best.side}` }, h("small", {}, "いちばん多く倒した、手榴弾の命令"), h("b", {}, `${best.when} → ${best.do}`), h("em", {}, `${view.sides[best.side].name}　合わせて${best.downs}人`))); }
    end();
  }
  el.addEventListener("click", (e) => { if (step === 0 && !e.target.closest("button")) go(); }); // 文だけの間は、どこを押しても進む
  go();
  return { el, end };
}
