// QR コード。下の値は、同じ文字を画像にして macOS の Vision（別の実装の読み取り）で読めることを確かめた時のもの。
// 計算のしかたを変えて値が変わったら、値を書き換える前に、別の読み取りで確かめ直すこと。
import t from "node:test";
import a from "node:assert/strict";
import { createHash } from "node:crypto";
import { qr, qrSvg } from "../public/qr.js";

const mark = (m) => createHash("sha256").update(m.map((row) => row.map(Number).join("")).join("\n")).digest("hex").slice(0, 16);
t("型番1〜10の上限の長さと、日本語・絵文字で、読み取りを確かめた模様から変わっていない", () => {
  const known = [[14, 1, "ca4e5f8669011ed0"], [15, 2, "be1f4b93f39e9f2b"], [40, 3, "e2254b71096d5525"], [62, 4, "9040f52bb1e8a298"], [84, 5, "11f4048c14db893b"], [106, 6, "536f804ac066bd50"], [122, 7, "91c925bdfb77e72b"], [152, 8, "05776ce767bdb1a4"], [180, 9, "21e02ceea8d235cf"], [213, 10, "f8a692e420006d88"]];
  for (const [length, version, value] of known) { const m = qr("x".repeat(length)); a.deepEqual([m.length, mark(m)], [version * 4 + 17, value], String(length)); }
  a.equal(mark(qr("嘘つきサイコロ🎲")), "c2cfcc66bd601683");
});
t("長すぎる文字は断る。SVG には余白があり、元の文字は入らない", () => {
  a.throws(() => qr("x".repeat(214)), RangeError);
  const svg = qrSvg("https://dice.test/<script>"); a.ok(svg.startsWith("<svg ") && !svg.includes("script") && !svg.includes("dice.test")); a.match(svg, /viewBox="0 0 33 33"/); a.match(svg, /M4 4h1v1h-1z/);
});
