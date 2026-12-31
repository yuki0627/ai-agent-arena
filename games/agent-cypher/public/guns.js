// ふだんの射撃の見せ方。型ごとに、弾の形と、撃つ所（口や砲）を変える。勝ち負けの計算には関わらない
//   at: 撃つ所。足元の真ん中から、前へ・上へ、機体の絵の大きさの何割か。shape: 弾の形。size: 大きさ、long: 尾の長さ、flash: 撃った時の火の大きさ
const GUNS = {
  standard: { at: [0.34, 0.54], shape: "ball", size: 0.46, long: 3.6, flash: 1.2 },
  gorilla: { at: [0.3, 0.5], shape: "slug", size: 0.66, long: 2.6, flash: 1.6 },
  cheetah: { at: [0.42, 0.55], shape: "needles", size: 0.26, long: 5.2, flash: 1.1 },
  turtle: { at: [0.41, 0.66], shape: "shell", size: 0.72, long: 1.3, flash: 1.8 },
  eagle: { at: [0.29, 0.7], shape: "feathers", size: 0.5, long: 4.4, flash: 1.1 },
  snake: { at: [0.41, 0.46], shape: "venom", size: 0.5, long: 5, flash: 1 },
  fox: { at: [0.4, 0.52], shape: "flames", size: 0.36, long: 3.4, flash: 1.3 },
};
export const gunOf = (type) => GUNS[type] ?? GUNS.standard;

// 先細りの尾を引く玉を、墨の縁・機体の色・明るい芯の順に重ねる
export function streak(x, { px, py, ux, uy, K, size, tail, color, ink, core }) {
  for (const [w, col, k] of [[size + 0.16, ink, 1.06], [size, color, 1], [size * 0.42, core, 0.6]]) {
    x.fillStyle = col; x.beginPath(); x.moveTo(px - ux * tail * k, py - uy * tail * k); x.lineTo(px - uy * K * w * 0.9, py + ux * K * w * 0.9);
    x.arc(px, py, K * w, Math.atan2(uy, ux) + Math.PI / 2, Math.atan2(uy, ux) - Math.PI / 2, true); x.closePath(); x.fill();
  }
}
const disc = (x, a, b, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
// 1発の弾を描く。g は弾の種類（gunOf）、p は今の場所・向き・色。go は0〜1で、どこまで飛んだか、t は時刻
export function bullet(x, g, p) {
  const { px, py, ux, uy, K, far, go, t, color, ink, core } = p, flown = far * go;
  // 進む向きに back、横へ side だけずらした所（K が1）
  const spot = (back, side) => [px - ux * back * K - uy * side * K, py - uy * back * K + ux * side * K];
  const one = (back, side, size) => { const [a, b] = spot(back, side); streak(x, { ...p, px: a, py: b, size, tail: Math.max(0, Math.min(flown, K * g.long) - back * K) }); };
  if (g.shape === "needles") { one(1.3, -0.42, g.size); one(0, 0.42, g.size); } // 細い弾を2本、少しずらして
  else if (g.shape === "slug") { // 重い弾。前に、押しのけた空気の弧が付く
    one(0, 0, g.size); const a = Math.atan2(uy, ux); for (const [w, col] of [[0.34, ink], [0.18, core]]) { x.strokeStyle = col; x.lineWidth = K * w; x.beginPath(); x.arc(px, py, K * 1.15, a - 0.9, a + 0.9); x.stroke(); }
  } else if (g.shape === "shell") { // 砲弾。後ろに、丸い煙が残る
    for (let n = 5; n > 0; n--) { const d = n * 0.95; if (d * K > flown) continue; const [a, b] = spot(d, Math.sin(n * 2.4) * 0.16); x.globalAlpha = 0.6 * (1 - n / 6.5); disc(x, a, b, K * (0.3 + n * 0.1), "#cfc8ba"); } x.globalAlpha = 1;
    disc(x, px, py, K * (g.size + 0.16), ink); disc(x, px, py, K * g.size, color); disc(x, px - K * g.size * 0.3, py - K * g.size * 0.3, K * g.size * 0.32, core);
  } else if (g.shape === "feathers") { // 羽根の矢じりを3つ、縦に並べて
    for (const [n, w] of [[2, 0.62], [1, 0.8], [0, 1]]) { const d = n * 1.25; if (d * K > flown) continue; for (const [grow, col] of [[0.2, ink], [0, n ? color : core]]) { const s = g.size * 1.7 * w + grow; x.fillStyle = col; x.beginPath(); x.moveTo(...spot(d - s * 0.9, 0)); x.lineTo(...spot(d + s * 0.9, s * 0.75)); x.lineTo(...spot(d + s * 0.25, 0)); x.lineTo(...spot(d + s * 0.9, -s * 0.75)); x.closePath(); x.fill(); } }
  } else if (g.shape === "venom") { // 毒の玉が、うねりながら連なる
    for (const [grow, col] of [[0.15, ink], [0, color]]) for (let n = 6; n >= 0; n--) { const d = n * 0.72; if (d * K > flown) continue; const [a, b] = spot(d, Math.sin(t * 0.9 - n * 0.95) * 0.5 * Math.min(1, n / 2)); disc(x, a, b, K * (g.size * (1 - n * 0.1) + grow), col); }
    disc(x, px, py, K * g.size * 0.4, core);
  } else if (g.shape === "flames") { const open = 0.35 + 0.5 * Math.sin(Math.min(1, go * 1.2) * Math.PI); one(0.9, -open, g.size * 0.8); one(0.9, open, g.size * 0.8); one(0, 0, g.size); } // 3つの火が、広がってからまとまる
  else one(0, 0, g.size);
}
