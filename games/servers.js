// サーバー側の処理を持つゲームの対応表。静的ファイルだけのゲームは、ここに書かなくてよい。
// 値は (request, env, ctx) => Response | null の関数。request の URL は /games/<id> を取り除いた形で届く。
// null を返すと、共通の「見つかりません」ページになる。ctx = { base, page } の説明は worker/router.js にある。
import { fetch as liarsDice } from "./liars-dice/src/server.js";
import { fetch as agentCypher } from "./agent-cypher/src/server.js";
import { fetch as kijo } from "./kijo/src/server.js";

export const SERVERS = { "liars-dice": liarsDice, "agent-cypher": agentCypher, kijo };
