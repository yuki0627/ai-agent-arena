// 戦闘の記録を、実際の時間に合わせて再生するための対応。サーバー（終わりの時刻）と全部の画面が同じものを使う。
//   rec.show は、司会者が選んだ演出（始める時に決まる）。focus: 倒れる瞬間をゆっくり見せる、replay: 決まり手をもう一度見せる
import { finisher } from "./director.js";
import { TICK } from "./engine.js";
export const INTRO_MS = 5200; // 機体の紹介と 3・2・1
export const FALL_MS = 1500; // 決着の一撃から、倒れる姿を見せるまで
export const REPLAY_MS = 4800; // 決まり手の見せ直し
export const OUTRO_MS = 3000; // 勝者の画面
export const DUEL_MS = 2600; // 最終対決の始まりで、時間を止めておく長さ
export const CALL_MS = DUEL_MS + 5500; // 最終対決の勝者を、見ている人が予想できる長さ。止まっている間も含む
export const lastDuel =(rec) => rec.events.find((e) => e.type === "last") ?? null; // 決勝の最終対決。{ t, bots: [残った2機] }
export const CLOSE_HP = 10; // 残りHPがこれ以下の勝ちは、特別に見せる
// 同じ瞬間に落ちた機体が、互いに倒し合ったか。円の外などで一緒に落ちただけなら false
export const mutual = (outs) => outs.some((p) => outs.some((q) => p !== q && p.by === q.who && q.by === p.who));
// 大逆転と呼んでよい勝ちか。最後の2機になってから、相手よりHPが20以上少ない時があり、残りHPもわずかで勝った時だけ
export function comeback(rec) {
  const { who } = rec.ranking[0], rival = rec.events.findLast((e) => e.type === "out")?.who, hp = Math.ceil(rec.bots[who].hp / 100);
  return rec.bots[who].alive && hp <= CLOSE_HP && rec.frames.some((f) => f[who] && f[rival] && f.filter((b) => b && b[4] > 0).length === 2 && f[rival][4] - f[who][4] >= 20);
}
const LAST = { slow: 0.3, before: 12, after: 0 }, DOWN = { slow: 0.4, before: 5, after: 3 }; // 最後の一撃と、途中の撃破の前後だけ、ゆっくり見せる

// 刻みごとの、始めからのミリ秒。ゆっくり見せる所では、1刻みが長くなる
const tables = new WeakMap();
function table(rec) {
  let at = tables.get(rec); if (at) return at;
  const speed = Array(rec.ticks).fill(1), slow = (t, w) => { for (let k = Math.max(0, t - w.before); k < Math.min(rec.ticks, t + w.after); k++) speed[k] = Math.min(speed[k], w.slow); };
  if (rec.show?.focus) for (const e of rec.events) if (e.type === "out" && e.t < rec.ticks) slow(e.t, DOWN);
  if (rec.bots.filter((b) => b.alive).length <= 1) slow(rec.ticks, LAST);
  const duel = lastDuel(rec); if (duel && duel.t < rec.ticks) speed[duel.t] = 1000 / TICK / DUEL_MS; // 最終対決の始まりは、時間を止めて2機を並べて見せる
  at = [0]; for (const v of speed) at.push(at.at(-1) + 1000 / TICK / v);
  tables.set(rec, at); return at;
}
// 記録の中の刻み → 始まりからのミリ秒。tickAt の逆
export const msAt = (rec, t) => { const at = table(rec), k = Math.min(rec.ticks, Math.max(0, Math.floor(t))), f = Math.min(1, Math.max(0, t - k)); return INTRO_MS + at[k] + (k < rec.ticks ? (at[k + 1] - at[k]) * f : 0); };
// 最終対決の勝者を予想できる時間（始まりからのミリ秒）。サーバーの受付と、会場・手元の画面が同じものを使う
export function callTime(rec) { const e = lastDuel(rec); if (!e) return null; const from = Math.ceil(msAt(rec, e.t)); return { from, until: Math.min(from + CALL_MS, Math.floor(msAt(rec, rec.ticks)) - 1000) }; }
export const CRY_MS = 2000; // 戦っている人の掛け声を見せておく長さ
// 掛け声を、どこまで見せたか（0〜1）。見せない時は null。at は掛け声が出た時刻、ms はいまの時刻（どちらも始まりからのミリ秒）
//   届いた時刻ではなく、出た時刻から数える。通信が切れていて遅れて届いた掛け声は、残りの時間だけ見せ、もう終わっていれば見せない
//   最終対決の紹介の間は隠れるので、その長さは数えず、紹介が終わってから続きを見せる
export function cryPart(rec, at, ms) {
  const e = lastDuel(rec), stop = e && e.t < rec.ticks, from = stop ? msAt(rec, e.t) : 0, to = stop ? msAt(rec, e.t + 1) : 0;
  if (stop && ms >= from && ms < to) return null;
  const shown = ms - at - Math.max(0, Math.min(ms, to) - Math.max(at, from)); return shown >= 0 && shown < CRY_MS ? shown / CRY_MS : null;
}
export const fightMs =(rec) => msAt(rec, rec.ticks) - INTRO_MS;
// 決着から後の区切り。倒れる姿 →（決まり手の見せ直し）→ 勝者の画面
export const replayMs = (rec) => (rec.show?.replay && finisher(rec) ? REPLAY_MS : 0);
export const fallenMs = (rec) => INTRO_MS + fightMs(rec) + FALL_MS;
export const winMs = (rec) => fallenMs(rec) + replayMs(rec);
export const showMs = (rec) => Math.ceil(winMs(rec) + OUTRO_MS);
// 見せ直しの始まりからのミリ秒 → 記録の中の刻み。一撃までをゆっくり見せ、当たった所で止め、倒れる所をまたゆっくり見せる
export const HIT_AT = 2100; const RUN_UP = 21, HOLD = 900, NAME_AT = 450; // 決まり手の名前は、当たる瞬間を見せてから出す
export function replayTick(rec, ms) {
  const e = finisher(rec); if (ms < HIT_AT) return Math.max(0, e.t - RUN_UP * (1 - ms / HIT_AT));
  return e.t + (ms < HIT_AT + HOLD ? Math.min(0.4, (ms - HIT_AT) / 100) : 0.4 + ((ms - HIT_AT - HOLD) / 1000) * TICK * 0.45);
}
export const replayHit = (ms) => ms >= HIT_AT + NAME_AT;
// 明るく光らせてよい当たり。会場の大きな画面で強い点滅にならないよう、1機につき0.5秒に1回まで。撃破、大きな当たり、銃の順に選ぶ
export const LIT_GAP = TICK / 2;
export function brightHits(rec) {
  const hits = rec.events.filter((e) => e.type === "hit").map((e) => ({ who: e.to, t: e.t, gun: e.kind === "gun" })), lit = [];
  for (const { who, t } of [...rec.events.filter((e) => e.type === "out"), ...hits.filter((e) => !e.gun), ...hits.filter((e) => e.gun)]) if (!lit.some((e) => e.who === who && Math.abs(e.t - t) < LIT_GAP)) lit.push({ who, t });
  return lit;
}
// 始まりからの経過ミリ秒 → 記録の中の刻み（小数）
export function tickAt(rec, ms) {
  const at = table(rec), x = ms - INTRO_MS; if (x <= 0) return 0; if (x >= at[rec.ticks]) return rec.ticks;
  let a = 0, b = rec.ticks; while (b - a > 1) { const m = (a + b) >> 1; if (at[m] <= x) a = m; else b = m; }
  return a + (x - at[a]) / (at[b] - at[a]);
}
