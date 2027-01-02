// 入口。部屋を作る処理と、部屋（Durable Object）への振り分けだけを行う。
// URL は /games/agent-cypher を取り除いた形で届く（worker/router.js）。
import { TYPES, presetLoadout } from "../public/presets.js";
import { HttpError, failure, json, newToken, readBody } from "./http.js";
import { readName } from "./room.js";
import { takeRoom } from "../../../worker/rooms/index.js";

const API = /^\/api\/rooms\/([\w-]{22})\/(state|record\/\d{1,6}|voice\/[\w-]{1,40}|join|compile|save|consent|vote|guess|call|roar|start|next|skip|redo|dq|again|remove|show)$/;
const WS = /^\/ws\/rooms\/([\w-]{22})$/, PAGE = /^\/(host|watch|join|play)\/[\w-]{22}$/;

// 1つの部屋が使う Durable Object の呼び出しの見積もり。測り方は README の「仕組み」
const COST = { battle: 250, cup: 3300 };

// { mode: "battle" | "cup", name?, type? }。battle は作った人が1人目の参加者になる
async function createRoom(request, env) {
  const body = await readBody(request), mode = body.mode;
  if (mode !== "battle" && mode !== "cup") throw new HttpError(400, "bad_mode", "対戦か大会かを選んでください");
  if (body.type !== undefined && !Object.hasOwn(TYPES, body.type)) throw new HttpError(400, "bad_type", "機体の型を選んでください");
  const player = mode === "battle" ? { name: readName(body.name), loadout: body.type ? { ...presetLoadout(body.type), by: "preset" } : null } : null;
  const full = await takeRoom(env, request, { cost: COST[mode] }); if (full) throw new HttpError(429, full.code, full.message); // 入力の誤りで回数を減らさないよう、検査を全部済ませてから数える
  const roomId = newToken(), tokens = { host: newToken(), watch: newToken(), join: newToken() }, room = env.AGENT_CYPHER_ROOM.getByName(roomId);
  const made = await room.create({ id: roomId, mode, tokens, player });
  return json({ roomId, tokens: { ...tokens, player: made } }, 201);
}

async function route(request, env, { page }) {
  const { pathname } = new URL(request.url), { method } = request;
  const only = (m) => { if (method !== m) throw new HttpError(405, "method", "この操作はできません。ページを読み込み直してください"); };
  if (/^\/(api|ws)(\/|$)/.test(pathname)) {
    if (!env.AGENT_CYPHER_ROOM) throw new HttpError(503, "unavailable", "ここでは遊べません。ゲーム一覧から開き直してください"); // 以前からある Worker（wrangler.legacy.jsonc）には部屋がない
    if (pathname === "/api/rooms") { only("POST"); return createRoom(request, env); }
    const api = pathname.match(API), ws = pathname.match(WS);
    if (api) { only(/^(state|record|voice\/)/.test(api[2]) ? "GET" : "POST"); return env.AGENT_CYPHER_ROOM.getByName(api[1]).fetch(request); }
    if (ws) {
      only("GET");
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "upgrade", "WebSocketで接続してください");
      return env.AGENT_CYPHER_ROOM.getByName(ws[1]).fetch(request);
    }
    throw new HttpError(404, "not_found", "見つかりません。ページを読み込み直してください");
  }
  return PAGE.test(pathname) ? page() : null; // 中身は public/app.js が URL を見て決める
}

export async function fetch(request, env, ctx) {
  try { return await route(request, env, ctx); } catch (e) {
    if (e instanceof HttpError) return failure(e.status, e.code, e.message);
    throw e; // 想定外のものは worker/router.js がまとめて 500 にする
  }
}
