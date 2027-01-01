// 部屋を作る受付（worker/rooms/ と site/pass.js）
import { afterEach, beforeEach, mock, test as t } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { makeServer } from "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品も、ここで入る
import { sourceOf, takeRoom } from "../worker/rooms/index.js";

const { HELD_SOURCE, LIMITS, TOTAL } = await import("../worker/rooms/desk.js");

const PASS = "hall-pass-for-test", from = (ip, pass) => new Request("https://arena.test/", { headers: { ...(ip && { "cf-connecting-ip": ip }), ...(pass && { "x-arena-pass": pass }) } });
beforeEach(() => mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2027-01-09T03:00:00Z") }));
afterEach(() => mock.timers.reset());
const server = (vars) => { const s = makeServer(vars); return { ...s, take: async (ip, cost = 100, pass, match) => (await takeRoom(s.env, from(ip, pass), { cost, match }))?.code ?? "ok" }; };

t("接続元: IPv6 は省略した形も広げて読み、同じ回線（/64）を1つと数える。IPv4 を IPv6 の形で書いた物は、IPv4 と同じ", () => {
  const of = (ip) => sourceOf(from(ip));
  for (const ip of ["2001:db8::1", "2001:db8::2", "2001:0DB8:0:0::ffff", "2001:db8:0:0:1:2:3:4", "2001:db8::192.0.2.1"]) a.equal(of(ip), "2001:db8:0:0::/64", ip);
  a.equal(of("2001:db8:1:2:3::4"), of("2001:db8:1:2:5:6:7:8")); a.equal(of("::1"), "0:0:0:0::/64"); a.equal(of("fe80::1%en0"), "fe80:0:0:0::/64"); a.equal(of("1:2:3:4:5:6:7::"), "1:2:3:4::/64");
  a.notEqual(of("2001:db8:0:1::1"), of("2001:db8::1")); a.notEqual(of("2001:db8:1::1"), of("2001:db8::1"));
  a.equal(of("192.0.2.1"), "192.0.2.1"); a.equal(of("::ffff:192.0.2.1"), "192.0.2.1"); a.equal(of("::ffff:c000:201"), "192.0.2.1"); a.equal(of(null), "unknown");
});
t("上限: 1つの接続元はその分だけで止まり、ほかの接続元は使える。全体の分は、10か所以上が使い切らないと尽きない", async () => {
  const s = server(), full = LIMITS.ROOM_SOURCE_LIMIT; a.equal(await s.take("192.0.2.1", full), "ok"); a.equal(await s.take("192.0.2.1", 1), "source_limit"); a.equal(await s.take("192.0.2.2", 1), "ok");
  for (let i = 3; i < 12; i++) a.equal(await s.take(`192.0.2.${i}`, full - 1), "ok"); a.equal(await s.take("192.0.2.99", 100), "daily_limit");
  a.ok(LIMITS.ROOM_PUBLIC_LIMIT >= full * 10); a.ok(TOTAL < 100_000, "無料枠は1日10万回");
});
t("会場用: 全体の分を使い切られても、合言葉があれば作れる。ふつうの分は減らさない。会場用もなくなれば、ふつうの分から使う", async () => {
  const s = server({ ROOM_PUBLIC_LIMIT: "100", ROOM_HALL_LIMIT: "200", ARENA_PASS: PASS });
  a.equal(await s.take("192.0.2.9", 100, PASS), "ok"); a.equal(await s.take("192.0.2.1"), "ok", "会場の人は、ふつうの分を減らしていない"); a.equal(await s.take("192.0.2.2"), "daily_limit");
  a.equal(await s.take("192.0.2.9", 100, "wrong-pass-for-test"), "daily_limit"); a.equal(await s.take("192.0.2.9", 100, PASS), "ok"); a.equal(await s.take("192.0.2.9", 100, PASS), "daily_limit");
  const later = server({ ROOM_HALL_LIMIT: "0", ARENA_PASS: PASS }); a.equal(await later.take("192.0.2.9", 100, PASS), "ok");
});
t("1試合の分が増えない変更（match: 0）: 会場の人は、どの分もいっぱいでも、数えずに通す。合言葉がなければ、ふつうに数える", async () => {
  const s = server({ ROOM_PUBLIC_LIMIT: "100", ROOM_HALL_LIMIT: "100", ARENA_PASS: PASS }), used = (name) => s.desk.ctx.db.prepare("SELECT cost FROM used WHERE name = ?").get(name)?.cost ?? 0;
  a.equal(await s.take("192.0.2.9", 100, PASS), "ok"); a.equal(await s.take("192.0.2.1", 100), "ok"); a.equal(await s.take("192.0.2.9", 150, PASS, 1), "daily_limit");
  a.equal(await s.take("192.0.2.9", 150, PASS, 0), "ok"); a.deepEqual([used("hall"), used("public")], [100, 100]); a.equal(await s.take("192.0.2.9", 150, undefined, 0), "daily_limit");
});
t("1試合の分だけが増える変更（cost: 0）: 会場の人は、会場用の分で数え、なくなればふつうの分から使う。どちらもいっぱいなら断る。合言葉がなければ、数えずに通す", async () => {
  const s = server({ ROOM_PUBLIC_LIMIT: "200", ROOM_HALL_LIMIT: "200", ARENA_PASS: PASS }), used = (name) => s.desk.ctx.db.prepare("SELECT cost FROM used WHERE name = ?").get(name)?.cost ?? 0, add = (pass) => s.take("192.0.2.9", 0, pass, 125);
  a.equal(await add(PASS), "ok"); a.deepEqual([used("hall"), used("public")], [125, 0]); a.equal(await add(PASS), "ok"); a.deepEqual([used("hall"), used("public")], [125, 125], "会場用がいっぱいの時に、数えずに通している");
  a.equal(await add(PASS), "daily_limit"); a.equal(await add(), "ok"); a.deepEqual([used("hall"), used("public")], [125, 125]);
});
t("会場の1日:1つの接続元から、20人の大会15回と、ほかの2つのゲームを100試合ずつできる。1試合ごとに部屋を作り直しても足りる。その間も合計は無料枠に収まる", async () => {
  const s = server({ ARENA_PASS: PASS }), ip = "192.0.2.1", used = (name) => s.desk.ctx.db.prepare("SELECT cost FROM used WHERE name = ?").get(name)?.cost ?? 0;
  for (let i = 0; i < 15; i++) a.equal(await s.take(ip, 3300, PASS), "ok"); // AGENT CYPHER の大会
  for (let i = 0; i < 100; i++) { a.equal(await s.take(ip, 500, PASS, 220), "ok"); a.equal(await s.take(ip, 300, PASS, 120), "ok"); } // ライアーズダイスと机上作戦
  a.equal(used("public"), 0, "ふつうの分は使わない"); a.ok(used("hall") <= LIMITS.ROOM_HALL_LIMIT);
  a.equal(await s.take("192.0.2.2", HELD_SOURCE + 1), "source_limit");
  let sources = 0; while ((await s.take(`192.0.2.${sources + 2}`, HELD_SOURCE)) === "ok") sources++;
  a.ok(sources >= 3); a.ok(HELD_SOURCE * 3 < TOTAL - LIMITS.ROOM_HALL_LIMIT, "3か所では使い切れない");
  await s.take("192.0.2.98", TOTAL - LIMITS.ROOM_HALL_LIMIT - used("public")); a.equal(await s.take("192.0.2.99", 1), "daily_limit");
  a.equal(used("public"), TOTAL - LIMITS.ROOM_HALL_LIMIT, "合言葉を登録している間は、ふつうの分を絞る"); a.ok(used("public") + used("hall") <= TOTAL);
});
t("合言葉を同じ日の途中で消しても、登録しても、ふつうの分は残りより多く使えない", async () => {
  const s = server({ ARENA_PASS: PASS, ROOM_SOURCE_LIMIT: "100000" }), used = (name) => s.desk.ctx.db.prepare("SELECT cost FROM used WHERE name = ?").get(name)?.cost ?? 0;
  a.equal(await s.take("192.0.2.1", 84_000, PASS), "ok"); delete s.env.ARENA_PASS;
  while ((await s.take("192.0.2.2", 500)) === "ok"); a.equal(used("public") + used("hall"), TOTAL, "消した後も、会場で使った分は空かない");
  const late = server({ ROOM_SOURCE_LIMIT: "100000" }); a.equal(await late.take("192.0.2.2", 50_000), "ok"); late.env.ARENA_PASS = PASS;
  a.equal(await late.take("192.0.2.3", 1), "daily_limit", "登録した後は、ふつうの分を足さない"); a.equal(await late.take("192.0.2.1", 1, PASS), "ok");
});
t("合言葉: 登録していない時と、短すぎる時は、だれも会場用にならない", async () => {
  for (const [ARENA_PASS, given] of [[undefined, "undefined"], ["", ""], ["short", "short"]]) { const s = server({ ROOM_PUBLIC_LIMIT: "0", ARENA_PASS }); a.equal(await s.take("192.0.2.1", 100, given), "daily_limit"); }
});
t("日付: 世界標準時の0時に戻り、前の日の接続元は残さない", async () => {
  const s = server({ ROOM_SOURCE_LIMIT: "100" }); await s.take("192.0.2.1"); a.equal(await s.take("192.0.2.1"), "source_limit"); mock.timers.setTime(Date.parse("2027-01-10T00:00:00Z")); a.equal(await s.take("192.0.2.2"), "ok"); a.equal(await s.take("192.0.2.1"), "ok");
  a.deepEqual(s.desk.ctx.db.prepare("SELECT DISTINCT day FROM used").all().map((x) => x.day), ["2027-01-10"]);
});
t("数える所がない・動かない時は止めない。見積もりの書き間違いは、作る人に分かるよう例外にする", async () => {
  a.equal(await takeRoom({}, from("192.0.2.1"), { cost: 1 }), null); a.equal(await takeRoom({ ROOM_DESK: { getByName: () => ({ take: async () => { throw new Error("down"); } }) } }, from("192.0.2.1"), { cost: 1 }), null);
  for (const cost of [undefined, 0, -1, 1.5]) await a.rejects(takeRoom({}, from("192.0.2.1"), { cost }), TypeError);
  for (const match of [null, -1, 1.5]) await a.rejects(takeRoom({}, from("192.0.2.1"), { cost: 1, match }), TypeError);
});
t("画面: 会場用のURLを開くと合言葉を覚え、アドレス欄から消して、部屋を作る時に付ける。空なら忘れる", async () => {
  const { window } = new JSDOM("<body></body>", { url: `https://arena.test/#pass=${PASS}` }), keep = ["location", "history", "localStorage", "document"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k] of keep) Object.defineProperty(globalThis, k, { value: window[k], configurable: true, writable: true });
  try {
    const { passHeader, readPass } = await import("../site/pass.js"); a.deepEqual(passHeader(), {}); readPass(); a.deepEqual(passHeader(), { "x-arena-pass": PASS }); a.equal(window.location.hash, ""); a.ok(!window.document.body.textContent.includes(PASS), "合言葉を画面に出さない");
    readPass(); a.deepEqual(passHeader(), { "x-arena-pass": PASS }, "ふつうに開いた時は、覚えたまま"); window.location.hash = "#pass="; readPass(); a.deepEqual(passHeader(), {});
  } finally { for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; window.close(); }
});
