import t from "node:test";
import a from "node:assert/strict";
import { ARENAS, RULE, SPAWNS, STATS, TICK, TUNE, arenaOf, derive, look, random, rankBattle, settle, simulate, validStats, wallHit, zoneRadius } from "../public/engine.js";
import { STANDARD_LOADOUT, TYPES, TYPE_IDS, practiceBot } from "../public/presets.js";
import { readWords as readWordsRaw } from "../public/rules.js";
const readWords = (text) => { const r = readWordsRaw(text); return { ...r, missed: r.missed.map((x) => x.replace(/（[^）]*）$/, "")) }; };
import { LAST_NOTE } from "../public/shows.js";
import { DUEL_MS, INTRO_MS, LIT_GAP, brightHits, comeback, fightMs, lastDuel, msAt, mutual, tickAt } from "../public/timeline.js";
import { measure } from "../tools/balance.mjs";

const four = () => [0, 1, 2, 3].map(practiceBot);
const still = (x) => ({ stats: STANDARD_LOADOUT.stats, rules: [{ when: [{ kind: "always" }], do: "wait" }], ...x });
const bot = (x) => ({ alive: false, outAt: 100, kills: 0, hp: 0, damage: 0, ...x });
const order = (list, seed = 1) => rankBattle(list, random(seed)).map((r) => r.who);

t("同じ出場機と同じ種なら、記録は1文字も変わらない。種が違えば変わる", () => {
  a.equal(JSON.stringify(simulate(four(), 7)), JSON.stringify(simulate(four(), 7)));
  a.notEqual(JSON.stringify(simulate(four(), 7).frames), JSON.stringify(simulate(four(), 8).frames));
});
t("能力は10〜30の整数・合計100。6つの型も標準機もこれを満たす", () => {
  for (const x of [...Object.values(TYPES), STANDARD_LOADOUT]) a.ok(validStats(x.stats));
  const ok = TYPES.gorilla.stats;
  for (const bad of [null, {}, { ...ok, attack: 31, speed: 17 }, { ...ok, attack: 29 }, { ...ok, attack: 29.5, speed: 18.5 }, { ...ok, armor: "26" }]) a.equal(validStats(bad), false);
});
t("能力の働き: 攻撃・速度・装甲・索敵・電力が、それぞれ1つの性能だけを良くする", () => {
  const base = { attack: 20, speed: 20, armor: 20, sensor: 20, power: 20 }, d = derive(base), key = { attack: "attack", speed: "speed", armor: "guard", sensor: "sight", power: "energy" };
  for (const s of STATS) { const e = derive({ ...base, [s]: 30 }); for (const k of Object.keys(d)) if (k !== key[s]) a.equal(e[k], d[k]); a.ok(s === "armor" ? e.guard < d.guard : e[key[s]] > d[key[s]]); }
});
t("円: 30秒までは動かず、75秒で止まる", () => {
  a.equal(zoneRadius(0), zoneRadius(30)); a.ok(zoneRadius(31) < zoneRadius(30)); a.ok(zoneRadius(74) > zoneRadius(75)); a.equal(zoneRadius(75), zoneRadius(90)); a.equal(zoneRadius(90), TUNE.zoneTo);
});
t("最終対決: 戦場を渡した決勝だけで、残り2機になると1回起き、どちらも回復し、熱と電力が戻る。時間の止まる長さも合う", () => {
  let seen = 0, exact = 0, capped = 0, stronger = 0;
  for (let i = 0; i < 60; i++) {
    const crew = [i, i + 1, i + 2, i + 3].map(practiceBot), arena = Object.keys(ARENAS)[i % 3], r = simulate(crew, i, null, arena), all = r.events.filter((e) => e.type === "last"); a.ok(all.length <= 1);
    a.ok(simulate(crew, i).events.every((e) => e.type !== "last")); const e = lastDuel(r); if (!e) continue; seen++;
    a.ok(e.t > RULE.ZONE_START * TICK); a.equal(e.bots.length, 2); a.ok(
      e.bots.every((k) => { const [now, was] = [r.frames[e.t / 2][k], r.frames[e.t / 2 - 1][k]]; return now[4] > Math.min(99, was[4]) - 15 && now[4] >= RULE.LAST_HEAL && now[5] === 0 && now[6] === 100 && !(now[9] & 2) && now[10] >= 1; }), "止めた瞬間の記録が、回復した後になっている"); a.equal(e.t % 2, 0); a.ok(r.events.filter((x) => x.type === "out" && x.t <= e.t).length === 2);
    // 始まる刻みに、ほかに減ることも増えることも無ければ、ちょうど LAST_HEAL 増え、100で止まる
    if (r.events.every((x) => x === e || x.type === "shot" || Math.abs(x.t - e.t) > 2)) for (const k of e.bots) { const was = r.frames[e.t / 2 - 1][k][4]; a.equal(r.frames[e.t / 2][k][4], Math.min(100, was + RULE.LAST_HEAL)); exact++; if (was > 100 - RULE.LAST_HEAL) capped++; }
    // 同じ相手への同じ銃の一発が、始まる前の LAST_ATTACK 倍になる（始まる前に撃った弾は、前の威力のまま）
    const guns = (after) => r.events.filter((x) => x.type === "hit" && x.kind === "gun" && x.by === e.bots[0] && x.to === e.bots[1] && (after ? x.t > e.t + 2 * TICK : x.t <= e.t)).map((x) => x.dmg), [was, now] = [guns(false), guns(true)];
    if (was.length && now.length) { stronger++; a.ok(Math.abs(Math.max(...now) / Math.max(...was) - RULE.LAST_ATTACK) < 0.1); }
    const slack = msAt(r, e.t + 1) - msAt(r, e.t); if (e.t < r.ticks) a.ok(Math.abs(slack - DUEL_MS) < 1);
  }
  a.ok(seen > 50 && exact > 10 && capped > 2 && stronger > 2); for (const x of [`${RULE.LAST_ATTACK}倍`, `HPが${RULE.LAST_HEAL}回復`]) a.ok(LAST_NOTE.includes(x));
});
t("一騎打ち: 円が縮み始めた後に残り2機になると1回だけ始まり、熱が戻る。大技は一騎打ちだけで、用意ができた機体が1発ずつ出し、当たると大きく弾き飛ばす", () => {
  let duos = 0, used = 0, hit = 0, head = 0;
  for (let i = 0; i < 120; i++) {
    const r = simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 400 + i, null, i % 2 ? "cross" : null), of = (type) => r.events.filter((e) => e.type === type), starts = r.events.filter((e) => e.type === (i % 2 ? "last" : "duo")); a.ok(starts.length <= 1); a.equal(of(i % 2 ? "duo" : "last").length, 0);
    const start = starts[0], supers = [...of("shot").filter((e) => e.shot.kind === "super").map((e) => ({ t: e.t, by: e.shot.by })), ...of("swing").filter((e) => e.big)], blows = of("hit").filter((e) => e.kind === "super"); if (!start) { a.equal(supers.length + of("charge").length, 0); continue; } duos++;
    a.ok(start.t >= RULE.ZONE_START * TICK && of("out").filter((e) => e.t <= start.t).length === 2); for (const k of start.bots) a.ok(r.frames[Math.ceil(start.t / 2)][k][5] <= 20);
    a.ok([...supers, ...of("charge")].every((e) => e.t >= start.t)); used += supers.length; hit += blows.length; a.ok(blows.every((e) => e.blow));
    // 用意ができてから0.8秒は、射撃でも格闘でも出せない
    for (const e of supers) { const from = Math.max(start.t, ...of("charge").filter((c) => c.by === e.by && c.t < e.t).map((c) => c.t)); a.ok(e.t - from >= TUNE.super.ready * TICK, `種${400 + i}: ${from} → ${e.t}`); }
    // 出した数は、用意ができた数を超えない。敵を倒して残った機体だけが、1発持って始まる
    for (const k of start.bots) { const own = r.events.some((e) => e.type === "out" && e.by === k && e.t <= start.t) ? 1 : 0; head += own; a.ok(supers.filter((e) => e.by === k).length <= own + of("charge").filter((e) => e.by === k).length, `種${400 + i} ${k}`); }
  }
  a.ok(duos > 90 && used > duos && hit > used * 0.3 && head > 60, `${duos} ${used} ${hit} ${head}`);
});
t("一騎打ちの条件: 「一騎打ちになったら」は始まった後だけ、「大技が使えるなら」は用意がある時だけ働く。始まる刻みに過熱は起きない", () => {
  const plan = readWords("一騎打ちになったらミサイルを撃つ。大技が使えるなら近づく。敵が見えたら撃つ。敵が見えなければ中央へ向かう。").rules; a.deepEqual(plan.slice(0, 2).map((r) => r.when[0].kind), ["duel", "super_ready"]); let fired = 0;
  for (let i = 0; i < 60; i++) {
    const r = simulate([0, 1, 2, 3].map(() => ({ stats: STANDARD_LOADOUT.stats, rules: plan })), i), duo = r.events.find((e) => e.type === "duo")?.t ?? Infinity, shots = r.events.filter((e) => e.type === "shot" && e.shot.kind === "missile"); fired += shots.length; a.ok(shots.every((e) => e.t > duo));
  }
  a.ok(fired > 30, `${fired}`);
  // 反対の意味や相手の大技は、読まずに知らせる。「大技を撃て」は行動
  for (const x of ["一騎打ちになるまで逃げる", "最終対決になる前は離れる", "大技が使えないうちは撃つ", "大技が使えるまで待つ", "相手の大技がたまったら逃げる", "大技がなければ離れる", "相手に大技がたまったら逃げる", "相手が先に大技を使えるなら逃げる", "一騎打ちになるまえは逃げる", "大技が使える前、逃げる", "一騎打ちじゃない時は撃つ", "一騎打ち以外は撃つ", "大技を撃つ前に離れる", "大技を撃ったら離れる"]) { const r = readWords(x); a.equal(r.rules.length, 0, x); a.ok(r.missed.length, x); }
  for (const x of ["一騎打ちになったら大技を撃て", "大技が使えるならよける", "大技がたまったら近づきながら撃つ", "大技を撃て", "大技がたまっている時は格闘する", "大技を撃てるようになってから近づく", "一騎打ちになったら目の前の敵を殴る", "一騎打ちになったら最後まで撃つ", "大技が使えるなら敵の近くまで近づく", "一騎打ちなら敵が見えなければ探す"]) { const r = readWords(x); a.equal(r.rules.length, 0, x); a.ok(r.missed.length, x); }
  for (const [x, kind, act] of [["一騎打ちになったらミサイルを撃つ", "duel", "missile"], ["大技が使えるなら近づく", "super_ready", "approach"], ["大技が使えるならダッシュで離れる", "super_ready", "dash_away"]]) { const [r] = readWords(x).rules; a.deepEqual([r?.when[0].kind, r?.do], [kind, act], x); }
  // ためている間は「大技が使えるなら」は働かない。「近づく」は、近づき終わったら次の行へ進む
  let ready = 0, near = 0; for (let i = 0; i < 80; i++) {
    const r = simulate([{ ...practiceBot(0), rules: readWords("大技が使えるならダッシュで離れる。").rules.concat(practiceBot(0).rules) }, ...[1, 2, 3].map(practiceBot)], i), duo = r.events.find((e) => e.type === "duo")?.t ?? Infinity;
    for (const e of r.events) if (e.type === "dash" && e.by === 0 && e.row === 0) { ready++; const from = Math.max(duo, ...r.events.filter((c) => c.type === "charge" && c.by === 0 && c.t < e.t).map((c) => c.t)); a.ok(e.t - from >= TUNE.super.ready * TICK - 1, `種${i}`); }
    const n = simulate([{ ...practiceBot(0), rules: readWords("敵が見えたら近づく。敵が近ければ格闘する。").rules }, ...[1, 2, 3].map(practiceBot)], i); near += n.events.some((e) => e.type === "hit" && e.by === 0 && e.kind === "melee");
  }
  a.ok(ready > 5 && near > 40, `${ready} ${near}`); // main の経路変更のあと、同じ作戦でも大技のダッシュは80戦で8回
  // 使えるようになった瞬間から、「大技が使えるなら」の行が選ばれる。下の「見えたら撃つ」が、先に大技を使わない
  let picked = 0, early = 0; for (let i = 0; i < 200; i++) {
    const r = simulate([{ ...practiceBot(0), rules: readWords("大技が使えるなら格闘する。敵が近ければ格闘する。敵が見えたら撃つ。それ以外は敵を探す。").rules }, ...[1, 2, 3].map(practiceBot)], i);
    for (const e of r.events) { if (e.type === "shot" && e.shot.kind === "super" && e.shot.by === 0) early++; if (e.type === "swing" && e.big && e.by === 0) { a.equal(e.row, 0); picked++; } }
  }
  a.ok(picked >= 10 && early === 0, `${picked} ${early}`); // main を取り込んだあと、同じ作戦でも大技の格闘は200戦で10回
  for (let i = 0; i < 400; i++) { const r = simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 3600 + i), duo = r.events.find((e) => e.type === "duo")?.t ?? Infinity; a.ok(r.events.every((e) => e.type !== "overheat" || e.t < duo), `種${3600 + i}`); }
});
t("大技: 用意ができる前に振りかぶった格闘は、当たるまでに用意ができても大技にならず、「大技が使えるなら撃つ」のために残る", () => {
  const rules = readWords("大技が使えるなら撃つ。敵が近ければ格闘する。敵が見えたら撃つ。それ以外は敵を探す。").rules, crew = [0, 1, 2, 3].map(() => ({ stats: TYPES.gorilla.stats, rules })); let crossed = 0, fired = 0;
  const readyAt = (t) => { const at = t + Math.round(TUNE.super.ready * TICK); return at % 2 ? at : at + 1; };
  for (let seed = 0; seed < 60; seed++) { // 種30は、直す前に、2行目の格闘が大技を使っていた戦い
    const r = simulate(crew, seed, null, "core"), start = lastDuel(r); if (!start) continue;
    for (const e of r.events) {
      if (e.type === "shot" && e.shot.kind === "super") { fired++; a.equal(e.shot.row, 0, `種${seed} ${e.t}`); }
      if (e.type !== "swing" || !e.hit) continue;
      a.ok(!e.big, `種${seed} ${e.t}: ${e.row + 1}行目の格闘が大技を使った`);
      // 振りかぶりは3刻み以上かかる。用意ができてから3刻みたたずに当たった格闘は、用意の前に始まっている
      const marks = r.events.filter((c) => c.type === "charge" && c.by === e.by && c.t < e.t).map((c) => c.t); if (e.t > start.t && r.events.some((o) => o.type === "out" && o.by === e.by && o.t <= start.t)) marks.push(start.t);
      const wait = e.t - readyAt(Math.max(...marks)); if (marks.length && wait >= 0 && wait < 3) crossed++;
    }
  }
  a.ok(crossed > 0 && fired > 0, `${crossed} ${fired}`);
});
t("決勝2戦目の間仕切りの間で、4機が動けなくならない", () => {
  for (let s = 0; s < 40; s++) { const r = simulate([s, s + 1, s + 2, s + 3].map(practiceBot), s, null, "duel"), acts = r.events.filter((e) => ["shot", "swing", "dash", "hit"].includes(e.type)).map((e) => e.t); let gap = acts[0]; for (let i = 1; i < acts.length; i++) gap = Math.max(gap, acts[i] - acts[i - 1]); a.ok(gap < 15 * TICK, `種${s}: ${gap / TICK}秒なにも起きない`); }
});
t("決勝で残り2機になると、探す機体は、見えない相手の所へ向かう", () => {
  const crew = [(s) => s * 7, (s) => s * 7 + 3 + (s >> 2), (s) => s * 7 + 6 + (s >> 2) * 2, (s) => s * 7 + 9 + (s >> 2) * 3];
  for (const [s, arena] of [[176, "cross"], [356, "duel"]]) { // 直す前は、最終対決で37秒、だれにも当たらなかった
    const r = simulate(crew.map((n) => practiceBot(n(s) % 24)), s * 7919 + 1, null, arena), hits = r.events.filter((e) => e.type === "hit").map((e) => e.t); a.ok(hits.every((h, i) => !i || h - hits[i - 1] < 12 * TICK));
  }
});
t("円の外にいる機体は毎秒5ずつ減る。動かなければ全機が場外で脱落し、撃破は誰にも付かない", () => {
  const r = simulate([still(), still(), still(), still()], 3), out = r.events.filter((e) => e.type === "out");
  a.equal(out.length, 4); a.ok(out.every((e) => e.by === null)); a.ok(r.bots.every((b) => b.kills === 0 && b.damage === 0));
  const first = r.frames.findIndex((f) => f[0] && f[0][4] < 100), later = r.frames[first + 20][0][4];
  a.ok(Math.abs(r.frames[first][0][4] - later - 2 * RULE.ZONE_DAMAGE) <= 1); // 2秒で10
  a.equal(r.ranking.length, 4); a.ok(r.ranking.every((x) => x.drawn)); // 全部同じなら抽選
});
t("1戦は90秒以内に終わり、1機になったらその場で終わる", () => {
  for (let i = 0; i < 40; i++) { const r = simulate([i, i + 1, i + 2, i + 3].map(practiceBot), i), live = r.bots.filter((b) => b.alive).length; a.ok(r.ticks <= 90 * TICK); if (r.ticks < 90 * TICK) a.ok(live <= 1); a.equal(r.frames.length, Math.ceil(r.ticks / 2) + 1); }
});
t("順位: 生存 → 撃破数 → 残りHP → 与ダメージ。脱落機は遅い順 → 撃破数 → 与ダメージ", () => {
  const live = (x) => bot({ alive: true, outAt: null, ...x });
  a.deepEqual(order([bot({ kills: 3, damage: 9999 }), live({ hp: 1 }), live({ hp: 1, kills: 1 }), bot({ outAt: 200 })]), [2, 1, 3, 0]);
  a.deepEqual(order([live({ hp: 50, damage: 1 }), live({ hp: 60 }), live({ hp: 50, damage: 2 }), bot({})]), [1, 2, 0, 3]);
  a.deepEqual(order([bot({ damage: 5 }), bot({ kills: 1 }), bot({ damage: 9 }), bot({ outAt: 101 })]), [3, 1, 2, 0]);
  a.deepEqual(rankBattle([live({ hp: 9 }), bot({}), bot({ outAt: 99 }), bot({ outAt: 98 })], random(1)).map((r) => r.points), [5, 3, 2, 1]);
});
t("順位: すべて同じ機体だけで抽選し、抽選したことが分かる", () => {
  const list = [bot({}), bot({}), bot({ outAt: 200 }), bot({ outAt: 50 })], seen = new Set();
  for (let s = 0; s < 40; s++) { const r = rankBattle(list, random(s)); a.equal(r[0].who, 2); a.equal(r[3].who, 3); a.deepEqual(r.map((x) => x.drawn), [false, true, true, false]); seen.add(r[1].who); }
  a.deepEqual([...seen].sort(), [0, 1]);
});
const body = (i, hp) => ({ i, hp, d: { guard: 1 }, kills: 0, damage: 0, outAt: null });
t("同時攻撃: 残りHPを超えた分は数えず、威力に応じて分ける。撃破は一番大きい攻撃に1つだけ", () => {
  const s = { bots: [body(0, 10000), body(1, 10000), body(2, 1000), body(3, 10000)] };
  settle(s, [{ by: 0, to: 2, power: 10, kind: "gun" }, { by: 1, to: 2, power: 30, kind: "melee" }], 5, random(1));
  a.deepEqual([s.bots[0].damage, s.bots[1].damage, s.bots[2].hp, s.bots[0].kills, s.bots[1].kills], [250, 750, 0, 0, 1]);
});
t("同時攻撃: 相打ちは両方に反映され、両方に撃破が付く", () => {
  const s = { bots: [body(0, 500), body(1, 500)] };
  settle(s, [{ by: 0, to: 1, power: 9, kind: "melee" }, { by: 1, to: 0, power: 9, kind: "melee" }], 5, random(1));
  a.deepEqual(s.bots.map((b) => [b.hp, b.kills, b.damage]), [[0, 1, 500], [0, 1, 500]]);
});
t("同時攻撃: 同じ威力のとどめは抽選で、必ず1機だけに付く。与ダメージの合計は減ったHPと一致する", () => {
  const got = new Set();
  for (let k = 0; k < 40; k++) { const s = { bots: [body(0, 9), body(1, 9), body(2, 777)] }; settle(s, [{ by: 0, to: 2, power: 8, kind: "gun" }, { by: 1, to: 2, power: 8, kind: "gun" }], 1, random(k)); a.equal(s.bots[0].kills + s.bots[1].kills, 1); a.equal(s.bots[0].damage + s.bots[1].damage, 777); got.add(s.bots[0].kills); }
  a.equal(got.size, 2);
});
t("戦闘全体: 与ダメージ・撃破数・ミサイルの数・過熱・回復が、決まりどおり", () => {
  for (let i = 0; i < 60; i++) {
    const r = simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 1000 + i), shots = r.events.filter((e) => e.type === "shot");
    a.equal(r.bots.reduce((n, b) => n + b.kills, 0), r.events.filter((e) => e.type === "out" && e.by !== null).length);
    for (let b = 0; b < 4; b++) a.ok(shots.filter((e) => e.shot.kind === "missile" && e.shot.by === b).length <= RULE.MISSILES);
    const duo = r.events.find((e) => e.type === "duo")?.t ?? Infinity; // 一騎打ちが始まると、過熱は終わる
    for (const e of r.events) if (e.type === "overheat") { a.ok(e.t < duo, "一騎打ちでは過熱しない"); a.ok(!shots.some((s) => s.shot.by === e.by && s.t > e.t && s.t < Math.min(duo, e.t + 3 * TICK)), "過熱から3秒は撃てない"); }
    const items = r.events.filter((e) => e.type === "item"); a.ok(items.every((e) => RULE.ITEM_AT.includes(e.t / TICK))); a.ok(r.events.filter((e) => e.type === "heal").every((e) => e.amount <= RULE.ITEM_HEAL));
    a.ok(r.frames.every((f) => f.every((b) => !b || (b[4] >= 0 && b[4] <= 100))));
  }
});
t("壁は弾をさえぎる。壁の向こうの敵は見えない", () => {
  a.notEqual(wallHit(-15, -12.6, -5, -12.6), null); a.equal(wallHit(0, -20, 0, 20), null);
  a.equal(new Set(SPAWNS.map((p) => `${p.x},${p.y}`)).size, 4);
});
t("同じ能力・同じ作戦なら、機体の並び順で有利・不利が出ない。大乱戦の始まりでも、狙われる数がそろう", () => {
  const see = [{ kind: "enemy_visible" }], plans = { 止まって撃つ: { do: "shoot", move: "stop" }, 横に動いて撃つ: { do: "shoot", move: "side" }, 格闘: { do: "melee" }, 撃ってきた敵を狙う: { do: "shoot", move: "stop", target: "attacker" } };
  const at = [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].flatMap((j) => [0, 1, 2, 3].flatMap((k) => (new Set([i, j, k]).size === 3 ? [[i, j, k, 6 - i - j - k]] : [])))); // 出発位置の全24通り
  for (const arena of Object.keys(ARENAS)) for (const [name, plan] of Object.entries(plans)) {
    const win = [0, 0, 0, 0], hurt = [0, 0, 0, 0], seeds = random(2027), games = name === "横に動いて撃つ" ? 480 : 192; // 前に一番偏っていた作戦だけ、回数を増やす
    for (let n = 0; n < games; n++) { const r = simulate(at[n % 24].map((slot) => ({ stats: STANDARD_LOADOUT.stats, rules: [{ when: see, ...plan }], slot })), Math.floor(seeds() * 2 ** 32), null, arena); win[r.ranking[0].who]++; for (const e of r.events) if (e.type === "hit" && e.t <= TICK) hurt[e.to]++; }
    const gapOf = win.reduce((n, w) => n + (w - games / 4) ** 2 / (games / 4), 0);
    a.ok(gapOf < 16.3, `${arena} ${name} 勝った数 ${win}`); // 偏りが無ければ、超えるのは1000回に1回。直す前は、大乱戦の「横に動いて撃つ」で3番が4割近く勝っていた
    if (arena === "core" && name === "止まって撃つ") a.equal(new Set(hurt).size, 1, `最初の1秒の被弾 ${hurt}`);
  }
});
t("機体を並べる順だけを変えても、出発位置と作戦が同じなら、記録は元の番号に正しく戻る", () => {
  for (let seed = 0; seed < 30; seed++) {
    const crew = [0, 1, 3, 5].map((i, k) => ({ ...practiceBot(i + seed), slot: (k + seed) % 4 })), r = simulate(crew, seed);
    r.frames[0].forEach((f, i) => { const p = ARENAS.cross.spawns[crew[i].slot]; a.deepEqual([f[0], f[1]], [p.x * 50, p.y * 50].map(Math.round)); });
    a.deepEqual(r.slots, crew.map((c) => c.slot)); r.dealt.forEach((d, i) => a.equal(d.length, crew[i].rules.length));
    const outs = r.events.filter((e) => e.type === "out"); for (const e of outs) { a.equal(r.bots[e.who].outAt, e.t); a.notEqual(e.by, e.who); }
    r.bots.forEach((b, i) => a.equal(b.kills, outs.filter((e) => e.by === i).length)); a.equal(r.bots[r.ranking[0].who].outAt === null || outs.length === 4, true);
    // 弾は、当たった時刻に、撃った機体から当たった機体への記録がある。受けた合計は、減ったHPと合う
    const got = r.events.filter((e) => e.type === "hit"); for (const { shot: m } of r.events.filter((e) => e.shot && Number.isInteger(e.shot.hit))) a.ok(got.some((e) => e.t === m.end && e.by === m.by && e.to === m.hit && e.kind === m.kind), `弾 ${m.id}`);
    r.bots.forEach((b, i) => a.ok(Math.abs(got.filter((e) => e.by === i).reduce((n, e) => n + e.dmg, 0) - b.damage / 100) < 6, `${i}番の与ダメージ`));
  }
  // 作戦の行の数を機体ごとに変え、使った行の記録が入れ替わっていないことを見る。最後の行だけが動く
  const never = { when: [{ kind: "time_after", value: 89 }], do: "wait" }, always = { when: [{ kind: "always" }], do: "wait" };
  for (let seed = 0; seed < 12; seed++) {
    const r = simulate([0, 1, 2, 3].map((n) => ({ stats: STANDARD_LOADOUT.stats, rules: [...Array(n).fill(never), always] })), seed);
    r.used.forEach((u, n) => { a.equal(u.length, n + 2); a.ok(u[n + 1] > 1000); }); r.shade.forEach((s, n) => a.equal(s.length, n + 1));
  }
});
t("機体どうしは、壁にはさまれた所でも重ならない", () => {
  const see = [{ kind: "enemy_visible" }], plans = [[{ when: [{ kind: "no_enemy" }], do: "search" }], [{ when: see, do: "melee" }], [{ when: see, do: "shoot", move: "side" }]];
  const games = [[0, 2903836635, [0, 2, 1, 3]], [1, 2847601434, [1, 2, 3, 0]], [2, 842663863, [0, 2, 1, 3]], ...Array.from({ length: 90 }, (_, n) => [n % 3, n * 7919 + 1, [0, 1, 2, 3].map((i) => (i + n) % 4)])]; // 最初の3つは、前に重なった戦い
  for (const [k, seed, slots] of games) {
    const r = simulate(slots.map((slot) => ({ stats: STANDARD_LOADOUT.stats, rules: plans[k], slot })), seed, null, "duel"); let least = 9;
    for (const f of r.frames) { const on = f.filter((b) => b && b[4] > 0); for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) least = Math.min(least, Math.hypot(on[i][0] - on[j][0], on[i][1] - on[j][1]) / 50); }
    a.ok(least > TUNE.body * 2 - 0.08, `種 ${seed} の一番近い距離 ${least}`);
  }
});
t("3機に同じ距離で囲まれても、狙う相手は並び順で変わらない", () => {
  const spots = [[5, 0], [-3, 4], [-3, -4]], bot = (i, x, y) => ({ i, x, y, vx: 0, vy: 0, hp: 10000, energy: 50, outAt: null, hurtAt: -99, d: { sight: 40, energy: 100 }, seen: [] }), picks = new Set();
  for (const p of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) { const me = bot(0, 0, 0), s = { tick: 1, hand: 1, shots: [], item: false, bots: [me, ...p.map((k, n) => bot(n + 1, ...spots[k]))] }, f = look(s, me).foes[0]; picks.add(`${f.x},${f.y}`); }
  a.equal(picks.size, 1);
});
t("決勝の戦場: どの出発位置も同じ形で、壁に重ならない。記録に戦場の名前が残り、ほかの戦いの壁に影響しない", () => {
  const same = (list, f) => { const key = (o) => Object.values(o).map((n) => Math.round(n * 100) || 0).join(), all = new Set(list.map(key)); return list.every((o) => all.has(key(f(o)))); };
  for (const [id, { walls, spawns }] of Object.entries(ARENAS)) {
    // 左右と上下に裏返して重なれば、4つの位置は互いに入れ替えられる
    if (id !== "cross") for (const [p, q] of [[-1, 1], [1, -1]]) { a.ok(same(walls, (w) => ({ ...w, x: w.x * p, y: w.y * q })), id); a.ok(same(spawns, (s) => ({ x: s.x * p, y: s.y * q })), id); }
    for (const s of spawns) { a.ok(Math.hypot(s.x, s.y) < RULE.ZONE_START, id); for (const w of walls) a.ok(Math.abs(s.x - w.x) > w.w + TUNE.body || Math.abs(s.y - w.y) > w.h + TUNE.body, `${id} の出発位置が壁に重なる`); }
  }
  const crew = [0, 1, 2, 3].map(practiceBot), before = simulate(crew, 7), duel = simulate(crew, 7, null, "duel");
  a.equal(before.arena, undefined); a.equal(duel.arena, "duel"); a.deepEqual(duel.frames[0].map((b) => [b[0] / 50, b[1] / 50]), ARENAS.duel.spawns.map((p) => [p.x, p.y]));
  a.deepEqual(simulate(crew, 7), before); a.deepEqual(arenaOf("constructor"), ARENAS.cross);
  for (const f of duel.frames) for (const b of f) if (b) for (const w of ARENAS.duel.walls) a.ok(Math.abs(b[0] / 50 - w.x) > w.w || Math.abs(b[1] / 50 - w.y) > w.h, "壁の中に入らない");
});
t("見えていない敵の情報は、作戦の条件に使われない", () => {
  // 索敵10の機体は、開始位置どうし（35以上離れている）では誰も見えない
  const blind = { ...STANDARD_LOADOUT.stats, sensor: 10, attack: 30 }, r = simulate([{ stats: blind, rules: [{ when: [{ kind: "enemy_hp_below", value: 100 }], do: "go_center" }, { when: [{ kind: "always" }], do: "wait" }] }, still(), still(), still()], 1);
  a.ok(r.frames.slice(1, 200).every((f) => f[0][7] === 1));
});
t("再生: 開始前は0、終わりは最後の刻み。時間は戻らない", () => {
  const r = simulate(four(), 5); a.equal(tickAt(r, 0), 0); a.equal(tickAt(r, INTRO_MS), 0); a.ok(Math.abs(tickAt(r, INTRO_MS + fightMs(r)) - r.ticks) < 1e-6); a.equal(tickAt(r, 1e9), r.ticks);
  let p = 0; for (let ms = 0; ms < 100000; ms += 97) { const n = tickAt(r, ms); a.ok(n >= p); p = n; }
});
t("光る当たり: 同じ機体は0.5秒に1回まで。撃破は必ず光る", () => {
  for (let seed = 0; seed < 40; seed++) {
    const r = simulate([0, 1, 3, 5].map((i) => practiceBot(i + seed)), seed), lit = brightHits(r);
    for (const p of lit) for (const q of lit) if (p !== q && p.who === q.who) a.ok(Math.abs(p.t - q.t) >= LIT_GAP);
    for (const e of r.events.filter((x) => x.type === "out")) a.ok(lit.some((p) => p.who === e.who && p.t === e.t));
  }
});
t("釣り合い: 見本の作戦でも、型と作戦を混ぜても、勝率が1つの型に偏りすぎない", () => {
  for (const plan of ["own", "mixed"]) { const m = measure(6, plan); for (const id of TYPE_IDS) { const w = m.stat[id].win / m.stat[id].n; a.ok(w > 0.08 && w < 0.5, `${plan} ${id} ${w}`); } }
});
t("格闘: 3回目の打撃は相手を弾き飛ばし、くっついたままの殴り合いが続かない", () => {
  // 記録の座標は50倍。飛ばされて0.5秒後の位置で比べる
  let blows = 0, seen = 0, far = 0, out = 0; const at = (p) => Math.hypot(p[0], p[1]) / 50;
  for (let i = 0; i < 160; i++) {
    const r = simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 7000 + i), blown = r.events.filter((e) => e.type === "hit" && e.blow);
    for (const e of blown) {
      blows++; a.ok(["melee", "super"].includes(e.kind)); const f = Math.floor(e.t / 2), p = r.frames[f]?.[e.to], q = r.frames[f + 5]?.[e.to]; if (!p || !q) continue;
      seen++; if (Math.hypot(p[0] - q[0], p[1] - q[1]) / 50 > 3) far++;
      a.ok(!r.events.some((x) => ["dash", "shot"].includes(x.type) && (x.by ?? x.shot.by) === e.to && x.t > e.t && x.t <= e.t + 9), "飛ばされている間は、動けず撃てない");
      if (at(p) < zoneRadius(e.t / TICK) - 1 && at(q) > zoneRadius((e.t + 10) / TICK) + 0.5) out++;
    }
  }
  a.ok(blows > 320, `${blows}`); a.ok(far > seen * 0.8, `${far} / ${seen}`); a.equal(out, 0, `円の外へ飛ばした: ${out} / ${seen}`);
});
t("格闘: 同じ瞬間に当たった時、並び順で強い一撃が決まらない", () => {
  let both = 0, first = 0;
  for (let i = 0; i < 400; i++) {
    const r = simulate(Array(4).fill(STANDARD_LOADOUT), i), hits = r.events.filter((e) => e.type === "hit" && e.kind === "melee");
    for (const e of hits.filter((x) => x.blow)) { const rest = hits.filter((x) => x.t === e.t && x.to === e.to && x.by !== e.by); a.ok(rest.every((x) => !x.blow), "強い一撃は1機だけ"); if (rest.length === 1) { both++; if (e.by < rest[0].by) first++; } }
  }
  a.ok(both >= 15 && first > both * 0.25 && first < both * 0.75, `${first} / ${both}`);
});
t("決着の呼び方: 互いに倒した時だけ相打ち、本当に負けていた時だけ大逆転", () => {
  const r = simulate([still(), still(), still(), still()], 3); a.equal(mutual(r.events.filter((e) => e.type === "out" && e.t === r.ticks)), false);
  a.equal(mutual([{ who: 0, by: 1 }, { who: 1, by: 0 }]), true); a.equal(mutual([{ who: 0, by: 2 }, { who: 1, by: 2 }]), false);
  const rec = (mine, foe) => ({ ranking: [{ who: 0 }], events: [{ type: "out", who: 1 }], bots: [{ alive: true, hp: 800 }], frames: [[[0, 0, 0, 0, mine], [0, 0, 0, 0, foe], 0, 0]] });
  a.equal(comeback(rec(10, 60)), true); a.equal(comeback(rec(26, 4)), false); a.equal(comeback({ ...rec(10, 60), bots: [{ alive: true, hp: 3000 }] }), false);
});
t("壁に隠れていられるのは、1戦で合計10秒まで。その後は、次の行か標準の動きになる", () => {
  for (let s = 0; s < 12; s++) { const r = simulate([{ stats: STANDARD_LOADOUT.stats, rules: [{ when: [{ kind: "always" }], do: "hide" }] }, ...[s, s + 1, s + 2].map(practiceBot)], s); a.ok((r.used[0][1] ?? 0) <= RULE.HIDE_SECONDS * TICK); }
});
t("敵を倒した機体は、HPが最大50回復する。最後の1機を決めた一撃では回復しない", () => {
  let seen = 0;
  for (let s = 0; s < 30; s++) {
    const r = simulate([s, s + 1, s + 2, s + 4].map(practiceBot), 300 + s);
    // 倒した機体は、その刻みに生き残っていれば必ず回復する。足りない分だけ（上限100まで）
    for (const o of r.events) if (o.type === "out" && o.by !== null) {
      const gone = r.events.filter((e) => e.type === "out" && e.t <= o.t), mate = gone.some((e) => e.who === o.by), got = r.events.filter((e) => e.type === "spoil" && e.t === o.t && e.who === o.by).reduce((n, e) => n + e.amount, 0), k = Math.ceil(o.t / 2), after = r.frames[k]?.[o.by]?.[4];
      if (mate || gone.length >= 3) a.equal(got, 0); else if (got < RULE.KILL_HEAL && after !== undefined) a.ok(after >= 80, `種${s} ${o.t} ${got} ${after}`);
    }
    const outs = r.events.filter((e) => e.type === "out"), live = (at) => 4 - outs.filter((e) => e.t <= at).length;
    for (const e of r.events) if (e.type === "spoil") { seen++; a.ok(e.amount > 0 && e.amount <= RULE.KILL_HEAL * outs.filter((o) => o.t === e.t && o.by === e.who).length); a.ok(live(e.t) > 1); }
  }
  a.ok(seen > 20);
});
t("逃げ続ける・隠れ続けるだけの作戦が、いちばん強くならない", () => {
  const w = (kind, value) => [{ kind, ...(value !== undefined && { value }) }], plans = [[{ when: w("always"), do: "hide" }], [{ when: w("outside_zone"), do: "return_zone" }, { when: w("alive_at_most", 2), do: "shoot" }, { when: w("enemy_visible"), do: "retreat" }, { when: w("no_enemy"), do: "wait" }]];
  // 直す前は8割。960戦で測ると、どの戦場でも37%より低い。出発位置を回しながら、試合数を取って確かめる
  for (const arena of Object.keys(ARENAS)) for (const rules of plans) { let win = 0; for (let s = 0; s < 240; s++) win += simulate([{ stats: STANDARD_LOADOUT.stats, rules, slot: s % 4 }, ...[s, s + 1, s + 2].map((k, i) => ({ ...practiceBot(k), slot: (s + i + 1) % 4 }))], s * 7919 + 1, null, arena).ranking[0].who === 0; a.ok(win < 101, `${arena} ${win} / 240`); }
});
t("使われない行: 上に動かしても実行できない行は、先を越されたと数えない", () => {
  const rules = [{ when: [{ kind: "time_before", value: 1 }], do: "go_center" }, { when: [{ kind: "time_before", value: 1 }], do: "shoot" }], r = simulate([{ stats: STANDARD_LOADOUT.stats, rules }, still(), still(), still()], 1);
  a.deepEqual(r.shade[0], [-1, -1]);
});
t("使われない行には、先に当てはまった上の行の番号が付く", () => {
  const rules = [{ when: [{ kind: "always" }], do: "wait" }, { when: [{ kind: "hp_above", value: 1 }], do: "go_center" }], r = simulate([{ stats: STANDARD_LOADOUT.stats, rules }, still(), still(), still()], 1);
  a.deepEqual(r.shade[0], [-1, 0]); a.equal(r.used[0][2] ?? 0, 0);
});
t("ダッシュで動いた瞬間は、最後の一歩まで弾も格闘も当たらない", () => {
  let dashes = 0;
  for (let i = 0; i < 80; i++) {
    const r = simulate([i, i + 1, i + 3, i + 5].map(practiceBot), 5000 + i);
    for (const d of r.events) if (d.type === "dash") { dashes++; const end = d.t + Math.round(TUNE.dash.seconds * TICK); a.ok(!r.events.some((e) => e.type === "hit" && e.to === d.by && e.t >= d.t && e.t < end), `種${5000 + i} ${d.t}`); }
  }
  a.ok(dashes > 200);
});
t("「円が縮み始めた後」は、縮み始めた時から当てはまる。早く縮む差し入れでは、その分だけ早い", () => {
  const rules = [{ when: [{ kind: "zone_shrinks" }], do: "go_center" }, { when: [{ kind: "always" }], do: "wait" }];
  for (const [gift, start] of [[null, RULE.ZONE_START], ["zone", 12]]) {
    const { frames } = simulate([0, 1, 2, 3].map(() => ({ stats: STANDARD_LOADOUT.stats, rules })), 1, gift), first = frames.findIndex((f) => f[0]?.[7] === 0) * 2;
    a.ok(Math.abs(first - start * TICK) <= 3, `${gift} ${first}`);
  }
});
t("「円の外にいる」は、ダメージを受ける位置とぴったり同じ。電力の割合は画面の数字と同じ", () => {
  const watch = (kind, value) => ({ stats: STANDARD_LOADOUT.stats, rules: [{ when: [{ kind, value }], do: "go_center" }, { when: [{ kind: "always" }], do: "wait" }] }), r = simulate([watch("outside_zone"), still(), still(), still()], 1);
  const start = r.frames.findIndex((f) => f[0] && f[0][7] === 0), at = Math.hypot(SPAWNS[0].x, SPAWNS[0].y); let tick = 0; while (zoneRadius(tick / TICK) >= at) tick++;
  a.ok(start * 2 >= tick && start * 2 <= tick + 3, `${start * 2} / ${tick}`);
  const low = { stats: { attack: 30, speed: 30, armor: 20, sensor: 10, power: 10 }, rules: [{ when: [{ kind: "energy_below", value: 30 }], do: "go_center" }, { when: [{ kind: "dash_short" }], do: "wait" }, { when: [{ kind: "always" }], do: "dash_side" }] }, q = simulate([low, still(), still(), still()], 1);
  for (const f of q.frames) if (f[0] && f[0][7] === 0) a.ok(f[0][6] <= 31); a.ok(q.frames.some((f) => f[0] && f[0][7] === 1 && f[0][6] > 30));
});
