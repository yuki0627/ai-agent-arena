// 部屋を作る受付。全部のゲームで1つだけ動く Durable Object。外からは届かず、worker/rooms/index.js だけが呼ぶ。
// 数えるのは部屋の数ではなく、その部屋が使う Durable Object の呼び出しの見積もり（cost）。
// 無料枠（1日10万回）は全部のゲームの合計なので、軽いゲームと重いゲームを、同じ物差しで足せるようにしている。
// 日付は世界標準時なので、日本時間の朝9時に0へ戻る（無料枠が戻る時刻と同じ）。
import { DurableObject } from "cloudflare:workers";
import { passOf } from "./index.js";

// PUBLIC: だれでも使える分の合計。SOURCE: そのうち、1つの接続元が使える分（10か所以上が使い切らないと、全体は止まらない）。
// HALL: 会場用の合言葉がある人の分。1日に、AGENT CYPHER の20人の大会15回（約5万）と、ライアーズダイス100試合（2.2万）、机上作戦100試合（1.2万）ができる数。
// TOTAL: 全部の合計。PUBLIC は、合言葉を登録している間は HALL を丸ごと空け、消した後も HALL の使った分を除いた残りまで。
// HALL の方は TOTAL で止めない（見積もりは多めなので、会場の試合を先に止めない）。だから、合言葉は使う日の前日までに登録する
export const LIMITS = { ROOM_PUBLIC_LIMIT: 50_000, ROOM_SOURCE_LIMIT: 5_000, ROOM_HALL_LIMIT: 85_000 };
export const TOTAL = 97_000;
// 合言葉を登録している間の SOURCE。いちばん重い部屋（大会の 3,300）を1つ作れる数
export const HELD_SOURCE = 3_300;
const limitOf = (env, name) => { const n = Number.parseInt(env[name], 10); return Number.isInteger(n) && n >= 0 ? n : LIMITS[name]; };
const sourceLimit = (env) => Math.min(limitOf(env, "ROOM_SOURCE_LIMIT"), passOf(env) ? HELD_SOURCE : Infinity);
const today = () => new Date().toISOString().slice(0, 10);

export class RoomDesk extends DurableObject {
  // hall は、会場用の分から使う数（合言葉がない人は 0）。残っていれば使って null を、なければ、いっぱいになった所（"source" か "daily"）を返す。
  // 途中に await がないので、同時に呼ばれても数え間違えない。接続元は数えるためだけに使い、日付が変わって次に数える時に消す
  async take({ source, cost, hall }) {
    const { sql } = this.ctx.storage, day = today(), hallLimit = limitOf(this.env, "ROOM_HALL_LIMIT");
    sql.exec("CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, name TEXT NOT NULL, cost INTEGER NOT NULL, PRIMARY KEY (day, name))");
    sql.exec("DELETE FROM used WHERE day <> ?", day);
    const used = (name) => sql.exec("SELECT cost FROM used WHERE day = ? AND name = ?", day, name).toArray()[0]?.cost ?? 0, fits = (name, n, limit) => used(name) + n <= limit;
    const add = (n, ...names) => { for (const name of names) sql.exec("INSERT INTO used (day, name, cost) VALUES (?, ?, ?) ON CONFLICT (day, name) DO UPDATE SET cost = cost + excluded.cost", day, name, n); return null; };
    if (hall && fits("hall", hall, hallLimit)) return add(hall, "hall"); // 会場用がいっぱいなら、ふつうの分から使う
    const plain = Math.max(cost, hall); // ふつうの分で数える数。設定を変えた時は、1試合の分（hall）だけが増えて cost が 0 のことがある。その時も、数えずに通さない
    if (!fits(`from ${source}`, plain, sourceLimit(this.env))) return "source";
    const held = Math.max(used("hall"), passOf(this.env) ? hallLimit : 0); // 会場用に空けておく分
    if (!fits("public", plain, Math.min(limitOf(this.env, "ROOM_PUBLIC_LIMIT"), TOTAL - held))) return "daily";
    return add(plain, `from ${source}`, "public");
  }
}
