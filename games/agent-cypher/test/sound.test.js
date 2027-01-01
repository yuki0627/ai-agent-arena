import t from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import { simulate } from "../public/engine.js";
import { TYPE_IDS, practiceBot } from "../public/presets.js";
import { soundTrack } from "../public/track.js";
import { SYNTH } from "../tools/synth.js";
import { msAt, showMs } from "../public/timeline.js";

const list = JSON.parse(fs.readFileSync(new URL("../sfx.json", import.meta.url))), names = Object.keys(list), SCENES = ["result", "reveal", "bell", "join", "champion", "tock", "you-out"];

t("効果音の一覧: 全部に音のファイルと、作り直すための合成音がある。合計は1MBまで。余ったファイルはない", () => {
  const dir = new URL("../public/sfx/", import.meta.url), files = fs.readdirSync(dir).sort();
  for (const name of names) a.equal(typeof SYNTH[name], "function", name);
  a.deepEqual(files, names.map((n) => `${n}.mp3`).sort()); a.ok(files.reduce((n, f) => n + fs.statSync(new URL(f, dir)).size, 0) < 1e6);
  for (const id of [...TYPE_IDS, "standard"]) for (const k of ["melee", "hurt", "down"]) a.ok(names.includes(`${k}-${id}`), `${k}-${id}`);
  a.deepEqual(Object.keys(SYNTH).filter((n) => !names.includes(n)), []);
});

// mp3 の各フレームには、音の中身の量（part2_3_length）が書いてある。無音のフレームでは 0 になる
function loudFrames(b) {
  const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]; let at = 0, n = 0, all = 0;
  while (at + 40 < b.length) {
    if (b[at] !== 0xff || (b[at + 1] & 0xfe) !== 0xfa) { at++; continue; } // MPEG1 Layer3
    const size = Math.floor((144000 * RATES[b[at + 2] >> 4]) / 44100) + ((b[at + 2] >> 1) & 1), mono = b[at + 3] >> 6 === 3; a.ok(mono && size > 0, "モノラル・44.1kHz の mp3");
    all++; n += (((b[at + 6] & 0x3f) << 6) | (b[at + 7] >> 2)) > 60; at += size;
  }
  return n / all;
}
t("効果音は、無音ではない", () => { for (const name of names) a.ok(loudFrames(fs.readFileSync(new URL(`../public/sfx/${name}.mp3`, import.meta.url))) > 0.3, name); });

t("対戦の音:時刻の順に並び、再生の長さに収まり、一覧にある音だけを使う。大事な音は必ず入る", () => {
  const used = new Set(SCENES);
  for (let n = 0; n < 60; n++) {
    const crew = [0, 1, 2, 3].map((i) => practiceBot(n + i * (1 + (n % 2)))), rec = simulate(crew, n * 7919 + 1), track = soundTrack(rec, crew), count = (name) => track.filter((x) => x.name === name).length;
    track.forEach((x, i) => { used.add(x.name); a.ok(names.includes(x.name), x.name); a.ok(x.at >= 0 && x.at <= showMs(rec), `${x.name} ${x.at}`); a.ok(!i || x.at >= track[i - 1].at); a.ok(x.x === undefined || Math.abs(x.x) <= 90, `${x.name} ${x.x}`); });
    a.equal(count("entry"), 4); a.equal(count("count"), 3); a.equal(count("go"), 1); a.equal(count("win"), 1); a.equal(count("out"), rec.events.filter((e) => e.type === "out").length); a.ok(count("low") <= 4);
    const duo = rec.events.find((e) => e.type === "duo" && e.t < rec.ticks); a.deepEqual(track.filter((x) => x.name === "duel").map((x) => x.at), duo ? [Math.round(msAt(rec, duo.t))] : []); // 一騎打ちの合図は、始まる瞬間だけ
  }
  const calm = { ...practiceBot(1), rules: [{ when: [{ kind: "near_edge" }], do: "return_zone" }, { when: [{ kind: "always" }], do: "wait" }] }, long = simulate([calm, calm, calm, calm], 3); a.equal(long.ticks, 90 * 20); for (const x of soundTrack(long, [calm, calm, calm, calm])) used.add(x.name); // 90秒まで続く試合の音
  const stay = { ...practiceBot(0), rules: [{ when: [{ kind: "always" }], do: "wait" }] }, outside = simulate([stay, stay, stay, stay], 1); for (const x of soundTrack(outside, [stay, stay, stay, stay])) used.add(x.name); // その場で待つ機体は、縮む円の外に残る。経路が変わって、上の試合では円の外に出なくなっても、円の外の音が鳴ることを確かめる
  const quiet = names.filter((x) => !used.has(x) && !/^(melee|hurt|down)-/.test(x)); a.deepEqual(quiet, []); // 書いただけで鳴らない音がない
});
