// 歩きと走りの、足の運び。対戦の記録から、機体ごとに「いま、どの絵を、どれだけ進めて見せるか」を先に決める。画面には触らない。
//   絵は、時間ではなく、進んだ距離で替える。前は時間で替えていて、ゆっくり動く時にも全力疾走の絵が出て、地面を滑って見えた
const SLOW = [1.3, 0.8], FAST = [8, 6]; // 歩き出す・止まる速さと、走り出す・歩きに戻る速さ（1秒に進む長さ）。間を空けて、境目で絵が行き来しないようにする
export const STAND = 0, WALK = 1, RUN = 2;
export const WALKS = [18, 19, 20, 21], RUNS = [1, 22, 7, 23]; // 歩きの4枚（着地・通過・着地・通過）と、走りの4枚（伸びて跳ぶ・前足で着地・縮んで跳ぶ・後ろ足で蹴る）
export const STRIDE = { [WALK]: 4.8, [RUN]: 10 }; // 4枚で1周する間に進む長さ

// spots: 0.1秒ごとの [{ x, y, dir }]。戻り値は、同じ数の [{ mode, way, flat }]
//   way は進んだ距離で、向いている方と逆へ動くと減る（後ずさり）。flat は、横向きに動いている割合（0〜1）
export function gaits(spots) {
  const step = spots.map((p, k) => { const q = spots[Math.max(0, k - 1)]; return { dx: p.x - q.x, d: Math.hypot(p.x - q.x, p.y - q.y) }; });
  let mode = STAND, way = 0, sign = 1;
  return spots.map((p, k) => {
    let sum = 0, side = 0, n = 0; for (let j = k - 1; j <= k + 2; j++) if (step[j]) { sum += step[j].d; side += Math.abs(step[j].dx); n++; }
    const speed = sum / n / 0.1, { dx, d } = step[k];
    mode = speed > FAST[0] || (mode === RUN && speed > FAST[1]) ? RUN : speed > SLOW[0] || (mode !== STAND && speed > SLOW[1]) ? WALK : STAND;
    if (Math.abs(dx) > d * 0.35) sign = Math.sign(dx * p.dir) || 1; // ほとんど上下に動く時は、前の足の運びを続ける
    way += d * sign; return { mode, way, flat: sum > 0 ? side / sum : 0 };
  });
}
// 進んだ距離から、4枚の絵の何枚目かと、その絵の真ん中からのずれ（-0.5〜0.5）
export const footing = (way, stride) => { const u = (way / stride) * 4, n = Math.round(u); return { n: ((n % 4) + 4) % 4, f: u - n }; };

// 体の動き。歩きは、足を地面に止めたまま、上半身だけを先へ進める。走りは、足が離れている2枚で浮く
export function stride({ mode, way, flat }) {
  if (mode === STAND) return { mode, body: 0, x: 0, bend: 0, up: 0, tall: 1 };
  const { n, f } = footing(way, STRIDE[mode]), odd = (1 - Math.cos((n + f) * Math.PI)) / 2; // odd は、偶数枚目で0、奇数枚目で1
  if (mode === RUN) return { mode, body: RUNS[n], x: 0, bend: 0, up: 0.6 * (1 - odd), tall: 1 };
  const lag = -f * (STRIDE[WALK] / 4) * flat; return { mode, body: WALKS[n], x: lag, bend: -2 * lag, up: 0, tall: 1 + 0.02 * odd };
}
