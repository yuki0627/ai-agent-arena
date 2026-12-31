// 読み上げの受付。全部のゲームと部屋で1つだけ動く Durable Object。
// 作った音声の使い回し、文字数の上限、同時に作る数を、ここでまとめて数える。
// 外から直接は届かない。ゲームの部屋が、自分で出した文だけを worker/voice/index.js から頼む。
import { DurableObject } from "cloudflare:workers";
import { DEFAULT_MODEL, VoiceError, recipe, synthesize } from "./elevenlabs.js";

const DAY_MS = 86_400_000;
const KEEP_MS = 30 * DAY_MS; // 使われなくなった音声を消すまで
const REST_MS = 60_000; // キーの間違いやクレジット切れの後、次に試すまで
const FAILS = 3; // ほかの失敗も、これだけ続いたら休む。障害の間に、1日の文字数を使い切らないため
const QUEUE_MS = 1500; // 同時に作れる数がいっぱいの時や、その声の準備が終わらない時に、待つ長さ
const READY_MS = 6 * 3_600_000; // 声を一度使ってから、準備ができているとみなす長さ
const WARM_TEXT = "はい。"; // 声の準備のために読ませる、いちばん短い文
export const LIMITS = { VOICE_LINE_LIMIT: 120, VOICE_ROOM_LIMIT: 10000, VOICE_DAILY_LIMIT: 40000, VOICE_TYPED_LIMIT: 8000, VOICE_CONCURRENCY: 3 };

const limitOf = (env, name) => { const n = Number.parseInt(env[name], 10); return Number.isInteger(n) && n >= 0 ? n : LIMITS[name]; };
const today = () => new Date().toISOString().slice(0, 10); // 世界標準時。日本時間の朝9時に変わる

// 名前やひとことに、<break> や [gunshot] のような指示や、/…/ の発音記号を書き込まれても、効かないようにする
export const clean = (text) => String(text).replace(/<[^>]*>|\[[^\]]*\]/g, " ").replace(/[<>[\]/\p{Cc}\s]+/gu, " ").trim();
const TONE = /^[a-z]{1,20}$/; // 演技の札は、英語1語だけ。長い札を付けると、同じ言葉を2回読むことがあった

async function keyOf(order) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(order)));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class VoiceDesk extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.jobs = new Map(); // いま作っている音声。同じ文を頼まれたら、できあがりを分け合う
    this.opening = new Map(); // 準備中の声 → 終わったら解ける約束
    this.warming = Promise.resolve();
    this.running = 0; this.waiting = [];
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS clips (key TEXT PRIMARY KEY, audio BLOB NOT NULL, used_at INTEGER NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS usage (day TEXT NOT NULL, room TEXT NOT NULL, chars INTEGER NOT NULL, PRIMARY KEY (day, room))");
    // 続けて失敗した回数と、休む期限。この受付が休止や再起動をしても忘れないように保存する
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS health (id INTEGER PRIMARY KEY, fails INTEGER NOT NULL, rest_until INTEGER NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ready (voice TEXT PRIMARY KEY, at INTEGER NOT NULL)");
    const saved = ctx.storage.sql.exec("SELECT fails, rest_until FROM health WHERE id = 1").toArray()[0];
    this.fails = saved?.fails ?? 0; this.restUntil = saved?.rest_until ?? 0;
  }
  remember(fails, restUntil = this.restUntil) {
    if (fails === this.fails && restUntil === this.restUntil) return;
    this.fails = fails; this.restUntil = restUntil;
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO health (id, fails, rest_until) VALUES (1, ?, ?)", fails, restUntil);
  }

  // 返り値は { audio } か { error }。どんな失敗でも例外にせず、ゲームを止めない
  async speak({ room, voice, text, tone, typed }) {
    const voiceId = this.idOf(voice);
    if (!voiceId) return { error: "unknown_voice" };
    const line = clean(text);
    if (!line) return { error: "empty" };
    const order = this.order(voiceId, line, TONE.test(tone) ? tone : ""), chars = [...order.body.text].length;
    if (chars > limitOf(this.env, "VOICE_LINE_LIMIT")) return { error: "too_long" }; // 札の文字にも料金がかかるので、札も数える
    const key = await keyOf(order);
    // ここから jobs に入れるまで await を挟まない。同時に頼まれても、作るのは1回だけになる
    const audio = this.find(key);
    if (audio) return { audio };
    if (!this.jobs.has(key)) {
      const job = this.make(key, order, room, chars, voiceId, typed).finally(() => this.jobs.delete(key));
      this.jobs.set(key, job);
      this.ctx.waitUntil(job); // 頼んだ画面が待ちきれずに離れても、作り終えて次に使う
    }
    return this.jobs.get(key);
  }

  idOf(voice) { return Object.hasOwn(this.env.VOICE_CAST ?? {}, voice) && this.env.VOICE_CAST[voice]; }
  order(voiceId, text, tone) { return recipe(this.env.ELEVENLABS_MODEL || DEFAULT_MODEL, voiceId, text, tone); }

  /* ---------- 声の準備 ---------- */
  // 初めて使う声は、最初の1回に10秒以上かかり、その間に同じ声をもう1つ頼むと断られる（409）。
  // 部屋ができた時に呼んでおき、試合の前に、使う声を1つずつ準備する。準備のできている声には何もしない
  warm(voices) {
    if ([...WARM_TEXT].length > limitOf(this.env, "VOICE_LINE_LIMIT")) return this.warming;
    this.warming = this.warming.then(async () => {
      for (const id of new Set(voices.map((v) => this.idOf(v)))) {
        if (!id || this.isReady(id) || this.opening.has(id)) continue;
        const order = this.order(id, WARM_TEXT);
        await this.make(await keyOf(order), order, "warm", [...WARM_TEXT].length, id);
      }
    });
    return this.warming;
  }
  slot(voiceId) { return `${this.env.ELEVENLABS_MODEL || DEFAULT_MODEL}:${voiceId}`; }
  isReady(voiceId) { return this.ctx.storage.sql.exec("SELECT at FROM ready WHERE voice = ? AND at > ?", this.slot(voiceId), Date.now() - READY_MS).toArray().length > 0; }
  // 準備のできていない声は、最初の1回が終わるまで、ほかの文を待たせる
  async claim(voiceId) {
    for (const until = Date.now() + QUEUE_MS; this.opening.has(voiceId);) {
      let timer;
      const late = new Promise((_, ng) => { timer = setTimeout(() => ng(new VoiceError("busy")), Math.max(0, until - Date.now())); });
      try { await Promise.race([this.opening.get(voiceId), late]); } finally { clearTimeout(timer); }
    }
    if (this.isReady(voiceId)) return () => {};
    let open; this.opening.set(voiceId, new Promise((ok) => { open = ok; }));
    return () => { this.opening.delete(voiceId); open(); };
  }

  async make(key, order, room, chars, voiceId, typed) {
    let release = () => {};
    try {
      if (!this.env.ELEVENLABS_API_KEY) throw new VoiceError("off");
      release = await this.claim(voiceId);
      await this.enter();
      try {
        if (Date.now() < this.restUntil) throw new VoiceError("resting");
        this.spend(room, chars, typed);
        const audio = await this.call(order);
        this.keep(key, audio);
        this.ctx.storage.sql.exec("INSERT OR REPLACE INTO ready (voice, at) VALUES (?, ?)", this.slot(voiceId), Date.now());
        await this.tidyLater(); // 作っている間に片付けが動いて、予約がなくなっていることがある
        return { audio };
      } finally { this.leave(); }
    } catch (e) {
      const code = e instanceof VoiceError ? e.code : "internal";
      console.warn("voice_fallback", code);
      return { error: code };
    } finally { release(); }
  }

  async call(order) {
    try {
      await this.tidyLater();
      const audio = await synthesize(this.env.ELEVENLABS_API_KEY, order);
      this.remember(0);
      return audio;
    } catch (e) {
      if (e.rest || this.fails + 1 >= FAILS) this.remember(0, Date.now() + REST_MS); else this.remember(this.fails + 1);
      throw e;
    }
  }

  /* ---------- 同時に作る数 ---------- */
  async enter() {
    if (this.running < limitOf(this.env, "VOICE_CONCURRENCY")) { this.running += 1; return; }
    await new Promise((ok, ng) => {
      const wait = { ok, timer: setTimeout(() => { this.waiting.splice(this.waiting.indexOf(wait), 1); ng(new VoiceError("busy")); }, QUEUE_MS) };
      this.waiting.push(wait);
    });
  }
  // 待っている人がいれば、席を空けずにそのまま渡す
  leave() {
    const next = this.waiting.shift();
    if (next) { clearTimeout(next.timer); next.ok(); } else this.running -= 1;
  }

  /* ---------- 文字数 ---------- */
  // 作る前に数える。途中で落ちても数え漏れない。失敗しても戻さない（費用の安全弁なので、多めに数える側に倒す）
  // 人が書いた文は、全部の部屋の合計を "typed" の名前でも数える。ほかの文の分まで使い切られないようにする
  spend(room, chars, typed) {
    const sql = this.ctx.storage.sql, day = today(), used = (name) => sql.exec("SELECT chars FROM usage WHERE day = ? AND room = ?", day, name).toArray()[0]?.chars ?? 0;
    if (used("") + chars > limitOf(this.env, "VOICE_DAILY_LIMIT")) throw new VoiceError("daily_limit");
    if (used(room) + chars > limitOf(this.env, "VOICE_ROOM_LIMIT")) throw new VoiceError("room_limit");
    if (typed && used("typed") + chars > limitOf(this.env, "VOICE_TYPED_LIMIT")) throw new VoiceError("typed_limit");
    for (const name of ["", room, ...(typed ? ["typed"] : [])]) sql.exec("INSERT INTO usage (day, room, chars) VALUES (?, ?, ?) ON CONFLICT (day, room) DO UPDATE SET chars = chars + excluded.chars", day, name, chars);
  }

  /* ---------- 使い回し ---------- */
  find(key) {
    const sql = this.ctx.storage.sql, row = sql.exec("SELECT audio FROM clips WHERE key = ?", key).toArray()[0];
    if (!row) return null;
    sql.exec("UPDATE clips SET used_at = ? WHERE key = ?", Date.now(), key);
    return new Uint8Array(row.audio);
  }
  keep(key, audio) { this.ctx.storage.sql.exec("INSERT OR REPLACE INTO clips (key, audio, used_at) VALUES (?, ?, ?)", key, audio, Date.now()); }
  async tidyLater() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }
  // 1日1回の片付け。残りがなくなれば、次の予約もしない
  async alarm() {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM clips WHERE used_at < ?", Date.now() - KEEP_MS);
    sql.exec("DELETE FROM usage WHERE day < ?", today());
    sql.exec("DELETE FROM ready WHERE at < ?", Date.now() - READY_MS);
    if (sql.exec("SELECT 1 AS any FROM clips UNION ALL SELECT 1 FROM usage LIMIT 1").toArray().length) await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }
}
