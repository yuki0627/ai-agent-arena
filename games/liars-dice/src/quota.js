// 1日の回数の上限。全部の部屋の分を、QUOTA_ID という1つだけの部屋（Durable Object）で数える。
// 部屋番号は必ず22文字なので、外からこの名前には届かない。
// 日付は世界標準時なので、日本時間の朝9時に0へ戻る。途中に await がないので、同時に呼ばれても数え間違えない
import { limitOf } from "./ai.js";

export const QUOTA_ID = "__global_quota__";
// 部屋を作る回数。SOURCE は1つの接続元、DAILY は全体。無料枠（Durable Objects は1日10万回の呼び出し）を1日で使い切らない数にする。
// 会場では全員が同じ接続元になるので、SOURCE は20人が15回ずつ押しても止まらない数
export const ROOM_LIMITS = { ROOM_SOURCE_LIMIT: 300, ROOM_DAILY_LIMIT: 500 };
const today = () => new Date().toISOString().slice(0, 10);

// AI の呼び出し。今日の分が残っていれば、1回分を使って true を返す
export function takeCall(sql, limit) {
  const day = today();
  sql.exec("CREATE TABLE IF NOT EXISTS quota (day TEXT PRIMARY KEY, used INTEGER NOT NULL)");
  const used = sql.exec("SELECT used FROM quota WHERE day = ?", day).toArray()[0]?.used ?? 0;
  if (used >= limit) return false;
  if (!used) sql.exec("DELETE FROM quota WHERE day <> ?", day);
  sql.exec("INSERT INTO quota (day, used) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET used = used + 1", day);
  return true;
}

// 部屋を作る。残っていれば1回分を使って null を、なければ "source" か "daily" を返す。
// 接続元のアドレスは、数えるためだけに使う。日付が変わって次に数える時に消す
export function takeRoom(sql, env, { source, kind }) {
  const day = today(), names = [["source", `${kind}:${source}`, "ROOM_SOURCE_LIMIT"], ["daily", kind, "ROOM_DAILY_LIMIT"]];
  sql.exec("CREATE TABLE IF NOT EXISTS made (day TEXT NOT NULL, name TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, name))");
  sql.exec("DELETE FROM made WHERE day <> ?", day);
  for (const [why, name, key] of names) if ((sql.exec("SELECT used FROM made WHERE day = ? AND name = ?", day, name).toArray()[0]?.used ?? 0) >= limitOf(env[key], ROOM_LIMITS[key])) return why;
  for (const [, name] of names) sql.exec("INSERT INTO made (day, name, used) VALUES (?, ?, 1) ON CONFLICT (day, name) DO UPDATE SET used = used + 1", day, name);
  return null;
}
