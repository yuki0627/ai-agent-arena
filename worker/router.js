// 共通の入口。静的ファイルは Cloudflare が先に返すので、ここに届くのは「ファイルがない URL」だけ。
// /games/<id>/... を、登録されているゲームのサーバー側の処理へ渡す。
import { GAMES, baseOf } from "../games/registry.js";
import { SERVERS } from "../games/servers.js";
import { crowdRoute } from "./crowd/index.js";
import { lookOf } from "../site/crowd/looks.js";

const asset = (request, env, path) => env.ASSETS.fetch(new Request(new URL(path, request.url)));

async function notFound(request, env) {
  const page = await asset(request, env, "/404");
  return new Response(page.body, { status: 404, headers: page.headers });
}

const strip = (request, base) => {
  const url = new URL(request.url);
  url.pathname = url.pathname.slice(base.length);
  return new Request(url, request);
};

// ゲームの処理へ渡す ctx
//   base: このゲームの URL の頭（例 "/games/liars-dice"）。リンクを作る時に付ける
//   page(): このゲームの index.html を返す。画面側で URL を読んで表示を切り替えるページに使う
const runGame = (game, request, inner, env) => SERVERS[game.id](inner, env, { base: baseOf(game), page: () => asset(request, env, `${baseOf(game)}/`) });

export async function route(request, env) {
  const { pathname } = new URL(request.url);
  const game = GAMES.find((g) => pathname.startsWith(`${baseOf(g)}/`));
  // 観客席（/crowd/... と /ws/crowd/...）は、全部のゲームで共通。見た目を決めたゲーム（site/crowd/looks.js か、game.js の crowd）には、それを足したページを返す（scripts/assemble.js が作る）
  const response = game?.server ? await runGame(game, request, strip(request, baseOf(game)), env) : await crowdRoute(request, env, (g) => asset(request, env, lookOf(g) ? `/crowd/${g.id}` : "/crowd"));
  return response ?? notFound(request, env);
}

// liars-dice-online という名前で単独公開していた頃の URL。その Worker を更新する時だけ使う（worker/legacy.js）。
// ページは新しい場所へ転送する。# の後ろのトークンは、転送先へブラウザが引き継ぐ。
// API と WebSocket は、更新の瞬間に開いていた古い画面から届く。転送せずそのまま受け、
// 鍵を URL に載せて送ってきたものには、開き直すよう伝える 401 を返す（games/liars-dice/src/room.js）。
export async function routeLegacy(request, env) {
  const url = new URL(request.url), game = GAMES.find((g) => g.id === "liars-dice");
  if (url.pathname.startsWith("/r/")) return new Response(null, { status: 302, headers: { location: `${baseOf(game)}${url.pathname}${url.search}`, "referrer-policy": "no-referrer" } });
  if (/^\/(api|ws)\//.test(url.pathname)) return runGame(game, request, request, env);
  return route(request, env);
}

export const serve = (handler) => ({
  async fetch(request, env) {
    try { return await handler(request, env); } catch (e) {
      console.error("worker_error", e?.name);
      return Response.json({ error: { code: "internal", message: "サーバーで問題が起きました" } }, { status: 500, headers: { "cache-control": "no-store" } });
    }
  },
});
