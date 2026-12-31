// 応答の形、本文の読み取り、部屋のトークン。
export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
export const failure = (status, code, message) => json({ error: { code, message } }, status);

export const MAX_BODY = 20000; // 作戦1000字×2人分に余裕を持たせた上限（バイト数）
const tooLarge = () => new HttpError(413, "too_large", "送られた内容が長すぎます");

// 全部をメモリに載せる前に断る。申告された長さは信用せず、届いた分も数えて、超えた所で受け取りをやめる
async function readText(request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY) throw tooLarge();
  if (!request.body) return "";
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY) { reader.cancel().catch(() => {}); throw tooLarge(); }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readBody(request) {
  const text = await readText(request);
  if (!text) return {};
  let body;
  try { body = JSON.parse(text); } catch { throw new HttpError(400, "bad_json", "内容を読み取れません"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "bad_json", "内容を読み取れません");
  return body;
}

// 128bit の乱数を base64url（22文字）にする
export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// API の鍵は URL に載せない（URL は記録に残る）。Authorization: Bearer <トークン> から読む
export const bearer = (request) => request.headers.get("authorization")?.match(/^Bearer ([\w-]{22})$/i)?.[1] ?? null;

// 形（22文字）は秘密ではないので先に調べる。中身は、どこで違っても同じ時間がかかる方法で比べる
const TOKEN = /^[\w-]{22}$/;
export function sameToken(given, expected) {
  if (![given, expected].every((x) => typeof x === "string" && TOKEN.test(x))) return false;
  const enc = new TextEncoder(), a = enc.encode(given), b = enc.encode(expected);
  if (typeof crypto.subtle?.timingSafeEqual === "function") return crypto.subtle.timingSafeEqual(a, b); // Cloudflare Workers だけにある
  let diff = 0;
  for (let i = 0; i < b.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
