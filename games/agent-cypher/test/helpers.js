// Node だけで、共通の入口（worker/index.js）を通してこのゲームを動かすための代用品。
// 保存は node:sqlite（本物のSQL）、時計は node:test の mock。alarm は予約の時刻まで時計を進めて呼ぶ。
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";

const STUB = "data:text/javascript," + encodeURIComponent("export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }");
registerHooks({ resolve: (spec, ctx, next) => (spec === "cloudflare:workers" ? { url: STUB, format: "module", shortCircuit: true } : next(spec, ctx)) });

class FakeSocket {
  readyState = 1; received = []; note = null; code = null;
  send(text) { if (this.readyState !== 1) throw new Error("closed"); this.peer.received.push(JSON.parse(text)); }
  close(code) { this.readyState = 3; this.code = code; }
  serializeAttachment(x) { this.note = structuredClone(x); }
  deserializeAttachment() { return structuredClone(this.note); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); this[0].peer = this[1]; this[1].peer = this[0]; } };
globalThis.WebSocketRequestResponsePair = class {};
const NodeResponse = globalThis.Response; // Node の Response は 101 を作れないので、その時だけ差し替える
globalThis.Response = class extends NodeResponse {
  constructor(body, init) { if (init?.status !== 101) { super(body, init); return; } super(null); Object.defineProperty(this, "status", { value: 101 }); this.webSocket = init.webSocket; }
};

class FakeContext {
  constructor() {
    let db = new DatabaseSync(":memory:"); const ctx = this; this.alarmAt = null; this.sockets = [];
    this.storage = {
      sql: { exec(q, ...args) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...args) : (st.run(...args), []); return { toArray: () => rows }; } },
      async setAlarm(t) { ctx.alarmAt = +t; }, async deleteAll() { db = new DatabaseSync(":memory:"); ctx.alarmAt = null; },
    };
  }
  acceptWebSocket(ws) { this.sockets.push(ws); }
  getWebSockets() { return this.sockets.filter((w) => w.readyState < 3); }
  setWebSocketAutoResponse() {}
  waits = []; waitUntil(p) { this.waits.push(p); }
}

const { default: worker, AgentCypherRoom } = await import("../../../worker/index.js");
export const BASE = "/games/agent-cypher";
export { worker };

const { CrowdRoom } = await import("../../../worker/crowd/room.js");
// vars.crowd が true なら、本物の観客席（worker/crowd/）もつなぐ
export function makeServer({ crowd = false, ...vars } = {}) {
  const rooms = new Map(), seats = new Map(), env = { ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) }, ...vars };
  const open = (name) => { if (!rooms.has(name)) { const ctx = new FakeContext(); rooms.set(name, { ctx, obj: new AgentCypherRoom(ctx, env) }); } return rooms.get(name); };
  env.AGENT_CYPHER_ROOM = { getByName: (name) => ({ fetch: (r) => open(name).obj.fetch(r), create: (x) => open(name).obj.create(x), takeDailyCall: () => open(name).obj.takeDailyCall() }) };
  const seat = (name) => { if (!seats.has(name)) { const ctx = new FakeContext(); seats.set(name, { ctx, obj: new CrowdRoom(ctx, env) }); } return seats.get(name); };
  if (crowd) env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => (...x) => seat(name).obj[m](...x) }) };
  const call = async (method, path, token, body, headers = {}) => {
    const res = await worker.fetch(new Request("https://arena.test" + BASE + path, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env);
    if (res.status === 101) return res;
    const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* 画面の応答 */ }
    return { status: res.status, body: data, text };
  };
  return { env, open, call, rooms, seat };
}

export async function makeRoom(server, body) {
  const { roomId, tokens } = (await server.call("POST", "/api/rooms", null, body)).body, entry = server.open(roomId);
  const room = {
    roomId, tokens, entry,
    restart() { entry.obj = new AgentCypherRoom(entry.ctx, server.env); }, // 休止からの復帰（メモリは空、保存だけが残る）
    view: async (token) => (await server.call("GET", `/api/rooms/${roomId}/state`, token)).body.view,
    post: (action, token, data = {}) => server.call("POST", `/api/rooms/${roomId}/${action}`, token, data),
    async run(action, token, data = {}) { return room.post(action, token, { step: (await room.view(token)).step, ...data }); }, // いまの場面を見てから進める
    join: async (name) => (await room.post("join", tokens.join, { name })).body.token,
    record: (no, token) => server.call("GET", `/api/rooms/${roomId}/record/${no}`, token),
    // 予約を1つ鳴らす。時刻の決まった場面（対戦・修正）では、途中の実況を全部済ませて、次の場面まで進む
    async ring() { const from = entry.obj.room.step, timed = !!entry.obj.room.nextAt; do await room.tick(); while (timed && entry.obj.room.step === from); },
    async tick() { const at = entry.ctx.alarmAt; if (at > Date.now()) mock.timers.tick(at - Date.now()); entry.ctx.alarmAt = null; await entry.obj.alarm(); },
    async socket(first) { const res = await server.call("GET", `/ws/rooms/${roomId}`, null, undefined, { upgrade: "websocket" }), ws = res.webSocket; if (first) await entry.obj.webSocketMessage(ws.peer, first); return ws; },
  };
  return room;
}
