// 戦闘の記録を、実際の時間に合わせて再生するための対応。サーバー（終わりの時刻）と全部の画面が同じものを使う。
import { TICK } from "./engine.js";
export const INTRO_MS = 5200; // 機体の紹介と 3・2・1
export const FALL_MS = 1500; // 決着の一撃から、倒れる姿を見せて、勝者の画面を出すまで
export const OUTRO_MS = FALL_MS + 3000; // 決着の余韻
export const CLOSE_HP = 10; // 残りHPがこれ以下の勝ちは、特別に見せる
// 同じ瞬間に落ちた機体が、互いに倒し合ったか。円の外などで一緒に落ちただけなら false
export const mutual = (outs) => outs.some((p) => outs.some((q) => p !== q && p.by === q.who && q.by === p.who));
// 大逆転と呼んでよい勝ちか。最後の2機になってから、相手よりHPが20以上少ない時があり、残りHPもわずかで勝った時だけ
export function comeback(rec) {
  const { who } = rec.ranking[0], rival = rec.events.findLast((e) => e.type === "out")?.who, hp = Math.ceil(rec.bots[who].hp / 100);
  return rec.bots[who].alive && hp <= CLOSE_HP && rec.frames.some((f) => f[who] && f[rival] && f.filter((b) => b && b[4] > 0).length === 2 && f[rival][4] - f[who][4] >= 20);
}
const SLOW = 0.3, SLOW_TICKS = 12; // 最後の一撃の前後だけ、ゆっくり見せる

const slowFrom = (rec) => (rec.bots.filter((b) => b.alive).length <= 1 ? Math.max(0, rec.ticks - SLOW_TICKS) : rec.ticks);
// 記録の中の刻み → 始まりからのミリ秒。tickAt の逆
export const msAt = (rec, t) => { const s = slowFrom(rec); return INTRO_MS + ((t <= s ? t : s + (t - s) / SLOW) * 1000) / TICK; };
export const fightMs = (rec) => msAt(rec, rec.ticks) - INTRO_MS;
export const showMs = (rec) => Math.ceil(INTRO_MS + fightMs(rec) + OUTRO_MS);
// 明るく光らせてよい当たり。会場の大きな画面で強い点滅にならないよう、1機につき0.5秒に1回まで。撃破、大きな当たり、銃の順に選ぶ
export const LIT_GAP = TICK / 2;
export function brightHits(rec) {
  const hits = rec.events.filter((e) => e.type === "hit").map((e) => ({ who: e.to, t: e.t, gun: e.kind === "gun" })), lit = [];
  for (const { who, t } of [...rec.events.filter((e) => e.type === "out"), ...hits.filter((e) => !e.gun), ...hits.filter((e) => e.gun)]) if (!lit.some((e) => e.who === who && Math.abs(e.t - t) < LIT_GAP)) lit.push({ who, t });
  return lit;
}
// 始まりからの経過ミリ秒 → 記録の中の刻み（小数）
export function tickAt(rec, ms) {
  const t = ((ms - INTRO_MS) * TICK) / 1000, s = slowFrom(rec);
  return Math.max(0, Math.min(rec.ticks, t <= s ? t : s + (t - s) * SLOW));
}
