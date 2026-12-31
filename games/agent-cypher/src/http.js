// 応答の形、本文の読み取り、トークン。
export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
export const failure = (status, code, message) => json({ error: { code, message } }, status);

export const MAX_BODY = 8000; // 作戦300字と能力値に余裕を持たせた上限（バイト数）
// 申告された長さは信用せず、届いた分を数えて、超えた所で受け取りをやめる
export async function readBody(request) {
  const tooLarge = () => new HttpError(413, "too_large", "送る内容が長すぎます。作戦を短くしてください"), bad = () => new HttpError(400, "bad_json", "送信に失敗しました。ページを読み込み直してください");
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
  try { body = JSON.parse(text); } catch { throw bad(); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad();
  return body;
}

// 128bit の乱数を base64url（22文字）にする
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
const TOKEN = /^[\w-]{22}$/;
// どこで違っても同じ時間がかかる方法で比べる
export function sameToken(given, expected) {
  if (![given, expected].every((x) => typeof x === "string" && TOKEN.test(x))) return false;
  const enc = new TextEncoder(), a = enc.encode(given), b = enc.encode(expected);
  if (typeof crypto.subtle?.timingSafeEqual === "function") return crypto.subtle.timingSafeEqual(a, b); // Cloudflare Workers だけにある
  let diff = 0;
  for (let i = 0; i < b.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export const bearer = (request) => request.headers.get("authorization")?.match(/^Bearer ([\w-]{22})$/)?.[1] ?? null;
