// 1戦の効果音の一覧。どの瞬間に、どの音を、どこで鳴らすかを、戦闘の記録から先に全部決める。画面にも音の道具にも触らない。
//   返すのは時刻の順の [{ at: 始まりからのミリ秒, name, x?: 場所（競技場の横の位置）, gain? }]。名前は sfx.json にある
import { finisher } from "./director.js";
import { RULE, TICK, ruleOf, zoneRadius } from "./engine.js";
import { TYPES, TYPE_IDS } from "./presets.js";
import { DUEL_MS, HIT_AT, INTRO_MS, fallenMs, lastDuel, msAt, replayMs, winMs } from "./timeline.js";

const HEAVY = 24; // 攻撃の能力がこれ以上の機体は、重い銃声にする
const LOW_HP = 30, BIG = 6; // 警告を鳴らす残り HP と、機体が声を上げるダメージ
const voiceOf = (type) => (TYPE_IDS.includes(type) ? type : "standard");

export function soundTrack(rec, crew) {
  const rule = ruleOf(rec.gift);
  const out = [], put = (at, name, more = {}) => out.push({ at: Math.round(at), name, ...more }), tick = (t, name, more) => put(msAt(rec, t), name, more);
  const kind = crew.map((c) => voiceOf(c.type)), power = crew.map((c) => (c.stats ?? TYPES[c.type]?.stats)?.attack ?? 20), frame = (t) => rec.frames[Math.min(rec.frames.length - 1, Math.round(t / 2))], where = (i, t) => { for (let k = Math.min(rec.frames.length - 1, Math.round(t / 2)); k >= 0; k--) if (rec.frames[k][i]) return rec.frames[k][i][0] / 50; return 0; };

  /* 始まる前: 4機の登場、3・2・1、始め */
  crew.forEach((_, i) => put(250 + i * 330, "entry", { x: [-18, -6, 6, 18][i] }));
  for (const n of [3, 2, 1]) put(INTRO_MS - n * 1000, "count");
  put(INTRO_MS, "go");

  /* 記録の出来事 */
  const cried = {}, cry = (i, t) => { if (t - (cried[i] ?? -99) < 16) return; cried[i] = t; tick(t, `hurt-${kind[i]}`, { x: where(i, t) }); };
  let left = crew.length;
  for (const e of rec.events) {
    if (e.type === "shot") {
      const s = e.shot, x = s.x / 50, end = s.ex / 50;
      if (s.kind === "gun") { tick(e.t, power[s.by] >= HEAVY ? "gun-heavy" : "gun", { x }); if (s.hit === "wall") tick(s.end, "wall", { x: end }); }
      else if (s.kind === "super") { tick(e.t, "super", { x }); tick(s.end, typeof s.hit === "number" ? "boom" : "blast", { x: end }); }
      else { tick(e.t, "missile", { x }); tick(s.end, typeof s.hit === "number" ? "boom" : "blast", { x: end }); }
    } else if (e.type === "swing" && e.blow) { tick(e.t, `melee-${kind[e.by]}`, { x: where(e.by, e.t) }); tick(e.t, e.big ? "super" : "boom", { x: where(e.to, e.t), gain: e.big ? 1 : 0.7 }); } // 弾き飛ばしは、重い音を重ねる
    else if (e.type === "swing") tick(e.t, e.hit ? `melee-${kind[e.by]}` : "whiff", { x: where(e.by, e.t) });
    else if (e.type === "hit") { if (e.kind === "gun") tick(e.t, "hit", { x: where(e.to, e.t) }); else if (e.dmg >= BIG) cry(e.to, e.t); }
    else if (e.type === "overheat") { tick(e.t, "overheat", { x: where(e.by, e.t) }); }
    else if (e.type === "charge") tick(e.t, "charge", { x: where(e.by, e.t) });
    else if (e.type === "dash") tick(e.t, "dash", { x: where(e.by, e.t) });
    else if (e.type === "heal" || e.type === "spoil") tick(e.t, "heal", { x: where(e.who, e.t) });
    else if (e.type === "item") tick(e.t, "item", { x: 0 });
    else if (e.type === "out") { tick(e.t, "out", { x: where(e.who, e.t) }); tick(e.t, `down-${kind[e.who]}`, { x: where(e.who, e.t) }); if (--left === 2 && e.t < rec.ticks && !lastDuel(rec)) put(msAt(rec, e.t) + 700, "duel"); }
  }

  // 決勝の最終対決。2機が左右から並ぶ所で重い音を2つ、文字が出る所で一騎打ちの合図、動き出す所で始めの合図
  const duel = lastDuel(rec); if (duel && duel.t < rec.ticks) { const from = msAt(rec, duel.t); put(from + 120, "entry", { x: -14 }); put(from + 420, "entry", { x: 14 }); put(from + 800, "duel"); put(from + DUEL_MS, "go"); }

  /* 円と時間 */
  const during = (seconds, name) => { if (seconds * TICK < rec.ticks) tick(seconds * TICK, name); };
  during(rule.ZONE_START - 5, "zone-soon"); during(rule.ZONE_START, "zone"); during(rule.ZONE_STOP, "zone-stop");
  for (let s = RULE.SECONDS - 10; s < RULE.SECONDS; s++) during(s, "tock");
  crew.forEach((_, i) => {
    let warned = false;
    for (let t = 0; t < rec.ticks; t += 2) {
      const b = frame(t)?.[i]; if (!b) continue;
      if (t % TICK === 0 && Math.hypot(b[0], b[1]) / 50 > zoneRadius(t / TICK, rule)) tick(t, "burn", { x: b[0] / 50 });
      if (!warned && b[4] > 0 && b[4] <= LOW_HP) { warned = true; tick(t, "low", { x: b[0] / 50 }); }
    }
  });
  // 決まり手の見せ直し。当たる瞬間の音だけを、もう一度鳴らす
  const last = finisher(rec); if (replayMs(rec)) { put(fallenMs(rec) + 80, "whiff", { gain: 0.8 }); put(fallenMs(rec) + HIT_AT, last.kind === "melee" ? `melee-${kind[last.by]}` : last.kind === "super" ? "super" : last.kind === "missile" ? "boom" : "hit"); put(fallenMs(rec) + HIT_AT, "boom", { gain: 0.8 }); }
  put(winMs(rec), "win");
  // 銃声と着弾は、撃ち合いの間ずっと続く。近い時刻の物を間引いて、格闘・撃破・実況の声が埋もれないようにする
  const heard = {}, GAPS = { gun: 260, "gun-heavy": 260, hit: 320, wall: 420 };
  return out.sort((a, b) => a.at - b.at).filter(({ at, name }) => { const gap = GAPS[name]; if (!gap) return true; const key = name.slice(0, 3); if (at - (heard[key] ?? -1e9) < gap) return false; heard[key] = at; return true; });
}
