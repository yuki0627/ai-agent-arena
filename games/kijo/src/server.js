// 入口。部屋を作る処理と、部屋（Durable Object）への振り分けだけを行う。
// URL は /games/kijo を取り除いた形で届く（worker/router.js）。
import { DEFAULT_MODEL } from "./ai.js";
import { defaultConfig, patchBoth } from "./config.js";
import { HttpError, failure, json, newToken, readBody } from "./http.js";
import { SIDES } from "../public/shared/rules.js";
import { takeRoom } from "../../../worker/rooms/index.js";

// 1つの部屋が使う Durable Object の呼び出しの見積もり。3つの画面で1試合を見て数えた（2026-12-31、手元）。
// AI どうしは1試合に約40回（実況13文の声が、部屋と受付で2回ずつ）。人どうしは、2人が1秒に1回ずつ押し続けて2分で約90回。どちらも3試合分に、余りを足してある
const COST = { human: 300, watch: 150 }, MATCH = 120; // MATCH: 1試合の分。会場用の合言葉がある人の部屋は、こちらで数える

const API = /^\/api\/rooms\/([\w-]{22})\/(state|config|ready|start|rematch|voice\/[\w-]{1,40})$/;
const WS = /^\/ws\/rooms\/([\w-]{22})$/;

async function createRoom(request, env, base) {
  const config = patchBoth(defaultConfig(), await readBody(request));
  const full = await takeRoom(env, request, { cost: SIDES.some((s) => config[s].kind === "human") ? COST.human : COST.watch, match: MATCH });
  if (full) throw new HttpError(429, full.code, full.message);
  const roomId = newToken(), tokens = { spectator: newToken(), blue: newToken(), orange: newToken() };
  await env.KIJO_ROOM.getByName(roomId).create({ roomId, tokens, config });
  // 鍵は # の後ろに置く。ページを開く時にサーバーへ送られず、参照元としても漏れない
  const link = (role) => `${new URL(request.url).origin}${base}/r/${roomId}/${role}#${tokens[role]}`;
  return json({ roomId, urls: { spectator: link("spectator"), blue: link("blue"), orange: link("orange") } }, 201);
}

async function route(request, env, { base, page }) {
  const { pathname } = new URL(request.url), { method } = request;
  const only = (m) => { if (method !== m) throw new HttpError(405, "method", "この操作はできません"); };
  if (pathname.startsWith("/r/")) return page(); // 部屋の画面。中身は public/app.js が URL を見て決める
  if (!/^\/(api|ws)(\/|$)/.test(pathname)) return null;
  if (!env.KIJO_ROOM) throw new HttpError(503, "no_rooms", "このサーバーでは2人対戦を遊べません");
  if (pathname === "/api/meta") { only("GET"); return json({ aiReady: !!env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || DEFAULT_MODEL }); }
  if (pathname === "/api/rooms") { only("POST"); return createRoom(request, env, base); }
  const api = pathname.match(API), ws = pathname.match(WS);
  if (api) { only(/^(state|voice\/)/.test(api[2]) ? "GET" : "POST"); return env.KIJO_ROOM.getByName(api[1]).fetch(request); }
  if (ws) {
    only("GET");
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "upgrade", "WebSocketで接続してください");
    return env.KIJO_ROOM.getByName(ws[1]).fetch(request);
  }
  throw new HttpError(404, "not_found", "見つかりません");
}

export async function fetch(request, env, ctx) {
  try { return await route(request, env, ctx); } catch (e) {
    if (e instanceof HttpError) return failure(e.status, e.code, e.message);
    throw e; // 想定外のものは worker/router.js がまとめて 500 にする
  }
}
