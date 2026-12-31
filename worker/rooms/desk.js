// 部屋を作る受付。全部のゲームで1つだけ動く Durable Object。外からは届かず、worker/rooms/index.js だけが呼ぶ。
// 数えるのは部屋の数ではなく、その部屋が使う Durable Object の呼び出しの見積もり（cost）。
// 無料枠（1日10万回）は全部のゲームの合計なので、軽いゲームと重いゲームを、同じ物差しで足せるようにしている。
// 日付は世界標準時なので、日本時間の朝9時に0へ戻る（無料枠が戻る時刻と同じ）。
import { DurableObject } from "cloudflare:workers";

// PUBLIC: だれでも使える分の合計。SOURCE: そのうち、1つの接続元が使える分（10か所以上が使い切らないと、全体は止まらない）。
// HALL: 会場用の合言葉がある人の分。だれかが PUBLIC を使い切っても残る。残りの2万回は、長く遊ぶ部屋と読み上げのために空けておく
export const LIMITS = { ROOM_PUBLIC_LIMIT: 50_000, ROOM_SOURCE_LIMIT: 5_000, ROOM_HALL_LIMIT: 30_000 };
const limitOf = (env, name) => { const n = Number.parseInt(env[name], 10); return Number.isInteger(n) && n >= 0 ? n : LIMITS[name]; };
const today = () => new Date().toISOString().slice(0, 10);

export class RoomDesk extends DurableObject {
  // 残っていれば cost を使って null を、なければ、いっぱいになった所（"source" か "daily"）を返す。
  // 途中に await がないので、同時に呼ばれても数え間違えない。接続元は数えるためだけに使い、日付が変わって次に数える時に消す
  async take({ source, cost, hall }) {
    const { sql } = this.ctx.storage, day = today();
    sql.exec("CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, name TEXT NOT NULL, cost INTEGER NOT NULL, PRIMARY KEY (day, name))");
    sql.exec("DELETE FROM used WHERE day <> ?", day);
    const fits = (name, key) => (sql.exec("SELECT cost FROM used WHERE day = ? AND name = ?", day, name).toArray()[0]?.cost ?? 0) + cost <= limitOf(this.env, key);
    const add = (...names) => { for (const name of names) sql.exec("INSERT INTO used (day, name, cost) VALUES (?, ?, ?) ON CONFLICT (day, name) DO UPDATE SET cost = cost + excluded.cost", day, name, cost); return null; };
    if (hall && fits("hall", "ROOM_HALL_LIMIT")) return add("hall"); // 会場用がいっぱいなら、ふつうの分から使う
    if (!fits(`from ${source}`, "ROOM_SOURCE_LIMIT")) return "source";
    if (!fits("public", "ROOM_PUBLIC_LIMIT")) return "daily";
    return add(`from ${source}`, "public");
  }
}
