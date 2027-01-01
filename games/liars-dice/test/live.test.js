// 部屋との通信（live.js）と、観客の予想の画面（vote.js）。本物のコードを、代用品の fetch と WebSocket で動かす。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { element } from "./dom.js";
import "../../../test/site-modules.js";

const { live } = await import("../public/live.js"), { enterVote, hitText, share } = await import("../public/vote.js");

mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok)); };
const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });

// 代用品のサーバー。answer(path, init) が [番号, 中身] を返す
function net(answer) {
  const seen = { calls: [], sockets: [] };
  globalThis.fetch = async (path, init) => { seen.calls.push({ path, init }); const [status, data] = await answer(path, init); return { ok: status < 400, status, json: async () => data }; };
  globalThis.WebSocket = class { constructor(url, protocols) { Object.assign(this, { url, protocols, readyState: 1, sent: [] }); seen.sockets.push(this); } send(x) { this.sent.push(x); } close() {} };
  return seen;
}

t("鍵は URL のどこにも載せない。API はヘッダー、WebSocket は最初のメッセージで渡す", async () => {
  const seen = net(() => [200, { rev: 1 }]), got = [], c = live({ root: element("div"), roomId: "ROOM", role: "blue", token: "SECRET", apply: (v) => got.push(v), onlost() {} });
  c.connect(); await settle(); const [ws] = seen.sockets; ws.onopen(); await c.post("start");
  for (const { path, init } of seen.calls) { a.ok(!path.includes("SECRET"), path); a.equal(init.headers.authorization, "Bearer SECRET"); }
  a.equal(ws.url, "wss://dice.test/games/liars-dice/ws/rooms/ROOM"); a.equal(ws.protocols, undefined); a.deepEqual(ws.sent.map((x) => JSON.parse(x)), [{ type: "hello", role: "blue", token: "SECRET" }]); a.equal(got.length, 2);
});
t("端末の番号: 手元の画面が渡せば、状態・操作・読み上げ・名乗りの全部に付く。URL には載せない", async () => {
  const seen = net(() => [200, { rev: 1 }]), c = live({ root: element("div"), roomId: "ROOM", role: "blue", token: "SECRET", seat: "DEVICE", apply() {}, onlost() {} });
  c.connect(); await settle(); const [ws] = seen.sockets; ws.onopen(); await c.post("move"); await c.refresh(); await c.sound("1-start");
  a.equal(seen.calls.length, 4); for (const { path, init } of seen.calls) { a.ok(!path.includes("DEVICE"), path); a.equal(init.headers["x-arena-seat"], "DEVICE", path); a.equal(init.headers.authorization, "Bearer SECRET"); } a.equal(JSON.parse(ws.sent[0]).seat, "DEVICE");
});
t("端末の番号: 開いた後に変わったら、つながっている WebSocket にも、次の HTTP にも、新しい番号を付ける。変わらなければ送らない", async () => {
  let seat = "K1,apart"; const seen = net(() => [200, { rev: 1 }]), c = live({ root: element("div"), roomId: "ROOM", role: "blue", token: "SECRET", seat: () => seat, apply() {}, onlost() {} }), sent = () => seen.sockets[0].sent.map((x) => JSON.parse(x));
  c.connect(); await settle(); c.resync(); a.deepEqual(sent(), [], "名乗る前には送らない"); seen.sockets[0].onopen(); c.resync(); a.deepEqual(sent(), [{ type: "hello", role: "blue", token: "SECRET", seat: "K1,apart" }]);
  seat = "K1,K2"; c.resync(); c.resync(); a.deepEqual(sent().slice(1), [{ type: "seat", seat: "K1,K2" }]); seat = "K1,K2,K3"; await c.refresh(); a.equal(seen.calls.at(-1).init.headers["x-arena-seat"], "K1,K2,K3"); a.deepEqual(sent().slice(2), [{ type: "seat", seat: "K1,K2,K3" }]);
});
t("端末の番号: 部屋から状態が届いた時にも確かめ、変わっていれば1度だけ送る", async () => {
  let seat = "K1,apart"; const seen = net(() => [200, { rev: 1 }]), got = [], c = live({ root: element("div"), roomId: "ROOM", role: "blue", token: "SECRET", seat: () => seat, apply: (v) => got.push(v.rev), onlost() {} });
  c.connect(); await settle(); const [ws] = seen.sockets, push = (rev) => ws.onmessage({ data: JSON.stringify({ type: "state", view: { rev } }) }), later = () => ws.sent.slice(1).map((x) => JSON.parse(x));
  ws.onopen(); push(2); a.deepEqual(later(), [], "変わらなければ送らない"); seat = "K1,K2"; push(3); push(4); a.deepEqual(later(), [{ type: "seat", seat: "K1,K2" }]); a.deepEqual(got, [1, 2, 3, 4]);
});
t("終わり方: 鍵が違う・部屋が消えた・満員の時は、つなぎ直さず理由を出す。それ以外は間をあけてつなぎ直す", async () => {
  for (const [code, words] of [[4401, "このURLでは入れません"], [4404, "部屋が見つかりません"], [4429, "満員です"]]) {
    const seen = net(() => [200, { rev: 1 }]), root = element("div"); let ended = 0, lost = 0; live({ root, roomId: "R", role: "blue", token: "t", apply() {}, onlost: () => lost++, onended: () => ended++ }).connect(); await settle();
    seen.sockets[0].onclose({ code }); mock.timers.tick(60000); await settle(); a.deepEqual([ended, lost, seen.sockets.length], [1, 0, 1]); a.ok(root.textContent.includes(words));
  }
  for (const [status, words] of [[401, "このURLでは入れません"], [404, "部屋が見つかりません"]]) { const root = element("div"); net(() => [status, null]); live({ root, roomId: "R", role: "blue", token: "t", apply() {}, onlost() {} }).connect(); await settle(); a.ok(root.textContent.includes(words)); }
  for (const code of [1006, 4408]) { const seen = net(() => [200, { rev: 1 }]); let lost = 0; live({ root: element("div"), roomId: "R", role: "blue", token: "t", apply() {}, onlost: () => lost++ }).connect(); await settle(); seen.sockets[0].onclose({ code }); a.equal(lost, 1); mock.timers.tick(800); await settle(); a.equal(seen.sockets.length, 2); }
});

const player = (name) => ({ name, kind: "ai", catch: "ひとこと紹介" });
const lobby = { rev: 1, role: "audience", phase: "lobby", mode: "rounds", matchNo: 0, players: { blue: player("あお"), red: player("あか") }, result: null, votes: { open: true, blue: 0, red: 0, total: 0, right: null } };
const live1 = { ...lobby, phase: "bidding", matchNo: 1, result: { round: 1, score: { blue: 0, red: 0 }, count: { blue: 3, red: 3 }, winner: null }, votes: { open: false, blue: 1, red: 0, total: 1, right: null } };
const picksOf = (root) => root.querySelectorAll("button").filter((b) => b.className.startsWith("pick")); // 音のボタンは除く
async function openVote(room, view, answer) {
  const seen = net((path, init) => (init.method === "POST" ? answer(JSON.parse(init.body)) : [200, view])), root = element("div"); enterVote(root, room); await settle();
  return { seen, root, picks: () => picksOf(root), push: (v) => seen.sockets.at(-1).onmessage({ data: JSON.stringify({ type: "state", view: v }) }) };
}

t("予想の画面: 押すと送り、開き直しても選んだ側と端末の番号を覚えている。始まると押せなくなり、終わると当たりはずれが出る", async () => {
  const sent = [], answer = (b) => { sent.push(b); return [200, { ...lobby, rev: 2, votes: { ...lobby.votes, blue: 1, total: 1 } }]; };
  let p = await openVote("ROOM-A", lobby, answer); a.equal(p.picks().length, 2); p.picks()[0].fire("click"); await settle();
  a.match(sent[0].voter, /^[\w-]{22}$/); a.equal(sent[0].side, "blue"); a.ok(p.root.textContent.includes("「あお」で受け付けました")); a.equal(p.seen.calls.at(-1).init.headers.authorization, undefined);
  p = await openVote("ROOM-A", { ...lobby, rev: 2 }, answer); a.ok(p.root.textContent.includes("「あお」で受け付けました")); p.picks()[1].fire("click"); await settle(); a.equal(sent[1].voter, sent[0].voter); p.picks()[0].fire("click"); await settle();
  p.push({ ...live1, rev: 3 }); a.equal(p.picks().length, 0); a.ok(p.root.textContent.includes("予想は締め切りました") && p.root.textContent.includes("あなたの予想は「あお」"));
  const over = (winner, right) => ({ ...live1, rev: 9, phase: "match_over", result: { ...live1.result, score: { blue: 2, red: 1 }, winner }, votes: { ...live1.votes, right } });
  p.push(over("blue", 1)); a.ok(p.root.textContent.includes("当たり！") && p.root.textContent.includes("1人中1人が的中（100%）")); p.push({ ...over("red", 0), rev: 10 }); a.ok(p.root.textContent.includes("はずれ"));
  p.push({ ...lobby, rev: 11, matchNo: 1 }); a.equal(p.picks().length, 2); a.ok(p.root.textContent.includes("名前を押すと予想できます")); // 次の試合では、前の予想を引き継がない
});
t("予想の画面: ほかの人の予想が届いても、ボタンを作り直さない。遅れた返事は、押した時の試合への予想として覚える", async () => {
  let reply; const sent = [], p = await openVote("ROOM-C", { ...lobby, matchNo: 3 }, (b) => { sent.push(b); return reply; }), before = p.picks(), face = before[0].all()[1];
  before[0].focus(); p.push({ ...lobby, matchNo: 3, rev: 2, votes: { ...lobby.votes, red: 1, total: 1 } }); a.ok(p.picks().every((b, i) => b === before[i])); a.equal(before[0].all()[1], face); a.equal(document.activeElement, before[0]); a.ok(p.root.textContent.includes("いま1人が予想"));
  reply = [200, { ...lobby, matchNo: 3, rev: 3 }]; before[0].fire("click"); p.push({ ...lobby, matchNo: 4, rev: 9 }); await settle(); a.equal(sent[0].match, 4); a.ok(p.root.textContent.includes("名前を押すと予想できます"));
  // 前の試合の返事を待っていても、次の試合には予想できる。同じ試合には二重に送らない
  let back; reply = new Promise((done) => { back = done; }); const n = sent.length; p.picks()[1].fire("click"); p.picks()[0].fire("click"); a.equal(p.picks()[0].attrs["aria-disabled"], "true"); await settle(); a.equal(sent.length, n + 1);
  p.push({ ...lobby, matchNo: 5, rev: 20 }); reply = [200, { ...lobby, matchNo: 5, rev: 20 }]; a.equal(p.picks()[0].attrs["aria-disabled"], "false"); p.picks()[0].fire("click"); await settle(); a.deepEqual(sent.slice(n).map((x) => x.match), [6 - 1, 6]); reply = [200, { ...lobby, matchNo: 5, rev: 22 }]; back([200, { ...lobby, matchNo: 5, rev: 21 }]); await settle();
  p.push({ ...lobby, matchNo: 4, rev: 23 }); a.equal(p.picks()[1].attrs["aria-disabled"], "false"); // 前の試合の返事は、もう届いている
  p.push({ ...lobby, matchNo: 5, rev: 24 }); a.equal(p.picks()[0].attrs["aria-pressed"], "true"); // 前の試合の返事が後から届いても、いまの試合の予想を忘れない
});
t("予想の画面: 締め切った後に届いた予想は、断られた理由を出し、選んだことにしない", async () => {
  let view = lobby; const seen = net((_p, init) => (init.method === "POST" ? ((view = { ...live1, rev: 2, votes: { ...live1.votes, blue: 0, total: 0 } }), [409, { error: { code: "vote_closed", message: "締め切り" } }]) : [200, view])), root = element("div"); enterVote(root, "ROOM-B"); await settle();
  picksOf(root)[0].fire("click"); await settle(); a.ok(seen.calls.length >= 3); a.ok(root.textContent.includes("予想は締め切りました") && !root.textContent.includes("あなたの予想"));
});
t("予想の画面: 宣言とダウトは届くが、判定と優勝は、会場の画面より先に出さない", async () => {
  const play = (rev, story, rest = {}) => ({ ...live1, rev, story: { turn: "red", bid: { by: "blue", count: 3, face: 5 }, doubt: null, ...story }, ...rest }), p = await openVote("ROOM-C", play(2, {})), text = () => p.root.textContent;
  a.match(text(), /あおの宣言/); const doubt = { by: "red", actual: 1, truth: false, winner: "red", waits: [5200, 7800] };
  p.push(play(3, { turn: null, doubt }, { phase: "match_over", result: { ...live1.result, score: { blue: 0, red: 2 }, winner: "red" } }));
  mock.timers.tick(5100); a.match(text(), /ダウト！/); a.doesNotMatch(text(), /ウソ！|優勝|0 対 2/); a.match(text(), /0 対 1/); mock.timers.tick(200); a.match(text(), /ウソ！/); a.match(text(), /0 対 2/); a.doesNotMatch(text(), /優勝/); mock.timers.tick(2600); a.match(text(), /あかの優勝！/);
  const q = await openVote("ROOM-C", play(3, { turn: null, doubt: { ...doubt, waits: [1000, 3600] } })), seen = () => q.root.textContent; a.doesNotMatch(seen(), /ウソ！/, "途中から開いても、先に見せない"); mock.timers.tick(1000); a.match(seen(), /ウソ！/);
});
t("当たった割合の書き方", () => { a.deepEqual([share(1, 3), share(0, 0), hitText({ right: 2, total: 3 }), hitText({ right: 0, total: 0 })], ["33%", "0%", "3人中2人が的中（67%）", "予想した人はいませんでした"]); });
