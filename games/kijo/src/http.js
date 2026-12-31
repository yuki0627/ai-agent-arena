// 応答の形、本文の読み取り、部屋の鍵（トークン）。
export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
export const failure = (status, code, message) => json({ error: { code, message } }, status);

export const MAX_BODY = 8000; // 作戦文2人分に余裕を持たせた上限（バイト数）
const tooLarge = () => new HttpError(413, "too_large", "送られた内容が長すぎます");

// 全部をメモリに載せる前に断る。申告された長さは信用せず、届いた分も数える
export async function readBody(request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw tooLarge();
  if (!request.body) return {};
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "", body;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { reader.cancel().catch(() => {}); throw tooLarge(); }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  if (!text) return {};
  try { body = JSON.parse(text); } catch { throw new HttpError(400, "bad_json", "内容を読み取れません"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "bad_json", "内容を読み取れません");
  return body;
}

// 128bit の乱数を base64url（22文字）にする
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// 鍵は URL の ? には載せない（記録に残るため）。API は Authorization、WebSocket はサブプロトコルの「t.鍵」で受け取る
export const PROTOCOL = "kijo";
export function tokenOf(request) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer ([\w-]{22})$/)?.[1];
  if (bearer) return bearer;
  const offered = (request.headers.get("sec-websocket-protocol") || "").split(",").map((t) => t.trim());
  return offered.includes(PROTOCOL) ? offered.find((t) => t.startsWith("t."))?.slice(2) : undefined;
}

// どこで違っても同じ時間がかかる方法で比べる
const TOKEN = /^[\w-]{22}$/;
export function sameToken(given, expected) {
  if (![given, expected].every((x) => typeof x === "string" && TOKEN.test(x))) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
