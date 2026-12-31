// 「すぐ戦う」の勝ち抜き。次に戦う相手と、何人目まで勝ったかと、相手ごとの3つの印を、この端末の中だけに覚える（どこにも送らない）。
import { BASE } from "./base.js";
import { count, h, shelf } from "./util.js";
import { RIVALS, isRival } from "./shared/rivals.js";
import { other } from "./shared/rules.js";

const KEY = "kijo-rival"; // 進み具合と印は、片方だけ残ることが無いように、1つにまとめて覚える
const load = (store) => { try { return JSON.parse(store.getItem(KEY)); } catch { return null; } }; // 覚えられない端末では、いつも1人目から
const save = (store, now) => { try { store.setItem(KEY, JSON.stringify(now)); } catch { /* 残せなくても遊べる */ } };
// at: 次に戦う相手 ／ best: 勝った中で、いちばん後の相手（1〜6。まだなら 0）
export function progress(store = shelf()) {
  const v = load(store);
  return { at: isRival(v?.at) ? v.at : 0, best: Number.isInteger(v?.best) ? Math.max(0, Math.min(RIVALS.length, v.best)) : 0 };
}
// いまの相手に勝った時に、1回だけ進める。前に勝った部屋の結果を開き直しても、戻らない。
// いまの相手でなくても、数えたことは残す。残さないと、次の周でその結果を開き直した時に、戦わずに進んでしまう
export function beat(rival, roomId, matchNo, store = shelf(), all = marks(store)) {
  const now = progress(store), rows = load(store)?.seen, seen = count(rows, roomId, matchNo);
  const next = seen && rival === now.at ? { at: (rival + 1) % RIVALS.length, best: Math.max(now.best, rival + 1) } : now;
  save(store, { ...next, seen: seen ?? rows, marks: all });
}

/* ---------- 3つの印。速く勝つことと、兵士を残すことは、別の戦い方が要る ---------- */
export const FAST = 40, SPARE = 4;
export const MARKS = [
  ["勝つ", () => true],
  [`${FAST}秒以内`, (last) => Math.round(last.time) <= FAST], // 紙に出す秒数と同じ丸め方
  [`${SPARE}人以上残す`, (last, me) => last.left[me] >= SPARE],
];
const FULL = RIVALS.length * MARKS.length, bits = (n) => MARKS.map((_, i) => !!(n & (1 << i))), sum = (all) => all.flatMap(bits).filter(Boolean).length;
// 相手ごとの、取った印（1・2・4 の足し算）
export function marks(store = shelf()) { const v = load(store)?.marks; return RIVALS.map((_, i) => (Number.isInteger(v?.[i]) ? v[i] & ((1 << MARKS.length) - 1) : 0)); }
export const earned = (last, me) => (last.winner === me ? MARKS.reduce((n, [, is], i) => n | (is(last, me) ? 1 << i : 0), 0) : 0);
// 終わった試合を、進み具合と印に足す。fresh は、今回はじめて取った印。保存できなくても、今回の分は返す
export function settle(rival, last, me, roomId, matchNo, store = shelf()) {
  const all = marks(store), fresh = earned(last, me) & ~all[rival]; all[rival] |= fresh;
  if (last.winner === me) beat(rival, roomId, matchNo, store, all);
  return { all, fresh, mine: all[rival] };
}
const row = (mine, fresh = 0) => h("div", { class: "marks", "aria-label": `印 ${bits(mine).filter(Boolean).length} / ${MARKS.length}` }, MARKS.map(([name], i) => h("i", { class: `${mine & (1 << i) ? "got" : ""} ${fresh & (1 << i) ? "fresh" : ""}` }, name)));

// 自分が戦っている、勝ち抜きの相手。勝ち抜きでなければ null
export function rivalOf(view, me) {
  const r = me && view.sides[me].kind === "human" ? view.sides[other(me)].rival : null;
  return isRival(r) ? { ...RIVALS[r], number: r + 1 } : null;
}
const cleared = (store) => progress(store).best === RIVALS.length; // 6人に一度は勝った。ここから、残りの印を取りに行ける
export const invite = ({ at, best }) => (best === RIVALS.length && at === 0 ? "6人に全部勝った！ もう1周" : `${at + 1}人目 ${RIVALS[at].name}`);
// 始まる前に見せる、まだ取っていない印。1周目は、相手のくせだけを見せる
export function wanted(foe, store = shelf()) {
  const mine = marks(store)[foe.number - 1], left = MARKS.filter((_, i) => i && !(mine & (1 << i))).map(([name]) => name);
  return cleared(store) && left.length ? `残りの印: ${left.join("・")}` : null;
}

// 結果の紙に出す、6人のうちどこまで来たかと、この相手から取った印。stay は、同じ相手ともう一度戦うボタンを作る
export function ladderRow(view, me, roomId, stay) {
  const foe = rivalOf(view, me); if (!foe) return null;
  const won = view.last.winner === me, n = foe.number, next = won ? RIVALS[n % RIVALS.length] : foe;
  const { all, fresh, mine } = settle(n - 1, view.last, me, roomId, view.matchNo), after = cleared();
  return h("section", { class: "ladder" },
    h("ol", { "aria-label": `勝ち抜き ${won ? n : n - 1} / ${RIVALS.length}人` }, RIVALS.map((r, i) => h("li", { class: i < n - 1 || (won && i === n - 1) ? "done" : i === (won ? n : n - 1) ? "now" : "", title: r.name }, String(i + 1)))),
    (won || after) && row(mine, fresh),
    won && n === RIVALS.length ? h("p", {}, h("b", {}, "6人全員に勝った！"), h("span", {}, sum(all) === FULL ? "印も全部そろった。机の上に、もう敵はいない" : "次は、残りの印を取りに行こう")) : h("p", {}, h("b", {}, `${won ? "次の相手" : "相手"} ${next.name}`), h("span", {}, next.hint)),
    after && h("div", { class: "more" }, won && mine !== (1 << MARKS.length) - 1 && stay?.(), h("a", { class: "btn small", href: `${BASE}/#rivals` }, `相手を選ぶ 印${sum(all)}/${FULL}`)));
}
export const againLabel = (view, me) => { const foe = rivalOf(view, me); return !foe ? "もう一度戦う" : view.last.winner !== me ? "もう一度挑む" : foe.number === RIVALS.length ? "もう1周する" : "次の相手と戦う"; };

// 入口に出す、6人から取った印の一覧。6人に勝つまでは出さない。押すと、その相手とすぐ戦う
export function rivalList(start, store = shelf()) {
  if (!cleared(store)) return null;
  const all = marks(store);
  return h("section", { class: "paper rivals", id: "rivals" }, h("h2", {}, "6人の相手", h("small", {}, `印 ${sum(all)} / ${FULL}`)),
    h("ol", {}, RIVALS.map((r, i) => h("li", {}, h("button", { type: "button", class: "way", onclick: () => start(i) }, h("b", {}, r.name), row(all[i]))))));
}
