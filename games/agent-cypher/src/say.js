// 実況を、共通の読み上げ（worker/voice/）につなぐ所。
//   初めて使う文は、作るのに1秒ほどかかる。撃破や決着に間に合わせるため、読む文が決まった時に、サーバーの中だけで先に作っておく。
//   画面が受け取れるのは、読む時刻が来て配った文の音声だけ（room.js の said）。先に渡すと、結果が分かってしまう。
import { voiceResponse } from "../../../worker/voice/index.js";
import { fixedLines } from "./commentary.js";

const GAME = "agent-cypher", SAID = 30; // 配った文を覚えておく数
const GIVE_UP = 3; // 続けてこれだけ作れなかったら、残りは先に作らない

export const voiceReady = (env) => !!(env.ELEVENLABS_API_KEY && env.VOICE_DESK);
export const remember = (said, lines) => [...lines, ...said.filter((x) => !lines.some((l) => l.id === x.id))].slice(0, SAID);
export const audioOf = (env, room, line) => voiceResponse(env, { game: GAME, room, line });

// 順番に1つずつ作る。同じ声を同時に頼むと、作れないことがあるため。どんな失敗でも、試合は止めない
export async function prepare(env, room, lines) {
  let fails = 0, done = 0;
  for (const text of new Set(lines.filter((l) => l && !l.local).map((l) => `${l.voice}\n${l.text}`))) {
    const [voice, ...rest] = text.split("\n");
    try {
      const out = await env.VOICE_DESK.getByName("desk").speak({ room: `${GAME}:${room}`, voice, text: rest.join("\n") });
      if (out.audio) { fails = 0; done++; continue; }
      if (["off", "resting", "room_limit", "daily_limit"].includes(out.error)) return { ok: false, done };
    } catch { /* 下で数える */ }
    if (++fails >= GIVE_UP) return { ok: false, done };
  }
  return { ok: true, done };
}

// どの試合でも使う決まった文は、サーバーが起きている間に1回だけ作る。できている文は、もう一度作られない（worker/voice/desk.js）
let fixed = false;
export async function prepareFixed(env, room) {
  if (fixed) return;
  fixed = true; fixed = (await prepare(env, room, fixedLines())).ok;
}
