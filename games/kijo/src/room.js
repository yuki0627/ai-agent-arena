// 1部屋 = 1 Durable Object。設定の保存、作戦文の変換、試合の計算と配信を受け持つ。
// 試合中の計算はこの中だけで進め、画面には結果を配る。端末どうしで食い違わず、ずるもできない。
import { DurableObject } from "cloudflare:workers";
import { AiError, callLimit, dailyLimit, planFromClaude } from "./ai.js";
import { Commentator, allLines, lineOf } from "./commentary.js";
import { activeTricks, hasSeats, patchBoth, patchSide, priceOf } from "./config.js";
import { AGAIN, BLIND, CHOOSE, FIRST, Fans, READ, SEEN, TRIES } from "./fans.js";
import { HttpError, PROTOCOL, failure, json, readBody, sameToken, tokenOf } from "./http.js";
import { Battle } from "../public/shared/battle.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { COUNCIL, COUNCIL_PLAN, FIRST as FIRST_ORDER, TIMES, autoOrder, isOrder, report, tidyRead } from "../public/shared/council.js";
import { DEFAULT_PLAN, DO, PROGRAM_PLAN, SAMPLES, describe, outline, planFromWords } from "../public/shared/plan.js";
import { DROP, RULES, SIDES, STEP, other } from "../public/shared/rules.js";
import { countAfter } from "../public/shared/answer.js";
import { deskFor } from "../public/shared/desks.js";
import { RIVALS, isRival } from "../public/shared/rivals.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks } from "../../../site/tricks.js";
import { KEEP_MS } from "../../../worker/crowd/room.js";
import { takeRoom } from "../../../worker/rooms/index.js";
import { voiceResponse, warmVoices } from "../../../worker/voice/index.js";

const ROLES = ["spectator", ...SIDES];
export const COUNTDOWN = 3500; // 始まるまでの秒読み（ミリ秒）
const TICK = STEP * 1000, SEND_EVERY = 2; // 計算は1秒に20回、配信はその半分
const WATCH = 30000; // 試合の途中でサーバーが入れ替わっていないかを見る間隔
const ROUNDS = 20; // 観客席の続きが済まない時に、見回る回数（10分）
export const EMPTY = 20000; // だれも画面を開いていない試合を続ける長さ。通信が切れた人が戻るのを待つ
const ASK_LIMIT = 5000; // 設定を重くする時に、共通の受付の返事を待つ長さ
const SHOWN = new Set(["frag", "smoke", "wall", "attack", "flank"]); // 動いた時に、観戦の画面へ知らせる行動
const MAX_COMMANDS = 15; // 1つの接続から1秒に受け付ける操作の数。作戦タイムの命令は、これを超えても捨てない（takeOrder）
// 全部の部屋の変換回数を数える、1つだけの部屋。部屋番号は必ず22文字なので、外からこの名前には届かない
export const QUOTA_ID = "__global_quota__";
const RECHECK = 24 * 3_600_000; // 実況の声が全部そろっているかを、もう一度確かめるまでの長さ（声は、最後に使ってから30日で消える）
const markOf = async (lines) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(lines.map((x) => [x.voice, x.tone, x.text])))))].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");

export class KijoRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.battle = null; // 試合中だけある。保存はしない
    this.council = null; // 作戦タイムで止まっている間だけある { no, from, until, lines, orders }。これも保存しない
    this.timer = null;
    this.preparing = new Set(); // 作戦を変換している側
    this.starting = false; // 開始の手続き中。設定も準備完了も受け付けない
    this.reading = 0; // 観客が、当たり・はずれを読み終わる時刻
    this.rates = new WeakMap();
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
    this.room = { id: row.room_id, tokens: JSON.parse(row.tokens), ...JSON.parse(row.state), aiCalls: row.ai_calls };
    // 観客向けの仕掛けができる前に作られた部屋。観客席の分は受付で数えていないので、閉じたまま始める（後から開くと、増えた分を数える）
    // 数えた分（paid）は、仕掛けより先に保存し始めたので、paid があっても、観客席の分は入っていないことがある。仕掛けと一緒に保存し始めた wrote で見分ける
    if (!this.room.paid || !this.room.wrote) { const { config } = this.room; config.tricks = mergeTricks(TRICKS, config.tricks, { fan: false, drop: false }); this.room.paid ??= priceOf(config); }
    this.room.wrote ??= { blue: "unknown", orange: "unknown" }; // 作戦をだれが書いたか分からない。本人が書いたかもしれないので、本人が「見せる」を押すまで出さない
    // 試合中や結果の発表中にサーバーが入れ替わると、出したままの投票・予想・声援を片付ける役がいなくなる。次の推しを聞く前に片付けるよう、印を残す
    if (this.room.seat && (this.room.due || this.room.phase !== "lobby") && this.room.asked !== this.room.matchNo + 1) this.room.messy = true;
    // 試合の途中でサーバーが入れ替わると、計算の続きができない。黙って止まらず、やり直せる状態に戻す
    if (this.room.phase === "playing") {
      Object.assign(this.room, { phase: "lobby", ready: { blue: false, orange: false }, notice: "サーバーの都合で試合が中断しました。もう一度始めてください" });
      this.save();
    }
  }

  save() {
    const { config, paid, plans, ready, phase, desk, matchNo, wins, last, notice, wrote, told, shown, seat, seatAt, asked, asking, askedAt, messy, due, fresh, rounds, locked } = this.room;
    this.ctx.storage.sql.exec("UPDATE room SET state = ? WHERE id = 1", JSON.stringify({ config, paid, plans, ready, phase, desk, matchNo, wins, last, notice, wrote, told, shown, seat, seatAt, asked, asking, askedAt, messy, due, fresh, rounds, locked }));
  }

  // Worker からだけ呼ばれる（外から届く経路はない）。検査済みの設定を受け取る
  async create({ roomId, tokens, config }) {
    if (this.room) throw new Error("room already exists");
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE room (id INTEGER PRIMARY KEY CHECK (id = 1), room_id TEXT NOT NULL, tokens TEXT NOT NULL, created_at INTEGER NOT NULL, state TEXT NOT NULL, ai_calls INTEGER NOT NULL DEFAULT 0)");
    const state = { config, paid: priceOf(config), plans: { blue: null, orange: null }, ready: { blue: false, orange: false }, phase: "lobby", matchNo: 0, wins: { blue: 0, orange: 0 }, last: null, notice: null, wrote: {} };
    sql.exec("INSERT INTO room (id, room_id, tokens, created_at, state) VALUES (1, ?, ?, ?, ?)", roomId, JSON.stringify(tokens), Date.now(), JSON.stringify(state));
    this.load();
    this.ctx.waitUntil(this.readyVoice());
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

  // これも QUOTA_ID の部屋だけで使う。実況の声が全部できているかを、文の一覧の印（mark）ごとに覚える。done を付けると「できた」と書く。
  // 部屋ごとに1文ずつ確かめると、部屋を1つ開くだけで、無料枠の呼び出しを200回以上使ってしまうため
  async voicesMade(mark, done = false) {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS voices (mark TEXT PRIMARY KEY, at INTEGER NOT NULL)");
    if (done) { sql.exec("DELETE FROM voices"); sql.exec("INSERT INTO voices (mark, at) VALUES (?, ?)", mark, Date.now()); }
    return sql.exec("SELECT at FROM voices WHERE mark = ? AND at > ?", mark, Date.now() - RECHECK).toArray().length > 0;
  }

  /* ---------- 受付 ---------- */
  async fetch(request) {
    try {
      if (!this.room) throw new HttpError(404, "no_room", "この部屋は見つかりません");
      const role = this.roleOf(tokenOf(request));
      if (!role) throw new HttpError(401, "bad_token", "このURLでは入れません");
      const [, area, , , action, item] = new URL(request.url).pathname.split("/");
      if (area === "ws") return this.connect(role);
      if (action === "voice") return await this.voice(item);
      if (action !== "state") await this.act(action, role, await readBody(request), request);
      return json(this.viewOf(role));
    } catch (e) {
      if (e instanceof HttpError) return failure(e.status, e.code, e.message);
      console.error("kijo_room_error", e?.name);
      return failure(500, "internal", "サーバーで問題が起きました");
    }
  }

  // 鍵が、そのまま役割（観戦・青・橙）になる
  roleOf(token) { return ROLES.filter((role) => sameToken(token, this.room.tokens[role]))[0]; }

  // 作戦を変換している間は、その側の設定を動かさない。もう片方の人は待たなくてよい
  needCalm(role) { if (this.starting || this.preparing.has(role) || (role === "spectator" && this.preparing.size)) throw new HttpError(409, "preparing", "作戦を準備しています。少し待ってください"); }

  async act(action, role, body, request) {
    this.needCalm(role);
    if (action === "config") return this.configure(role, body, request);
    if (action === "ready") return this.setReady(role, body);
    if (action === "start") return this.hostStart(role);
    if (action === "rematch") return this.rematch(body);
    if (action === "reveal") return this.reveal(role);
    throw new HttpError(404, "not_found", "見つかりません");
  }

  needLobby() { if (this.room.phase !== "lobby") throw new HttpError(409, "already_started", "試合が始まっているので、設定は変えられません"); }

  // 部屋を作った時に数えた分（paid）より重い設定か。重ければ、増えた分を返す。cost と、1試合の分（match）は、別々に比べる。片方だけが増えることがあるため。
  // 人が0人から1人になると、cost だけが増える。人どうしの部屋を AI どうしにして観客席を開くと、match だけが増える。増えない方は 0 を渡し、数えない
  extraOf(config) {
    const { paid } = this.room, need = priceOf(config), cost = Math.max(0, need.cost - paid.cost), match = Math.max(0, need.match - paid.match);
    return cost || match ? { need, more: { cost, match } } : null;
  }
  // 増えた分だけを、共通の受付で数える。いっぱいなら、設定を変えない。数えた分は減らさないので、同じ設定を行き来しても、数えるのは1回だけ。
  // 受付が動かない時も、数えた物として進める。takeRoom の返事では失敗を見分けられず、受付のために対戦を止めないのが、全部のゲームに共通の決まりのため。
  // 返事が ASK_LIMIT の間に来ない時も、受付が動かない時と同じに進める。遅れて届いた返事は、使わない
  async charge(request, { need, more }) {
    let timer; const late = new Promise((go) => { timer = setTimeout(go, ASK_LIMIT, null); });
    const full = await Promise.race([takeRoom(this.env, request, more), late]), r = this.room; clearTimeout(timer);
    if (full) throw new HttpError(429, full.code, "今日使える分がいっぱいなので、この設定には変えられません。いまの設定のままなら遊べます");
    r.paid = { cost: Math.max(need.cost, r.paid.cost), match: Math.max(need.match, r.paid.match) }; this.save();
  }

  async configure(role, body, request) {
    this.checkPatch(role, body);
    const r = this.room, make = () => (role === "spectator" ? patchBoth(r.config, body) : { ...r.config, [role]: patchSide(r.config[role], body, role) });
    const now = make(); // 形の違う依頼は、順番を待たずにここで断る
    if (!this.changing && !this.extraOf(now)) return this.change(role, body, now);
    // 重い変更が受付を待っている間は、軽い変更も後ろに並ぶ。来た順に反映するので、最後の操作が必ず勝ち、同じ分を2回数えることもない。準備完了と開始は並ばない。
    // 待つ間に、試合が始まったり、作戦の準備が始まったりすることがある。待つたびに確かめて作り直し、足りていたら、間を空けずに変える
    const work = (this.changing ?? Promise.resolve()).then(async () => {
      for (;;) {
        this.needCalm(role); this.needLobby();
        const next = make(), extra = this.extraOf(next);
        if (!extra) return this.change(role, body, next);
        await this.charge(request, extra);
      }
    });
    const line = this.changing = work.catch(() => {}).then(() => { if (this.changing === line) this.changing = null; }); // 断られても、次の人の番は来る
    return work;
  }

  change(role, body, next) {
    const r = this.room, before = r.config, had = hasSeats(before), mode = !!r.config.strategyTime !== !!next.strategyTime;
    r.config = next;
    if (mode) r.ready = { blue: false, orange: false }; // 遊び方が変わるので、両方に、もう一度準備を押してもらう
    if (role === "spectator") { for (const s of SIDES) if (body[s] !== undefined) r.ready[s] = false; } else {
      if (r.config[role].strategy !== before[role].strategy) r.wrote = { ...r.wrote, [role]: true }; // 本人が書いた文は、本人が「見せる」を押すまで出さない
      r.ready[role] = false;
    }
    this.commit();
    if (body.tricks !== undefined || had !== hasSeats(r.config)) this.ctx.waitUntil(this.openSeats());
  }

  // だれが、何を変えてよいか
  checkPatch(role, body) {
    this.needLobby();
    if ([body, ...SIDES.map((s) => body[s])].some((x) => x?.rival !== undefined)) throw new HttpError(403, "forbidden", "勝ち抜きの相手は、部屋を作る時にだけ決められます");
    if (role === "spectator") {
      // 作戦文は書いた本人のもの。部屋を作った後は、観戦の画面からは名前と種別だけを変えられる
      if (SIDES.some((s) => body[s]?.strategy !== undefined)) throw new HttpError(403, "forbidden", "作戦を書けるのは、その側の人だけです");
    } else {
      if (SIDES.some((s) => body[s] !== undefined)) throw new HttpError(403, "forbidden", "変えられるのは自分の設定だけです");
      if (body.tricks !== undefined || body.desk !== undefined) throw new HttpError(403, "forbidden", "戦場と仕掛けを変えられるのは、観戦の画面だけです");
      if (body.strategyTime !== undefined) throw new HttpError(403, "forbidden", "作戦タイムを変えられるのは、観戦の画面だけです");
    }
  }

  // プレイヤーの「準備完了」。AI に任せる側は、ここで作戦を変換して本人に見せる
  // {retry:true} は「もう一度AIに頼む」。一時的な失敗で言葉の一致になった作戦だけを、変換し直す
  async setReady(role, { retry } = {}) {
    this.needLobby();
    if (role === "spectator") throw new HttpError(403, "forbidden", "準備完了を押せるのは、青と橙の人だけです");
    if (retry === true && this.room.plans[role]?.retry) { this.room.plans[role] = null; this.room.ready[role] = false; }
    const again = !this.planIsFresh(role);
    await this.prepare([role]);
    // 変換した直後は、本人が読めるように一度止める。もう一度押すと準備完了になる
    if (this.room.config[role].kind === "ai" && again) return;
    this.room.ready[role] = true;
    if (this.allSet()) await this.begin(); else this.commit();
  }

  // 観戦（ホスト）は、人の側がそろっていればすぐ始められる
  async hostStart(role) {
    this.needLobby();
    if (role !== "spectator") throw new HttpError(403, "forbidden", "始められるのは観戦の画面だけです");
    this.needPlayers();
    await this.begin();
  }

  needPlayers() {
    if (!this.watched()) throw new HttpError(409, "waiting", "画面を開いている人がいません");
    const here = this.presence(), missing = SIDES.find((s) => this.room.config[s].kind === "human" && !here[s]);
    if (missing) throw new HttpError(409, "waiting", `${missing === "blue" ? "青" : "橙"}の人が、まだ画面を開いていません`);
  }

  // だれかが準備完了を押していて、もう待つ相手がいない。待つ相手 = 人の側と、いま画面を開いている側
  allSet() {
    const r = this.room, here = this.presence();
    return r.phase === "lobby" && !this.starting && !this.preparing.size && SIDES.some((s) => r.ready[s] && here[s]) && SIDES.every((s) => (r.config[s].kind === "human" ? r.ready[s] && here[s] : r.ready[s] || !here[s]));
  }

  // {edit:true} なら、作戦や種別を直せるように試合前の画面へ戻す
  // {stay:true} なら、勝ち抜きの相手に勝った後も、同じ相手ともう一度戦う
  async rematch({ edit, stay }) {
    if (this.room.phase !== "over") throw new HttpError(409, "not_over", "試合が終わってから再戦できます");
    if (edit !== true) this.needPlayers();
    // 勝ち抜きの相手に、人が勝った後は、次の相手に替わる。最後の相手の次は、1人目に戻る
    const r = this.room, won = r.last?.winner, lost = won && other(won), rival = lost && r.config[lost].rival;
    const config = stay !== true && isRival(rival) && r.config[won].kind === "human" ? { ...r.config, [lost]: patchSide(r.config[lost], { rival: (rival + 1) % RIVALS.length }, lost) } : r.config;
    if (edit !== true) return this.begin(config);
    Object.assign(this.room, { config, phase: "lobby", ready: { blue: false, orange: false } });
    this.commit();
    this.goOn();
  }
  // 次へ進む。前の試合の声援のボタンは、発表を待つ間に残さない。会場の画面に決着が出る頃（fresh.at）に片付ける
  goOn() {
    const r = this.room; if (r.seat) this.crew.settle();
    if (r.seat && r.due) this.crew.later(Math.max(0, (r.fresh?.at ?? 0) - Date.now()), () => this.crew.run(() => r.due && this.crew.crowd.cheer(null)));
    this.ctx.waitUntil(this.openSeats());
  }

  /* ---------- 観客席（推しの兵士） ---------- */
  get crew() {
    if (!this.fans) { this.fans = new Fans(this.env, this.room.id); this.fans.onlock = (no) => this.locked(no); this.fans.onfree = () => { if (this.room.messy || this.fans.left.size) this.ctx.waitUntil(this.openSeats()); }; } // 投票が終わるのを待っていた片付けの続き
    return this.fans;
  }

  // 観客席の続きをする。順番は、いつも同じ: 終わった試合の点を付ける → 出したままの物を片付ける → 次の推しを聞く
  // 何度呼んでもよい。まだ早ければ、その時刻に自分を呼び直す。届かなければ、間をあけて left 回までやり直す。前が済むまで、次へは進まない。試合は、これを待たない
  // due: 点がまだ付いていない試合。推しを聞き直すと前の答えが消えるので、先に付ける。会場の画面に結果の紙が出る時刻（due.at）までは、次の試合が始まっていても待つ
  // messy: サーバーが入れ替わる前の投票などが、片付かずに残っている（crew.left は、片付けが届かなかった投票の番号）。残したまま聞くと、前の投票が推しの画面を隠す
  // asked: 推しを聞いた試合の番号。参加用のQRコードは観戦の画面にだけ出るので、観戦の画面が開いていない部屋（1人で遊ぶ勝ち抜きなど）では、観客席を開かず、推しも聞かない
  // asking: 推しを聞く頼みごとを出し、まだ返事が無い試合の番号。返事だけが遅れて、もう選ばれていることがあるので、聞いていない試合とは分けて扱う（mayAsked）。その試合が決着したら、due.unsure に引き継ぐ
  openSeats(left = 5) {
    return this.crew.run(async () => {
      const r = this.room, { due } = r, soon = (ms, n = 5) => this.crew.wake(ms, () => this.ctx.waitUntil(this.openSeats(n))), retry = () => { if (left) soon(AGAIN, left - 1); };
      if (due) { // 観戦の画面が閉じていても、点は付ける
        // 推しを聞いた返事が無いまま決着した試合。受付が始まっていなかったと分かれば、点の付かない試合にする。分からなければ、始まっていたものとして点を付けてみる
        if (due.unsure) { const there = await this.crew.there(due.no); if (there !== null) { due.unsure = false; if (!there) { delete due.bet; delete due.lock; this.unheard(due.no); } this.save(); } }
        // 推しがまだ締め切れていない試合（due.lock は、締め切る時刻）。次の試合が始まっていても、ここで必ず締め切る。届かなければ、点を付ける時刻までやり直す
        if (due.lock && Date.now() >= due.lock) await this.crew.lock(due.no);
        const wait = due.at - Date.now(); if (wait > 0) return soon(due.lock ? Math.min(wait, due.lock > Date.now() ? due.lock - Date.now() : AGAIN) : wait);
        // 締め切りの返事が届いていなくても（due.lock が残っていても）、点は付ける。見てから変えた答えは、受け付けた時刻で観客席が除く（award）
        if (due.bet !== undefined && !await this.crew.award(due)) {
          // 観客席の返事は、届かなかった時と、聞いた物がもう無い時が、同じ null。つながっているのに TRIES 回付かなければ、もう無いとみなして先へ進む
          if (!await this.reach() || r.due !== due) return retry();
          due.tries = (due.tries ?? 0) + 1; this.save(); if (due.tries < TRIES) return retry();
          console.warn("kijo_award_lost"); if (due.win) await this.crew.news(due); // 推しの方だけをあきらめた時も、点の付いた予想の当たり・はずれは知らせる
        }
        if (due.bet === undefined && !await this.crew.hush()) { await this.reach(); return retry(); } // 点の付かない試合は、声援のボタンだけを片付ける
        if (r.due !== due) return soon(0); // 付けている間に、次の試合が決着した
        r.due = null; this.save(); if (due.bet !== undefined) this.reading = Date.now() + READ;
      }
      if (r.phase === "over" && this.reading > Date.now()) return soon(this.reading - Date.now()); // 当たり・はずれを読む間は、待つ
      if (r.messy || this.crew.left.size) {
        if (this.crew.voted) return; // この試合の投票の途中。一緒に消さないよう、投票が片付いてから（onfree）続きをする。先に推しを聞くと、その推しまで片付けてしまう
        if (!await this.crew.tidy(r.messy)) { await this.reach(); return retry(); }
        if (r.messy) { r.messy = false; this.save(); }
      }
      if (!this.tricks.fan && (r.asked || r.asking)) { r.asked = r.asking = 0; this.save(); this.crew.off(); }
      if (!hasSeats(r.config) || !this.sockets("spectator").length) return;
      if (!r.seat) { r.seat = await this.crew.open(); if (!r.seat) return; r.seatAt = Date.now(); this.commit(); }
      // 推しを聞かない部屋（物を落とす投票だけ）は、下の聞き直しの所まで進まない。観客席が期限切れで消えていないかを、ここで確かめる。最後に確かめてから1日たつまでは、消えないので聞かない
      if (!this.tricks.fan && !(Date.now() - r.seatAt < KEEP_MS) && !await this.reach()) return retry(); // seatAt を残す前に作られた部屋は、1回確かめる
      // 推しを聞いた返事が無いまま、だれかが倒れた試合。聞き直すと、倒れた後に受付が始まることがあるので、始まっていたかだけを確かめる。始まっていれば、いつもどおり締め切って（askFans）、点を付ける
      if (this.battle && !this.picking && r.asking === r.matchNo) {
        const no = r.matchNo, there = await this.crew.there(no); if (there === null) { await this.reach(); return retry(); }
        if (there) this.heard(no); else { this.unheard(no); this.save(); }
      }
      // 前の試合の発表を待つ間に、だれかが倒れた試合。推しはもう聞けないので、声援のボタンだけを出す
      if (this.tricks.fan && this.battle && !this.picking && r.asked !== r.matchNo && this.crew.padded !== r.matchNo && !await this.crew.pad(r.matchNo, false)) { this.crew.padded = 0; return retry(); }
      if (r.due) return; // ここまでの返事を待つ間に、試合が決着した。次の推しを聞くと、まだ点を付けていない答えが消える。続きは、決着した時に呼んである（finish）
      if (!this.tricks.fan || this.starting || (this.battle && !this.picking)) return; // 締め切った後の試合中は、待つ
      const no = this.battle ? r.matchNo : r.matchNo + 1;
      // もう聞いた。ただし1日たっていたら、観客席ごと消えているかもしれないので、作り直した時（asked が0に戻る）だけ聞き直す
      if (r.asked === no && (!(Date.now() - r.askedAt >= KEEP_MS) || !await this.reach() || r.asked === no)) return;
      // 返事だけが消えて、もう開いているかもしれない。その時は、聞き直しても、もう選ばれた推しは残る（Fans の ask の keep）
      if (r.asking !== no) { r.asking = no; this.save(); } // 返事を待つ間に、だれかが倒れたり、決着したりすることもあるので、頼む前に覚える
      if (!await this.crew.ask(no)) { await this.reach(); return retry(); }
      this.heard(no);
    });
  }
  // 推しの受付が始まっていると分かった
  heard(no) { Object.assign(this.room, { asked: no, asking: 0, askedAt: Date.now() }); this.save(); }
  // 始まっていなかったと分かった。無い物の締め切りは、やり直さない
  unheard(no) { if (this.room.asking === no) { this.room.asking = 0; this.crew.closing = null; } }
  // その試合の推しを聞いたか。返事が無く、始まったかどうか分からない時も含む
  mayAsked(no) { return this.room.asked === no || this.room.asking === no; }
  // 推しの締め切りが届いた。もう、締め切り直さなくてよい。締め切れたので、受付も始まっていた
  locked(no) {
    const { due } = this.room; this.room.locked = no; if (due?.no === no) { due.lock = 0; due.unsure = false; }
    if (this.room.asking === no) this.heard(no); else this.save();
  }
  // 頼みごとが通らなかった時に、観客席につながるかを見る。観客席は、使わないまま1日たつと、点ごと消える。消えていたら作り直し、新しい鍵を会場の画面に渡して、前の試合の続きは捨てる
  async reach() {
    const r = this.room, seat = await this.crew.open(); if (!seat) return false;
    r.seatAt = Date.now(); // 観客席があると、最後に確かめた時刻
    if (seat !== r.seat) { Object.assign(r, { seat, due: null, messy: false, asked: 0, asking: 0 }); this.crew.left.clear(); this.commit(); } else this.save();
    return true;
  }

  // 推しの締め切りと、勝つ方の予想。試合が始まったら、だれも倒れないうちに推しを締め切り、続けて予想を聞く。その後は、最後まで声援を送れる。
  // 試合の直前や途中に聞いた時は、CHOOSE だけ待つ。その間にだれかが倒れたら、それが会場の画面に出る前（BLIND 後）に締め切る（見てから変えられると、1点が不公平になる）。
  // もうだれかが倒れていたら、人数の差が分かるので、予想は聞かない。物を落とす投票もある試合でも、聞かない（同じ置き場を使うので、投票が始まると、予想の答えと点が消える）
  askFans(b) {
    const no = this.room.matchNo, down = b.falls.length || b.result || b.time >= FIRST;
    if (!this.picking || !(down || (this.room.asked === no && Date.now() >= Math.max(this.startsAt, (this.room.askedAt ?? 0) + CHOOSE)))) return;
    this.picking = false;
    this.crew.later(down ? BLIND : 0, () => this.ctx.waitUntil(this.crew.run(() => this.mayAsked(no) && this.crew.close(no, () => this.battle === b && !b.result && !b.falls.length && !this.tricks.drop))));
  }

  /* ---------- 作戦の答え合わせ ---------- */
  get tricks() { return activeTricks(this.room.config); }

  // role の人が「見せる」を押せる側。作戦を書いた本人が押す。
  // 部屋を作った人が書いた作戦（その側の人が画面を開いておらず、書き直してもいない）は、観戦の画面から押せる
  canShow(role) {
    const r = this.room, here = this.presence();
    return SIDES.filter((s) => r.told?.[s] !== undefined && (role === s || (role === "spectator" && !here[s] && !r.wrote[s])));
  }

  reveal(role) {
    const r = this.room, mine = r.phase === "over" && this.tricks.answer ? this.canShow(role) : [];
    if (!mine.length) throw new HttpError(409, "nothing", "見せられる作戦がありません");
    r.shown = { ...r.shown, ...Object.fromEntries(mine.map((s) => [s, true])) };
    this.commit();
  }

  // 作戦の文は、作戦を書いた側が全員「見せる」を押すまで、だれにも送らない
  answerFor(role) {
    const r = this.room, need = SIDES.filter((s) => r.told?.[s] !== undefined);
    if (r.phase !== "over" || !this.tricks.answer || !need.length) return null;
    const open = need.every((s) => r.shown?.[s]);
    return { need, shown: need.filter((s) => r.shown?.[s]), can: this.canShow(role).some((s) => !r.shown?.[s]), texts: open ? Object.fromEntries(need.map((s) => [s, r.told[s]])) : null };
  }

  /* ---------- 作戦文の変換 ---------- */
  planIsFresh(side) {
    return this.room.plans[side]?.strategy === this.room.config[side].strategy;
  }

  async prepare(sides) {
    const todo = sides.filter((s) => this.room.config[s].kind === "ai" && !this.planIsFresh(s));
    if (!todo.length) return;
    for (const s of todo) this.preparing.add(s);
    this.broadcast();
    try { await Promise.all(todo.map(async (s) => { this.room.plans[s] = await this.convert(this.room.config[s].strategy); })); }
    finally { for (const s of todo) this.preparing.delete(s); this.commit(); }
  }

  // どんな失敗でも言葉の一致で作戦を作り、試合は止めない。source と reason は本人の画面に出す
  async convert(strategy) {
    if (!strategy) return { strategy, plan: DEFAULT_PLAN, source: "default" };
    try { return { strategy, plan: await this.askPlan(strategy), source: "claude" }; } catch (e) {
      const known = e instanceof AiError;
      console.warn("kijo_plan_fallback", known ? e.code : "unexpected");
      const reason = !known ? "内部エラー" : e.code === "no_key" ? null : e.reason; // 鍵が無いことは、遊ぶ人には関係がないので出さない
      return { strategy, plan: planFromWords(strategy), source: "words", reason, retry: known && ["http", "timeout", "network"].includes(e.code) };
    }
  }

  async askPlan(strategy) {
    const r = this.room;
    if (!this.env.ANTHROPIC_API_KEY) throw new AiError("no_key", "AIの鍵が未設定");
    if (r.aiCalls >= callLimit(this.env)) throw new AiError("limit", "この部屋のAI呼び出しの上限");
    // 途中で落ちても数え漏れないよう、呼ぶ前に保存する
    r.aiCalls += 1;
    this.ctx.storage.sql.exec("UPDATE room SET ai_calls = ? WHERE id = 1", r.aiCalls);
    let left = false; // 数える部屋につながらない時は呼ばない（費用の安全のため、分からない時は止める側に倒す）
    try { left = await this.env.KIJO_ROOM.getByName(QUOTA_ID).takeDailyCall(); } catch { throw new AiError("quota", "AIの呼び出し回数を確認できない"); }
    if (!left) throw new AiError("daily_limit", "今日のAI呼び出しの上限");
    return planFromClaude(this.env, strategy);
  }

  /* ---------- 試合 ---------- */
  // 待つ処理・人数の確認・保存が全部済んでから、時計を動かす。途中で失敗したら、始める前の状態に丸ごと戻す
  // next は、この試合からの設定（再戦で相手が替わる時）。始められなければ、これも元へ戻す
  async begin(next = this.room.config) {
    const r = this.room, { config, phase, matchNo, last, desk } = r;
    this.starting = true; r.config = next;
    try {
      await this.prepare(SIDES);
      await this.ctx.storage.setAlarm(Date.now() + WATCH);
      this.needPlayers(); // 作戦を変換している間に、画面を閉じた人がいるかもしれない
      this.setUp();
      this.save();
    } catch (e) {
      this.starting = false;
      this.stop({ config, phase, matchNo, last, desk, ready: { blue: false, orange: false }, notice: e instanceof HttpError ? e.message : "試合を始められませんでした。もう一度押してください" });
      throw e;
    }
    this.starting = false;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), TICK);
    this.broadcast();
    this.sendFrame();
    this.picking = this.tricks.fan;
    this.goOn(); // 続けて次の試合を始めた時は、まだ推しを聞いていない。始まってからも、しばらくは選べる
  }
  // 全員がそろって自動で始まる時。失敗の理由は begin() が画面に配るので、ここでは記録だけする
  async beginIfSet() {
    if (this.allSet()) await this.begin().catch((e) => { if (!(e instanceof HttpError)) console.error("kijo_begin_error", e?.name); });
  }

  setUp() {
    const r = this.room;
    const [seed, talk] = crypto.getRandomValues(new Uint32Array(2));
    const desk = deskFor(r.config.desk, r.matchNo + 1);
    this.battle = new Battle({ seed, rescue: this.tricks.rescue, desk });
    this.commanders = SIDES.flatMap((side) => {
      const { kind } = r.config[side];
      if (kind === "human") return r.config.strategyTime ? [new Commander(this.battle, side, COUNCIL_PLAN)] : []; // 作戦タイムのある試合では、人の兵士も、命令に従って自分で動く
      if (kind === "ai") return [new Commander(this.battle, side, r.plans[side].plan)];
      const { plan, skill } = RIVALS[r.config[side].rival] ?? { plan: PROGRAM_PLAN, skill: SKILL.program };
      return [new Commander(this.battle, side, plan, skill)];
    });
    this.vote = { open: false, asked: 0, made: 0, at: 0 };
    this.startsAt = Date.now() + COUNTDOWN; this.clock = this.startsAt; this.seenAt = Date.now(); this.sent = {};
    this.council = null; this.councils = 0; this.fallsSeen = 0; // councils: この試合で開いた作戦タイムの数 ／ fallsSeen: 前の作戦タイムまでに倒れた人数
    Object.assign(r, { phase: "playing", desk, matchNo: r.matchNo + 1, ready: { blue: false, orange: false }, last: null, notice: null, told: {}, shown: {} });
    this.commentator = new Commentator(r.matchNo * 1000 + (talk % 1000)); // どの部屋の1試合目も同じ言い方にならないよう、試合ごとに変える
    this.ctx.waitUntil(this.readyVoice());
  }

  tick() {
    const b = this.battle, now = Date.now();
    if (!b) return clearInterval(this.timer);
    try {
      if (this.watched()) this.seenAt = now;
      else if (now - this.seenAt > EMPTY) return this.stop({ phase: "lobby", notice: "画面を開いている人がいなくなったので、試合を中断しました" });
      if (this.council && !this.settleCouncil(now)) return; // 作戦タイム。命令がそろうか、時間が切れるまで、試合の時計を止める
      // 遅れた分は取り戻すが、一度に進めるのは4回まで（長く止まった後に、一気に飛ばさない）
      for (let i = 0; i < 4 && now - this.clock >= TICK && !b.result; i++) {
        if (this.councilDue()) return this.openCouncil(now);
        this.clock += TICK;
        for (const c of b.tick % 2 ? this.commanders : [...this.commanders].reverse()) { const from = c.log.length; c.step(); this.showOrders(c, c.log.slice(from)); }
        b.step(); this.noteFall(b);
        if (b.tick % SEND_EVERY === 0 || b.result) this.sendFrame();
      }
      this.askFans(b);
      this.askDrop(b);
      if (now - this.clock > TICK * 4) this.clock = now;
      if (b.result) this.finish();
    } catch (e) {
      console.error("kijo_tick_error", e?.name);
      this.stop({ phase: "lobby", notice: "試合の計算で問題が起きました。もう一度始めてください" });
    }
  }

  /* ---------- 作戦タイム ---------- */
  // 始まる時と、COUNCIL.every 秒戦うごとに開く。区切りの時刻は SEND_EVERY の倍数の刻みなので、止まる直前の場面は、もう配ってある
  councilDue() { return !!this.room.config.strategyTime && this.councils < TIMES && this.battle.time >= this.councils * COUNCIL.every - 1e-6; }

  openCouncil(now) {
    const no = ++this.councils;
    const lines = Object.fromEntries(SIDES.map((s) => [s, report(this.battle, s, { no, order: this.commanders.find((c) => c.side === s).told, seen: this.fallsSeen })]));
    this.fallsSeen = this.battle.falls.length;
    this.council = { no, from: now, until: now + COUNCIL.think * 1000, lines, orders: { blue: null, orange: null }, drafts: { blue: null, orange: null }, owed: new Set() }; // drafts: 選んだだけで、まだ出していない命令 ／ owed: 預かったという返事を、次の刻みにまとめて返す側
    this.sendCouncil();
  }

  // 自動の側の命令を足し、そろったか時間が切れたら、両軍を同時に動かす。まだ止めておくなら false
  settleCouncil(now) {
    const c = this.council, late = now >= c.until;
    let added = false;
    for (const s of SIDES) {
      if (c.orders[s] || this.room.config[s].kind === "human" || (!late && now - c.from < COUNCIL.auto * 1000)) continue;
      c.orders[s] = autoOrder(this.commanders.find((v) => v.side === s), c.no); added = true;
    }
    if (!late && !SIDES.every((s) => c.orders[s])) {
      if (added) this.sendCouncil(); else for (const s of c.owed) this.send(s, this.councilOf(s));
      c.owed.clear();
      return false;
    }
    this.council = null; this.clock = now;
    const given = Object.fromEntries(SIDES.map((s) => {
      const v = this.commanders.find((x) => x.side === s), mine = c.orders[s] ?? c.drafts[s], order = mine?.order ?? v.told ?? FIRST_ORDER; // 時間切れなら、選んであった命令を出す。選んでもいなければ、前の命令を続ける
      if (mine || !v.told) v.obey(order);
      if (mine?.rule !== undefined) v.log.push({ rule: mine.rule, at: Math.round(this.battle.time) });
      return [s, { order, read: mine?.read ?? "", late: !mine }];
    }));
    this.sendCouncil({ no: c.no, given });
    return true;
  }

  // 人の命令。もう片方も出していれば、その場で動き出す。締め切りを過ぎて届いた物は、次の tick を待たずに、ここで時間切れにする。
  // draft は、選んだだけの命令。締め切りまで預かるだけで、相手にも観戦の画面にも知らせない。
  // 同じ席を2つの画面で開いていることがある。ほかの画面（by）が預けた物を書き換えられるのは、それ（rev）を見た後の画面だけ。
  // 預かった物は、その席の全部の画面に配って、表示をそろえる。古い画面から届いた物は捨てて、いま預かっている物をその画面に送り返す。
  // 同じ画面からの物は、変えるたびに増える番号（seq）で新旧を見分ける。つなぎ直した後に、切れた方の通信から遅れて届いた物で、新しい命令を上書きしない
  // 通信が滞ると、何秒分もの入力が一度に届く。数が多くても、届いた物は1つも捨てない（捨てると、古い命令や、消したはずの読みが残る）。
  // 多すぎる時（tooFast）に減らすのは、draft への返事だけ。次の刻みに、最後の様子を1回だけ返す。出した命令には、いつも返事をする
  // 出した命令も、同じ決まりで新旧を見分ける。預かっている物より古ければ断り、理由と、いまの様子を、その画面に返す。印（by）の無い物は、見分けられないので、そのまま受け付ける
  takeOrder(ws, role, cmd) {
    const c = this.council, over = !!c && Date.now() >= c.until, past = !!c && (c.no !== cmd.no || (cmd.match !== undefined && cmd.match !== this.room.matchNo)); // past: 前の回か、前の試合への命令
    const had = c?.drafts[role], { by, base, seq } = cmd, stale = !!had && by !== undefined && (had.by === by ? seq < had.seq : had.rev !== base);
    if (cmd.draft) {
      if (!c || over || past || c.orders[role]) return;
      if (!stale) c.drafts[role] = { order: cmd.order, read: cmd.read, by, seq, rev: (had?.rev ?? 0) + 1 };
      if (this.tooFast(ws)) return void c.owed.add(role);
      if (!stale) return this.send(role, this.councilOf(role));
      try { ws.send(JSON.stringify(this.councilOf(role))); } catch { /* 切れた */ }
      return;
    }
    const shut = !c ? "いまは作戦タイムではありません" : past ? "その作戦タイムは、もう終わりました" : c.orders[role] ? "命令は、もう出してあります" : over ? "時間切れのため、間に合いませんでした" : null;
    const reason = shut ?? (stale ? "後から選び直した命令があります。確かめて、もう一度出してください" : null);
    try {
      ws.send(JSON.stringify({ type: "reply", order: "council", no: cmd.no, ok: !reason, ...(reason && { reason }) }));
      if (reason && !shut) ws.send(JSON.stringify(this.councilOf(role))); // 断った返事の後に送る。画面は、選び直せるようになってから、いまの命令に合わせる
    } catch { /* 切れた */ }
    if (over) return void this.tick();
    if (reason) return;
    c.orders[role] = { order: cmd.order, read: cmd.read };
    this.sendCouncil(); this.tick();
  }

  // 作戦タイムの様子。役割ごとに、見せてよい物だけで組み立てる。closed は、いま終わった回の両軍の命令（終わった時だけ）。
  // 対戦する人には、相手の命令も読みも、終わった後も送らない。分かるのは、相手がもう出したかどうかだけ。
  // 観戦の画面にも、そろうまでは中身を送らない。会場の大きな画面は、対戦する人からも見えるため
  councilOf(role, closed) {
    const c = this.council, head = { type: "council", open: !!c, match: this.room.matchNo, no: c?.no ?? closed?.no ?? this.councils, of: TIMES };
    if (role === "spectator") return { ...head, ...(c && { left: c.until - Date.now(), given: Object.fromEntries(SIDES.map((s) => [s, !!c.orders[s]])) }), ...(closed && { reveal: closed.given }) };
    const own = c ? c.orders[role] : closed?.given[role], told = this.commanders.find((v) => v.side === role).told ?? null, kept = c?.drafts[role];
    return { ...head, auto: this.room.config[role].kind !== "human", told, mine: own ? { order: own.order, read: own.read, late: !!own.late } : null, ...(c && { left: c.until - Date.now(), lines: c.lines[role], foe: !!c.orders[other(role)], draft: kept ? { order: kept.order, read: kept.read } : null, rev: kept?.rev ?? 0, by: kept?.by ?? null, seq: kept?.seq ?? 0 }) }; // draft は本人の分だけ。開き直した画面で、選んであった命令を元に戻す。rev は預かった回数、by は預けた画面の印、seq はその画面が付けた番号（どの変更まで預かったかを、画面が確かめる）
  }
  sendCouncil(closed = null) {
    if (this.battle && this.room.config.strategyTime) for (const role of ROLES) this.send(role, this.councilOf(role, closed));
  }

  // だれかが倒れていれば、観客席の係に伝える。推しと予想は、最初の1人が倒れた時刻までの答えで決まるので、配信を待たず、倒れうる処理（計算の1刻みと、人の狙い撃ち）のすぐ後に呼ぶ
  noteFall(b) {
    const { seat, config, matchNo: no, locked } = this.room;
    if (b.falls.length && seat && hasSeats(config)) this.crew.fallen(no, this.mayAsked(no) && locked !== no);
  }

  // しばらくだれも倒れない時、机に落とす物を観客に聞く（仕掛け）。だれも見ていない・答えない時は、何も起こさず、また後で聞く
  askDrop(b) {
    const v = this.vote;
    if (!this.tricks.drop || !this.room.seat || !this.sockets("spectator").length || this.picking || this.room.due || v.open || b.result || b.falling || v.made >= DROP.times) return;
    // 前の試合の点が残っている間（due）に聞くと、同じ置き場の予想の答えが消えるので、待つ
    if (this.tricks.fan && !b.falls.length && b.time < FIRST) return; // 始まってすぐは、推しへの声援を送る時間にする
    if (b.time - Math.max(b.quietFrom, v.at) < DROP.quiet || RULES.timeLimit - b.time < DROP.last) return;
    v.open = true;
    this.ctx.waitUntil(this.crew.vote(this.room.matchNo, ++v.asked, b.field.drops.map((d) => d.kind), () => { if (this.battle === b) b.emit("vote", 0, DROP.vote); }, (kind) => {
      v.open = false; v.at = b.time;
      if (kind && this.battle === b && this.sockets("spectator").length && b.drop(kind)) v.made++;
    }).then(() => { if (!this.crew.voted) v.open = false; }));
  }

  // AI に任せた作戦の決まりが動いたことを、出来事として観戦の画面に見せる。同じ決まりが続く時は、最初の1回だけ。
  // 送るのは、行動の名前だけ。同じ条件は後でまた動くので、条件と回り込む向きは、試合が終わるまで出さない
  showOrders(c, log) {
    if (this.room.config[c.side].kind !== "ai") return;
    for (const { rule } of log) {
      const r = c.plan.rules[rule];
      if (c.shown === rule || !SHOWN.has(r.do)) continue;
      c.shown = rule;
      this.battle.emit("order", 0, c.side, DO[r.do]);
    }
  }

  finish() {
    const r = this.room, b = this.battle, { result, team } = b;
    r.fresh = { no: r.matchNo, at: Date.now() + SEEN, wins: { ...r.wins } }; // 決着したばかりの試合と、その前の勝ち数（viewOf）
    if (result.winner) r.wins[result.winner] += 1;
    const sides = Object.fromEntries(SIDES.map((s) => [s, { used: team[s].used, ...team[s].stats, ...this.ordersOf(s) }]));
    // 答え合わせで見せる文。本人が見せると言うまで、ここから出さない。だれも書いていない作戦（空のまま、見本のまま）は、見せ合う物がないので入れない
    const written = (s) => r.wrote[s] === true || (r.plans[s].strategy && !SAMPLES.some((x) => x.text === r.plans[s].strategy));
    r.told = Object.fromEntries(SIDES.filter((s) => r.config[s].kind === "ai" && written(s)).map((s) => [s, r.plans[s].strategy]));
    // 決着の場面（最後の一発 2.4秒・もう一度 4.6秒・勝ち名乗り 3.8秒）が終わる頃に、一番の働きを発表する。観戦の画面は、試合より2秒遅い
    const { matchNo: no } = r, { winner } = result, best = b.best(), at = Date.now() + (result.reason !== "wipeout" ? 6500 : this.tricks.again ? 13500 : 9000), fans = this.tricks.fan && r.seat;
    // 付ける前にサーバーが入れ替わっても続けられるよう、due は保存しておく。この試合の推しを聞いていなければ、点は付けず（bet が無い）、次の推しを聞く時刻だけを決める。前の試合の点が残っていれば（観客席が止まっていた時）、それを先に付ける
    // 推しをまだ締め切れていなければ、締め切る時刻（lock）も持たせる。最初の1人が倒れてから BLIND 後。もう過ぎていれば、すぐ
    // 最初の1人が倒れた時刻（fell）と決着の時刻（over）は、いつも残す。見てから変えた答えを、点を付ける時に除くため（award）
    // 推しを聞いた返事がまだ無ければ（unsure）、聞いた試合と同じ物を残し、受付が始まっていたかを、後で確かめる（openSeats）
    const now = Date.now(), fell = this.crew.fell || now, open = r.locked !== no && { lock: Math.max(now, fell + BLIND) };
    this.stop({ phase: "over", rounds: 0, ...(fans && { due: { ...(r.due ?? (this.mayAsked(no) ? { no, best, winner, bet: this.crew.guessed === no, fell, over: now, ...(r.asked !== no && { unsure: true }), ...open } : { no })), at } }), last: { ...result, falls: b.falls, best, ...(b.rescued && { rescue: b.rescued }), sides } }); // rescue: ピンセットで戻った兵士。falls に同じ兵士が2回載ることがある
    if (fans) { this.crew.shut(); this.ctx.waitUntil(this.openSeats()); }
  }

  // 結果の画面で全員に見せる、その側の作戦のまとめと、試合で動いた決まり。人が動かした側には無い。
  // 相手に見せてよいのは、試合が終わった後だから（次の試合が始まると last ごと消える）。作戦文の原文は、answerFor() の時だけ出る。
  // downs は at と同じ並びで、その後に倒した人数。作戦の答え合わせの一部なので、その仕掛けがオフの時と、勝ち抜きの部屋では付けない
  ordersOf(side) {
    const c = this.commanders.find((v) => v.side === side), counted = this.tricks.answer && !SIDES.some((s) => isRival(this.room.config[s].rival));
    if (!c || this.room.config[side].kind === "human") return {};
    const lines = describe(c.plan).rules, orders = new Map(), after = countAfter(c.log.map(({ rule, at }) => ({ do: c.plan.rules[rule].do, at })), this.battle.falls, side);
    for (const [i, { rule, at }] of c.log.entries()) {
      if (!orders.has(rule)) orders.set(rule, { when: lines[rule].when, do: lines[rule].do, at: [], ...(counted && { downs: [] }) });
      orders.get(rule).at.push(at); orders.get(rule).downs?.push(after[i]);
    }
    return { summary: outline({ ...c.plan, rules: c.plan.rules.filter((_, i) => orders.has(i)) }), orders: [...orders.values()] }; // 動かなかった決まりは、同じ作戦で再戦する時に手の内になるので、まとめにも入れない
  }

  stop(change) {
    clearInterval(this.timer);
    this.timer = null; this.battle = null; this.commanders = []; this.council = null;
    Object.assign(this.room, change);
    // 観客席の続きが残っていれば、済むまで見回りを残す（途中でサーバーが入れ替わると、続きを始めるきっかけが無くなるため）
    const { storage } = this.ctx, r = this.room;
    (this.unsettled() ? storage.setAlarm(Math.max(Date.now(), r.due?.at ?? 0) + 3000) : storage.deleteAlarm()).catch(() => {}); // 消せなくても、試合のない部屋が1回起きるだけ
    // 保存できなくても、画面には止まったことを配る（保存は次の変更でやり直される）
    try { this.save(); } catch (e) { console.error("kijo_save_error", e?.name); }
    this.broadcast();
  }

  // 試合の途中でサーバーが入れ替わると、alarm が新しい側を起こす。load() が中断にした状態を、画面へ配る
  async alarm() {
    if (this.battle) return this.ctx.storage.setAlarm(Date.now() + WATCH);
    if (!this.room) return;
    this.broadcast(); this.ctx.waitUntil(this.openSeats());
    // 観客席が止まったままなら、ROUNDS 回でやめる。回数は保存する（起きるたびに、新しいサーバーかもしれない）。次に決着した時と、観戦の画面が開いた時に、数え直す
    const r = this.room; if (!this.unsettled()) return;
    r.rounds = (r.rounds ?? 0) + 1; this.save(); if (r.rounds < ROUNDS) await this.ctx.storage.setAlarm(Date.now() + WATCH); // いまの1回を数えてから、次を予約する
  }
  // 観客席に、前の試合の点か片付けが残っているか、結果の画面で次の推しをまだ聞いていない（観戦の画面が閉じていれば、開いた時に聞くので、見回らない）
  unsettled() {
    const r = this.room;
    return !!r.seat && !!(r.due || r.messy || this.crew.left.size || (r.phase === "over" && this.tricks.fan && hasSeats(r.config) && this.sockets("spectator").length && r.asked !== r.matchNo + 1));
  }

  /* ---------- 配信（WebSocket Hibernation API） ---------- */
  connect(role) {
    const [client, server] = Object.values(new WebSocketPair());
    const r = this.room, wait = role === "spectator" && r.fresh ? r.fresh.at - Date.now() : 0; // 公開までの残り（viewOf）
    this.ctx.acceptWebSocket(server, wait > 0 ? [role, `late-${r.fresh.no}`] : [role]);
    if (wait > 0) { clearTimeout(this.unveil); this.unveil = setTimeout(() => this.broadcast(), wait + 20); } // 何人開いても、公開の知らせは1回
    this.broadcast(); // 接続した本人には最新の状態、ほかの人には「入室した」ことが届く
    if (role === "spectator" && r.rounds) { r.rounds = 0; this.save(); if (!this.battle && this.unsettled()) this.ctx.storage.setAlarm(Date.now() + WATCH).catch(() => {}); } // やめていた見回りを、また始める
    if (role === "spectator") { this.warm(); this.ctx.waitUntil(this.openSeats()); } // 待たない。できていない声は、ブラウザの声で読む
    if (this.battle) { this.sent = {}; this.sendFrame(false); this.sendCouncil(); }
    // 準備完了の後に切れた人が戻ってきて、これで全員そろうことがある。接続の返事は待たせない
    else this.beginIfSet();
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": PROTOCOL } });
  }

  sockets(role) { return this.ctx.getWebSockets(role).filter((ws) => ws.readyState < 2); } // 2以上は閉じかけか、閉じた後
  presence() { return Object.fromEntries(SIDES.map((s) => [s, this.sockets(s).length > 0])); }
  watched() { return ROLES.some((role) => this.sockets(role).length > 0); }
  send(role, data, to = this.sockets(role)) {
    const text = typeof data === "string" ? data : JSON.stringify(data);
    for (const ws of to) try { ws.send(text); } catch { /* 切れた相手には送れない。close の通知で片付く */ }
  }
  broadcast() {
    for (const role of ROLES) for (const late of [false, true]) {
      const to = this.sockets(role).filter((ws) => this.cameLate(ws) === late);
      if (to.length) this.send(role, { type: "state", view: this.viewOf(role, late) }, to);
    }
  }
  cameLate(ws) { const { fresh } = this.room; return !!fresh && this.ctx.getTags(ws).includes(`late-${fresh.no}`); } // いちばん新しい決着の後に開いた、観戦の画面
  commit() { this.save(); this.broadcast(); }

  // 場面は1回だけ組み立てて配る。狙い撃ち・兵士の行き先・作戦の進み具合は、本人にだけ送る
  sendFrame(withEvents = true) {
    const b = this.battle, events = withEvents ? b.takeEvents() : [], whole = { type: "frame", ...b.snapshot(), events }, frame = JSON.stringify(whole);
    const secret = events.some(([name]) => name === "order"), players = secret ? JSON.stringify({ ...whole, events: events.filter(([name]) => name !== "order") }) : frame; // 作戦が動いたことは、対戦する人の端末には送らない
    for (const role of ROLES) this.send(role, role === "spectator" ? frame : players);
    if (withEvents) { const { seat, config, matchNo: no } = this.room; this.comment(events); if (seat && hasSeats(config)) this.crew.saw(no, events, b.units); }
    for (const side of SIDES) {
      if (!this.sockets(side).length) continue; // 送る相手がいない。つないだ時に、connect() がすぐ送る
      const mine = JSON.stringify({ type: "mine", aim: b.aimOf(side, this.room.config[side].kind === "human"), goals: b.goalsOf(side), log: (this.room.config[side].kind !== "human" && this.commanders.find((c) => c.side === side)?.log) || [] });
      if (this.sent[side] !== mine) { this.sent[side] = mine; this.send(side, mine); }
    }
  }

  // 実況。ここで何が起きても、試合は止めない
  comment(events) {
    try {
      const spoken = this.commentator.watch(this.battle, events);
      if (spoken) for (const role of ROLES) this.send(role, { type: "say", ...spoken });
    } catch (e) { console.error("kijo_comment_error", e?.name); }
  }

  // 実況の音声。画面から受け取るのは文の番号だけで、文はここで組み立てる
  voice(id) {
    const line = lineOf(id);
    if (!line) throw new HttpError(404, "no_line", "この文はありません");
    return this.say(line);
  }
  say(line) { return voiceResponse(this.env, { game: "kijo", room: this.room.id, line }); }

  // 実況の声の準備。初めて使う声は、最初の1回に10秒以上かかる。失敗しても例外にならない
  readyVoice() { return warmVoices(this.env, ["host"]); }

  // 初めての文は、声ができるまで1秒ほどかかり、撃ち合いに遅れる。観戦画面が開いた時に、まだ無い声を1つずつ作っておく。
  // 作った声は全部の部屋で使い回すので、2つ目の部屋からは文字数を使わない。1つでも作れなければ、そこでやめて次の機会を待つ
  async warm() {
    if (this.warming || !this.env.ELEVENLABS_API_KEY) return;
    this.warming = true;
    try {
      const lines = allLines(), mark = await markOf(lines), book = this.env.KIJO_ROOM.getByName(QUOTA_ID);
      if (await book.voicesMade(mark)) return; // 今日はもう、全部あると分かっている
      await this.readyVoice(); // 準備の途中で頼むと断られ、1つも作れずに終わるため
      for (const line of lines) { const res = await this.say(line); await res.body?.cancel(); if (!res.ok) { this.warming = false; return; } }
      await book.voicesMade(mark, true);
    } catch (e) { this.warming = false; console.warn("kijo_warm_error", e?.name); }
  }

  // 役割ごとに見せてよい物だけを入れる。作戦文と変換結果は本人だけ（全員が「見せる」を押した後の answer は別。last にある作戦のまとめは、終わった試合の物なので全員に見せる）
  // late: 決着の後に開いた観戦の画面（と、どの画面か分からない時）。会場の画面に決着が出る頃（fresh.at）までは、試合中と同じ中身だけを渡す。先に見えると、会場で結果を言える。
  // 試合を映していた画面には、決着の場面を作るため、すぐ渡す
  viewOf(role, late = true) {
    const r = this.room, here = this.presence(), hide = late && role === "spectator" && Date.now() < (r.fresh?.at ?? 0), over = r.phase === "over";
    const view = {
        role, phase: hide && over ? "playing" : r.phase, matchNo: r.matchNo, wins: hide ? r.fresh.wins : r.wins, last: hide ? null : r.last, notice: r.notice, aiReady: !!this.env.ANTHROPIC_API_KEY,
        countdown: this.battle || (hide && over) ? (this.startsAt ?? 0) - Date.now() : 0, timeLimit: RULES.timeLimit, strategyTime: !!r.config.strategyTime,
        tricks: this.tricks, answer: hide ? null : this.answerFor(role),
      // desk はいま映す戦場、next は次の試合の戦場（先に読み込んでおくため）、choice は選んだ物（「順番に」もある）
      desk: { now: r.phase === "lobby" ? deskFor(r.config.desk, r.matchNo + 1) : r.desk ?? "night", next: deskFor(r.config.desk, r.matchNo + 1), choice: r.config.desk ?? "turn" },
      sides: Object.fromEntries(SIDES.map((s) => [s, { name: r.config[s].name, kind: r.config[s].kind, rival: r.config[s].rival, here: here[s], ready: r.ready[s], preparing: this.preparing.has(s) }])),
    };
    if (role === "spectator") return { ...view, seat: this.tricks.fan || this.tricks.drop ? r.seat ?? null : null }; // 観客席の、会場の画面の鍵。対戦する人には渡さない
    const p = r.plans[role], own = p && p.strategy === r.config[role].strategy ? { ...describe(p.plan), summary: p.plan.summary, source: p.source, reason: p.reason ?? null, retry: !!p.retry && r.aiCalls < callLimit(this.env) } : null;
    return { ...view, mine: { strategy: r.config[role].strategy, plan: own, aiCallsLeft: Math.max(0, callLimit(this.env) - r.aiCalls) } };
  }

  // 試合中の操作。形と大きさを確かめてから計算へ渡し、うまくいかなかった時だけ理由を返す
  async webSocketMessage(ws, message) {
    if (!this.room || typeof message !== "string" || message.length > 300) return;
    const role = this.ctx.getTags(ws)[0];
      if (message === "sync") return void ws.send(JSON.stringify({ type: "state", view: this.viewOf(role, this.cameLate(ws)) }));
      if (!SIDES.includes(role) || !this.battle || Date.now() < this.startsAt || this.room.config[role].kind !== "human") return;
      if (this.room.config.strategyTime) { const told = readOrder(message); if (told) this.takeOrder(ws, role, told); return; } // 人も AI エージェントも同じ条件になるよう、手での操作は受け付けない
      if (this.tooFast(ws)) return;
    const cmd = readCommand(message);
    if (!cmd) return;
    const t = Math.round(this.battle.time * 1000) / 1000, out = this.battle.order(role, cmd); this.noteFall(this.battle); // t: 受けた時刻（場面の時刻と同じ丸め方）。結果が写るのは、これより後の場面
    try { ws.send(JSON.stringify({ type: "reply", order: cmd.type, t, ...out })); } catch { /* 切れた */ }
  }

  tooFast(ws) {
    const now = Date.now(), rate = this.rates.get(ws) ?? { from: now, count: 0 };
    if (now - rate.from >= 1000) { rate.from = now; rate.count = 0; }
    this.rates.set(ws, rate);
    return ++rate.count > MAX_COMMANDS;
  }

  async webSocketClose(ws) { await this.leave(ws); }
  async webSocketError(ws) { await this.leave(ws); }
  // 待っていた相手が準備完了を押さずに出ていった時は、残りの人だけで始められるかを見直す
  async leave(ws) {
    try { ws.close(1000); } catch { /* すでに閉じている */ }
    if (!this.room) return;
    // 観戦の画面が全部閉じたら、机に落とす物の投票をやめる。会場の画面に影が出ないのに、試合にだけ物が落ちるのを防ぐ
    if (this.battle && this.vote.open && !this.sockets("spectator").length) { Object.assign(this.vote, { open: false, at: this.battle.time }); this.crew.putAway(); }
    if (this.allSet()) await this.beginIfSet(); else this.broadcast();
  }
}

// 作戦タイムの命令 { type: "council", match, no, order, read, draft, base, by, seq }。match と no は、どの試合の、どの回への命令か（通信の遅れで、次の回や次の試合に入らないように）。draft: true は、選んだだけで、まだ出していない物。
// base は、その画面が最後に見た rev、by は画面ごとの印、seq はその画面で変えるたびに増える番号。選んだだけの物にも、出した物にも付く（takeOrder）
export function readOrder(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object" || raw.type !== "council" || !Number.isInteger(raw.no) || !isOrder(raw.order)) return null;
  const draft = raw.draft === true, marked = draft || typeof raw.by === "string";
  return {
    no: raw.no, order: raw.order, read: tidyRead(raw.read), ...(draft && { draft }), ...(Number.isInteger(raw.match) && { match: raw.match }),
    ...(marked && { base: Number.isInteger(raw.base) ? raw.base : 0, by: typeof raw.by === "string" ? raw.by.slice(0, 12) : "", seq: Number.isInteger(raw.seq) ? raw.seq : 0 }),
  };
}

const FIELDS = { move: ["id", "x", "z"], frag: ["x", "z"], smoke: ["x", "z"], wall: ["ax", "az", "bx", "bz"], repair: ["id"], aim: ["id"], fire: [], cancel: [] };
export function readCommand(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object" || !Object.hasOwn(FIELDS, raw.type)) return null;
  const cmd = { type: raw.type };
  for (const f of FIELDS[raw.type]) { if (!Number.isFinite(raw[f]) || Math.abs(raw[f]) > (f === "id" ? 1e6 : 10)) return null; cmd[f] = raw[f]; }
  return cmd;
}
