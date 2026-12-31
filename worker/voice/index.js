// ゲームの部屋から使う読み上げの入口。使い方は CONTRIBUTING.md の「声を付ける」。
// 人が書いた文には typed: true を付ける（別の小さい上限で数える）。
// line = { voice, text, tone, typed } は、部屋が自分の状態から組み立てたものだけを渡す。画面から届いた文を、そのまま渡してはいけない。
const fail = (code) => Response.json({ error: { code, message: "ブラウザの声で読み上げます" } }, { status: 503, headers: { "cache-control": "no-store" } });

// 試合で使う声を、先に準備しておく。部屋を作った時に ctx.waitUntil(warmVoices(env, ["blue", "red", "host"])) のように呼ぶ。
// 失敗しても例外にしない（最初の文が遅れるだけ）
export async function warmVoices(env, voices) {
  if (!env.ELEVENLABS_API_KEY || !env.VOICE_DESK) return;
  try { await env.VOICE_DESK.getByName("desk").warm(voices); } catch (e) { console.warn("voice_desk_error", e?.name); }
}

// 音声（MP3）か、503 を返す。503 を受け取った画面は、ブラウザの声に切り替える（site/voice.js）
export async function voiceResponse(env, { game, room, line }) {
  if (!env.ELEVENLABS_API_KEY || !env.VOICE_DESK) return fail("off");
  let out;
  try { out = await env.VOICE_DESK.getByName("desk").speak({ room: `${game}:${room}`, voice: line.voice, text: line.text, tone: line.tone, typed: line.typed === true }); } catch (e) {
    console.warn("voice_desk_error", e?.name);
    return fail("unavailable");
  }
  if (!out.audio) return fail(out.error);
  return new Response(out.audio, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
