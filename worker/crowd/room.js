// 観客席。スマホで参加する人の名前・答え・点を預かる Durable Object。1つの対戦の部屋に、1つの観客席が付く。
// ゲームの部屋とは別に動くので、ここが混んだり止まったりしても、試合は続く。
// 観客席に、鍵はない（URL を知っていれば入れる）。だから、対戦する人に不利な情報は、最初から渡さないこと。
import { DurableObject } from "cloudflare:workers";
import { LIMITS, cut, padOf, pollOf } from "./form.js";

export const KEEP_MS = 24 * 3_600_000; // 最後に使ってから、名前ごと消すまで
const TOUCH_MS = 3_600_000;
const BATCH_MS = 150; // みんなが続けて答えた時に、まとめて送る間隔
const CHEER_MS = 250; // 声援を、まとめて会場の画面へ送る間隔
const CHEERS = { most: 100, perSecond: 10 }; // 1人の声援として数える数。超えた分は捨てる。画面は長くて10秒ぶんをまとめて送る（site/crowd.js の bundleMs）
const MESSAGES = { most: 20, perSecond: 2 }; // 1つの接続から受け取る通信の数。超えたら切る（無料枠を1台に使い切られないため）
const AIM_MS = 10_000; // 応援先を替え続けた時に、保存する間隔
const RESERVED = 40; // 出場者のために空けておく席
const HELLO_MS = 15_000;
export const PICKS = 200; // 1つの質問で、1人が選べる回数（選び直しもふくむ）。どの時刻の答えにも正確に戻せるよう（rewind）、受け付けた答えは1つも捨てず、代わりに、ここで受け付けを止める
const SEALS = 8; // 届く前に締め切った質問を、覚えておく数
const ALSO = 16; // 1人について覚えておく、同じブラウザの別の番号の数（sync）
export const CLOSED = { key: 4401, gone: 4404, late: 4408, busy: 4413, full: 4429 };
const KEY = /^[\w-]{22}$/;

const hangUp = (ws, code) => { try { ws.close(code); } catch { /* すでに閉じている */ } };
const noteOf = (ws) => ws.deserializeAttachment() ?? {};
const earlier = (x, y) => (x == null ? y ?? null : y == null ? x : Math.min(x, y)); // 早い方の時刻。null は、決まりなし
const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export class CrowdRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.meta = null; this.people = new Map(); this.polls = new Map(); // people: 番号 → 人。polls: 名前 → { …, picks: Map(番号 → 答え), log: Map(番号 → [[選んだ時刻, 答え], …]) }
    this.taps = new Map(); this.cheers = new Map(); this.sending = 0; this.cheering = 0; this.aiming = 0; this.moved = new Set(); // moved: 応援先を替えて、まだ保存していない人
    this.load();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /* ---------- 保存 ---------- */
  load() {
    const { sql } = this.ctx.storage;
    if (!sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length) return; // でたらめな URL で開かれても、何も書かない
    this.meta = JSON.parse(sql.exec("SELECT data FROM meta WHERE id = 1").toArray()[0].data);
    this.people = new Map(sql.exec("SELECT id, key, data FROM person ORDER BY id").toArray().map((x) => [x.id, { id: x.id, key: x.key, ...JSON.parse(x.data) }]));
    this.polls = new Map(sql.exec("SELECT id, data FROM poll").toArray().map((x) => [x.id, { ...JSON.parse(x.data), picks: new Map(), log: new Map() }]));
    // log は後から足したので、前からある観客席には、ここで足す。時刻の分からない答えは、いちばん前からあったものとみなす
    if (!sql.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pick'").toArray()[0].sql.includes("log")) sql.exec("ALTER TABLE pick ADD COLUMN log TEXT");
    for (const x of sql.exec("SELECT poll, person, answer, log FROM pick").toArray()) { const poll = this.polls.get(x.poll); poll?.picks.set(x.person, x.answer); poll?.log.set(x.person, x.log ? JSON.parse(x.log) : [[0, x.answer]]); }
  }
  saveMeta() { this.ctx.storage.sql.exec("INSERT OR REPLACE INTO meta (id, data) VALUES (1, ?)", JSON.stringify(this.meta)); }
  savePerson({ id, key, ...data }) { this.ctx.storage.sql.exec("INSERT OR REPLACE INTO person (id, key, data) VALUES (?, ?, ?)", id, key, JSON.stringify(data)); }
  savePoll({ picks, log, ...data }) { this.ctx.storage.sql.exec("INSERT OR REPLACE INTO poll (id, data) VALUES (?, ?)", data.id, JSON.stringify(data)); }
  // その人の答えを、log の最後の物にする。log が空なら、答えを消す
  setPick(poll, person, log) {
    const { sql } = this.ctx.storage;
    if (!log.length) { poll.picks.delete(person); poll.log.delete(person); sql.exec("DELETE FROM pick WHERE poll = ? AND person = ?", poll.id, person); return; }
    const [, answer] = log.at(-1); poll.picks.set(person, answer); poll.log.set(person, log);
    sql.exec("INSERT OR REPLACE INTO pick (poll, person, answer, log) VALUES (?, ?, ?, ?)", poll.id, person, answer, JSON.stringify(log));
  }
  dropPoll(id) {
    // 声援が、この質問で選んだ相手から始まっているなら、質問が消えても相手は残す。伏せたままの答えは残さない
    const poll = this.polls.get(id); if (poll && this.meta.cheer?.start === id && !this.meta.began && this.isOpen(poll)) { this.meta.began = Object.fromEntries(poll.picks); this.saveMeta(); }
    if (this.meta.cheer?.of === id) this.dropCheers(); // 同じ名前で聞き直した時に、前の答えへの声援を混ぜない
    this.polls.delete(id); this.ctx.storage.sql.exec("DELETE FROM pick WHERE poll = ?", id); this.ctx.storage.sql.exec("DELETE FROM poll WHERE id = ?", id);
  }

  // 使っている間は、消す時刻を先へ延ばす。書き込みを減らすため、1時間おきにだけ直す
  async touch() {
    const at = Date.now(); if (this.meta.usedAt && at - this.meta.usedAt < TOUCH_MS) return;
    this.meta.usedAt = at; this.saveMeta(); await this.ctx.storage.setAlarm(at + KEEP_MS + TOUCH_MS);
  }
  async alarm() {
    if (!this.meta) return;
    if (Date.now() < this.meta.usedAt + KEEP_MS) return this.ctx.storage.setAlarm(this.meta.usedAt + KEEP_MS + TOUCH_MS);
    await this.ctx.storage.deleteAll();
    this.meta = null; this.people.clear(); this.polls.clear();
    for (const ws of this.ctx.getWebSockets()) hangUp(ws, CLOSED.gone);
  }

  /* ---------- ゲームの部屋から呼ぶ（外からは届かない。index.js の crowdOf を通す） ---------- */
  // 返り値の screen は、会場の画面の鍵。全員の名前と声援が届くので、観戦（司会）の画面だけに渡す。何度呼んでも同じ鍵を返す
  // title は、スマホの上に出すゲームの名前。join: false なら、admit で渡した鍵を持つ人だけが入れる
  async setup({ title = "", join = true } = {}) {
    if (!this.meta) {
      const { sql } = this.ctx.storage;
      sql.exec("CREATE TABLE IF NOT EXISTS person (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, data TEXT NOT NULL)");
      sql.exec("CREATE TABLE IF NOT EXISTS poll (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
      sql.exec("CREATE TABLE IF NOT EXISTS pick (poll TEXT NOT NULL, person INTEGER NOT NULL, answer TEXT NOT NULL, log TEXT, PRIMARY KEY (poll, person))");
      sql.exec("CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
      this.meta = { title: "", join: true, cheer: null, usedAt: 0, screen: newKey() };
    }
    Object.assign(this.meta, { title: cut(title, LIMITS.title), join: join !== false }); this.saveMeta(); await this.touch();
    if (!this.meta.join) for (const ws of this.sockets("phone")) if (!this.people.get(noteOf(ws).person)?.who) hangUp(ws, CLOSED.key); // 前に入っていた観客は、ここで出る
    this.changed(true); return { ...(await this.status()), screen: this.meta.screen };
  }
  async status() { return this.meta && { here: this.here().size, total: this.people.size }; }

  // ゲームにもう名前のある人（大会の出場者など）を入れる。鍵を返すので、その人の画面だけに渡す。同じ who なら、同じ人の鍵を返す
  async admit({ who, name }) {
    if (!this.meta) return null;
    let p = [...this.people.values()].find((x) => x.who === String(who));
    if (!p) { if (this.people.size >= LIMITS.people) return null; p = this.add(newKey(), name, { who: String(who) }); } else if (name && p.asked !== cut(name, LIMITS.name)) this.rename(p, name);
    this.changed(); return { id: p.id, key: p.key };
  }

  // 観客に聞く。返り値の here（いま見ていて、答えられる人数）が 0 なら、待たずに進めてよい
  //   ms: 答えられる長さ。省くと、close を呼ぶまで
  //   points: true なら、show で正解した人に1点
  //   secret: false なら、答えの割れ方と、だれが何を選んだかを、受付中から見せる
  //   stay: true なら、試合の間ずっと残す（推しを選ぶ、勝つ方を予想する）。stay でない物が出ている間は隠れ、片付くと戻る
  //   except: 答えられない人（admit に渡した who か、端末の番号〔site/crowd.js の deviceSeat〕）。only: この人たちだけが答えられる（同じく who）。両方に入っている人は答えられない
  //   before: この時刻から後に、初めて入ったか、番号を残せるようになった観客は、点の付く質問に答えられない。端末の番号をまだ残せていない手元の画面がある時に使う（同じブラウザの観客席が、別の番号で入ったかもしれないため。site/crowd.js の deviceSeat）
  //   mark: 質問の中身を表す文。同じ id で聞き直す時に付け、close と show にも渡すと、聞き直しが届かずに残っていた前の質問の票を数えない
  async ask(what) {
    if (!this.meta) return null;
    const poll = pollOf(what), sent = what.sent ?? Date.now(); // sent: ゲームの部屋が送った時刻（index.js が付ける）
    if (poll.by !== null && Date.now() >= poll.by) return null; // 遅れて届いた、期限の過ぎた質問。いま出している物と、その答えには触らない
    if (this.outdated(poll, sent)) return null; // 遅れて届いた、締め切りや次の質問より前に送られた質問。これも触らない
    const { barred } = this.meta; if (barred?.id === poll.id) { poll.except = [...new Set([...poll.except, ...barred.who])]; poll.before = earlier(poll.before, barred.before); delete this.meta.barred; this.saveMeta(); } // この質問より先に届いていた exclude
    for (const x of [...this.polls.values()]) if (x.slot === poll.slot || x.id === poll.id) this.dropPoll(x.id); // 前に聞いた物と入れ替える
    // by は、遅くとも締め切る時刻（index.js が付ける）。ask は、聞くたびに変わる印。同じ名前で聞き直したことを、画面が見分ける（viewOf）
    Object.assign(poll, { state: "open", on: true, until: poll.ms ? Math.min(Date.now() + poll.ms, poll.by ?? Infinity) : null, answer: null, ask: newKey(), sent });
    this.polls.set(poll.id, { ...poll, picks: new Map(), log: new Map() }); this.savePoll(poll);
    await this.touch(); this.changed(true); const here = this.here();
    return { here: [...this.people.values()].filter((p) => here.has(p.id) && this.canPick(poll, p)).length, total: this.people.size };
  }
  // この質問より後に送られた、締め切り（同じ id）か、別の質問（同じ id か、同じ場所に出す物）が、もう届いているか。締め切った後に聞き直した物は、締め切りより後に送られているので通る
  outdated({ id, slot }, sent) {
    for (const x of this.polls.values()) if (((x.id === id || x.slot === slot) && x.sent > sent) || (x.id === id && x.sealed > sent)) return true;
    return !!this.meta.sealed?.some(([x, at]) => x === id && at > sent);
  }
  // apart: 端末の番号を残せないブラウザの人（hello）。同じブラウザで出場者の手元の画面を開いていても、番号が違うので except では外せない。だから、点の付く質問には答えられない。点の付かない質問と声援は、ふつうに使える
  // before より後に入った人と、番号を残せるようになった人も同じ（ask・sync）。admit で入れた人は、番号に頼らず見分けられるので、どちらも関係ない
  doubtful(poll, p) { return poll.points && !p.who && (!!p.apart || (poll.before != null && (p.at ?? 0) >= poll.before)); } // at がないのは、前の版で入った人
  canPick(poll, p) { return !this.doubtful(poll, p) && ![p.who, p.key, ...(p.also ?? [])].some((x) => poll.except.includes(x)) && (!poll.only || poll.only.includes(p.who)); }

  // 端末が言う、番号の様子。つないだ時（hello）と、変わった時（device）に届く。変わったら true
  //   also: 同じブラウザに残っていた、別の番号。保存を止められた間に開いた手元の画面が、別の番号を作るとできる。except にどれか1つでもあれば外す。一度聞いた物は忘れない
  //   apart: いま、番号を残せていない。取れたら、また点の付く質問に答えられる。ただし at を今にする。番号がそろう前に開いた手元は、この人の番号をまだ知らないかもしれないので、
  //   その手元が番号を言い直すまで（before が外れるまで）は答えられない。言い直すと、この人の番号は except に入る
  // 正解を出す前なら、もう答えられなくなった質問の答えは取り消す
  sync(p, { also, apart }) {
    if (p.who) return false;
    const more = Array.isArray(also) ? also.filter((x) => typeof x === "string" && KEY.test(x) && x !== p.key && !p.also?.includes(x)) : [];
    if (!more.length && (apart === true) === !!p.apart) return false;
    if (more.length) p.also = [...new Set([...(p.also ?? []), ...more])].slice(-ALSO);
    if (apart === true) p.apart = true; else if (p.apart) { delete p.apart; p.at = Date.now(); }
    this.savePerson(p);
    for (const poll of this.polls.values()) if (poll.state !== "shown" && poll.picks.has(p.id) && !this.canPick(poll, p)) this.setPick(poll, p.id, []);
    return true;
  }

  // 聞いている途中で、答えられない人を足す（who と before は、ask の except と before と同じ）。もう答えていたら、正解を出す前なら取り消す。
  // 質問がまだ届いていなければ覚えておき、届いた時に使う。何度呼んでも同じ
  async exclude(id, who, { before = null } = {}) {
    if (!this.meta) return null;
    const poll = this.polls.get(id), add = who.map(String);
    if (!poll) { const was = this.meta.barred?.id === id ? this.meta.barred : { who: [] }; this.meta.barred = { id, who: [...new Set([...was.who, ...add])], before: earlier(was.before, before) }; this.saveMeta(); return this.status(); }
    this.bar(poll, add, before); this.changed(true); return this.status();
  }
  bar(poll, who, before) {
    poll.except = [...new Set([...poll.except, ...who])]; poll.before = earlier(poll.before, before); this.savePoll(poll);
    if (poll.state !== "shown") for (const n of [...poll.picks.keys()]) { const p = this.people.get(n); if (p && !this.canPick(poll, p)) this.setPick(poll, n, []); }
  }

  // 締め切って、結果を返す。flip: true なら、会場とスマホに、みんなの答えを一斉に見せる（正解はまだ出さない）
  // at: 締め切りの時刻。合図が遅れて届いても、この時刻より後に選んだ答えは数えず、その前の答えに戻す。省くと、届いた時
  // sent: この合図を送った時刻（index.js が付ける）。これより前に送られた ask は、後から届いても受け付けない。質問がまだ届いていなくても覚えておく
  // mark: ask に付けた物。違えば、聞き直しが届かず、前の質問が残っている。その票は数えずに片付け、0人の結果を返す
  // 返り値: total、counts = { 答え: 人数 }、top = いちばん多い答え（同数なら全部。だれも答えていなければ空）、people = [{ id, who, name, pick }]
  async close(id, { flip = false, at = null, sent = null, mark = null } = {}) {
    const poll = this.polls.get(id);
    if (!poll) { if (this.meta && sent !== null) { this.meta.sealed = [...(this.meta.sealed ?? []).filter(([x]) => x !== id), [id, sent]].slice(-SEALS); this.saveMeta(); } return null; }
    if (sent !== null) poll.sealed = Math.max(poll.sealed ?? 0, sent);
    if (this.stale(poll, mark)) return this.discard(poll);
    if (poll.state === "open") { if (at !== null) this.rewind(poll, at); poll.state = "closed"; }
    if (flip && poll.state === "closed") poll.state = "flipped";
    this.savePoll(poll); this.changed(true); return this.tally(poll);
  }
  stale(poll, mark) { return mark !== null && poll.mark !== mark; }
  // 中身の違う、前の質問を、票ごと片付ける。届かなかった聞き直しが後から届いても、もう始めない（outdated）。何度呼んでも同じ
  discard(poll) {
    for (const n of [...poll.picks.keys()]) this.setPick(poll, n, []);
    Object.assign(poll, { state: "closed", on: false, sealed: Math.max(poll.sealed ?? 0, Date.now()) }); this.savePoll(poll); this.changed(true); return this.tally(poll);
  }
  // みんなの答えを、at の時点に戻す
  rewind(poll, at) {
    for (const [person, log] of [...poll.log]) { const kept = log.filter(([when]) => when <= at); if (kept.length < log.length) this.setPick(poll, person, kept); }
  }

  // 正解を見せる。answer は、正しかった答え（なければ null）。points の時は、当たった人に1点入れる。2度呼んでも、点は1回だけ
  // vote: true なら、答え合わせではなく「投票で決まった物」として見せる。当たり・はずれと言わず、点も、続けて当てた数も動かさない
  // at: 締め切りの時刻。close が1度も届いていなければ、ここで、その時刻の答えに戻してから確定する（もう締め切っていれば、何もしない）
  // except と before: exclude が届いていないかもしれない人。点を入れる前に、答えを取り消す
  // mark: close と同じ。前の質問が残っていたら、正解は見せずに片付ける
  async show(id, answer = null, { vote = false, at = null, except = [], before = null, mark = null } = {}) {
    const poll = this.polls.get(id); if (!poll) return null;
    if (this.stale(poll, mark)) return this.discard(poll);
    if (poll.state !== "shown") {
      if (at !== null && poll.state === "open") this.rewind(poll, at);
      if (except.length || before !== null) this.bar(poll, except.map(String), before);
      Object.assign(poll, { state: "shown", answer, ...(vote && { vote: true }) }); this.savePoll(poll);
      if (poll.points && !vote && answer !== null) for (const [n, pick] of poll.picks) {
        const p = this.people.get(n); if (!p) continue;
        if (pick === answer) { p.score += 1; p.streak += 1; p.best = Math.max(p.best, p.streak); } else p.streak = 0;
        this.savePerson(p);
      }
      this.changed(true);
    }
    return this.tally(poll);
  }
  // 出している物を片付ける。id を省くと、声援のボタンも含めて全部。答えは次に聞くまで残るので、tell や cheer の of に使える
  async clear(id = null) {
    if (!this.meta) return null;
    for (const poll of this.polls.values()) if (poll.on && (id === null || poll.id === id)) { poll.on = false; this.savePoll(poll); }
    if (id === null && this.meta.cheer) { Object.assign(this.meta, { cheer: null, began: null }); this.dropCheers(); this.saveMeta(); }
    this.changed(true); return this.status();
  }

  // 声援のボタンを出す。null で片付ける。options は応援する相手、words は送れる言葉。of に ask の id を書くと、その時に選んだ相手だけを応援できる。except は送れない人（admit に渡した who）
  // start に ask の id を書くと、その時に選んだ相手から始まり、後で替えられる。carry: false なら、前の声援の相手を次へ持ち越さない（start を書いた時も同じ）
  async cheer(pad) {
    if (!this.meta) return null;
    const { except = [], ...shown } = padOf(pad) ?? {}; // 送れない人は、画面へ送る cheer とは別に持つ
    if (pad && this.meta.cheer?.id !== shown.id) Object.assign(this.meta, { turn: this.turn + 1, began: null }); // 応援先の世代。同じ id で出し直した時（相手が減った時など）は続きとみなす。片付けた後は、同じ id でも新しく数える
    const now = this.meta.cheer, same = pad && now?.id === shown.id && now.of === shown.of && now.start === shown.start && now.words.join("\n") === shown.words.join("\n");
    if (shown.start !== now?.start) this.meta.began = null;
    this.meta.cheer = pad ? shown : null; this.meta.mute = except;
    if (!same || !this.canCheer()) this.dropCheers(); // 相手が減って出し直した時などは続きなので、まだ送っていない声援も届ける。いなくなった相手と、送れなくなった人の分だけを捨てる。最後に応援した相手がいなくなった人の分も捨てる（残すと、会場で応援先が前の相手に戻る）
    else {
      const there = (option) => shown.options.some((o) => o.id === option);
      for (const [key, x] of this.cheers) { const p = this.people.get(x.id); if (!p || !there(x.option) || !there(this.aimOf(p)) || except.includes(p.who)) this.cheers.delete(key); }
    }
    this.saveMeta(); await this.touch(); this.changed(true); return this.status();
  }

  // まだ送っていない声援を捨てる。次の応援先に混ざらないようにするため
  dropCheers() { clearTimeout(this.cheering); this.cheering = 0; this.cheers.clear(); }

  get turn() { return this.meta.turn ?? 0; } // 前のバージョンで保存した部屋には無い
  // その人が、いまの声援でだれを応援しているか。最後に声援を送った相手。まだ送っていなければ、start の時に選んだ相手。
  // もう options にいない相手（倒れた選手など）も、そのまま返す。会場で名前をどう動かすかは、ゲームが決める
  aimOf(p) {
    const { of, start } = this.meta.cheer, picked = (id) => (id && this.polls.get(id)?.picks.get(p.id)) || null;
    if (of) return picked(of);
    return p.aim?.turn === this.turn ? p.aim.to : this.meta.began ? this.meta.began[p.id] ?? null : picked(start);
  }
  // 会場の画面を開き直しても戻らないよう、応援先を覚える。その声援での1人目はすぐ、替えた分は少し後にまとめて書く（替え続けても、1人につき AIM_MS に1回。その間にサーバーが作り直されると、替える前に戻る）
  aim(p, to) {
    const first = p.aim?.turn !== this.turn; if (!first && p.aim.to === to) return;
    p.aim = { turn: this.turn, to }; if (first) return this.savePerson(p);
    this.moved.add(p.id); this.aiming ||= setTimeout(() => { this.aiming = 0; for (const id of this.moved) if (this.people.has(id)) this.savePerson(this.people.get(id)); this.moved.clear(); }, AIM_MS);
  }

  // スマホに短い知らせを出す。poll と pick を書くと、その答えを選んだ人だけに出す。buzz: true なら振動もする
  async tell(text, { poll = null, pick = null, buzz = false } = {}) {
    if (!this.meta) return null;
    const picks = poll && this.polls.get(poll)?.picks, message = JSON.stringify({ type: "tell", text: cut(text, LIMITS.text), buzz: !!buzz });
    for (const ws of this.sockets("phone")) if (!poll || (pick !== null && picks?.get(noteOf(ws).person) === pick)) this.send(ws, message);
    return this.status();
  }

  // 点の多い順。同点は、続けて当てた数の多い順。0点の人は入れない
  async best(n = 3) { return [...this.people.values()].filter((p) => p.score > 0).sort((a, b) => b.score - a.score || b.best - a.best || a.id - b.id).slice(0, n).map(({ id, who, name, score, best }) => ({ id, who, name, score, best })); }
  // 点と、前の試合の答えを消す。名前は残す
  async reset() {
    if (!this.meta) return null;
    for (const p of this.people.values()) { Object.assign(p, { score: 0, streak: 0, best: 0 }); this.savePerson(p); }
    Object.assign(this.meta, { cheer: null, began: null }); for (const id of [...this.polls.keys()]) this.dropPoll(id);
    this.dropCheers(); this.saveMeta(); this.changed(true); return this.status();
  }

  tally(poll) {
    const counts = Object.fromEntries(poll.options.map((x) => [x.id, 0])); for (const x of poll.picks.values()) counts[x] += 1;
    const most = Math.max(...Object.values(counts));
    return { total: poll.picks.size, counts, top: most ? Object.keys(counts).filter((k) => counts[k] === most) : [], people: [...poll.picks].map(([n, pick]) => ({ id: n, who: this.people.get(n)?.who, name: this.people.get(n)?.name, pick })) };
  }

  /* ---------- 参加する人 ---------- */
  add(key, name, more = {}) {
    const id = Math.max(0, ...this.people.keys()) + 1, p = { id, key, name: "", asked: "", score: 0, streak: 0, best: 0, at: Date.now(), ...more }; // at: 初めて入った時刻か、番号を残せるようになった時刻（doubtful・sync）
    this.people.set(id, p); this.rename(p, name); return p;
  }
  // 同じ名前の人がいたら、後ろに番号を付ける
  rename(p, wanted) {
    const base = cut(wanted, LIMITS.name) || `ゲスト${p.id}`, used = new Set([...this.people.values()].filter((x) => x !== p).map((x) => x.name));
    let name = base; for (let n = 2; used.has(name); n++) name = `${[...base].slice(0, LIMITS.name - String(n).length).join("")}${n}`;
    p.asked = cut(wanted, LIMITS.name); p.name = name; this.savePerson(p);
  }
  // 席がいっぱいなら、もう見ていなくて、点も答えもない観客の席を空ける。RESERVED の分は、出場者（admit）のために残す
  makeSeat() {
    if (this.people.size < LIMITS.people - RESERVED) return true;
    const here = this.here(), gone = [...this.people.values()].find((p) => !p.who && !p.score && !here.has(p.id) && !this.meta.began?.[p.id] && ![...this.polls.values()].some((x) => x.picks.has(p.id)));
    if (gone) { this.people.delete(gone.id); this.ctx.storage.sql.exec("DELETE FROM person WHERE id = ?", gone.id); }
    return !!gone;
  }
  here() { return new Set(this.sockets("phone").map((ws) => noteOf(ws).person)); }

  /* ---------- 画面との通信 ---------- */
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair()), now = Date.now(), all = this.ctx.getWebSockets().filter((ws) => ws.readyState < 2);
    for (const ws of all) { const x = noteOf(ws); if (!x.role && now - x.since > HELLO_MS) hangUp(ws, CLOSED.late); }
    // 断る時も、つないでから理由の番号で切る。404 などで断ると理由が画面に届かず、つなぎ直しが続く。acceptWebSocket の直後に切っても番号が届かないので、ここだけ accept を使う
    const no = !this.meta ? CLOSED.gone : all.filter((ws) => ws.readyState < 2).length >= LIMITS.sockets ? CLOSED.full : 0;
    if (no) { server.accept(); hangUp(server, no); } else { this.ctx.acceptWebSocket(server); server.serializeAttachment({ since: now, line: newKey() }); }
    return new Response(null, { status: 101, webSocket: client });
  }

  // 続けて使える数を most まで貯め、1秒に perSecond ずつ戻す。使えた数を返す
  allow(key, { most, perSecond }, n = 1) {
    const now = Date.now(), x = this.taps.get(key) ?? { left: most, at: now };
    x.left = Math.min(most, x.left + ((now - x.at) / 1000) * perSecond); x.at = now; this.taps.set(key, x);
    const ok = Math.min(n, Math.floor(x.left)); x.left -= ok; return ok;
  }

  async webSocketMessage(ws, text) {
    if (!this.meta) return hangUp(ws, CLOSED.gone);
    const { role, person, line } = noteOf(ws);
    if (!this.allow(line, MESSAGES)) return hangUp(ws, CLOSED.busy);
    let m = null; try { if (typeof text === "string" && text.length <= LIMITS.message) m = JSON.parse(text); } catch { /* 読めないものは捨てる */ }
    if (!m || typeof m !== "object") return;
    if (!role) return this.hello(ws, m, line);
    if (role !== "phone") return;
    const p = this.people.get(person); if (!p || (!p.who && !this.meta.join)) return hangUp(ws, CLOSED.key); // 切った後に、前に送られた物が届くことがある
    if (m.type === "cheer") this.shout(p, m);
    if (m.type === "name" && !p.who && typeof m.name === "string") { this.rename(p, m.name); this.changed(); }
    if (m.type === "device" && this.sync(p, m)) { this.sendTo(ws); this.changed(); }
    if (m.type === "pick") this.pick(ws, p, m);
  }

  // 最初のメッセージ。screen は会場の画面、phone は参加する人。key は、端末が自分で作った番号か、admit で受け取った鍵
  // issued: true は、key が admit の鍵だと言っている（crowdPhone に key を渡した時）。発行した覚えのない鍵なら断る。一般の観客として入れると、出場者が、手元の画面とは別の番号で答えられてしまう
  // also と apart は、端末の番号の様子（sync）。admit で入れた人は、番号に頼らず見分けられるので、関係ない
  async hello(ws, { type, role, key, name, also, apart, issued }, line) {
    if (type !== "hello" || (role !== "screen" && role !== "phone")) return hangUp(ws, CLOSED.key);
    if (!KEY.test(key)) return hangUp(ws, CLOSED.key);
    if (role === "screen") { if (key !== this.meta.screen) return hangUp(ws, CLOSED.key); ws.serializeAttachment({ role, line }); await this.touch(); return this.sendTo(ws); }
    let p = [...this.people.values()].find((x) => x.key === key);
    if (!p?.who && (!this.meta.join || issued === true)) return hangUp(ws, CLOSED.key);
    if (!p && !this.makeSeat()) return hangUp(ws, CLOSED.full);
    p ??= this.add(key, typeof name === "string" ? name : "");
    this.sync(p, { also, apart });
    ws.serializeAttachment({ role, person: p.id, line }); await this.touch();
    this.sendTo(ws); this.changed();
  }

  // 締め切りの合図が届かなかった時も、時間が来たら締め切る
  stateOf(poll) { return poll.state === "open" && poll.until && Date.now() >= poll.until ? "closed" : poll.state; }

  // ask は、スマホが見ていた質問の印（pollView）。同じ id で聞き直した後に、前の質問への答えが遅れて届いたら断る。印を付けないのは、前の版の画面
  pick(ws, p, { poll: id, ask, option }) {
    const poll = this.polls.get(id);
    if (!poll?.on || (ask !== undefined && ask !== poll.ask) || this.stateOf(poll) !== "open" || !this.canPick(poll, p) || this.usedUp(poll, p) || !poll.options.some((x) => x.id === option)) return this.sendTo(ws); // 断った時は、いまの状態を送り直す
    if (poll.picks.get(p.id) === option) return;
    this.setPick(poll, p.id, [...(poll.log.get(p.id) ?? []), [Date.now(), option]]);
    this.sendTo(ws); this.changed();
  }
  usedUp(poll, p) { return (poll.log.get(p.id)?.length ?? 0) >= PICKS; } // 選び直せる回数を使い切った。いまの答えのまま続く

  // hits は { 言葉の番号: 押した数 }。画面が、人数に合わせて2〜10秒ぶんをまとめて送ってくる
  // turn は、carry: false の声援だけに付く。片付けた後に同じ id で出し直した時、前の声援の分を混ぜない
  shout(p, { id, option, hits, turn }) {
    const pad = this.meta.cheer; if (!pad || pad.id !== id || (turn === undefined ? pad.carry === false : turn !== this.turn) || !pad.options.some((x) => x.id === option) || !hits || typeof hits !== "object") return;
    if (this.meta.mute?.includes(p.who)) return;
    if (!this.canCheer() || (pad.of && this.aimOf(p) !== option)) return;
    pad.words.forEach((_, word) => {
      const n = Number.isInteger(hits[word]) && hits[word] > 0 ? this.allow(`cheer ${p.id}`, CHEERS, hits[word]) : 0; if (!n) return;
      if (!pad.of) this.aim(p, option);
      const key = `${p.id} ${option} ${word}`; this.cheers.set(key, { id: p.id, option, word, n: (this.cheers.get(key)?.n ?? 0) + n });
    });
    if (this.cheers.size) this.cheering ||= setTimeout(() => {
      const now = (x) => { const { aim } = this.people.get(x.id) ?? {}; return Number(aim?.turn === this.turn && aim.to === x.option); }; // いまの応援先への声援を後ろに置く。会場は、最後に届いた相手を応援先として覚えるため
      this.cheering = 0; const from = [...this.cheers.values()].sort((a, b) => now(a) - now(b)); this.cheers.clear();
      if (from.length) for (const ws of this.sockets("screen")) this.send(ws, JSON.stringify({ type: "cheer", id, from }));
    }, CHEER_MS);
  }

  /* ---------- 配信 ---------- */
  sockets(role) { return this.ctx.getWebSockets().filter((ws) => ws.readyState < 2 && noteOf(ws).role === role); }
  send(ws, text) { try { ws.send(text); } catch { /* 切れた相手には送れない */ } }
  sendTo(ws) { const { role, person } = noteOf(ws); this.send(ws, JSON.stringify({ type: "state", view: this.viewOf(role === "phone" ? this.people.get(person) : null) })); }
  // now: ゲームからの合図はすぐ送る。人の操作は、続けて届くのでまとめて送る
  changed(now = false) {
    if (now) { clearTimeout(this.sending); this.sending = 0; return this.broadcast(); }
    this.sending ||= setTimeout(() => { this.sending = 0; this.broadcast(); }, BATCH_MS);
  }
  broadcast() {
    if (!this.meta) return;
    const screens = this.sockets("screen"), text = screens.length && JSON.stringify({ type: "state", view: this.viewOf(null) });
    for (const ws of screens) this.send(ws, text);
    for (const ws of this.sockets("phone")) this.sendTo(ws);
  }

  // 答えの割れ方と、だれが何を選んだかは、めくった後（secret: false なら受付中から）だけに出す
  isOpen(poll) { return !poll.secret || poll.state === "flipped" || poll.state === "shown"; }
  // 声援は、だれがどの相手に送ったかが会場に出る。of の答えがまだ伏せられている間は、そこから漏れないよう、ボタンを出さず、届いても捨てる
  // start も同じ。ただし、その質問がもう無い時は、相手を選ぶ所から始めればよいので、ボタンを出す
  // 始まりの相手をもう控えてあるなら（began）、同じ名前で聞き直した新しい質問は見ない
  canCheer() { const { of, start } = this.meta.cheer; if (start && this.meta.began) return true; const poll = this.polls.get(of ?? start); return poll ? this.isOpen(poll) : !of; }
  pollView(slot, me) {
    const poll = [...this.polls.values()].find((x) => x.slot === slot && x.on); if (!poll) return null;
    return {
      id: poll.id, title: poll.title, note: poll.note, options: poll.options, state: this.stateOf(poll), points: poll.points, ms: poll.ms, left: poll.until && Math.max(0, poll.until - Date.now()),
      total: poll.picks.size, counts: this.isOpen(poll) ? this.tally(poll).counts : null, answer: poll.state === "shown" ? poll.answer : null, ...(poll.vote && { vote: true }),
      ...(me ? { ask: poll.ask, can: this.canPick(poll, me), pick: poll.picks.get(me.id) ?? null, ...(this.usedUp(poll, me) && { full: true }) } : { done: [...poll.picks.keys()], cannot: [...this.people.values()].filter((p) => !this.canPick(poll, p)).map((p) => p.id), picks: this.isOpen(poll) ? Object.fromEntries(poll.picks) : null }),
    };
  }
  // 見せてよい物だけを書き写す。me = その人（会場の画面なら null）
  viewOf(me) {
    // 送れない人には、ボタンを出さない。ask は、of の質問を聞き直した時に、スマホがためている前の答えへの声援を捨てるための印
    const cheer = this.meta.cheer && this.canCheer() && !(me && this.meta.mute?.includes(me.who)) ? { ...this.meta.cheer, ...(this.meta.cheer.carry === false && { turn: this.turn }), ...(this.meta.cheer.of && { ask: this.polls.get(this.meta.cheer.of)?.ask }) } : null;
    const here = this.here(), { title, join } = this.meta, view = { title, join, here: here.size, cheer, poll: this.pollView("now", me), stay: this.pollView("stay", me) };
    if (me) return { ...view, me: { id: me.id, name: me.name, fixed: !!me.who, score: me.score, streak: me.streak, fan: cheer?.of ? this.aimOf(me) : null, ...(cheer?.carry === false && { to: this.aimOf(me) }) } };
    // 名札。いま見ている人と、もう答えた人
    const done = new Set([...(view.poll?.done ?? []), ...(view.stay?.done ?? [])]);
    return { ...view, people: [...this.people.values()].filter((p) => here.has(p.id) || done.has(p.id)).slice(0, 60).map((p) => ({ id: p.id, who: p.who, name: p.name, here: here.has(p.id), score: p.score, streak: p.streak, ...(cheer && { to: this.aimOf(p) }) })) };
  }

  async webSocketClose(ws) { hangUp(ws, 1000); const { role, line } = noteOf(ws); this.taps.delete(line); if (this.meta && role === "phone") this.changed(); }
  async webSocketError(ws) { return this.webSocketClose(ws); }
}
