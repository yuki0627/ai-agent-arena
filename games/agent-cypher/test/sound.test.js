import t from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import { simulate } from "../public/engine.js";
import { TYPE_IDS, practiceBot } from "../public/presets.js";
import { soundTrack } from "../public/track.js";
import { SYNTH } from "../public/synth.js";
import { showMs } from "../public/timeline.js";

const list = JSON.parse(fs.readFileSync(new URL("../sfx.json", import.meta.url))), names = list.map((x) => x.name), SCENES = ["result", "reveal", "bell", "join", "champion", "tock"];

t("効果音の一覧: 名前の重なりがなく、曲のほかは、全部に合成音がある", () => {
  a.equal(new Set(names).size, names.length);
  for (const x of list) { a.ok(x.seconds >= 0.5 && x.seconds <= 30 && x.scene && x.prompt, x.name); if (!x.loop) a.equal(typeof SYNTH[x.name], "function", x.name); }
  for (const id of [...TYPE_IDS, "standard"]) for (const k of ["melee", "hurt", "down"]) a.ok(names.includes(`${k}-${id}`), `${k}-${id}`);
  a.deepEqual(Object.keys(SYNTH).filter((n) => !names.includes(n)), []);
});

t("対戦の音: 時刻の順に並び、再生の長さに収まり、一覧にある音だけを使う。大事な音は必ず入る", () => {
  const used = new Set(SCENES);
  for (let n = 0; n < 60; n++) {
    const crew = [0, 1, 2, 3].map((i) => practiceBot(n + i * (1 + (n % 2)))), rec = simulate(crew, n * 7919 + 1), track = soundTrack(rec, crew), count = (name) => track.filter((x) => x.name === name).length;
    track.forEach((x, i) => { used.add(x.name); a.ok(names.includes(x.name), x.name); a.ok(x.at >= 0 && x.at <= showMs(rec), `${x.name} ${x.at}`); a.ok(!i || x.at >= track[i - 1].at); a.ok(x.x === undefined || Math.abs(x.x) <= 90, `${x.name} ${x.x}`); });
    a.equal(count("entry"), 4); a.equal(count("count"), 3); a.equal(count("go"), 1); a.equal(count("win"), 1); a.equal(count("out"), rec.events.filter((e) => e.type === "out").length); a.ok(count("low") <= 4 && count("duel") <= 1);
  }
  const quiet = names.filter((x) => !used.has(x) && !/^(bgm|melee|hurt|down)-/.test(x)); a.deepEqual(quiet, []); // 書いただけで鳴らない音がない
});
