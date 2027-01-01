// ゲームの部屋から使う、観客席の入口。使い方は CONTRIBUTING.md の「観客がスマホで参加する」。
// 通信の失敗と、遅い時は、例外にせず null を返す。null の時は、観客がいないものとして試合を進める。
// 渡す物の形が違う時だけは、すぐに例外にする（作っている間に気付けるように）。
import { GAMES } from "../../games/registry.js";
import { padOf, pollOf } from "./form.js";

const WAIT_MS = 2000;
const METHODS = ["setup", "admit", "ask", "exclude", "close", "show", "clear", "cheer", "tell", "best", "reset", "status"];
const CHECK = { ask: pollOf, cheer: padOf };

export function crowdOf(env, game, room) {
  const call = async (method, args) => {
    CHECK[method]?.(...args);
    if (!env.CROWD_ROOM) return null;
    if (method === "ask" && args[0].ms) args = [{ ...args[0], by: Date.now() + WAIT_MS + args[0].ms }]; // 質問が遅れて届いても、ゲームが答えを見せた後まで受け付けないように
    let timer = 0;
    try { return await Promise.race([env.CROWD_ROOM.getByName(`${game}:${room}`)[method](...args), new Promise((done) => { timer = setTimeout(() => done(null), WAIT_MS); })]); } catch (e) { console.warn("crowd_error", method, e?.name); return null; } finally { clearTimeout(timer); }
  };
  return Object.fromEntries(METHODS.map((m) => [m, (...args) => call(m, args)]));
}

// 共通の入口（worker/router.js）から呼ぶ。/crowd/<ゲーム>/<部屋> はスマホの画面、/ws/crowd/<ゲーム>/<部屋> は通信
const PATH = /^(\/ws)?\/crowd\/([a-z0-9-]+)\/([\w-]{22})$/;
export async function crowdRoute(request, env, page) {
  const [, ws, game, room] = new URL(request.url).pathname.match(PATH) ?? [], entry = GAMES.find((g) => g.id === game);
  if (!room || !env.CROWD_ROOM || !entry) return null;
  if (!ws) return page(entry);
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return Response.json({ error: { code: "upgrade", message: "WebSocketで接続してください" } }, { status: 426 });
  return env.CROWD_ROOM.getByName(`${game}:${room}`).fetch(request);
}
