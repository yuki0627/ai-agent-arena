// 部屋を作る前に、今日の分が残っているかを確かめる。使い方は CONTRIBUTING.md の「部屋を作る回数を数える」。
const MIN_PASS = 12; // これより短い合言葉は、当てられるおそれがあるので使わない

// 接続元。同じ家や会場を1つと数える。IPv6 は、省略した形を8つに広げてから、前半の64ビット（1つの回線に配られる単位）を使う
export function sourceOf(request) {
  const ip = (request.headers.get("cf-connecting-ip") ?? "unknown").toLowerCase().split("%")[0];
  if (!ip.includes(":")) return ip;
  const groups = (text) => text.split(":").filter(Boolean).flatMap((x) => { if (!x.includes(".")) return [Number.parseInt(x, 16)]; const [a, b, c, d] = x.split(".").map(Number); return [a * 256 + b, c * 256 + d]; });
  const [head, tail] = ip.split("::").map(groups), all = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill(0), ...tail] : head;
  if (all.slice(0, 5).every((x) => x === 0) && all[5] === 0xffff) return [all[6] >> 8, all[6] & 255, all[7] >> 8, all[7] & 255].join("."); // IPv4 を IPv6 の形で書いた物
  return `${all.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

// 登録されている会場用の合言葉（シークレットの ARENA_PASS）。なければ null
export const passOf = (env) => (typeof env.ARENA_PASS === "string" && env.ARENA_PASS.length >= MIN_PASS ? env.ARENA_PASS : null);
// 合言葉を持っている人か。長さや一致した所で、かかる時間が変わらないように比べる
async function isHall(request, env) {
  const given = request.headers.get("x-arena-pass"), pass = passOf(env); if (!given || !pass) return false;
  const [a, b] = await Promise.all([given, pass].map(async (x) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x)))));
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

// cost は、その部屋が使う Durable Object の呼び出しの見積もり。作ってよければ null、だめなら { code, message } を返す（429 で返す）。
// match は、そのうち1試合の分。会場の人は信用できるので、1試合ごとに部屋を作り直しても足りるよう、こちらで数える（書かなければ cost と同じ）。
// 作った部屋の設定を重くする時は、増えた分だけを渡す。片方だけが増えることもあり、増えない方は 0 にする（両方 0 なら、呼ばない）。
// その人に使う方（会場の人は match、ほかの人は cost）が 0 なら、いっぱいの日でも数えずに通す。
// 数える所が動かない時は、対戦まで止めないよう、数えずに作る
export async function takeRoom(env, request, { cost, match = cost }) {
  if (![cost, match].every(Number.isInteger) || cost < 0 || match < 0 || cost + match < 1) throw new TypeError("takeRoom: cost と match は0以上の整数で、どちらかは1以上です");
  if (!env.ROOM_DESK) return null;
  let full = null;
  try {
    const hall = await isHall(request, env);
    if ((hall ? match : cost) === 0) return null; // 会場の人の分を hall: 0 で頼むと、合言葉がない人として cost を数えてしまう
    full = await env.ROOM_DESK.getByName("desk").take({ source: sourceOf(request), cost, hall: hall ? match : 0 });
  } catch (e) { console.warn("room_desk_error", e?.name); }
  return full && { code: `${full}_limit`, message: `${full === "source" ? "この回線で今日作れる部屋の数が" : "今日作れる部屋の数が"}いっぱいになりました。会場にいる人は、司会の人に「会場用のURL」を聞いて、開いてからもう一度押してください` };
}
