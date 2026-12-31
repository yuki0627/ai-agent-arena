// 本文の読み取りの上限と、トークンの比べ方。
import t from "node:test";
import a from "node:assert/strict";
import { MAX_BODY, newToken, readBody, sameToken } from "../src/http.js";

const tooLarge = (e) => e.status === 413 && e.code === "too_large";
// size バイトずつ、いくらでも届く本文
function endless(size) {
  const seen = { pulled: 0, cancelled: false };
  const body = new ReadableStream({ pull(c) { seen.pulled++; c.enqueue(new Uint8Array(size).fill(32)); }, cancel() { seen.cancelled = true; } });
  return { seen, request: { headers: new Headers(), body } };
}

t("本文: 長さの申告が上限を超えていれば、1バイトも読まずに断る", async () => {
  const body = { getReader() { throw new Error("読んではいけない"); } };
  await a.rejects(readBody({ headers: new Headers({ "content-length": String(MAX_BODY + 1) }), body }), tooLarge);
});
t("本文: 申告がない・少なく偽っている時も、上限を超えた所で受け取りをやめる", async () => {
  for (const lie of [null, "10"]) {
    const { seen, request } = endless(1000); if (lie) request.headers.set("content-length", lie);
    await a.rejects(readBody(request), tooLarge); a.equal(seen.cancelled, true); a.ok(seen.pulled <= MAX_BODY / 1000 + 3, String(seen.pulled));
  }
});
t("本文: 上限はバイト数で数える。上限ちょうどまでは読め、文字の途中で分かれて届いても壊れない", async () => {
  const send = (body) => readBody(new Request("https://dice.test", { method: "POST", body }));
  const wrap = (n) => JSON.stringify({ x: "a".repeat(n - 8) }); a.equal(wrap(MAX_BODY).length, MAX_BODY);
  a.equal((await send(wrap(MAX_BODY))).x.length, MAX_BODY - 8); await a.rejects(send(wrap(MAX_BODY + 1)), tooLarge);
  await a.rejects(send(JSON.stringify({ x: "あ".repeat(7000) })), tooLarge); // 7000字でも21000バイト
  const bytes = new TextEncoder().encode(JSON.stringify({ x: "嘘🎲" }));
  const body = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
  a.deepEqual(await readBody({ headers: new Headers(), body }), { x: "嘘🎲" }); a.deepEqual(await readBody({ headers: new Headers(), body: null }), {});
});
t("トークン: 形が違えば断る。Workers の timingSafeEqual があれば使い、無ければ自前で比べる", () => {
  const good = newToken(), wrong = (good[0] === "A" ? "B" : "A") + good.slice(1), last = good.slice(0, -1) + (good.at(-1) === "A" ? "B" : "A");
  const verify = () => { a.equal(sameToken(good, good), true); for (const x of [wrong, last, good + "a", good.slice(1), good + "\n", "あ".repeat(22), "", null, undefined, 5]) a.equal(sameToken(x, good), false, String(x)); a.equal(sameToken("", ""), false); a.equal(sameToken(undefined, undefined), false); };
  verify();
  const sizes = [];
  Object.defineProperty(crypto.subtle, "timingSafeEqual", { configurable: true, value: (x, y) => { sizes.push([x.byteLength, y.byteLength]); return Buffer.compare(x, y) === 0; } });
  try { verify(); } finally { delete crypto.subtle.timingSafeEqual; }
  a.deepEqual(sizes, [[22, 22], [22, 22], [22, 22]]); // 形の違うものは比べる前に断っている
});
