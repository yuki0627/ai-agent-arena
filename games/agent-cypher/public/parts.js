// 参加者の画面と、みんなで見る画面の両方で使う部品。
import { robot } from "./arena.js";
import { RULE } from "./engine.js";
import { typeName } from "./presets.js";
import { COLORS, h } from "./util.js";

export const who = (v, id) => v.entrants.find((e) => e.id === id) ?? { id, name: "？", type: "standard" };
export const colorOf = (v, id) => { const i = v.match?.players.indexOf(id) ?? -1; return COLORS[i] ?? "#f2f0ea"; };
export const LETTER = "ABCDE";
const mine = (v, id) => (v.me?.id === id ? " mine" : "");

// 1戦の結果
export function resultTable(v, onDq) {
  return h("ol", { class: "result" }, v.match.rows.map((r) => {
    const e = who(v, r.id);
    return h("li", { class: `r${r.rank}${mine(v, r.id)}${r.dq ? " dq" : ""}`, vars: { c: colorOf(v, r.id) } }, h("b", { class: "place" }, r.rank), robot(e.type, colorOf(v, r.id), r.outAt === null ? 0 : 3),
      h("div", { class: "who" }, h("strong", {}, e.name), h("small", {}, `${typeName(e.type)}　${r.dq ? "反則" : r.outAt === null ? `生存 HP${r.hp}` : `${(r.outAt / 20).toFixed(1)}秒で脱落`}`), e.plan && h("q", {}, e.plan.text)),
      h("dl", {}, h("div", {}, h("dt", {}, "撃破"), h("dd", {}, r.kills)), h("div", {}, h("dt", {}, "与ダメージ"), h("dd", {}, r.damage)), v.cup && h("div", { class: "pt" }, h("dt", {}, "順位点"), h("dd", {}, r.points))),
      r.drawn && h("em", {}, "抽選で決定"), onDq && h("button", { type: "button", class: "mini", onclick: () => onDq(r.id, !r.dq) }, r.dq ? "反則を取り消す" : "反則にする"));
  }));
}
// 合計点の表
export function standings(v, rows, pass = 0) {
  return h("table", { class: "standings" }, h("thead", {}, h("tr", {}, ["順位", "名前", "順位点", "撃破", "与ダメージ"].map((t) => h("th", {}, t)))),
    h("tbody", {}, rows.map((r) => { const e = who(v, r.id); return h("tr", { class: `${r.place <= pass ? "pass" : ""}${mine(v, r.id)}` }, h("td", {}, r.place), h("td", {}, h("span", { class: "cell" }, robot(e.type, "#e8431a"), h("span", {}, h("strong", {}, e.name), r.drawn && h("em", {}, "抽選")))), h("td", { class: "big" }, r.points, h("small", {}, r.each.length > 1 ? r.each.join("+") : "")), h("td", {}, r.kills), h("td", {}, r.damage)); })));
}
export const groupsView = (v) => h("div", { class: "groups" }, v.cup.groups.map((g, i) => h("section", {}, h("h3", {}, `${LETTER[i]}組`), h("ul", {}, g.map((id) => { const e = who(v, id); return h("li", { class: mine(v, id) }, robot(e.type), h("span", {}, e.name)); })))));
export const lineup = (v, ids = v.match.players) => h("div", { class: "lineup still" }, ids.map((id, i) => { const e = who(v, id); return h("div", { class: `entry${mine(v, id)}`, vars: { c: COLORS[i % 4], n: i } }, robot(e.type, COLORS[i % 4]), h("b", {}, e.name), h("small", {}, typeName(e.type))); }));

export function tableView(v) {
  const c = v.cup, t = c.table;
  if (t.kind === "group") return [h("h2", {}, `予選 ${LETTER[t.group]}組 の合計`), standings(v, c.qual[t.group], 1), h("p", { class: "note" }, "1位は準決勝へ。2位は、全5組の2位のうち成績の良い3人が準決勝へ進みます。")];
  if (t.kind === "qualified") return [h("h2", {}, "準決勝へ進む8人"), h("div", { class: "eight" }, [...t.firsts, ...t.seconds].map((id, i) => { const e = who(v, id); return h("div", { class: `chip${mine(v, id)}` }, robot(e.type), h("span", {}, h("strong", {}, e.name), h("small", {}, i < 5 ? `${LETTER[i]}組 1位` : "2位の上位"))); })), h("h3", {}, "2位どうしの比較"), standings(v, t.race, 3)];
  if (t.kind === "finalists") return [h("h2", {}, "決勝へ進む4人"), lineup(v, c.finalists), h("div", { class: "two" }, c.semi.map((s, i) => h("section", {}, h("h3", {}, `準決勝 ${LETTER[i]}組`), standings(v, s.rows, 2))))];
  return [h("h2", {}, "決勝3戦の合計"), standings(v, c.final, 1)];
}
export function championView(v) {
  const e = who(v, v.cup.champion), fav = v.cup.favorites;
  return h("div", { class: "champion" }, robot(e.type, COLORS[2], 2), h("p", {}, "優勝"), h("h1", {}, e.name), e.plan && h("q", {}, e.plan.text), fav && h("p", { class: "fav" }, "人気賞　", fav.winners.length ? fav.winners.map((id) => h("b", {}, `${who(v, id).name}（${fav.count[id]}票）`)) : "投票がありませんでした"));
}
export function countdown(until, now) {
  const el = h("b", { class: "timer" }), tick = () => { if (!el.isConnected && el.dataset.seen) return; if (el.isConnected) el.dataset.seen = 1; const n = Math.max(0, Math.ceil((until - now()) / 1000)); el.textContent = n; el.classList.toggle("hurry", n <= 10); setTimeout(tick, 250); };
  tick(); return el;
}

// 30秒で分かる遊び方
export const howto = () => h("div", { class: "howto" },
  h("ol", {}, [["作戦を書く", "「敵が近ければ格闘する」のように、日本語で300字まで。始まったら見守るだけ。"], ["4機で戦う", `HPは${RULE.HP}、1戦${RULE.SECONDS}秒。${RULE.ZONE_START}秒から円が縮み、外にいると毎秒${RULE.ZONE_DAMAGE}ずつ減る。`], ["直してもう一度", "どの行の作戦がどれだけ働いたかを見て、書き直す。"]].map(([a, b]) => h("li", {}, h("strong", {}, a), h("span", {}, b)))),
  h("dl", {}, h("div", { class: "win" }, h("dt", {}, "勝ち"), h("dd", {}, "最後の1機になる。時間切れなら、撃破した数、残りHP、与えたダメージの順で決まる。")), h("div", { class: "lose" }, h("dt", {}, "負け"), h("dd", {}, "HPが0になると脱落。円の外にいるだけでもHPは減る。"))),
  h("details", {}, h("summary", {}, "もう少し詳しく"), h("ul", {}, ["能力は攻撃・速度・装甲・索敵・電力の5つ。それぞれ10〜30で、合計100になるように振り分ける。", `通常射撃は遠くまで届く。格闘は強いが、近づかないと当たらない。ミサイルは1戦${RULE.MISSILES}発。`, `攻撃を続けると熱がたまり、100で${RULE.OVERHEAT_SECONDS}秒間攻撃できない。`, "ダッシュは電力を使う。ダッシュ中は攻撃が当たらない。", `${RULE.ITEM_AT.join("秒と")}秒に、中央へ回復（HP${RULE.ITEM_HEAL}）が出る。出ているのは同時に1個まで。`, "灰色の壁は弾も視線もさえぎる。見失った敵の居場所は分からない。"].map((t) => h("li", {}, t)))));
