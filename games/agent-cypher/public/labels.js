// 名札の置き場所。手前（下）の機体から順に置き、ぶつかる分だけ上へずらす。
//   list: [{ i, x, y }]（画面での位置）、wide[i]: 名札の幅、tall: 名札の高さ。返すのは、機体の番号ごとのずらす量
export function stackLabels(list, wide, tall) {
  const out = wide.map(() => 0), placed = [];
  for (const p of [...list].sort((a, b) => b.y - a.y || a.i - b.i)) {
    let y = p.y;
    for (let moved = true; moved;) { moved = false; for (const q of placed) if (Math.abs(p.x - q.x) < (wide[p.i] + wide[q.i]) / 2 && Math.abs(y - q.y) < tall - 1e-6) { y = q.y - tall; moved = true; } }
    placed.push({ i: p.i, x: p.x, y }); out[p.i] = p.y - y;
  }
  return out;
}
