// 見本の机（写真1枚＋奥行きAIの結果）から、2人対戦の戦場データ public/shared/desk.js を作る。
// 部屋（サーバー）では奥行きの計算をせず、ここで作った升目だけを使う。
// 使い方: node games/kijo/tools/make-field.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { build, CELL, NX, NZ, X0, Z0 } from "../public/solo/kijo/field.js";
import { startPose } from "../public/solo/kijo/track.js";
import { HEIGHT_STEP, onScreen } from "../public/shared/view.js";

const here = (path) => new URL(path, import.meta.url);
const bin = readFileSync(here("../public/solo/desk.bin"));
const buffer = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
const [min, max] = new Float32Array(buffer, 0, 2);
const depth = Float32Array.from(new Uint16Array(buffer, 8), (v) => min + (v / 65535) * (max - min));

const a = Math.atan2(1, 0.9);
const field = build(depth, 224, 392, 0.72 * 392, startPose([0, -Math.cos(a), -Math.sin(a)]));

// 1升 = 2バイト。1つ目は高さ、2つ目は「物の番号（0は床）」に、遊べる範囲なら 128 を足したもの
const cells = new Uint8Array(NX * NZ * 2);
for (let k = 0; k < NX * NZ; k++) {
  const x = X0 + ((k % NX) + 0.5) * CELL, z = Z0 + (Math.floor(k / NX) + 0.5) * CELL;
  const p = onScreen(x, 0, z), playable = p && p.u > 0.045 && p.u < 0.955 && p.v > 0.12 && p.v < 0.87 && !(field.out[k] > 0);
  cells[k * 2] = Math.min(255, Math.round(field.H[k] / HEIGHT_STEP));
  cells[k * 2 + 1] = Math.min(127, field.lab[k]) + (playable ? 128 : 0);
}
const text = Buffer.from(cells).toString("base64");
writeFileSync(here("../public/shared/desk.js"), `// 見本の机の升目。tools/make-field.mjs が作るので、手で直さない\nexport const DESK =\n  "${text}";\n`);
console.log(`物 ${field.obs.length}個、${Math.round(text.length / 1024)}KB`);
