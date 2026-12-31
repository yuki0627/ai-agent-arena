// AI の呼び出しの、1日の回数の上限。全部の部屋の分を、QUOTA_ID という1つだけの部屋（Durable Object）で数える。
// 部屋番号は必ず22文字なので、外からこの名前には届かない。
// 日付は世界標準時なので、日本時間の朝9時に0へ戻る。途中に await がないので、同時に呼ばれても数え間違えない
export const QUOTA_ID = "__global_quota__";
const today = () => new Date().toISOString().slice(0, 10);

// 今日の分が残っていれば、1回分を使って true を返す
export function takeCall(sql, limit) {
  const day = today();
  sql.exec("CREATE TABLE IF NOT EXISTS quota (day TEXT PRIMARY KEY, used INTEGER NOT NULL)");
  const used = sql.exec("SELECT used FROM quota WHERE day = ?", day).toArray()[0]?.used ?? 0;
  if (used >= limit) return false;
  if (!used) { sql.exec("DELETE FROM quota WHERE day <> ?", day); sql.exec("DROP TABLE IF EXISTS made"); } // made は、前にここで部屋の数を数えていた時の接続元の記録
  sql.exec("INSERT INTO quota (day, used) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET used = used + 1", day);
  return true;
}
