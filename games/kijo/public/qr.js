// URL を QR コードにする。会場のスクリーンから、観客がスマホで予想の画面を開くために使う。
// 外のサービスに URL を渡さず、依存も増やさないよう、必要な分だけを書いた（バイト方式、誤り訂正 M、型番 1〜10 = 213文字まで）。
// 規格: JIS X 0510 / ISO/IEC 18004
const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5]; // 型番ごとの、1ブロックの訂正符号の数とブロックの数

// 位置合わせと形式の情報を除いた、データを置けるマスの数を8で割ったもの
function codewords(v) {
  let bits = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; bits -= (25 * n - 10) * n - 55; if (v >= 7) bits -= 36; }
  return bits >> 3;
}

/* ---------- 誤り訂正（リード・ソロモン符号） ---------- */
function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; }
function remainder(data, degree) {
  const gen = Array(degree).fill(0); gen[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = mul(root, 2)) for (let j = 0; j < degree; j++) gen[j] = mul(gen[j], root) ^ (gen[j + 1] ?? 0);
  const rest = Array(degree).fill(0);
  for (const b of data) { const f = b ^ rest.shift(); rest.push(0); gen.forEach((g, i) => { rest[i] ^= mul(g, f); }); }
  return rest;
}

function encode(text) {
  const bytes = [...new TextEncoder().encode(text)], bits = [], push = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  const room = (v) => codewords(v) - ECC[v - 1] * BLOCKS[v - 1], head = (v) => (v < 10 ? 12 : 20);
  let v = 1; while (v <= 10 && room(v) * 8 < head(v) + bytes.length * 8) v++;
  if (v > 10) throw new RangeError("QRコードにするには長すぎます");
  push(4, 4); push(bytes.length, head(v) - 4); for (const b of bytes) push(b, 8);
  push(0, Math.min(4, room(v) * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(Number.parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < room(v); pad ^= 0xec ^ 0x11) data.push(pad);
  // ブロックに分け、訂正符号を付け、1つずつ交互に並べる。割り切れない時は、後ろのブロックが1つ長い
  const n = BLOCKS[v - 1], short = Math.floor(data.length / n), longer = data.length % n, blocks = [];
  for (let i = 0, at = 0; i < n; i++) { const size = short + (i >= n - longer ? 1 : 0), part = data.slice(at, at + size); at += size; blocks.push({ part, ecc: remainder(part, ECC[v - 1]) }); }
  const out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.part.length) out.push(b.part[i]);
  for (let i = 0; i < ECC[v - 1]; i++) for (const b of blocks) out.push(b.ecc[i]);
  return { v, out };
}

/* ---------- 模様 ---------- */
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

function draw({ v, out }, mask) {
  const size = v * 4 + 17, dark = Array.from({ length: size }, () => Array(size).fill(false)), fixed = dark.map((r) => [...r]);
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < size && y < size) { dark[y][x] = !!on; fixed[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  if (v > 1) {
    const n = Math.floor(v / 7) + 2, step = n === 2 ? size - 13 : Math.ceil((size - 13) / (n - 1) / 2) * 2, at = [6];
    for (let i = n - 2; i >= 0; i--) at.push(size - 7 - i * step);
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return; // 角の大きい目印と重なる所
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
  }
  // 形式の情報。誤り訂正 M の番号は 0 なので、マスクの番号だけになる
  let rem = mask; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const form = ((mask << 10) | rem) ^ 0x5412, bit = (i) => (form >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
  if (v >= 7) {
    let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const info = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (info >>> i) & 1); set(b, a, (info >>> i) & 1); }
  }
  // 右下から2列ずつ、上下に折り返しながらデータを置く
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
      if (fixed[y][x]) continue;
      dark[y][x] = (i < out.length * 8 && ((out[i >>> 3] >>> (7 - (i & 7))) & 1) === 1) !== (MASKS[mask](x, y) === 0);
      i++;
    }
  }
  return dark;
}

// 読み取りにくさの点数。同じ色の長い並び、2×2のかたまり、目印に似た並び、白黒の偏りを数える
function penalty(m) {
  const n = m.length; let score = 0, black = 0;
  for (const lines of [m, m[0].map((_, x) => m.map((r) => r[x]))]) for (const line of lines) {
    const text = line.map(Number).join("");
    for (const run of text.match(/0+|1+/g)) if (run.length >= 5) score += run.length - 2;
    for (let i = 0; i + 11 <= n; i++) if (["10111010000", "00001011101"].includes(text.slice(i, i + 11))) score += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { black += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3; }
  return score + Math.floor(Math.abs(black / (n * n) - 0.5) * 20) * 10;
}

// 黒いマスを true にした表
export function qr(text) {
  const code = encode(text);
  return MASKS.map((_, mask) => draw(code, mask)).map((m) => ({ m, p: penalty(m) })).reduce((a, b) => (b.p < a.p ? b : a)).m;
}

// 周りに4マスの余白を付けた SVG。中身は数字だけで組み立てるので、文字列のまま使ってよい
export function qrSvg(text) {
  const m = qr(text), size = m.length + 8;
  const path = m.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");
  return `<svg class="qr" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
