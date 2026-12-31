// ElevenLabs API の呼び出し。API キー、読む文、エラー応答の本文は、どこにも出さない。
const ENDPOINT = "https://api.elevenlabs.io/v1/text-to-speech";
export const DEFAULT_MODEL = "eleven_v4_turbo";
export const FORMAT = "mp3_44100_64";
const TAGGED = /^eleven_v[34]/; // [excited] のような演技の札を読めるモデル。ほかのモデルに渡すと、札の英語をそのまま声に出す
// 画面は先にあきらめてブラウザの声で読むが、作り終えれば次から使える。初めて使う声は15秒ほどかかるので、それより長くする
export const TIMEOUT_MS = 20_000;
const MAX_BYTES = 1_500_000; // Durable Object の SQLite は、1行 2MB まで
const SETTINGS = { stability: 0.5, similarity_boost: 0.75 }; // v4 で使えるのは、この2つだけ
const RETRY_MS = 700; // 混み合って断られた時に、もう一度頼むまで

// code は画面にも返す。rest は、しばらく呼ばない方がよい失敗（キーの間違い、クレジット切れ、など）
export class VoiceError extends Error {
  constructor(code, rest = false) { super(code); this.code = code; this.rest = rest; }
}

// tone は演技の札（"excited" など）。画面の字幕には出さない
export const recipe = (model, voiceId, text, tone) => ({ url: `${ENDPOINT}/${encodeURIComponent(voiceId)}?output_format=${FORMAT}`, body: { text: tone && TAGGED.test(model) ? `[${tone}] ${text}` : text, model_id: model, language_code: "ja", voice_settings: SETTINGS } });

// 409 はその声の準備中、429 は同時に頼みすぎ。どちらも少し待てば通るので、1回だけ頼み直す
export async function synthesize(apiKey, order) {
  try { return await request(apiKey, order); } catch (e) {
    if (e.code !== "http_409" && e.code !== "http_429") throw e;
    await new Promise((r) => setTimeout(r, RETRY_MS));
    return request(apiKey, order);
  }
}

async function request(apiKey, { url, body }) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json", "xi-api-key": apiKey }, body: JSON.stringify(body) });
    if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/")) {
      await res.body?.cancel();
      throw new VoiceError(`http_${res.status}`, [401, 402, 403].includes(res.status));
    }
    const audio = new Uint8Array(await res.arrayBuffer());
    if (!audio.length || audio.length > MAX_BYTES) throw new VoiceError("bad_audio");
    return audio;
  } catch (e) {
    if (e instanceof VoiceError) throw e;
    throw new VoiceError(ctl.signal.aborted ? "timeout" : "network");
  } finally { clearTimeout(timer); }
}
