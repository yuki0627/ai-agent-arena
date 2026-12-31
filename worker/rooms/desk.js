// 部屋を作る受付。全部のゲームで1つだけ動く Durable Object。外からは届かず、worker/rooms/index.js だけが呼ぶ。
// 数えるのは部屋の数ではなく、その部屋が使う Durable Object の呼び出しの見積もり（cost）。
// 無料枠（1日10万回）は全部のゲームの合計なので、軽いゲームと重いゲームを、同じ物差しで足せるようにしている。
// 日付は世界標準時なので、日本時間の朝9時に0へ戻る（無料枠が戻る時刻と同じ）。
import { DurableObject } from "cloudflare:workers";
import { passOf } from "./index.js";

// PUBLIC: だれでも使える分の合計。SOURCE: そのうち、1つの接続元が使える分（10か所以上が使い切らないと、全体は止まらない）。
// HALL: 会場用の合言葉がある人の分。だれかが PUBLIC を使い切っても残る。1日に、AGENT CYPHER の大会20回（5万）と、ほかの2つのゲームを100試合ずつ（2.2万）できる数。
// 合言葉を登録している間は、HALL の分を空けるために、PUBLIC を TOTAL − HALL（1万5千）までに絞る。残りの1万回は、見積もりとのずれのために空けておく
export const LIMITS = { ROOM_PUBLIC_LIMIT: 50_000, ROOM_SOURCE_LIMIT: 5_000, ROOM_HALL_LIMIT: 75_000 };
export const TOTAL = 90_000;
// PUBLIC を絞る間は、少ない接続元で使い切られないよう、SOURCE もここまで下げる（6か所以上）。いちばん重い部屋（大会の 2,500）を1つ作れる数より下げない
export const HELD_SOURCE = 2_500;
const limitOf = (env, name) => { const n = Number.parseInt(env[name], 10); return Number.isInteger(n) && n >= 0 ? n : LIMITS[name]; };
const publicLimit = (env) => Math.min(limitOf(env, "ROOM_PUBLIC_LIMIT"), passOf(env) ? Math.max(0, TOTAL - limitOf(env, "ROOM_HALL_LIMIT")) : TOTAL);
const sourceLimit = (env) => Math.min(limitOf(env, "ROOM_SOURCE_LIMIT"), passOf(env) ? HELD_SOURCE : Infinity);
const today = () => new Date().toISOString().slice(0, 10);

export class RoomDesk extends DurableObject {
  // hall は、会場用の分から使う数（合言葉がない人は 0）。残っていれば使って null を、なければ、いっぱいになった所（"source" か "daily"）を返す。
  // 途中に await がないので、同時に呼ばれても数え間違えない。接続元は数えるためだけに使い、日付が変わって次に数える時に消す
  async take({ source, cost, hall }) {
    const { sql } = this.ctx.storage, day = today();
    sql.exec("CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, name TEXT NOT NULL, cost INTEGER NOT NULL, PRIMARY KEY (day, name))");
    sql.exec("DELETE FROM used WHERE day <> ?", day);
    const fits = (name, n, limit) => (sql.exec("SELECT cost FROM used WHERE day = ? AND name = ?", day, name).toArray()[0]?.cost ?? 0) + n <= limit;
    const add = (n, ...names) => { for (const name of names) sql.exec("INSERT INTO used (day, name, cost) VALUES (?, ?, ?) ON CONFLICT (day, name) DO UPDATE SET cost = cost + excluded.cost", day, name, n); return null; };
    if (hall && fits("hall", hall, limitOf(this.env, "ROOM_HALL_LIMIT"))) return add(hall, "hall"); // 会場用がいっぱいなら、ふつうの分から使う
    if (!fits(`from ${source}`, cost, sourceLimit(this.env))) return "source";
    if (!fits("public", cost, publicLimit(this.env))) return "daily";
    return add(cost, `from ${source}`, "public");
  }
}
