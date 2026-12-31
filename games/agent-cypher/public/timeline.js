// 戦闘の記録を、実際の時間に合わせて再生するための対応。サーバー（終わりの時刻）と全部の画面が同じものを使う。
import { TICK } from "./engine.js";
export const INTRO_MS = 5200; // 機体の紹介と 3・2・1
export const OUTRO_MS = 3200; // 決着の余韻
const SLOW = 0.3, SLOW_TICKS = 12; // 最後の一撃の前後だけ、ゆっくり見せる

const slowFrom = (rec) => (rec.bots.filter((b) => b.alive).length <= 1 ? Math.max(0, rec.ticks - SLOW_TICKS) : rec.ticks);
// 記録の中の刻み → 始まりからのミリ秒。tickAt の逆
export const msAt = (rec, t) => { const s = slowFrom(rec); return INTRO_MS + ((t <= s ? t : s + (t - s) / SLOW) * 1000) / TICK; };
export const fightMs = (rec) => msAt(rec, rec.ticks) - INTRO_MS;
export const showMs = (rec) => Math.ceil(INTRO_MS + fightMs(rec) + OUTRO_MS);
// 始まりからの経過ミリ秒 → 記録の中の刻み（小数）
export function tickAt(rec, ms) {
  const t = ((ms - INTRO_MS) * TICK) / 1000, s = slowFrom(rec);
  return Math.max(0, Math.min(rec.ticks, t <= s ? t : s + (t - s) * SLOW));
}
