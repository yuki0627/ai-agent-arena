// 効果音の mp3 を作り直す道具。遊ぶ時には使わない。
//   node games/agent-cypher/tools/make-sounds.mjs <Kenney の素材を展開したフォルダ> を動かし、出てきた URL をブラウザで開く。
//   機体の声や旋律（synth.js で合成）に、Kenney の CC0 の素材を重ね、大きさをそろえて public/sfx/ に書き出す。ffmpeg が要る。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const HERE = import.meta.dirname, OUT = path.join(HERE, "../public/sfx"), CC0 = process.argv[2] && path.resolve(process.argv[2]), PORT = Number(process.env.PORT ?? 8861);
if (!CC0 || !fs.existsSync(CC0)) { console.error("Kenney の素材のフォルダを渡してください"); process.exit(1); }
const names = Object.keys(JSON.parse(fs.readFileSync(path.join(HERE, "../sfx.json"), "utf8")));
const PACK = { s: "sci-fi-sounds", i: "impact-sounds", u: "interface-sounds" };

// 名前: [合成音の大きさ, 素材…]。素材は [ファイル, 大きさ, 速さ（低くするなら1未満）, 遅らせる秒数, 使う長さ]
const MIX = {
  entry: [0.4, ["i:impactPlate_heavy_000", 1, 0.8], ["s:lowFrequency_explosion_001", 0.6, 1.4]],
  count: [0.6, ["i:impactMetal_heavy_002", 0.7, 1.1]],
  go: [0.6, ["i:impactBell_heavy_000", 0.8, 0.9], ["s:lowFrequency_explosion_001", 0.8]],
  gun: [0.35, ["s:laserSmall_000", 1, 1.1]],
  "gun-heavy": [0.4, ["s:laserSmall_002", 1, 0.75], ["i:impactGeneric_light_000", 0.4]],
  hit: [0.3, ["i:impactMetal_light_001", 1]],
  wall: [0.2, ["i:impactPlate_light_002", 1, 1.2]],
  missile: [0.4, ["s:thrusterFire_000", 0.9, 1.2, 0, 0.7], ["s:laserLarge_000", 0.4, 0.8]],
  boom: [0.4, ["s:explosionCrunch_002", 1], ["s:impactMetal_000", 0.4, 0.8, 0.05]],
  blast: [0.3, ["s:explosionCrunch_000", 1, 1.15]],
  dash: [0.5, ["s:thrusterFire_002", 0.7, 1.7, 0, 0.4]],
  whiff: [0.5, ["s:thrusterFire_001", 0.7, 2.4, 0, 0.3]],
  "melee-gorilla": [0.5, ["i:impactPunch_heavy_000", 1, 0.75], ["i:impactPlate_heavy_002", 0.7, 0.8]],
  "melee-cheetah": [0.5, ["i:impactPunch_medium_001", 1, 1.15], ["i:impactMetal_light_000", 0.7, 1.2, 0.03]],
  "melee-turtle": [0.5, ["i:impactPunch_heavy_002", 0.8, 0.7], ["i:impactBell_heavy_002", 0.7, 0.7]],
  "melee-eagle": [0.5, ["i:impactPunch_medium_000", 0.9], ["i:impactTin_medium_000", 0.9, 1.1, 0.02]],
  "melee-snake": [0.5, ["i:impactSoft_heavy_001", 1, 1.1], ["i:impactMetal_medium_000", 0.7]],
  "melee-fox": [0.5, ["i:impactPunch_medium_002", 1, 1.25], ["i:impactPlate_light_000", 0.6, 1.2, 0.02]],
  "melee-standard": [0.5, ["i:impactPunch_heavy_001", 1], ["i:impactMetal_medium_001", 0.7]],
  overheat: [0.6, ["s:forceField_001", 0.6, 0.7]],
  low: [0.8],
  burn: [0.8, ["s:forceField_002", 0.3, 1.4, 0, 0.3]],
  item: [0.8, ["s:forceField_000", 0.4, 1.3]],
  heal: [0.8, ["s:forceField_000", 0.4, 1.6]],
  zone: [0.8, ["s:lowFrequency_explosion_000", 0.7, 0.9]],
  "zone-stop": [0.5, ["i:impactPlate_heavy_001", 1, 0.6], ["s:impactMetal_001", 0.5, 0.6]],
  duel: [0.7, ["i:impactBell_heavy_001", 0.8, 0.6], ["s:lowFrequency_explosion_001", 0.7, 0.8]],
  out: [0.6, ["s:explosionCrunch_001", 1, 0.8], ["s:lowFrequency_explosion_000", 0.9, 1.1], ["s:impactMetal_000", 0.5, 0.7, 0.35], ["i:impactPlate_light_001", 0.4, 0.8, 0.7]],
  tock: [0.7, ["i:impactMetal_heavy_000", 0.5]],
  win: [0.8, ["i:impactBell_heavy_000", 0.5, 1, 0.48], ["s:lowFrequency_explosion_001", 0.5, 1, 0.48]],
  reveal: [0.8, ["i:impactPlate_heavy_000", 0.7, 0.8, 0.52]],
  bell: [0.5, ["i:impactBell_heavy_000", 1, 1.3], ["i:impactBell_heavy_000", 0.8, 1.3, 0.22]],
  champion: [0.8, ["i:impactBell_heavy_001", 0.5, 1, 1.33], ["s:lowFrequency_explosion_000", 0.5, 1, 1.33]],
};
const HURT = "i:impactMetal_medium_003", DOWN = [["i:impactPlate_heavy_003", 0.9, 0.7, 0.35], ["s:impactMetal_002", 0.6, 0.7, 0.55]]; // 被弾は金属のきしみ、脱落は倒れて床に落ちる音
const mixOf = (name) => MIX[name] ?? (name.startsWith("hurt-") ? [0.9, [HURT, 0.5, 0.9]] : name.startsWith("down-") ? [0.9, ...DOWN] : [1]);

const RATE = 44100, LOUD = 0.2, PEAK = 0.9; // 一番大きい0.05秒の平均の大きさをそろえる。釣り合いは sfx.json の volume で付ける
const page = `<!doctype html><meta charset="utf-8"><pre id="log">作っています…</pre><script type="module">
import { SYNTH } from "/synth.js";
const list = await (await fetch("/list")).json(), log = document.getElementById("log"), cache = {};
for (const { name, seconds, mix: [own, ...layers] } of list) {
  const c = new OfflineAudioContext(1, Math.ceil((seconds + 0.9) * ${RATE}), ${RATE}), g = c.createGain(); g.gain.value = own; g.connect(c.destination);
  SYNTH[name]?.(c, g);
  for (const [file, gain, rate = 1, delay = 0, length] of layers) {
    cache[file] ??= await (await fetch("/cc0/" + file)).arrayBuffer(); const s = c.createBufferSource(), v = c.createGain(); s.buffer = await c.decodeAudioData(cache[file].slice(0)); s.playbackRate.value = rate; v.gain.value = gain;
    if (length) { v.gain.setValueAtTime(gain, delay + length * 0.4); v.gain.linearRampToValueAtTime(0, delay + length); }
    s.connect(v).connect(c.destination); s.start(delay); if (length) s.stop(delay + length);
  }
  const d = (await c.startRendering()).getChannelData(0), step = ${RATE} / 20; let end = d.length, peak = 0, loud = 0;
  while (end > step && Math.abs(d[end - 1]) < 0.002) end--;
  for (let i = 0; i < end; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i + step <= end; i += step >> 1) { let n = 0; for (let k = 0; k < step; k++) n += d[i + k] ** 2; loud = Math.max(loud, Math.sqrt(n / step)); }
  const up = Math.min(${LOUD} / loud, ${PEAK} / peak), tail = Math.min(end, ${RATE} * 0.03), out = new Float32Array(end);
  if (!(up > 0 && up < 1000)) throw new Error(name + " の大きさを測れません"); // 無音のまま書き出さない
  for (let i = 0; i < end; i++) out[i] = d[i] * up * Math.min(1, (end - i) / tail);
  const r = await fetch("/save/" + name, { method: "POST", body: out.buffer }); log.textContent += "\\n" + name + " " + (end / ${RATE}).toFixed(2) + "秒 " + (await r.text());
}
log.textContent += "\\nできました"; document.title = "done"; fetch("/done", { method: "POST" });
</script>`;

const server = http.createServer(async (req, res) => {
  // ほかのページから書き込まれないよう、この道具のページからの依頼だけを受ける
  let url; try { url = decodeURIComponent(req.url); } catch { res.writeHead(400); return res.end(); }
  const mine = `127.0.0.1:${PORT}`, writes = /^\/(save\/|done)/.test(url);
  if (req.headers.host !== mine || (writes && (req.method !== "POST" || req.headers.origin !== `http://${mine}`))) { res.writeHead(403); return res.end(); }
  const send = (type, body) => { res.writeHead(200, { "content-type": type }); res.end(body); };
  const seconds = JSON.parse(fs.readFileSync(path.join(HERE, "../sfx.json"), "utf8"));
  if (url === "/") return send("text/html", page);
  if (url === "/synth.js") return send("text/javascript", fs.readFileSync(path.join(HERE, "synth.js")));
  if (url === "/list") return send("application/json", JSON.stringify(names.map((name) => ({ name, seconds: seconds[name].seconds, mix: mixOf(name) }))));
  const cc0 = url.match(/^\/cc0\/([siu]):([A-Za-z]+_[A-Za-z]*_?\d{3}|[A-Za-z]+_\d{3})$/);
  if (cc0) return send("audio/ogg", fs.readFileSync(path.join(CC0, PACK[cc0[1]], "Audio", `${cc0[2]}.ogg`)));
  const save = url.match(/^\/save\/([a-z0-9-]+)$/);
  if (save && names.includes(save[1])) {
    const parts = []; let size = 0; for await (const x of req) { if ((size += x.length) > 4e6) return req.destroy(); parts.push(x); }
    const raw = path.join(os.tmpdir(), `cypher-${save[1]}.f32`), file = path.join(OUT, `${save[1]}.mp3`); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(raw, Buffer.concat(parts));
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "f32le", "-ar", RATE, "-ac", 1, "-i", raw, "-map_metadata", "-1", "-c:a", "libmp3lame", "-sample_fmt", "s16p", "-b:a", "80k", file].map(String)); fs.unlinkSync(raw);
    return send("text/plain", `${Math.round(fs.statSync(file).size / 1024)}KB`);
  }
  if (url === "/done") {
    // 出どころを、一覧にも書いておく（公開ファイルをまとめる時に確かめられる）
    const row = ([name, { prompt, ...x }]) => [name, { ...x, source: `自作の合成音${mixOf(name).slice(1).map(([f]) => ` + ${f.replace(/^([siu]):/, (_, k) => `${PACK[k]}/`)}`).join("")}${mixOf(name).length > 1 ? "（Kenney、CC0 1.0）" : ""}` }];
    fs.writeFileSync(path.join(HERE, "../sfx.json"), `{\n${Object.entries(seconds).map(row).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`); send("text/plain", "ok"); console.log("できました"); return server.close(() => process.exit(0)); }
  res.writeHead(404); res.end();
});
server.listen(PORT, "127.0.0.1", () => console.log(`http://127.0.0.1:${PORT}/`));
