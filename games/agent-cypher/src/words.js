// 参加者が書いた作戦の文を、機体がそのとおりに動いた瞬間に出すための一覧。
//   まだ動いていない行は、配る記録にも合図にも入れない。出すのは、公開してよいと答えた人の、動いた行だけ。
import { finisher } from "../public/director.js";
import { ruleText } from "../public/rules.js";
import { fallenMs, fightMs, msAt, replayMs } from "../public/timeline.js";

const HOLD = 6, GAP_MS = 4600, SHOW_MS = 2800; // これより短く終わった行は出さない（刻み）／次の文までの間／1つの文を出す長さ
// 見ていて「作戦のとおりだ」と分かりやすい行動ほど、先に選ぶ
const FUN = { get_item: 6, dash_in: 5, dash_away: 5, missile: 5, hide: 4, retreat: 4, melee: 3, dash_side: 3, return_zone: 2, approach: 2, shoot: 1, go_center: 1, search: 0, wait: 0 };
const say = (r) => { const t = (r.source ?? "").trim().replace(/[。、！!]+$/u, ""); return t || ruleText(r); };

// crew: 出場順の [{ open: 公開してよいか, rules }]。返すのは [{ at, cut: false, lines: [], words: { who, text, final? } }]
export function wordCues(rec, crew) {
  const found = [];
  crew.forEach(({ open, rules }, who) => {
    if (!open) return;
    let from = 0; const row = (k) => rec.frames[k]?.[who]?.[7] ?? null;
    for (let k = 1; k <= rec.frames.length; k++) {
      if (k < rec.frames.length && row(k) === row(from)) continue;
      const n = row(from), r = n === null || n < 0 ? null : rules[n], quick = r && /^dash|missile/.test(r.do); // ダッシュとミサイルは一瞬で終わる
      if (r && (quick || (k - from) * 2 >= HOLD)) found.push({ who, row: n, t: from * 2, fun: FUN[r.do] + (r.when.some((c) => c.kind !== "always") ? 2 : 0) + Math.min(1, r.when.length / 4) });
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
  // 決まり手になった行。見せ直しの始まりに合わせて送る
  const e = replayMs(rec) ? finisher(rec) : null, frame = e && rec.frames[Math.max(0, Math.floor((e.t - 1) / 2))]?.[e.by], n = frame?.[7] ?? -1;
  if (e && crew[e.by].open && n >= 0) cues.push({ at: Math.round(fallenMs(rec)) + 200, cut: false, lines: [], words: { who: e.by, text: say(crew[e.by].rules[n]), final: true } });
  return cues;
}
