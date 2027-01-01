// ウソの塔の形（public/tower.js）
import t from "node:test";
import a from "node:assert/strict";
import { chanceOf, fallOf, shakeOf, sizeOf, swayOf, towerOf } from "../public/tower.js";
import { probability } from "../src/engine.js";

t("塔: 宣言ごとに1個。無理な宣言ほど大きく揺れる。揺れは、出目が何でも変わらない", () => {
  for (let n = 1; n <= 7; n++) for (let c = 1; c <= n; c++) a.ok(Math.abs(chanceOf(n, c) - probability([], n, c, 1)) < 1e-12, "サーバーの確率と同じ計算"); a.equal(chanceOf(6, 0) > 0.999, true); a.equal(chanceOf(6, 7), 0);
  const bids = [1, 2, 4, 6].map((count, i) => ({ by: i % 2 ? "red" : "blue", count, face: 3 })), tower = towerOf({ bids, total: 6 });
  a.deepEqual(tower.map((x) => [x.by, x.count, x.face]), bids.map((b) => [b.by, b.count, b.face])); for (let i = 1; i < 4; i++) a.ok(tower[i].strain > tower[i - 1].strain); a.ok(tower.every((x) => x.strain >= 0 && x.strain <= 1));
  a.deepEqual(towerOf({ bids: bids.map((b) => ({ ...b, truth: true, actual: 6, think: "強気" })), total: 6 }), tower); a.ok(towerOf({ bids, total: 7 })[1].strain < tower[1].strain, "サイコロが増えると、同じ宣言でも無理が減る");
});
t("塔: 揺れの角度は、無理なほど大きく、5度まで。文字でも3段階で出す", () => {
  const all = Array.from({ length: 21 }, (_, i) => swayOf(i / 20)); for (let i = 1; i < all.length; i++) a.ok(all[i] > all[i - 1]); a.ok(all[0] > 0 && all.at(-1) <= 5);
  a.deepEqual([0, 0.49, 0.5, 0.89, 0.9, 1].map(shakeOf), ["小", "小", "中", "中", "大", "大"]);
});
t("塔: サイコロの数は、公開中もそのラウンドで振った数のまま（負けて1個減った後の数にしない）", () => {
  a.equal(sizeOf({ total: 6 }, null), 6); a.equal(sizeOf({ total: 5 }, { dice: { blue: [1, 2, 3], red: [4, 5, 6] } }), 6); a.equal(sizeOf({ total: 2 }, { dice: { blue: [1], red: [4], fate: [2] } }), 3);
  a.equal(sizeOf({ total: 6 }, { dice: null }), 6, "手元に答えがまだ届いていない時");
});
t("塔: ウソなら、ついた人の方へ崩れる。本当なら崩れない", () => { const bids = [{ by: "blue" }, { by: "red" }]; a.deepEqual([fallOf({ bids, truth: false }), fallOf({ bids, truth: true })], ["red", null]); });
