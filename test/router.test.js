// 共通の入口: /games/<id>/ の振り分け、見つからない時の応答、旧 URL の互換。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { makeServer } from "../games/liars-dice/test/helpers.js";

const { default: arena } = await import("../worker/index.js"), { default: legacy } = await import("../worker/legacy.js");
const HOST = "https://arena.test", BASE = "/games/liars-dice";
const call = (worker, env, method, path, body, headers) => worker.fetch(new Request(HOST + path, { method, headers, body: body && JSON.stringify(body) }), env);
const cast = { blue: { kind: "human" }, red: { kind: "human" } };

t("ファイルのない URL は、共通の「見つかりません」ページを 404 で返す", async () => {
  const { env } = makeServer();
  for (const path of ["/nothing", "/games/", "/games/unknown/", "/games/unknown/api/rooms", "/games/liars-dice-2/api/meta", `${BASE}/nothing`, "/games/__proto__/x", "/games/constructor/x"]) { const r = await call(arena, env, "GET", path); a.equal(r.status, 404, path); a.equal(await r.text(), "page /404", path); }
});
t("ライアーズダイス: API は /games/liars-dice/ の下だけで動き、部屋の URL も同じ場所になる", async () => {
  const { env } = makeServer(), made = await (await call(arena, env, "POST", `${BASE}/api/rooms`, cast)).json(), { roomId, tokens } = made;
  a.equal(made.urls.blue, `${HOST}${BASE}/r/${roomId}/blue#${tokens.blue}`);
  const q = "?role=blue", state = await call(arena, env, "GET", `${BASE}/api/rooms/${roomId}/state${q}`, null, { authorization: `Bearer ${tokens.blue}` }); a.equal(state.status, 200); a.equal((await state.json()).role, "blue");
  a.equal((await call(arena, env, "GET", `${BASE}/ws/rooms/${roomId}${q}`, null, { upgrade: "websocket" })).status, 101);
  const page = await call(arena, env, "GET", `${BASE}/r/${roomId}/blue`); a.deepEqual([page.status, await page.text()], [200, `page ${BASE}/`]);
  for (const path of ["/api/meta", `/api/rooms/${roomId}/state${q}`, `/r/${roomId}/blue`, `/ws/rooms/${roomId}${q}`]) a.equal((await call(arena, env, "GET", path)).status, 404, path); // 旧 URL は既定の Worker では使わない
});
t("旧 Worker: /r/... は新しい場所へ転送し、API と WebSocket はそのまま受ける。鍵を URL に載せる古い画面には、開き直すよう伝える", async () => {
  const { env } = makeServer(), made = await (await call(legacy, env, "POST", "/api/rooms", cast)).json(), { roomId, tokens } = made, q = "?role=red", key = { authorization: `Bearer ${tokens.red}` };
  a.equal(made.urls.red, `${HOST}${BASE}/r/${roomId}/red#${tokens.red}`);
  const moved = await call(legacy, env, "GET", `/r/${roomId}/red`); a.equal(moved.status, 302); a.equal(moved.headers.get("location"), `${BASE}/r/${roomId}/red`); // # がないので、ブラウザが元の # を引き継ぐ
  for (const base of ["", BASE]) { a.equal((await (await call(legacy, env, "GET", `${base}/api/rooms/${roomId}/state${q}`, null, key)).json()).role, "red"); const old = await call(legacy, env, "GET", `${base}/api/rooms/${roomId}/state${q}&token=${tokens.red}`); a.deepEqual([old.status, (await old.json()).error.code], [401, "old_client"]); a.equal((await call(legacy, env, "GET", `${base}/ws/rooms/${roomId}${q}`, null, { upgrade: "websocket" })).status, 101); }
  a.equal((await call(legacy, env, "GET", "/api/meta")).status, 200); a.equal((await call(legacy, env, "GET", "/nothing")).status, 404);
});
t("旧 URL の転送先は必ず同じサイトの中", async () => {
  const { env } = makeServer();
  for (const path of ["/r//evil.example/x", "/r/../../evil", "/r/%2F%2Fevil.example"]) { const r = await call(legacy, env, "GET", path); if (r.status === 302) a.equal(new URL(r.headers.get("location"), HOST).origin, HOST, path); }
});
t("想定外の失敗は 500 にし、中身を応答にも記録にも出さない", async () => {
  const seen = mock.method(console, "error", () => {}), { env } = makeServer(); env.ASSETS = { fetch: async () => { throw new TypeError("内部の秘密"); } };
  const r = await call(arena, env, "GET", "/x"), text = await r.text(); a.equal(r.status, 500); a.ok(!text.includes("秘密")); a.ok(!JSON.stringify(seen.mock.calls.map((c) => c.arguments)).includes("秘密")); mock.restoreAll();
});
