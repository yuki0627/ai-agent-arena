// 入口。部屋を作る処理と、部屋（Durable Object）への振り分けだけを行う。
// URL は /games/liars-dice を取り除いた形で届く（worker/router.js）。
import { DEFAULT_MODEL } from "./ai.js";
import { defaultConfig, patchAll } from "./config.js";
import { HttpError, failure, json, newToken, readBody } from "./http.js";
import { QUOTA_ID } from "./quota.js";
import { PRESETS } from "../public/presets.js";

const API = /^\/api\/rooms\/([\w-]{22})\/(state|config|start|move|standin|rematch|vote|voice\/[\w-]{1,24})$/;
const WS = /^\/ws\/rooms\/([\w-]{22})$/;

// 部屋を作る回数の上限。kind は "room"（対戦ルームを作る）か "watch"（いま1試合見る）。
// 接続元は、同じ家や会場を1つと数える（IPv6 は前半の64ビット）。会場では全員が同じ回線なので、1日の回数は多めにしてある（room.js の ROOM_LIMITS）
const sourceOf = (request) => { const ip = request.headers.get("cf-connecting-ip") ?? "unknown"; return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip; };
async function takeRoom(request, env, kind) {
  let full = null;
  try { full = await env.LIARS_DICE_ROOM.getByName(QUOTA_ID).takeRoom({ source: sourceOf(request), kind }); } catch (e) { console.warn("room_quota_unavailable", e?.name); } // 数える所の不調で、対戦まで止めない
  if (full) throw new HttpError(429, `${full}_limit`, kind === "watch" ? "見本の試合は、今日の回数がいっぱいになりました。「遊ぶ」からは対戦できます" : "今日作れる部屋の数がいっぱいになりました。明日また来てください");
}

// 「いま1試合見る」。練習プログラムどうしの部屋を作り、すぐ始める。渡すのは観戦の URL だけ。
// 名前とキャッチコピーは決まったものだけなので、読み上げの声は一度作れば使い回される
async function createDemo(request, env, base) {
  await takeRoom(request, env, "watch");
  const first = crypto.getRandomValues(new Uint32Array(1))[0] % PRESETS.length, side = (i) => { const p = PRESETS[i % PRESETS.length]; return { name: p.name, kind: "program", strategy: "", intro: p.catch }; };
  const roomId = newToken(), tokens = { spectator: newToken(), blue: newToken(), red: newToken() };
  await env.LIARS_DICE_ROOM.getByName(roomId).create({ roomId, tokens, config: { ...patchAll(defaultConfig(), { blue: side(first), red: side(first + 1) }), demo: true } });
  return json({ url: `${base}/r/${roomId}/spectator#${tokens.spectator}` }, 201);
}

async function createRoom(request, env, base) {
  const config = patchAll(defaultConfig(), await readBody(request));
  await takeRoom(request, env, "room");
  const roomId = newToken(), tokens = { spectator: newToken(), blue: newToken(), red: newToken() };
  await env.LIARS_DICE_ROOM.getByName(roomId).create({ roomId, tokens, config });
  // トークンは # の後ろに置く。ページを開く時にサーバーへ送られず、参照元としても漏れない。
  // その後の受け渡しも、URL は使わない（public/live.js）
  // 観客の予想（vote）は、だれに見られても困らないものしか出さないので、鍵を付けない
  const link = (role) => `${new URL(request.url).origin}${base}/r/${roomId}/${role}#${tokens[role]}`;
  return json({ roomId, tokens, urls: { spectator: link("spectator"), blue: link("blue"), red: link("red"), vote: `${new URL(request.url).origin}${base}/r/${roomId}/vote` } }, 201);
}

async function route(request, env, { base, page }) {
  const { pathname } = new URL(request.url), { method } = request;
  const only = (m) => { if (method !== m) throw new HttpError(405, "method", "この操作はできません"); };
  if (pathname === "/api/meta") { only("GET"); return json({ aiReady: !!env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || DEFAULT_MODEL }); }
  if (pathname === "/api/rooms") { only("POST"); return createRoom(request, env, base); }
  if (pathname === "/api/watch") { only("POST"); return createDemo(request, env, base); }
  const api = pathname.match(API), ws = pathname.match(WS);
  if (api) { only(/^(state|voice\/)/.test(api[2]) ? "GET" : "POST"); return env.LIARS_DICE_ROOM.getByName(api[1]).fetch(request); }
  if (ws) {
    only("GET");
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(426, "upgrade", "WebSocketで接続してください");
    return env.LIARS_DICE_ROOM.getByName(ws[1]).fetch(request);
  }
  if (/^\/(api|ws)(\/|$)/.test(pathname)) throw new HttpError(404, "not_found", "見つかりません");
  return pathname.startsWith("/r/") ? page() : null; // 部屋の画面。中身は public/app.js が URL を見て決める
}

export async function fetch(request, env, ctx) {
  try { return await route(request, env, ctx); } catch (e) {
    if (e instanceof HttpError) return failure(e.status, e.code, e.message);
    throw e; // 想定外のものは worker/router.js がまとめて 500 にする
  }
}
