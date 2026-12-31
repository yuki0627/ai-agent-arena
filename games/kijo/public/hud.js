// 試合中の表示。上に人数・時間・優勢、下に道具か作戦、広い画面では左右に両軍のくわしい様子。
import { ITEM, KIND, SIDE_NAME, fill, h, icon } from "./util.js";
import { dist } from "./shared/battlefield.js";
import { FRAG, RULES, SIDES } from "./shared/rules.js";

const clock = (s) => { const n = Math.max(0, Math.ceil(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };

export function hud({ me, voice, onarm, onmute }) {
  const el = {}, team = {};
  for (const s of SIDES) {
    el[s] = { name: h("b", {}), left: h("strong", {}, String(RULES.soldiers)) };
    const t = (team[s] = { name: h("h2", {}), kind: h("p", { class: "kind" }), left: h("strong", {}, String(RULES.soldiers)), men: h("ol", { class: "men" }), items: h("ul", { class: "items" }), wins: h("p", { class: "wins" }) });
    t.el = h("aside", { class: `team ${s}`, "aria-label": `${SIDE_NAME[s]}軍` }, t.name, t.kind, h("p", { class: "left" }, t.left, "人"), t.men, t.items, t.wins);
  }
  const time = h("time", {}), share = h("i", {}), lead = h("p", { class: "lead" }), feed = h("p", { class: "feed", role: "status" });
  let sound = true;
  const mute = h("button", { type: "button", class: "mute", "aria-pressed": "false", onclick: () => { sound = !sound; mute.textContent = sound ? "音 入" : "音 切"; mute.setAttribute("aria-pressed", String(!sound)); onmute(sound); } }, "音 入");
  const top = h("header", { class: "top" }, h("div", { class: "score" }, h("p", { class: "blue" }, el.blue.name, el.blue.left), time, h("p", { class: "orange" }, el.orange.left, el.orange.name)), h("div", { class: "share", role: "img", "aria-label": "優勢" }, share), lead);

  const tools = Object.fromEntries(Object.keys(ITEM).map((k, i) => {
    const n = h("b", {}, String(RULES.items[k])), b = h("button", { type: "button", class: "tool", "aria-pressed": "false", title: `キー ${i + 1}`, onclick: () => onarm(k) }, icon(k), h("span", {}, ITEM[k]), n);
    return [k, { b, n }];
  }));
  const bar = h("div", { class: "tools" }, Object.values(tools).map((t) => t.b)), aim = h("p", { class: "aim" }), orders = h("ol", { class: "orders" }), both = h("div", { class: "both" });
  const bottom = h("footer", { class: "bottom" }, feed, aim, bar, orders, both, h("div", { class: "sounds" }, voice, mute));
  let human = false, readyAt = 0, plan = null, feedTimer = 0, last = null;

  const say = (text, tone = "") => { feed.textContent = text; feed.className = `feed show ${tone}`; clearTimeout(feedTimer); feedTimer = setTimeout(() => { feed.className = "feed"; }, 2200); };
  const itemRow = (items) => Object.keys(ITEM).map((k) => h("li", { "aria-label": `${ITEM[k]} 残り${items[k]}` }, icon(k), h("span", {}, ITEM[k]), h("i", { class: "dots" }, Array.from({ length: RULES.items[k] }, (_, i) => h("i", { class: i < items[k] ? "on" : "" })))));

  return {
    top, bottom, blue: team.blue.el, orange: team.orange.el, say,
    arm(tool) { for (const [k, t] of Object.entries(tools)) t.b.setAttribute("aria-pressed", String(k === tool)); if (tool) say({ frag: "投げる場所を押す", smoke: "煙を出す場所を押す", wall: "置く場所を押す。横に引くと向きが決まる" }[tool]); },

    state(view) {
      for (const s of SIDES) {
        const p = view.sides[s], away = p.kind === "human" && !p.here;
        el[s].name.textContent = team[s].name.textContent = p.name;
        team[s].kind.textContent = away ? "接続が切れています" : p.kind === "ai" ? "AIが作戦どおりに指揮" : p.kind === "human" ? "人が指揮" : KIND[p.kind];
        team[s].wins.textContent = `この部屋で ${view.wins[s]}勝`;
      }
      human = !!me && view.sides[me].kind === "human";
      plan = me && view.sides[me].kind === "ai" ? view.mine.plan : null;
      bar.hidden = aim.hidden = !human; orders.hidden = !plan; both.hidden = human || !!plan;
    },

    begin() { readyAt = 0; last = null; feed.className = "feed"; this.mine({ aim: { readyAt: 0 }, log: [] }); },

    // 本人にだけ届く、狙い撃ちの準備と、動いた条件
    mine({ aim: a, log }) {
      readyAt = a.readyAt;
      if (plan) fill(orders, plan.rules.map((r, i) => { const hits = log.filter((l) => l.rule === i); return h("li", { class: hits.length ? "done" : "" }, h("span", {}, r.when), h("b", {}, r.do), hits.length > 0 && h("em", {}, `${hits.at(-1).at}秒`)); }));
    },

    frame(f, stage) {
      const left = {}, hp = {};
      for (const [i, s] of SIDES.entries()) {
        const men = f.units.filter((u) => u[1] === i);
        left[s] = men.filter((u) => u[8] > 0).length; hp[s] = men.reduce((n, u) => n + u[8], 0);
        el[s].left.textContent = team[s].left.textContent = left[s];
        const key = JSON.stringify([men.map((u) => u[8]), f.items[s]]);
        if (team[s].key === key) continue;
        team[s].key = key;
        fill(team[s].men, men.map((u, n) => h("li", { class: u[8] ? "" : "down", "aria-label": `${n + 1}番 体力${u[8]}` }, h("b", {}, String(n + 1)), h("i", { class: "hp" }, Array.from({ length: RULES.hp }, (_, k) => h("i", { class: k < u[8] ? "on" : "" }))))));
        fill(team[s].items, itemRow(f.items[s]));
        fill(both, SIDES.map((x) => h("ul", { class: `items ${x}` }, itemRow(f.items[x]))));
      }
      time.textContent = clock(RULES.timeLimit - f.t); time.classList.toggle("hurry", RULES.timeLimit - f.t <= 20);
      const ratio = hp.blue / (hp.blue + hp.orange || 1);
      share.style.width = `${ratio * 100}%`;
      const gap = left.blue - left.orange || hp.blue - hp.orange;
      lead.textContent = gap === 0 ? "互角" : `${SIDE_NAME[gap > 0 ? "blue" : "orange"]}が${Math.abs(ratio - 0.5) > 0.16 ? "優勢" : "少し優勢"}`;
      if (human) {
        for (const [k, t] of Object.entries(tools)) { t.n.textContent = f.items[me][k]; t.b.disabled = !f.items[me][k]; }
        const wait = Math.ceil(readyAt - f.t);
        aim.textContent = stage.aim?.foe ? "輪が重なったら、もう一度押す" : wait > 0 ? `狙い撃ちまで ${wait}秒` : "敵を押して狙い撃ち"; aim.classList.toggle("ready", wait <= 0);
      }
      last = f;
    },

    event(name, { unit, args, id }, stage) {
      if (name === "throw") {
        const g = last?.nades.find((n) => n[0] === args[0]), danger = me && args[1] === "frag" && unit?.side !== me && g && stage.list(me).some((u) => dist(u, { x: g[5], z: g[6] }) < FRAG.radius + 0.06);
        if (danger) say("手榴弾！ 赤い輪から逃げろ", "warn"); else if (unit) say(`${SIDE_NAME[unit.side]}軍が${ITEM[args[1]]}を使った`, unit.side);
      } else if (name === "wall") say(`${SIDE_NAME[args[0]]}軍が土のうを積み始めた`, args[0]);
      else if (name === "die" && unit) say(`${SIDE_NAME[unit.side]}軍の${unit.number}番が倒れた`, unit.side === "blue" ? "orange" : "blue");
    },
  };
}
