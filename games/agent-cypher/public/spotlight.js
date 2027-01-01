// 会場の画面で、3機以上が固まった時の見せ方。混戦を短い場面に区切り、場面ごとに「主役の1組」（誰が誰に当てたか）を決める。
// 主役の2機は左右に向かい合わせ、ほかの機体は後ろへ下げる。戦闘の記録から先に全部決め、見た目の位置だけを変える。勝ち負けには関わらない
import { brawls } from "./director.js";
import { TICK } from "./engine.js";

const NEAR = 10, CROWD = 14, EDGE = 8; // 固まっていると数える近さ／主役の近くにいて、後ろへ下げる機体の範囲／その外側で、本当の位置へ少しずつ戻す幅
const SPAN = 2.2 * TICK, LEAD = 8, TAIL = 9, FADE = 5; // 1組を見せる長さの目安／最初の一撃の前／最後の一撃の後／次の組へ移る長さ
const HOLD = 2.5 * TICK; // 次の組までの間がこれより短ければ、混戦が続いていると見る
const APART = 4.3, BACK = { x: 11, y: 7 }; // 主役どうしの間の半分／下げる機体の、主役からの横と奥

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), soft = (f) => f * f * (3 - 2 * f), key = (e) => (e.by < e.to ? `${e.by}|${e.to}` : `${e.to}|${e.by}`);

// 主役の場面の一覧 [{ from, to, who: [左, 右] }]。at(i, t) は、その時刻の機体の位置
export function spotlights(rec, at) {
  const live = (t) => rec.bots.map((_, i) => ({ i, ...at(i, t) })).filter((b) => !b.dead);
  const crowded = (t) => { const all = live(t); return all.some((a) => all.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < NEAR).length >= 3); };
  // 3機以上が残っている間の、固まった時の一撃と、続けて殴り合っている時の一撃（director.js の brawls）。残り2機からは、ふつうの見せ方に戻す
  const outs = rec.events.filter((e) => e.type === "out"), rows = brawls(rec), list = [], fatal = (e) => outs.some((o) => o.t === e.t && o.who === e.to && o.by === e.by);
  const hits = rec.events.filter((e) => e.type === "hit" && e.kind !== "gun" && e.by !== e.to && live(Math.max(0, e.t - 2)).length >= 3 && (crowded(Math.max(0, e.t - 2)) || (e.kind === "melee" && rows.some((r) => e.t >= r.from && e.t <= r.to && r.who.includes(e.by) && r.who.includes(e.to)))));
  for (let n = 0; n < hits.length; ) {
    const start = hits[n].t, sum = {}; let now = hits.filter((e) => e.t >= start && e.t < start + SPAN);
    // 倒した一撃と弾き飛ばした一撃があれば、必ずその組を主役にする。別の組の大きな一撃が続けて来る時は、その手前で場面を区切る
    // 同じ刻みに2つあれば、倒した方
    const big = now.filter((e) => e.blow || fatal(e)), first = big.find((e) => e.t === big[0].t && fatal(e)) ?? big[0], cut = first && big.find((e) => key(e) !== key(first) && e.t > first.t);
    if (cut) now = now.filter((e) => e.t < cut.t);
    for (const e of now) sum[key(e)] = (sum[key(e)] ?? 0) + e.dmg; // 大きな一撃が無い時は、一番効いた1組
    const best = first ? key(first) : Object.keys(sum).reduce((a, b) => (sum[b] > sum[a] ? b : a)), mine = now.filter((e) => key(e) === best), old = list.at(-1), to = mine.at(-1).t + TAIL, who = best.split("|").map(Number);
    // 前の組の最後の一撃を見せ終えてから移る。ただし、次の一撃には間に合わせる
    const from = Math.max(0, mine[0].t - LEAD, old && old.key !== best ? Math.min(mine[0].t - 1, old.last + TAIL) : 0);
    if (old?.key === best && from - old.to < SPAN) { old.to = to; old.last = mine.at(-1).t; }
    else { if (old && old.to > from) old.to = Math.max(old.from + FADE, from); // 続けて混戦の間は、次の組が決まるまで今の組を見せ続ける。両方に出る機体は、同じ側に残す
      const next = old && from - old.to < HOLD, both = next ? who.find((i) => old.who.includes(i)) : undefined, x = who.map((i) => at(i, mine[0].t).x); if (next) old.to = Math.max(old.to, from);
      list.push({ key: best, from, to, last: mine.at(-1).t, who: (both === undefined ? x[0] <= x[1] : (who[0] === both) === (old.who[0] === both)) ? who : who.reverse() }); }
    while (n < hits.length && hits[n].t < Math.max(start + 1, mine.at(-1).t + 1)) n++;
  }
  // 離れた所でほかの機体が倒れる時は、その前に主役の場面をやめる。見えない所で撃破が起きないように
  for (const s of list) for (const o of outs) if (!s.who.includes(o.who) && o.t > s.from - 24 && o.t < s.to + 10) { const m = middle(s, at, o.t), b = at(o.who, o.t); if (Math.hypot(b.x - m.x, b.y - m.y) > CROWD) s.to = Math.min(s.to, o.t - 12); }
  // 決着の一撃は、倒れ終わるまで見せる
  const end = list.at(-1); if (end && end.to >= rec.ticks) end.to = rec.ticks + 99;
  return list.filter((s) => s.to - s.from >= FADE);
}

// 主役の2機の真ん中。前後0.6秒をならし、弾き飛ばされても急に動かないようにする
function middle(s, at, t) { let x = 0, y = 0; for (let d = -12; d <= 12; d += 4) for (const i of s.who) { const b = at(i, t + d); x += b.x; y += b.y; } return { x: x / 14, y: y / 14 }; }

// いま、どの場面をどれだけ見せるか。場面の変わり目では、2つを混ぜる
function weights(list, t) {
  const on = list.map((s) => ({ s, w: soft(clamp((t - s.from + FADE) / FADE, 0, 1)) * soft(clamp((s.to + FADE - t) / FADE, 0, 1)) })).filter((o) => o.w > 0), sum = on.reduce((a, o) => a + o.w, 0);
  return sum > 1 ? on.map((o) => ({ s: o.s, w: o.w / sum })) : on;
}

// 脇役を、主役の左（0）と右（1）のどちらへ下げるか。場面が見え始める時の位置だけで決め、場面の間は変えない。
// いまの生き残りで決め直すと、ほかの機体が倒れた瞬間に、残った機体が反対側へ飛ぶ
function sides(s, at, count) {
  const t = s.from - FADE, m = middle(s, at, t), used = [0, 0], out = [];
  // 主役に近い機体から、いる側を選ぶ。そちらが埋まっていて、反対側が空いていれば、反対側へ。もう倒れている機体は数えない
  const rest = Array.from({ length: count }, (_, i) => ({ i, b: at(i, t) })).filter(({ i, b }) => !b.dead && !s.who.includes(i)).map(({ i, b }) => ({ i, z: b.x >= m.x ? 1 : 0, far: Math.hypot(b.x - m.x, b.y - m.y) }));
  for (const { i, z } of rest.sort((a, b) => a.far - b.far || a.i - b.i)) { out[i] = used[z] && !used[1 - z] ? 1 - z : z; used[out[i]]++; }
  return out;
}

// 機体ごとの見せ方 { x, y, w, star, dim }。x・y は見せる位置、w はそこへ寄せる割合、star は主役、dim は脇役の割合。混戦でない時は null
export function staging(list, at, t, count) {
  const on = weights(list, t); if (!on.length) return null;
  const out = Array.from({ length: count }, () => ({ x: 0, y: 0, w: 0, star: 0, dim: 0 }));
  for (const { s, w } of on) {
    const m = middle(s, at, t), side = sides(s, at, count);
    out.forEach((o, i) => {
      const b = at(i, t), k = s.who.indexOf(i); let x, y, part = w;
      if (k >= 0) { o.star += w; x = m.x + (k ? APART : -APART) + clamp(b.x - m.x, -4, 4) * 0.2; y = m.y + clamp(b.y - m.y, -4, 4) * 0.12; }
      else { // 近くにいる機体だけ、主役の後ろの左右へ下げる。どちら側かは、場面ごとに決めてある（sides）
        // CROWD を越えたら、離れるほど本当の位置へ戻す。境目で一度に切り替えると、機体が画面を横切って飛ぶ
        if (b.dead) return;
        const near = soft(clamp((CROWD + EDGE - Math.hypot(b.x - m.x, b.y - m.y)) / EDGE, 0, 1)); o.dim += w * (0.6 + 0.4 * near); if (!near) return;
        part = w * near; x = m.x + (side[i] ? 1 : -1) * BACK.x + clamp(b.x - m.x, -6, 6) * 0.12; y = m.y - BACK.y + clamp(b.y - m.y, -6, 6) * 0.1;
      }
      o.x += x * part; o.y += y * part; o.w += part;
    });
  }
  for (const o of out) if (o.w > 0) { o.x /= o.w; o.y /= o.w; }
  return out;
}

// 倒れた機体を残す所 { t, x, y }。倒れる直前に見えていた所。主役の場面の外で倒れた機体は null（本当の位置のまま）
export function graves(list, at, outs, count) {
  return Array.from({ length: count }, (_, i) => {
    const e = outs.find((o) => o.who === i); if (!e) return null;
    const before = (j, t) => (j === i ? { ...at(i, Math.min(t, e.t - 1)), dead: false } : at(j, t)), c = staging(list, before, e.t, count)?.[i], b = before(i, e.t);
    return c?.w ? { t: e.t, x: b.x + (c.x - b.x) * c.w, y: b.y + (c.y - b.y) * c.w } : null;
  });
}

// カメラの行き先 { x, y, k }。前後1秒をならすので、主役が替わっても急には振れない。k は寄る割合
export function aim(list, at, t) {
  let x = 0, y = 0, k = 0; const n = 11;
  for (let j = 0; j < n; j++) { const u = t + (j - (n - 1) / 2) * 4; for (const { s, w } of weights(list, u)) { const m = middle(s, at, u); x += m.x * w; y += m.y * w; k += w; } }
  return k ? { x: x / k, y: y / k, k: soft(k / n) } : null;
}

// 混戦の間に、火花・数字・擬音を付ける一撃か。主役が受けた一撃は、後ろの機体からの物も見せる。隠すと、HPの減り方と数字が合わない。
// 弾き飛ばした一撃は、主役にできなかった時も隠さない
export const starring = (list, e, to = e.to) => { if (e.blow) return true; const on = list.filter((s) => e.t >= s.from - FADE && e.t <= s.to + FADE); return !on.length || on.some((s) => s.who.includes(to)); };
