// Node だけで、共通の入口（worker/index.js）を通して部屋（Durable Object）を動かすための代用品。
// 保存は node:sqlite（本物のSQL）、時計は node:test の mock で再現する。
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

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
    super(null, { headers: init.headers }); Object.defineProperty(this, "status", { value: 101 }); this.webSocket = init.webSocket;
  }
};

class FakeContext {
  constructor() {
    const db = new DatabaseSync(":memory:"), ctx = this;
    this.alarmAt = null; this.sockets = []; this.db = db;
    this.storage = {
      sql: { exec(q, ...args) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...args) : (st.run(...args), []); return { toArray: () => rows }; } },
      async setAlarm(t) { ctx.alarmAt = +t; }, async deleteAlarm() { ctx.alarmAt = null; },
    };
  }
  acceptWebSocket(ws, tags) { this.sockets.push({ ws, tags }); }
  getWebSockets(tag) { return this.sockets.filter((x) => !tag || x.tags.includes(tag)).map((x) => x.ws); }
  getTags(ws) { return this.sockets.find((x) => x.ws === ws).tags; }
  setWebSocketAutoResponse() {}
  waitUntil() {}
}

const { default: worker, KijoRoom } = await import("../../../worker/index.js");
export const { readCommand, EMPTY } = await import("../src/room.js");
export const BASE = "/games/kijo";

export function makeServer(vars = {}) {
  const rooms = new Map(), env = { ASSETS: { fetch: async () => new Response("page") }, ...vars };
  const open = (name) => { if (!rooms.has(name)) { const ctx = new FakeContext(); rooms.set(name, { ctx, obj: new KijoRoom(ctx, env) }); } return rooms.get(name); };
  env.KIJO_ROOM = { getByName: (name) => ({ fetch: (r) => open(name).obj.fetch(r), create: (x) => open(name).obj.create(x), takeDailyCall: () => open(name).obj.takeDailyCall(), voicesMade: (...x) => open(name).obj.voicesMade(...x) }) };
  const call = async (method, path, { body, headers = {} } = {}) => {
    const res = await worker.fetch(new Request("https://kijo.test" + BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env);
    return res.status === 101 ? res : { status: res.status, body: await res.clone().json().catch(() => null), text: await res.text() };
  };
  return { env, open, call };
}

export async function makeRoom(server, body = {}) {
  const made = (await server.call("POST", "/api/rooms", { body })).body, { roomId, urls } = made, entry = server.open(roomId);
  const tokens = Object.fromEntries(Object.entries(urls).map(([role, url]) => [role, new URL(url).hash.slice(1)]));
  const auth = (token) => ({ authorization: `Bearer ${token}` });
  return {
    made, roomId, tokens, ctx: entry.ctx,
    get obj() { return entry.obj; },
    // サーバーが入れ替わった状態を再現する（メモリは空、保存だけが残る）
    restart() { clearInterval(entry.obj.timer); entry.obj = new KijoRoom(entry.ctx, server.env); },
    state: async (role) => (await server.call("GET", `/api/rooms/${roomId}/state`, { headers: auth(tokens[role]) })).body,
    post: (role, action, body = {}) => server.call("POST", `/api/rooms/${roomId}/${action}`, { headers: auth(tokens[role]), body }),
    raw: (method, action, headers) => server.call(method, `/api/rooms/${roomId}/${action}`, { headers }),
    // 画面をつなぐ。say() は操作を送り、leave() は閉じる
    async join(role) {
      const res = await server.call("GET", `/ws/rooms/${roomId}`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `kijo, t.${tokens[role]}` } }), ws = res.webSocket;
      return {
        res, received: ws.received, last: (type) => ws.received.findLast((m) => m.type === type),
        say: (cmd) => entry.obj.webSocketMessage(ws.peer, typeof cmd === "string" ? cmd : JSON.stringify(cmd)),
        leave: () => { ws.peer.readyState = 3; return entry.obj.webSocketClose(ws.peer); },
      };
    },
  };
}
