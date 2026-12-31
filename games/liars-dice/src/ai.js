// Anthropic API の呼び出し。API キーと、エラー応答の本文はどこにも出さない。
const ENDPOINT = "https://api.anthropic.com/v1/messages";
export const DEFAULT_MODEL = "claude-haiku-5-5";
export const AI_TIMEOUT_MS = 15000;
export const DEFAULT_CALL_LIMIT = 60;

// 代打ちになった理由。reason は画面にそのまま出す
export class AiError extends Error {
  constructor(code, reason) { super(reason); this.code = code; this.reason = reason; }
}

export const DEFAULT_DAILY_LIMIT = 500;

export const limitOf = (text, fallback) => { const n = Number.parseInt(text, 10); return Number.isInteger(n) && n >= 0 ? n : fallback; };
export const callLimit = (env) => limitOf(env.AI_CALL_LIMIT_PER_ROOM, DEFAULT_CALL_LIMIT); // 1部屋あたり
export const dailyLimit = (env) => limitOf(env.AI_DAILY_LIMIT_GLOBAL, DEFAULT_DAILY_LIMIT); // 全部の部屋の合計、1日あたり

// Claude 4.6 までは temperature を指定できる。それより新しいモデルは 1 以外を 400 で断り、
// 何も書かないと thinking が有効になって max_tokens を使い切るため、代わりに thinking を切る。
const TAKES_TEMPERATURE = /^claude-(?:3-|(?:opus|sonnet|haiku)-4-(?:[0-6](?:-|$)|\d{8}))/;
export function requestBody(model, prompt) {
  return {
    model, max_tokens: 256, messages: [{ role: "user", content: prompt }],
    ...(TAKES_TEMPERATURE.test(model) ? { temperature: 0.7 } : { thinking: { type: "disabled" } }),
  };
}

export function parseReply(text) {
  const from = text.indexOf("{"), to = text.lastIndexOf("}");
  try { return JSON.parse(text.slice(from, to + 1)); } catch { throw Object.assign(new Error("JSONとして読めない"), { code: "invalid_json" }); }
}

export async function askClaude(env, prompt) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), AI_TIMEOUT_MS);
  let data;
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST", signal: ctl.signal,
      headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(requestBody(env.ANTHROPIC_MODEL || DEFAULT_MODEL, prompt)),
    });
    if (!res.ok) { await res.body?.cancel(); throw new AiError("http", `APIエラー（${res.status}）`); }
    data = await res.json();
  } catch (e) {
    if (e instanceof AiError) throw e;
    throw ctl.signal.aborted ? new AiError("timeout", "時間切れ") : new AiError("network", "通信エラー");
  } finally { clearTimeout(timer); }
  if (data?.stop_reason === "refusal") throw new AiError("refused", "AIが回答を控えた");
  const text = (Array.isArray(data?.content) ? data.content : []).filter((b) => b?.type === "text").map((b) => b.text).join("");
  return parseReply(text);
}
