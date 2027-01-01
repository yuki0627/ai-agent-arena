// 観客席の共通部品（worker/crowd/ と site/crowd.js）
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { FakeContext } from "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品も、ここで入る
import "./site-modules.js";

const { CrowdRoom, CLOSED, KEEP_MS } = await import("../worker/crowd/room.js"), { crowdOf } = await import("../worker/crowd/index.js"), { default: arena } = await import("../worker/index.js");
const ROOM = "r".repeat(22), PATH = `/crowd/liars-dice/${ROOM}`, key = (n) => String(n).padStart(22, "k"), YESNO = [{ id: "lie", label: "ウソ" }, { id: "true", label: "本当" }];

function makeCrowd() {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2027, 0, 9, 4) });
  const ctx = new FakeContext(), env = { ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) } }; let obj = new CrowdRoom(ctx, env);
  env.CROWD_ROOM = { getByName: (name) => { a.equal(name, `liars-dice:${ROOM}`); return new Proxy({}, { get: (_, m) => (...x) => obj[m](...x) }); } };
  const visit = (path, headers) => arena.fetch(new Request(`https://arena.test${path}`, { headers }), env);
  const say = (ws, m) => obj.webSocketMessage(ws.peer, typeof m === "string" ? m : JSON.stringify(m));
  const open = async (hello) => { const ws = (await visit(`/ws${PATH}`, { upgrade: "websocket" })).webSocket; await say(ws, { type: "hello", ...hello }); return ws; };
  const tick = (ms = 200) => mock.timers.tick(ms), last = (ws, type = "state") => ws.received.filter((m) => m.type === type).at(-1), view = (ws) => { tick(); return last(ws).view; };
  // サーバーが入れ替わると、メモリと一緒に、動いていたタイマーも消える。代用品では自分で止めないと、古い方が予約していた配信が後から動き、点を付ける前の古い状態をスマホへ送ってしまう
  const restart = () => { for (const id of [obj.sending, obj.cheering, obj.aiming]) clearTimeout(id); obj = new CrowdRoom(ctx, env); };
  return { ctx, env, crowd: crowdOf(env, "liars-dice", ROOM), visit, say, open, tick, last, view, phone: (n, name = `客${n}`) => open({ role: "phone", key: key(n), name }), screen: () => open({ role: "screen", key: obj.meta.screen }), pick: (ws, poll, option) => say(ws, { type: "pick", poll, option }), restart, get obj() { return obj; } };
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
t("締め切り: closedAt は、実際に締め切った時刻。後でもう一度呼んでも、休止の後でも変わらない。時間切れの後に呼んだ時は、時間切れの時刻", async () => {
  const c = makeCrowd(), at = async (id, x) => (await c.crowd.close(id, x)).closedAt; await c.crowd.setup(); await c.crowd.ask({ id: "q", title: "?", options: YESNO, stay: true }); c.tick(700);
  const first = Date.now(); a.equal(await at("q"), first); c.tick(3000); a.equal(await at("q", { flip: true }), first); c.restart(); a.equal(await at("q"), first, "休止の後");
  await c.crowd.ask({ id: "short", title: "?", options: YESNO, ms: 1000 }); const until = Date.now() + 1000; c.tick(5000); a.equal(await at("short"), until);
});
t("正解: by より後に受け付けた答えは、休止をはさんでも、無かったことにし、間に合った最後の答えに戻す。同じ答えを押し直しただけなら、最初の時刻のまま。締め切りが届いていなくてもよい", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [p1, p2, p3] = [await c.phone(1), await c.phone(2), await c.phone(3)]; await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true });
  await c.pick(p1, "q", "lie"); await c.pick(p3, "q", "true"); c.tick(1000); const by = Date.now(); c.tick(500); await c.pick(p1, "q", "lie"); await c.pick(p2, "q", "lie"); await c.pick(p3, "q", "lie"); c.restart();
  a.deepEqual((await c.crowd.show("q", "lie", { by })).counts, { lie: 1, true: 1 }); a.deepEqual([p1, p2, p3].map((p) => c.view(p).me.score), [1, 0, 0]); a.deepEqual([p1, p2, p3].map((p) => c.view(p).poll.pick), ["lie", null, "true"]);
  c.restart(); a.deepEqual((await c.crowd.show("q", "lie")).counts, { lie: 1, true: 1 }, "休止の後に、除いた答えが戻っている");
});
t("正解: 間に合った答えが当たりなら、by の後に何度選び直しても点は残る。by までに選び直した時は、その最後の答えで決まる", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [p1, p2, p3] = [await c.phone(1), await c.phone(2), await c.phone(3)]; await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true });
  await c.pick(p1, "q", "lie"); await c.pick(p2, "q", "lie"); await c.pick(p3, "q", "true"); c.tick(500); await c.pick(p2, "q", "true"); await c.pick(p3, "q", "lie"); c.tick(500); const by = Date.now(); c.tick(500);
  for (const x of ["true", "lie", "true"]) await c.pick(p1, "q", x); await c.pick(p2, "q", "lie"); await c.pick(p3, "q", "true"); c.restart();
  await c.crowd.show("q", "lie", { by }); a.deepEqual([p1, p2, p3].map((p) => c.view(p).poll.pick), ["lie", "true", "lie"]); a.deepEqual([p1, p2, p3].map((p) => c.view(p).me.score), [1, 0, 1]);
});
t("正解: mark で時刻を先に知らせておけば、その後に何度選び直しても、休止をはさんでも、間に合った最後の答えに戻す。受付は続き、スマホには出ない", async () => {
  const c = makeCrowd(); await c.crowd.setup(); a.equal(await c.crowd.mark("none", 1), null); const p = await c.phone(1); await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true }); await c.pick(p, "q", "true"); c.tick(500); await c.pick(p, "q", "lie"); c.tick(500);
  const by = Date.now(); a.equal(await c.crowd.mark("q", by), true); await c.crowd.mark("q", by + 60000); a.equal("by" in c.view(p).poll, false); // 2度目の時刻は使わない
  for (let i = 0; i < 40; i++) { c.tick(500); if (i === 20) c.restart(); await c.pick(p, "q", i % 2 ? "lie" : "true"); } await c.pick(p, "q", "true"); a.deepEqual([c.view(p).poll.state, c.view(p).poll.pick], ["open", "true"]);
  await c.crowd.show("q", "lie", { by }); a.deepEqual([c.view(p).poll.pick, c.view(p).me.score], ["lie", 1]);
});
t("聞き直し: keep を書けば、同じ id の答えと締め切りが、休止や片付けをはさんでも続く。書かなければ、今までどおり前の答えを消して新しく聞く", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const p = await c.phone(1), ask = (x) => c.crowd.ask({ id: "fan", title: "?", options: YESNO, stay: true, ...x }), now = () => { const { stay } = c.view(p); return stay && [stay.id, stay.state, stay.pick]; };
  a.deepEqual(await ask({ keep: true }), { here: 1, total: 1 }); a.deepEqual(now(), ["fan", "open", null], "まだ無ければ、ふつうに聞く"); await c.pick(p, "fan", "lie");
  a.deepEqual(await ask({ keep: true }), { here: 1, total: 1 }); a.deepEqual(now(), ["fan", "open", "lie"]); c.restart(); await ask({ keep: true }); a.deepEqual(now(), ["fan", "open", "lie"], "休止の後");
  await c.crowd.clear("fan"); a.equal(now(), null); await ask({ keep: true }); a.deepEqual(now(), ["fan", "open", "lie"], "片付けた後"); await c.crowd.close("fan"); await ask({ keep: true }); a.deepEqual(now(), ["fan", "closed", "lie"], "締め切った物を、開き直している");
  await ask(); a.deepEqual(now(), ["fan", "open", null], "keep が無ければ、新しく聞く"); await c.pick(p, "fan", "lie"); await ask({ keep: false }); a.deepEqual(now(), ["fan", "open", null]);
  await c.pick(p, "fan", "lie"); await ask({ id: "fan-2", keep: true }); a.deepEqual(now(), ["fan-2", "open", null], "別の id なら、入れ替える"); await ask({ keep: true }); a.deepEqual(now(), ["fan", "open", null]);
});
t("聞いたか確かめる: has は、質問があれば true、なければ false。届かなければ null。受付も答えも変えない", async () => {
  mock.method(console, "warn", () => {}); const c = makeCrowd(); a.equal(await c.crowd.has("fan"), false, "setup の前"); await c.crowd.setup(); a.equal(await c.crowd.has("fan"), false); const p = await c.phone(1);
  await c.crowd.ask({ id: "fan", title: "?", options: YESNO, stay: true }); await c.pick(p, "fan", "lie"); a.equal(await c.crowd.has("fan"), true); a.equal(await c.crowd.has("fan-2"), false); c.restart(); a.equal(await c.crowd.has("fan"), true, "休止の後");
  const { stay } = c.view(p); a.deepEqual([stay.state, stay.pick], ["open", "lie"]); a.equal(await crowdOf({ CROWD_ROOM: { getByName: () => ({ has: async () => { throw new Error("x"); } }) } }, "g", ROOM).has("fan"), null);
});
t("保存: 答えの時刻を残す前に作られた観客席も、そのまま使える。時刻の分からない答えは、締め切った時刻で見る", async () => {
  const c = makeCrowd(); await c.crowd.setup(); const [p1, p2] = [await c.phone(1), await c.phone(2)], old = () => { c.ctx.db.exec("ALTER TABLE pick DROP COLUMN at"); c.restart(); };
  await c.crowd.ask({ id: "q", title: "?", options: YESNO, points: true }); await c.pick(p1, "q", "lie"); old(); await c.pick(p2, "q", "lie"); const { closedAt } = await c.crowd.close("q"); a.equal((await c.crowd.show("q", "lie", { by: closedAt })).total, 2); a.deepEqual([p1, p2].map((p) => c.view(p).me.score), [1, 1]);
  await c.crowd.ask({ id: "q2", title: "?", options: YESNO, points: true }); await c.pick(p1, "q2", "lie"); old(); c.tick(1000); const late = (await c.crowd.close("q2")).closedAt; a.equal((await c.crowd.show("q2", "lie", { by: late - 1 })).total, 0);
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
