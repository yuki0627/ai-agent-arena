// 「すぐ戦う」の勝ち抜き。次に戦う相手と、何人目まで勝ったかを、この端末の中だけに覚える（どこにも送らない）。
import { count, h, shelf } from "./util.js";
import { RIVALS, isRival } from "./shared/rivals.js";
import { other } from "./shared/rules.js";

const KEY = "kijo-rival";
// at: 次に戦う相手 ／ best: 勝った中で、いちばん後の相手（1〜6。まだなら 0）
const read = (store) => { try { return JSON.parse(store.getItem(KEY)); } catch { return null; } }; // 覚えられない端末では、いつも1人目から
export function progress(store = shelf()) {
  const v = read(store);
  return { at: isRival(v?.at) ? v.at : 0, best: Number.isInteger(v?.best) ? Math.max(0, Math.min(RIVALS.length, v.best)) : 0 };
}
// いまの相手に勝った時に、1回だけ進める。前に勝った部屋の結果を開き直しても、戻らない
export function beat(rival, roomId, matchNo, store = shelf()) {
  if (rival !== progress(store).at) return;
  const seen = count(read(store)?.seen, roomId, matchNo); if (!seen) return;
  try { store.setItem(KEY, JSON.stringify({ at: (rival + 1) % RIVALS.length, best: Math.max(progress(store).best, rival + 1), seen })); } catch { /* 残せなくても遊べる */ }
}

// 自分が戦っている、勝ち抜きの相手。勝ち抜きでなければ null
export function rivalOf(view, me) {
  const r = me && view.sides[me].kind === "human" ? view.sides[other(me)].rival : null;
  return isRival(r) ? { ...RIVALS[r], number: r + 1 } : null;
}
export const invite = ({ at, best }) => (best === RIVALS.length && at === 0 ? "6人に全部勝った！ もう1周" : `${at + 1}人目 ${RIVALS[at].name}`);

// 結果の紙に出す、6人のうちどこまで来たか
export function ladderRow(view, me, roomId) {
  const foe = rivalOf(view, me); if (!foe) return null;
  const won = view.last.winner === me, n = foe.number, next = won ? RIVALS[n % RIVALS.length] : foe;
  if (won) beat(n - 1, roomId, view.matchNo);
  return h("section", { class: "ladder" },
    h("ol", { "aria-label": `勝ち抜き ${won ? n : n - 1} / ${RIVALS.length}人` }, RIVALS.map((r, i) => h("li", { class: i < n - 1 || (won && i === n - 1) ? "done" : i === (won ? n : n - 1) ? "now" : "", title: r.name }, String(i + 1)))),
    won && n === RIVALS.length ? h("p", {}, h("b", {}, "6人全員に勝った！"), " 机の上に、もう敵はいない") : h("p", {}, h("b", {}, `${won ? "次の相手" : "相手"} ${next.name}`), h("span", {}, next.hint)));
}
export const againLabel = (view, me) => { const foe = rivalOf(view, me); return !foe ? "もう一度戦う" : view.last.winner !== me ? "もう一度挑む" : foe.number === RIVALS.length ? "もう1周する" : "次の相手と戦う"; };
