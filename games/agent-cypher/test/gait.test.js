import a from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test as t } from "node:test";
import { RUN, RUNS, STAND, STRIDE, WALK, WALKS, footing, gaits, stride } from "../public/gait.js";
import { bullet, gunOf } from "../public/guns.js";
import { TYPE_IDS } from "../public/presets.js";

// 1秒に speed 進む。dir は向き
const go = (speed, n = 40, dir = 1) => Array.from({ length: n }, (_, k) => ({ x: (k * speed) / 10, y: 0, dir }));

t("足の運び: 遅ければ歩き、速ければ走り、止まれば立つ", () => {
  a.ok(gaits(go(0)).every((g) => g.mode === STAND)); a.ok(gaits(go(3.3)).slice(2).every((g) => g.mode === WALK)); a.ok(gaits(go(12)).slice(2).every((g) => g.mode === RUN));
  // 境目の速さで、歩きと走りが行き来しない
  const near = gaits(Array.from({ length: 60 }, (_, k) => k).reduce((list, k) => [...list, { x: (list.at(-1)?.x ?? 0) + (k % 2 ? 0.74 : 0.7), y: 0, dir: 1 }], []));
  a.equal(near.slice(3).filter((g, k, l) => k && g.mode !== l[k - 1].mode).length, 0);
});
t("足の運び: 絵は、進んだ距離で替わる。後ずさりでは、逆の順に替わる", () => {
  const walk = gaits(go(3)), ends = walk.at(-1).way; a.ok(Math.abs(ends - 11.7) < 0.01);
  const order = (list) => list.map((g) => footing(g.way, STRIDE[WALK]).n).filter((n, k, l) => n !== l[k - 1]);
  a.deepEqual(order(walk).slice(0, 5), [0, 1, 2, 3, 0]); a.deepEqual(order(gaits(go(3, 40, -1))).slice(0, 5), [0, 3, 2, 1, 0]);
});
t("足の運び: 歩く間、足は地面の同じ所に止まり、体だけが進む", () => {
  // 同じ絵が出ている間、絵のずれ（x）は、進んだ分だけ後ろへ戻る
  const at = (way) => stride({ mode: WALK, way, flat: 1 }), p = at(1), q = at(1.4); a.equal(p.body, q.body); a.ok(Math.abs(1 + p.x - (1.4 + q.x)) < 1e-9);
  a.equal(at(0).body, WALKS[0]); a.equal(stride({ mode: RUN, way: 0, flat: 1 }).body, RUNS[0]); a.equal(stride({ mode: STAND, way: 3, flat: 1 }).body, 0);
});
t("弾: どの型も、撃ってから届くまで、数でない座標を描かない", () => {
  let drawn = 0; const ctx = new Proxy({}, { get: (o, k) => o[k] ?? ((...v) => { drawn++; a.ok(v.every((n) => typeof n !== "number" || Number.isFinite(n)), String(k)); }), set: (o, k, v) => { o[k] = v; return true; } });
  for (const id of [...TYPE_IDS, "standard"]) for (const go of [0, 0.01, 0.5, 1]) { drawn = 0; bullet(ctx, gunOf(id), { px: 100, py: 50, ux: 0.6, uy: -0.8, K: 12, far: 200, go, t: 40, color: "#f00", ink: "#000", core: "#fff" }); a.ok(drawn > 0, id); }
});
t("絵と弾: どの型にも、歩きと走りの絵と、その型だけの弾の形がある", () => {
  for (const id of [...TYPE_IDS, "standard"]) for (const p of [...WALKS, ...RUNS]) a.ok(readFileSync(new URL(`../public/art/${id}-${p}.webp`, import.meta.url)).length > 1000);
  a.equal(new Set([...TYPE_IDS, "standard"].map((id) => gunOf(id).shape)).size, new Set([...TYPE_IDS, "standard"]).size);
});
