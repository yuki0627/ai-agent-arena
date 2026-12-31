// 参加者が書いた作戦の文を、機体がそのとおりに動いた瞬間に出すための一覧。
//   まだ動いていない行は、配る記録にも合図にも入れない。出すのは、公開してよいと答えた人の、動いた行だけ。
import { finisher } from "../public/director.js";
import { fallenMs, fightMs, msAt, replayMs } from "../public/timeline.js";

export const SHOW_MS = 2800;
const HOLD = 6, GAP_MS = 4600; // これより短く終わった行は出さない（刻み）／次の文までの間／1つの文を出す長さ
// 見ていて「作戦のとおりだ」と分かりやすい行動ほど、先に選ぶ
const FUN = { get_item: 6, dash_in: 5, dash_away: 5, missile: 5, hide: 4, retreat: 4, melee: 3, dash_side: 3, return_zone: 2, approach: 2, shoot: 1, go_center: 1, search: 0, wait: 0 };
// 出すのは、本人が書いた文だけ。元の文が分からない行は出さない（条件と行動の一覧は、本人にしか見せない）
const say = (r) => (r?.source ?? "").trim().replace(/[。、！!]+$/u, "");

// その行の動きが、本当に始まった刻み。撃つ・殴る・ダッシュは、選んだだけではまだ動いていないことがある（前の格闘の途中など）。動かなかった時は null
// row はその行の番号。同じ頃に、ほかの行や標準の動きで始めた攻撃を、この行の物と数えない
function started(rec, who, act, row, from, to) {
  const shot = { shoot: ["gun", "super"], missile: ["missile"] }[act], near = to + (act === "melee" ? 8 : 0); // 一騎打ちの大技も、撃つ行の攻撃。格闘は、振りかぶってから届くまで少しかかる
  if (!shot && act !== "melee" && !act.startsWith("dash")) return from;
  const type = shot ? "shot" : act === "melee" ? "swing" : "dash", mine = (e) => (shot ? e.shot.by === who && e.shot.row === row && shot.includes(e.shot.kind) : e.by === who && e.row === row);
  return rec.events.find((e) => e.type === type && e.t >= from && e.t <= near && mine(e))?.t ?? null;
}

// crew: 出場順の [{ open: 公開してよいか, rules }]。返すのは [{ at, cut: false, lines: [], words: { who, text, final? } }]
export function wordCues(rec, crew) {
  const found = [];
  crew.forEach(({ open, rules }, who) => {
    if (!open) return;
    let from = 0; const row = (k) => rec.frames[k]?.[who]?.[7] ?? null;
    for (let k = 1; k <= rec.frames.length; k++) {
      if (k < rec.frames.length && row(k) === row(from)) continue;
      const n = row(from), r = n === null || n < 0 ? null : rules[n], quick = r && /^dash|missile/.test(r.do); // ダッシュとミサイルは一瞬で終わる
      const t = r && (say(r) && (quick || (k - from) * 2 >= HOLD) ? started(rec, who, r.do, n, from * 2 - 1, k * 2) : null);
      if (t !== null) found.push({ who, row: n, t: Math.max(t, from * 2), fun: FUN[r.do] + (r.when.some((c) => c.kind !== "always") ? 2 : 0) + Math.min(1, r.when.length / 4) });
      from = k;
    }
  });
  const outs = rec.events.filter((e) => e.type === "out").map((e) => msAt(rec, e.t)), end = msAt(rec, 0) + fightMs(rec), taken = [], used = {}, last = {}, picked = [];
  // 同じ行は1戦に1回。撃破の知らせと、決着の直前には重ねない
  for (const f of found.sort((a, b) => b.fun - a.fun || a.t - b.t)) {
    const at = msAt(rec, f.t), key = `${f.who}-${f.row}`;
    if (used[key] || (last[f.who] ?? 0) >= 3 || at > end - SHOW_MS || taken.some((x) => Math.abs(x - at) < GAP_MS) || outs.some((o) => at > o - SHOW_MS && at < o + 2000)) continue;
    used[key] = true; last[f.who] = (last[f.who] ?? 0) + 1; taken.push(at); picked.push({ at: Math.round(at), who: f.who, text: say(crew[f.who].rules[f.row]) });
  }
  const cues = picked.sort((a, b) => a.at - b.at).map(({ at, who, text }) => ({ at, cut: false, lines: [], words: { who, text } }));
  // 決まり手になった行（撃った時・振りかぶった時の行。当たる時には別の行へ移っていることがある）。見せ直しの始まりに合わせて送る
  const e = replayMs(rec) ? finisher(rec) : null, text = e && crew[e.by].open ? say(crew[e.by].rules[e.how]) : "";
  if (text) cues.push({ at: Math.round(fallenMs(rec)) + 200, cut: false, lines: [], words: { who: e.by, text, final: true } });
  return cues;
}
