// 部屋の見積もり: 作った後に重い設定へ変えた分も、共通の受付で数える。
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, makeServer } from "./helpers.js";

const ai = { kind: "ai" }, human = { kind: "human" }, program = { kind: "program" }, light = { blue: ai, orange: program, tricks: { fan: false, drop: false } };
const spin = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise(setImmediate); };
// 受付の代わり。desk.full: いっぱいの理由 ／ desk.slow: 返事を open() まで待たせる
function makeDesk(vars) {
  const desk = { asked: [], gate: [], full: null, slow: false, open(v) { desk.gate.splice(0).forEach((go) => go(v)); }, costs: () => desk.asked.splice(0).map((x) => x.cost) };
  const take = async (x) => { desk.asked.push(x); if (desk.slow) await new Promise((go) => desk.gate.push(go)); return desk.full; };
  desk.server = makeServer({ ROOM_DESK: { getByName: () => ({ take }) }, ...vars }); return desk;
}

test("AI の部屋を作った後に「人」へ替えると、増えた分だけを数える。行き来しても1回だけ。いっぱいなら断り、設定は変わらない", async () => {
  const desk = makeDesk({ ARENA_PASS: "for-the-test-hall" }), room = await makeRoom(desk.server, light), set = (role, body) => room.post(role, "config", body); assert.deepEqual(desk.costs(), [150]);
  await set("blue", { name: "さくら" }); assert.deepEqual(desk.costs(), [], "重さが同じ変更は、数えない");
  desk.full = "source"; const no = await set("blue", human); assert.equal(no.status, 429); assert.equal(no.body.error.code, "source_limit"); assert.equal(room.obj.room.config.blue.kind, "ai"); assert.deepEqual(desk.costs(), [150]);
  assert.equal((await set("blue", { name: "はる" })).status, 200, "いまの重さのままなら、いっぱいでも変えられる");
  desk.full = null; assert.equal((await set("blue", human)).status, 200); assert.deepEqual(desk.costs(), [150]);
  room.restart(); await set("spectator", { blue: ai }); await set("spectator", { blue: human }); assert.deepEqual(desk.costs(), [], "サーバーが入れ替わっても覚えている");
  assert.equal((await set("spectator", { orange: human })).status, 200); assert.deepEqual(desk.costs(), [180], "合わせて480。人どうしの部屋を、最初から作った時と同じ");
});

test("会場の人は、1試合の分の増えた分だけを数える。0人から1人は増えないので、いっぱいの日でも数えずに変えられる", async () => {
  const pass = "for-the-test-hall", desk = makeDesk({ ARENA_PASS: pass }), hall = await makeRoom(desk.server, light); desk.costs();
  const set = (room, role, given) => desk.server.call("POST", `/api/rooms/${room.roomId}/config`, { body: human, headers: { authorization: `Bearer ${room.tokens[role]}`, ...(given && { "x-arena-pass": given }) } });
  desk.full = "daily"; assert.equal((await set(hall, "blue", pass)).status, 200, "差額が0なら、いっぱいでも429にしない"); assert.deepEqual(desk.asked, [], "受付にも頼まない"); assert.equal(hall.obj.room.config.blue.kind, "human"); assert.deepEqual(hall.obj.room.paid, { cost: 300, match: 120 });
  assert.equal((await set(hall, "orange", pass)).status, 429, "1人から2人は増えるので、いっぱいなら断る"); assert.equal(hall.obj.room.config.orange.kind, "program"); assert.deepEqual(desk.asked.splice(0).map((x) => x.hall), [40]);
  desk.full = null; assert.equal((await set(hall, "orange", pass)).status, 200); assert.deepEqual(desk.asked.splice(0).map((x) => x.hall), [40]);

  const plain = await makeRoom(desk.server, light); desk.costs(); desk.full = "daily";
  for (const given of [undefined, "wrong-pass-for-test"]) { assert.equal((await set(plain, "blue", given)).status, 429, "合言葉がない人は、0人から1人でも数える"); assert.deepEqual(desk.asked.splice(0).map((x) => [x.cost, x.hall]), [[150, 0]]); }
});

test("人どうしの部屋を AI どうしに変えて観客席を開くと、全体の見積もりは減っても、1試合の分は増える。会場の人は、その分を数える。合言葉がない人は、数えずに通す", async () => {
  const pass = "for-the-test-hall", desk = makeDesk({ ARENA_PASS: pass }), heavy = { blue: human, orange: human, tricks: { fan: false, drop: false } };
  const set = (room, body, given) => desk.server.call("POST", `/api/rooms/${room.roomId}/config`, { body, headers: { authorization: `Bearer ${room.tokens.spectator}`, ...(given && { "x-arena-pass": given }) } }), fan = (on) => ({ tricks: { fan: on } });
  const hall = await makeRoom(desk.server, heavy); desk.costs(); assert.equal((await set(hall, { blue: ai, orange: ai }, pass)).status, 200); assert.deepEqual(desk.asked, []); assert.deepEqual(hall.obj.room.paid, { cost: 480, match: 160 });
  desk.full = "daily"; assert.equal((await set(hall, fan(true), pass)).status, 429, "1試合の分が増えるのに、数えずに通している"); assert.equal(hall.obj.room.config.tricks.fan, false); assert.deepEqual(desk.asked.splice(0).map((x) => [x.cost, x.hall]), [[0, 125]]);
  desk.full = null; for (const on of [true, false, true]) assert.equal((await set(hall, fan(on), pass)).status, 200); assert.deepEqual(desk.asked.splice(0).map((x) => x.hall), [125], "行き来しても1回だけ"); assert.deepEqual(hall.obj.room.paid, { cost: 480, match: 285 });
  const plain = await makeRoom(desk.server, heavy); desk.costs(); await set(plain, { blue: ai, orange: ai }); desk.full = "daily"; assert.equal((await set(plain, fan(true))).status, 200); assert.deepEqual(desk.asked, [], "全体の見積もりは、増えていない");
});

test("数えた分を覚える前に作られた部屋も、これから重くする分は数える", async () => {
  const desk = makeDesk(), room = await makeRoom(desk.server, light); desk.costs();
  const row = room.ctx.db.prepare("SELECT state FROM room WHERE id = 1").get(), { paid, ...old } = JSON.parse(row.state); assert.deepEqual(paid, { cost: 150, match: 120 });
  room.ctx.db.prepare("UPDATE room SET state = ? WHERE id = 1").run(JSON.stringify(old)); room.restart();
  assert.equal((await room.post("blue", "config", human)).status, 200); assert.deepEqual(desk.costs(), [150]);
});

test("青と橙が同時に「人」へ替えても、数え漏れない。受付を待つ間に試合が始まったら、変更を断る", async () => {
  const desk = makeDesk(), both = await makeRoom(desk.server, light); desk.costs(); desk.slow = true;
  const turn = async () => { for (let i = 0; i < 6; i++) { await spin(); desk.open(); } }, work = Promise.all(["blue", "orange"].map((s) => both.post(s, "config", human)));
  await turn(); assert.deepEqual((await work).map((x) => x.status), [200, 200]); assert.equal(150 + desk.costs().reduce((a, b) => a + b, 0), 480);

  desk.slow = false; const late = await makeRoom(desk.server, light); desk.costs(); await late.join("spectator"); desk.slow = true;
  const two = Promise.all(["blue", "orange"].map((s) => late.post(s, "config", human))); await spin(); assert.equal((await late.post("spectator", "start")).status, 200);
  await turn(); assert.deepEqual((await two).map((x) => x.status), [409, 409]); assert.deepEqual(desk.costs(), [150], "順番を待っていた方は、数えもしない"); assert.equal(late.obj.room.phase, "playing"); assert.equal(late.obj.room.config.blue.kind, "ai"); clearInterval(late.obj.timer);

  // 断られた後も、後ろに並んだ人の変更は進む。準備完了は、変更の順番を待たない
  desk.slow = false; const next = await makeRoom(desk.server, light); desk.costs(); desk.slow = true; desk.full = "source"; const wait = next.post("blue", "config", human); await spin();
  const name = next.post("orange", "config", { name: "はやい" }); assert.equal((await next.post("orange", "ready")).status, 200); await turn(); assert.deepEqual([(await wait).status, (await name).status], [429, 200]); assert.equal(next.obj.room.config.orange.name, "はやい");
});

test("受付が動かない時と、返事が5秒来ない時は、対戦を止めずに進める。遅れて届いた返事では、何も変わらない", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] }); t.after(() => mock.timers.reset());
  const desk = makeDesk(), room = await makeRoom(desk.server, light); desk.costs(); desk.slow = true;
  let got = null; const work = room.post("blue", "config", human).then((x) => { got = x.status; }); await spin(); mock.timers.tick(4900); await spin(); assert.equal(got, null);
  mock.timers.tick(200); await spin(); assert.equal(got, 200); await work;
  const kept = JSON.stringify([room.obj.room.config, room.obj.room.paid]); desk.full = "source"; desk.open(); await spin(); assert.equal(JSON.stringify([room.obj.room.config, room.obj.room.paid]), kept);
  const down = await makeRoom(makeServer({ ROOM_DESK: { getByName: () => ({ take: async () => { throw new Error("down"); } }) } }), light); assert.equal((await down.post("blue", "config", human)).status, 200);
});
