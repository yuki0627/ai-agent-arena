// 1部屋 = 1 Durable Object。状態の保存、進行（alarm で1手ずつ）、リアルタイム配信を受け持つ。
import { DurableObject } from "cloudflare:workers";
import { SIDES, RuleError, newMatch, nextRound, play } from "./engine.js";
import { claudeMove, programMove, readMove } from "./players.js";
import { AiError, DEFAULT_MODEL, askClaude, callLimit, dailyLimit } from "./ai.js";
import { HttpError, failure, json, readBody, sameToken } from "./http.js";
import { patchAgent, patchAll } from "./config.js";
import { buildClientView } from "./view.js";

const ROLES = ["spectator", ...SIDES];
export const PACE = { ai: 900, program: 700, reveal: 2500, versus: 2400, deal: 900 };
// 全部の部屋のAI呼び出しを数える、1つだけの部屋。部屋番号は必ず22文字なので、外からこの名前には届かない
export const QUOTA_ID = "__global_quota__";
const ALARM_GRACE = 3000; // 予約の時刻をこれだけ過ぎても進んでいなければ、入れ直す
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const newStats = (now, model) => ({ startedAt: now, endedAt: null, moves: 0, rounds: 0, ai: { calls: 0, fallbacks: 0, turns: 0, totalMs: 0, minMs: null, maxMs: null, model } });

export class LiarsDiceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.stepping = false;
    this.load();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /* ---------- 保存 ---------- */
  // 表は部屋を作る時にだけ作る。でたらめな部屋番号で開かれても、保存領域を使わない
  load() {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room'").toArray().length) return;
    const row = sql.exec("SELECT * FROM room WHERE id = 1").toArray()[0];
    if (!row) return;
    this.room = {
      id: row.room_id, tokens: { spectator: row.spectator_token, blue: row.blue_token, red: row.red_token },
      config: JSON.parse(row.config), game: JSON.parse(row.game), stats: JSON.parse(row.stats), ...JSON.parse(row.progress), aiCalls: row.ai_calls,
    };
  }

  save() {
    const { config, game, stats, ready, matchNo, rev, nextAt } = this.room;
    this.ctx.storage.sql.exec("UPDATE room SET config = ?, game = ?, stats = ?, progress = ? WHERE id = 1",
      JSON.stringify(config), JSON.stringify(game), JSON.stringify(stats), JSON.stringify({ ready, matchNo, rev, nextAt }));
  }

  // Worker からだけ呼ばれる（外から届く経路はない）。検査済みの設定を受け取る
  async create({ roomId, tokens, config }) {
    if (this.room) throw new Error("room already exists");
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE room (id INTEGER PRIMARY KEY CHECK (id = 1), room_id TEXT NOT NULL, spectator_token TEXT NOT NULL, blue_token TEXT NOT NULL, red_token TEXT NOT NULL,
      created_at INTEGER NOT NULL, config TEXT NOT NULL, game TEXT NOT NULL, stats TEXT NOT NULL, progress TEXT NOT NULL, ai_calls INTEGER NOT NULL DEFAULT 0)`);
    sql.exec("INSERT INTO room (id, room_id, spectator_token, blue_token, red_token, created_at, config, game, stats, progress) VALUES (1, ?, ?, ?, ?, ?, ?, 'null', 'null', ?)",
      roomId, tokens.spectator, tokens.blue, tokens.red, Date.now(), JSON.stringify(config), JSON.stringify({ ready: { blue: false, red: false }, matchNo: 0, rev: 1, nextAt: null }));
    this.load();
  }

  // QUOTA_ID の部屋だけで使う（ほかの部屋から呼ばれる）。今日の分が残っていれば1回分を使って true を返す。
  // 日付は世界標準時なので、日本時間の朝9時に0へ戻る。途中に await がないので、同時に呼ばれても数え間違えない
  async takeDailyCall() {
    const sql = this.ctx.storage.sql, day = new Date().toISOString().slice(0, 10);
    sql.exec("CREATE TABLE IF NOT EXISTS quota (day TEXT PRIMARY KEY, used INTEGER NOT NULL)");
    const used = sql.exec("SELECT used FROM quota WHERE day = ?", day).toArray()[0]?.used ?? 0;
    if (used >= dailyLimit(this.env)) return false;
    if (!used) sql.exec("DELETE FROM quota WHERE day <> ?", day);
    sql.exec("INSERT INTO quota (day, used) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET used = used + 1", day);
    return true;
  }

  /* ---------- 受付 ---------- */
  async fetch(request) {
    try {
      const url = new URL(request.url), [, area, , , action] = url.pathname.split("/");
      const role = url.searchParams.get("role");
      if (!this.room) throw new HttpError(404, "no_room", "この部屋は見つかりません");
      if (!ROLES.includes(role) || !sameToken(url.searchParams.get("token"), this.room.tokens[role])) throw new HttpError(401, "bad_token", "このURLでは入れません");
      await this.ensureAlarm();
      if (area === "ws") return this.connect(role);
      if (action !== "state") await this.act(action, role, await readBody(request));
      return json(this.viewOf(role));
    } catch (e) {
      if (e instanceof HttpError) return failure(e.status, e.code, e.message);
      if (e instanceof RuleError) return failure(e.code === "not_your_turn" || e.code === "not_bidding" ? 409 : 400, e.code, e.message);
      console.error("room_error", e?.name);
      return failure(500, "internal", "サーバーで問題が起きました");
    }
  }

  async act(action, role, body) {
    if (action === "config") return this.configure(role, body);
    if (action === "start") return this.start(role);
    if (action === "move") return this.humanMove(role, body);
    if (action === "rematch") return this.rematch(body);
    throw new HttpError(404, "not_found", "見つかりません");
  }

  async configure(role, body) {
    const r = this.room;
    if (r.game) throw new HttpError(409, "already_started", "試合が始まっているので、設定は変えられません");
    if (role === "spectator") {
      r.config = patchAll(r.config, body);
      for (const s of SIDES) if (body.mode !== undefined || body[s] !== undefined) r.ready[s] = false;
    } else {
      if (["mode", "blue", "red"].some((k) => body[k] !== undefined)) throw new HttpError(403, "forbidden", "変えられるのは自分の設定だけです");
      r.config = { ...r.config, sides: { ...r.config.sides, [role]: patchAgent(r.config.sides[role], body, role) } };
      r.ready[role] = false;
    }
    await this.commit();
  }

  // 観戦（ホスト）はすぐ開始。プレイヤーは「準備完了」になり、待つ相手がいなければ開始する。
  // 待つ相手 = 人間の側と、いま画面を開いている側（AI の作戦を書いている途中かもしれない）
  async start(role) {
    const r = this.room;
    if (r.game) throw new HttpError(409, "already_started", "試合はもう始まっています");
    if (role !== "spectator") {
      r.ready[role] = true;
      if (!this.allSet()) return this.commit();
    }
    await this.begin();
  }

  // 試合前で、だれかが準備完了を押していて、もう待つ相手がいない
  allSet() {
    const r = this.room, here = this.presence();
    return !r.game && SIDES.some((s) => r.ready[s]) && SIDES.every((s) => r.ready[s] || (r.config.sides[s].kind !== "human" && !here[s]));
  }

  async begin() {
    const r = this.room;
    r.game = newMatch({ mode: r.config.mode }, secureRandom).state;
    r.matchNo += 1;
    r.ready = { blue: false, red: false };
    r.stats = newStats(Date.now(), this.env.ANTHROPIC_MODEL || DEFAULT_MODEL);
    await this.commit(PACE.versus);
  }

  // {edit:true} なら、作戦を直せるように試合前の画面へ戻す
  async rematch(body) {
    const r = this.room;
    if (r.game?.phase !== "match_over") throw new HttpError(409, "not_over", "試合が終わってから再戦できます");
    if (body.edit !== true) return this.begin();
    r.game = null; r.stats = null; r.ready = { blue: false, red: false };
    await this.commit();
  }

  async humanMove(role, body) {
    const r = this.room;
    if (role === "spectator") throw new HttpError(403, "forbidden", "観戦用のURLでは指せません");
    if (!r.game) throw new HttpError(409, "not_started", "試合はまだ始まっていません");
    if (r.config.sides[role].kind !== "human") throw new HttpError(403, "forbidden", "この側の手は自動で決まります");
    const { action, count, face, say, rev } = body;
    if ((action !== "bid" && action !== "doubt") || (action === "bid" && !(Number.isInteger(count) && Number.isInteger(face))) || (say !== undefined && typeof say !== "string") || !Number.isInteger(rev))
      throw new HttpError(400, "bad_move", "手の内容を読み取れません");
    // 古い画面からの操作や、送り直しで二重に届いた操作を、いまの場面の手として受け取らない
    if (rev !== r.rev) throw new HttpError(409, "stale", "画面が古くなっていました。いまの場面を見て、もう一度選んでください");
    // 検査した項目だけを渡す。think など、ほかの項目は何が入っていても読まない
    this.apply(role, readMove({ action, count, face, say }));
    await this.commit();
  }

  /* ---------- 進行 ---------- */
  apply(side, move, auto) {
    const r = this.room, st = r.stats, { state } = play(r.game, side, move);
    if (auto) (move.action === "bid" ? state.bids.at(-1) : state.history.at(-1).challenge).auto = auto;
    st.moves += 1; st.rounds = state.history.length;
    if (state.phase === "match_over") st.endedAt = Date.now();
    r.game = state;
  }

  // 保存・次の1手の予約・配信をまとめて行う。保存と予約は同じ区切りで書かれるので、片方だけ残ることはない
  async commit(extra = 0) {
    const r = this.room, g = r.game, kind = g && r.config.sides[g.turn].kind;
    r.rev += 1; r.nextAt = null;
    if (g?.phase === "round_over") r.nextAt = Date.now() + PACE.reveal;
    else if (g?.phase === "bidding" && kind !== "human") r.nextAt = Date.now() + extra + PACE[kind];
    this.save();
    const scheduled = r.nextAt ? this.ctx.storage.setAlarm(r.nextAt) : this.ctx.storage.deleteAlarm();
    this.broadcast();
    await scheduled;
  }

  // 予約が失われているか、時刻を過ぎても動いていなければ入れ直す（alarm の自動やり直しが尽きた場合などの備え）。
  // 画面からの問い合わせ（GET /state、WebSocket の sync など）のたびに呼ぶ
  async ensureAlarm() {
    const { nextAt } = this.room;
    if (!nextAt || this.stepping) return;
    const at = await this.ctx.storage.getAlarm();
    if (this.stepping || this.room.nextAt !== nextAt) return; // 調べている間に進んだ
    if (at === null || Date.now() > nextAt + ALARM_GRACE) await this.ctx.storage.setAlarm(Math.max(nextAt, Date.now()));
  }

  async alarm() {
    const r = this.room;
    if (!r?.nextAt || this.stepping) return;
    if (Date.now() < r.nextAt) return this.ctx.storage.setAlarm(r.nextAt);
    this.stepping = true;
    try { await this.step(); } finally { this.stepping = false; }
  }

  async step() {
    const r = this.room, before = r.game;
    if (before?.phase === "round_over") { r.game = nextRound(before, secureRandom).state; return this.commit(PACE.deal); }
    if (before?.phase !== "bidding") return;
    const side = before.turn, kind = r.config.sides[side].kind;
    if (kind === "human") return;
    const { move, auto } = kind === "ai" ? await this.aiMove(side) : { move: programMove(before, side, secureRandom) };
    if (r.game !== before) return; // 待っている間に状態が変わっていたら、この手は使わない
    this.apply(side, move, auto);
    await this.commit();
  }

  // AI の手。どんな失敗でも練習プログラムが代わりに指し、試合は止めない
  async aiMove(side) {
    const r = this.room, st = r.stats.ai;
    let called = false, waited = 0, out;
    const ask = async (prompt) => {
      if (!this.env.ANTHROPIC_API_KEY) throw new AiError("no_key", "APIキー未設定");
      if (r.aiCalls >= callLimit(this.env)) throw new AiError("limit", "この部屋のAI呼び出し上限");
      if (!(await this.reserveDailyCall())) throw new AiError("daily_limit", "全体の1日のAI呼び出し上限");
      // 途中で落ちても数え漏れないよう、呼ぶ前に保存する。部屋の合計と試合の記録がずれないよう、1つの文で書く
      r.aiCalls += 1; st.calls += 1; called = true;
      this.ctx.storage.sql.exec("UPDATE room SET ai_calls = ?, stats = ? WHERE id = 1", r.aiCalls, JSON.stringify(r.stats));
      const t = Date.now();
      try { return await askClaude(this.env, prompt); } finally { waited += Date.now() - t; }
    };
    try {
      const { move, replaced } = await claudeMove(r.game, side, r.config.sides[side], ask);
      out = { move, auto: replaced ? { replaced: true, reason: "反則が2回続いた" } : null };
    } catch (e) {
      const known = e instanceof AiError;
      console.warn("ai_fallback", known ? e.code : "unexpected");
      st.fallbacks += 1;
      out = { move: programMove(r.game, side, secureRandom), auto: { fallback: true, reason: known ? e.reason : "内部エラー" } };
    }
    if (called) {
      st.turns += 1; st.totalMs += waited;
      st.minMs = Math.min(st.minMs ?? waited, waited); st.maxMs = Math.max(st.maxMs ?? waited, waited);
    }
    return out;
  }

  // 数える部屋につながらない時は呼ばない（費用の安全弁なので、分からない時は止める側に倒す）
  async reserveDailyCall() {
    try { return await this.env.LIARS_DICE_ROOM.getByName(QUOTA_ID).takeDailyCall(); } catch { throw new AiError("quota_unavailable", "AI呼び出し回数を確認できない"); }
  }

  /* ---------- 配信（WebSocket Hibernation API） ---------- */
  connect(role) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [role]);
    this.broadcast(); // 接続した本人には最新の状態、ほかの人には「入室した」ことが届く
    return new Response(null, { status: 101, webSocket: client });
  }

  sockets(role) { return this.ctx.getWebSockets(role).filter((ws) => ws.readyState < 2); } // 2以上は閉じかけか、閉じた後
  presence() { return Object.fromEntries(SIDES.map((s) => [s, this.sockets(s).length > 0])); }
  viewOf(role) {
    return buildClientView(this.room, role, { now: Date.now(), presence: this.presence(), aiReady: !!this.env.ANTHROPIC_API_KEY, aiLimit: callLimit(this.env) });
  }

  broadcast() {
    for (const role of ROLES) {
      const list = this.sockets(role);
      if (!list.length) continue;
      const text = JSON.stringify({ type: "state", view: this.viewOf(role) });
      for (const ws of list) try { ws.send(text); } catch { /* 切れた相手には送れない。close の通知で片付く */ }
    }
  }

  // 画面からの操作は HTTP で受ける。ここでは、止まっていれば進行を直し、最新の状態を送り直すだけ
  async webSocketMessage(ws, message) {
    if (!this.room || message !== "sync") return;
    await this.ensureAlarm();
    try { ws.send(JSON.stringify({ type: "state", view: this.viewOf(this.ctx.getTags(ws)[0]) })); } catch { /* 待つ間に切れた */ }
  }
  async webSocketClose(ws) { await this.leave(ws); }
  async webSocketError(ws) { await this.leave(ws); }
  // 待っていた相手が準備完了を押さずに出ていった時は、残りの人だけで始められるかを見直す
  async leave(ws) {
    try { ws.close(1000); } catch { /* すでに閉じている */ }
    if (!this.room) return;
    if (this.allSet()) await this.begin(); else this.broadcast();
  }
}
