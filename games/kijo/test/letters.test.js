// 題字の太い書体の字を、使う前に全部取り寄せているか（public/letters.js）。1字でも漏れると、その字だけ別の書体で出る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LETTERS, inked } from "../public/letters.js";
import { RIVALS } from "../public/shared/rivals.js";

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), "utf8");

test("題字の字: 大きな文字・勝ち名乗り・相手の名前に出る字が、先に取り寄せる分に全部入っている", () => {
  const has = new Set(LETTERS), missing = (text) => [...text].filter((c) => !has.has(c) && c.trim());
  for (const r of RIVALS) assert.deepEqual(missing(r.name), [], r.name);
  for (const file of ["hud.js", "room.js"]) for (const call of read(file).matchAll(/\bbig\(([^{}]*(?:\$\{[^}]*\}[^{}]*)*)\{ ?sub|\bH\.big\(([^{}]*), \{/g)) {
    const words = (call[1] ?? call[2]).replace(/\$\{[^}]*\}/g, "").match(/["`][^"`]*["`]/g) ?? [];
    for (const w of words) if (/[^\x20-\x7e]/.test(w)) assert.deepEqual(missing(w.slice(1, -1)), [], w);
  }
  for (const t of read("result.js").match(/titleOf = .*/)[0].match(/"[^"]+"|の勝ち/g)) assert.deepEqual(missing(t.replaceAll('"', "")), [], t);
});

test("題字の字: 書体が届かない時も、待ちすぎずに先へ進む", async () => {
  const from = Date.now(); await inked("青", 30, { load: () => new Promise(() => {}) }); assert.ok(Date.now() - from < 1000);
  await inked("青", 5000, { load: () => Promise.reject(new Error("offline")) }); assert.ok(Date.now() - from < 1000);
});
