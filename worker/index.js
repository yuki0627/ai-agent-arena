// 既定の Worker（ai-agent-arena）の入口。設定は wrangler.jsonc。
import { route, serve } from "./router.js";

// Durable Object を使うゲームは、クラスをここから公開する
export { LiarsDiceRoom } from "../games/liars-dice/src/room.js";
export { AgentCypherRoom } from "../games/agent-cypher/src/room.js";
export { KijoRoom } from "../games/kijo/src/room.js";

// 読み上げの受付（全部のゲームで共通）
export { VoiceDesk } from "./voice/desk.js";

export default serve(route);
