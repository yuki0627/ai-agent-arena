// 観客席に、ゲームが後から足せる指定（見た目・QRコードの行き先・投票で決まった物・応援先）。書かなければ、前と同じ動きになること。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { JSDOM } from "jsdom";
import { FakeContext } from "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品も、ここで入る
import "./site-modules.js";
import { GAMES } from "../games/registry.js";
import { assemble, crowdPage } from "../scripts/assemble.js";
import { LOOKS } from "../site/crowd/looks.js";

const { CrowdRoom } = await import("../worker/crowd/room.js"), { crowdOf } = await import("../worker/crowd/index.js"), { default: arena } = await import("../worker/index.js"), { qrSvg } = await import("../site/qr.js");
const ROOM = "r".repeat(22), PATH = `/crowd/liars-dice/${ROOM}`, key = (n) => String(n).padStart(22, "k");
const MEN = ["a", "b", "c"].map((id) => ({ id, label: `${id}番` })), CHEER = { id: "go-1", title: "応援", options: MEN, words: ["いけー！"] };

/* ---------- サーバー ---------- */
async function makeCrowd() {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2027, 0, 9, 4) });
  const ctx = new FakeContext(), env = { ASSETS: { fetch: async (r) => new Response(`page ${new URL(r.url).pathname}`) } }; let obj = new CrowdRoom(ctx, env);
  env.CROWD_ROOM = { getByName: () => new Proxy({}, { get: (_, m) => (...x) => obj[m](...x) }) };
  const visit = (at, headers) => arena.fetch(new Request(`https://arena.test${at}`, { headers }), env), say = (ws, m) => obj.webSocketMessage(ws.peer, JSON.stringify(m));
  const open = async (hello) => { const ws = (await visit(`/ws${PATH}`, { upgrade: "websocket" })).webSocket; await say(ws, { type: "hello", ...hello }); return ws; };
  const view = (ws) => { mock.timers.tick(300); return ws.received.filter((m) => m.type === "state").at(-1).view; }, crowd = crowdOf(env, "liars-dice", ROOM); await crowd.setup({ title: "ゲーム" });
  return { ctx, crowd, visit, view, open, phone: (n) => open({ role: "phone", key: key(n), name: `客${n}` }), screen: () => open({ role: "screen", key: obj.meta.screen }), say, pick: (ws, poll, option) => say(ws, { type: "pick", poll, option }), cheer: (ws, id, option) => say(ws, { type: "cheer", id, option, turn: obj.meta.cheer?.carry === false ? obj.meta.turn : undefined, hits: { 0: 1 } }), saved: () => JSON.parse(ctx.storage.sql.exec("SELECT data FROM meta WHERE id = 1").toArray()[0].data), restart() { obj = new CrowdRoom(ctx, env); } };
}
t.afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

t("指定なし: スマホへ送る声援と結果に、足した項目は載らない", async () => {
  const c = await makeCrowd(), p = await c.phone(1); await c.crowd.ask({ id: "q", title: "?", options: MEN, points: true }); await c.pick(p, "q", "a"); await c.crowd.show("q", "a"); await c.crowd.cheer(CHEER);
  const { cheer, me, poll } = c.view(p); a.deepEqual(Object.keys(cheer).sort(), ["id", "of", "options", "title", "words"]); a.equal("to" in me, false); a.equal("vote" in poll, false); a.equal(me.score, 1);
});
t("投票で決まった物: 点も、続けて当てた数も動かさない", async () => {
  const c = await makeCrowd(), [p, q] = [await c.phone(1), await c.phone(2)];
  await c.crowd.ask({ id: "quiz", title: "?", options: MEN, points: true }); await c.pick(p, "quiz", "a"); await c.pick(q, "quiz", "a"); await c.crowd.show("quiz", "a");
  await c.crowd.ask({ id: "drop", title: "何を落とす？", options: MEN, points: true }); await c.pick(p, "drop", "b"); await c.pick(q, "drop", "c"); a.deepEqual((await c.crowd.show("drop", "b", { vote: true })).counts, { a: 0, b: 1, c: 1 });
  for (const ws of [p, q]) { const v = c.view(ws); a.deepEqual([v.me.score, v.me.streak, v.poll.vote, v.poll.answer, v.poll.counts.b], [1, 1, true, "b", 1]); }
  c.restart(); a.equal(c.view(await c.screen()).poll.vote, true, "作り直しても残る");
});
t("応援先: 会場の画面を開き直しても、サーバーが作り直されても戻らない。同じ相手なら、2度は書かない", async () => {
  const c = await makeCrowd(), p = await c.phone(1); await c.phone(2); await c.crowd.cheer(CHEER); const to = async () => c.view(await c.screen()).people.map((x) => x.to);
  a.deepEqual(await to(), [null, null]); await c.cheer(p, "go-1", "b"); a.deepEqual(await to(), ["b", null]);
  const sql = mock.method(c.ctx.storage.sql, "exec"); await c.cheer(p, "go-1", "b"); a.equal(sql.mock.callCount(), 0); sql.mock.restore();
  c.restart(); a.deepEqual(await to(), ["b", null]);
  await c.crowd.cheer({ ...CHEER, options: MEN.filter((x) => x.id !== "b") }); a.deepEqual(await to(), ["b", null], "相手が減って、同じ id で出し直しても続く"); await c.cheer(p, "go-1", "c"); a.deepEqual(await to(), ["c", null]);
  await c.crowd.cheer({ ...CHEER, id: "go-2" }); a.deepEqual(await to(), [null, null], "次の声援には残さない"); await c.cheer(p, "go-2", "a");
  await c.crowd.cheer(null); a.equal("to" in c.view(await c.screen()).people[0], false); await c.crowd.cheer({ ...CHEER, id: "go-2" }); a.deepEqual(await to(), [null, null], "片付けた後は、同じ id でも残さない");
});
t("応援先: start に書いた質問で選んだ相手から始まり、後で替えられる。替えた相手は、開き直しても続く", async () => {
  const c = await makeCrowd(), [p, q] = [await c.phone(1), await c.phone(2)], pad = { ...CHEER, start: "fan" };
  await c.crowd.ask({ id: "fan", title: "推しは？", options: MEN, stay: true, secret: false }); await c.pick(p, "fan", "a"); await c.crowd.close("fan", { flip: true }); await c.crowd.cheer(pad);
  a.deepEqual([c.view(p).me.to, c.view(q).me.to, c.view(p).cheer.carry], ["a", null, false]); const tv = await c.screen(); a.deepEqual(c.view(tv).people.map((x) => x.to), ["a", null]);
  await c.cheer(p, "go-1", "c"); await c.cheer(q, "go-1", "b"); a.deepEqual([c.view(await c.phone(1)).me.to, c.view(await c.screen()).people.map((x) => x.to)], ["c", ["c", "b"]]);
  await c.crowd.ask({ id: "fan2", title: "推しは？", options: MEN, stay: true, secret: false }); await c.pick(p, "fan2", "b"); await c.crowd.cheer({ ...CHEER, id: "go-2", start: "fan2" }); a.deepEqual([c.view(p).me.to, c.view(q).me.to], ["b", null], "次の試合は、新しい推しから");
});
t("応援先: start の質問がまだ伏せられている間は、声援から答えが漏れないよう、ボタンを出さず、届いても捨てる", async () => {
  const c = await makeCrowd(), p = await c.phone(1), tv = await c.screen(); await c.crowd.ask({ id: "fan", title: "推しは？", options: MEN, stay: true }); await c.pick(p, "fan", "a"); await c.crowd.cheer({ ...CHEER, start: "fan" });
  a.equal(c.view(p).cheer, null); await c.cheer(p, "go-1", "a"); mock.timers.tick(1000); a.equal(tv.received.some((m) => m.type === "cheer"), false); a.equal("to" in c.view(tv).people[0], false);
  await c.crowd.close("fan", { flip: true }); a.equal(c.view(p).cheer.id, "go-1"); await c.crowd.cheer({ ...CHEER, start: "nothing" }); a.deepEqual([c.view(p).cheer.id, c.view(p).me.to], ["go-1", null], "質問がなければ、選ぶ所から");
  await a.rejects(c.crowd.cheer({ ...CHEER, of: "fan", start: "fan" }), TypeError);
});
t("応援先: この指定が無かった頃に保存した部屋でも、声援を送れて、同じ id で出し直せる", async () => {
  const c = await makeCrowd(), p = await c.phone(1), tv = await c.screen(); await c.crowd.cheer(CHEER);
  const [{ data }] = c.ctx.storage.sql.exec("SELECT data FROM meta WHERE id = 1").toArray(), { turn, began, ...old } = JSON.parse(data); a.equal(turn, 1); c.ctx.storage.sql.exec("INSERT OR REPLACE INTO meta (id, data) VALUES (1, ?)", JSON.stringify(old)); c.restart();
  await c.crowd.cheer(CHEER); await c.cheer(p, "go-1", "b"); mock.timers.tick(300); a.equal(tv.received.at(-1).type, "cheer"); a.equal(c.view(await c.screen()).people[0].to, "b");
});
t("応援先: start の質問が別の質問と入れ替わっても、始まりの相手は残る。伏せたまま消えた答えは出さない", async () => {
  const c = await makeCrowd(), p = await c.phone(1), ask = (id, x) => c.crowd.ask({ id, title: "?", options: MEN, ...x }), to = () => c.view(p).me.to;
  await ask("fan", { secret: false }); await c.pick(p, "fan", "a"); await c.crowd.cheer({ ...CHEER, start: "fan" }); await ask("other"); await c.crowd.clear("other"); a.equal(to(), "a"); c.restart(); a.equal(to(), "a");
  await c.crowd.cheer({ ...CHEER, id: "go-2", start: "fan" }); a.equal(to(), null, "次の声援には残さない");
  await ask("secret"); await c.pick(p, "secret", "c"); await c.crowd.cheer({ ...CHEER, id: "go-3", start: "secret" }); await ask("other"); await c.crowd.clear("other"); a.equal(to(), null);
});
t("応援先: 満席で席を空けても、始まりの相手が残っている人の席は、別の人に渡さない", async () => {
  const c = await makeCrowd(), last = []; for (let n = 1; n <= 260; n++) last.push(await c.phone(n)); const p = last.at(-1);
  await c.crowd.ask({ id: "fan", title: "?", options: MEN, secret: false }); await c.pick(p, "fan", "a"); await c.crowd.cheer({ ...CHEER, start: "fan" }); await c.crowd.ask({ id: "other", title: "?", options: MEN }); await c.crowd.clear("other");
  p.peer.close(1000); a.equal((await c.phone(999)).received.some((m) => m.type === "state"), false); last[0].peer.close(1000); const next = c.view(await c.phone(998)); a.deepEqual([next.me.name, next.me.to], ["客998", null]);
});
t("声援: 同じ id で出し直しても、送る前の声援は会場に届く。いなくなった相手、送れなくなった人、伏せた答えへの分は届かない", async () => {
  const c = await makeCrowd(), { key: mine } = await c.crowd.admit({ who: "x", name: "出場者" }), p = await c.phone(1), q = await c.open({ role: "phone", key: mine }), tv = await c.screen(), got = () => { mock.timers.tick(300); const from = tv.received.filter((m) => m.type === "cheer").flatMap((m) => m.from.map((x) => x.option)); tv.received.length = 0; return from; };
  await c.crowd.cheer(CHEER); await c.cheer(p, "go-1", "a"); await c.cheer(p, "go-1", "b"); await c.crowd.cheer({ ...CHEER, options: MEN.slice(1) }); a.deepEqual(got(), ["b"], "倒れた a の分だけを捨てる");
  await c.crowd.cheer(CHEER); await c.cheer(p, "go-1", "b"); await c.cheer(p, "go-1", "a"); await c.crowd.cheer({ ...CHEER, options: MEN.slice(1) }); a.deepEqual(got(), [], "最後に応援した a が倒れたら、前の b の分も捨てる"); a.equal(c.view(await c.screen()).people.find((x) => x.name === "客1").to, "a"); await c.crowd.cheer(CHEER);
  await c.cheer(p, "go-1", "c"); await c.cheer(q, "go-1", "b"); await c.crowd.cheer({ ...CHEER, except: ["x"] }); a.deepEqual(got(), ["c"]);
  await c.cheer(p, "go-1", "a"); await c.crowd.cheer({ ...CHEER, id: "go-2" }); a.deepEqual(got(), [], "次の声援には混ざらない");
  await c.crowd.ask({ id: "hidden", title: "?", options: MEN }); await c.cheer(p, "go-2", "a"); await c.crowd.cheer({ ...CHEER, id: "go-2", of: "hidden" }); a.deepEqual(got(), []);
  const fan = () => c.crowd.ask({ id: "fan", title: "?", options: MEN, secret: false }), pad = { ...CHEER, id: "go-3", of: "fan" }; await fan(); await c.pick(p, "fan", "a"); await c.crowd.cheer(pad); await c.cheer(p, "go-3", "a"); await fan(); await c.crowd.cheer(pad); a.deepEqual(got(), [], "同じ名前で聞き直したら、前の答えへの分は届かない");
});
t("声援: of の質問を同じ名前で聞き直すと、スマホに届く印が変わる。声援を出し直しただけ、サーバーが作り直されただけでは変わらない", async () => {
  const c = await makeCrowd(), p = await c.phone(1), fan = () => c.crowd.ask({ id: "fan", title: "?", options: MEN, secret: false }), pad = { ...CHEER, of: "fan" }, mark = () => c.view(p).cheer.ask;
  await fan(); await c.pick(p, "fan", "a"); await c.crowd.cheer(pad); const first = mark(); a.ok(first); await c.crowd.cheer({ ...pad, options: MEN.slice(0, 2) }); a.equal(mark(), first); c.restart(); await c.crowd.cheer(pad); a.equal(mark(), first);
  await fan(); const second = mark(); a.ok(second); a.notEqual(second, first); await c.pick(p, "fan", "a"); await c.crowd.cheer(pad); a.equal(mark(), second);
});
t("応援先: 同じ id のまま start から of に替えても、伏せた答えのボタンは、めくるまで出ない", async () => {
  const c = await makeCrowd(), p = await c.phone(1), ask = (id, x) => c.crowd.ask({ id, title: "?", options: MEN, ...x }); await ask("fan", { secret: false }); await c.pick(p, "fan", "a"); await c.crowd.cheer({ ...CHEER, start: "fan" });
  await ask("hidden"); await c.pick(p, "hidden", "b"); await c.crowd.cheer({ ...CHEER, of: "hidden" }); a.equal(c.view(p).cheer, null); await c.crowd.close("hidden", { flip: true }); a.equal(c.view(p).me.fan, "b");
});
t("応援先: start と同じ名前で聞き直しても、前の答えと混ざらない。片付けると、始まりの相手も消える", async () => {
  const c = await makeCrowd(), [p, q] = [await c.phone(1), await c.phone(2)], ask = () => c.crowd.ask({ id: "fan", title: "?", options: MEN, secret: false }), to = () => [p, q].map((x) => c.view(x).me.to);
  for (const end of [() => c.crowd.cheer(null), () => c.crowd.clear(), () => c.crowd.reset()]) {
    await ask(); await c.pick(p, "fan", "a"); await c.crowd.cheer({ ...CHEER, start: "fan" }); await ask(); await c.pick(p, "fan", "b"); await c.pick(q, "fan", "c"); a.deepEqual(to(), ["a", null]); await c.crowd.ask({ id: "fan", title: "?", options: MEN }); await c.pick(p, "fan", "b"); await c.crowd.close("fan"); await c.crowd.clear("fan"); a.deepEqual(to(), ["a", null], "伏せたまま片付けても、声援は続く"); a.deepEqual(c.saved().began, { 1: "a" }); await end(); a.equal(c.saved().began, null);
  }
});
t("応援先: 替え続けても、保存は最初の1回と、10秒に1回まで。最後の相手が残る。会場にも、最後の相手が最後に届く", async () => {
  const c = await makeCrowd(), p = await c.phone(1), tv = await c.screen(); await c.crowd.cheer(CHEER); mock.timers.tick(300); const sql = mock.method(c.ctx.storage.sql, "exec");
  for (const x of ["a", "b", "a"]) await c.cheer(p, "go-1", x); mock.timers.tick(300); a.deepEqual(tv.received.at(-1).from.map((x) => [x.option, x.n]), [["b", 1], ["a", 2]]);
  for (let i = 0; i < 8; i++) { mock.timers.tick(1000); await c.cheer(p, "go-1", "bc"[i % 2]); } a.equal(sql.mock.callCount(), 1); mock.timers.tick(2000); a.equal(sql.mock.callCount(), 2); sql.mock.restore();
  c.restart(); a.equal(c.view(await c.screen()).people[0].to, "c");
});
t("応援先: 片付けて同じ id で出し直した後に、前の回の声援が届いても数えない", async () => {
  const c = await makeCrowd(), p = await c.phone(1), pad = { ...CHEER, carry: false }; await c.crowd.cheer(pad); const { turn } = c.view(p).cheer; await c.crowd.cheer(null); await c.crowd.cheer(pad); a.equal(c.view(p).cheer.turn, turn + 1);
  const send = (n) => c.say(p, { type: "cheer", id: "go-1", option: "a", turn: n, hits: { 0: 1 } }); for (const old of [turn, undefined]) { await send(old); a.equal(c.view(await c.screen()).people[0].to, null); } await send(turn + 1); a.equal(c.view(await c.screen()).people[0].to, "a");
  await c.crowd.cheer(null); await c.crowd.cheer(CHEER); await send(turn + 1); a.equal(c.view(await c.screen()).people[0].to, null, "次が指定なしでも混ざらない"); await send(undefined); a.equal(c.view(await c.screen()).people[0].to, "a");
});

/* ---------- 見た目 ---------- */
t("見た目: game.js に crowd を書いたゲームは、共通の側の見た目より優先して、共通の CSS の後に、自分の CSS を読むページになる", async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "arena-")), [first, ...rest] = GAMES.map((g) => ({ ...g, crowd: undefined }));
  try {
    const pages = () => fs.readdirSync(path.join(out, "crowd")).filter((x) => x.endsWith(".html")).sort(), looks = Object.keys(LOOKS).map((x) => `${x}.html`).sort();
    assemble(out, [first, ...rest]); a.deepEqual(pages(), looks);
    for (const [id, look] of Object.entries(LOOKS)) { const html = fs.readFileSync(path.join(out, "crowd", `${id}.html`), "utf8"); a.ok(html.includes(`href="${look.css}"`) && html.includes(`content="${look.theme}"`), id); a.ok(fs.existsSync(path.join(out, look.css)), look.css); }
    assemble(out, [{ ...first, crowd: { css: "style.css", theme: "#123456" } }, ...rest]); a.deepEqual(pages(), [...new Set([...looks, `${first.id}.html`])].sort());
    const doc = new JSDOM(fs.readFileSync(path.join(out, "crowd", `${first.id}.html`), "utf8")).window.document, css = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((x) => x.getAttribute("href"));
    a.deepEqual(css.slice(-2), ["/crowd.css", `/games/${first.id}/style.css`]); a.equal(doc.title, `${first.title} ─ 観客席 ─ AI AGENT ARENA`); a.equal(doc.querySelector('meta[name="theme-color"]').content, "#123456"); a.ok(doc.querySelector('script[src="/crowd-page.js"]'));
    a.throws(() => assemble(out, [{ ...first, crowd: { css: "nothing.css" } }]), /nothing\.css/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
  for (const crowd of [{}, { css: "a.png" }, { css: "../../kijo/public/a.css" }, { css: "/a.css" }, { css: "a.css?x.css" }, { css: "a%2f.css" }, { css: "" }, { css: "a.css", theme: "red" }]) a.throws(() => crowdPage(fs.readFileSync(new URL("../site/crowd.html", import.meta.url), "utf8"), { id: "x", title: "x", crowd }), /crowd/);
});
t("見た目: 入口は、見た目を決めたゲームにはそのページを、決めていないゲームには共通のページを返す", async () => {
  const c = await makeCrowd(), game = GAMES.find((g) => g.id === "liars-dice"), before = game.crowd, look = LOOKS["liars-dice"], page = async () => (await c.visit(PATH)).text();
  try { delete game.crowd; a.equal(await page(), "page /crowd/liars-dice"); delete LOOKS["liars-dice"]; a.equal(await page(), "page /crowd"); game.crowd = { css: "x.css" }; a.equal(await page(), "page /crowd/liars-dice"); } finally { LOOKS["liars-dice"] = look; if (before) game.crowd = before; else delete game.crowd; }
});

/* ---------- 画面 ---------- */
async function withPage(run) {
  const { window } = new JSDOM("<!doctype html><body>", { url: `https://arena.test${PATH}` }), saved = {}, sockets = [];
  class Socket { constructor() { this.readyState = 1; this.sent = []; sockets.push(this); } send(x) { if (x !== "ping") this.sent.push(JSON.parse(x)); } close() { this.readyState = 3; } give(view) { this.onmessage({ data: JSON.stringify({ type: "state", view }) }); } }
  for (const [k, v] of Object.entries({ window, document: window.document, localStorage: window.localStorage, location: window.location, WebSocket: Socket })) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  try { await run({ window, sockets, ...(await import("../site/crowd.js")) }); } finally { mock.timers.reset(); for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
}
const BASE = { title: "ゲーム", join: true, here: 1, cheer: null, poll: null, stay: null }, ME = { id: 1, name: "ゆき", fixed: false, score: 0, streak: 3, fan: null };
const POLL = { id: "drop", title: "何を落とす？", note: "説明", options: MEN, state: "shown", vote: true, points: false, ms: 5000, left: 0, total: 3, counts: { a: 1, b: 2, c: 0 }, answer: "b" };
const sit = ({ window, sockets, crowdPhone }) => { const root = window.document.createElement("main"); window.document.body.append(root); crowdPhone({ root, game: "liars-dice", room: ROOM, key: key(1) }); return [root, sockets.at(-1)]; };

t("スマホ: 投票で決まった物は、当たり・はずれ・正解と言わずに見せる", () => withPage((page) => {
  const [root, ws] = sit(page), show = (pick, x) => { ws.give({ ...BASE, poll: { ...POLL, can: true, pick, ...x }, me: ME }); a.doesNotMatch(root.textContent, /当たり|はずれ|正解|見事|連続/); a.equal(root.querySelector(".ask.right, .ask.wrong"), null); return root.querySelector(".ask").textContent; };
  a.match(show("b"), /「b番」に決まりました.*あなたが選んだ物です/); a.equal(root.querySelector(".crowd-tag").dataset.state, "flip"); a.equal(root.querySelector(".counts .top").textContent, "b番2人");
  a.match(show(null, { can: false }), /「b番」に決まりました.*ほかの人の投票/, "投票できない人にも見せる");
  a.match(show("a"), /「b番」に決まりました.*あなたは「a番」を選びました/); a.match(show(null), /次は選んでみてください/); a.match(show("a", { answer: null }), /決まりませんでした/);
}));
t("会場: 投票で決まった物は、名札を当たり・はずれに分けず、決まった物を書く", () => withPage(({ window, sockets, crowdBoard }) => {
  const board = crowdBoard({ game: "liars-dice", room: ROOM }), [ws] = sockets, people = [1, 2].map((id) => ({ id, name: `客${id}`, here: true, score: 0, streak: 2 })); window.document.body.append(board.el);
  ws.give({ ...BASE, people, poll: { ...POLL, done: [1, 2], cannot: [], picks: { 1: "a", 2: "b" } } }); a.deepEqual([...board.el.querySelectorAll(".crowd-tag")].map((x) => x.dataset.state), ["flip", "flip"]); a.equal(board.el.querySelector(".note").textContent, "「b番」に決まりました"); a.doesNotMatch(board.el.textContent, /正解/);
}));
t("会場: stay で聞いた投票も、決まった物を出す。決まらなかった時は、スマホと同じ言葉にする。答え合わせの stay は、今までどおり出さない", () => withPage(({ window, sockets, crowdBoard }) => {
  const board = crowdBoard({ game: "liars-dice", room: ROOM }), [ws] = sockets, give = (x) => ws.give({ ...BASE, people: [], stay: { ...POLL, done: [], cannot: [], picks: {}, ...x } }); window.document.body.append(board.el);
  give({}); a.equal(board.el.hidden, false); a.equal(board.el.querySelector(".note").textContent, "「b番」に決まりました"); give({ answer: null }); a.equal(board.el.querySelector(".note").textContent, "決まりませんでした"); give({ vote: undefined }); a.equal(board.el.hidden, true);
}));
t("会場: つなぎ直している間に、片付けて同じ id で出し直されたら、前の声援の残りを飛ばさない", () => withPage(({ window, sockets, crowdBoard }) => {
  const board = crowdBoard({ game: "liars-dice", room: ROOM }), [ws] = sockets, give = (turn) => ws.give({ ...BASE, here: 20, cheer: { ...CHEER, of: null, carry: false, turn }, people: [{ id: 1, name: "客", here: true, score: 0, streak: 0, to: null }] }), flying = () => /いけー/.test(board.seats.textContent); window.document.body.append(board.seats);
  give(1); ws.onmessage({ data: JSON.stringify({ type: "cheer", id: "go-1", from: [{ id: 1, option: "a", word: 0, n: 9 }] }) }); mock.timers.tick(500); a.equal(flying(), true); give(2); mock.timers.tick(1300); mock.timers.tick(1300); a.equal(flying(), false);
}));
t("スマホ: つなぎ直している間に、片付けて同じ id で出し直されたら、前の相手も、ためた声援も残さない", () => withPage((page) => {
  const [root, ws] = sit(page), on = () => root.querySelector('.targets [aria-pressed="true"]')?.textContent ?? null, give = (turn) => ws.give({ ...BASE, cheer: { ...CHEER, of: null, carry: false, turn }, me: { ...ME, to: null } });
  give(1); root.querySelector(".targets button").click(); const word = () => root.querySelector(".words button").click(); word(); word(); a.equal(ws.sent.length, 1); a.equal(ws.sent[0].turn, 1); give(2); a.equal(on(), null); mock.timers.tick(20000); a.equal(ws.sent.length, 1);
}));
t("スマホ: まとめて送る時、最後に押した相手を最後に送る", () => withPage((page) => {
  const [root, ws] = sit(page), men = ["2", "1"].map((id) => ({ id, label: id })), go = (n) => { root.querySelectorAll(".targets button")[n].click(); root.querySelector(".words button").click(); }; ws.give({ ...BASE, cheer: { ...CHEER, of: null, options: men }, me: ME });
  go(0); for (const n of [0, 1, 0]) go(n); mock.timers.tick(20000); a.deepEqual(ws.sent.slice(1).map((m) => [m.option, m.hits[0]]), [["1", 1], ["2", 2]]);
}));
t("スマホ: of の質問を同じ名前で聞き直されたら、同じ相手を選び直しても、前の質問でためた声援は送らない", () => withPage((page) => {
  const [root, ws] = sit(page), word = () => root.querySelector(".words button").click(), give = (ask, fan) => ws.give({ ...BASE, cheer: { ...CHEER, of: "fan", ask }, me: { ...ME, fan } });
  give("q1", "a"); word(); word(); word(); a.equal(ws.sent.length, 1); give("q2", null); give("q2", "a"); mock.timers.tick(20000); a.equal(ws.sent.length, 1);
  word(); a.deepEqual([ws.sent.length, ws.sent[1].hits], [2, { 0: 1 }], "新しい質問への1回目は、すぐ送る"); word(); give("q3", "a"); mock.timers.tick(20000); a.equal(ws.sent.length, 2, "選び直す前の状態を見逃しても混ざらない");
  word(); word(); give("q3", "a"); mock.timers.tick(20000); a.equal(ws.sent.length, 4, "同じ質問のままなら、ためた分も届く");
}));
t("スマホ: 最後に応援した相手がいなくなったら、ためた声援を全部捨てる。ほかの相手がいなくなった時は、その相手の分だけを捨てる", () => withPage((page) => {
  const [root, ws] = sit(page), go = (n) => { root.querySelectorAll(".targets button")[n].click(); root.querySelector(".words button").click(); }, give = (options) => ws.give({ ...BASE, cheer: { ...CHEER, of: null, options }, me: ME }), sent = () => ws.sent.map((m) => [m.option, m.hits[0]]);
  give(MEN); go(1); go(1); go(0); give(MEN.slice(1)); mock.timers.tick(20000); a.deepEqual(sent(), [["b", 1]], "a が倒れたら、前の b の分も送らない");
  give(MEN); go(1); go(0); go(1); give(MEN.slice(1)); mock.timers.tick(20000); a.deepEqual(sent().slice(1), [["b", 1], ["b", 1]], "最後が b なら、b の分は送る");
}));
t("会場: QRコードの行き先を替えられる。省くと、共通のページ", () => withPage(({ crowdBoard }) => {
  const code = (x) => crowdBoard({ game: "liars-dice", room: ROOM, ...x }).join.querySelector(".qr").innerHTML, of = (url) => new JSDOM(qrSvg(url)).window.document.querySelector(".qr").innerHTML;
  a.equal(code({}), of(`https://arena.test${PATH}`)); a.equal(code({ url: "https://arena.test/x" }), of("https://arena.test/x"));
}));
t("会場: 応援先は、声援が届いた時にも新しくなり、oncheer の中から読める", () => withPage(({ sockets, crowdBoard }) => {
  const seen = [], board = crowdBoard({ game: "liars-dice", room: ROOM, oncheer: ({ id }) => seen.push(board.view().people.find((p) => p.id === id).to) }), [ws] = sockets;
  ws.give({ ...BASE, cheer: { ...CHEER, of: null }, people: [{ id: 1, name: "客", here: true, score: 0, streak: 0, to: "a" }] }); ws.onmessage({ data: JSON.stringify({ type: "cheer", id: "go-1", from: [{ id: 1, option: "c", word: 0, n: 1 }] }) }); a.deepEqual(seen, ["c"]);
}));
t("スマホ: carry が false の声援は、サーバーが覚えている相手から始まる。自分で替えたら、その声援の間は続き、次へは残らない。指定なしなら、前と同じく次にも続く", () => withPage((page) => {
  const [root, ws] = sit(page), on = () => root.querySelector('.targets [aria-pressed="true"]')?.textContent ?? null, tap = (n) => root.querySelectorAll(".targets button")[n].click();
  const give = (id, to, x = { carry: false }, options = MEN) => ws.give({ ...BASE, cheer: { ...CHEER, of: null, id, options, ...x }, me: { ...ME, ...(x.carry === false && { to }) } });
  give("m1", "a"); a.equal(on(), "a番"); root.querySelector(".words button").click(); a.equal(ws.sent.at(-1).option, "a", "選び直さずに送れる");
  tap(2); give("m1", "a", undefined, [MEN[0], MEN[2]]); a.equal(on(), "c番", "ほかの相手が減っても、自分で選んだ相手のまま"); give("m1", "a", undefined, [MEN[0], MEN[1]]); a.equal(on(), null, "選んだ相手がいなくなったら、選び直す"); a.equal(root.querySelector(".words"), null);
  give("m2", "b"); a.equal(on(), "b番"); give("m3", null); a.equal(on(), null); tap(0); ws.give({ ...BASE, me: ME }); give("m3", null); a.equal(on(), null, "片付けた後は、同じ id でも残さない");
  give("m4", null, {}); tap(1); give("m5", null, {}); a.equal(on(), "b番");
}));
t("スマホ: start で初めから選ばれていた相手へ、選び直さずに声援を送ったら、次の指定なしの声援はその相手から始まる。送らなければ、前に選んだ相手のまま", () => withPage((page) => {
  const [root, ws] = sit(page), on = () => root.querySelector('.targets [aria-pressed="true"]')?.textContent ?? null, word = () => root.querySelector(".words button").click();
  const plain = (id) => ws.give({ ...BASE, cheer: { ...CHEER, of: null, id }, me: ME }), start = (id, turn, to) => ws.give({ ...BASE, cheer: { ...CHEER, of: null, id, start: "fan", carry: false, turn }, me: { ...ME, to } });
  plain("m1"); root.querySelector(".targets button").click(); word(); a.equal(ws.sent.at(-1).option, "a");
  start("m2", 2, "b"); a.equal(on(), "b番"); plain("m3"); a.equal(on(), "a番", "見ただけでは替わらない");
  start("m4", 4, "b"); word(); a.deepEqual([ws.sent.at(-1).id, ws.sent.at(-1).option], ["m4", "b"]); a.equal(on(), "b番"); plain("m5"); a.equal(on(), "b番", "古い相手に戻らない"); word(); a.deepEqual([ws.sent.at(-1).id, ws.sent.at(-1).option], ["m5", "b"]);
}));
