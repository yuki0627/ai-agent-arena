// 1部屋 = 1 Durable Object。状態の保存、進行（alarm で1手ずつ）、リアルタイム配信を受け持つ。
import { DurableObject } from "cloudflare:workers";
import { LIMITS, TARGET } from "../public/presets.js";
import { SIDES, RuleError, atEdge, newMatch, nextRound, play } from "./engine.js";
import { claudeMove, programMove, readMove } from "./players.js";
import { AiError, DEFAULT_MODEL, askClaude, callLimit, dailyLimit } from "./ai.js";
import { HttpError, bearer, failure, json, readBody, sameToken } from "./http.js";
import { patchAgent, patchAll } from "./config.js";
import { answersIn, buildClientView, catchOf, planOf } from "./view.js";
import { VOTE_MS } from "../public/reveal.js";
import { TRICKS, rulesOf } from "../public/tricks.js";
import { changedRules, mergeTricks } from "../../../site/tricks.js";
import { crowdOf } from "../../../worker/crowd/index.js";
import { findLine } from "./lines.js";
import { QUOTA_ID, takeCall } from "./quota.js";
import { voiceResponse, warmVoices } from "../../../worker/voice/index.js";

const KEYED = ["spectator", ...SIDES]; // 鍵（トークン）がいる役割
const ROLES = [...KEYED, "audience"]; // audience は勝者予想だけの観客。鍵なしで入れ、見せるのは公開してよいものだけ
// 部屋は、最後に使ってからこれだけ経つと丸ごと消す。使うたびに書かないよう、TOUCH_MS より細かい時刻の違いは記録しない
export const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
export const DEMO_KEEP_MS = 60 * 60 * 1000; // 「いま1試合見る」の部屋。設定を変えて自分の部屋として使い始めたら、ふつうの長さになる
export const TOUCH_MS = 60 * 60 * 1000;
// 名乗る前の接続は、鍵を知らない人でも作れるので、数と時間を区切る
export const MAX_WAITING = 50;
const WAITING_MS = 15000;
export const MAX_AUDIENCE = 300; // 観客の画面の数と、投票できる端末の数
// WebSocket を閉じる理由（public/live.js も同じ番号を見る）
export const CLOSED = { auth: 4401, gone: 4404, late: 4408, full: 4429 };
const VOTER = /^[\w-]{22}$/;
// サイコロを開けて判定を見せ終わるまでの長さは、public/reveal.js の revealPlan が決める
// ai は考え始めるまで。gap は、宣言と宣言の間（観戦画面が開いている時）。宣言が進むほど、ためを長くする。alone は、だれも観戦していない時の間
export const PACE = { ai: 900, alone: 1500, versus: 4200, deal: 1300 };
export const gapOf = (bids) => Math.min(3500, 2500 + 250 * bids);
// VOICE_WAIT を入れた時だけ使う。観戦画面が読み終わるまで次の手を出さない。知らせが来なくても、これだけ待ったら進む
// 宣言1つにつき7秒まで。公開中は、ダウトから勝者までの5つの文を続けて読むので長くする
export const READ_MS = { bidding: 7000, round_over: 16000 };
const ALARM_GRACE = 3000; // 予約の時刻をこれだけ過ぎても進んでいなければ、入れ直す
const TITLE = "ライアーズダイス"; // 観客のスマホの上に出す名前
const COLORS = { blue: "#2f6fd0", red: "#c8304f" };
export const STAND_IN_THINK = "代打ちの一手。"; // 代打ちの手の本音。手元の出目や確率が分かる文にしない
const BEST = 3; // 「今日いちばん見破った人」として渡す人数
const RETRY_MS = 1000, RETRIES = 3; // 観客席に届かなかった合図を、送り直すまでの間と回数
export const MAX_SEATS = 30; // 1つの側で、1試合に手元の画面を開ける端末の数。超えた端末には、何も渡さない
const SEAT_HEADER = "x-arena-seat"; // 手元の画面が、HTTP のたびに付ける端末の番号（site/crowd.js の deviceSeat）。WebSocket では、名乗りの seat に入れ、後で変わったら {"type":"seat","seat":…} で送る
const SEAT_KEYS = 4; // 1台が並べられる番号の数（同じブラウザの観客席が、別の番号を先に作っていた時は、両方を言う）
const MAX_LOOSE = 100; // 番号を残せていない端末を、覚えておく数。登録できる端末の数（両側で MAX_SEATS × 2）より多くする
// 「番号」か「番号,番号,…」を読む。最後の ",apart" は、番号をまだブラウザに残せていない印。読めなければ null
export function seatOf(text) {
  const keys = typeof text === "string" ? text.split(",") : [], apart = keys.at(-1) === "apart"; if (apart) keys.pop();
  return keys.length && keys.length <= SEAT_KEYS && keys.every((key) => VOTER.test(key)) ? { keys: [...new Set(keys)], apart } : null;
}
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const newStats = (now, model) => ({ startedAt: now, endedAt: null, moves: 0, rounds: 0, ai: { calls: 0, fallbacks: 0, turns: 0, totalMs: 0, minMs: null, maxMs: null, model } });

const roleOf = (ws) => ws.deserializeAttachment()?.role, since = (ws) => ws.deserializeAttachment()?.since ?? 0;
const hangUp = (ws, code) => { try { ws.close(code); } catch { /* すでに閉じている */ } };

export class LiarsDiceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.votes = new Map(); // 端末の番号 → 予想した側
    this.stepping = false;
    this.busy = false; // 観客席の返事を待っている間。ほかの操作と alarm で、場面を進めない
    this.left = false; // busy の間に、だれかが画面を閉じた
    this.asking = null; // ダウトの質問を送ってから、場面に反映するまでの間だけ入る、質問の id
    this.sendingCues = null; // 観客席へ合図を送っている間だけ入る
    this.excluding = null; // 観客席へ、除外する端末を送っている間だけ入る
    this.earliest = null; // AI が早く答えても、宣言の間を縮めないための時刻 { rev, at }
    this.reading = null; // 観戦画面が、いまの場面の文を読んでいる間だけ入る { rev, ws, until, done }。休止で消えても、待たずに進むか、上限の時刻に進むだけなので保存しない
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
    // 投票の表は後から足したので、前からある部屋にもここで作る
    sql.exec("CREATE TABLE IF NOT EXISTS vote (voter TEXT PRIMARY KEY, side TEXT NOT NULL)");
    this.votes = new Map(sql.exec("SELECT voter, side FROM vote").toArray().map((x) => [x.voter, x.side]));
  }

  // held は、読み終わるのを待っている手 { rev, move, auto }。AI をもう一度呼ばないように残す。画面には渡さない
  // usedAt（最後に使った時刻）と covers（作り話用の手）は後から足したので、前からある部屋の記録にはない
  // crowd（観客席の鍵と予想）、cues（観客席へ後で送る合図）、best も後から足した。crowd がない部屋は、観客席を使わない
  save() {
    const { config, game, stats, ready, matchNo, rev, nextAt, usedAt, covers, openedAt, held, crowd, cues, best } = this.room;
    this.ctx.storage.sql.exec("UPDATE room SET config = ?, game = ?, stats = ?, progress = ? WHERE id = 1",
      JSON.stringify(config), JSON.stringify(game), JSON.stringify(stats), JSON.stringify({ ready, matchNo, rev, nextAt, usedAt, covers, openedAt, held, crowd, cues, best }));
  }

  // Worker からだけ呼ばれる（外から届く経路はない）。検査済みの設定を受け取る
  async create({ roomId, tokens, config }) {
    if (this.room) throw new Error("room already exists");
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE room (id INTEGER PRIMARY KEY CHECK (id = 1), room_id TEXT NOT NULL, spectator_token TEXT NOT NULL, blue_token TEXT NOT NULL, red_token TEXT NOT NULL,
      created_at INTEGER NOT NULL, config TEXT NOT NULL, game TEXT NOT NULL, stats TEXT NOT NULL, progress TEXT NOT NULL, ai_calls INTEGER NOT NULL DEFAULT 0)`);
    sql.exec("INSERT INTO room (id, room_id, spectator_token, blue_token, red_token, created_at, config, game, stats, progress) VALUES (1, ?, ?, ?, ?, ?, ?, 'null', 'null', ?)",
      roomId, tokens.spectator, tokens.blue, tokens.red, Date.now(), JSON.stringify(config), JSON.stringify({ ready: { blue: false, red: false }, matchNo: 0, rev: 1, nextAt: null, usedAt: Date.now() }));
    this.load();
    await this.openSeats();
    if (config.demo) return this.begin(); // 見本の試合は、作ったらすぐ始める
    await this.openPrediction();
    this.save();
    await this.ctx.storage.setAlarm(this.dueAt());
    this.warm();
  }

  // 試合で使う声を、先に準備しておく（初めて使う声は、最初の1回に10秒以上かかる）
  warm() { this.ctx.waitUntil(warmVoices(this.env, [...SIDES, "host"])); }

  // QUOTA_ID の部屋だけで使う。1日の回数を数える（quota.js）
  async takeDailyCall() { return takeCall(this.ctx.storage.sql, dailyLimit(this.env)); }

  /* ---------- 受付 ---------- */
  async fetch(request) {
    try {
      const url = new URL(request.url), [, area, , , action, item] = url.pathname.split("/");
      const role = url.searchParams.get("role");
      if (await this.gone()) throw new HttpError(404, "no_room", "この部屋は見つかりません");
      // URL に鍵を載せていた頃の画面。記録に残る送り方なので、鍵が正しくても受け付けない
      if (url.searchParams.has("token")) throw new HttpError(401, "old_client", "画面が新しくなりました。ページを再読み込みしてください");
      if (area === "ws") return this.connect(); // だれなのかは、つながった後の最初のメッセージで確かめる（greet）
      if (!this.admits(role, bearer(request))) throw new HttpError(401, "bad_token", "このURLでは入れません");
      const device = request.headers.get(SEAT_HEADER);
      this.takeSeat(role, device);
      if (action === "voice") return await this.voice(role, item);
      const body = action === "state" ? null : await readBody(request);
      if (!(await this.gone())) await this.ensureAlarm();
      if (await this.gone()) throw new HttpError(404, "no_room", "この部屋は見つかりません"); // 本文や予約を待つ間に、期限が過ぎたか、消えた
      if (action !== "state") await this.act(action, role, body);
      this.touch(); // 断った操作では、ここまで来ないので期限は延びない
      this.takeSeat(role, device); // 待つ間や、いまの操作で、次の試合が始まったかもしれない（登録は試合ごと）。ここから下は待たないので、登録していない端末に状態を返すことはない
      return json(this.viewOf(role));
    } catch (e) {
      if (e instanceof HttpError) return failure(e.status, e.code, e.message);
      if (e instanceof RuleError) return failure(e.code === "not_your_turn" || e.code === "not_bidding" ? 409 : 400, e.code, e.message);
      console.error("room_error", e?.name);
      return failure(500, "internal", "サーバーで問題が起きました");
    }
  }

  admits(role, token) { return role === "audience" || (KEYED.includes(role) && sameToken(token, this.room.tokens[role])); }

  // 読み上げの音声。画面から受け取るのは文の番号だけで、文はここで組み立てる。鍵のない観客には作らない（費用がかかるため）
  voice(role, id) {
    if (role === "audience") throw new HttpError(403, "forbidden", "このURLでできるのは予想だけです");
    const line = findLine(this.room, id);
    if (!line || (role !== "spectator" && answersIn(this.room, Date.now()).includes(id))) throw new HttpError(404, "no_line", "この文はありません");
    return voiceResponse(this.env, { game: "liars-dice", room: this.room.id, line });
  }

  async act(action, role, body) {
    if ((role === "audience") !== (action === "vote")) throw new HttpError(403, "forbidden", role === "audience" ? "このURLでできるのは予想だけです" : "予想は、観客用のURLから入れてください");
    if (this.busy) throw new HttpError(409, "stale", "場面を進めているところです。もう一度操作してください");
    if (action === "vote") return this.vote(body);
    if (action === "config") return this.configure(role, body);
    if (action === "start") return this.start(role, body);
    if (action === "move") return this.humanMove(role, body);
    if (action === "standin") return this.standIn(role, body);
    if (action === "rematch") {
      if (role !== "spectator" && this.hosted()) throw new HttpError(409, "hosted", "次の試合は、会場の画面から始めます");
      return this.rematch(body);
    }
    throw new HttpError(404, "not_found", "見つかりません");
  }

  async configure(role, body) {
    const r = this.room;
    if (r.game) throw new HttpError(409, "already_started", "試合が始まっているので、設定は変えられません");
    if (role === "spectator") {
      const before = this.rules();
      r.config = patchAll(r.config, body);
      for (const s of SIDES) if (body[s] !== undefined || this.rules() !== before) r.ready[s] = false; // ルールが変わったら、見てから準備完了を押し直してもらう
    } else {
      if (["mode", "blue", "red"].some((k) => body[k] !== undefined)) throw new HttpError(403, "forbidden", "変えられるのは自分の設定だけです");
      r.config = { ...r.config, sides: { ...r.config.sides, [role]: patchAgent(r.config.sides[role], body, role) } };
      r.ready[role] = false;
    }
    if (r.crowd) await this.locked(() => this.openPrediction()); // 名前が変わったら、予想を聞き直す
    await this.commit();
    await this.leftWhileBusy();
  }
  // 観客席の返事を待つ間に、相手が画面を閉じていた時は、残りの人だけで始められるかを見直す
  async leftWhileBusy() { if (!this.left) return; this.left = false; if (this.room && this.allSet()) await this.begin(); }

  // 勝者予想。試合が始まるまでは変えられる。voter は端末が自分で決めた番号で、1つの端末を1票と数えるためだけに使う
  // match は、何試合目への予想か。遅れて届いた予想が、次の試合に混ざらないようにする
  async vote({ voter, side, match }) {
    if (typeof voter !== "string" || !VOTER.test(voter) || !SIDES.includes(side) || !Number.isInteger(match)) throw new HttpError(400, "bad_vote", "予想を読み取れません");
    if (this.room.crowd) throw new HttpError(409, "vote_closed", "予想は、観客席から入れてください。ページを再読み込みしてください");
    if (this.room.game || match !== this.room.matchNo + 1) throw new HttpError(409, "vote_closed", "その試合の予想は締め切りました");
    if (this.votes.get(voter) === side) return;
    if (!this.votes.has(voter) && this.votes.size >= MAX_AUDIENCE) throw new HttpError(409, "vote_full", "予想できる人数がいっぱいです");
    this.ctx.storage.sql.exec("INSERT INTO vote (voter, side) VALUES (?, ?) ON CONFLICT (voter) DO UPDATE SET side = excluded.side", voter, side);
    this.votes.set(voter, side);
    await this.commit();
  }

  clearVotes() { this.ctx.storage.sql.exec("DELETE FROM vote"); this.votes.clear(); }
  // 観客席がある部屋は、締め切った時の人数（受付中は、観客席の画面の側にしか分からない）
  tally() {
    const { crowd } = this.room, n = { blue: crowd?.vote?.blue ?? 0, red: crowd?.vote?.red ?? 0 };
    if (!crowd) for (const side of this.votes.values()) n[side] += 1;
    return n;
  }

  /* ---------- 観客席（worker/crowd/）。どの呼び出しも、失敗と2秒の遅れは null になり、試合は進む ---------- */
  seatsDesk() { return crowdOf(this.env, "liars-dice", this.room.id); }
  tricks() { return mergeTricks(TRICKS, this.room.config.tricks); }
  rules() { return rulesOf(this.room.config.mode, this.tricks()); }
  async locked(work) { this.busy = true; try { return await work(); } finally { this.busy = false; } }

  // 部屋を作った時に開く。観客席がない環境（wrangler.legacy.jsonc）では、crowd を持たず、前からの予想の仕組みを使う
  async openSeats() {
    const opened = await this.seatsDesk().setup({ title: TITLE });
    if (opened) { this.room.crowd = { screen: opened.screen, seats: {} }; this.save(); }
  }

  // 観客席は、1日使わないと消える。消えていたら開き直して true（画面の鍵が変わることで分かる）
  async reviveSeats() {
    const r = this.room, opened = await this.seatsDesk().setup({ title: TITLE });
    if (!opened || opened.screen === r.crowd.screen) return false;
    r.crowd = { screen: opened.screen, seats: r.crowd.seats, ...(r.crowd.loose && { loose: r.crowd.loose }) };
    return true;
  }

  // 次の試合の勝者予想を聞く。同じ相手への予想をもう聞いていれば、そのまま
  async openPrediction() {
    const r = this.room;
    if (!r.crowd) return;
    const match = r.matchNo + 1, id = `win-${match}`, options = SIDES.map((s) => { const a = r.config.sides[s]; return { id: s, label: a.name, note: catchOf(a), color: COLORS[s] }; });
    const rules = changedRules(TRICKS, this.tricks()).map((x) => x.name), note = rules.length ? `今日の特別ルール「${rules.join("」「")}」` : ""; // ルールの変わる仕掛けは、始まる前に観客のスマホにも出す
    const sig = JSON.stringify([match, options, ...(note ? [note] : [])]);
    if (r.crowd.vote?.sig === sig) return;
    const asked = await this.seatsDesk().ask({ id, title: "どちらが勝つ？", note, options, stay: true, secret: false, mark: sig });
    // 返事がなくても、スマホには届いているかもしれない。始まる時に必ず締め切れるよう、聞いたことは残す。sig を残さないので、次に設定が変わった時は聞き直す
    // mark は、返事がなくても残す。聞き直しが届かず、前の名前やルールの質問が残っていたら、観客席は、その票を数えない（close と show に渡す）
    r.crowd.vote = { id, sig: asked ? sig : null, mark: sig, open: true, blue: 0, red: 0, ...(!asked && { unsure: true }) };
  }

  // 試合が始まる時に締め切る。予想を聞かずに次の試合を始めた時は、前の結果を片付ける
  async closePrediction() {
    const r = this.room, vote = r.crowd.vote;
    if (!vote) return;
    if (!vote.open) { await this.seatsDesk().clear(vote.id); r.crowd.vote = null; return; }
    const at = Date.now(), mark = vote.mark ?? null, out = await this.seatsDesk().close(vote.id, { at, mark }); // at: 締め切りの時刻。送り直しが後で届いても、これより後に選んだ分は数えない。mark がないのは、前の版で聞いた予想
    r.crowd.vote = { id: vote.id, mark, open: false, at, blue: out?.counts.blue ?? 0, red: out?.counts.red ?? 0, ...(vote.unsure && !out && { unsure: true }) }; // at: 送り直しも全部届かなかった時に、正解と一緒に送る（schedule）。unsure: 観客席に予想があるかどうか、まだ分からない
    if (!out) r.cues = [{ at: Date.now() + RETRY_MS, do: "close", id: vote.id, mark, tries: 1, until: at }]; // 届かなかった。試合が始まってからも予想を受け付けないよう、送り直す
  }

  // 手元の画面（青・赤の URL）には、その側の出目や本音が届く。その端末で開いた観客席から「ウソ」「本当」を選べないよう、
  // 秘密を渡す前に、必ず端末の番号を登録する。番号を言わない端末（前の版の画面もふくむ）には、秘密のない試合前でも、何も渡さない
  needsSeat(role) { return !!this.room.crowd && SIDES.includes(role); }

  // 手元へ状態を渡す直前に、必ず通す。試合中なら、その端末を登録してから true。false なら、渡してはいけない。
  // 登録は試合ごと（begin で空になる）。試合の間は、増えるだけで外れない。人の側か AI の側かは問わない（どちらの画面にも、出目が届くため）
  // text は、手元が言った seat（seatOf）。番号がいくつかあれば、全部を登録する
  seat(role, text) {
    if (!this.needsSeat(role)) return true;
    const device = seatOf(text); if (!device) return false;
    const r = this.room, list = r.crowd.seats[role] ?? [], add = device.keys.filter((key) => !list.includes(key));
    if (!r.game || !add.length) return true;
    if (list.length + add.length > MAX_SEATS) return false;
    r.crowd.seats[role] = [...list, ...add];
    this.owe(add); // 観客に聞いた後で開いた端末。いまの質問からも外す（excludeOwed）
    this.save();
    return true;
  }
  owe(keys) { const id = this.doubtId(); if (id) this.room.crowd.owed = { id, keys: [...new Set([...this.owedOf(id), ...keys])] }; }
  // 番号をまだ残せていない端末を、最初に見た時刻と一緒に覚える（crowd.loose = { 番号: 時刻 }）。その後に保存できるようになると、同じブラウザの観客席は、別の番号で入ってくる。
  // だから、その時刻より後に観客席へ入った人には、点の付く質問を答えさせない（unsyncedSince）。残せたと言ってきたら、忘れる。
  // 試合前に開いた手元も覚える（観客席を開くのは、その後で、試合より前かもしれないため）。つながったままの接続に書いた seat は古いことがあるので、通信してきた時にだけ呼ぶ
  heed(role, text) {
    if (!this.needsSeat(role)) return;
    const { keys, apart } = seatOf(text), { crowd } = this.room, loose = { ...crowd.loose }, fresh = keys.filter((key) => (key in loose) !== apart);
    if (!fresh.length) return;
    for (const key of fresh) if (apart) loose[key] = Date.now(); else delete loose[key];
    const seated = this.seated(); for (const key of Object.keys(loose).slice(0, -MAX_LOOSE)) if (!seated.includes(key)) delete loose[key];
    crowd.loose = loose; if (apart) this.owe(fresh.filter((key) => seated.includes(key))); // いまの質問にも、この時刻を伝える
    this.save();
  }
  // この試合で手元を開いた端末のうち、番号をまだ残せていない物を、最初に見た時刻。なければ null
  unsyncedSince() { const at = this.seated().map((key) => this.room.crowd.loose?.[key]).filter((x) => x != null); return at.length ? Math.min(...at) : null; }
  // HTTP の入口。登録できなければ断る。観客席への知らせは待たない（届く前に選んだ答えも、届いた時と、正解を出す時に取り消される）
  takeSeat(role, text) {
    if (!this.seat(role, text)) throw seatOf(text) ? new HttpError(429, "seat_full", "この側の画面を開ける端末の数がいっぱいです") : new HttpError(401, "old_client", "画面が新しくなりました。ページを再読み込みしてください");
    this.heed(role, text);
    if (SIDES.includes(role)) this.ctx.waitUntil(this.excludeOwed());
  }
  // WebSocket で送る直前に通す。登録できない接続は、何も渡さずに切る
  letIn(ws, role) {
    const text = ws.deserializeAttachment()?.seat;
    if (this.seat(role, text)) return true;
    hangUp(ws, seatOf(text) ? CLOSED.full : CLOSED.auth);
    return false;
  }
  // つながった後で、手元の番号が変わった（保存できるようになった時など）。次の試合の登録にも使うので、接続に書き直す
  async reseat(ws, role, message) {
    let m = null; try { m = JSON.parse(message); } catch { /* 読めない知らせ */ }
    if (m?.type !== "seat" || !this.needsSeat(role) || !seatOf(m.seat)) return;
    ws.serializeAttachment({ ...ws.deserializeAttachment(), seat: m.seat });
    if (!this.letIn(ws, role)) return;
    this.heed(role, m.seat); await this.excludeOwed();
  }

  // いまの質問から外すことを、観客席に知らせる。送っている間に呼ばれたら、その1回に任せる（待つ間に足された端末も、続けて送る）。
  // 届かなければ、続けて送り直す。全部届かなくても owed に残るので、次の通信の時と、正解を出す時（runCue）に、また送る
  async excludeOwed() {
    if (this.owedNow().length) await (this.excluding ??= this.sendOwed());
  }
  async sendOwed() {
    try {
      for (let left = RETRIES, keys; left >= 0 && (keys = this.owedNow()).length; ) {
        const id = this.doubtId();
        if (await this.seatsDesk().exclude(id, keys, { before: this.unsyncedSince() })) this.excluded(id, keys); else left -= 1;
      }
    } finally { this.excluding = null; }
  }
  owedNow() { const id = this.room?.crowd ? this.doubtId() : null; return id ? this.owedOf(id) : []; }
  // crowd.owed = { id, keys }。その質問から外すことが、まだ観客席に届いたと分かっていない端末。次の質問では seated() が最初から外すので、いまの質問の分だけを持つ
  owedOf(id) { const owed = this.room?.crowd?.owed; return owed?.id === id ? owed.keys : []; }
  // keys を外し終えた。待つ間に足された端末は残す
  excluded(id, keys) { if (!keys.length || !this.owedOf(id).length) return; this.room.crowd.owed = { id, keys: this.owedOf(id).filter((k) => !keys.includes(k)) }; this.save(); }
  // この試合で、手元の画面を開いた端末。前の試合に出た人も、この試合で手元を開いていなければ答えられる
  seated() { return SIDES.flatMap((s) => this.room.crowd.seats[s] ?? []); }
  // 観客に聞いている、ダウトの質問の id。返事を待っている間（まだ場面に反映していない）も含む
  doubtId() {
    const { game, matchNo } = this.room, h = game && game.phase !== "bidding" ? game.history.at(-1) : null;
    return this.asking ?? (h?.asked ? `doubt-${matchNo}-${h.round}` : null);
  }

  // ダウトした。開ける前に、観客に聞く。見ている人がいなくて、質問も片付けられた時だけ false
  async askDoubt(state) {
    const r = this.room, h = state.history.at(-1), bid = h.bids.at(-1), id = `doubt-${r.matchNo}-${h.round}`, desk = this.seatsDesk();
    this.asking = id;
    const seat = await desk.ask({
      id, title: "いまの宣言は、ウソ？ 本当？", note: `${r.config.sides[bid.by].name}の「${bid.face}が${bid.count}個以上」`,
      options: [{ id: "lie", label: "ウソ", color: "#c8304f" }, { id: "true", label: "本当", color: "#1f7a5c" }], ms: VOTE_MS, points: true, except: this.seated(), before: this.unsyncedSince(),
    });
    if (!seat || seat.here) return true; // 返事がない時も、スマホには届いているかもしれないので、聞けたものとして進める（答えを先に出さない）
    // 見ている人がいない。片付いたのを確かめてから、待たずに開ける。
    // 片付けが届かなければ、質問が残って、答えが出た後に来た人が答えられてしまう。その時は、聞けた時と同じ流れ（締め切るまで答えを伏せる）で進める
    return !(await desk.clear(id));
  }

  // ダウトの後、決まった時刻に観客席へ送る合図。保存するので、休止しても続きから送る
  schedule(asked) {
    const r = this.room, h = r.game.history.at(-1), plan = planOf(r, h), at = r.openedAt, over = r.game.phase === "match_over", id = `doubt-${r.matchNo}-${h.round}`, cues = [];
    if (asked) cues.push({ at: at + plan.vote.flip, do: "flip", id }, { at: at + plan.at[2], do: "show", id, answer: h.truth ? "true" : "lie" });
    const vote = over ? r.crowd.vote : null, win = vote && { at: at + plan.at[3], do: "show", id: vote.id, answer: r.game.winner, until: vote.at, mark: vote.mark ?? null };
    if (win && !vote.unsure) cues.push(win);
    if (asked || over) cues.push({ at: at + (over ? plan.at[3] + 1000 : plan.next), do: "end", id: asked ? id : null, match: r.matchNo, best: over && this.tricks().crowd });
    // 予想が観客席にあるか分からない時も、受け付けたまま残っているかもしれないので、必ず送る。なければ null が返り、送り直しの後であきらめる。その間、ほかの合図を待たせないよう、最後に置く
    if (win && vote.unsure) cues.push({ ...win, at: cues.at(-1).at });
    r.cues = [...(r.cues ?? []).filter((x) => x.do === "close"), ...cues]; // 予想の締め切りがまだ届いていなければ、残す
  }

  // 時刻が来た合図を順に送る。all なら、残りを全部送る（次の試合や、次のダウトへ進む時）。どの合図も、2度送っても同じ。
  // 届かなかった合図は、間を空けて送り直す（正解した人の点が消えないように）。試合は、その間も進む
  async runCues(all = false) {
    while (this.sendingCues) await this.sendingCues; // 予約と操作が重なっても、送るのは1か所ずつ
    this.sendingCues = this.sendCues(all).finally(() => { this.sendingCues = null; });
    return this.sendingCues;
  }
  // all の時に届かなかった物は、あきらめる。予想の締め切り（close）だけは、後からでも効くので残す
  async sendCues(all) {
    let i = 0;
    while (i < (this.room?.cues?.length ?? 0) && (all || Date.now() >= this.room.cues[i].at)) {
      const cue = this.room.cues[i], sent = await this.runCue(cue);
      if (this.room?.cues?.[i] !== cue) continue; // 待つ間に入れ替わった
      if (!sent && (!all || cue.do === "close") && (cue.tries ?? 0) < RETRIES) {
        cue.tries = (cue.tries ?? 0) + 1; cue.at = Date.now() + RETRY_MS; this.save();
        if (!all) return;
        i += 1;
      } else { this.room.cues.splice(i, 1); this.save(); }
    }
  }

  // 届いたら true
  async runCue(cue) {
    const desk = this.seatsDesk();
    if (cue.do === "flip") { this.broadcast(); return !!(await desk.close(cue.id, { flip: true })); } // 観客が選び終わったので、手元の画面にも答えを渡す
    if (cue.do === "show") { // 届いていないかもしれない締め切りの時刻と、除外も、一緒に渡す。正解だけが先に届いて、点が入ることがないように
      const keys = this.owedOf(cue.id), out = await desk.show(cue.id, cue.answer, { at: cue.until ?? null, except: keys, before: this.unsyncedSince(), mark: cue.mark ?? null });
      if (out) { this.excluded(cue.id, keys); this.counted(cue.id, out); }
      return !!out;
    }
    if (cue.do === "close") { const out = await desk.close(cue.id, { at: cue.until, mark: cue.mark ?? null }); if (out) this.counted(cue.id, out); return !!out; }
    if (cue.id && !(await desk.clear(cue.id))) return false;
    if (!cue.best) return true;
    const top = await desk.best(BEST), r = this.room;
    if (!top) return false;
    if (!r || cue.match !== r.matchNo || r.game?.phase !== "match_over") return true;
    r.best = top.map(({ name, score, best }) => ({ name, score, best })); r.rev += 1; this.save(); this.broadcast();
    return true;
  }

  // 観客席で確定した、勝者予想の人数を写す（保存は sendCues がする）
  counted(id, { counts }) {
    const vote = this.room?.crowd?.vote; if (vote?.id !== id) return;
    const changed = vote.unsure || vote.blue !== counts.blue || vote.red !== counts.red;
    Object.assign(vote, { blue: counts.blue, red: counts.red }); delete vote.unsure; if (changed) this.broadcast();
  }

  // 観戦（ホスト）はすぐ開始。プレイヤーは「準備完了」になる。観戦画面が開いている時は、観客の予想を集められるよう、開始はホストに任せる。
  // 観戦画面がなければ、待つ相手がいなくなった時に開始する。
  // 待つ相手 = 人間の側と、いま画面を開いている側（AI の作戦を書いている途中かもしれない）
  // seen は、準備完了を押した人の画面に出ていたルール（rulesOf）
  async start(role, { seen }) {
    const r = this.room;
    if (r.game) throw new HttpError(409, "already_started", "試合はもう始まっています");
    if (role !== "spectator") {
      if (seen !== undefined && seen !== this.rules()) throw new HttpError(409, "rules_changed", "ルールが変わりました。確かめてから、もう一度押してください");
      r.ready[role] = true;
      if (!this.allSet()) return this.commit();
    }
    await this.begin();
  }

  // 試合前で、だれかが準備完了を押していて、もう待つ相手がいない
  allSet() {
    const r = this.room, here = this.presence();
    return !r.game && !this.hosted() && SIDES.some((s) => r.ready[s]) && SIDES.every((s) => r.ready[s] || (r.config.sides[s].kind !== "human" && !here[s]));
  }

  async begin() {
    const r = this.room;
    if (r.crowd) await this.locked(async () => { await this.runCues(true); await this.reviveSeats(); await this.closePrediction(); });
    if (r.crowd) r.crowd.seats = {}; // 開いたままの手元は、新しい出目を送る時に登録し直す（letIn）
    r.best = null;
    r.game = newMatch({ mode: r.config.mode, target: TARGET }, secureRandom).state;
    r.matchNo += 1;
    r.ready = { blue: false, red: false };
    r.stats = newStats(Date.now(), this.env.ANTHROPIC_MODEL || DEFAULT_MODEL);
    this.warm(); // 作ってから長く置いた部屋のため
    await this.commit(PACE.versus);
  }

  // {edit:true} なら、作戦を直せるように試合前の画面へ戻す
  async rematch(body) {
    const r = this.room;
    // 観客が選んでいる間や、開けている間に次へ進むと、答えが先に出てしまう。断る文も、試合が決まったかどうかで変えない（勝ち負けが分かるため）
    const last = r.game?.phase === "match_over" ? r.game.history.at(-1) : null;
    if (!last || (last.asked && Date.now() < r.openedAt + planOf(r, last).min[3])) throw new HttpError(409, "not_over", "試合が終わってから再戦できます");
    this.clearVotes(); // 予想は1試合ごと。すぐ次の試合を始めた時は、受け付ける時間がないので予想なしになる
    if (body.edit !== true) return this.begin();
    if (r.crowd) await this.locked(async () => { await this.runCues(true); await this.reviveSeats(); await this.openPrediction(); });
    r.game = null; r.stats = null; r.ready = { blue: false, red: false }; r.best = null;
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
    await this.playMove(role, readMove({ action, count, face, say }, null, LIMITS.say));
  }

  // 手番の人が戻らない時に、観戦（ホスト）が、練習プログラムに1手だけ代わりをさせる。次の番までに戻れば、続きは本人が指せる
  async standIn(role, { rev }) {
    const r = this.room, side = r.game?.turn;
    if (role !== "spectator") throw new HttpError(403, "forbidden", "代わりに進められるのは、観戦用のURLだけです");
    if (r.game?.phase !== "bidding" || r.config.sides[side].kind !== "human" || rev !== r.rev) throw new HttpError(409, "stale", "もう次の場面に進んでいます");
    await this.playMove(side, this.standInMove(r.game, side), { fallback: true, reason: "席を外している" });
  }
  standInMove(game, side) { return { ...programMove(game, side, secureRandom), think: STAND_IN_THINK }; }

  /* ---------- 進行 ---------- */
  // 1手を進めて保存する。ダウトの時は、開ける前に観客に聞く
  async playMove(side, move, auto) {
    const r = this.room, before = r.game, { state } = play(before, side, move), opening = state.phase !== "bidding";
    const asked = opening && !!r.crowd && this.tricks().crowd && (await this.locked(async () => { await this.runCues(true); return this.askDoubt(state); })); // 新しく聞くと前の答えが消えるので、残った合図を先に送る
    this.asking = null; // ここから下の apply まで待たないので、doubtId は途切れない
    if (r.game !== before) return;
    this.apply(side, move, auto, state, asked);
    if (opening && r.crowd) this.schedule(asked);
    await this.commit();
  }

  apply(side, move, auto, state, asked) {
    const r = this.room, st = r.stats;
    if (asked) { const h = state.history.at(-1); h.asked = true; h.bids.at(-1).asked = true; } // 画面も、同じ長さの演出にする（public/reveal.js）
    const said = move.action === "bid" ? state.bids.at(-1) : state.history.at(-1).challenge;
    if (auto) said.auto = auto;
    if (r.config.sides[side].kind === "human" && !auto) said.typed = true; // 人が書いたひとこと。読み上げの上限を分けて数える（src/lines.js）
    st.moves += 1; st.rounds = state.history.length;
    if (state.phase !== "bidding") r.openedAt = Date.now(); // 画面が、ダウトから判定までの順番を合わせるための時刻
    if (state.phase === "match_over") st.endedAt = Date.now();
    r.game = state;
  }

  // alarm は1つの部屋に1つだけ。次の1手があればその時刻に、なければ保存期限の時刻に予約する
  // 使った時刻は TOUCH_MS まで古いことがあるので、その分を足す。これで、最後に使ってから KEEP_MS より早くは消えない
  expiresAt() { return (this.room.usedAt ?? Date.now()) + (this.room.config.demo ? DEMO_KEEP_MS : KEEP_MS) + TOUCH_MS; }
  // 次の1手と、観客席への次の合図の、早い方
  pendingAt() { const at = [this.room.nextAt, this.room.cues?.[0]?.at].filter((x) => x != null); return at.length ? Math.min(...at) : null; }
  dueAt() { return this.pendingAt() ?? this.expiresAt(); }

  // 部屋がないか、期限を過ぎているか。alarm が遅れていても、試合の途中で進行が止まっていても、期限を過ぎた部屋を開いて生き返らせない。
  // 次の1手を進めている間（AI の返事待ちなど）は消さない。進み終わると、使った時刻が新しくなる
  async gone() {
    if (this.room && !this.stepping && !this.busy && Date.now() >= this.expiresAt()) await this.expire();
    return !this.room;
  }

  // 最後に使った時刻を進める。使ったと数えるのは、入ることを許した人が、見た時と、操作が通った時だけ。
  // 期限の予約は、早く鳴っても alarm() が入れ直すので、ここでは触らない
  touch() {
    const { usedAt } = this.room;
    if (!this.stepping && (!usedAt || Date.now() - usedAt > TOUCH_MS)) { this.room.usedAt = Date.now(); this.save(); }
  }

  // 保存・alarm の予約・配信をまとめて行う。保存と予約は同じ区切りで書かれるので、片方だけ残ることはない
  async commit(extra = 0) {
    const r = this.room, g = r.game, kind = g && r.config.sides[g.turn].kind;
    r.rev += 1; r.nextAt = null; r.usedAt = Date.now(); r.held = null; this.reading = null;
    if (g?.phase === "round_over") r.nextAt = Date.now() + planOf(r, g.history.at(-1)).next;
    else if (g?.phase === "bidding" && kind !== "human") { const at = Date.now() + extra + (this.hosted() ? gapOf(g.bids.length) : PACE.alone); this.earliest = { rev: r.rev, at }; r.nextAt = kind === "ai" ? Date.now() + extra + PACE.ai : at; }
    this.save();
    const scheduled = this.ctx.storage.setAlarm(this.dueAt());
    this.broadcast();
    await scheduled;
  }

  // 予約が失われているか、時刻を過ぎても動いていなければ入れ直す（alarm の自動やり直しが尽きた場合などの備え）。
  // 画面からの問い合わせ（GET /state、WebSocket の sync など）のたびに呼ぶ
  async ensureAlarm() {
    const { nextAt } = this.room;
    if (this.stepping) return;
    if (!this.room.usedAt) { this.room.usedAt = Date.now(); this.save(); } // 期限ができる前の部屋。起点を1度だけ決める（決めないと、鳴るたびに先へ延びる）
    const at = await this.ctx.storage.getAlarm();
    if (this.stepping || !this.room || this.room.nextAt !== nextAt) return; // 調べている間に進んだ
    const pending = this.pendingAt();
    if (at === null || (pending && Date.now() > pending + ALARM_GRACE)) await this.ctx.storage.setAlarm(Math.max(this.dueAt(), Date.now()));
  }

  async alarm() {
    if (!this.room || this.stepping || this.busy) return; // busy の間に鳴った予約は、そのあとの commit が入れ直す
    if (await this.gone()) return;
    if (Date.now() < this.dueAt()) return this.ctx.storage.setAlarm(this.dueAt());
    this.stepping = true;
    try {
      await this.runCues();
      const { nextAt } = this.room;
      if (nextAt && Date.now() >= nextAt) await this.step(); else await this.ctx.storage.setAlarm(this.dueAt());
    } finally { this.stepping = false; }
  }

  // 保存期限が来た部屋を、名前・作戦・トークンごと消す。開いたままの画面があっても、期限の間だれも操作していないので消す。
  // 消し終えるまで this.room を残すのは、失敗した時に alarm の自動やり直しでもう一度ここへ来るため
  async expire() {
    await this.ctx.storage.deleteAll();
    this.room = null; this.votes.clear();
    for (const ws of this.ctx.getWebSockets()) hangUp(ws, CLOSED.gone);
  }

  async step() {
    const r = this.room, before = r.game;
    if (before?.phase === "round_over") {
      if (this.waitForVoice()) return;
      const next = nextRound(before, secureRandom).state;
      // 両方があと1敗の、最後のラウンドだけ、卓の真ん中にもう1個入る
      if (this.tricks().fate && SIDES.every((s) => atEdge(next, s))) next.fate = 1 + Math.floor(secureRandom() * 6);
      r.game = next; return this.commit(PACE.deal);
    }
    if (before?.phase !== "bidding") return;
    const side = before.turn, kind = r.config.sides[side].kind;
    if (kind === "human") return;
    const { move, auto } = r.held?.rev === r.rev ? r.held : kind === "ai" ? await this.aiMove(side) : { move: programMove(before, side, secureRandom) };
    if (r.game !== before) return; // 待っている間に状態が変わっていたら、この手は使わない
    r.held = { rev: r.rev, move, auto };
    if (this.earliest?.rev === r.rev && Date.now() < this.earliest.at) { r.nextAt = this.earliest.at; this.save(); return this.ctx.storage.setAlarm(this.dueAt()); }
    if (this.waitForVoice()) return; // AI には先に考えさせておき、読み終わったらすぐ出す
    await this.playMove(side, move, auto);
  }

  /* ---------- 読み終わるまで待つ（VOICE_WAIT が "1" の時だけ） ---------- */
  waits() { return this.env.VOICE_WAIT === "1"; }
  // まだ読んでいれば、上限の時刻に予約し直して true を返す
  waitForVoice() {
    const x = this.reading, r = this.room;
    if (x?.rev !== r.rev || x.done || Date.now() >= x.until) return false;
    r.nextAt = x.until; this.save(); this.ctx.storage.setAlarm(this.dueAt());
    return true;
  }
  // 観戦画面からの知らせ。{"type":"reading"} は読み始め、{"type":"read"} は読み終わり。早く進めるか、上限まで待たせることしかできない
  heard(ws, { type, rev }) {
    const r = this.room, phase = r.game?.phase;
    const max = READ_MS[phase] && READ_MS[phase] + (phase !== "bidding" && r.game.history.at(-1).asked ? VOTE_MS : 0); // 観客に聞いた分だけ、読み終わりも遅い
    if (!this.waits() || rev !== r.rev || !max) return;
    if (type === "reading" && !this.reading) this.reading = { rev, ws, until: Date.now() + max };
    if (type === "read" && this.reading?.ws === ws) this.goOn();
  }
  // 待っていた手番を、すぐ進める。まだ決まった時刻より前なら、その時刻のまま
  goOn() {
    const late = !this.reading.done && this.room?.nextAt === this.reading.until; this.reading.done = true; // 残しておき、同じ場面でもう一度待たせない
    if (late && !this.stepping) { this.room.nextAt = Date.now(); this.save(); return this.ctx.storage.setAlarm(this.room.nextAt); }
  }

  // ひとことで語ってよい、作り話用の手。ラウンドごとに、本当の出目を見ずに振る（たまたま同じになることも避けない。避けると手がかりになる）。
  // 画面にも相手にも渡さない
  coverFor(side) {
    const r = this.room, at = `${r.matchNo}-${r.game.round}`, roll = (n) => Array.from({ length: n }, () => 1 + Math.floor(secureRandom() * 6)).sort((a, b) => a - b);
    if (r.covers?.at !== at) r.covers = { at, blue: roll(r.game.count.blue), red: roll(r.game.count.red) };
    return r.covers[side];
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
      const { move, fouls, replaced } = await claudeMove(r.game, side, r.config.sides[side], ask, this.coverFor(side));
      if (fouls.length) console.warn("ai_foul", fouls.join(" / ")); // 理由だけ。返事の中身・出目・作戦は残さない
      out = { move, auto: replaced ? { replaced: true, reason: "反則が2回続いた" } : null };
    } catch (e) {
      const known = e instanceof AiError;
      console.warn("ai_fallback", known ? e.code : "unexpected");
      st.fallbacks += 1;
      out = { move: this.standInMove(r.game, side), auto: { fallback: true, reason: known ? e.reason : "内部エラー" } };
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
  // 役割は、名乗った後に接続そのものへ書く（休止しても残る）。名乗るまでは何も送らず、人数にも数えない
  connect() {
    const [client, server] = Object.values(new WebSocketPair()), now = Date.now();
    const waiting = this.ctx.getWebSockets().filter((ws) => ws.readyState < 2 && !roleOf(ws)).sort((a, b) => since(a) - since(b));
    waiting.forEach((ws, i) => { if (i <= waiting.length - MAX_WAITING || now - since(ws) > WAITING_MS) hangUp(ws, CLOSED.late); });
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ since: now });
    return new Response(null, { status: 101, webSocket: client });
  }

  // 最初のメッセージ {"type":"hello","role":…,"token":…,"seat":…}。URL にもヘッダーにも鍵を載せないためにこうしている。seat は手元の画面だけで、端末の番号
  async greet(ws, message) {
    if (Date.now() - since(ws) > WAITING_MS) return hangUp(ws, CLOSED.late);
    let m = null;
    try { if (typeof message === "string" && message.length <= 200) m = JSON.parse(message); } catch { /* 読めないものは、鍵が違う時と同じ扱い */ }
    if (m?.type !== "hello" || !this.admits(m.role, m.token) || (this.needsSeat(m.role) && !seatOf(m.seat))) return hangUp(ws, CLOSED.auth);
    if (m.role === "audience" && this.sockets("audience").length >= MAX_AUDIENCE) return hangUp(ws, CLOSED.full);
    ws.serializeAttachment({ role: m.role, ...(SIDES.includes(m.role) && seatOf(m.seat) && { seat: m.seat }) });
    this.heed(m.role, m.seat);
    await this.ensureAlarm();
    if (await this.gone()) return hangUp(ws, CLOSED.gone);
    // 試合前に会場の画面を開いた時は、観客席が消えていないかを確かめる
    if (m.role === "spectator" && this.room.crowd && !this.room.game && !this.busy) await this.locked(async () => { if (await this.reviveSeats()) { await this.openPrediction(); await this.commit(); } }).then(() => this.leftWhileBusy());
    this.touch();
    // 接続した本人には最新の状態、ほかの人には「入室した」ことが届く。観客の出入りは、ほかの人の画面に関係ない
    if (m.role === "audience") this.sendTo(ws, m.role); else this.broadcast();
    if (SIDES.includes(m.role)) await this.excludeOwed();
  }

  sockets(role) { return this.ctx.getWebSockets().filter((ws) => ws.readyState < 2 && roleOf(ws) === role); } // 2以上は閉じかけか、閉じた後
  hosted() { return this.sockets("spectator").length > 0; }
  presence() { return Object.fromEntries(SIDES.map((s) => [s, this.sockets(s).length > 0])); }
  viewOf(role) {
    return buildClientView(this.room, role, { now: Date.now(), presence: this.presence(), votes: this.tally(), aiReady: !!this.env.ANTHROPIC_API_KEY, aiLimit: callLimit(this.env), waits: this.waits(), hosted: this.hosted() });
  }

  broadcast() {
    for (const role of ROLES) {
      const list = this.sockets(role).filter((ws) => this.letIn(ws, role));
      if (!list.length) continue;
      const text = JSON.stringify({ type: "state", view: this.viewOf(role) });
      for (const ws of list) try { ws.send(text); } catch { /* 切れた相手には送れない。close の通知で片付く */ }
    }
  }

  sendTo(ws, role) { if (!this.letIn(ws, role)) return; try { ws.send(JSON.stringify({ type: "state", view: this.viewOf(role) })); } catch { /* 待つ間に切れた */ } }

  // 画面からの操作は HTTP で受ける。名乗った後は、止まっていれば進行を直し、最新の状態を送り直すだけ
  async webSocketMessage(ws, message) {
    if (await this.gone()) return hangUp(ws, CLOSED.gone);
    const role = roleOf(ws);
    if (!role) return this.greet(ws, message);
    if (role === "spectator" && typeof message === "string" && message.startsWith("{") && message.length <= 200) { try { await this.heard(ws, JSON.parse(message) ?? {}); } catch { /* 読めない知らせ */ } return; }
    if (SIDES.includes(role) && typeof message === "string" && message.startsWith("{") && message.length <= 200) return this.reseat(ws, role, message);
    if (message !== "sync") return;
    await this.ensureAlarm();
    if (await this.gone()) return hangUp(ws, CLOSED.gone);
    this.touch();
    this.sendTo(ws, role);
  }
  async webSocketClose(ws) { await this.leave(ws); }
  async webSocketError(ws) { await this.leave(ws); }
  // 待っていた相手が準備完了を押さずに出ていった時は、残りの人だけで始められるかを見直す
  async leave(ws) {
    try { ws.close(1000); } catch { /* すでに閉じている */ }
    if (this.reading?.ws === ws) await this.goOn(); // 読んでいた画面が閉じた
    if (!KEYED.includes(roleOf(ws)) || (await this.gone())) return;
    // 観戦画面が閉じただけでは始めない。ホストが読み込み直しただけのことがある
    if (this.busy && roleOf(ws) !== "spectator") this.left = true;
    if (roleOf(ws) !== "spectator" && !this.busy && this.allSet()) await this.begin(); else this.broadcast();
  }
}
