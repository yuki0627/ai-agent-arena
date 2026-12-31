// 以前からある Worker（liars-dice-online）を更新する時の入口。設定は wrangler.legacy.jsonc。
// 旧 URL を受け付け、すでにある部屋を引き継ぐため、Durable Object のクラス名を当時の MatchRoom のままにする。
import { routeLegacy, serve } from "./router.js";

export { LiarsDiceRoom as MatchRoom } from "../games/liars-dice/src/room.js";

export default serve(routeLegacy);
