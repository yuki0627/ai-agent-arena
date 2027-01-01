// Node だけで、共通の入口（worker/index.js）を通して Worker と Durable Object を動かすための代用品。
// 保存は node:sqlite（本物のSQL）、時計は node:test の mock、alarm は「予約された時刻まで時計を進めて呼ぶ」で再現する。
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";

const STUB = "data:text/javascript," + encodeURIComponent("export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }");
registerHooks({ resolve: (spec, ctx, next) => (spec === "cloudflare:workers" ? { url: STUB, format: "module", shortCircuit: true } : next(spec, ctx)) });

class FakeSocket {
  readyState = 1; received = []; code = null; note = null; early = false; waiting = false;
  accept() { this.waiting = false; }
  send(text) { if (this.readyState !== 1) throw new Error("closed"); this.peer.received.push(JSON.parse(text)); }
  close(code) { if (this.waiting) throw new TypeError("accept を先に呼ぶ"); if (this.readyState === 3) return; if (this.early) { this.readyState = 3; return; } this.readyState = this.peer.readyState = 3; this.code = this.peer.code = code; }
  // 休止しても残るのは、ここへ書いたものだけ。本物と同じく写しを持つ
  serializeAttachment(x) { this.note = JSON.stringify(x); }
  deserializeAttachment() { return JSON.parse(this.note); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = new FakeSocket(); this[1] = new FakeSocket(); this[0].peer = this[1]; this[1].peer = this[0]; this[1].waiting = true; } };
globalThis.WebSocketRequestResponsePair = class {};
// Node の Response は 101 を作れないので、その時だけ差し替える
const NodeResponse = globalThis.Response;
globalThis.Response = class extends NodeResponse {
  constructor(body, init) {
    if (init?.status !== 101) { super(body, init); return; }
    super(null); Object.defineProperty(this, "status", { value: 101 }); this.webSocket = init.webSocket; init.webSocket.peer.early = false;
  }
};

export class FakeContext {
  constructor() {
    const db = new DatabaseSync(":memory:"), ctx = this;
    this.alarmAt = null; this.sockets = []; this.db = db;
    this.storage = {
      sql: { exec(q, ...args) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...args) : (st.run(...args), []); return { toArray: () => rows }; } },
      async setAlarm(t) { ctx.alarmAt = +t; }, async getAlarm() { return ctx.alarmAt; }, async deleteAlarm() { ctx.alarmAt = null; },
      async deleteAll() { for (const name of ctx.tables()) db.exec(`DROP TABLE "${name}"`); ctx.alarmAt = null; }, // compatibility_date 2026-02-24 以降は alarm も消える
    };
  }
  tables() { return this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((x) => x.name); }
  acceptWebSocket(ws) { ws.accept(); ws.early = true; this.sockets.push(ws); } // 本物と同じく、101 を返す前に切ると、理由の番号が相手に届かない
  getWebSockets() { return this.sockets.filter((ws) => ws.readyState !== 3); }
  setWebSocketAutoResponse() {}
  waitUntil() {}
}

const { default: worker, LiarsDiceRoom, RoomDesk, CrowdRoom } = await import("../../../worker/index.js");
export const BASE = "/games/liars-dice";

// 本物の観客席（worker/crowd/room.js）を、env に足す。足さなければ、観客席のない環境（wrangler.legacy.jsonc）と同じ
export function addCrowd(server) {
  const desks = new Map(), calls = [], keyOf = (n) => String(n).padStart(22, "k");
  const open = (room) => { const name = `liars-dice:${room}`; if (!desks.has(name)) { const ctx = new FakeContext(); desks.set(name, { ctx, obj: new CrowdRoom(ctx, server.env) }); } return desks.get(name); };
  server.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, method) => (...x) => { calls.push(method); return open(name.split(":")[1]).obj[method](...x); } }) };
  return {
    calls,
    // その部屋の観客席。phone(n) はスマホを1台つなぐ。pick は答える。view は、最後に届いた状態
    of(room) {
      const say = (ws, m) => open(room).obj.webSocketMessage(ws.peer, JSON.stringify(m));
      return {
        get obj() { return open(room).obj; },
        async phone(n, key = keyOf(n)) { const ws = (await open(room).obj.fetch()).webSocket; await say(ws, { type: "hello", role: "phone", key, name: `客${n}` }); return ws; },
        pick: (ws, poll, option, ask) => say(ws, { type: "pick", poll, option, ask }), // ask: 見ていた質問の印（view の poll.ask）。省くと、前の版の画面と同じで、付けない
        view(ws) { mock.timers.tick(200); return ws.received.filter((m) => m.type === "state").at(-1).view; },
        poll(id) { return open(room).obj.polls.get(id); },
        // 観客席も、休止から復帰した状態にする。メモリと一緒に、動いていたタイマーも消える（残すと、作り直す前の観客席が、後から古い状態を配ってしまう）
        restart() { const d = open(room); for (const timer of [d.obj.sending, d.obj.cheering, d.obj.aiming]) clearTimeout(timer); d.obj = new CrowdRoom(d.ctx, server.env); },
      };
    },
  };
}

export function makeServer(vars = {}) {
  const rooms = new Map();
  const env = { ANTHROPIC_MODEL: "claude-haiku-5-5", AI_CALL_LIMIT_PER_ROOM: "60", ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) }, ...vars };
  const open = (name) => { if (!rooms.has(name)) { const ctx = new FakeContext(); rooms.set(name, { ctx, obj: new LiarsDiceRoom(ctx, env) }); } return rooms.get(name); };
  env.LIARS_DICE_ROOM = { getByName: (name) => ({ fetch: (r) => open(name).obj.fetch(r), create: (x) => open(name).obj.create(x), takeDailyCall: () => open(name).obj.takeDailyCall() }) };
  const desk = { ctx: new FakeContext() }; desk.obj = new RoomDesk(desk.ctx, env); env.ROOM_DESK = { getByName: () => ({ take: (x) => desk.obj.take(x) }) };
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request("https://dice.test" + BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), env);
    return res.status === 101 ? res : { status: res.status, body: await res.clone().json().catch(() => null), text: await res.text() };
  };
  return { env, open, call, desk };
}

// 手元の画面（青・赤）が、通信のたびに言う端末の番号。画面のコードを使わないテストでは、側ごとに決まった1台とする
export const deviceOf = (role) => (role === "blue" || role === "red" ? `${role}-hand`.padEnd(22, "-") : null);

export async function makeRoom(server, body = {}) {
  const made = (await server.call("POST", "/api/rooms", body)).body, { roomId, tokens } = made;
  // 鍵はヘッダーで渡す。URL には役割だけを載せる。seat は端末の番号で、null なら付けない（前の版の画面と同じ）
  const send = (method, action, role, token = tokens[role], data, seat = deviceOf(role)) => server.call(method, `/api/rooms/${roomId}/${action}?role=${role}`, data, { ...(token !== undefined && { authorization: `Bearer ${token}` }), ...(seat && { "x-arena-seat": seat }) });
  const entry = server.open(roomId);
  // つないだだけの接続（まだ名乗っていない）。手元の側を返す
  const knock = async () => { const res = await server.call("GET", `/ws/rooms/${roomId}`, undefined, { upgrade: "websocket" }); if (res.status !== 101) throw new Error(`つながらない: ${res.status}`); return res.webSocket; };
  return {
    send, knock,
    made, roomId, tokens, ctx: entry.ctx,
    get obj() { return entry.obj; },
    // Durable Object が休止から復帰した状態を再現する（メモリは空、保存だけが残る）
    restart() { entry.obj = new LiarsDiceRoom(entry.ctx, server.env); },
    state: async (role) => (await send("GET", "state", role)).body,
    post: (role, action, data = {}) => send("POST", action, role, undefined, data),
    // いまの場面を見てから指す（rev を付ける）。data に rev を書けば、そちらを送る
    async move(role, data) { return this.post(role, "move", { rev: (await this.state(role)).rev, ...data }); },
    // つないで、最初のメッセージで名乗る
    async socket(role, token = tokens[role], seat = deviceOf(role)) { const ws = await knock(); await entry.obj.webSocketMessage(ws.peer, JSON.stringify({ type: "hello", role, token, ...(seat && { seat }) })); return ws; },
    say: (ws, text) => entry.obj.webSocketMessage(ws.peer, text),
    async ring() { // 予約された時刻まで進めて alarm を1回動かす
      const at = entry.ctx.alarmAt; if (at === null) throw new Error("alarm の予約がない");
      if (at > Date.now()) mock.timers.tick(at - Date.now());
      entry.ctx.alarmAt = null; await entry.obj.alarm();
      const { room, earliest } = entry.obj; if (room?.held?.rev === room?.rev && earliest?.rev === room?.rev && entry.ctx.alarmAt === earliest?.at && earliest.at > Date.now()) return this.ring(); // AI が早く答えた時は、宣言の間が空くまで待って出す
    },
  };
}

// 画面のテスト（JSDOM）で、別のブラウザに替える。前に残した物は消える。返り値の storage と cookies は、途中で変えられる。終わったら close を呼ぶ
//   storage: 観客席の番号を localStorage に、"ok" 残せる・"full" 容量不足（読めるが、書くと例外）・"denied" 拒否（読むだけでも例外）
//   cookies: false なら、Cookie は例外にならず、黙って捨てられる（本物のブラウザと同じ）
export function useBrowser(window, { storage = "ok", cookies = true } = {}) {
  const store = window.localStorage, before = globalThis.localStorage, jar = new Map(); store.clear();
  const now = { storage, cookies, written: [], close() { globalThis.localStorage = before; delete window.document.cookie; } };
  const guard = (key, refused) => { if (refused && key.startsWith("arena-crowd")) throw new Error("保存できない"); };
  globalThis.localStorage = { getItem(k) { guard(k, now.storage === "denied"); return store.getItem(k); }, setItem(k, x) { guard(k, now.storage !== "ok"); store.setItem(k, x); }, removeItem: (k) => store.removeItem(k) };
  Object.defineProperty(window.document, "cookie", { configurable: true, get: () => (now.cookies ? [...jar].map((x) => x.join("=")).join("; ") : ""), set(text) { now.written.push(text); if (!now.cookies) return; const [pair] = text.split("; "), at = pair.indexOf("="); jar.set(pair.slice(0, at), pair.slice(at + 1)); } });
  return now;
}

export const human = (name) => ({ name, kind: "human" });
export const program = (name) => ({ name, kind: "program" });
export const ai = (name, strategy = "強気") => ({ name, kind: "ai", strategy });
