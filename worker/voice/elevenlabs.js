// ElevenLabs API の呼び出し。API キー、読む文、エラー応答の本文は、どこにも出さない。
const ENDPOINT = "https://api.elevenlabs.io/v1/text-to-speech";
export const DEFAULT_MODEL = "eleven_flash_v2_5";
export const FORMAT = "mp3_44100_64";
export const TIMEOUT_MS = 6000;
const MAX_BYTES = 1_500_000; // Durable Object の SQLite は、1行 2MB まで
const SETTINGS = { stability: 0.45, similarity_boost: 0.75, speed: 1.1 };

// code は画面にも返す。rest は、しばらく呼ばない方がよい失敗（キーの間違い、クレジット切れなど）
export class VoiceError extends Error {
  constructor(code, rest = false) { super(code); this.code = code; this.rest = rest; }
}

export const recipe = (model, voiceId, text) => ({ url: `${ENDPOINT}/${encodeURIComponent(voiceId)}?output_format=${FORMAT}`, body: { text, model_id: model, language_code: "ja", voice_settings: SETTINGS } });

export async function synthesize(apiKey, { url, body }) {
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
