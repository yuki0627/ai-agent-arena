// 1部屋 = 1 Durable Object。参加者と作戦の保存、進行、戦闘の計算、配信を受け持つ。
// 戦闘は始まりの合図の時に最後まで計算し、記録を配る。各画面は同じ記録を、同じ開始時刻に合わせて再生する。
import { DurableObject } from "cloudflare:workers";
import { STATS, simulate, validStats } from "../public/engine.js";
import { STANDARD_LOADOUT, TYPES, candidates, practiceBot } from "../public/presets.js";
import { MAX_TEXT, readWords, unusedText } from "../public/rules.js";
import { CHEERS, CLIMB, GIFTS, ROARS, TEAM, cheerId, showDefaults } from "../public/shows.js";
import { INTRO_MS, REPLAY_MS, callTime, fightMs, lastDuel, msAt, showMs } from "../public/timeline.js";
import { crowdOf } from "../../../worker/crowd/index.js";
import { AiError, LIMITS, askClaude, dailyLimit, roomLimit } from "./ai.js";
import { CUP_SIZE, EDIT_MS, advance, cupSize, favorites, guessMatch, seers, newCup, scored, settled, shuffle, stageMatches, totals } from "./cup.js";
import { awardCues, battleCues, giftAskCue, giftCue, introCue, resultCue, spoken, tableCue, voteCue } from "./commentary.js";
import { audioOf, createPreparer, prepareFixed, remember, voiceReady } from "./say.js";
import { HttpError, bearer, failure, json, newToken, readBody, sameToken } from "./http.js";
import { buildView } from "./view.js";
import { SHOW_MS, wordCues } from "./words.js";

// 全部の部屋のAI呼び出しを数える、1つだけの部屋。部屋番号は必ず22文字なので、外からこの名前には届かない
export const QUOTA_ID = "__agent_cypher_quota__";
export const KEEP_MS = 7 * 86400000; // 使われなくなってから、部屋を消すまで
export const GIFT_MS = 10000, GIFT_SHOW_MS = 3200; // 差し入れの投票と、決まった物を見せる長さ
const LEAD_MS = 1200, STALE_MS = 2500, GRACE_MS = 800, AUTH_MS = 10000, MAX_SOCKETS = 150, CALL_LATE_MS = 800; // CALL_LATE_MS は、締め切りの間際に押した予想が届くまでの分
const secure = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const no = (status, code, message) => new HttpError(status, code, message);

const cleanName = (t) => t.normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
export function readName(value) {
  if (typeof value !== "string") throw no(400, "bad_name", "名前を入れてください");
  const name = cleanName(value);
  if (!name) throw no(400, "bad_name", "名前を入れてください");
  if ([...name].length > 12) throw no(400, "bad_name", "名前は12字以内にしてください");
  return name;
}
export function readText(value) {
  if (typeof value !== "string" || !value.trim()) throw no(400, "bad_text", "作戦を書いてください");
  const text = value.replace(/\r\n?/g, "\n");
  if ([...text].length > MAX_TEXT) throw no(400, "bad_text", `作戦は空白と改行を含めて${MAX_TEXT}字以内にしてください`);
  return text;
}
const presetOf = (text) => Object.values(TYPES).find((t) => t.text === text)?.rules ?? (text === STANDARD_LOADOUT.text ? STANDARD_LOADOUT.rules : null);

export class AgentCypherRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null; this.asking = new Set();
    this.load();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /* ---------- 保存 ---------- */
  // 表は部屋を作る時にだけ作る。でたらめな部屋番号で開かれても、保存領域を使わない
  load() {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room'").toArray().length) return;
    const row = sql.exec("SELECT data FROM room WHERE id = 1").toArray()[0];
    if (!row) return;
    this.room = JSON.parse(row.data);
    if (this.room.cup && this.room.match) this.room.match = this.room.cup.matches[this.room.cup.at]; // 保存で分かれた2つを、同じものに戻す
  }
  save() { this.ctx.storage.sql.exec("INSERT INTO room (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data", JSON.stringify(this.room)); }

  // Worker からだけ呼ばれる（外から届く経路はない）
  async create({ id, mode, tokens, player }) {
    if (this.room) throw new Error("room already exists");
    this.ctx.storage.sql.exec("CREATE TABLE room (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)");
    this.ctx.storage.sql.exec("CREATE TABLE record (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
    this.room = { id, mode, tokens, capacity: mode === "cup" ? CUP_SIZE : 4, phase: "lobby", step: 1, rev: 1, players: [], serial: 0, battles: 0, match: null, cup: null, editing: [], startsAt: null, nextAt: null, expiresAt: Date.now() + KEEP_MS, aiCalls: 0, said: [] };
    if (player) this.addPlayer({ ...player, owner: true });
    this.save(); await this.schedule();
    if (voiceReady(this.env)) this.ctx.waitUntil(prepareFixed(this.env, this.preparer));
    return this.room.players[0]?.token ?? null;
  }

  // QUOTA_ID の部屋だけで使う。今日の分が残っていれば1回分を使って true を返す（日本時間の朝9時に0へ戻る）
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
  whoIs(token) {
    const r = this.room;
    for (const role of ["host", "watch", "join"]) if (sameToken(token, r.tokens[role])) return { role };
    const player = r.players.find((p) => p.token && sameToken(token, p.token));
    return player ? { role: "player", player } : null;
  }
  async fetch(request) {
    try {
      const { pathname } = new URL(request.url), [, area, , , action, arg] = pathname.split("/");
      if (!this.room) throw no(404, "no_room", "この部屋は見つかりません");
      if (area === "ws") return this.connect();
      const who = this.whoIs(bearer(request));
      if (!who) throw no(401, "bad_token", "このURLでは入れません");
      await this.ensureAlarm();
      if (action === "record") return this.record(who, arg);
      if (action === "voice") return await this.voice(who, arg);
      if (action !== "state") { const extra = await this.act(action, who, await readBody(request)); return json({ ...extra, view: this.viewOf(this.fresh(who)) }); }
      return json({ view: this.viewOf(who) });
    } catch (e) {
      if (e instanceof HttpError) return failure(e.status, e.code, e.message);
      console.error("room_error", e?.name);
      return failure(500, "internal", "サーバーで問題が起きました。ページを読み込み直して、もう一度押してください");
    }
  }
  fresh(who) { return who.player ? { role: "player", player: this.room.players.find((p) => p.id === who.player.id) } : who; }

  async act(action, who, body) {
    if (action === "join") return this.join(who, body);
    if (["compile", "save", "consent", "vote", "guess", "call", "roar"].includes(action)) {
      if (!who.player) throw no(403, "forbidden", "参加者だけができる操作です");
      return { compile: this.compile, save: this.saveLoadout, consent: this.consent, vote: this.vote, guess: this.guess, call: this.call, roar: this.roar }[action].call(this, who.player, body);
    }
    const run = { start: this.start, next: this.next, skip: this.skip, redo: this.redo, dq: this.dq, again: this.again, remove: this.remove, show: this.setShow }[action];
    if (!run) throw no(404, "not_found", "この操作はありません。ページを読み込み直してください");
    if (who.role !== "host" && !who.player?.owner) throw no(403, "forbidden", "部屋を作った人（大会では司会者）だけができる操作です");
    // 古い画面からの操作や、二度押しで場面を飛ばさない
    if (body.step !== this.room.step) throw no(409, "stale", "画面が古くなっていました。いまの場面を見て、もう一度押してください");
    return run.call(this, body);
  }

  addPlayer({ name, loadout, owner = false, bot = false }) {
    const r = this.room, used = new Set(r.players.map((p) => p.name));
    let n = 2, unique = name; while (used.has(unique)) unique = `${[...name].slice(0, 10).join("")}${n++}`;
    const p = { id: `p${++r.serial}`, name: unique, token: bot ? null : newToken(), owner, bot, consent: false, loadout: loadout ?? null, draft: null, aiCalls: 0 };
    r.players.push(p); return p;
  }
  async join(who, body) {
    const r = this.room;
    if (who.role !== "join" && who.role !== "host") throw no(403, "forbidden", "参加用のURLから入ってください");
    const name = readName(body.name);
    if (r.phase !== "lobby") throw no(409, "closed", "受付は締め切られました");
    if (r.players.filter((p) => !p.bot).length >= r.capacity) throw no(409, "full", `定員の${r.capacity}人に達しました`);
    const p = this.addPlayer({ name });
    await this.commit();
    return { token: p.token };
  }
  async remove(body) {
    const r = this.room;
    if (r.phase !== "lobby") throw no(409, "closed", "受付の間だけできます");
    const p = r.players.find((x) => x.id === body.id && !x.owner);
    if (!p) throw no(404, "no_player", "その参加者は見つかりません");
    r.players = r.players.filter((x) => x !== p);
    for (const ws of this.sockets((a) => a.id === p.id)) ws.close(4001, "removed");
    await this.commit();
  }

  /* ---------- 作戦 ---------- */
  // 場面が終わる時刻。修正だけは、締め切り際に送った分が届くまで少し待つ。保存の受付も、次へ進む予約も、この時刻を使う
  dueAt() { const { phase, nextAt } = this.room; return nextAt && nextAt + (phase === "edit" ? GRACE_MS : 0); }
  canEdit(p) {
    const r = this.room;
    if (r.phase === "lobby") return true;
    return r.phase === "edit" && r.editing.includes(p.id) && Date.now() < this.dueAt();
  }
  mustEdit(p) { if (!this.canEdit(p)) throw no(409, "locked", "いまは作戦を変えられません。次に作戦を直す画面が出るまで待ってください"); }

  async compile(p, body) {
    this.mustEdit(p);
    const text = readText(body.text), { step } = this.room;
    const known = [p.draft, p.loadout].find((d) => d?.text === text && d.by !== "words") ?? (presetOf(text) ? { rules: presetOf(text), by: "preset" } : null);
    if (known) { p.draft = { text, rules: known.rules, by: known.by ?? "preset", reason: null, missed: known.missed ?? [] }; this.save(); return { draft: p.draft }; } // 同じ文なら、もう一度AIを呼ばない
    if (this.asking.has(p.id)) throw no(409, "busy", "いま読み取っています。少し待ってください");
    this.asking.add(p.id);
    let draft;
    try { draft = { text, rules: await this.askAi(p, text), by: "ai", reason: null }; draft.missed = unusedText(text, draft.rules); } catch (e) {
      const reason = e instanceof AiError ? e.reason : "読み取りの途中で問題が起きました";
      console.warn("compile_fallback", e instanceof AiError ? e.code : "unexpected");
      const { rules, missed } = readWords(text); draft = { text, rules, by: "words", reason, missed };
    } finally { this.asking.delete(p.id); }
    if (!draft.rules.length) {
      const detail = draft.missed.length ? `使えない文は「${draft.missed.join("」「")}」です。` : "";
      throw no(422, "unreadable", `行動を読み取れませんでした。${detail}「敵が近ければ格闘する。」のように、いつ・何をするかを日本語で書いてください。「〜しない」だけの文は使えません`);
    }
    if (!this.room.players.includes(p)) throw no(409, "gone", "参加が取り消されました");
    if (!this.canEdit(p) || step !== this.room.step) throw no(409, "late", "読み取りが終わる前に、場面が変わりました。出場するのは、前に保存した作戦です"); // 待つ間に場面が変わった
    p.draft = draft; this.save();
    return { draft };
  }
  async askAi(p, text) {
    const r = this.room;
    if (!this.env.ANTHROPIC_API_KEY) throw new AiError("no_key", "AIにつながっていません");
    if (p.aiCalls >= LIMITS.player) throw new AiError("player_limit", "1人がAIを使える回数の上限に達しました");
    if (r.aiCalls >= roomLimit(this.env, r.mode)) throw new AiError("room_limit", "この部屋でAIを使える回数の上限に達しました");
    p.aiCalls++; r.aiCalls++; this.save(); // 途中で落ちても数え漏れないよう、呼ぶ前に保存する
    const back = (code, reason) => { p.aiCalls--; r.aiCalls--; this.save(); return new AiError(code, reason); }; // Claude を呼ばなかった分は、数えない
    let ok;
    // 数える部屋につながらない時は呼ばない（費用の安全弁なので、止める側に倒す）
    try { ok = await this.env.AGENT_CYPHER_ROOM.getByName(QUOTA_ID).takeDailyCall(); } catch { throw back("quota", "AIの残り回数を確かめられませんでした"); }
    if (!ok) throw back("daily_limit", "全員で1日にAIを使える回数の上限に達しました");
    return askClaude(this.env, text);
  }
  async saveLoadout(p, body) {
    this.mustEdit(p);
    const text = readText(body.text), src = [p.draft, p.loadout].find((d) => d?.text === text) ?? (presetOf(text) ? { rules: presetOf(text), by: "preset" } : null);
    if (!src) throw no(409, "not_read", "先に「作戦を読み取る」を押して、行動の順番を確かめてください");
    let { type, stats } = p.loadout ?? STANDARD_LOADOUT;
    if (this.room.phase === "lobby") {
      if (!Object.hasOwn(TYPES, body.type)) throw no(400, "bad_type", "機体の型を選んでください");
      if (!validStats(body.stats)) throw no(400, "bad_stats", "能力は1つ10〜30、合計100にしてください");
      type = body.type; stats = Object.fromEntries(STATS.map((k) => [k, body.stats[k]]));
    }
    p.loadout = { type, stats, text, rules: src.rules, by: src.by ?? "preset", missed: src.missed ?? [] }; p.draft = null; // 前に読み取っただけの文が、保存した作戦より先に出ないようにする
    if (typeof body.consent === "boolean") p.consent = p.live = body.consent;
    await this.commit();
  }
  // live は、戦いの途中にも出してよいか。前の作りの同意（結果の画面と表彰だけ）で保存した部屋には無いので、出さない
  async consent(p, body) { p.consent = p.live = body.consent === true; await this.commit(); }

  /* ---------- 進行 ---------- */
  // cues は、この場面で読む実況（commentary.js）。from からの時刻が来るまで、部屋の中にだけ持つ
  go(phase, nextAt = null, cues = [], from = Date.now()) { const r = this.room; r.phase = phase; r.step++; r.nextAt = nextAt; r.say = { from, next: 0, cues: this.named(cues) }; if (phase !== "edit") r.editing = []; }
  // 大会の練習機は、見た目の型だけを変え、中身は標準機にする。作戦を書いた人より、練習機が勝ち上がらないように
  fillBots(total) { const r = this.room; for (let i = 0; r.players.length < total; i++) { const b = { ...practiceBot(this.botFrom + i), ...(r.mode === "cup" && { stats: STANDARD_LOADOUT.stats, text: STANDARD_LOADOUT.text, rules: STANDARD_LOADOUT.rules }) }; this.addPlayer({ name: b.name, bot: true, loadout: { type: b.type, stats: b.stats, text: b.text, rules: b.rules, by: "preset" } }); } }
  get botFrom() { return this.room.mode === "cup" ? 0 : this.room.battles * 3; }

  // 司会者の「開始」。大会は最初に組み分け、2回目からは次の1戦
  async start() {
    const r = this.room;
    if (r.phase === "lobby" && r.mode === "cup") {
      if (!r.players.length) throw no(409, "empty", "参加者がまだいません");
      this.fillBots(cupSize(r.players.length));
      r.cup = newCup(r.players.filter((p) => !p.bot).map((p) => p.id), r.players.filter((p) => p.bot).map((p) => p.id), secure);
      this.openSeats(); this.go("draw"); this.ahead([this.intro(r.cup.matches[0])]); return void (await this.commit());
    }
    if (r.phase === "lobby") {
      if (!r.players.length) throw no(409, "empty", "参加者がまだいません");
      r.players = r.players.filter((p) => !p.bot); this.fillBots(4);
      // 一人で遊ぶ時は、勝ち抜き。1位になるたびに次の戦場へ進む（again）
      const climb = r.players.filter((p) => !p.bot).length === 1 ? { at: 0, lap: 1, ...r.climb } : null;
      r.match = { id: "", players: shuffle(r.players.map((p) => p.id), secure), slots: [0, 1, 2, 3], dq: [], ...(climb && { climb, ...(CLIMB[climb.at] && { arena: CLIMB[climb.at] }) }) };
      return this.fight();
    }
    if (r.phase !== "ready") throw no(409, "not_ready", "いまは開始できません。ページを読み込み直して、いまの場面を確かめてください");
    if (this.shows.gift && r.match.gift === undefined && await this.askGift()) return;
    if (this.room.phase !== "ready") return;
    r.match.gift ??= null; return this.fight(); // 投票なしで始めた戦いは、再試合でも投票なし
  }

  /* ---------- 観客席（worker/crowd/）。つながらない時は、だれもいないものとして進める ---------- */
  get crowd() { return crowdOf(this.env, "agent-cypher", this.room.id); }
  // 観客席への合図は、返事を待たずに、頼んだ順に送る
  seat(run) { this.seating = (this.seating ?? Promise.resolve()).then(() => this.room && run(this.crowd)).catch((e) => console.warn("crowd_failed", e?.name)); this.ctx.waitUntil(this.seating); }
  // 大会の参加者を、観客席にも入れておく。鍵は、出番でない間だけ、その人の画面に渡す（view.js）
  openSeats() {
    if (!this.shows.cheer && !this.shows.gift) return;
    this.seat(async (crowd) => {
      const opened = await crowd.setup({ title: "AGENT CYPHER" }); if (!opened) return;
      const people = this.room.players.filter((p) => !p.bot), got = await Promise.all(people.map((p) => crowd.admit({ who: p.id, name: p.name }))); if (!this.room) return;
      this.room.seats = { screen: opened.screen, keys: Object.fromEntries(people.flatMap((p, i) => (got[i] ? [[p.id, got[i].key]] : []))) }; await this.commit();
    });
  }
  // 差し入れの投票。出番でない人が1人もいなければ false を返し、そのまま戦いを始める
  async askGift() {
    const { seats, match: m } = this.room; if (!seats || !this.sockets((a) => a.id && !m.players.includes(a.id)).length) return false;
    this.go("gift", Date.now() + GIFT_MS, [giftAskCue()]); const id = `gift-${this.room.step}`; m.poll = id;
    this.seat((crowd) => crowd.ask({ id, title: "観客の差し入れ。どれにする？", note: "大会に登録した人の票で決まります", options: GIFTS.map(({ id: x, name, note, color }) => ({ id: x, label: name, note, color })), ms: GIFT_MS, except: m.players }));
    await this.commit(); return true;
  }
  // 締め切り → 決まった物を3秒見せる → 戦い。だれも選ばなければ、すぐ戦いへ
  async closeGift() {
    const r = this.room, { step, match: m } = r; if (m.gift !== undefined) { this.seat((crowd) => crowd.clear(m.poll)); return this.fight(); }
    r.nextAt = Date.now() + 5000; this.save(); await this.schedule(); // 待っている間に止まっても、5秒後にやり直す
    // みんなの答えは、観客席では見せない。数えない人の票も混ざるため
    const votes = (await this.crowd.close(m.poll))?.people ?? [];
    // 待っている間に、司会者の締め切りや、やり直しの予約が先に済んでいたら、何もしない。同じ戦いを2回始めないため
    if (this.room !== r || r.match !== m || r.step !== step || m.gift !== undefined) return;
    // 会場のQRコードからは、だれでも、何台でも入れる。出場者が別の端末で選べないよう、大会に登録した、出番でない人の票だけを数える
    const counts = {}; for (const { who, pick } of votes) if (r.players.some((p) => p.id === who) && !m.players.includes(who)) counts[pick] = (counts[pick] ?? 0) + 1;
    const most = Math.max(0, ...Object.values(counts)), top = Object.keys(counts).filter((k) => counts[k] === most);
    m.gift = top.length ? top[Math.floor(secure() * top.length)] : null; m.votes = counts; if (!m.gift) return this.closeGift();
    r.nextAt = Date.now() + GIFT_SHOW_MS; r.say = { from: Date.now(), next: 0, cues: [giftCue(m.gift)] }; await this.commit();
  }
  // 声援のボタンを出す・片付ける。脱落した時刻は、その人の画面に鍵を渡すために使う
  openCheer(rec) {
    const r = this.room, m = r.match; if (!r.cup || !this.shows.cheer || !r.seats) return;
    m.outs = Object.fromEntries(rec.events.filter((e) => e.type === "out").map((e) => [m.players[e.who], r.startsAt + Math.ceil(msAt(rec, e.t))]));
    const options = m.players.map((id, i) => ({ id, label: r.players.find((p) => p.id === id).name, color: TEAM[i] })); this.seat(async (crowd) => {
      if (m.poll) await crowd.clear(m.poll) ?? await crowd.clear(m.poll); // 投票が残っていると、声援のボタンが出ない
      await crowd.cheer({ id: cheerId(m.no), title: "声援を送る", options, words: CHEERS }); // except は使わない。脱落した人は、その戦いの間に声援を送れるようになるため
    });
  }
  async fight() {
    const r = this.room, m = r.match, byId = new Map(r.players.map((p) => [p.id, p]));
    const crew = m.players.map((id) => byId.get(id).loadout ?? STANDARD_LOADOUT);
    m.no = ++r.battles; if (!r.cup) m.id = `b${m.no}`;
    m.seed = Math.floor(secure() * 2 ** 32); m.dq = [];
    const { used, shade, dealt, bots, ranking, ...log } = simulate(crew.map((l, i) => ({ stats: l.stats, rules: l.rules, slot: m.slots[i] })), m.seed, m.gift ?? null, m.arena);
    Object.assign(m, { ranking, stats: bots, used, shade, dealt, rules: crew.map((l) => l.rules) });
    m.players.forEach((id, i) => { const p = byId.get(id); if (!p.bot) p.last = { rules: m.rules[i], ticks: used[i] }; }); // 次に直す時の参考に、本人にだけ見せる
    const on = this.shows, rec = { ...log, bots, ranking: ranking.map(({ points, ...x }) => x), players: m.players, show: { focus: on.focus, replay: on.replay && ["semi", "final"].includes(m.stage) } };
    this.ctx.storage.sql.exec("INSERT INTO record (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data", String(m.no), JSON.stringify(rec));
    this.ctx.storage.sql.exec("DELETE FROM record WHERE CAST(id AS INTEGER) <= ?", m.no - 20);
    r.startsAt = Date.now() + LEAD_MS;
    const time = r.cup && callTime(rec); m.calls = {}; // 再試合では、予想もやり直す
    m.duel = time ? { bots: lastDuel(rec).bots.map((i) => m.players[i]), from: r.startsAt + time.from, until: r.startsAt + time.until } : null;
    // 掛け声。まだ脱落していない間だけ出せる。いつ脱落するかは、画面へは送らない
    m.roars = {}; m.stands = Object.fromEntries(m.players.map((id, i) => [id, Math.floor(bots[i].outAt === null ? INTRO_MS + fightMs(rec) : msAt(rec, bots[i].outAt))]));
    const cues = battleCues(rec, m.no, this.voices(m)), next = r.cup?.matches[r.cup.at + 1];
    const words = on.words ? wordCues(rec, m.players.map((id, i) => ({ open: !byId.get(id).bot && byId.get(id).live === true, rules: m.rules[i] }))) : [];
    this.openCheer(rec); this.go("battle", r.startsAt + showMs(rec), [...cues, ...words].sort((a, b) => a.at - b.at), r.startsAt);
    this.ahead([cues.at(-1), ...cues.slice(0, -1), resultCue(m.no, scored(m), false, this.voices(m)), next && this.intro(next)]); // 名前の入る決着の文を、一番先に
    await this.commit();
  }
  // これから読む文の音声を、サーバーの中だけで先に作っておく（say.js）。返事は待たず、画面にも知らせない
  get preparer() { return (this.preparing ??= createPreparer(this.env, this.room.id)); }
  ahead(cues) { if (voiceReady(this.env)) this.ctx.waitUntil(this.preparer(this.named(cues).flatMap((c) => c.lines))); }
  // 参加者が自由に付けた名前が入る文に印を付ける。読み上げの受付が、人の書いた文の上限（VOICE_TYPED_LIMIT）で数える
  named(cues) {
    const names = this.room.players.filter((p) => !p.bot).map((p) => spoken(p.name, p.loadout?.type));
    return cues.filter(Boolean).map((c) => ({ ...c, lines: c.lines.map((l) => (names.some((n) => l.text.includes(n)) ? { ...l, typed: true } : l)) }));
  }
  // 実況の音声。受け付けるのは、もう読む時刻が来て配った文だけ
  voice(who, id) {
    const line = who.role !== "join" && this.room.said?.find((x) => x.id === id && !x.local);
    if (!line) throw no(404, "no_line", "この文はありません");
    return audioOf(this.env, this.room.id, line);
  }
  // 「次へ」。60秒の修正は、時間が来るか、司会者が締め切るまで
  async next() {
    const r = this.room;
    if (!r.cup) throw no(409, "not_cup", "大会だけの操作です");
    if (r.phase === "draw") { r.match = r.cup.matches[0]; this.go("ready", null, [this.intro()]); }
    else if (["result", "table", "edit"].includes(r.phase)) {
      const to = advance(r.cup, r.phase, secure);
      r.match = r.cup.matches[r.cup.at];
      this.go(to.phase, to.phase === "edit" ? Date.now() + EDIT_MS : null, [to.phase === "ready" ? this.intro() : to.phase === "table" ? tableCue(r.cup.table.kind) : to.phase === "vote" ? voteCue() : null]);
      if (to.phase === "edit") { r.editing = to.who; this.ahead([this.intro(r.cup.matches[r.cup.at + 1])]); }
      if (to.phase === "vote") this.ahead([this.awards().at(-1)]);
    } else if (r.phase === "vote") {
      const cues = this.awards(), from = Date.now(); this.go("champion", null, cues, from); this.ahead(cues);
      r.award = Object.fromEntries(cues.filter((c) => c.show).map((c) => [c.show, from + c.at])); // どの画面も、同じ時刻に発表する
    }
    else throw no(409, "wrong_phase", "いまは進めません。ページを読み込み直して、いまの場面を確かめてください");
    await this.commit();
  }
  async skip() { if (this.room.phase === "gift") return this.closeGift(); if (this.room.phase !== "battle") throw no(409, "wrong_phase", "対戦中だけできます"); this.showResult(true); await this.commit(); }
  showResult(cut) { const m = this.room.match; if (m.outs) this.seat((crowd) => crowd.cheer(null)); this.go("result", null, [resultCue(m.no, scored(m), cut, this.voices(m))]); }
  voices(m) { const { players } = this.room; return m.players.map((id) => { const p = players.find((x) => x.id === id); return spoken(p.name, p.loadout?.type); }); } // 出場順の、声に出す名前
  awards() { const { players, cup } = this.room, call = (id) => { const p = players.find((x) => x.id === id); return spoken(p.name, p.loadout?.type); }; return awardCues({ known: settled(cup), champion: call(cup.champion), favorites: favorites(cup.votes).winners.map(call), seers: (seers(cup)?.ids ?? []).map(call), losers: this.shows.secret && !settled(cup) ? totals(stageMatches(cup, "final"), cup.lots).slice(2).reverse().map((x) => call(x.id)) : null }); }
  isOpen(seat) { const { match, players } = this.room; return players.find((p) => p.id === match?.players[seat])?.live === true; } // 戦いの途中で取り消した人の文は、もう出さない
  get shows() { return { ...showDefaults(), ...this.room.show }; }
  // 演出の入り切り。受付の間だけ変えられる
  async setShow(body) {
    if (this.room.phase !== "lobby") throw no(409, "closed", "演出は、受付の間だけ変えられます");
    if (!Object.hasOwn(showDefaults(), body.id) || typeof body.on !== "boolean") throw no(400, "bad_show", "演出の名前か、入り切りの指定が違います");
    this.room.show = { ...this.shows, [body.id]: body.on }; await this.commit();
  }
  intro(match = this.room.match) { const { players } = this.room; return introCue(match, match.players.map((id) => { const p = players.find((x) => x.id === id); return { name: p.name, type: p.loadout?.type ?? "standard" }; })); }
  // 記録が見られなかった時など。同じ位置・同じ作戦で、もう一度
  async redo() {
    const r = this.room; if (r.phase !== "result") throw no(409, "wrong_phase", "結果の画面でだけできます");
    if (!r.cup) return this.fight();
    this.preparer.drop(`${r.match.no}-`); r.match.ranking = null; r.match.dq = []; this.go("ready", null, [this.intro()]); await this.commit(); // 大会では、紹介からやり直して、司会者の合図で始める
  }
  // 反則にする・取り消すを、はっきり指定して受け取る。二重に届いても結果は変わらない
  async dq(body) {
    const r = this.room, i = r.match?.players.indexOf(body.id) ?? -1;
    if (r.phase !== "result" || !r.cup || i < 0) throw no(409, "wrong_phase", "大会の結果の画面でだけできます");
    if (typeof body.dq !== "boolean") throw no(400, "bad_dq", "反則にするか、取り消すかを選んでください");
    if (r.match.dq.includes(i) === body.dq) return;
    r.match.dq = r.match.dq.filter((x) => x !== i); if (body.dq) r.match.dq.push(i);
    r.say = { from: Date.now(), next: 0, cues: this.named([resultCue(r.match.no, scored(r.match), true, this.voices(r.match))]) }; // 直した順位を読み直す
    await this.commit();
  }
  // 大会ではない部屋の再戦。{edit:true} なら作戦を直す画面へ戻す
  async again(body) {
    const r = this.room;
    if (r.cup || r.phase !== "result") throw no(409, "wrong_phase", "対戦が終わってからできます");
    const { climb, ranking, players } = r.match; r.players = r.players.filter((p) => !p.bot);
    if (climb) { const won = players[ranking[0].who] === r.players[0]?.id, at = climb.at + (won ? 1 : 0); r.climb = { at: at % CLIMB.length, lap: climb.lap + (at >= CLIMB.length ? 1 : 0) }; }
    r.match = null; this.go("lobby");
    if (body.edit === true) return void (await this.commit());
    return this.start();
  }
  async vote(p, body) {
    const r = this.room;
    if (r.phase !== "vote") throw no(409, "wrong_phase", "投票の時間ではありません");
    if (body.id === p.id) throw no(400, "self", "自分以外の機体を選んでください");
    if (!candidates(r.players).some((x) => x.id === body.id)) throw no(404, "no_player", "その機体は、投票の候補にありません");
    r.cup.votes[p.id] = body.id; await this.commit();
  }
  // 出番でない人の、勝者の予想。始まるまで選び直せる
  async guess(p, body) {
    const r = this.room, m = r.cup && guessMatch(r.cup, r.phase, r.editing);
    if (!m) throw no(409, "wrong_phase", "いまは予想できません。戦いが始まる前に選んでください");
    if (m.players.includes(p.id)) throw no(400, "self", "自分が出る戦いは予想できません");
    if (!m.players.includes(body.id)) throw no(404, "no_player", "次の戦いに出る機体から選んでください");
    m.guesses = { ...m.guesses, [p.id]: body.id }; await this.commit();
  }
  // 決勝の最終対決で、どちらが勝つかの予想。戦っている2人のほかの全員が、始まってから数秒の間だけ選べる。脱落した人も選べる
  async call(p, body) {
    const r = this.room, m = r.match, now = Date.now();
    if (r.phase !== "battle" || !m?.duel || now < m.duel.from || now > m.duel.until + CALL_LATE_MS) throw no(409, "wrong_phase", "予想の受付は終わりました");
    if (body.step !== r.step) throw no(409, "stale", "画面が古くなっていました。いまの対決を見て、もう一度選んでください"); // 遅れて届いた、前の戦いへの予想を混ぜない。決勝は3戦とも同じ4機なので、機体の id では見分けられない
    if (m.duel.bots.includes(p.id)) throw no(400, "self", "自分が出る対決は予想できません");
    if (!m.duel.bots.includes(body.id)) throw no(404, "no_player", "残っている2機から選んでください");
    m.calls = { ...m.calls, [p.id]: body.id }; await this.commit();
  }
  // 戦っている人の掛け声。1戦に1回だけ、自分の機体が動いている間に出せる。戦いの記録には触らないので、勝ち負けは変わらない
  async roar(p, body) {
    const r = this.room, m = r.match, at = Date.now() - r.startsAt;
    if (r.phase !== "battle" || !m || !this.shows.roar || at < INTRO_MS) throw no(409, "wrong_phase", "いまは掛け声を出せません");
    if (!m.players.includes(p.id)) throw no(400, "not_fighting", "掛け声を出せるのは、戦っている人だけです");
    if (body.step !== r.step) throw no(409, "stale", "前の戦いの掛け声です。いまの戦いで、もう一度押してください"); // 遅れて届いた前の戦いの分で、この戦いの1回を使わない
    if (!Number.isInteger(body.word) || !ROARS[body.word]) throw no(404, "no_word", "掛け声を選んでください");
    if (m.roars?.[p.id]) throw no(409, "already", "掛け声は、1戦に1回だけです");
    if (at >= (m.stands?.[p.id] ?? 0)) throw no(409, "fallen", "機体が動いている間だけ、掛け声を出せます");
    m.roars = { ...m.roars, [p.id]: { word: body.word, at } }; await this.commit();
  }

  async commit() {
    const r = this.room; r.rev++;
    const now = Date.now(); if (r.expiresAt < now + KEEP_MS - 3600000) r.expiresAt = now + KEEP_MS; // 予約の書き直しを1時間に1回までにする
    const cues = this.takeCues();
    this.save(); const scheduled = this.schedule(); this.broadcast(); this.tell(cues); await scheduled;
  }
  // 時刻が来た実況を取り出す。止まっていて遅れた分は、場面と合わないので捨てる
  takeCues() {
    const { say } = this.room, now = Date.now(), out = []; if (!say) return out;
    while (say.next < say.cues.length && say.from + say.cues[say.next].at <= now) { const c = say.cues[say.next++]; if (now - say.from - c.at <= STALE_MS && (!c.words || this.isOpen(c.words.who))) out.push(c); }
    if (out.length) this.room.said = remember(this.room.said ?? [], out.flatMap((c) => c.lines)); // 場面が変わった後に音声を取りに来ても、渡せるようにする
    return out;
  }
  // 聞く画面が1つもない時は、実況のために起きない
  nextCueAt() { const { say } = this.room, c = say?.cues[say.next]; return c && this.listeners().length ? say.from + c.at : Infinity; }
  listeners() { return this.sockets((a) => a.role !== "join"); }
  // 場面の知らせ（view）には入れない。後からつないだ画面に、済んだ実況を読ませないため
  //   作戦の文には、出す時刻（at）を付ける。画面の準備が遅れた時に、もう終わった動きの文を出さないため
  tell(cues) { for (const { at, lines, cut, words } of cues) { const { step, say } = this.room, text = JSON.stringify(words ? { type: "words", step, at: say.from + at, ...words } : { type: "say", step, lines, cut }); for (const ws of this.listeners()) try { ws.send(text); } catch { /* 切れた相手には送れない */ } } }
  // 途中から開いた画面に、いま出ているはずの作戦の文を送り直す。決まり手の文は、見せ直しが終わるまで出ている
  catchUp(ws) {
    const { say, step } = this.room, at = Date.now() - (say?.from ?? 0);
    const c = say?.cues.slice(0, say.next).findLast((x) => x.words && at < x.at + (x.words.final ? REPLAY_MS - 200 : SHOW_MS)); if (c && this.isOpen(c.words.who)) try { ws.send(JSON.stringify({ type: "words", step, at: say.from + c.at, ...c.words })); } catch { /* 切れた相手には送れない */ }
  }
  async schedule() {
    const at = Math.min(this.dueAt() ?? Infinity, this.nextCueAt(), this.room.expiresAt);
    if (this.alarmAt !== at) { this.alarmAt = at; await this.ctx.storage.setAlarm(at); }
  }
  // 予約が失われていた時の備え。画面からの問い合わせのたびに調べる
  async ensureAlarm() { const due = this.dueAt(); if (due && Date.now() > due + 2000) await this.alarm(); }
  async alarm() {
    const r = this.room; this.alarmAt = null;
    if (!r) return;
    if (r.nextAt && Date.now() >= this.dueAt()) {
      if (r.phase === "battle") { this.showResult(false); return this.commit(); }
      if (r.phase === "edit") return this.next();
      if (r.phase === "gift") return this.closeGift();
      r.nextAt = null;
    }
    if (Date.now() >= r.expiresAt) { for (const ws of this.ctx.getWebSockets()) ws.close(4004, "expired"); this.room = null; return this.ctx.storage.deleteAll(); }
    const from = r.say?.next ?? 0, cues = this.takeCues(), shown = r.say?.cues.slice(from, r.say.next).some((c) => c.show); // 表彰で、発表の時刻が来た物を、画面へ送る
    if (shown) { r.rev++; this.save(); this.broadcast(); } else if (cues.length) this.save();
    this.tell(cues);
    await this.schedule();
  }

  /* ---------- 配信 ---------- */
  record(who, no_) {
    const r = this.room;
    if (who.role === "join" || !/^\d+$/.test(no_ ?? "")) throw no(404, "no_record", "その記録は見つかりません");
    const row = this.ctx.storage.sql.exec("SELECT data FROM record WHERE id = ?", no_).toArray()[0];
    if (!row || Number(no_) > r.battles) throw no(404, "no_record", "その記録は見つかりません");
    // 前の作りで保存した記録には、順位点が入っている。表彰まで伏せる物なので、返す時に外す
    const data = !row.data.includes('"points"') ? row.data : JSON.stringify({ ...JSON.parse(row.data), ranking: JSON.parse(row.data).ranking.map(({ points, ...x }) => x) });
    return new Response(data, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  // トークンは URL に載せず、つないだ後の最初のメッセージで受け取る
  connect() {
    const all = this.ctx.getWebSockets(), now = Date.now();
    for (const ws of all) { const a = ws.deserializeAttachment(); if (!a?.role && now - (a?.at ?? 0) > AUTH_MS) ws.close(4000, "no token"); }
    if (all.filter((ws) => ws.readyState < 2).length >= MAX_SOCKETS) throw no(503, "crowded", "つないでいる画面が多すぎます");
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ at: now });
    return new Response(null, { status: 101, webSocket: client });
  }
  sockets(test) { return this.ctx.getWebSockets().filter((ws) => { const a = ws.readyState < 2 && ws.deserializeAttachment(); return a?.role && test(a); }); }
  here() { return Object.fromEntries(this.sockets((a) => a.id).map((ws) => [ws.deserializeAttachment().id, true])); }
  viewOf(who) { return buildView(this.room, who, { now: Date.now(), here: this.here(), canEdit: !!who.player && this.canEdit(who.player), aiReady: !!this.env.ANTHROPIC_API_KEY }); }
  send(ws, cache = new Map()) {
    const a = ws.deserializeAttachment(), key = a.id ?? a.role;
    if (!cache.has(key)) { const player = a.id && this.room.players.find((p) => p.id === a.id); cache.set(key, a.id && !player ? null : JSON.stringify({ type: "view", view: this.viewOf({ role: a.role, player }) })); }
    try { if (cache.get(key)) ws.send(cache.get(key)); } catch { /* 切れた相手には送れない */ }
  }
  broadcast() { const cache = new Map(); for (const ws of this.sockets(() => true)) this.send(ws, cache); }

  async webSocketMessage(ws, message) {
    if (!this.room || typeof message !== "string" || message.length > 200) return ws.close(4000, "bad message");
    const a = ws.deserializeAttachment();
    if (!a?.role) {
      const who = message.startsWith("auth ") && this.whoIs(message.slice(5));
      if (!who) return ws.close(4003, "bad token");
      ws.serializeAttachment({ role: who.role, id: who.player?.id });
      if (who.role !== "join" && this.listeners().length === 1) this.takeCues(); // 聞く画面がなかった間の実況は、読まずに捨てる
      if (who.player) this.broadcast(); else this.send(ws); // 参加者が開いたことは、司会者の画面にも出す
      if (who.role !== "join") this.catchUp(ws);
      return this.schedule(); // 聞く画面ができたので、次の実況を予約する
    }
    if (message === "sync") { await this.ensureAlarm(); if (this.room) this.send(ws); }
  }
  async webSocketClose(ws) { const a = ws.deserializeAttachment(); try { ws.close(1000); } catch { /* すでに閉じている */ } if (this.room && a?.id) this.broadcast(); }
  async webSocketError(ws) { await this.webSocketClose(ws); }
}
