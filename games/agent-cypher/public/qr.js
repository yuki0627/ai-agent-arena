// 参加用のQRコードを、この画面の中だけで作る（URL を外のサービスに渡さない）。文字はバイト、誤り訂正は M。
const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24], BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10]; // 型番ごと（1〜15）
const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
function divisor(n) { const r = Array(n - 1).fill(0).concat(1); let root = 1; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { r[j] = mul(r[j], root); if (j + 1 < n) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; }
function remainder(data, div) { const r = div.map(() => 0); for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); } return r; }
function rawBits(v) { let n = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; } return n; }
const alignAt = (v) => { if (v === 1) return []; const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, r = [6]; for (let p = v * 4 + 10; r.length < n; p -= step) r.splice(1, 0, p); return r; };
const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1; const cap = (n) => Math.floor(rawBits(n) / 8) - EC[n] * BLOCKS[n], head = (n) => (n < 10 ? 8 : 16);
  while (v <= 15 && 4 + head(v) + bytes.length * 8 > cap(v) * 8) v++;
  if (v > 15) throw new Error("QR: too long");
  const bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); }, room = cap(v) * 8;
  put(4, 4); put(bytes.length, head(v)); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, room - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < room; p ^= 0xec ^ 0x11) put(p, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
  // 区切りごとに訂正の符号を付けて、交互に並べる
  const nb = BLOCKS[v], ec = EC[v], raw = Math.floor(rawBits(v) / 8), short = nb - (raw % nb), len = Math.floor(raw / nb), div = divisor(ec), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) { const d = data.slice(k, k + len - ec + (i < short ? 0 : 1)); k += d.length; const e = remainder(d, div); if (i < short) d.push(null); blocks.push(d.concat(e)); }
  const code = []; for (let i = 0; i < blocks[0].length; i++) for (const b of blocks) if (b[i] !== null) code.push(b[i]);

  const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(0)), fixed = m.map((r) => r.map(() => false));
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = on ? 1 : 0; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const al = alignAt(v), z = al.length - 1;
  al.forEach((y, i) => al.forEach((x, j) => { if ((i === 0 && j === 0) || (i === 0 && j === z) || (i === z && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => {
    let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const f = ((mask << 10) | r) ^ 0x5412, bit = (i) => (f >>> i) & 1; // M は 00
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, 1);
  };
  format(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const f = (v << 12) | r; for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (f >>> i) & 1); set(b, a, (f >>> i) & 1); } }
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert; if (!fixed[y][x] && k < code.length * 8) { m[y][x] = (code[k >>> 3] >>> (7 - (k & 7))) & 1; k++; } } }
  // 読み取りやすい模様を選ぶ（同じ色の連続と、白黒の偏りが少ないもの）
  let best = null, low = Infinity;
  for (let i = 0; i < 8; i++) {
    format(i); const g = m.map((r, y) => r.map((c, x) => (fixed[y][x] ? c : c ^ (MASK[i](x, y) % (i === 2 || i === 3 ? 3 : i === 5 ? 9 : 2) === 0 ? 1 : 0))));
    let cost = 0, dark = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += g[y][x]; if (x > 1 && g[y][x] === g[y][x - 1] && g[y][x] === g[y][x - 2]) cost++; if (y > 1 && g[y][x] === g[y - 1][x] && g[y][x] === g[y - 2][x]) cost++; if (x && y && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x] && g[y][x] === g[y - 1][x - 1]) cost += 3; }
    cost += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
    if (cost < low) { low = cost; best = g; }
  }
  return best;
}
export function qrCanvas(text) {
  const g = qrMatrix(text), q = 4, s = 8, c = document.createElement("canvas"); c.width = c.height = (g.length + q * 2) * s; c.className = "qr"; c.setAttribute("role", "img"); c.setAttribute("aria-label", "参加用のQRコード");
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.width); x.fillStyle = "#000";
  g.forEach((r, i) => r.forEach((on, j) => { if (on) x.fillRect((j + q) * s, (i + q) * s, s, s); }));
  return c;
}
