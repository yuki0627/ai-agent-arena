// 効果音の一覧（games/<id>/sfx.json）を読み、確かめる。まとめる時（assemble.js）と、作る時（make-sfx.js）の両方で使う。
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SYNTH } from "../site/sfx.js";

export const MAX_BYTES = 1_000_000; // 1つのゲームの mp3 の合計
export const MODEL = "eleven_text_to_sound_v3";
export const hashOf = ({ prompt, seconds }) => crypto.createHash("sha256").update(JSON.stringify([MODEL, prompt, seconds])).digest("hex").slice(0, 12);

export function readSounds(gameDir) {
  const file = path.join(gameDir, "sfx.json");
  if (!fs.existsSync(file)) return null;
  const list = JSON.parse(fs.readFileSync(file, "utf8")), where = path.basename(gameDir);
  for (const [name, x] of Object.entries(list)) {
    const bad = (why) => { throw new Error(`${where}/sfx.json の ${name}: ${why}`); };
    if (!/^[a-z][a-z0-9-]*$/.test(name)) bad("名前は、英小文字・数字・ハイフンで書きます");
    if (typeof x.prompt !== "string" || !x.prompt.trim()) bad("prompt（英語の生成用の文）がありません");
    if (!(x.seconds >= 0.5 && x.seconds <= 5)) bad("seconds は 0.5 から 5 です");
    if (typeof x.scene !== "string" || !x.scene.trim()) bad("scene（鳴る場面）がありません");
    if (!Object.hasOwn(SYNTH, x.synth)) bad(`synth は ${Object.keys(SYNTH).join("・")} のどれかです`);
    if (x.volume !== undefined && !(x.volume > 0 && x.volume <= 2)) bad("volume は 0 より大きく、2 までです");
  }
  return list;
}

// 画面に渡す一覧。生成用の文は画面には要らないので入れない
export function manifest(gameDir) {
  const list = readSounds(gameDir);
  return list && Object.fromEntries(Object.entries(list).map(([name, { synth, volume }]) => {
    const file = `${name}.mp3`, made = fs.existsSync(path.join(gameDir, "public", "sfx", file));
    return [name, { synth, ...(volume !== undefined && { volume }), ...(made && { file }) }];
  }));
}
