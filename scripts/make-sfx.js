// 全部のゲームの sfx.json から、まだない効果音と、文か秒数を変えた効果音を、ElevenLabs でまとめて作る。
// 作った mp3 は games/<id>/public/sfx/ に入る。遊ぶたびには作らないので、コミットして公開する。
//   node scripts/make-sfx.js                  何を作るかと、使うクレジットだけを見る
//   ELEVENLABS_API_KEY=… node scripts/make-sfx.js --go [--game liars-dice] [--only doubt] [--max 1500]
// --only を付けると、その名前の音を、すでにあっても作り直す。--max は使うクレジットの上限（既定 1500）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { GAMES } from "../games/registry.js";
import { MAX_BYTES, MODEL, hashOf, readSounds } from "./sfx.js";

const PER_SECOND = 40; // 秒数を指定した時の、1秒あたりのクレジット（2026-12-31 に公式の説明で確認）
const ENDPOINT = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_64";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// made.json に、どの文から作ったかを残す。文を変えた音だけを作り直すため
export function plan(gameDir, only) {
  const list = readSounds(gameDir) ?? {}, dir = path.join(gameDir, "public", "sfx"), log = path.join(gameDir, "sfx-made.json");
  const made = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, "utf8")) : {};
  const jobs = Object.entries(list).filter(([name, x]) => (only ? name === only : made[name] !== hashOf(x) || !fs.existsSync(path.join(dir, `${name}.mp3`)))).map(([name, { prompt, seconds, scene }]) => ({ name, prompt, seconds, scene, credits: Math.ceil(seconds * PER_SECOND) }));
  return { dir, log, made, jobs };
}

// 失敗したら、別の方法に替えずに止まる。途中までに作った音は残り、次は続きから作る
export async function make({ dir, log, made, jobs }, apiKey) {
  fs.mkdirSync(dir, { recursive: true });
  for (const job of jobs) {
    const res = await fetch(ENDPOINT, { method: "POST", signal: AbortSignal.timeout(90_000), headers: { "content-type": "application/json", "xi-api-key": apiKey }, body: JSON.stringify({ text: job.prompt, duration_seconds: job.seconds, prompt_influence: 0.5, model_id: MODEL }) })
      .catch((e) => { throw new Error(`${job.name}: 通信できませんでした（${e?.name}）`); }); // 元の文には、送ったヘッダー（キー）が入ることがあるので出さない
    if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/")) {
      const code = (await res.json().catch(() => null))?.detail?.status;
      throw new Error(`${job.name}: 作れませんでした（${res.status}${typeof code === "string" ? ` ${code}` : ""}）`);
    }
    fs.writeFileSync(path.join(dir, `${job.name}.mp3`), new Uint8Array(await res.arrayBuffer()));
    made[job.name] = hashOf(job);
    fs.writeFileSync(log, `${JSON.stringify(made, null, 2)}\n`);
    console.log(`  ✅ ${job.name}（${job.seconds}秒、使用量 ${res.headers.get("character-cost") ?? "不明"}）`);
  }
  const bytes = fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  if (bytes > MAX_BYTES) throw new Error(`${dir}: 合計 ${bytes} バイト。1つのゲームは ${MAX_BYTES} バイトまでです`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { go: { type: "boolean" }, game: { type: "string" }, only: { type: "string" }, max: { type: "string", default: "1500" } } });
  const plans = GAMES.filter((g) => !values.game || g.id === values.game).map((g) => ({ id: g.id, ...plan(path.join(ROOT, "games", g.id), values.only) }));
  for (const p of plans) { console.log(`${p.id}: ${p.jobs.length ? "" : "作る音はありません"}`); for (const j of p.jobs) console.log(`  ${j.name}  ${j.seconds}秒  ${j.scene}`); }
  const credits = plans.flatMap((p) => p.jobs).reduce((n, j) => n + j.credits, 0), max = Number(values.max);
  console.log(`合計 約 ${credits} クレジット`);
  if (values.go) {
    if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY がありません");
    if (!(credits <= max)) throw new Error(`上限（${max} クレジット）を超えるので、作りません`);
    for (const p of plans) if (p.jobs.length) { console.log(p.id); await make(p, process.env.ELEVENLABS_API_KEY); }
  } else if (credits) console.log("作るには --go を付けます");
}
