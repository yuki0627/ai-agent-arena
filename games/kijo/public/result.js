// 結果の紙。いちばん上に勝敗と「勝負を分けたこと」、その下に倒れた順番、両軍の作戦と効いた決まり、数字の表（たたんである）。
import { ITEM, KIND, SIDE_NAME, count, h, icon, shelf } from "./util.js";
import { ladderRow, rivalOf } from "./ladder.js";
import { earned } from "./shared/answer.js";
import { detailsOf, review } from "./shared/review.js";
import { RULES, SIDES, other } from "./shared/rules.js";

const CAUSE = { frag: ["frag", "手榴弾"], snipe: ["scope", "狙い撃ち"], shot: ["shot", "銃"] };
const ENDED = (last) => (last.early ? "にらみ合いで判定" : "時間切れ");
const WHY = { wipeout: (won) => `${SIDE_NAME[other(won)]}軍が全滅`, soldiers: (won, last) => `${ENDED(last)}。残った人数の差`, hp: (won, last) => `${ENDED(last)}。残った体力の差`, draw: (won, last) => (last.left.blue ? "時間切れ。人数も体力も同じ" : "同時に全滅") };

export const titleOf = ({ last, sides }, me) => (!last.winner ? "引き分け" : !me ? `${sides[last.winner].name}の勝ち` : last.winner === me ? "勝利！" : "敗北");

// 倒れた順番を、時間の線の上に並べる
function timeline(last) {
  if (!last.falls?.length) return null;
  const falls = [...last.falls, ...(last.rescue ? [{ ...last.rescue, back: true }] : [])].sort((a, b) => a.t - b.t); // ピンセットで戻った兵士は、もう一度倒れることがあるので、戻った時も並べる
  const what = (f) => (f.back ? "ピンセットで復帰" : CAUSE[f.cause]?.[1] ?? "");
  const lanes = []; // 近い時刻に倒れた印は、重ならないように上へずらす
  const wide = innerWidth < 560 ? 17 : 11; // 印1つの幅（線の長さに対する割合）
  const lane = (at) => { let i = 0; while (lanes[i] > at - wide) i++; lanes[i] = at; return i; };
  const marks = falls.map((f) => { const at = (f.t / Math.max(last.time, 1)) * 100; return h("span", { class: `mark ${f.side}${f.back ? " back" : ""}`, style: `left:${at}%;--lane:${lane(at)}`, title: `${Math.round(f.t)}秒 ${what(f)}` }, !f.back && icon(CAUSE[f.cause]?.[0] ?? "shot"), f.back ? `${f.number}復帰` : String(f.number)); });
  return h("section", { class: "line" }, h("h2", {}, "倒れた順番", h("small", {}, h("b", { class: "blue" }, "■"), "青軍 ", h("b", { class: "orange" }, "■"), "橙軍　数字は兵士の番号")), h("div", { class: "track", style: `--lanes:${Math.max(1, lanes.length)}`, role: "img", "aria-label": falls.map((f) => `${Math.round(f.t)}秒 ${SIDE_NAME[f.side]}${f.number}番 ${what(f)}`).join("、") },
    marks),
    h("p", { class: "ends" }, h("span", {}, "開始"), h("span", {}, `${Math.round(last.time)}秒`)));
}

// 一番の働きと同じ人数を倒した兵士が、ほかにもいるか（battle.js の best と同じ数え方）
export function tied({ falls = [], best }) {
  const found = {}; for (const { by, own } of falls) if (by && !own) found[by.side + by.number] = (found[by.side + by.number] ?? 0) + 1;
  return !!best && Object.values(found).filter((n) => n === best.kills).length > 1;
}

const kills = (order) => (order.downs ?? []).reduce((a, b) => a + b, 0);
function camp(view, s) {
  const side = view.last.sides[s], { orders = [], summary } = side;
  return h("section", { class: `side ${s}` }, h("h3", {}, view.sides[s].name, h("small", {}, KIND[view.sides[s].kind])),
    summary && h("p", { class: "summary" }, summary),
    orders.length > 0 && h("ul", { class: "fired" }, orders.map((o) => h("li", {}, h("span", {}, o.when), h("b", {}, o.do), h("em", {}, `${o.at.slice(0, 3).join("・")}秒`), earned(o.do) && kills(o) > 0 && h("strong", {}, `その後 ${kills(o)}人倒した`)))),
    orders.length === 0 && view.sides[s].kind !== "human" && h("p", { class: "note" }, "動いた決まりは、ありませんでした。"));
}

// この端末で自分が指揮した試合の記録。前の試合と比べて言えることを、1つだけ出す。端末の中だけに残し、どこにも送らない
export function record({ last, sides, matchNo }, me, roomId, store = shelf()) {
  if (!me || sides[me].kind !== "human") return null;
  let log; try { log = JSON.parse(store.getItem("kijo-log")); } catch { return null; } // 覚えられない端末では、出さない
  const games = Array.isArray(log?.games) ? log.games.filter((g) => g && typeof g === "object") : [], kills = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, Number(log?.kills?.[n]) || 0])), mine = {};
  const id = `${roomId}-${matchNo}-${me}`, at = games.findIndex((g) => g.id === id), rows = count(log?.seen, `${roomId}-${me}`, matchNo), seen = at >= 0 || !rows, prev = seen ? games[at - 1] : games.at(-1); // 開き直した時は、数え直さない
  if (seen && at < 0) return null; // 数えたが、比べる相手がもう残っていない、古い試合
  const foe = rivalOf({ sides }, me)?.number, falls = (last.falls ?? []).filter((f) => f.side === me); // foe: 勝ち抜きの相手の番号
  const first = foe && last.winner === other(me) && falls[0] ? { n: falls[0].number, t: falls[0].t } : undefined; // 勝ち抜きの相手に負けた時だけ覚える、最初に倒れた兵士
  const now = seen ? games[at] : { id, streak: last.winner === me ? (Number(prev?.streak) || 0) + 1 : 0, left: last.left[me], beat: last.sides[me].kills, foe, first };
  for (const f of last.falls ?? []) if (f.by?.side === me && f.side !== me) { mine[f.by.number] = (mine[f.by.number] ?? 0) + 1; if (!seen) kills[f.by.number]++; }
  if (!seen) try { store.setItem("kijo-log", JSON.stringify({ games: [...games, now].slice(-30), kills, seen: rows })); } catch { /* 残せなくても、結果は出す */ }
  const [ace] = Object.keys(mine).sort((a, b) => mine[b] - mine[a]);
  if (now.streak > 1) return `${now.streak}連勝中！`;
  // 同じ相手に負けた、すぐ後の試合。前に最初に倒れた兵士が、今回どうなったか。少し延びただけでは言わない
  if (foe && prev?.foe === foe && prev.id === `${roomId}-${matchNo - 1}-${me}` && prev.first) {
    const { n, t } = prev.first, f = falls.find((x) => x.number === n), was = `前は${Math.round(t)}秒で倒れた${n}番が、`;
    if (!f) return `${was}最後まで残った`;
    if (f.t >= t * 2 && f.t >= t + 10) return `${was}${Math.round(f.t)}秒まで持ちこたえた`;
  }
  if (prev && now.left > prev.left) return `前の試合より${now.left - prev.left}人多く生き残った`;
  if (prev && now.beat > prev.beat) return `前の試合より${now.beat - prev.beat}人多く倒した`;
  return ace && kills[ace] > mine[ace] ? `${ace}番の兵士は、これまでに合わせて${kills[ace]}人を倒している` : null;
}

// 紙の下に、まだ続きがある間だけ出すボタン。end は紙の下の端に置く、見えない印で、画面に入ったら、続きは無い
function more(end) {
  const el = h("button", { type: "button", class: "btn small more-below", onclick: () => el.closest(".panel").scrollBy({ top: innerHeight * 0.55, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) }, "続きを見る ↓");
  new IntersectionObserver((seen) => { el.hidden = seen.at(-1).isIntersecting; }).observe(end);
  return el;
}

export function resultCard(view, me, { again, edit, stay, roomId, answer, fans, seats }) {
  const { last, wins, sides } = view, won = last.winner, lost = won ? other(won) : null, focus = me ?? lost ?? "blue", told = review(last, focus, sides[focus].kind);
  const end = h("i", { class: "end" }), mark = record(view, me, roomId), whose = (t) => (me || /[青橙]/.test(t) ? t : `${SIDE_NAME[focus]}軍: ${t}`); // 観戦の画面では、どちらの軍の話かを付ける
  const rows = [["残った兵士", (s) => `${last.left[s]}人`], ["残った体力", (s) => last.hp[s]], ["倒した敵", (s) => `${last.sides[s].kills}人`], ["狙い撃ちの命中", (s) => `${last.sides[s].snipeHits} / ${last.sides[s].snipes}`], ...Object.keys(ITEM).map((k) => [`使った${ITEM[k]}`, (s) => `${last.sides[s].used[k]} / ${RULES.items[k]}`])];
  return h("div", { class: `paper result ${!me || won === me ? won ?? "" : ""}` },
    h("header", {}, h("h1", {}, titleOf(view, me)), h("p", {}, `${WHY[last.reason](won, last)}（${Math.round(last.time)}秒）`), mark && h("p", { class: "mark-up" }, mark)),
    ladderRow(view, me, roomId, stay),
    told && h("section", { class: "why" }, h("h2", {}, me ? (won === me ? "効いたこと" : won ? "負けた理由" : "分かれ目") : "勝負を分けたこと"), h("p", { class: "told" }, whose(told.text)), detailsOf(last, focus).map((t) => h("p", { class: "also" }, whose(t))), me && told.tip && h("p", { class: "tip" }, h("b", {}, "次は"), told.tip)),
    me && answer, // 対戦した人のスマホでは、「作戦を見せる」が、下に固定したボタンに隠れないよう、先に出す
    timeline(last),
    last.best && h("p", { class: "best" }, "一番の働き ", h("b", { class: last.best.side }, `${SIDE_NAME[last.best.side]}${last.best.number}番`), ` ${last.best.kills}人倒した`, tied(last) && h("small", {}, "同じ人数なら、勝った軍・生き残り・先に倒した順")),
    fans, !me && answer,
    SIDES.some((s) => last.sides[s].orders || sides[s].kind !== "human") && h("div", { class: "versus" }, SIDES.map((s) => camp(view, s))),
    seats, h("details", {}, h("summary", {}, "くわしい数字"), h("table", {}, h("thead", {}, h("tr", {}, h("th", { class: "blue" }, sides.blue.name), h("td", {}), h("th", { class: "orange" }, sides.orange.name))),
      h("tbody", {}, rows.map(([label, value]) => h("tr", {}, h("td", {}, value("blue")), h("th", { scope: "row" }, label), h("td", {}, value("orange"))))))),
    h("footer", {}, more(end), !rivalOf(view, me) && h("p", { class: "note" }, `この部屋の勝ち数　青 ${wins.blue} ─ ${wins.orange} 橙`), h("div", { class: "row" }, edit, again)), end);
}
