// 効果音の一覧（games/<id>/sfx.json）と、曲の一覧（site/bgm/tracks.json）を読み、確かめる。まとめる時（assemble.js）と、作る時（make-sound.js）の両方で使う。
import fs from "node:fs";
import path from "node:path";
import { SYNTH } from "../site/sfx.js";

export const MAX_BYTES = 1_000_000; // 1つのゲームの、効果音の mp3 の合計
export const MAX_BGM_BYTES = 8_000_000; // 曲の合計。画面が読み込むのは、選んだ1曲だけ

export function readSounds(gameDir) {
  const file = path.join(gameDir, "sfx.json");
  if (!fs.existsSync(file)) return null;
  const list = JSON.parse(fs.readFileSync(file, "utf8")), where = path.basename(gameDir);
  for (const [name, x] of Object.entries(list)) {
    const bad = (why) => { throw new Error(`${where}/sfx.json の ${name}: ${why}`); }, range = (key, min, max) => { if (x[key] !== undefined && !(x[key] >= min && x[key] <= max)) bad(`${key} は ${min} から ${max} です`); };
    if (!/^[a-z][a-z0-9-]*$/.test(name)) bad("名前は、英小文字・数字・ハイフンで書きます");
    if (typeof x.scene !== "string" || !x.scene.trim()) bad("scene（鳴る場面）がありません");
    if (x.synth !== undefined && !Object.hasOwn(SYNTH, x.synth)) bad(`synth は ${Object.keys(SYNTH).join("・")} のどれかです`);
    range("volume", 0, 2); range("every", 0, 60_000); range("max", 1, 32); range("seconds", 0.05, 10);
    if (x.mix && !(x.seconds && Array.isArray(x.mix) && x.mix.length && x.mix.every((m) => /^[\w-]+\/[\w-]+$/.test(m.file)))) bad("mix には、file（パック名/音の名前）を並べ、seconds（長さ）も書きます");
    if (made(gameDir, name) && !x.mix && !(typeof x.source === "string" && x.source.trim())) bad("mp3 があるのに、出どころがありません。mix か source に書きます");
  }
  return list;
}
const made = (gameDir, name) => fs.existsSync(path.join(gameDir, "public", "sfx", `${name}.mp3`));

// 画面に渡す一覧。画面に要る項目だけにする
export function manifest(gameDir) {
  const list = readSounds(gameDir);
  return list && Object.fromEntries(Object.entries(list).map(([name, { synth, volume, every, max }]) => [name, { synth, volume, every, max, ...(made(gameDir, name) && { file: `${name}.mp3` }) }]));
}

// made: mp3 がそろっているかも見る。これから作る時（make-sound.js）は false
export function readTracks(dir, { made = true } = {}) {
  const list = JSON.parse(fs.readFileSync(path.join(dir, "tracks.json"), "utf8")), seen = new Set();
  for (const x of list) {
    const bad = (why) => { throw new Error(`bgm/tracks.json の ${x.id}: ${why}`); };
    if (!/^[a-z0-9][a-z0-9-]*$/.test(x.id) || x.id === "none" || seen.has(x.id)) bad("id は、ほかと重ならない英小文字・数字・ハイフンで書きます"); seen.add(x.id);
    for (const key of ["name", "author", "page", "license"]) if (typeof x[key] !== "string" || !x[key].trim()) bad(`${key} がありません`);
    if (!/^https:\/\//.test(x.page)) bad("page は、曲を配っているページの URL です");
    if (!/^[\w-]+\.mp3$/.test(x.file) || (made && !fs.existsSync(path.join(dir, x.file)))) bad("file の mp3 が site/bgm/ にありません");
    if (x.loop && !(x.loop.length === 2 && x.loop[0] >= 0 && x.loop[1] > x.loop[0])) bad("loop は [繰り返しの始まり, 終わり]（秒）です");
  }
  return list;
}
