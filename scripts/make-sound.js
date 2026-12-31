// 音源のファイルから、公開する mp3 を作る。ffmpeg が要る。遊ぶたびには作らず、できた mp3 をコミットする。
//   node scripts/make-sound.js --from <音源のフォルダ>                 効果音と BGM を全部作り直す
//   node scripts/make-sound.js --from <音源のフォルダ> --only doubt    名前で選ぶ（曲は id）
// 音源のフォルダは、`sfx/<パック名>/Audio/*.ogg` と `bgm/*` の形で置く。入手先は SOUNDS.md にある。
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { GAMES } from "../games/registry.js";
import { readSounds, readTracks } from "./sounds.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PAD = 0.25; // 曲の前後に足す、続きの音（秒）。mp3 は前後に短い無音が付くことがあり、端末によって長さも違う。その内側だけを繰り返せば、ずれても途切れない
const LOUDNESS = -23; // 曲の大きさ（LUFS）
const LOUD = -15; // 効果音の大きさ（LUFS）
const run = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "ignore", "inherit"] });
const loudness = (file) => Number(spawnSync("ffmpeg", ["-nostats", "-i", file, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr.match(/I:\s+(-?[\d.]+) LUFS\s+Threshold/)?.[1]);
const peak = (file) => Number(spawnSync("ffmpeg", ["-nostats", "-i", file, "-af", "astats=measure_perchannel=none", "-f", "null", "-"], { encoding: "utf8" }).stderr.match(/Peak level dB: (-?[\d.]+)/)?.[1]);
// 短い音の聞こえの大きさ。0.4秒ごとに測った中の、いちばん大きい値
const loudest = (file) => Math.max(...[...spawnSync("ffmpeg", ["-nostats", "-i", file, "-af", "apad=pad_dur=1,ebur128=framelog=verbose", "-v", "verbose", "-f", "null", "-"], { encoding: "utf8" }).stderr.matchAll(/ M:\s*(-?[\d.]+) /g)].map((x) => Number(x[1])));

// 効果音: mix に並べた音を重ね、聞こえの大きさを LOUD にそろえる（いちばん大きい所が -1.5dB を超えない範囲で）。大きさの差は sfx.json の volume で付ける
function effect(from, mix, seconds, out, tmp) {
  const parts = mix.map(({ at = 0, rate = 1, volume = 1, low }, i) => `[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo,asetrate=${Math.round(44100 * rate)},aresample=44100,${low ? `lowpass=f=${low},` : ""}volume=${volume},adelay=${Math.round(at * 1000)}:all=1[p${i}]`);
  const graph = `${parts.join(";")};${mix.map((_, i) => `[p${i}]`).join("")}amix=inputs=${mix.length}:duration=longest:normalize=0,pan=mono|c0=0.5*c0+0.5*c1,atrim=0:${seconds},afade=t=out:st=${Math.max(0, seconds - 0.12)}:d=0.12[o]`;
  const inputs = mix.flatMap(({ file }) => { const [pack, name] = file.split("/"); return ["-i", path.join(from, "sfx", pack, "Audio", `${name}.ogg`)]; });
  run([...inputs, "-filter_complex", graph, "-map", "[o]", "-c:a", "pcm_f32le", tmp]);
  run(["-i", tmp, "-af", `volume=${Math.min(-1.5 - peak(tmp), LOUD - loudest(tmp))}dB`, "-ac", "1", "-b:a", "64k", "-map_metadata", "-1", out]);
}
// 曲: length で切り、余りの響きは頭に重ねる（tail が true の時）。前後に PAD だけ続きを付ける
function tune(from, { source, length, tail }, out, tmp) {
  const cut = "aformat=sample_rates=44100:channel_layouts=stereo", input = path.join(from, "bgm", source);
  run(["-i", input, "-filter_complex", tail ? `[0:a]${cut},asplit[a][b];[a]atrim=0:${length}[m];[b]atrim=start=${length},asetpts=PTS-STARTPTS[t];[m][t]amix=inputs=2:duration=first:normalize=0[o]` : `[0:a]${cut},atrim=0:${length}[o]`, "-map", "[o]", "-c:a", "pcm_f32le", tmp]);
  run(["-i", tmp, "-filter_complex", `[0:a]volume=${LOUDNESS - loudness(tmp)}dB,asplit=3[x][y][z];[x]atrim=start=${length - PAD},asetpts=PTS-STARTPTS[a];[y]asetpts=PTS-STARTPTS[b];[z]atrim=0:${PAD}[c];[a][b][c]concat=n=3:v=0:a=1[o]`, "-map", "[o]", "-b:a", "96k", "-map_metadata", "-1", out]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { from: { type: "string" }, only: { type: "string" } } });
  if (!values.from) throw new Error("--from に、音源のフォルダを書いてください（入手先は SOUNDS.md）");
  const tmp = path.join(fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? "/tmp"), "sound-")), "mix.wav"), want = (name) => !values.only || values.only === name;
  const done = (out) => console.log(`  ${path.relative(ROOT, out)}  ${Math.round(fs.statSync(out).size / 1024)}KB  ${loudest(out)} LUFS（最大）  最大 ${peak(out)}dB`);
  try {
    for (const g of GAMES) for (const [name, { mix, seconds }] of Object.entries(readSounds(path.join(ROOT, "games", g.id)) ?? {})) if (mix && want(name)) {
      const dir = path.join(ROOT, "games", g.id, "public", "sfx"), out = path.join(dir, `${name}.mp3`); fs.mkdirSync(dir, { recursive: true }); effect(values.from, mix, seconds, out, tmp); done(out);
    }
    for (const x of readTracks(path.join(ROOT, "site", "bgm"), { made: false })) if (x.source && want(x.id)) { const out = path.join(ROOT, "site", "bgm", x.file); tune(values.from, x, out, tmp); done(out); }
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true }); }
}
