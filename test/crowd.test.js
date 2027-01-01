// 観客席の共通部品（worker/crowd/ と site/crowd.js）
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { FakeContext, useBrowser } from "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品も、ここで入る
import "./site-modules.js";

const { CrowdRoom, CLOSED, KEEP_MS, PICKS } = await import("../worker/crowd/room.js"), { crowdOf } = await import("../worker/crowd/index.js"), { default: arena } = await import("../worker/index.js");
const ROOM = "r".repeat(22), PATH = `/crowd/liars-dice/${ROOM}`, key = (n) => String(n).padStart(22, "k"), YESNO = [{ id: "lie", label: "ウソ" }, { id: "true", label: "本当" }];

function makeCrowd() {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2027, 0, 9, 4) });
  const ctx = new FakeContext(), env = { ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) } }; let obj = new CrowdRoom(ctx, env);
  env.CROWD_ROOM = { getByName: (name) => { a.equal(name, `liars-dice:${ROOM}`); return new Proxy({}, { get: (_, m) => (...x) => obj[m](...x) }); } };
  const visit = (path, headers) => arena.fetch(new Request(`https://arena.test${path}`, { headers }), env);
  const say = (ws, m) => obj.webSocketMessage(ws.peer, typeof m === "string" ? m : JSON.stringify(m));
  const open = async (hello) => { const ws = (await visit(`/ws${PATH}`, { upgrade: "websocket" })).webSocket; await say(ws, { type: "hello", ...hello }); return ws; };
  const tick = (ms = 200) => mock.timers.tick(ms), last = (ws, type = "state") => ws.received.filter((m) => m.type === type).at(-1), view = (ws) => { tick(); return last(ws).view; };
  return { ctx, env, crowd: crowdOf(env, "liars-dice", ROOM), visit, say, open, tick, last, view, phone: (n, name = `客${n}`) => open({ role: "phone", key: key(n), name }), screen: () => open({ role: "screen", key: obj.meta.screen }), pick: (ws, poll, option) => say(ws, { type: "pick", poll, option }), restart() { for (const timer of [obj.sending, obj.cheering, obj.aiming]) clearTimeout(timer); obj = new CrowdRoom(ctx, env); /* 本物と同じく、前の部屋のタイマーも消える。残すと、古い状態が後から画面に届く */ }, get obj() { return obj; } };
}
t.afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

t("入口: 登録されたゲームの観客席だけに画面を返す。用意する前と、でたらめな URL では、何も保存しない", async () => {
  const c = makeCrowd();
  a.equal(await (await c.visit(PATH)).text(), "page /crowd/liars-dice"); a.equal((await c.visit(`/ws${PATH}`)).status, 426);
  const none = await c.visit(`/ws${PATH}`, { upgrade: "websocket" }); a.equal(none.status, 101); a.equal(none.webSocket.code, CLOSED.gone, "理由を付けて切る。つなぎ直しを続けさせない"); a.deepEqual(c.ctx.tables(), []);
  for (const bad of [`/crowd/nothing/${ROOM}`, "/crowd/liars-dice/short", "/crowd/", `${PATH}/x`]) a.equal((await c.visit(bad)).status, 404, bad);
  a.equal(await c.crowd.ask({ id: "q", title: "?", options: YESNO }), null, "setup の前は null"); const made = await c.crowd.setup({ title: "ゲーム" }); a.match(made.screen, /^[\w-]{22}$/); a.deepEqual(await c.crowd.setup({ title: "ゲーム" }), { here: 0, total: 0, screen: made.screen });
});
t("会場の画面: setup が渡した鍵がなければ、全員の名前と声援は届かない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); await c.phone(1); for (const bad of [undefined, key(1), "x"]) { const ws = await c.open({ role: "screen", key: bad }); a.equal(ws.code, CLOSED.key); a.deepEqual(ws.received, []); }
  a.equal(c.view(await c.screen()).people.length, 1);
});
t("満席: 見ていなくて点も答えもない席から空ける。出場者の席は、観客で埋まらない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); await c.crowd.ask({ id: "q", title: "?", options: YESNO }); const first = await c.phone(0); await c.pick(first, "q", "lie"); first.close(1000);
  const seats = []; for (let i = 1; i < 260; i++) seats.push(await c.phone(i)); a.equal((await c.phone(900)).code, CLOSED.full); a.ok(await c.crowd.admit({ who: "p", name: "出場者" }));
  seats[5].close(1000); a.equal((await c.phone(901)).code, null); a.equal((await c.phone(902)).code, CLOSED.full); a.equal(c.view(await c.phone(0)).poll.pick, "lie", "答えた人の席は残る");
});
t("接続の上限: 400 を超えたら、理由の番号で断る。名乗らないまま時間が過ぎた接続を切れば、すぐに空く", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const connect = async () => (await c.visit(`/ws${PATH}`, { upgrade: "websocket" })).webSocket, all = []; for (let i = 0; i < 400; i++) all.push(await connect()); a.equal(all.at(-1).code, null);
  a.equal((await connect()).code, CLOSED.full); c.tick(16000); a.equal((await connect()).code, null); a.equal(all[0].code, CLOSED.late);
});
t("止めない: 観客席がない・壊れた・返事が遅い時は null。書き間違いだけは例外", async () => {
  mock.method(console, "warn", () => {}); mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  const ask = { id: "q", title: "?", options: YESNO }, stub = (f) => crowdOf({ CROWD_ROOM: { getByName: () => ({ ask: f }) } }, "g", ROOM);
  a.equal(await crowdOf({}, "g", ROOM).ask(ask), null); a.equal(await stub(async () => { throw new Error("x"); }).ask(ask), null);
  const slow = stub(() => new Promise(() => {})).ask(ask); mock.timers.tick(2000); a.equal(await slow, null);
  for (const bad of [{ ...ask, id: "日本語" }, { ...ask, options: [] }, { ...ask, options: [YESNO[0], YESNO[0]] }, { ...ask, ms: 0 }]) await a.rejects(stub(async () => 1).ask(bad), TypeError);
  await a.rejects(crowdOf({}, "g", ROOM).cheer({ id: "c", options: YESNO, words: [""] }), TypeError); a.equal(await crowdOf({}, "g", ROOM).cheer(null), null);
});
t("見破る: 伏せている間は、だれが何を選んだかも割れ方も、どの画面にも届かない。めくって、正解を出すと1回だけ点が入る", async () => {
  const c = makeCrowd(); await c.crowd.setup({ title: "ゲーム" }); const [p1, p2, p3] = [await c.phone(1), await c.phone(2), await c.phone(3)], tv = await c.screen();
  a.equal((await c.crowd.ask({ id: "d1", title: "ウソ？", options: YESNO, ms: 5000, points: true })).here, 3);
  await c.pick(p1, "d1", "true"); await c.pick(p1, "d1", "lie"); await c.pick(p2, "d1", "true"); await c.pick(p2, "d1", "x"); await c.pick(p2, "zz", "lie");
  const hidden = c.view(tv).poll; a.deepEqual([hidden.total, hidden.done, hidden.counts, hidden.picks, hidden.answer], [2, [1, 2], null, null, null]);
  a.deepEqual([c.view(p1).poll.pick, c.view(p1).poll.counts, "picks" in c.view(p1).poll, c.view(p3).poll.pick], ["lie", null, false, null]); a.equal(JSON.stringify(tv.received).includes(key(1)), false, "端末の番号は外へ出さない");
  const out = await c.crowd.close("d1", { flip: true }); a.deepEqual([out.total, out.counts, out.top], [2, { lie: 1, true: 1 }, ["lie", "true"]]); a.deepEqual(out.people.map((x) => [x.name, x.pick]), [["客1", "lie"], ["客2", "true"]]);
  a.deepEqual([c.view(tv).poll.state, c.view(tv).poll.picks, c.view(tv).poll.answer], ["flipped", { 1: "lie", 2: "true" }, null]);
  await c.pick(p3, "d1", "lie"); a.equal(c.view(tv).poll.total, 2, "めくった後は入らない");
  await c.crowd.show("d1", "lie"); await c.crowd.show("d1", "lie"); a.equal(c.view(p1).me.score, 1); a.deepEqual((await c.crowd.best()).map((x) => [x.name, x.score, x.best]), [["客1", 1, 1]]);
  await c.crowd.ask({ id: "d2", title: "ウソ？", options: YESNO, points: true }); await c.pick(p1, "d2", "lie"); await c.pick(p2, "d2", "lie"); await c.crowd.show("d2", "lie"); a.deepEqual([c.view(p1).me.streak, c.view(p2).me.streak], [2, 1]);
  await c.crowd.reset(); a.deepEqual([c.view(p1).me.score, c.view(p1).poll, await c.crowd.best()], [0, null, []]);
});
t("締め切り: 合図が届かなくても、時間が来れば入らない。だれも答えなければ top は空", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1); await c.crowd.ask({ id: "q", title: "?", options: YESNO, ms: 1000 }); c.tick(1000);
  await c.pick(p, "q", "lie"); a.deepEqual([c.view(p).poll.state, c.view(p).poll.pick], ["closed", null]); a.deepEqual((await c.crowd.close("q")).top, []);
});
t("残す物: 推しは試合の間ずっと残り、投票が割り込んでも戻る。推した人だけに知らせが届く", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [p1, p2] = [await c.phone(1), await c.phone(2)];
  await c.crowd.ask({ id: "fan", title: "推しは？", options: YESNO, stay: true }); await c.pick(p1, "fan", "lie"); await c.pick(p2, "fan", "true"); await c.crowd.close("fan", { flip: true });
  await c.crowd.cheer({ id: "go", title: "応援", options: YESNO, words: ["いけー！"], of: "fan" }); await c.crowd.ask({ id: "drop", title: "何を落とす？", options: YESNO });
  const v = c.view(p1); a.deepEqual([v.poll.id, v.stay.id, v.stay.pick, v.me.fan], ["drop", "fan", "lie", "lie"]); await c.crowd.clear("drop"); a.equal(c.view(p1).poll, null); a.equal(c.view(p1).stay.pick, "lie");
  await c.crowd.tell("倒した！", { poll: "fan", pick: "lie", buzz: true }); a.deepEqual(c.last(p1, "tell"), { type: "tell", text: "倒した！", buzz: true }); a.equal(c.last(p2, "tell"), undefined);
  await c.crowd.tell("だれのでもない", { poll: "fan", pick: null }); a.equal(c.last(p1, "tell").text, "倒した！");
});
t("声援: 選んだ相手だけに、まとめて届く。数を盛っても、1人ぶんの上限で止まる", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [p1, p2] = [await c.phone(1), await c.phone(2)], tv = await c.screen();
  await c.crowd.ask({ id: "fan", title: "?", options: YESNO, stay: true }); await c.pick(p1, "fan", "lie"); await c.crowd.cheer({ id: "go", title: "応援", options: YESNO, words: ["いけー！", "まもれ！"], of: "fan" });
  const cheer = (ws, option, hits) => c.say(ws, { type: "cheer", id: "go", option, hits });
  await cheer(p1, "lie", { 0: 1 }); c.tick(250); a.equal(c.last(tv, "cheer"), undefined, "伏せている間は、選んだ相手が漏れるので届かない"); a.equal(c.view(p1).cheer, null); await c.crowd.close("fan", { flip: true }); a.equal(c.view(p1).cheer.id, "go");
  await cheer(p1, "lie", { 0: 2, 1: 1 }); await cheer(p1, "true", { 0: 1 }); await cheer(p2, "lie", { 0: 1 }); await cheer(p1, "lie", { 0: 999, 5: 3, x: 1 }); c.tick(250);
  a.deepEqual(c.last(tv, "cheer"), { type: "cheer", id: "go", from: [{ id: 1, option: "lie", word: 0, n: 99 }, { id: 1, option: "lie", word: 1, n: 1 }] }); a.equal(c.last(p1, "cheer"), undefined);
  for (const bad of [null, "x", { 0: -1 }, { 0: 1.5 }, { 0: "9" }]) await cheer(p1, "lie", bad); c.tick(250); a.equal(tv.received.filter((m) => m.type === "cheer").length, 1);
});
t("出場者: ゲームが渡した鍵で同じ人として入り、除かれた投票には答えられない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const me = await c.crowd.admit({ who: "p1", name: "出場者" }), again = await c.crowd.admit({ who: "p1", name: "出場者" }); a.deepEqual(again, me); a.equal(await c.crowd.status().then((x) => x.total), 1);
  const p = await c.open({ role: "phone", key: me.key }), tv = await c.screen(); await c.crowd.ask({ id: "gift", title: "差し入れ", options: YESNO, except: ["p1"] }); await c.pick(p, "gift", "lie");
  a.deepEqual([c.view(p).poll.can, c.view(p).poll.pick, c.view(tv).poll.cannot, c.view(p).me.fixed], [false, null, [me.id], true]); await c.say(p, { type: "name", name: "別名" }); a.equal(c.view(p).me.name, "出場者");
  await c.crowd.setup({ join: false }); a.equal((await c.phone(9)).code, CLOSED.key);
});
t("except に端末の番号を渡すと、先に入っていた観客も、後から入った観客も答えられない。外れると、名前と点はそのままで、また答えられる", async () => {
  const c = makeCrowd(), key = (n) => String(n).repeat(22), join = (n) => c.open({ role: "phone", key: key(n), name: `客${n}` }), ask = (id, except = []) => c.crowd.ask({ id, title: "?", options: YESNO, points: true, except }); await c.crowd.setup(); const one = await join(1), two = await join(2);
  await ask("q1"); await c.pick(one, "q1", "lie"); await c.crowd.show("q1", "lie");
  a.deepEqual(await ask("q2", [key(1), key(3)]), { here: 1, total: 2 }); const three = await join(3); c.restart(); for (const p of [one, two, three]) await c.pick(p, "q2", "lie");
  a.deepEqual([one, two, three].map((p) => c.view(p).poll.can), [false, true, false]); a.equal((await c.crowd.close("q2")).total, 1);
  for (const p of [one, two, three]) a.ok(!JSON.stringify(p.received).includes(key(1)), "端末の番号は、だれにも送らない");
  await ask("q3"); a.deepEqual([c.view(one).poll.can, c.view(three).poll.can, c.view(one).me.name, c.view(one).me.score], [true, true, "客1", 1]);
});
t("期限の過ぎた質問が遅れて届いても、いまの質問と、その答えは消えない。期限の前なら、残りの時間だけ受け付ける", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), old = { id: "old", title: "前", options: YESNO, ms: 5000, by: Date.now() + 7000 }; c.tick(7000);
  await c.crowd.ask({ id: "new", title: "いま", options: YESNO, ms: 5000 }); await c.pick(p, "new", "lie"); a.equal(await c.obj.ask(old), null); a.equal(await c.obj.ask({ ...old, id: "new" }), null, "同じ id でも");
  c.restart(); a.deepEqual([c.obj.polls.has("old"), c.obj.polls.get("new").picks.get(1), c.view(p).poll.id, c.view(p).poll.pick], [false, "lie", "new", "lie"]);
  const until = Date.now() + 1000; a.ok(await c.obj.ask({ ...old, id: "late", by: until })); a.equal(c.obj.polls.get("late").until, until);
});
t("締め切りより前に送られた質問が遅れて届いても、締め切った答えは消えず、受付も始まらない。聞き直した物は受け付ける", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), ask = (id, sent, x) => c.obj.ask({ id, title: "?", options: YESNO, stay: true, sent, ...x }), old = Date.now(); c.tick(3000);
  await c.crowd.ask({ id: "win-1", title: "?", options: YESNO, stay: true }); await c.pick(p, "win-1", "lie"); a.equal(await ask("win-1", old), null, "受付中でも、前の質問には戻さない"); a.equal(c.obj.polls.get("win-1").picks.size, 1);
  const before = Date.now(); c.tick(1000); await c.crowd.close("win-1"); c.restart(); a.equal(await ask("win-1", before), null);
  a.deepEqual([c.obj.polls.get("win-1").state, c.obj.polls.get("win-1").picks.get(1), c.view(p).stay.pick], ["closed", "lie", "lie"]);
  c.tick(1000); const mid = Date.now(); c.tick(1000); await c.crowd.ask({ id: "win-2", title: "次", options: YESNO, stay: true }); for (const id of ["win-1", "other"]) a.equal(await ask(id, mid), null); a.equal(c.view(p).stay.id, "win-2", "次の質問も、前の質問で消えない");
  // 質問がまだ届いていないうちに締め切った時も、後から始まらない
  const lost = Date.now(); c.tick(1000); a.equal(await c.crowd.close("win-3"), null); c.restart(); a.equal(await ask("win-3", lost, { stay: false }), null); a.equal(c.obj.polls.has("win-3"), false);
  c.tick(1000); a.ok(await c.crowd.ask({ id: "win-3", title: "?", options: YESNO })); await c.crowd.close("win-3"); a.ok(await c.crowd.ask({ id: "win-3", title: "?", options: YESNO }), "締め切った後に聞き直した物"); a.equal(c.obj.polls.get("win-3").state, "open");
});
t("close の at: その時刻より後に選んだ答えは、前の答えに戻す。前の答えがなければ数えない。休止しても、前の作りで保存した答えでも同じ", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [one, two, three] = [await c.phone(1), await c.phone(2), await c.phone(3)], picks = () => Object.fromEntries(c.obj.polls.get("q").picks);
  await c.crowd.ask({ id: "q", title: "?", options: YESNO }); for (const p of [one, three]) await c.pick(p, "q", "lie");
  c.ctx.db.exec("ALTER TABLE pick DROP COLUMN log"); c.restart(); a.deepEqual(picks(), { 1: "lie", 3: "lie" }, "前の作りで保存した答えも読める");
  const at = Date.now(); c.tick(500); await c.pick(one, "q", "true"); await c.pick(two, "q", "true"); c.tick(); c.restart(); a.deepEqual(picks(), { 1: "true", 2: "true", 3: "lie" });
  a.deepEqual((await c.crowd.close("q", { at })).counts, { lie: 2, true: 0 }); a.deepEqual([c.view(one).poll.pick, c.view(two).poll.pick], ["lie", null]); c.restart(); a.deepEqual(picks(), { 1: "lie", 3: "lie" }, "戻した答えは、保存もされている");
});
t("show の at と except: 締め切りが届いていなければ、その時刻の答えに戻してから点を入れる。もう締め切っていれば戻さない。except の人の答えは、点を入れる前に消える", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [one, two] = [await c.phone(1), await c.phone(2)], ask = (id) => c.crowd.ask({ id, title: "?", options: YESNO, points: true }), scores = () => [1, 2].map((n) => c.obj.people.get(n).score);
  await ask("q1"); await c.pick(one, "q1", "lie"); const at = Date.now(); c.tick(500); for (const p of [one, two]) await c.pick(p, "q1", "true"); c.restart();
  a.deepEqual((await c.crowd.show("q1", "true", { at })).counts, { lie: 1, true: 0 }); a.deepEqual(scores(), [0, 0], "締め切りの後の答えには、点が入らない"); c.restart(); a.deepEqual([...c.obj.polls.get("q1").picks], [[1, "lie"]]);
  await ask("q2"); await c.pick(one, "q2", "lie"); await c.crowd.close("q2"); a.equal((await c.crowd.show("q2", "lie", { at: 0 })).total, 1); a.deepEqual(scores(), [1, 0]);
  await ask("q3"); for (const p of [one, two]) await c.pick(p, "q3", "lie"); a.equal((await c.crowd.show("q3", "lie", { except: [key(1)] })).total, 1); a.deepEqual(scores(), [1, 1]); a.equal(c.view(one).poll.can, false);
});
t("締め切りの後に何十回も選び直しても、締め切りの時の答えに戻せる。締め切りの直前に、ほんの一瞬だけ選んでいた答えでも同じ", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [one, two] = [await c.phone(1), await c.phone(2)]; await c.crowd.ask({ id: "q", title: "?", options: YESNO });
  await c.pick(two, "q", "true"); c.tick(10_000); for (const p of [one, two]) await c.pick(p, "q", "lie"); c.tick(1); const at = Date.now(); c.tick(1); for (const p of [one, two]) await c.pick(p, "q", "true"); // 選んでいたのは2ミリ秒だけ
  for (let i = 0; i < 60; i++) { c.tick(1000); for (const p of [one, two]) await c.pick(p, "q", i % 2 ? "true" : "lie"); }
  a.deepEqual([...c.obj.polls.get("q").picks.values()], ["true", "true"]); c.restart(); a.deepEqual((await c.crowd.close("q", { at })).counts, { lie: 2, true: 0 });
});
t("どの時刻で締め切っても、その時の答えに正確に戻る。選び直しは上限までで、超えた分は受け付けず、覚えた答えは1つも捨てない", async () => {
  const play = async () => {
    const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), log = []; await c.crowd.ask({ id: "q", title: "?", options: YESNO });
    for (let i = 0; i < PICKS; i++) { c.tick(i % 3 ? 501 : 733); const pick = i % 2 ? "true" : "lie"; await c.pick(p, "q", pick); log.push([Date.now(), pick]); }
    return { c, p, log };
  };
  const { c, p, log } = await play(); a.equal(PICKS % 2, 0); a.deepEqual(c.obj.polls.get("q").log.get(1), log); a.deepEqual([c.view(p).poll.pick, c.view(p).poll.full], ["true", true]);
  for (let i = 0; i < 5; i++) { c.tick(1000); await c.pick(p, "q", "lie"); } c.restart(); a.deepEqual(c.obj.polls.get("q").log.get(1), log, "上限の後は増えない"); a.equal(c.view(p).poll.pick, "true");
  for (const i of [0, 1, 2, 77, PICKS - 2, PICKS - 1]) { mock.timers.reset(); const x = await play(); x.c.restart(); const { people } = await x.c.crowd.close("q", { at: x.log[i][0] }); a.equal(people[0].pick, x.log[i][1], `${i + 1}回目`); }
});
t("exclude: 聞いている途中で足した端末は答えられず、前の答えも消える。質問より先に届けば、その質問にだけ効く。正解を出した後の答えは消さない", async () => {
  const c = makeCrowd(); a.equal(await c.crowd.exclude("q", [key(1)]), null, "setup の前は null"); await c.crowd.setup(); const [one, two] = [await c.phone(1), await c.phone(2)], ask = (id) => c.crowd.ask({ id, title: "?", options: YESNO, points: true });
  await ask("q1"); for (const p of [one, two]) await c.pick(p, "q1", "lie"); await c.crowd.exclude("q1", [key(1)]); await c.crowd.exclude("q1", [key(1)]); c.restart(); await c.pick(one, "q1", "lie"); a.deepEqual([(await c.crowd.close("q1")).total, c.view(one).poll.can, c.view(two).poll.can], [1, false, true]);
  await c.crowd.show("q1", "lie"); await c.crowd.exclude("q1", [key(2)]); a.equal((await c.crowd.close("q1")).total, 1); a.deepEqual([c.view(one).me.score, c.view(two).me.score], [0, 1]);
  await c.crowd.exclude("q2", [key(1)]); await c.crowd.exclude("q2", [key(2)]); c.restart(); await ask("q2"); a.deepEqual([c.view(one).poll.can, c.view(two).poll.can], [false, false]); await ask("q3"); a.deepEqual([c.view(one).poll.can, c.view(two).poll.can], [true, true]);
  a.ok(!JSON.stringify([one.received, two.received]).includes(key(1)), "端末の番号は、だれにも送らない");
});
t("apart: 端末の番号を残せない人は、点の付く質問だけ答えられない。点の付かない質問には答えられ、休止しても変わらない。出場者として入れた人には関係ない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const solo = await c.open({ role: "phone", key: key(1), name: "一", apart: true }), guest = await c.phone(2), ask = (id, points) => c.crowd.ask({ id, title: "?", options: YESNO, points }), score = (n) => c.obj.people.get(n).score;
  a.deepEqual(await ask("q1", true), { here: 1, total: 2 }, "答えられる人には数えない"); a.deepEqual([c.view(solo).poll.can, c.view(guest).poll.can], [false, true]); c.restart(); for (const p of [solo, guest]) await c.pick(p, "q1", "lie");
  a.equal((await c.crowd.show("q1", "lie")).total, 1); a.deepEqual([score(1), score(2)], [0, 1]);
  a.equal((await ask("q2", false)).here, 2); for (const p of [solo, guest]) await c.pick(p, "q2", "lie"); a.equal((await c.crowd.close("q2")).total, 2);
  const made = await c.crowd.admit({ who: "p1", name: "出場者" }), player = await c.open({ role: "phone", key: made.key, apart: true }); await ask("q3", true); a.equal(c.view(player).poll.can, true);
});
t("device: 番号を残せるようになった人は、また点の付く質問に答えられる。ただし、それより前に開いた手元が番号をそろえるまで（before がある間）と、出場者の番号の間は、答えられない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const solo = await c.open({ role: "phone", key: key(1), name: "一", apart: true }), ask = (id, x) => c.crowd.ask({ id, title: "?", options: YESNO, points: true, ...x }), can = () => c.view(solo).poll.can;
  await ask("q1"); a.equal(can(), false); c.tick(1000); const before = Date.now(); c.tick(1000); await c.say(solo, { type: "device" }); a.equal(can(), true); c.restart();
  await ask("q2"); a.equal(can(), true); await c.pick(solo, "q2", "lie"); await c.crowd.show("q2", "lie"); a.equal(c.obj.people.get(1).score, 1); await ask("q3", { before }); a.equal(can(), false); await ask("q4", { except: [key(1)] }); a.equal(can(), false);
  await ask("q5"); await c.pick(solo, "q5", "lie"); await c.say(solo, { type: "device", apart: true }); a.deepEqual([can(), c.obj.polls.get("q5").picks.size], [false, 0], "途中で残せなくなったら、選んだ答えも消える"); const back = await c.phone(1); a.equal(c.view(back).poll.can, true, "開き直した時も同じ");
});
t("device: 同じブラウザに残っていた別の番号が出場者の物なら、答えられず、もう選んだ答えも消える。休止しても覚えていて、番号は外へ出さない。出場者として入れた人には関係ない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [one, two] = [await c.phone(1), await c.phone(2)], tv = await c.screen(), ask = (id, except = []) => c.crowd.ask({ id, title: "?", options: YESNO, points: true, except }), can = () => [one, two].map((p) => c.view(p).poll.can);
  await ask("q1", [key(9)]); for (const p of [one, two]) await c.pick(p, "q1", "lie"); a.equal(c.obj.polls.get("q1").picks.size, 2); await c.say(one, { type: "device", also: [key(9), "短い", 1] }); a.deepEqual([...c.obj.polls.get("q1").picks.keys()], [2]); a.deepEqual(can(), [false, true]); await c.pick(one, "q1", "lie"); a.equal((await c.crowd.show("q1", "lie")).total, 1);
  await c.say(one, { type: "device" }); c.restart(); await ask("q2", [key(9)]); a.deepEqual(can(), [false, true], "言わなくなっても、忘れない"); await ask("q3"); a.deepEqual(can(), [true, true]); a.ok(!JSON.stringify([one.received, two.received, tv.received]).includes(key(9)));
  const again = await c.open({ role: "phone", key: key(3), name: "三", also: [key(8)] }); await ask("q4", [key(8)]); a.equal(c.view(again).poll.can, false, "名乗る時にも言える"); for (const also of ["x", null, {}]) await c.say(two, { type: "device", also }); a.equal(two.code, null);
  const made = await c.crowd.admit({ who: "p1", name: "出場者" }), player = await c.open({ role: "phone", key: made.key, also: [key(8)], apart: true }); await ask("q5", [key(8)]); a.equal(c.view(player).poll.can, true);
});
t("pick の ask: 同じ id で聞き直す前の質問への答えは、遅れて届いても受け付けない。印のない答え（前の版の画面）は受け付ける", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), ask = () => c.crowd.ask({ id: "q", title: "?", options: YESNO }), mark = () => c.view(p).poll.ask, pick = (x, option) => c.say(p, { type: "pick", poll: "q", ask: x, option }), picked = () => c.obj.polls.get("q").picks.get(1);
  await ask(); const old = mark(); a.ok(old); await ask(); const now = mark(); a.notEqual(now, old); await pick(old, "lie"); a.equal(picked(), undefined); await pick(now, "true"); await pick(old, "lie"); a.equal(picked(), "true"); c.restart(); a.equal(c.obj.polls.get("q").ask, now, "休止しても変わらない"); await pick(now, "lie"); a.equal(picked(), "lie");
  await pick(undefined, "true"); a.equal(picked(), "true");
});
t("issued: admit の鍵だと言って入る人は、発行した鍵でなければ断る。一般の観客としても登録しない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const claim = (k) => c.open({ role: "phone", key: k, name: "x", issued: true }); a.equal((await claim(key(1))).code, CLOSED.key); a.equal(c.obj.people.size, 0);
  const made = await c.crowd.admit({ who: "p1", name: "出場者" }); a.equal(c.view(await claim(made.key)).me.fixed, true); await c.phone(2); a.equal((await claim(key(2))).code, CLOSED.key, "一般の観客の番号も、鍵ではない"); a.equal(c.obj.people.size, 2);
});
t("before: その時刻から後に初めて入った観客は、点の付く質問だけ答えられない。exclude や show で後から伝えても、もう選んだ答えは消える。出場者として入れた人には関係ない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const one = await c.phone(1); c.tick(1000); const before = Date.now(), two = await c.phone(2), made = await c.crowd.admit({ who: "p1", name: "出場者" }), player = await c.open({ role: "phone", key: made.key, issued: true });
  const all = [one, two, player], can = () => all.map((p) => c.view(p).poll.can), ask = (id, x) => c.crowd.ask({ id, title: "?", options: YESNO, points: true, ...x }), pick = async (id) => { for (const p of all) await c.pick(p, id, "lie"); }, picked = (id) => [...c.obj.polls.get(id).picks.keys()];
  a.equal((await ask("q1", { before })).here, 2); c.restart(); a.deepEqual(can(), [true, false, true]); await pick("q1"); a.deepEqual(picked("q1"), [1, 3]); await ask("q2", { before, points: false }); a.deepEqual(can(), [true, true, true]);
  await ask("q3"); await pick("q3"); a.equal(picked("q3").length, 3); await c.crowd.exclude("q3", [], { before }); await c.crowd.exclude("q3", [key(9)]); a.deepEqual(picked("q3"), [1, 3]); a.deepEqual(can(), [true, false, true], "後の exclude で、消えない");
  await c.crowd.exclude("q4", [], { before }); c.restart(); await ask("q4"); a.deepEqual(can(), [true, false, true], "質問より先に届いた時"); await ask("q5"); await pick("q5"); await c.crowd.show("q5", "lie", { before }); a.deepEqual([1, 2, 3].map((n) => c.obj.people.get(n).score), [1, 0, 1]);
  await a.rejects(ask("q6", { before: "x" }), TypeError);
});
t("mark: close と show の時に、中身の違う前の質問が残っていたら、その票は数えず、点も入れずに片付ける。同じなら数える。書かなければ確かめない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), ask = async (mark) => { c.tick(1); await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true, mark }); await c.pick(p, "q", "lie"); }, score = () => c.obj.people.get(1).score;
  for (const end of [() => c.crowd.close("q", { mark: "B" }), () => c.crowd.show("q", "lie", { mark: "B" })]) { await ask("A"); c.restart(); const sent = Date.now(); c.tick(1); a.deepEqual((await end()).counts, { lie: 0, true: 0 }); c.restart(); a.deepEqual([c.view(p).poll, c.obj.polls.get("q").picks.size, score()], [null, 0, 0]); a.equal(await c.obj.ask({ id: "q", title: "?", options: YESNO, mark: "B", sent }), null, "遅れて届いた聞き直し"); }
  await ask("B"); a.equal((await c.crowd.close("q", { mark: "B" })).total, 1); await c.crowd.show("q", "lie", { mark: "B" }); a.equal(score(), 1); await ask("A"); a.equal((await c.crowd.close("q")).total, 1); a.ok(!JSON.stringify(p.received).includes('"mark"'), "スマホには送らない");
});
t("only: 書いた人だけが答えられる。here は答えられる人の数。except にもいる人は答えられない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [m1, m2] = [await c.crowd.admit({ who: "p1", name: "一" }), await c.crowd.admit({ who: "p2", name: "二" })], p1 = await c.open({ role: "phone", key: m1.key }), p2 = await c.open({ role: "phone", key: m2.key }), guest = await c.phone(1), tv = await c.screen(), ask = (x) => c.crowd.ask({ id: "q", title: "?", options: YESNO, ...x });
  a.deepEqual(await ask({ only: ["p1"] }), { here: 1, total: 3 }); for (const p of [p1, p2, guest]) await c.pick(p, "q", "lie"); a.deepEqual([p1, p2, guest].map((p) => c.view(p).poll.can), [true, false, false]); a.deepEqual([c.view(tv).poll.total, c.view(tv).poll.cannot], [1, [2, 3]]);
  c.restart(); const seen = p2.received.length; await c.pick(p2, "q", "lie"); a.ok(p2.received.length > seen, "休止の後の、新しい返事を見る"); a.equal(c.last(p2).view.poll.can, false); a.equal((await c.crowd.close("q")).total, 1, "休止の後も、対象外の人の答えは入らない"); a.equal((await ask({ only: ["p1", "p2"], except: ["p1"] })).here, 1); a.equal((await ask({ only: [] })).here, 0); a.equal((await ask({})).here, 3); await a.rejects(ask({ only: "p1" }), TypeError);
});
t("出場者だけに替えたら、前からいた観客は出て、つなぎ直しても入れない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const me = await c.crowd.admit({ who: "p1", name: "出場者" }), p = await c.open({ role: "phone", key: me.key }), guest = await c.phone(1); await c.crowd.ask({ id: "q", title: "?", options: YESNO }); await c.crowd.setup({ join: false }); a.deepEqual([guest.code, p.code], [CLOSED.key, null]); await c.pick(guest, "q", "lie"); a.equal((await c.crowd.close("q")).total, 0, "切った後に届いた答えは入らない"); a.equal((await c.phone(1)).code, CLOSED.key);
});
t("声援: 応援先を替えたら、まだ送っていない前の声援は捨てる", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), tv = await c.screen(), pad = (id) => c.crowd.cheer({ id, title: "応援", options: YESNO, words: ["いけー！"] }), cheer = (id) => c.say(p, { type: "cheer", id, option: "lie", hits: { 0: 1 } });
  await pad("one"); await cheer("one"); c.tick(200); await pad("two"); await cheer("two"); c.tick(100); a.equal(c.last(tv, "cheer"), undefined, "前の時計で早く送らない"); c.tick(200); a.deepEqual(tv.received.filter((m) => m.type === "cheer").map((m) => [m.id, m.from[0].n]), [["two", 1]]);
});
t("声援: except の人にはボタンを出さず、通信だけを送っても会場に届かない。だれを除いたかは見せない。外せばまた送れる", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const me = await c.crowd.admit({ who: "p-secret", name: "出場者" }), p = await c.open({ role: "phone", key: me.key }), guest = await c.phone(1), tv = await c.screen(), pad = (x) => c.crowd.cheer({ id: "go", title: "応援", options: YESNO, words: ["いけー！"], ...x }), send = (ws) => c.say(ws, { type: "cheer", id: "go", option: "lie", hits: { 0: 1 } }), from = () => c.last(tv, "cheer")?.from.map((x) => x.id);
  await pad({ except: ["p-secret"] }); a.deepEqual([c.view(p).cheer, c.view(guest).cheer.id], [null, "go"]); await send(p); c.tick(300); a.equal(from(), undefined); await send(guest); c.tick(300); a.deepEqual(from(), [2]);
  a.equal(JSON.stringify([guest.received, p.received]).includes("p-secret"), false); a.equal("except" in c.view(tv).cheer, false); c.restart(); await send(p); c.tick(300); a.deepEqual(from(), [2], "休止の後も残る"); await pad(); a.equal(c.view(p).cheer.id, "go"); await send(p); c.tick(300); a.deepEqual(from(), [1]);
});
t("名前: 長さをそろえ、重なれば番号を付け、向きを変える文字は落とす。空ならゲスト", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const names = ["あいうえおかきくけこさし", "あいうえおかきくけこ", "", "\u202eabc\n d"], ws = []; for (const [i, n] of names.entries()) ws.push(await c.phone(i, n));
  a.deepEqual(ws.map((x) => c.view(x).me.name), ["あいうえおかきくけこ", "あいうえおかきくけ2", "ゲスト3", "abc d"]); await c.say(ws[2], { type: "name", name: "abc d" }); a.equal(c.view(ws[2]).me.name, "abc d2");
});
t("守り: 送りすぎる接続は切る。鍵の形が違う・名乗らない接続も切る。読めない物は捨てる", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1); for (const x of ["{", "null", "[]", "1", "x".repeat(400)]) await c.say(p, x); a.equal(p.code, null);
  for (let i = 0; i < 20; i++) await c.say(p, { type: "name", name: `n${i}` }); a.equal(p.code, CLOSED.busy); a.equal((await c.open({ role: "phone", key: "短い" })).code, CLOSED.key); a.equal((await c.open({ role: "host" })).code, CLOSED.key);
  const tv = await c.screen(); for (let i = 0; i < 25; i++) await c.say(tv, { type: "x" }); a.equal(tv.code, CLOSED.busy);
  const quiet = (await c.visit(`/ws${PATH}`, { upgrade: "websocket" })).webSocket; c.tick(16000); await c.screen(); a.equal(quiet.code, CLOSED.late);
});
t("休止: 戻った後も、名前・答え・点・声援が残り、同じ端末は同じ人になる。最後に使ってから1日で、全部消える", async () => {
  const c = makeCrowd(); await c.crowd.setup({ title: "ゲーム" }); const p = await c.phone(1); await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true }); await c.pick(p, "q", "lie"); c.tick(); c.restart();
  await c.crowd.show("q", "lie"); a.deepEqual([c.view(p).me.score, c.view(p).poll.pick], [1, "lie"]); p.close(1000); const back = await c.phone(1, "別の名前"); a.deepEqual([c.view(back).me.id, c.view(back).me.name], [1, "客1"]);
  c.ctx.alarmAt = null; await c.obj.alarm(); a.ok(c.ctx.alarmAt > Date.now(), "使ったばかりなら、先へ延ばす"); mock.timers.tick(KEEP_MS + 3_600_000); await c.obj.alarm(); a.deepEqual(c.ctx.tables(), []); a.equal(back.code, CLOSED.gone);
});

/* ---------- 画面 ---------- */
async function withPage(run) {
  const { window } = new JSDOM("<!doctype html><body>", { url: `https://arena.test${PATH}` }), saved = {}, sockets = [];
  class Socket { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; sockets.push(this); } send(x) { if (x !== "ping") this.sent.push(JSON.parse(x)); } close() { this.readyState = 3; this.onclose?.({}); } give(view) { this.onmessage({ data: JSON.stringify({ type: "state", view }) }); } }
  for (const [k, v] of Object.entries({ window, document: window.document, localStorage: window.localStorage, location: window.location, FormData: window.FormData, WebSocket: Socket })) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  try { await run({ window, sockets, ...(await import("../site/crowd.js")) }); } finally { mock.timers.reset(); for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
}
const POLL = { id: "q", title: "ウソ？", note: "", options: YESNO, state: "open", points: true, ms: 5000, left: 5000, total: 0, counts: null, answer: null }, BASE = { title: "ゲーム", join: true, here: 1, cheer: null, poll: null, stay: null }, ME = { id: 1, name: "ゆき", fixed: false, score: 0, streak: 0, fan: null };

t("スマホ: 名前を入れてから入る。答えは押した時にすぐ選ばれ、だれかの答えが届いてもボタンは作り直さない。時間が来たら押せない", () => withPage(({ window, sockets, crowdPhone }) => {
  const root = window.document.createElement("main"); window.document.body.append(root); crowdPhone({ root, game: "liars-dice", room: ROOM }); a.equal(sockets.length, 0, "名前を入れるまでは、つながない");
  root.querySelector("input").value = "ゆき"; root.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true })); const [ws] = sockets; ws.onopen(); a.equal(ws.url, `wss://arena.test/ws${PATH}`); a.deepEqual([ws.sent[0].role, ws.sent[0].name, ws.sent[0].key.length], ["phone", "ゆき", 22]);
  ws.give({ ...BASE, me: ME }); a.match(root.textContent, /会場の画面を見てください/);
  const mine = (x) => ({ ...BASE, poll: { ...POLL, can: true, pick: null, ...x }, me: ME }); ws.give(mine()); const lie = root.querySelector(".options button"); lie.click(); a.deepEqual(ws.sent.at(-1), { type: "pick", poll: "q", option: "lie" }); a.equal(root.querySelector(".options button").getAttribute("aria-pressed"), "true");
  ws.give(mine({ pick: "lie" })); const now = root.querySelector(".options button"); ws.give(mine({ pick: "lie", total: 3, left: 4000 })); a.equal(root.querySelector(".options button"), now);
  mock.timers.tick(5000); a.equal(root.querySelector(".options"), null); a.match(root.textContent, /「ウソ」で締め切り/);
  ws.give({ ...mine({ state: "shown", answer: "lie", pick: "lie", counts: { lie: 3, true: 1 }, total: 4 }), me: { ...ME, score: 2, streak: 2 } }); a.match(root.textContent, /当たり！.*2連続/); a.equal(root.querySelector(".crowd-tag").dataset.state, "right"); a.match(root.querySelector(".score").textContent, /2点/);
}));
t("スマホ: 端末の番号は localStorage、だめなら Cookie に残し、手元の画面と同じ番号になる。どちらにも残せない時だけ、残せなかったと伝える", () => withPage(({ window, sockets, crowdPhone, deviceKey }) => {
  const at = { game: "liars-dice", room: ROOM }, open = () => { const root = window.document.createElement("main"); window.document.body.append(root); crowdPhone({ root, ...at }); return root; };
  const enter = (root) => { root.querySelector("input").value = "ゆき"; root.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true })); const ws = sockets.at(-1); ws.onopen(); return { ws, hello: ws.sent[0] }; };
  let browser = useBrowser(window); const plain = enter(open()).hello; a.equal(deviceKey(at), plain.key); a.equal("apart" in plain, false); a.deepEqual(browser.written, [], "localStorage に残せれば、Cookie は使わない"); browser.close();
  for (const storage of ["full", "denied"]) {
    browser = useBrowser(window, { storage }); const { hello } = enter(open()); a.equal(deviceKey(at), hello.key, storage); a.equal("apart" in hello, false); a.match(browser.written.at(-1), /; path=\/; max-age=\d+; samesite=lax; secure$/); const again = sockets.length; open(); a.equal(sockets.length, again + 1, "名前も残るので、聞き直さない"); browser.close();
    browser = useBrowser(window, { storage, cookies: false }); const root = open(), lost = enter(root); a.equal(lost.hello.apart, true); a.notEqual(deviceKey(at), lost.hello.key); a.equal(deviceKey({ ...at, key: key(5) }), key(5), "前に受け取った番号を渡せば、変わらない");
    lost.ws.give({ ...BASE, poll: { ...POLL, can: false, pick: null }, me: ME }); a.equal(root.querySelector(".options"), null); a.match(root.textContent, /点の付く質問には答えられません/);
    lost.ws.give({ ...BASE, poll: { ...POLL, id: "q2", points: false, can: true, pick: null }, me: ME }); a.equal(root.querySelectorAll(".options button").length, 2); browser.close();
  }
  browser = useBrowser(window); const slow = open(); window.localStorage.clear(); const other = deviceKey(at), { hello } = enter(slow); a.deepEqual([hello.key, "apart" in hello], [other, false], "名前を入れている間に、別のタブが番号を残したら、そちらに合わせる"); browser.close();
}));
t("スマホ: 入った後に保存を止められたら、点の付く質問が届いた時と画面を切り替えた時に気付いて、サーバーに伝える。残せるようになれば取り消し、名前を変えた時にも番号を残す", () => withPage(({ window, sockets, crowdPhone, deviceKey }) => {
  const at = { game: "liars-dice", room: ROOM }, root = window.document.createElement("main"), browser = useBrowser(window), turn = () => window.document.dispatchEvent(new window.Event("visibilitychange")); window.document.body.append(root); crowdPhone({ root, ...at });
  const submit = (name) => { root.querySelector("input").value = name; root.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true })); }; submit("ゆき"); const [ws] = sockets; ws.onopen(); const mine = ws.sent[0].key, give = (x) => ws.give({ ...BASE, poll: { ...POLL, ask: "x", can: true, pick: null, ...x }, me: ME });
  give(); turn(); a.equal(ws.sent.length, 1, "変わらなければ、何も送らない"); root.querySelector(".options button").click(); a.deepEqual(ws.sent.at(-1), { type: "pick", poll: "q", ask: "x", option: "lie" });
  browser.storage = "denied"; const other = deviceKey(at); a.notEqual(other, mine); give({ id: "q2" }); a.deepEqual(ws.sent.at(-1), { type: "device", also: [other] }, "手元が Cookie に残した番号"); a.equal(ws.sent.length, 3);
  browser.cookies = false; const [button] = root.querySelectorAll(".options button"); button.click(); a.deepEqual(ws.sent.at(-1), { type: "device", also: [other], apart: true }, "答えは送らない"); a.equal(root.querySelector(".options"), null); a.match(root.textContent, /点の付く質問には答えられません/);
  browser.cookies = true; turn(); a.deepEqual(ws.sent.at(-1), { type: "device", also: [other] }); browser.close();
  const plain = useBrowser(window, { storage: "denied", cookies: false }); ws.give({ ...BASE, me: ME }); turn(); a.equal(ws.sent.at(-1).apart, true); plain.cookies = true; root.querySelector(".rename").click(); submit("ゆうた"); a.deepEqual(ws.sent.slice(-2), [{ type: "device", also: [other] }, { type: "name", name: "ゆうた" }]); a.equal(deviceKey(at), mine); plain.close();
}));
t("スマホ: 同じ id で聞き直されたら、前の質問で押した答えを、選んだ形のまま残さない", () => withPage(({ window, sockets, crowdPhone }) => {
  const root = window.document.createElement("main"), give = (ask) => ws.give({ ...BASE, stay: { ...POLL, ask, points: false, can: true, pick: null }, me: ME }), pressed = () => [...root.querySelectorAll(".options button")].map((b) => b.getAttribute("aria-pressed")); window.document.body.append(root); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets;
  give("one"); root.querySelector(".options button").click(); give("one"); a.deepEqual(pressed(), ["true", "false"], "同じ質問なら、返事を待つ間も残る"); give("two"); a.deepEqual(pressed(), ["false", "false"]); root.querySelectorAll(".options button")[1].click(); a.deepEqual(ws.sent.map((m) => [m.ask, m.option]), [["one", "lie"], ["two", "true"]]);
}));
t("手元の番号（deviceSeat）:残せない間は apart を付ける。後から残せるようになれば、観客席が先に作った番号と両方を言う。手元が先なら、同じ番号になる", () => withPage(({ window, deviceKey, deviceSeat }) => {
  const at = { game: "liars-dice", room: ROOM }; let browser = useBrowser(window); const plain = deviceSeat(at), one = plain(); a.match(one, /^[\w-]{22}$/); a.equal(plain("ゆき"), one); a.equal(JSON.parse(window.localStorage.getItem(`arena-crowd-liars-dice-${ROOM}`)).name, "ゆき"); a.equal(deviceKey(at), one); browser.close();
  for (const storage of ["full", "denied"]) for (const heal of [(b) => { b.cookies = true; }, (b) => { b.storage = "ok"; }]) for (const phoneFirst of [true, false]) {
    browser = useBrowser(window, { storage, cookies: false }); const seat = deviceSeat(at), [mine, mark] = seat().split(","); a.equal(mark, "apart"); a.equal(seat(), `${mine},apart`, "残せない間も、番号は変わらない"); heal(browser);
    if (phoneFirst) { const phone = deviceKey(at); a.notEqual(phone, mine); for (let i = 0; i < 2; i++) a.equal(seat(), `${mine},${phone}`); } else { a.equal(seat(), mine); a.equal(deviceKey(at), mine); } browser.close();
  }
}));
t("スマホ: admit の鍵を渡した時は、鍵だと伝えて入り、この端末の番号としては残さない", () => withPage(({ window, sockets, crowdPhone }) => {
  crowdPhone({ root: window.document.createElement("main"), game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets; ws.onopen(); a.deepEqual(ws.sent, [{ type: "hello", role: "phone", key: key(1), name: "", issued: true }]); a.equal(window.localStorage.getItem(`arena-crowd-liars-dice-${ROOM}`), null);
}));
t("スマホ: 選び直せる回数を使い切ったら、届いていない答えを選んだように見せず、押せなくする", () => withPage(({ window, sockets, crowdPhone }) => {
  const root = window.document.createElement("main"), view = (x) => ({ ...BASE, poll: { ...POLL, can: true, pick: "lie", ...x }, me: ME }); window.document.body.append(root); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets, buttons = () => [...root.querySelectorAll(".options button")], pressed = () => buttons().map((b) => b.getAttribute("aria-pressed"));
  ws.give(view()); buttons()[1].click(); a.deepEqual(pressed(), ["false", "true"]); ws.give(view({ full: true })); a.deepEqual(pressed(), ["true", "false"], "サーバーが覚えている答えに戻る");
  a.ok(buttons().every((b) => b.disabled)); a.match(root.textContent, /回数を使い切りました/); const sent = ws.sent.length; buttons()[1].click(); a.equal(ws.sent.length, sent);
}));
t("スマホ: サーバーが断った時の番号ごとに理由を出し、つなぎ直さない。ただ切れた時は、つなぎ直す", () => withPage(({ window, sockets, crowdPhone }) => {
  for (const [code, text] of [[CLOSED.key, /この席には入れません/], [CLOSED.gone, /観客席は閉まりました/], [CLOSED.full, /満席です/], [1006, null]]) {
    const root = window.document.createElement("main"), page = crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }), before = sockets.length, ws = sockets.at(-1); ws.readyState = 3; ws.onclose({ code }); mock.timers.tick(20000);
    if (text) a.match(root.textContent, text); a.equal(sockets.length, before + (text ? 0 : 1), `${code}`); page.close();
  }
}));
t("スマホ: 声援は、1回目をすぐ送り、続きは2秒ぶんをまとめる", () => withPage(({ window, sockets, crowdPhone }) => {
  const root = window.document.createElement("main"); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets; ws.give({ ...BASE, cheer: { id: "go", title: "応援", options: YESNO, words: ["いけー！", "まもれ！"], of: null }, me: ME });
  a.equal(root.querySelector(".words"), null); root.querySelectorAll(".targets button")[1].click(); const tap = (i) => root.querySelectorAll(".words button")[i].click(); tap(0); a.deepEqual(ws.sent, [{ type: "cheer", id: "go", option: "true", hits: { 0: 1 } }]);
  for (let i = 0; i < 9; i++) tap(0); tap(1); a.equal(ws.sent.length, 1); mock.timers.tick(2000); a.deepEqual(ws.sent[1].hits, { 0: 9, 1: 1 }); mock.timers.tick(9000); a.equal(ws.sent.length, 2);
}));
t("声援: 人数が増えるほど長くまとめて送る。会場では、次が届くまでの間に散らして見せる", () => withPage(({ window, sockets, crowdPhone, crowdBoard }) => {
  const root = window.document.createElement("main"), view = (here) => ({ ...BASE, here, cheer: { id: "go", title: "応援", options: YESNO, words: ["いけー！"], of: null }, me: ME }); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets;
  for (const [here, ms] of [[5, 2000], [20, 8000], [200, 10000]]) { ws.give(view(here)); ws.sent.length = 0; (root.querySelector('.targets [aria-pressed="true"]') ?? root.querySelector(".targets button")).click(); const tap = () => root.querySelector(".words button").click(); tap(); tap(); a.equal(ws.sent.length, 1, "最初の1回はすぐ"); mock.timers.tick(ms - 100); a.equal(ws.sent.length, 1, `${here}人`); mock.timers.tick(100); a.equal(ws.sent.length, 2, `${here}人`); mock.timers.tick(10000); }
  const board = crowdBoard({ game: "liars-dice", room: ROOM }), tv = sockets[1]; window.document.body.append(board.seats); tv.give({ ...view(20), people: [{ id: 1, name: "客", here: true, score: 0, streak: 0 }] }); tv.onmessage({ data: JSON.stringify({ type: "cheer", id: "go", from: [{ id: 1, option: "lie", word: 0, n: 90 }] }) }); mock.timers.tick(6500); a.ok(board.seats.querySelector(".fly"), "6秒たっても、まだ続いている"); mock.timers.tick(1500); mock.timers.tick(1300); a.equal(board.seats.querySelector(".fly"), null);
}));
t("スマホ: ためている間に応援先が替わったら、前の声援は送らない", () => withPage(({ window, sockets, crowdPhone }) => {
  const root = window.document.createElement("main"), pad = (id) => ({ ...BASE, cheer: { id, title: id, options: YESNO, words: ["いけー！"], of: null }, me: ME }); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); const [ws] = sockets; ws.give(pad("one")); root.querySelector(".targets button").click(); const tap = () => root.querySelector(".words button").click();
  const sent = () => ws.sent.map((m) => [m.id, m.hits[0]]); tap(); tap(); tap(); ws.give(pad("two")); tap(); a.deepEqual(sent(), [["one", 1], ["two", 1]], "新しい相手への1回目は、すぐ送る"); tap(); ws.give(pad("three")); mock.timers.tick(9000); a.equal(ws.sent.length, 2);
  tap(); tap(); ws.give({ ...pad("three"), cheer: null }); ws.give(pad("three")); mock.timers.tick(9000); a.deepEqual(sent().slice(2), [["three", 1]], "いったん片付けたら、同じ id でも前の声援は残らない");
}));
t("会場: 応援先が替わったら、前の声援の残りは出さない", () => withPage(({ window, sockets, crowdBoard }) => {
  const board = crowdBoard({ game: "liars-dice", room: ROOM }), [tv] = sockets, view = (id) => ({ ...BASE, here: 20, people: [{ id: 1, name: "客", here: true, score: 0, streak: 0 }], cheer: { id, title: "応援", options: YESNO, words: ["いけー！"], of: null } }), cheer = (id) => tv.onmessage({ data: JSON.stringify({ type: "cheer", id, from: [{ id: 1, option: "lie", word: 0, n: 24 }] }) }), flying = () => board.seats.querySelectorAll(".fly").length;
  window.document.body.append(board.seats); tv.give(view("one")); cheer("one"); mock.timers.tick(1000); a.ok(flying()); tv.give(view("two")); mock.timers.tick(1300); mock.timers.tick(1300); a.equal(flying(), 0); cheer("two"); mock.timers.tick(500); a.ok(flying()); board.close(); mock.timers.tick(1300); mock.timers.tick(1300); a.equal(flying(), 0);
}));
t("会場: 名札は、伏せている間は答えを出さず、作り直さずにめくる。9人からは割合の帯も出す", () => withPage(({ window, sockets, crowdBoard }) => {
  const heard = [], board = crowdBoard({ game: "liars-dice", room: ROOM, oncheer: (x) => heard.push(x.word) }), [ws] = sockets; window.document.body.append(board.el, board.seats, board.join); a.ok(board.join.querySelector("svg.qr"));
  const crowd = (n, x) => ({ ...BASE, here: n, people: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `客${i + 1}`, here: true, score: 0, streak: i ? 1 : 3 })), poll: { ...POLL, done: [1, 2], cannot: [], picks: null, ...x } });
  ws.give(crowd(4)); const tags = () => [...board.el.querySelectorAll(".crowd-tag")], first = tags()[0]; a.deepEqual(tags().map((x) => x.dataset.state), ["done", "done", "wait", "wait"]); a.doesNotMatch(board.el.querySelector(".tags").textContent, /ウソ|本当/);
  ws.give(crowd(4, { state: "shown", answer: "lie", picks: { 1: "lie", 2: "true" }, counts: { lie: 1, true: 1 }, total: 2 })); a.equal(tags()[0], first); a.deepEqual(tags().map((x) => x.dataset.state), ["right", "wrong", "flip", "flip"]); a.match(first.textContent, /3連続 正解/); a.equal(board.el.querySelector(".band").hidden, true);
  ws.give(crowd(9, { state: "flipped", picks: { 1: "lie", 2: "true" }, counts: { lie: 1, true: 1 }, total: 2 })); a.equal(board.el.querySelector(".band").hidden, false); a.match(board.el.querySelector(".band").textContent, /ウソ50%本当50%/);
  ws.give({ ...crowd(2), poll: null, cheer: { id: "go", title: "応援", options: YESNO, words: ["いけー！"], of: null } }); a.equal(board.el.hidden, true); ws.onmessage({ data: JSON.stringify({ type: "cheer", id: "go", from: [{ id: 2, option: "lie", word: 0, n: 3 }] }) }); mock.timers.tick(700); a.ok(board.seats.querySelectorAll(".fly").length); a.deepEqual(heard, ["いけー！"]);
}));
