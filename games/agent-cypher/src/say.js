// 実況を、共通の読み上げ（worker/voice/）につなぐ所。
//   初めて使う文は、作るのに1秒ほどかかる。撃破や決着に間に合わせるため、読む文が決まった時に、サーバーの中だけで先に作っておく。
//   画面が受け取れるのは、読む時刻が来て配った文の音声だけ（room.js の said）。先に渡すと、結果が分かってしまう。
import { voiceResponse, warmVoices } from "../../../worker/voice/index.js";
import { fixedLines } from "./commentary.js";

const GAME = "agent-cypher", SAID = 30; // 配った文を覚えておく数
const GIVE_UP = 3; // 続けてこれだけ作れなかったら、残りは先に作らない
const STOP = ["off", "resting", "room_limit", "daily_limit"]; // 続けて頼んでも作れない理由

export const voiceReady = (env) => !!(env.ELEVENLABS_API_KEY && env.VOICE_DESK);
export const remember = (said, lines) => [...lines, ...said.filter((x) => !lines.some((l) => l.id === x.id))].slice(0, SAID);
export const audioOf = (env, room, line) => voiceResponse(env, { game: GAME, room, line });

// 先に作る係。同じ声を同時に頼むと作れないことがあるので、1部屋で1つずつ作る。どんな失敗でも、試合は止めない。
// 後から頼まれた文（いまの試合の分）を先に作る。ほかの試合でも使う決まった文は、その後でよい
export function createPreparer(env, room) {
  let queue = [], running = null;
  async function run() {
    let fails = 0;
    while (queue.length) {
      const { voice, text, tone, typed } = queue.shift(); let out;
      try { out = await env.VOICE_DESK.getByName("desk").speak({ room: `${GAME}:${room}`, voice, text, tone, typed: typed === true }); } catch { out = {}; } // tone まで同じでないと、作った音声を使い回せない
      if (out.audio) { fails = 0; continue; }
      if (out.error === "typed_limit") { queue = queue.filter((q) => !q.typed); continue; } // 名前の入る文だけをやめて、決まった文は作り続ける
      if (STOP.includes(out.error) || ++fails >= GIVE_UP) { queue = []; return false; }
    }
    return true;
  }
  // 返り値は、頼んだ文まで作り終えたら true。drop は、無効にした試合の、まだ作っていない文を捨てる
  return Object.assign((lines) => {
    const now = [], same = (p, q) => p.voice === q.voice && p.text === q.text && p.tone === q.tone;
    for (const l of lines) if (l && !l.local && !now.some((x) => same(x, l))) now.push(l);
    queue = [...now, ...queue.filter((q) => !now.some((x) => same(x, q)))];
    return (running ??= run().finally(() => { running = null; }));
  }, { drop(prefix) { queue = queue.filter((q) => !q.id.startsWith(prefix)); } });
}

// 決まった文は、サーバーが起きている間に1回だけ作る。できている文は、もう一度作られない（worker/voice/desk.js）
let fixed = false;
export async function prepareFixed(env, add) {
  await warmVoices(env, ["host"]); // 初めて使う声は、最初の1回に10秒以上かかる
  if (fixed) return;
  fixed = true; fixed = await add(fixedLines());
}
