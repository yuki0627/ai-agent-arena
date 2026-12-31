// Node だけで、共通の入口（worker/index.js）を通して Worker と Durable Object を動かすための代用品。
// 保存は node:sqlite（本物のSQL）、時計は node:test の mock、alarm は「予約された時刻まで時計を進めて呼ぶ」で再現する。
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";

const STUB = "data:text/javascript," + encodeURIComponent("export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }");
registerHooks({ resolve: (spec, ctx, next) => (spec === "cloudflare:workers" ? { url: STUB, format: "module", shortCircuit: true } : next(spec, ctx)) });

class FakeSocket {
  readyState = 1; received = [];
  send(text) { if (this.readyState !== 1) throw new Error("closed"); this.peer.received.push(JSON.parse(text)); }
  close() { this.readyState = 3; }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); this[0].peer = this[1]; this[1].peer = this[0]; } };
globalThis.WebSocketRequestResponsePair = class {};
// Node の Response は 101 を作れないので、その時だけ差し替える
const NodeResponse = globalThis.Response;
globalThis.Response = class extends NodeResponse {
  constructor(body, init) {
    if (init?.status !== 101) { super(body, init); return; }
    super(null); Object.defineProperty(this, "status", { value: 101 }); this.webSocket = init.webSocket;
  }
};

class FakeContext {
  constructor() {
    const db = new DatabaseSync(":memory:"), ctx = this;
    this.alarmAt = null; this.sockets = []; this.db = db;
    this.storage = {
      sql: { exec(q, ...args) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...args) : (st.run(...args), []); return { toArray: () => rows }; } },
      async setAlarm(t) { ctx.alarmAt = +t; }, async getAlarm() { return ctx.alarmAt; }, async deleteAlarm() { ctx.alarmAt = null; },
    };
  }
  acceptWebSocket(ws, tags) { this.sockets.push({ ws, tags }); }
  getWebSockets(tag) { return this.sockets.filter((x) => !tag || x.tags.includes(tag)).map((x) => x.ws); }
  getTags(ws) { return this.sockets.find((x) => x.ws === ws).tags; }
  setWebSocketAutoResponse() {}
}

const { default: worker, LiarsDiceRoom } = await import("../../../worker/index.js");
export const BASE = "/games/liars-dice";

export function makeServer(vars = {}) {
  const rooms = new Map();
  const env = { ANTHROPIC_MODEL: "claude-haiku-5-5", AI_CALL_LIMIT_PER_ROOM: "60", ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) }, ...vars };
  const open = (name) => { if (!rooms.has(name)) { const ctx = new FakeContext(); rooms.set(name, { ctx, obj: new LiarsDiceRoom(ctx, env) }); } return rooms.get(name); };
  env.LIARS_DICE_ROOM = { getByName: (name) => ({ fetch: (r) => open(name).obj.fetch(r), create: (x) => open(name).obj.create(x), takeDailyCall: () => open(name).obj.takeDailyCall() }) };
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request("https://dice.test" + BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env);
    return res.status === 101 ? res : { status: res.status, body: await res.clone().json().catch(() => null), text: await res.text() };
  };
  return { env, open, call };
}

export async function makeRoom(server, body = {}) {
  const made = (await server.call("POST", "/api/rooms", body)).body, { roomId, tokens } = made;
  const q = (role, token = tokens[role]) => `?role=${role}&token=${encodeURIComponent(token)}`;
  const entry = server.open(roomId);
  return {
    made, roomId, tokens, ctx: entry.ctx,
    get obj() { return entry.obj; },
    // Durable Object が休止から復帰した状態を再現する（メモリは空、保存だけが残る）
    restart() { entry.obj = new LiarsDiceRoom(entry.ctx, server.env); },
    state: async (role) => (await server.call("GET", `/api/rooms/${roomId}/state${q(role)}`)).body,
    post: (role, action, data = {}) => server.call("POST", `/api/rooms/${roomId}/${action}${q(role)}`, data),
    // いまの場面を見てから指す（rev を付ける）。data に rev を書けば、そちらを送る
    async move(role, data) { return this.post(role, "move", { rev: (await this.state(role)).rev, ...data }); },
    raw: (method, action, role, token, data) => server.call(method, `/api/rooms/${roomId}/${action}${q(role, token)}`, data),
    socket: async (role, token) => (await server.call("GET", `/ws/rooms/${roomId}${q(role, token)}`, undefined, { upgrade: "websocket" })),
    async ring() { // 予約された時刻まで進めて alarm を1回動かす
      const at = entry.ctx.alarmAt; if (at === null) throw new Error("alarm の予約がない");
      if (at > Date.now()) mock.timers.tick(at - Date.now());
      entry.ctx.alarmAt = null; await entry.obj.alarm();
    },
  };
}

export const human = (name) => ({ name, kind: "human" });
export const program = (name) => ({ name, kind: "program" });
export const ai = (name, strategy = "強気") => ({ name, kind: "ai", strategy });
