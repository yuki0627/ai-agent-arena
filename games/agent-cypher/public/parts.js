// 参加者の画面と、みんなで見る画面の両方で使う部品。
import { robot } from "./arena.js";
import { RULE, arenaOf } from "./engine.js";
import { candidates, typeName } from "./presets.js";
import { isAlways, ruleText } from "./rules.js";
import { CLIMB, FIELDS, LAST_NOTE, climbName } from "./shows.js";
import { play } from "./sound.js";
import { COLORS, button, calm, h } from "./util.js";

export const who = (v, id) => v.entrants.find((e) => e.id === id) ?? { id, name: "？", type: "standard" };
export const colorOf = (v, id) => { const i = v.match?.players.indexOf(id) ?? -1; return COLORS[i] ?? "#f2f0ea"; };
export const LETTER = "ABCDE";
const mine = (v, id) => (v.me?.id === id ? " mine" : "");

// 1戦の結果
export function resultTable(v) {
  return h("ol", { class: "result" }, v.match.rows.map((r) => {
    const e = who(v, r.id);
    return h("li", { class: `r${r.rank}${mine(v, r.id)}${r.dq ? " dq" : ""}`, vars: { c: colorOf(v, r.id) } }, h("b", { class: "place" }, r.rank), robot(e.type, colorOf(v, r.id), r.outAt === null || (r.rank === 1 && !r.dq) ? 0 : 3),
      h("div", { class: "who" }, h("strong", {}, e.name), h("small", {}, `${typeName(e.type)}　${r.dq ? "反則" : r.outAt === null ? `生存 HP${r.hp}` : `${(r.outAt / 20).toFixed(1)}秒で脱落`}`), e.plan && h("q", {}, e.plan.text)),
      h("dl", {}, h("div", {}, h("dt", {}, "撃破"), h("dd", {}, r.kills)), h("div", {}, h("dt", {}, "与ダメージ"), h("dd", {}, r.damage)), v.cup && h("div", { class: "pt" }, h("dt", {}, "順位点"), h("dd", {}, r.points ?? "？"))),
      r.drawn && h("em", {}, "抽選で決定"));
  }));
}
// 会場の画面の、1戦の結果。勝者を大きく見せ、ほかは一目で読める量にする。作戦の全文は、手元の画面で読める
export function hallResult(v) {
  const rows = v.match.rows, [top] = rows, e = who(v, top.id), c = colorOf(v, top.id), line = (r, big) => r.best?.share > 0 && h("div", { class: "best" }, h("small", {}, big ? `この一行で、与えたダメージの${r.best.share}%` : "効いた一行"), h("q", {}, r.best.text));
  const how = top.outAt === null ? `${top.kills ? `${top.kills}機を倒し、` : ""}HP${top.hp}で生き残った` : `${top.kills ? `${top.kills}機を倒し、` : ""}判定で1位`, now = v.cup && (v.match.stage === "決勝" ? v.cup.final : v.match.stage === "準決勝" ? v.cup.semi.find((s) => s.players.includes(top.id))?.rows : v.cup.qual.find((q) => q.some((r) => r.id === top.id)));
  return h("div", { class: "hallresult" },
    h("section", { class: "victor", vars: { c } }, robot(e.type, c, 2), h("div", {}, !top.dq && h("b", { class: "winword" }, "勝者"), h("h1", {}, top.dq ? "勝者なし" : e.name), h("p", {}, top.dq ? "全機が反則になった" : how), line(top, true), top.drawn && h("em", {}, "同じ成績だったので、抽選で決めました"))),
    h("ol", { class: "ranks" }, rows.map((r) => { const x = who(v, r.id), k = colorOf(v, r.id); return h("li", { class: `r${r.rank}${r.dq ? " dq" : ""}`, vars: { c: k } }, h("b", { class: "place" }, r.rank), robot(x.type, k, r.outAt === null || (r.rank === 1 && !r.dq) ? 0 : 3), h("div", {}, h("strong", {}, x.name), h("small", {}, r.dq ? "反則" : `${r.outAt === null ? "生き残り" : `${(r.outAt / 20).toFixed(1)}秒で脱落`}　${r.kills}機撃破`), r !== top && line(r)), v.cup && h("span", { class: "pts" }, r.points === undefined ? "？" : `+${r.points}`)); })),
    now?.length && now[0].each.length > 1 ? h("p", { class: "sofar" }, h("span", {}, "合計"), now.map((r) => h("b", {}, `${who(v, r.id).name} ${r.points}`))) : "");
}
// 決勝の最後の戦いの前に、まだ優勝できる機体。1位なら追いつける人だけを数える
export function contenders(v) {
  const f = v.cup?.final ?? []; if (!f.length || f[0].each.length !== 2) return [];
  const [win] = RULE.POINTS, low = RULE.POINTS.at(-1), lead = Math.max(...f.map((r) => r.points)); return f.filter((r) => r.points === lead || r.points + win >= lead + low).map((r) => r.id);
}
// 反則の操作。ふだんは畳んでおく
export const foulBox = (v, onDq) => h("details", { class: "foul" }, h("summary", {}, "反則があった時"), h("div", { class: "row" }, v.match.rows.map((r) => h("button", { type: "button", class: "mini", onclick: () => onDq(r.id, !r.dq) }, `${who(v, r.id).name}${r.dq ? "の反則を取り消す" : "を反則にする"}`))));
// 合計点の表
// 合間の画面の機体の色。直前の戦いに出た機体は、その時の色のまま。ほかは、組の中の並びで分ける
export const tint = (v, id) => { if (v.match?.players.includes(id)) return colorOf(v, id); for (const g of [v.cup?.finalists, ...(v.cup?.semi ?? []).map((s) => s.players), ...(v.cup?.groups ?? [])]) { const i = g?.indexOf(id) ?? -1; if (i >= 0) return COLORS[i % 4]; } return COLORS[0]; };
export function standings(v, rows, pass = 0, to = "") { // to は、進む人の名前の横に付ける札
  return h("table", { class: "standings" }, h("thead", {}, h("tr", {}, ["順位", "名前", "順位点", "撃破", "与ダメージ"].map((t) => h("th", {}, t)))),
    h("tbody", {}, rows.map((r) => { const e = who(v, r.id); return h("tr", { class: `${r.place <= pass ? "pass" : ""}${mine(v, r.id)}`, vars: { c: tint(v, r.id) } }, h("td", {}, r.place), h("td", {}, h("span", { class: "cell" }, robot(e.type, tint(v, r.id)), h("span", {}, h("strong", {}, e.name), r.drawn && h("em", {}, "抽選")), to && r.place <= pass && h("i", { class: "goes" }, to))), h("td", { class: "big" }, r.points, h("small", {}, r.each.length > 1 ? r.each.join("+") : "")), h("td", {}, r.kills), h("td", {}, r.damage)); })));
}
export const groupsView =(v) => h("div", { class: "groups" }, v.cup.groups.map((g, i) => h("section", {}, h("h3", {}, `${LETTER[i]}組`), h("ul", {}, g.map((id, j) => { const e = who(v, id); return h("li", { class: mine(v, id), vars: { c: COLORS[j] } }, robot(e.type, COLORS[j]), h("span", {}, e.name)); })))));
// note(id) は、名前の下に足す1行
// 決勝の戦場の案内。上から見た小さな図に、壁と出発位置を描く。slots を渡すと、出発位置を機体の色で塗る
export function fieldCard(id, slots, head = "この戦いは") {
  if (!FIELDS[id]) return "";
  const { walls, spawns } = arenaOf(id), c = h("canvas", { width: 220, height: 220, role: "img", "aria-label": `${FIELDS[id].name}の図` }), x = c.getContext("2d"), P = (n) => 110 + n * 3.6;
  x.fillStyle = "#33333b"; x.beginPath(); x.arc(110, 110, 106, 0, 7); x.fill(); x.strokeStyle = "#ff5a2c"; x.lineWidth = 6; x.stroke();
  x.fillStyle = "#c9c3b8"; for (const w of walls) x.fillRect(P(w.x - w.w), P(w.y - w.h), w.w * 7.2, w.h * 7.2);
  spawns.forEach((p, s) => { x.fillStyle = slots ? COLORS[slots.indexOf(s)] : "#fff"; x.strokeStyle = "#0c0c10"; x.lineWidth = 4; x.beginPath(); x.arc(P(p.x), P(p.y), 13, 0, 7); x.stroke(); x.fill(); });
  return h("div", { class: "fieldcard" }, c, h("div", {}, h("small", {}, head), h("b", {}, FIELDS[id].name), h("span", {}, FIELDS[id].note), h("em", {}, LAST_NOTE)));
}
export const lineup = (v,ids = v.match.players, note = (id) => typeName(who(v, id).type)) => h("div", { class: "lineup still" }, ids.map((id, i) => { const e = who(v, id); return h("div", { class: `entry${mine(v, id)}`, vars: { c: COLORS[i % 4], n: i } }, robot(e.type, COLORS[i % 4]), h("b", {}, e.name), h("small", {}, note(id))); }));

export function tableView(v) {
  const c = v.cup, t = c.table;
  if (t.kind === "group") return [h("h2", {}, `予選 ${LETTER[t.group]}組 の合計`), standings(v, c.qual[t.group], c.groups.length > 2 ? 1 : 2, c.groups.length > 2 ? "準決勝へ" : "決勝へ"), h("p", { class: "note" }, `${c.groups.length > 2 ? "1位は準決勝へ。2位は、全5組の2位のうち合計の順位点が高い3人が準決勝へ進みます。" : "上位の2人が決勝へ進みます。"}順位点は、1戦ごとに1位から順に${RULE.POINTS.join("・")}点。`)];
  if (t.kind === "qualified") return [h("h2", {}, "準決勝へ進む8人"), h("div", { class: "eight" }, [...t.firsts, ...t.seconds].map((id, i) => { const e = who(v, id); return h("div", { class: `chip${mine(v, id)}` }, robot(e.type, tint(v, id)), h("span", {}, h("strong", {}, e.name), h("small", {}, i < 5 ? `${LETTER[i]}組 1位` : "2位の上位"))); })), h("h3", {}, "2位どうしの比較"), standings(v, t.race, 3, "準決勝へ")];
  if (t.kind === "finalists" && !v.me) { // 会場の画面では、4機を大きく。細かい表は手元の画面で読める
    const from = c.semi.length ? c.semi.map((s) => s.rows) : c.qual, word = (id) => { const i = from.findIndex((g) => g.some((r) => r.id === id)), r = from[i].find((x) => x.id === id); return `${c.semi.length ? "準決勝" : "予選"}${LETTER[i]}組 ${r.place}位　${r.points}点　${r.kills}機撃破`; };
    return [h("h2", { class: "huge" }, "決勝へ進む4機"), lineup(v, c.finalists, word)];
  }
  if (t.kind === "finalists") return [h("h2", {}, "決勝へ進む4人"), lineup(v, c.finalists), h("div", { class: "two" }, (c.semi.length ? c.semi.map((s) => s.rows) : c.qual).map((rows, i) => h("section", {}, h("h3", {}, `${c.semi.length ? "準決勝" : "予選"} ${LETTER[i]}組`), standings(v, rows, 2))))];
  return [];
}
// 表彰。優勝者と、決勝3戦の合計点は、ここで初めて見せる。練習機が優勝した時は、人の中の最高順位もたたえる
// 予想の名人 → 人気賞 → 優勝の順に、実況に合わせて出す。後から開いた画面では、もう発表した物は最初から見える
// 中身は、発表の時刻が来てからサーバーが送る（view.js）。届いた物から足していく
export function championView(first, now) {
  // 発表までは、決勝の4機を影だけで見せておく
  const four = first.cup.finalists?.length ? first.cup.finalists : first.match?.players ?? [], shades = h("div", { class: "shades", "aria-hidden": "true" }, four.map((id) => robot(who(first, id).type, COLORS[2], 2)));
  const teaser = h("p", { class: "teaser" }, "表彰"), prizes = h("div", { class: "prizes" }), el = h("div", { class: "champion" }, teaser, shades, prizes), shown = new Set();
  const prize = (label, ...x) => h("p", { class: "fav" }, h("span", {}, label), ...x), drum = (first.cup.award?.drum ?? Infinity) - now();
  // 発表の直前（drum）からは「優勝は？」。途中から開いた画面では、もう過ぎた予約をせず、最初からそう出す。優勝が先に決まっていた時は drum が無く、溜めない
  let final = drum <= 0; if (final) teaser.textContent = "優勝は？"; else if (drum < Infinity) setTimeout(() => { final = true; teaser.textContent = "優勝は？"; }, drum);
  const tell = (v, key, make) => { if (!v.cup[key] || shown.has(key)) return; shown.add(key); for (const x of make(v, v.cup)) if (v !== first) x.classList.add("told"); if (v !== first) play(key === "champion" ? "champion" : "reveal"); };
  // 決勝の点を伏せていた時。2戦目までの点を積んだ棒に、3戦目の点を、下の順位から1人ずつ足す
  const board = h("ol", { class: "race" }), opened = new Set(); let race = false;
  const grow = (v) => {
    const r = v.cup.race; if (!r?.on) return;
    if (!race) { race = true; shades.remove(); if (!final) teaser.textContent = "決勝3戦目の点は？"; board.replaceChildren(...r.rows.map(({ id, each }) => h("li", { "data-id": id }, h("b", { class: "place" }, ""), robot(who(v, id).type, tint(v, id)), h("strong", {}, who(v, id).name), h("div", { class: "track" }, each.map((n, i) => h("i", { vars: { n }, title: `${i + 1}戦目` }, n)), h("i", { class: "shut" }, "？")), h("em", {}, each.reduce((a, b) => a + b, 0))))); el.append(board, h("p", { class: "note legend" }, "左から、1戦目・2戦目・3戦目の順位点")); }
    for (const li of board.children) { const x = r.open[li.dataset.id]; if (!x || opened.has(li.dataset.id)) continue; opened.add(li.dataset.id); li.className = `open p${x.place}`; li.querySelector(".place").textContent = `${x.place}位`; li.querySelector(".shut").replaceWith(h("i", { class: "now", vars: { n: x.last } }, x.last)); li.querySelector("em").textContent = x.points; if (v !== first && x.place > 2) play("reveal"); }
    if (r.tie && !el.querySelector(".tie")) board.after(h("p", { class: "note tie" }, `同じ点が並んだので、${r.tie}で優勝が決まりました。`));
  };
  const update = (v) => {
    grow(v);
    tell(v, "seers", (_, { seers: s }) => { const p = prize("予想の名人", s.ids.slice(0, 3).map((id) => h("b", {}, who(v, id).name)), `${s.ids.length > 3 ? `ほか${s.ids.length - 3}人　` : ""}${s.count}戦的中`); prizes.prepend(p); return [p]; });
    if (v.cup.favorites?.winners.length) tell(v, "favorites", (_, { favorites: f }) => { const p = prize("人気賞", f.winners.map((id) => h("b", {}, `${who(v, id).name}（${f.count[id]}票）`))); prizes.append(p); return [p]; });
    tell(v, "champion", () => { const c = crown(v, prize), finals = h("details", { class: "finals" }, h("summary", {}, "決勝3戦の合計"), standings(v, v.cup.final, 1)); el.classList.add("crowned"); el.style.setProperty("--c", tint(v, v.cup.champion)); teaser.replaceWith(c); shades.remove(); if (!race) el.append(finals); board.append(...[...board.children].sort((a, b) => v.cup.race.open[a.dataset.id].place - v.cup.race.open[b.dataset.id].place)); return [c]; }); // 発表が終わったら、順位の順に並べ直す
  };
  return { el, update };
}
function crown(v, prize) {
  const e = who(v, v.cup.champion), best = e.bot ? bestPerson(v) : null;
  return h("div", { class: "crown" }, !calm() && h("div", { class: "confetti", "aria-hidden": "true" }, Array.from({ length: 60 }, (_, i) => h("i", { vars: { x: `${(i * 37) % 100}%`, d: `${((i * 53) % 40) / 10}s`, s: `${3 + (i % 5) * 0.6}s`, c: COLORS[i % 4] } }))),
    robot(e.type, tint(v, e.id), 2), h("p", {}, "優勝"), h("h1", { vars: { n: Math.max(4, [...e.name].length) } }, e.name), e.plan && h("q", {}, e.plan.text), best && prize("参加者の最高成績", h("b", {}, `${who(v, best.id).name}（${best.text}）`)));
}
// 投票の手がかり。その機体が、準決勝までに何をしたか
export function feat(v, id) {
  const c = v.cup, all = [...c.qual, ...c.semi.map((s) => s.rows)].flat().filter((r) => r.id === id), kills = all.reduce((n, r) => n + r.kills, 0), damage = all.reduce((n, r) => n + r.damage, 0);
  if (!all.length) return ""; // 決勝だけの大会。決勝の成績は、表彰まで伏せている
  return `${c.finalists?.includes(id) ? "決勝進出　" : all.length > 1 ? "準決勝進出　" : ""}${kills ? `${kills}機を撃破` : `与ダメージ${damage}`}`;
}
function bestPerson(v) {
  const c = v.cup, person = (id) => !who(v, id).bot, final = c.final.find((r) => person(r.id));
  if (final) return { id: final.id, text: `決勝${final.place}位` };
  const semi = c.semi.flatMap((s) => s.rows).filter((r) => person(r.id)).sort((a, b) => b.points - a.points || b.kills - a.kills || b.damage - a.damage)[0];
  if (semi) return { id: semi.id, text: `準決勝${semi.place}位` };
  const qual = c.qual.flat().filter((r) => person(r.id)).sort((a, b) => b.points - a.points || b.kills - a.kills || b.damage - a.damage)[0];
  return qual && { id: qual.id, text: `予選${qual.place}位` };
}
// 投票の候補。本人の画面では、自分を除く
export const nominees = (v, me) => candidates(v.entrants).filter((e) => e.id !== me);

// 負けた時の、次に直す所を1つだけ。row は結果の1行、used は { rules, ticks, shade }。shade は、行ごとに、当てはまったのに先を越された相手の行
export function advice(row, used) {
  if (!row || !used || row.dq) return null;
  const total = used.ticks.reduce((a, b) => a + b, 0) || 1, idle = used.rules.findIndex((r, i) => !used.ticks[i + 1] && (used.shade?.[i] ?? -1) >= 0 && !isAlways(r)), text = (i) => `${i + 1}行目「${ruleText(used.rules[i]).split(" → ")[0]}」`;
  if (idle >= 0 && row.rank !== 1) return `${text(idle)}は、一度も使われませんでした。${text(used.shade[idle])}が先に当てはまるからです。${idle + 1}行目の文を、${used.shade[idle] + 1}行目より前に書くと使われます。`;
  if (row.rank === 1) return "この作戦で勝てました。次は、使われた時間が短い行を入れ替えて試せます。";
  // もう書いてある行は勧めない。書いてあるのに効かなかった時は、位置か数字を変える話にする
  const line = (f) => used.rules.findIndex(f), when = (r, ...k) => r.when.some((c) => k.includes(c.kind)), does = (r, ...k) => k.includes(r.do), flee = (r) => does(r, "retreat", "dash_away", "hide"), shoot = line((r) => does(r, "shoot") && !when(r, "hp_below", "enemy_hp_below")), safe = line((r) => when(r, "hp_below") && flee(r)), run = line(flee);
  if (row.damage < 10) return shoot < 0 ? "ほとんど攻撃できませんでした。「敵が見えたら撃つ」を足してみてください。" : run >= 0 && run < shoot ? `ほとんど攻撃できませんでした。${text(shoot)}を、${run + 1}行目より前に書いてみてください。` : line((r) => does(r, "approach", "dash_in")) < 0 ? "ほとんど攻撃できませんでした。「敵が遠ければ近づく」を足してみてください。" : "ほとんど攻撃できませんでした。能力の「索敵」を上げると、敵を早く見つけられます。";
  if (row.outAt !== null && row.outAt < 25 * 20) { const at = `${Math.round(row.outAt / 20)}秒で脱落しました。`; return safe < 0 ? `${at}「HPが40以下なら敵から離れる」を、上の方に書いてみてください。` : safe > 1 ? `${at}${text(safe)}を、もっと上に書いてみてください。` : line((r) => when(r, "incoming")) < 0 ? `${at}「弾が飛んできたら横へダッシュする」を足してみてください。` : `${at}能力の「装甲」を上げると、受けるダメージが減ります。`; }
  if (used.ticks[0] / total > 0.5) return shoot < 0 ? "半分より長い時間、書いた行がどれも使えず、標準の動きをしていました。「敵が見えたら撃つ」のような、敵が見える時の行を足してみてください。" : line((r) => does(r, "melee")) < 0 ? "半分より長い時間、書いた行がどれも使えず、標準の動きをしていました。「敵が近ければ格闘する」を足してみてください。" : "半分より長い時間、書いた行がどれも使えず、標準の動きをしていました。行の条件をゆるめると、書いた作戦が使われる時間が増えます。";
  const more = [[(r) => r.target === "weak" || when(r, "enemy_hp_below"), "「弱った敵がいれば弱った敵を撃つ」"], [(r) => does(r, "missile"), "「敵が遠ければミサイルを撃つ」"], [(r) => does(r, "melee"), "「敵が近ければ格闘する」"], [(r) => does(r, "get_item"), "「HPが50以下で回復があれば取りに行く」"], [(r) => when(r, "alive_at_most", "zone_shrinks"), "「残り2機なら近づきながら撃つ」"]].find(([f]) => line(f) < 0);
  return more ? `倒しきれずに終わりました。${more[1]}を足してみてください。` : "倒しきれずに終わりました。能力の「攻撃」を上げると、1発のダメージが増えます。";
}

// 勝者の予想。出番でない人だけが選べる
export function guessBox(v, send) {
  const g = v.cup?.guess; if (!g || g.players.includes(v.me.id)) return null;
  const mine = v.me.guess; if (v.phase === "result" && !mine && v.me.call) return null; // 最終対決の予想だけをした人には、その答え合わせ（callNews）だけを出す
  if (v.phase === "battle" && mine) return h("p", { class: "callout picked", vars: { c: colorOf(v, mine) } }, `あなたの予想　${who(v, mine).name}`);
  if (!g.open) return h("p", { class: "callout" }, v.phase === "result" && mine ? (v.match.rows[0].id === mine && !v.match.rows[0].dq ? [h("span", {}, "予想が当たり！"), h("small", {}, `これまで${v.me.hits}戦的中`)] : `予想は外れ（${who(v, mine).name}）`) : mine ? `あなたの予想　${who(v, mine).name}` : "この戦いは予想していません");
  return h("section", { class: "guess" }, h("h3", {}, "次の勝者を予想する"), h("div", { class: "votes" }, g.players.map((id, i) => { const e = who(v, id), b = button("", "votebtn", () => send(id)); b.append(robot(e.type, COLORS[i]), h("span", {}, e.name)); b.setAttribute("aria-pressed", String(mine === id)); return b; })), h("p", { class: "note" }, mine ? "始まるまで選び直せます。" : "一番多く当てた人は、表彰の画面に名前が出ます。"));
}
// 決勝の最終対決が始まった時に、見ている人の手元へ出す「どっちが勝つ？」。bots は残った2機の id
export function callBox(v, bots, open, send) {
  if (bots.includes(v.me.id)) return null;
  const mine = v.me.call; if (!open) return mine && h("p", { class: "callout picked", vars: { c: colorOf(v, mine) } }, `最終対決の予想　${who(v, mine).name}`);
  return h("section", { class: "calling" }, h("h3", {}, mine ? "まだ変えられる！" : "どっちが勝つ？"), h("div", { class: "votes" }, bots.map((id) => { const e = who(v, id), b = button("", "votebtn", () => send(id)); b.style.setProperty("--c", colorOf(v, id)); b.append(robot(e.type, colorOf(v, id)), h("span", {}, e.name)); b.setAttribute("aria-pressed", String(mine === id)); return b; })));
}
// 最終対決の予想の、本人への答え合わせ。脱落した出場者にも出す
export function callNews(v) { const id = v.me.call, [top] = v.match.rows; return id ? h("p", { class: "callout" }, top.id === id && !top.dq ? "最終対決の予想が当たり！" : `最終対決の予想は外れ（${who(v, id).name}）`) : null; }
// 結果の画面に出す、予想の答え合わせと、声援を一番集めた機体。voices は { ids, n }。同じ数なら全部の機体を出す
const some = (v, ids) => `${ids.slice(0, 6).map((id) => who(v, id).name).join("・")}${ids.length > 6 ? ` ほか${ids.length - 6}人` : ""}`;
export function crowdNews(v, voices) {
  const g = v.cup?.guess, line = (title, total, right) => total > 0 && h("p", {}, h("span", {}, title), h("b", {}, right.length ? `${total}人中${right.length}人が的中` : `${total}人、全員はずれ！`), right.length ? h("em", {}, some(v, right)) : "");
  const rows = [g && line("始まる前の予想", g.total, g.right ?? []), g && line("最終対決の予想", g.calls, g.called ?? []), voices?.n > 0 && h("p", {}, h("span", {}, "声援が一番多かった"), voices.ids.map((id) => h("b", { class: "loud", vars: { c: colorOf(v, id) } }, who(v, id).name)), h("em", {}, `${voices.n}回`))].filter(Boolean);
  return rows.length ? h("section", { class: "crowdnews" }, rows) : "";
}
// 合計の画面に出す、予想の当たり数の上位
export const guessRace = (v) => (v.cup?.guessRace?.length ? h("p", { class: "guessrace" }, h("span", {}, "予想の名人は誰だ"), v.cup.guessRace.map((x) => h("b", { class: mine(v, x.id) }, `${x.place}位 ${who(v, x.id).name}`, h("small", {}, `${x.hits}戦的中`)))) : "");
// みんなで見る画面に出す、会場の予想の数
export const guessCount = (v) => { const g = v.cup?.guess, n = g ? Object.values(g.count).reduce((a, b) => a + b, 0) : 0; return n ? h("p", { class: "crowd" }, h("span", {}, "会場の予想"), g.players.map((id, i) => h("b", { vars: { c: COLORS[i] } }, `${who(v, id).name} ${g.count[id]}`))) : ""; };
export function countdown(until, now) {
  let early = 0; // 画面に載る前に作るので、最初の数回は待つ。載らないまま場面が変わったら終わる
  const el = h("b", { class: "timer" }), tick = () => { if (!el.isConnected && (el.dataset.seen || ++early > 4)) return; if (el.isConnected) el.dataset.seen = 1; const n = Math.max(0, Math.ceil((until - now()) / 1000)); if (n !== Number(el.textContent) && n > 0 && n <= 10) play("tock"); el.textContent = n; el.classList.toggle("hurry", n <= 10); setTimeout(tick, 250); };
  tick(); return el;
}

// 一人で遊ぶ時の勝ち抜きの進み具合。at はいまの戦場、won はその戦いで1位になったか（結果の画面だけ）
export function climbView({ at, lap }, won = null) {
  const next = at + 1, last = next === CLIMB.length;
  const says = won === null ? (at ? `次は「${climbName(at)}」。1位になると${last ? "制覇" : "次へ進む"}` : "1位になると、次の戦場へ進む") : won ? (last ? "4つの戦場を制覇！" : `「${climbName(next)}」へ進める！`) : `1位になると、${last ? "4つの戦場を制覇" : `次の「${climbName(next)}」へ進める`}`;
  return h("section", { class: `climb${won ? " up" : ""}` }, h("b", {}, lap > 1 ? `勝ち抜き ${lap}周目` : "勝ち抜き"), h("ol", {}, CLIMB.map((_, i) => h("li", { class: i < at || (won && i === at) ? "done" : i === at ? "here" : "" }, climbName(i)))), h("p", {}, says));
}
// 30秒で分かる遊び方
export const howto = () => h("div", { class: "howto" },
  h("ol", {}, [["作戦を書く", "「敵が近ければ格闘する」のように、日本語で300字まで。始まったら見守るだけ。"], ["4機で戦う", `HPは${RULE.HP}、1戦${RULE.SECONDS}秒。敵を倒すとHPが${RULE.KILL_HEAL}回復する。${RULE.ZONE_START}秒から円が縮み、外にいると毎秒${RULE.ZONE_DAMAGE}ずつ減る。`], ["直してもう一度", "どの行の作戦がどれだけ働いたかを見て、書き直す。"]].map(([a, b]) => h("li", {}, h("strong", {}, a), h("span", {}, b)))),
  h("dl", {}, h("div", { class: "win" }, h("dt", {}, "勝ち"), h("dd", {}, "最後の1機になる。時間切れなら、撃破した数、残りHP、与えたダメージの順で決まる。")), h("div", { class: "lose" }, h("dt", {}, "負け"), h("dd", {}, "HPが0になると脱落。円の外にいるだけでもHPは減る。"))),
  h("details", {}, h("summary", {}, "もう少し詳しく"), h("ul", {}, ["能力は攻撃・速度・装甲・索敵・電力の5つ。それぞれ10〜30で、合計100になるように振り分ける。", `通常射撃は遠くまで届く。格闘は強いが、近づかないと当たらない。ミサイルは1戦${RULE.MISSILES}発（最終対決では、使い切っていれば1発だけ戻る）。`, `攻撃を続けると熱がたまり、100で${RULE.OVERHEAT_SECONDS}秒間攻撃できない。`, `円が縮み始めた後に残り2機になると、一騎打ち。攻撃が${RULE.LAST_ATTACK}倍になる。熱がいっぱいになると、過熱する代わりに、次の射撃か格闘が大技になる（ミサイルは変わらない）。敵を倒して残った機体は、大技を1発持って始まる。`, "ダッシュは電力を使う。ダッシュ中は攻撃が当たらない。", `${RULE.ITEM_AT.join("秒と")}秒に、中央へ回復（HP${RULE.ITEM_HEAL}）が出る。出ているのは同時に1個まで。`, "灰色の壁は弾も視線もさえぎる。見失った敵の居場所は分からない。ただし、決勝と、勝ち抜きの2つ目からの戦場では、残り2機になると、「敵を探す」で見えない相手の方へまっすぐ向かう。", `「壁に隠れる」を使えるのは、1戦で合計${RULE.HIDE_SECONDS}秒まで。敵を倒した時の回復は最大${RULE.KILL_HEAL}で、最後の1機を倒した時は回復しない。`, "書いた行がどれも使えない時（条件に当てはまらない、敵が見えないなど）は、標準の動きをする。近い敵は殴り、見える敵は撃ち、いなければ中央へ向かう。"].map((t) => h("li", {}, t)))));
