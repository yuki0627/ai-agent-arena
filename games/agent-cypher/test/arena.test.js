// 対戦の描画（arena.js）。本物の createArena を、作り物の絵筆（canvas）と音で動かす。絵の中身ではなく、描き終わることと、鳴らす音を確かめる
import t from "node:test";
import a from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { simulate } from "../public/engine.js";
import { TYPE_IDS, practiceBot } from "../public/presets.js";
import { INTRO_MS, msAt } from "../public/timeline.js";

const SOUND = `data:text/javascript,${encodeURIComponent("export const mood = () => {}, play = (name) => { globalThis.played.push(name); };")}`;
registerHooks({ resolve: (spec, ctx, next) => (spec === "./sound.js" ? { url: SOUND, format: "module", shortCircuit: true } : next(spec, ctx)) });

const LIMIT = 200000; // 1コマで絵筆を動かしてよい回数。これを超えたら、終わらない繰り返しとみなして止める
const crew = [0, 1, 2, 3].map(practiceBot), roster = TYPE_IDS.slice(0, 4).map((type, i) => ({ id: `p${i}`, name: `機体${i}`, type }));

// box は絵の大きさ。frame() で1コマ進め、絵筆を動かした回数を返す。resize() は、大きさが変わった知らせ
async function field({ rec, elapsed, box, me = -1 }, run) {
  const { window } = new JSDOM("<!doctype html><body></body>", { url: "https://arena.test/games/agent-cypher/play/room" }), saved = {}, played = []; let queue = [], count = 0, watchers = [];
  const own = { measureText: () => ({ width: 50 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) }, touch = () => { if (++count > LIMIT) throw new Error("描画が終わらない"); };
  const pen = new Proxy(own, { get: (all, key) => all[key] ?? touch });
  window.HTMLCanvasElement.prototype.getContext = () => pen; window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, width: box.w, height: box.h });
  class Observer { constructor(run) { this.run = run; } observe() { watchers.push(this.run); } disconnect() { watchers = watchers.filter((x) => x !== this.run); } }
  const globals = { window, document: window.document, played, Image: class {}, ResizeObserver: Observer, devicePixelRatio: 1, getComputedStyle: window.getComputedStyle.bind(window), matchMedia: () => ({ matches: true }) /* 動きを減らす設定 */, requestAnimationFrame: (f) => queue.push(f) };
  for (const [k, value] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); }
  let arena; try {
    const { createArena } = await import("../public/arena.js"); arena = createArena({ rec, roster, me, elapsed }); window.document.body.append(arena.root);
    await run({ arena, played, waiting: () => queue.length, resize: () => { for (const f of watchers) f(); }, frame: () => { const now = queue; queue = []; count = 0; for (const f of now) f(0); return count; } });
  } finally { arena?.stop(); for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
}

t("描画: 絵の高さが0や、ごく低い時も、動きを減らす設定で固まらない。高さが戻れば、続きを描く", async () => {
  const rec = simulate(crew, 7), box = { w: 667, h: 0 };
  await field({ rec, box, me: 0, elapsed: () => INTRO_MS + 1000 }, ({ frame, resize, waiting }) => {
    for (let n = 0; n < 3; n++) { a.equal(frame(), 0, "高さが無い間は、描かない"); a.equal(waiting(), 1, "次のコマを待っている"); }
    for (const h of [3, 20, 192, 0, 320]) { box.h = h; resize(); const n = frame(); a.ok(h ? n > 100 : n === 0, `高さ${h}: ${n}回`); a.equal(waiting(), 1); }
  });
});
t("描画: 背の低いスマホの横向きでも、戦いの絵に最低の高さがある", () => {
  const css = readFileSync(new URL("../public/style.css", import.meta.url), "utf8"), [, least] = css.match(/\.phone\.wide \.hand:has\(\.mine\) \.view \{ height: max\((\d+)rem, min\(104vw, 100dvh - 332px\)\); \}/) ?? [];
  a.ok(Number(least) >= 10, `${least}`);
});
t("掛け声の音: 脱落した後に届いた掛け声では鳴らさず、動いている機体の掛け声では1回だけ鳴らす", async () => {
  // 先に落ちた機体（out.who）と、最後まで残った機体（alive）がいる戦い
  let rec, out, alive; for (let seed = 0; seed < 50 && !(out && alive >= 0); seed++) { rec = simulate(crew, seed); out = rec.events.find((e) => e.type === "out" && e.t < rec.ticks - 40); alive = rec.bots.findIndex((b) => b.alive); } a.ok(out && alive >= 0);
  const gone = msAt(rec, out.t), at = gone - 200, now = gone + 200; // 脱落の200ミリ秒前に出て、200ミリ秒後に届いた
  await field({ rec, box: { w: 800, h: 600 }, elapsed: () => now }, ({ arena, played, frame }) => {
    arena.roars([]); a.ok(frame() > 100); played.length = 0;
    arena.roars([{ who: out.who, word: 0, at }]); frame(); frame(); a.deepEqual(played, []);
    arena.roars([{ who: out.who, word: 0, at }, { who: alive, word: 1, at }]); frame(); frame(); a.deepEqual(played, ["entry", `melee-${roster[alive].type}`]);
  });
});
