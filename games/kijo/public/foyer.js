// 会場の「入場待ち」の画面。観客席を開いている部屋の観戦の画面で、試合の前と、次の試合の推しを聞いている間に出す。
// 大きい QR コードと名札で人を集め、設定は「設定」を押した時だけ開く。
// 試合の前は、机の上に兵士を並べておき、選ばれた兵士の上に、選んだ人の名前を出す（名前は seats.js が渡し、stage.js が描く）
import { SIDES } from "./shared/rules.js";
import { TRICKS } from "./tricks.js";
import { fill, h } from "./util.js";
import { changedRules } from "/tricks.js";

// 対戦カードの名前の大きさ（画面の単位 --u の何倍か）。長い名前ほど小さくし、それでも入らなければ折り返す
export const nameSize = (name) => Math.max(1.5, Math.min(2.7, 17 / [...name].length));

// 両軍が向かい合って並ぶ、動かない1場面。QR コードの紙に隠れず、画面から出ないよう、本番より真ん中へ寄せる（本番の並びは、始まる時にサーバーが決める）
export async function lineup(desk) {
  const { Battle } = await import("./shared/battle.js");
  return { ...new Battle({ desk, seed: 8, start: { blue: 0.56, orange: 0.3 } }).snapshot(), events: [] };
}

// 机に兵士を並べる。戦場が替わったら並べ直す
function parade(stage) {
  let shown = null;
  return {
    update(desk) {
      stage.near = false; // 左下の図は、試合の間だけ
      if (desk === shown) return;
      shown = desk;
      lineup(desk).then((frame) => { if (shown !== desk) return; stage.reset(); stage.push(frame); stage.marks = true; }).catch(() => {}); // 並べられなくても、準備はできる
    },
    end() { shown = null; stage.reset(); stage.marks = false; },
  };
}

// 題字・対戦カード・特別ルール・QR コードと名札・下のボタン。buttons は左から並べるので、進むボタンを最後に置く ／ state: 名前の下に出す、その側の文 ／ spot: QR コードと名札を置く所
function hall({ buttons, state, spot, more }) {
  const rules = h("p", { class: "today" }), cards = Object.fromEntries(SIDES.map((s) => [s, { name: h("b"), state: h("span", { class: "state", role: "status" }) }]));
  const side = (s) => h("div", { class: s }, cards[s].name, cards[s].state), card = h("section", { class: "paper card", "aria-label": "対戦カード" }, side("blue"), h("i", {}, "対"), side("orange"));
  const empty = h("div", { class: "empty" }, h("div", { "aria-hidden": "true" }, Array.from({ length: 6 }, () => h("i"))), h("p", {}, "ここに名札が並びます。だれも参加しなくても、このまま始められます。"));
  spot.el.className = "spot";
  return {
    el: h("div", { class: "foyer" }, h("h1", {}, "机上作戦"), card, rules, spot.el, empty, h("div", { class: "bar" }, buttons), more),
    update(view) {
      for (const s of SIDES) {
        const { name } = view.sides[s], c = cards[s]; c.name.textContent = name; c.name.style.setProperty("--size", nameSize(name));
        c.state.textContent = state(s, view); c.state.classList.toggle("ok", c.state.textContent === "準備完了");
      }
      const on = changedRules(TRICKS, view.tricks); rules.hidden = !on.length; fill(rules, h("b", {}, "今日の特別ルール"), on.map((x) => h("span", {}, x.name)));
    },
  };
}

// 試合の前。start: 試合を始めるボタン ／ why: 始められない理由 ／ settings: 設定の紙の中身 ／ seat: その側の準備の様子 ／ open: 設定を開いて始める
export function foyer({ stage, start, why, settings, spot, seat, open = false }) {
  const men = parade(stage), sheet = h("section", { class: "paper sheet", id: "foyer-settings", "aria-label": "設定" }, settings), gear = h("button", { type: "button", class: "btn big", "aria-controls": "foyer-settings", onclick: () => turn(sheet.hidden) });
  const turn = (on) => { sheet.hidden = !on; gear.textContent = on ? "設定を閉じる" : "設定"; gear.setAttribute("aria-expanded", String(on)); if (on) sheet.scrollTop = 0; };
  sheet.addEventListener("keydown", (e) => { if (e.key === "Escape") { turn(false); gear.focus(); } }); turn(open);
  const { el, update } = hall({ buttons: [why, gear, start], state: (s) => seat(s), spot, more: sheet });
  return { el, update(view) { men.update(view.desk.now); update(view); }, leave() { men.end(); } };
}

// 試合の後。次の試合（matchNo の次）の推しを聞き始めたら、結果の紙（paper）を、入場待ちの画面に1回だけ替える。結果へは、いつでも戻れる
// again: 次の試合を始めるボタン ／ back: 準備に戻る ／ busy(): 決着の場面や、作戦の答え合わせの途中 ／ onturn(): 替わった時
export function afterParty({ paper, again, back, spot, matchNo, busy, onturn }) {
  let done = false, last = null; const button = (text, onclick) => h("button", { type: "button", class: "btn big", onclick }, text);
  const turn = (on) => { el.hidden = !on; paper.hidden = on; onturn(); };
  const paperOf = button("結果を見る", () => turn(false)); // 「見せる」がまだなら、押す所が結果の紙にあると分かる文にする
  const { el, update } = hall({ buttons: [paperOf, button("準備に戻る", (e) => back(e.currentTarget)), again], state: (s, view) => `${view.wins[s]}勝`, spot }); el.hidden = true;
  return {
    el, update(view) { update(view); paperOf.textContent = view.answer && !view.answer.texts ? "結果と作戦の答え合わせ" : "結果を見る"; },
    // 観客席の様子が届くたびに呼ぶ。答え合わせなどが終わった時は、何も渡さずに呼ぶと、最後に届いた様子で決め直す
    asked(crowd = last) { last = crowd; const stay = crowd?.stay; if (done || busy() || stay?.id !== `fan-${matchNo + 1}` || stay.state !== "open") return; done = true; turn(true); },
    close() { if (!el.hidden) turn(false); },
  };
}
