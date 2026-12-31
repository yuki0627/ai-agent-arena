// 対戦の画面。サーバーが作った記録を、開始時刻からの経過に合わせて描く。
// どの瞬間も「記録と時刻」だけから描くので、途中から開いても、ゆっくり再生しても、同じ絵になる。
import { brawls, closeUp, finishName, finisher, fits } from "./director.js";
import { ACT, RULE, TICK, TUNE, arenaOf, ruleOf, zoneRadius } from "./engine.js";
import { RUN, RUNS, STAND, WALKS, gaits, stride } from "./gait.js";
import { bullet, gunOf, streak } from "./guns.js";
import { spreadBodies } from "./labels.js";
import { typeName } from "./presets.js";
import { ACTIONS } from "./rules.js";
import { mood, play } from "./sound.js";
import { aim, graves, spotlights, staging, starring } from "./spotlight.js";
import { soundTrack } from "./track.js";
import { ROARS, giftOf } from "./shows.js";
import { CLOSE_HP, FALL_MS, INTRO_MS, brightHits, callTime, comeback, fallenMs, fightMs, lastDuel, msAt, mutual, replayHit, replayMs, replayTick, tickAt, winMs } from "./timeline.js";
import { COLORS, art, calm, h } from "./util.js";

const TILT = 0.74, INK = "#0c0c10", BONE = "#f2f0ea", SHOUT = '"Reggae One", "Zen Kaku Gothic New", sans-serif', NUM = '"Barlow Condensed", "Zen Kaku Gothic New", sans-serif';
const clamp = (n, a, b) => Math.min(b, Math.max(a, n)), lerp = (a, b, k) => a + (b - a) * k;

/* ---------- 絵の用意 ---------- */
// 絵の番号。0 立ち、1 走り、2 攻撃（紹介や表彰で使う）、3 残骸、4 溜め、5 攻撃を伸ばしきった所、6 よろけ、7 走りの2枚目、8 倒れ込み
//   格闘の間の絵。9 踏み込み、10 振り抜き、11 腕を戻す、12 当たった瞬間、13 吹き飛び、14 立て直し、15 大きく引く、16 背中から落ちて滑る、17 落ちる途中（ゴリラには無い）。読めなかった時は STAND_IN の絵で代える
const POSE = [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], STAND_IN = { 9: 4, 10: 5, 11: 0, 12: 6, 13: 6, 14: 0, 15: 4, 16: 6, 17: 13, 18: 0, 19: 0, 20: 0, 21: 0, 22: 1, 23: 7 };
//   18〜21 歩きの4枚、22 前足で着地、23 後ろ足で蹴る（走りは 1・22・7・23 の順。gait.js）
const posesOf = (type) => [...(type === "gorilla" ? POSE.slice(0, -1) : POSE), ...WALKS, ...RUNS.filter((p) => p > 17)];
const FLY = 6.5, SLIDE = 10, DOWN = 14; // 弾き飛ばされた時の、落ちるまで・滑り終わるまで・起き上がるまで
const WIND = 8, BACK = 9; // 殴る動きを、当たる何刻み前から始め、何刻み後まで見せるか（1刻みは0.05秒）。見せ方だけで、当たる時刻は変えない
const images = new Map();
// 1回の失敗で、その機体がずっと見えなくならないよう、間をあけて5回まで読み直す
const load = (name) => {
  if (!images.has(name)) images.set(name, new Promise((ok) => { let left = 5; const get = () => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => (--left ? setTimeout(get, (5 - left) * 700) : (images.delete(name), ok(null))); i.src = art(name); }; get(); }));
  return images.get(name);
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const tinted = new Map();
// 橙の装甲だけを、その機体の色に塗り替える。目の黄色・骨の白・墨はそのまま残す
async function sprite(type, pose, color) {
  const key = `${type}${pose}${color}`; if (tinted.has(key)) return tinted.get(key);
  const work = (async () => {
    const img = await load(`${type}-${pose}`); if (!img) { tinted.delete(key); return null; }
    const c = document.createElement("canvas"); c.width = c.height = img.width;
    const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data, to = rgb(color);
    if (color !== COLORS[0]) for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]; if (!p[i + 3] || r < 40) continue;
      const sat = (r - Math.min(g, b)) / r; if (sat < 0.45 || g > r * 0.62) continue;
      const k = r / 232, w = clamp((g / r - 0.2) * 1.1, 0, 0.5); // 明るさと、ハイライトの白さを引き継ぐ
      for (let j = 0; j < 3; j++) p[i + j] = clamp(to[j] * k * (1 - w) + 255 * k * w, 0, 255);
    }
    x.putImageData(d, 0, 0);
    // 光った時の白と、縁取りの黒の影絵は、使う時に初めて作る。17枚ぶんを先に全部作ると、スマホのメモリを使いすぎる
    const flat = (fill) => { const o = document.createElement("canvas"), y = o.getContext("2d"); o.width = o.height = c.width; y.drawImage(c, 0, 0); y.globalCompositeOperation = "source-in"; y.fillStyle = fill; y.fillRect(0, 0, c.width, c.width); return o; };
    // 機体の色の縁だけを残した絵。手前の機体に隠れた時に、上から重ねて、どこにいるかを見せる
    const line = () => { const o = document.createElement("canvas"), y = o.getContext("2d"), s = flat(color), w = c.width / 90; o.width = o.height = c.width; for (let k = 0; k < 12; k++) y.drawImage(s, Math.cos(k * 0.5236) * w, Math.sin(k * 0.5236) * w); y.globalCompositeOperation = "destination-out"; y.drawImage(c, 0, 0); return o; };
    let white, dark, rim; return { c, get rim() { return (rim ??= line()); }, get white() { return (white ??= flat("#fff")); }, get dark() { return (dark ??= flat("#0c0c10")); } };
  })();
  tinted.set(key, work); return work;
}
export async function portrait(type, color, pose = 0) { return (await sprite(type, pose, color))?.c; }
// 一覧や結果に置く、機体の絵
export function robot(type, color = COLORS[0], pose = 0) {
  const c = h("canvas", { class: "robot", width: 400, height: 400, role: "img", "aria-label": typeName(type) });
  portrait(type, color, pose).then((p) => p && c.getContext("2d").drawImage(p, 0, 0)); return c;
}

// 決勝の3戦は、1戦ごとに競技場の絵と色を変える。art は真上から見た競技場の絵で、disc は、丸い床の直径が絵の幅のどれだけか
//   line は床の線と文字、out は円の外、zone は円の縁、top・face・band は壁の上の面・手前の面・縞
const LOOKS = {
  cross: { art: "arena-gold", disc: 0.878, line: "255,196,60", out: "rgba(58,14,10,.34)", zone: "#ff5a2c", top: "#8b8680", face: "#47464c", band: "#b8901a" },
  duel: { art: "arena-ice", disc: 0.812, line: "120,214,255", out: "rgba(58,8,34,.34)", zone: "#ff5a8c", top: "#7d93a6", face: "#33424f", band: "#2f8fb8" },
  core: { art: "arena-lava", disc: 0.85, line: "255,140,70", out: "rgba(52,6,6,.3)", zone: "#ffd23c", top: "#75686a", face: "#3b2f33", band: "#b33a1c" },
}, PLAIN = { ...LOOKS.cross, art: null, out: "rgba(12,8,14,.5)" };
// 戦いの前に、床と4機の絵を読んでおく。arena は決勝の戦場の名前
export const prepare = (roster, arena) => Promise.all([load(LOOKS[arena]?.art ?? "floor"), ...roster.flatMap((r, i) => posesOf(r.type).map((p) => sprite(r.type, p, COLORS[i])))]);

/* ---------- 記録の読み出し ---------- */
function reader(rec) {
  const at = (k) => Math.min(rec.ticks, k * 2), n = rec.frames.length, last = rec.bots.map((b, i) => { let k = n - 1; while (k > 0 && !rec.frames[k][i]) k--; return k; });
  const raw = (i, k) => rec.frames[Math.min(k, last[i])][i];
  return {
    bot(i, t) {
      const k = t >= rec.ticks ? n - 1 : Math.min(n - 1, Math.floor(t / 2)), a = raw(i, k), b = raw(i, Math.min(n - 1, k + 1)), span = at(k + 1) - at(k), f = span > 0 ? clamp((t - at(k)) / span, 0, 1) : 0;
      const out = rec.bots[i].outAt, dead = out !== null && t >= out;
      const x = lerp(a[0], b[0], f) / 50, y = lerp(a[1], b[1], f) / 50;
      let q = Math.min(k, last[i]), dir = 0; while (q >= 0 && !dir) { const fx = rec.frames[q][i][2]; if (Math.abs(fx) >= 2) dir = Math.sign(fx); q--; }
      return { x, y, dir: dir || 1, fx: a[2] / 9, fy: a[3] / 9, speed: Math.hypot(b[0] - a[0], b[1] - a[1]) / 50 / 0.1, hp: dead ? 0 : a[4], heat: dead ? 0 : a[5], energy: dead ? 0 : a[6], row: a[7], act: ACT[a[8]], dash: a[9] & 1, jam: a[9] & 2, swing: a[9] & 4, charged: !dead && !!(a[9] & 8), ammo: a[10], dead, out };
    },
  };
}

/* ---------- 画面 ---------- */
const LESSON = 3.5 * TICK; // 熱と電力の説明を出しておく時間
const STILL = { x: 0, up: 0, turn: 0, wide: 1, tall: 1, bend: 0 }; // 動きを減らす設定の時
// 決め手になった場面だけを、短く見せ直す。blow は story.js の lastBlow。最後の0.5秒はゆっくり
export function createReplay({ rec, roster, me, blow, final = false }) {
  const from = Math.max(0, blow.t - 56), slow = blow.t - 10, to = blow.t + 18; let start = performance.now(); // 倒れ切るまで流す
  const at = (t) => msAt(rec, t) + (Math.max(0, t - rec.ticks) * 1000) / TICK, stop = at(to); // 決着の一撃の後は、記録が無いので時間だけ進める
  const elapsed = () => { const t = from + ((performance.now() - start) * TICK) / 1000; return at(Math.min(to, t < slow ? t : slow + (t - slow) * 0.4)); };
  const { root, wake } = createArena({ rec, me, elapsed, final, over: (ms) => ms >= stop - 1, roster: roster.map(({ name, type }) => ({ name, type })), focus: [blow.who, blow.by].filter((i) => i !== null) });
  const again = h("button", { type: "button", class: "mini", onclick: () => { start = performance.now(); wake(); } }, "↻ もう一度見る");
  return h("figure", { class: "replay" }, root, h("figcaption", {}, rec.ranking[0].who === me ? "決着の場面" : "倒された場面", again));
}
// roster: [{ id, name, type, bot, plan?, rules? }]。elapsed() は始まりからのミリ秒
// focus: 見せ直しの時に、カメラで追う機体の番号。音・時計・紹介は出さず、画面から外れたら自分で止まる
export function createArena({ rec, roster, elapsed, me = -1, stage = false, final = false, title = "", onEnd, focus = null, over = () => false }) {
  const rule = ruleOf(rec.gift), gift = giftOf(rec.gift), walls = arenaOf(rec.arena).walls; let BIG = stage ? 1.25 : 1; // 会場の後ろからも見えるよう、機体の絵だけを大きく描く。当たる距離は変わらない。寄った場面では draw が小さめに変える
  const read = reader(rec), quiet = calm(), ev = rec.events, shots = ev.filter((e) => e.type === "shot").map((e) => ({ t: e.t, ...e.shot }));
  const hits = ev.filter((e) => e.type === "hit"), swings = ev.filter((e) => e.type === "swing"), outs = ev.filter((e) => e.type === "out"), dashes = ev.filter((e) => e.type === "dash"), heals = ev.filter((e) => e.type === "heal" || e.type === "spoil"), jams = ev.filter((e) => e.type === "overheat");
  const ends = shots.filter((s) => s.kind !== "gun").map((s) => ({ t: s.end, x: s.ex / 50, y: s.ey / 50, hit: s.hit, by: s.by, big: s.kind === "super" })), lit = brightHits(rec), duo = ev.find((e) => e.type === "duo" || e.type === "last"); // duo は一騎打ち（決勝では最終対決）の始まり
  const cv = h("canvas", { class: "field" }), x = cv.getContext("2d");
  const bodies = roster.map(() => []); let floor = null, W = 0, H = 0, D = 1, alive = true, prev = 0, cue = 0, view = { x: 0, k: 1 }, ended = false;
  roster.forEach((r, i) => posesOf(r.type).forEach((p) => sprite(r.type, p, COLORS[i]).then((s) => { bodies[i][p] = s; wake(); })));
  const duel = lastDuel(rec), look = final || rec.arena ? LOOKS[rec.arena ?? "cross"] ?? PLAIN : PLAIN; let ground = null; // ground は決勝の競技場の絵。読めない時は、いつもの床で描く
  load("floor").then((f) => { floor = f; wake(); }); if (look.art) load(look.art).then((f) => { ground = f; wake(); });

  const track = soundTrack(rec, roster), label = (i) => (i === me ? "あなた" : roster[i].name), myEnd = focus ? null : outs.find((e) => e.who === me); // 色は毎回変わるので、自分の機体は「あなた」と出す

  /* 画面の外側の表示（HP・作戦・時間・知らせ） */
  const cards = roster.map((r, i) => {
    const q = (c, ...k) => h("i", { class: c }, ...k), el = { hp: q("fill"), lag: q("lag"), num: h("b", { class: "hpnum" }), heat: q("fill"), power: q("fill"), kills: h("span", { class: "kills" }), ammo: h("span", { class: "ammo" }), row: h("b", { class: "rowno" }), act: h("span", { class: "acting" }) };
    el.root = h("section", { class: `unit${i === me ? " mine" : ""}`, vars: { c: COLORS[i] } }, h("div", { class: "face" }, robot(r.type, COLORS[i])), h("div", { class: "info" },
      h("header", {}, h("strong", {}, r.name), h("small", {}, typeName(r.type)), el.kills),
      h("div", { class: "hp" }, h("div", { class: "bar" }, el.lag, el.hp), el.num),
      h("div", { class: "sub" }, h("span", {}, "熱"), h("div", { class: "bar heat" }, el.heat), h("span", {}, stage ? "電力" : "電"), h("div", { class: "bar power" }, el.power), el.ammo),
      h("div", { class: "now" }, el.row, el.act)));
    return el;
  });
  const clock = h("div", { class: "clock" }), zoneNote = h("div", { class: "zonenote" }), feed = h("ol", { class: "feed" }), cut = h("div", { class: "cut", "aria-live": "polite" });
  const intro = h("div", { class: "intro" }, title && h("p", { class: "introtitle" }, title), h("div", { class: "lineup" }, roster.map((r, i) => h("div", { class: "entry", vars: { c: COLORS[i], n: i } }, robot(r.type, COLORS[i]), h("b", {}, r.name), h("small", {}, typeName(r.type))))), h("div", { class: "count" }));
  const phrase = h("div", { class: "phrase", "aria-live": "polite" }), again = h("div", { class: "again" }, h("span", { class: "tag" }, "決まり手をもう一度"), h("div", { class: "move" }, h("small", {}, "決まり手"), h("strong", {}, finishName(rec) ?? ""), h("q", {})));
  // 決勝の最終対決の始まり。時間が止まっている間、残った2機を左右から向かい合わせて見せる
  const poll = h("div", { class: "poll" }), versus = h("div", { class: "versus", "aria-live": "polite" }), faceoff = duel && [h("i", { class: "shade" }), duel.bots.map((i, k) => h("div", { class: `half ${k ? "right" : "left"}`, vars: { c: COLORS[i] } }, h("b", {}, label(i)), robot(roster[i].type, COLORS[i], 2))), h("div", { class: "call" }, h("strong", {}, "最終対決"), h("span", {}, `どちらもHP${RULE.LAST_HEAL}回復（最大${RULE.HP}）。攻撃は${RULE.LAST_ATTACK}倍、熱がたまると大技！`))];
  const rally = h("div", { class: "rally", "aria-live": "polite" }, h("strong", {}, "一騎打ち！"), h("span", {}, `攻撃${RULE.LAST_ATTACK}倍。熱がたまると、過熱せずに大技！`));
  const finish = h("div", { class: "finish" }), root = h("div", { class: `arena ${stage ? "stage" : "hand"}` }, h("div", { class: "view" }, cv, h("div", { class: "top" }, clock, zoneNote, gift && !stage && h("div", { class: "gift" }, `${gift.icon} ${gift.name}`)), feed, cut, rally, phrase, again, versus, stage && poll, intro, finish),
    stage ? [h("div", { class: "side left" }, cards[0].root, cards[1].root), h("div", { class: "side right" }, cards[2].root, cards[3].root)] : h("div", { class: "units" }, cards.map((c) => c.root)));
  if (look.art) { root.dataset.look = look.art; root.style.setProperty("--look", `url("${art(look.art)}")`); }
  // 熱と電力の説明。その戦いで初めて過熱した時と、それと重ならない最初のダッシュの時に、1回ずつ出す。過熱は1戦に10回ほど起きるので、毎回は出さない
  //   開始から3秒の間は、始まりの合図と重なるので出さない。その時に出せるダッシュが無ければ、もう終わったダッシュのことを、空いた時に「ダッシュした」と出す
  const hot1 = focus ? null : jams[0], free = (e) => !hot1 || Math.abs(e.t - hot1.t) >= LESSON + 30, now1 = focus ? null : dashes.find((e) => e.t >= 60 && free(e));
  const past = focus || now1 || !dashes[0] ? null : [60, hot1 && hot1.t + LESSON + 30].map((t) => ({ ...dashes[0], t })).find((e) => e.t >= dashes[0].t && free(e) && e.t < rec.ticks), dash1 = now1 ?? past, lessons = [hot1 && { e: hot1, words: ["が過熱！", `撃つと熱がたまり、いっぱいになると${RULE.OVERHEAT_SECONDS}秒間、攻撃できない`] }, dash1 && { e: dash1, words: [now1 ? "がダッシュ！" : "がダッシュした", "電力を使って速く動く。その間は、攻撃が当たらない"] }].filter(Boolean);
  const supers = rec.events.filter((e) => e.shot?.kind === "super" || e.big || (e.type === "hit" && e.kind === "super")).map((e) => e.t), lesson = h("div", { class: "lesson" }); let lessonBox = { w: 0, h: 0 }; root.firstChild.append(lesson);
  new ResizeObserver(() => { lessonBox = { w: lesson.offsetWidth, h: lesson.offsetTop + lesson.offsetHeight }; }).observe(lesson); // 隠れている間は0になる。撃破の知らせの後で見えた時も、画面の大きさが変わった時も、測り直す
  const planRows = me >= 0 && roster[me].rules ? roster[me].rules.map((t, i) => h("li", {}, h("b", {}, i + 1), h("span", {}, t))) : null, std = planRows && h("li", { class: "std" }, h("b", {}, "他"), h("span", {}, "書いた行がどれも使えない時の、標準の動き"));
  const fell = h("p", { class: "fell" }, ""); if (me >= 0) root.firstChild.after(fell); // 中身は、脱落した時に初めて書く
  if (planRows) root.append(h("section", { class: "myplan" }, h("h3", {}, "いま動いている作戦"), h("ol", {}, planRows, std)));

  let clockSize = 0;
  const size = () => { const b = cv.getBoundingClientRect(); clockSize = clock.getBoundingClientRect().top < b.top ? 0 : parseFloat(getComputedStyle(clock).fontSize) || 0; D = Math.min(2, devicePixelRatio || 1); W = b.width; H = b.height; if (stage && W * D > 1920) D = 1920 / W; cv.width = Math.max(1, W * D); cv.height = Math.max(1, H * D); };
  let asleep = false; const wake = () => { if (asleep) { asleep = false; requestAnimationFrame(frame); } };
  const watch = new ResizeObserver(() => { const w = W, tall = H; size(); if (w !== W || tall !== H) { for (const c of cries) if (c) c.box = undefined; for (const el of [phrase, lesson]) if (el.classList.contains("on") && el.owner !== undefined) hang(el, el.owner); } wake(); }); watch.observe(cv); // 大きさが変わったら、出ている札と吹き出しを置き直す

  // 会場の画面だけ、殴り合いの所へ寄る。pair は、決まり手の見せ直しで追う2機
  const scenes = stage && rec.show?.focus && !quiet && !focus ? brawls(rec) : [], last = finisher(rec), pair = last && [last.by, last.who];
  // 3機以上が固まった時の、主役の1組（spotlight.js）。cast は、いまの機体ごとの見せ方。混戦でない時は null
  const spotAt = (i, t) => read.bot(i, clamp(t, 0, rec.ticks)), spots = scenes.length || (stage && rec.show?.focus && !quiet && !focus) ? spotlights(rec, spotAt) : [], WIDE = 78; let cast = null;
  // 倒れた機体は、倒れた時に見えていた所に残す。主役が替わっても、残骸が床を滑らない
  const rests = graves(spots, spotAt, outs, roster.length), blows = roster.map((_, i) => rec.events.filter((e) => e.type === "hit" && e.kind !== "gun" && e.by === i));
  // WIDE は、主役に寄った時に画面の横幅に入る広さ
  let zoomed = 0; // 見せ直しも含めて、カメラが実際に寄っている割合
  let replaying = false, close = 0; // close は、いま、どれだけ寄っているか（0〜1）。寄っている間は、全体の小さな地図を出す
  function camera(t) {
    const base = wide(t), shot = replaying ? !quiet && { who: pair, k: 1 } : closeUp(scenes, t); close = zoomed = 0; if (!shot) return base;
    const n = 6, at = shot.who.flatMap((i) => Array.from({ length: n }, (_, j) => read.bot(i, clamp(t - 9 + j * 4, 0, rec.ticks)))); if (!fits(at)) return base;
    const xs = at.map((p) => p.x), ys = at.map((p) => p.y), mid = (list) => list.reduce((a, b) => a + b, 0) / list.length, x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // これ以上寄ると、機体の動きが強い点滅になる（README の「点滅」）。ゆっくりの見せ直しでも同じ
    const room = stage && W > 900 ? W * 0.6 : W, least = replaying ? 34 : 45, k = Math.max(base.k, Math.min(room / Math.max(least, x1 - x0 + (replaying ? 16 : 24)), H / (Math.max(least, y1 - y0 + (replaying ? 25 : 33)) * TILT))); zoomed = shot.k; if (!replaying) close = shot.k;
    const c = { x: lerp(base.x, mid(xs), shot.k), y: lerp(base.y, mid(ys) + (replaying ? (stage && W > 900 ? -2 : 5) : -1), shot.k), k: lerp(base.k, k, shot.k) }; if (replaying) return c;
    // 寄っている間も、ほかの機体が画面に収まる広さなら、切らずに入れる
    const all = roster.map((_, i) => read.bot(i, Math.min(t, rec.ticks))).filter((b) => !b.dead).map((b) => b.y), lo = Math.max(...all) + 4.5 - H / c.k / TILT / 2, hi = Math.min(...all) - 10.5 + H / c.k / TILT / 2; c.y = lerp(c.y, clamp(c.y, Math.min(lo, hi), Math.max(lo, hi)), clamp((hi - lo + 3) / 6, 0, 1)); return c;
  }
  // 生きている機体が収まるように、ゆっくり寄る。前後の時刻の平均なので、急には動かない
  function wide(t) {
    let cx = 0, cy = 0, k = 0; const n = 12, wide = stage && W > 900 ? W * 0.9 : W, low = Math.min(wide / 60, H / (66 * TILT));
    for (let j = 0; j < n; j++) {
      const u = clamp(t - 36 + j * 5, 0, rec.ticks); let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
      roster.forEach((_, i) => { if (focus && !focus.includes(i)) return; const b = read.bot(i, u); if (!focus && b.dead && u - b.out > 16) return; x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y); });
      const sx = Math.max(24, x1 - x0 + 11), sy = Math.max(24, y1 - y0 + (stage ? 19 : 17)); cx += (x0 + x1) / 2; cy += (y0 + y1) / 2 - 3; k += clamp(Math.min(wide / sx, H / (sy * TILT)), low, low * (stage ? (duo && u >= duo.t ? 1.6 : 1.5) : 2.6)); // 残り2機になったら、大きく見せる。これ以上寄ると、強い点滅になる（README の「点滅」）
    }
    const c = { x: cx / n, y: cy / n, k: k / n };
    // 戦っている機体は、画面の中に必ず入れる
    const here = roster.map((_, i) => ({ i, b: read.bot(i, Math.min(t, rec.ticks)) })).filter(({ i, b }) => (focus ? focus.includes(i) : !b.dead)).map(({ b }) => b), xs = here.map((b) => b.x), ys = here.map((b) => b.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // 競技場の絵の外は黒いので、見せすぎない
    if (look.art && !focus) { const rim = Math.max(0, ((TUNE.zoneFrom + 0.6) / look.disc) * 0.92 - W / c.k / 2); c.x = clamp(c.x, -rim, rim); }
    if (xs.length) { c.k = Math.min(c.k, wide / (x1 - x0 + 10), H / ((y1 - y0 + 15) * TILT)); const half = wide / c.k / 2 - 5, tall = H / c.k / TILT / 2; c.x = clamp(c.x, x1 - half, x0 + half); c.y = clamp(c.y, y1 + 4.5 - tall, y0 - 10.5 + tall); } // 上は頭の高さ、下は足元の名前の分を空ける
    // 決着の後は、倒れる機体へ寄る
    const last = !focus && !quiet && t > rec.ticks ? outs.at(-1) : null;
    if (last?.t === rec.ticks) { const f = clamp((t - rec.ticks) / 20, 0, 1), e = f * f * (3 - 2 * f), b = read.bot(last.who, rec.ticks); c.x = lerp(c.x, b.x, e * 0.45); c.y = lerp(c.y, b.y - 3, e * 0.45); c.k *= 1 + 0.12 * e; } // 急に寄ると、床の縁や文字が一度に動いて、強い点滅になる
    return c;
  }

  const from = [-4, -2, 0, 2, 4], alive4 = (u) => roster.map((_, i) => ({ i, b: read.bot(i, u) })).filter((p) => !p.b.dead);
  const apart = (t) => { const sum = roster.map(() => 0); for (const d of from) spreadBodies(alive4(clamp(t + d, 0, rec.ticks)).map((p) => ({ i: p.i, x: p.b.x, y: p.b.y })), 4.2 * BIG, roster.length).forEach((v, i) => { sum[i] += v / from.length; }); return sum; };

  // 体の重さ。殴る前に溜め、振り抜いて戻る。殴られたら後ろへ弾かれ、撃ったら反動で下がり、倒れる時は跳ねて落ちる
  // 足は地面に着けたまま、上半身だけを前後にしならせて描く。絵を横に細く分け、上へ行くほど大きくずらす。間の絵の間も、動きが止まらない
  function limber(c, S, bend) {
    const top = -S * 0.965; if (Math.abs(bend) < S * 0.004) return x.drawImage(c, -S / 2, top, S, S);
    const n = Math.min(28, Math.ceil(Math.abs(bend) / 1.2) + 6), h = c.height / n, H2 = S / n;
    for (let k = 0; k < n; k++) { const f = clamp(1 - (k + 0.5) / n - 0.06, 0, 1) / 0.7; x.drawImage(c, 0, k * h, c.width, Math.min(h + 1, c.height - k * h), -S / 2 + bend * f ** 1.5, top + k * H2, S, Math.min(H2 + S / c.height, S - k * H2)); }
  }
  // 足の運び。進んだ距離は、0.1秒ごとの値の間をつなぐ
  const walks = roster.map((_, i) => gaits(rec.frames.map((_, k) => read.bot(i, Math.min(rec.ticks, k * 2)))));
  const gait = (i, t) => { const w = walks[i], u = clamp(t / 2, 0, w.length - 1), k = Math.floor(u), a = w[k], b = w[Math.min(w.length - 1, k + 1)]; return stride({ mode: a.mode, way: lerp(a.way, b.way, u - k), flat: lerp(a.flat, b.flat, u - k) }); };
  // いまの姿勢の絵。t は、手応えの分だけずらした時刻（held）。swing は motion にも渡す
  function posture(i, b, t) {
    if (b.dead) return { swing: null, body: null };
    const done = swings.findLast((e) => e.by === i && t >= e.t && t < e.t + BACK), coming = swings.find((e) => e.by === i && t < e.t && t >= e.t - WIND), took = hits.findLast((q) => q.to === i && q.kind !== "gun" && t >= q.t && t < q.t + 14);
    const blow = took && hits.find((q) => q.to === i && q.t === took.t && q.blow), since = took ? t - took.t : 99, hurt = blow ? since < 14 : since < 10;
    // 殴る直前は、殴られても腕を止めない。それ以外は、後から起きた方の姿勢にする
    if (coming && (coming.t - t < 4 || (!hurt && !done))) { const d = t - coming.t; return { swing: coming, body: d < -5 ? 4 : d < -1.5 ? 15 : 9 }; }
    if (hurt && !(done && done.t > took.t)) return { swing: null, body: blow ? (since < 1 ? 12 : since < FLY * 0.6 ? 13 : since < FLY ? 17 : since < SLIDE ? 16 : 14) : since < 2 ? 12 : since < 6 ? 6 : 14 };
    if (done) { const d = t - done.t; return { swing: done, body: d < 2 ? 5 : d < 4.5 ? 10 : 11 }; }
    return { swing: null, body: null };
  }
  function motion(i, b, t, swing, falling, state) {
    const m = { ...STILL };
    if (falling < 12) { const f = falling / 12; m.up = Math.abs(Math.sin(f * Math.PI * 2)) * 1.7 * (1 - f); m.turn = -b.dir * 0.5 * Math.max(0, 1 - f * 1.6); }
    if (b.dead) return m;
    if (swing) {
      // 引く → 踏み込む → 伸ばしきって止まる → 振り抜いて戻る。引く時はゆっくり、踏み込みは一気に
      const d = t - swing.t, soft = (f) => f * f * (3 - 2 * f), set = (x, bend, wide, tall) => { m.x = b.dir * x; m.bend = bend; m.wide = wide; m.tall = tall; };
      if (d < -1.5) { const f = soft(clamp((d + WIND) / (WIND - 1.5), 0, 1)); set(-0.8 * f, -1.5 * f, 1 + 0.04 * f, 1 - 0.07 * f); }
      else if (d < 0) { const f = (d + 1.5) / 1.5; set(lerp(-0.8, 1.6, f), lerp(-1.5, 1.2, f), 1.05, lerp(0.93, 0.98, f)); }
      else if (d < 2) set(lerp(1.6, 2, d / 2), lerp(1.2, 1.7, d / 2), 1.07, 0.96);
      else { const f = clamp((d - 2) / (BACK - 2), 0, 1), g = 1 - soft(f); set(2 * g, 1.7 * g - 0.5 * Math.sin(f * Math.PI), 1 + 0.07 * g, 1 - 0.04 * g); }
    } else if (b.gait.mode !== STAND) { const g = b.gait; m.x = b.dir * g.x; m.bend = g.bend; m.up = g.up; m.tall = g.tall;
    } else if (!b.jam) {
      // 打ち合いの間合いでは、上半身を前後に揺らして構える。離れている時は、ゆっくり息をする
      const near = state.some((o, j) => j !== i && !o.dead && Math.hypot(o.x - b.x, o.y - b.y) < 6), beat = t * (near ? 0.3 : 0.13) + i * 1.9, k = near ? 1 : 0.5;
      m.bend = (near ? 0.55 : 0.12) * Math.sin(beat); m.tall = 1 + 0.02 * k * Math.sin(beat * 2); m.wide = 1 - 0.014 * k * Math.sin(beat * 2);
    }
    const last = hits.findLast((q) => q.to === i && q.kind !== "gun" && t >= q.t && t < q.t + DOWN), e = last && (hits.find((q) => q.to === i && q.t === last.t && q.blow) ?? last); // 同じ瞬間に何発か当たったら、弾き飛ばした一撃で動かす
    if (e) {
      const d = t - e.t, away = b.x >= read.bot(e.by, e.t).x ? 1 : -1;
      if (e.blow) { // 飛ぶ → 背中から落ちて滑る → 起き上がる
        m.wide = m.tall = 1; m.bend = 0; if (d < FLY) { const f = d / FLY; m.up = Math.sin(f * Math.PI) * 3; m.turn = away * lerp(-0.25, 0.35, f); m.x = 0; }
        else if (d < SLIDE) { const f = (d - FLY) / (SLIDE - FLY); m.tall = lerp(0.82, 1, f); m.wide = lerp(1.12, 1, f); m.up = Math.max(0, Math.sin(f * Math.PI)) * 0.35; m.x = 0; }
        else { const f = Math.min(1, (d - SLIDE) / (DOWN - SLIDE)), g = f * f * (3 - 2 * f); m.tall = lerp(0.7, 1, g); m.wide = lerp(1.1, 1, g); m.bend = -1.1 * (1 - g); m.x = 0; } // 低い姿勢から、体を起こす
        return m;
      }
      const f = Math.min(1, d / 0.8) * Math.exp(-d / 3.6); m.x += away * 1.2 * f; m.bend += away * b.dir * 2.6 * f * Math.cos(d * 0.55); // 上半身だけが大きく振られ、揺り戻す
    }
    // 弾を受けた側は、当たった向きへ押し込まれて戻る。撃った側は、反動で下がる。大技は、撃つ前に体を引く
    const g = hits.findLast((q) => q.to === i && q.kind === "gun" && t >= q.t && t < q.t + 5); if (g) { const d = t - g.t, away = b.x >= read.bot(g.by, g.t).x ? 1 : -1, f = d < 1 ? 1 : 1 - (d - 1) / 4; m.x += away * 0.75 * f; m.bend += away * b.dir * 0.9 * f; }
    const s = shots.findLast((q) => q.by === i && t >= q.t && t < q.t + 7), back = s && { gun: [0.55, 4], missile: [0.8, 4], super: [2.4, 7] }[s.kind]; if (back && t - s.t < back[1]) { const f = 1 - (t - s.t) / back[1]; m.x -= b.dir * back[0] * f; m.bend -= back[0] * 0.7 * f; }
    if (b.charged && !swing) { m.tall *= 0.95; m.wide *= 1.04; m.x += Math.sin(t * 2.6) * 0.07; }
    return m;
  }

  const eased = { ms: -1e9, name: [], y: undefined };
  // 何機が固まっているか。2機までは0、4機で1。前後1.5秒をならし、大きさが急に変わらないようにする
  const pack = (u) => { const live = roster.map((_, i) => read.bot(i, clamp(u, 0, rec.ticks))).filter((b) => !b.dead); return clamp((Math.max(0, ...live.map((a) => live.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < 10).length)) - 2) / 2, 0, 1); };
  const packed = (t) => { let sum = 0; for (let d = -30; d <= 30; d += 6) sum += pack(t + d); return sum / 11; };
  function draw(t, ms) {
    const cam = camera(t), hold = spots.length && !replaying && W > 900 ? aim(spots, spotAt, t) : null; cast = hold && staging(spots, spotAt, t, roster.length);
    if (stage) { const p = packed(t) * (1 - (hold?.k ?? 0)); cam.k *= 1 - 0.12 * p; BIG = lerp(1.25, 1.1, zoomed) * (1 - 0.16 * p); } // 寄った場面や、3機以上が固まった場面で大きいままだと、強い点滅になる（README の「点滅」）
    if (hold) { cam.x = lerp(cam.x, hold.x, hold.k); cam.y = lerp(cam.y, hold.y - 5.5, hold.k); cam.k = lerp(cam.k, Math.min(W / WIDE, H / (WIDE * 0.42 * TILT)), hold.k); BIG = lerp(BIG, 1.25, hold.k); close = Math.max(close, hold.k); }
    // 後ろの機体が主役を殴った時は、その間だけ明るくして、誰が当てたかを見せる
    const star = (e, by, to) => !cast || starring(spots, e, to), cutin = (i) => blows[i].reduce((a, e) => (t >= e.t - 3 && t < e.t + 12 && star(e, i, e.to) ? Math.max(a, clamp((t - e.t + 3) / 3, 0, 1) * clamp((e.t + 12 - t) / 4, 0, 1)) : a), 0), shine = cast && cast.map((c, i) => (c.dim ? cutin(i) : 0)), lit2 = (i) => (cast ? 1 - cast[i].dim * (1 - shine[i]) : 1), go = (i, v, axis) => (!replaying && W > 900 && t >= (rests[i]?.t ?? 1e9) ? rests[i][axis] : cast?.[i].w ? lerp(v, cast[i][axis], cast[i].w) : v);
    if (ground) { const side = Math.max(0, ((TUNE.zoneFrom + 0.6) * 2 * 0.44) / look.disc - W / 2 / cam.k), was = cam.x, half = W / 2 / cam.k - 3; cam.x = clamp(was, -side, side); // 決勝の競技場の絵が途切れる所までは、横へ動かさない
      const seen = alive4(Math.min(t, rec.ticks)).map((p) => p.b.x).filter((v) => Math.abs(v - was) <= half); if (seen.length) cam.x = clamp(cam.x, Math.max(...seen) - half, Math.min(...seen) + half); } // ただし、写っていた機体は、画面の外へ出さない
    const fs = Math.max(11, cam.k * 1.02), level = cam.y, past = ms - eased.ms, ease = (was, to, ms) => (past < 0 || past > 500 || was === undefined ? to : was + (to - was) * (1 - Math.exp(-past / ms))); eased.ms = ms;
    // 機体が上の時計にかかる時は、一番下の機体が切れない所まで下げる。時計に近づくほど効くので、急には動かない
    const moved = apart(t), here = alive4(t).map(({ i, b }) => ({ i, x: (go(i, b.x + moved[i], "x") - cam.x) * cam.k, y: H / 2 + (go(i, b.y, "y") - cam.y) * cam.k * TILT }));
    // 会場の大きな画面では、時計は絵の上の帯にあるので、よけなくてよい（clockSize は0）
    //   熱と電力の説明が出ている間は、その札もよける
    const told = stage && lessonBox.w > 0 && lesson.classList.contains("high"), under = 8 + (told ? lessonBox.h : clockSize * (zoneNote.textContent ? 1.4 : 1)), half = told ? lessonBox.w / 2 : clockSize * 0.62, room = Math.max(0, H - cam.k * 1.5 - Math.max(...here.map((p) => p.y)));
    const press = Math.max(0, ...here.map((p) => clamp((half + cam.k * 3 - Math.abs(p.x)) / (cam.k * 2) + 1, 0, 1) * Math.max(0, under - (p.y - cam.k * 7 * BIG))));
    cam.y = level + (eased.y = ease(eased.y, cam.y - Math.min(room, press) / (cam.k * TILT) - level, 700));
    const now = t / TICK, near = (list, len) => list.filter((e) => e.t <= t && e.t > t - len);
    // 撃破と大きな爆発では、画面を1回だけゆっくり沈める。細かく揺らすと、明るい物の縁が1秒に何十回も点滅する
    let sy = 0; if (!quiet) for (const [e, size] of [...near(outs, 14).map((e) => [e, 0.8]), ...near(ends, 14).filter((e) => typeof e.hit === "number").map((e) => [e, 0.4])]) sy += Math.sin(((t - e.t) / 14) * Math.PI) * size * cam.k;
    const X = (v) => W / 2 + (v - cam.x) * cam.k, Y = (v) => H / 2 + (v - cam.y) * cam.k * TILT + sy, K = cam.k; view = cam;
    x.setTransform(D, 0, 0, D, 0, 0); x.fillStyle = ground ? "#0c0c10" : "#17171c"; x.fillRect(0, 0, W, H);
    if (ground) { const s = ((TUNE.zoneFrom + 0.6) * 2) / look.disc; x.drawImage(ground, X(-s / 2), Y(-s / 2), s * K, s * K * TILT);
      // 引いて見せる時に絵の端が見えないよう、客席や海の先を闇に沈める
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = [X(dx * s * 0.4), Y(dy * s * 0.4)], b = [X(dx * s * 0.499), Y(dy * s * 0.499)], far = x.createLinearGradient(...a, ...b); far.addColorStop(0, "rgba(12,12,16,0)"); far.addColorStop(1, "#0c0c10"); x.fillStyle = far; x.fillRect(dx ? Math.min(a[0], b[0] + dx * 2) : 0, dy ? Math.min(a[1], b[1] + dy * 2) : 0, dx ? Math.abs(b[0] - a[0]) + 2 : W, dy ? Math.abs(b[1] - a[1]) + 2 : H); } }
    else if (floor) { x.globalAlpha = 0.95; for (let a = -144; a < 144; a += 48) for (let b = -96; b < 96; b += 48) { const px = X(a), py = Y(b), w = 48 * K + 1, h2 = 48 * K * TILT + 1; if (px < W && py < H && px + w > 0 && py + h2 > 0) x.drawImage(floor, px, py, w, h2); } /* 端へ寄った時に、床の無い所が見えないように、競技場の外まで敷く */ x.globalAlpha = 1; }
    const ring = (r, w, c) => { x.beginPath(); x.ellipse(X(0), Y(0), r * K, r * K * TILT, 0, 0, 7); x.lineWidth = w; x.strokeStyle = c; x.stroke(); };
    // 決勝だけの競技場。床の中央に、その戦場の色の円と文字を描く。機体と弾が見えなくならないよう、薄く、動かさない
    if (final) {
      const tone = (a) => `rgba(${look.line},${a})`;
      x.save(); x.translate(X(0), Y(0)); x.scale(1, TILT); const glow = x.createRadialGradient(0, 0, K * 4, 0, 0, K * 30); glow.addColorStop(0, tone(ground ? 0.1 : 0.3)); glow.addColorStop(1, tone(ground ? 0.02 : 0.04)); x.fillStyle = glow; x.beginPath(); x.arc(0, 0, K * 30, 0, 7); x.fill();
      x.strokeStyle = tone(ground ? 0.3 : 0.55); for (const [r, w] of [[13.5, 0.5], [12.4, 0.16], [22, 0.22]]) { x.lineWidth = K * w; x.beginPath(); x.arc(0, 0, K * r, 0, 7); x.stroke(); }
      for (let n = 0; n < 24; n++) { x.rotate(Math.PI / 12); x.fillStyle = tone(ground ? 0.2 : 0.4); x.fillRect(-K * 0.18, -K * 16.4, K * 0.36, K * 2); }
      x.fillStyle = tone(0.45); const split = rec.arena === "duel"; x.font = `italic 900 ${K * (split ? 3.4 : 5)}px ${NUM}`; x.textAlign = "center"; x.textBaseline = "middle"; for (const at of split ? [-6.4, 6.4] : [0]) x.fillText("FINAL", K * at, K * (split ? 0 : 5.2)); x.restore(); // 真ん中に壁がある戦場では、左右に分けて書く
    }
    // 円の外。赤い斜線で塗る
    const zr = zoneRadius(now, rule), moving = now >= rule.ZONE_START && now < rule.ZONE_STOP;
    x.save(); x.beginPath(); x.rect(0, 0, W, H); x.moveTo(X(zr), Y(0)); x.ellipse(X(0), Y(0), zr * K, zr * K * TILT, 0, 0, Math.PI * 2); x.closePath(); x.clip("evenodd");
    x.fillStyle = look.out; if (!ground || now >= rule.ZONE_START) x.fillRect(0, 0, W, H); // 競技場の絵がある決勝では、縮み始めるまで、外の客席や海をそのまま見せる
    // 赤い斜線は、円のすぐ外の帯だけに引く。前は外の全部に引いていて、円が縮むと画面の大半が赤くなり、床の絵を隠していた
    const band = zr + 2.6; x.beginPath(); x.ellipse(X(0), Y(0), band * K, band * K * TILT, 0, 0, 7); x.clip(); x.fillStyle = "rgba(150,16,10,.34)"; x.fillRect(0, 0, W, H); x.strokeStyle = "rgba(255,74,38,.42)"; x.lineWidth = Math.max(2, K * 0.3);
    x.beginPath(); const gap = Math.max(4, K * 1.7), shift = quiet ? 0 : (t * 0.35 * K * 0.12) % gap; for (let a = -H + shift; a < W; a += gap) { x.moveTo(a, H); x.lineTo(a + H, 0); } x.stroke(); x.restore();
    const beat = moving && !quiet ? 0.5 + 0.5 * Math.sin(t * 0.21) : 0; ring(zr, K * (0.5 + beat * 0.22), INK); ring(zr, K * (0.26 + beat * 0.22), look.zone); /* 縮んでいる間は、線の太さをゆっくり変える。色を入れ替えると、縁の全体が点滅する */ ring(TUNE.zoneTo, Math.max(1, K * 0.05), "rgba(242,240,234,.3)");
    // 回復
    const itemOn = ev.reduce((s, e) => (e.t > t ? s : e.type === "item" ? true : e.type === "heal" ? false : s), false);
    x.save(); x.translate(X(0), Y(0)); x.scale(1, TILT); x.lineWidth = K * 0.12; x.strokeStyle = itemOn ? "#7fe0ae" : "rgba(242,240,234,.25)"; x.beginPath(); x.arc(0, 0, K * 1.9, 0, 7); x.stroke(); x.restore();

    const jobs = [], rims = [];
    for (const w of walls) jobs.push([w.y + w.h, () => {
      const a = X(w.x - w.w), b = X(w.x + w.w), top = Y(w.y - w.h), low = Y(w.y + w.h), up = K * 2.1;
      x.fillStyle = "rgba(0,0,0,.45)"; x.fillRect(a + K * 0.5, top + K * 0.4, b - a, low - top); x.lineWidth = Math.max(1.5, K * 0.16); x.strokeStyle = INK; x.lineJoin = "round";
      // 上の面は、床と同じ絵の鉄板を明るくして張る。手前の面は、黄色と黒の縞で縁取った鋼の壁
      x.fillStyle = look.top; x.fillRect(a, top - up, b - a, low - top);
      if (floor) { const s = 1024 / 48; x.save(); x.globalCompositeOperation = "overlay"; x.globalAlpha = 0.9; x.drawImage(floor, 600, 785, Math.min(360, w.w * 2 * s * 1.6), Math.min(200, w.h * 2 * s * 1.6), a, top - up, b - a, low - top); x.restore(); }
      const lip = K * 0.3; x.fillStyle = "rgba(255,250,240,.34)"; x.fillRect(a, top - up, b - a, lip * 0.6); x.fillRect(a, top - up, lip * 0.6, low - top); x.fillStyle = "rgba(12,12,16,.3)"; x.fillRect(b - lip * 0.6, top - up, lip * 0.6, low - top);
      for (const [p, q] of [[a + lip * 1.9, top - up + lip * 1.9], [b - lip * 1.9, top - up + lip * 1.9], [a + lip * 1.9, low - up - lip * 1.9], [b - lip * 1.9, low - up - lip * 1.9]]) { x.fillStyle = INK; x.beginPath(); x.arc(p, q, K * 0.24, 0, 7); x.fill(); x.fillStyle = "#c9c3b8"; x.beginPath(); x.arc(p - K * 0.05, q - K * 0.05, K * 0.13, 0, 7); x.fill(); }
      x.strokeRect(a, top - up, b - a, low - top);
      x.fillStyle = look.face; x.fillRect(a, low - up, b - a, up); x.fillStyle = "rgba(0,0,0,.35)"; x.fillRect(a, low - up * 0.3, b - a, up * 0.3);
      const band = K * 0.55; x.save(); x.beginPath(); x.rect(a, low - up, b - a, band); x.clip(); x.fillStyle = look.band; x.fillRect(a, low - up, b - a, band); x.fillStyle = INK; for (let q = a - band; q < b + band; q += band * 1.5) { x.beginPath(); x.moveTo(q, low - up + band); x.lineTo(q + band * 0.75, low - up + band); x.lineTo(q + band * 1.75, low - up); x.lineTo(q + band, low - up); x.fill(); } x.restore();
      x.strokeRect(a, low - up, b - a, up);
    }]);
    if (itemOn) jobs.push([0, () => { const s = K * 1.15, yy = Y(0) - K * (1.7 + (quiet ? 0 : Math.sin(t / 5) * 0.25)); x.fillStyle = "#7fe0ae"; x.strokeStyle = INK; x.lineWidth = K * 0.22; x.beginPath(); const c = X(0), q = s * 0.36; for (const [a, b] of [[-q, -s], [q, -s], [q, -q], [s, -q], [s, q], [q, q], [q, s], [-q, s], [-q, q], [-s, q], [-s, -q], [-q, -q]]) x.lineTo(c + a, yy + b); x.closePath(); x.stroke(); x.fill(); }]);

    // 格闘が当たった瞬間は、当てた側も受けた側も0.1秒だけ止め、すぐ追いつかせる。手応えを出すための見せ方で、記録は変えない
    //   腕を伸ばしきった形（1.5刻み目）まで一気に進め、そこで2刻み止め、5刻み目で元の時刻に戻る。HPや撃破の時刻は変えない
    const held = (i) => { if (quiet) return t; const e = hits.findLast((q) => (q.kind === "melee" ? q.by === i || q.to === i : q.kind === "super" && q.to === i) && t >= q.t && t < q.t + 5); if (!e) return t; const d = t - e.t; return e.t + (d < 0.5 ? d * 3 : d < 2.5 ? 1.5 : 1.5 + (d - 2.5) * 1.4); };
    // 押し合う機体の細かい揺れは、寄ると点滅のように見える。寄っている分だけ、前後0.3秒の平均の位置へ近づける
    const steady = (i, u) => { const p = read.bot(i, u); if (!close) return p; const near7 = [-6, -4, -2, 0, 2, 4, 6].map((d) => read.bot(i, clamp(u + d, 0, rec.ticks))), mean = (k) => near7.reduce((q, v) => q + v[k], 0) / 7; return { x: lerp(p.x, mean("x"), close), y: lerp(p.y, mean("y"), close) }; };
    const S = 8.4 * BIG * K, at = roster.map((_, i) => held(i)), aside = apart(t), state = roster.map((_, i) => { const b = read.bot(i, t), u = at[i]; const { x: bx, y: by } = steady(i, u); return { ...b, x: go(i, bx + (u === t ? aside : apart(u))[i], "x"), y: go(i, by, "y"), gait: gait(i, u) }; });
    // 主役の位置へ動かした分。弾と爆発も、見えている機体に合わせてずらす
    const drawn = state.map((b, i) => { if (!cast) return { x: 0, y: 0 }; const p = read.bot(i, t); return { x: b.x - p.x, y: b.y - p.y }; }), pull = (i, axis) => (typeof i === "number" ? drawn[i][axis] : 0);
    // 殴る時と殴られた時は、必ず相手の方を向く。上下に並んだ2機が、背中合わせで打ち合って見えないように
    const facing = state.map((b, i) => { const s = posture(i, b, at[i]).swing, e = s ? s.to : hits.findLast((q) => q.to === i && q.kind === "melee" && t >= q.t && t < q.t + 14)?.by, d = e === undefined ? 0 : state[e].x - b.x; return Math.abs(d) > 0.05 ? Math.sign(d) : 0; });
    // 主役の2機は、殴り合いの合間も向かい合わせる
    if (cast) { const two = cast.map((c, i) => (c.star > 0.5 && !state[i].dead ? i : -1)).filter((i) => i >= 0); if (two.length === 2) for (const [i, j] of [two, two.toReversed()]) facing[i] = Math.sign(state[j].x - state[i].x) || facing[i]; }
    state.forEach((b, i) => { if (facing[i]) b.dir = facing[i]; });
    // 主役の一撃の向き。当てた機体の足元から、受けた機体の足元へ、当てた機体の色のくさびを床に伸ばす
    if (cast) for (const e of near(swings, 11)) { if (!e.hit || !star(e, e.by, e.to)) continue; const a = state[e.by], b = state[e.to], d = t - e.t, f = clamp(d / 2, 0, 1), ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y), n = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / n, uy = (by - ay) / n, tip = lerp(0, n + K * 1.4, f), w = K * 1.5; x.globalAlpha = 0.9 * (1 - (d / 11) ** 3); x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + ux * tip * 0.72 - uy * w * 0.6, ay + uy * tip * 0.72 + ux * w * 0.6); x.lineTo(ax + ux * tip * 0.72 - uy * w * 1.25, ay + uy * tip * 0.72 + ux * w * 1.25); x.lineTo(ax + ux * tip, ay + uy * tip); x.lineTo(ax + ux * tip * 0.72 + uy * w * 1.25, ay + uy * tip * 0.72 - ux * w * 1.25); x.lineTo(ax + ux * tip * 0.72 + uy * w * 0.6, ay + uy * tip * 0.72 - ux * w * 0.6); x.closePath(); x.lineWidth = K * 0.4; x.strokeStyle = INK; x.stroke(); x.fillStyle = COLORS[e.by]; x.fill(); x.globalAlpha = 1; }
    state.forEach((b, i) => {
      jobs.push([b.dead && t - b.out > 12 ? -99 : b.y, () => { // 残骸は、生きている機体の下に描く
        const px = X(b.x), py = Y(b.y), { swing, body: acting } = posture(i, b, at[i]), falling = b.dead ? t - b.out : 99;
        const body = b.dead ? (falling < 15 && !quiet ? 8 : 3) : acting ?? b.gait.body, img = bodies[i][body] ?? bodies[i][STAND_IN[body]] ?? bodies[i][0];
        const seen = lit2(i), hurt = seen > 0.5 && lit.some((e) => e.who === i && t >= e.t && t < e.t + 2), run = !b.dead && b.gait.mode === RUN && !quiet && !swing && !cast?.[i].w, m = quiet ? STILL : motion(i, b, at[i], swing, falling, state);
        if (run) for (let q = 1; q < 4; q++) { const p = read.bot(i, Math.max(0, t - q * 3)), f = q / 4; x.globalAlpha = 0.3 * (1 - f); x.fillStyle = "#cfc8ba"; x.beginPath(); x.arc(X(p.x) - b.dir * K, Y(p.y) + K * 0.4 - f * K * 0.5, K * (0.35 + f * 0.6), 0, 7); x.fill(); } x.globalAlpha = 1;
        x.fillStyle = "rgba(0,0,0,.5)"; x.beginPath(); x.ellipse(px, py, K * 2.6 * BIG, K * 1.15 * BIG, 0, 0, 7); x.fill();
        // 会場の画面では、殴っている機体の足元を、その機体の色で塗る。だれが殴ったかが、混戦でも分かるように
        const lead = stage && swing && !b.dead && seen > 0.5; if (lead) { x.globalAlpha = 0.55 * Math.sin(clamp((t - swing.t + 4) / 11, 0, 1) * Math.PI); x.fillStyle = COLORS[i]; x.beginPath(); x.ellipse(px, py, K * 3.4 * BIG, K * 1.6 * BIG, 0, 0, 7); x.fill(); x.globalAlpha = 1; }
        // 足元の輪が、残りHPの目盛りになる。減ると、奥の方から手前へ縮む。前は頭の上に名前と棒を出していて、集まると重なって読めなかった
        if (!b.dead) { const rx = K * 2.9 * BIG, ry = K * 1.4 * BIG, part = Math.PI * clamp(b.hp / 100, 0.04, 1); x.lineCap = "butt"; x.globalAlpha = 0.35 + 0.65 * seen; for (const [c, w, a] of [[INK, 0.86, Math.PI], ["#55555e", 0.5, Math.PI], [b.hp <= 30 && Math.floor(t / 12) % 2 ? "#ff3b1f" : COLORS[i], 0.5, part]]) { x.strokeStyle = c; x.lineWidth = Math.max(w * 5, K * w); x.beginPath(); x.ellipse(px, py, rx, ry, 0, Math.PI / 2 - a, Math.PI / 2 + a); x.stroke(); } x.globalAlpha = 1; }
        if (b.charged && !b.dead) charging(i, px, py, K, t);
        if (!img) return;
        // 掛け声を出した機体は、体を大きく伸ばして吠え、足元から輪が2つ広がる
        const cry = b.dead || quiet || replaying ? null : crying(i); if (cry !== null) { const up = Math.sin(Math.min(1, cry * 2.2) * Math.PI) * 0.16; m.tall *= 1 + up; m.wide *= 1 + up * 0.7; for (const late of [0, 0.16]) { const f = (cry - late) * 2.4; if (f > 0 && f < 1) { x.globalAlpha = 1 - f; ring2(px, py, K * (3 + f * 7), COLORS[i]); x.globalAlpha = 1; } } }
        const one = (c, ox, oy, alpha) => { x.save(); x.globalAlpha = alpha; x.translate(px + ox + m.x * K, py + oy + K * (0.7 - m.up)); x.rotate(m.turn); x.scale(b.dir * m.wide, m.tall); limber(c, S, m.bend * K); x.restore(); };
        if (b.dash && !cast?.[i].w) for (const q of [4, 2]) { const p = read.bot(i, Math.max(0, t - q)); one(img.c, X(p.x) - px, Y(p.y) - py, 0.28); }
        rims[i] = (alpha) => one(img.rim, 0, 0, alpha * 0.9);
        one(img.c, 0, 0, 1); if (b.dead && falling > 15) one(img.dark, 0, 0, 0.55); else if (seen < 0.98) one(img.dark, 0, 0, 0.58 * (1 - seen)); if (hurt) one(img.white, 0, 0, quiet ? 0.2 : stage ? 0.26 : 0.45);
        if (b.jam) { x.strokeStyle = "rgba(242,240,234,.75)"; x.lineWidth = K * 0.2; for (let q = 0; q < 3; q++) { const u = ((t * 0.05 + q / 3) % 1), ox = (q - 1) * K * 1.1; x.globalAlpha = 1 - u; x.beginPath(); x.moveTo(px + ox, py - K * (4 + u * 3)); x.bezierCurveTo(px + ox + K * 0.7, py - K * (4.7 + u * 3), px + ox - K * 0.7, py - K * (5.3 + u * 3), px + ox, py - K * (6 + u * 3)); x.stroke(); } x.globalAlpha = 1; }
      }]);
    });
    jobs.sort((p, q) => p[0] - q[0]).forEach((j) => j[1]());
    // 手前の機体に隠れた機体は、輪郭だけを上から重ねる
    if (!replaying) state.forEach((b, i) => { if (b.dead || !rims[i]) return; const cover = Math.max(0, ...state.map((o, j) => (j === i || o.dead || o.y <= b.y ? 0 : clamp(1.6 - Math.abs(o.x - b.x) / 3.2, 0, 1) * clamp(1.5 - (o.y - b.y) / 4, 0, 1)))); if (cover * lit2(i) > 0.05) rims[i](cover * lit2(i)); });

    /* 弾・ミサイル */
    const high = (s) => (typeof s.hit === "number" ? S * 0.36 : K * 2.1); // 当たる高さ。機体には胴の真ん中、壁には低い所
    for (const s of shots) {
      if (t < s.t || t >= s.end) continue;
      const c = COLORS[s.by], lift = K * 2.2;
      if (s.kind !== "missile") { // 弾は、墨で縁取った玉に、先細りの尾を引かせる。大技は、その3倍の大きさ
        const big = s.kind === "super", gun = gunOf(roster[s.by].type), side = s.ex >= s.x ? 1 : -1, near = Math.min(1, Math.abs(s.ex - s.x) / 50 / 9); // 撃つ所は、口や砲。相手がすぐ前か、真上・真下にいる時は、体の中心へ寄せる
        x.save(); if (cast && !big && !star(s, s.by, s.hit)) x.globalAlpha = 0.3; // 混戦の間は、主役でない弾を薄くする
        const ax = X(s.x / 50 + pull(s.by, "x")) + side * S * gun.at[0] * near, ay = Y(s.y / 50 + pull(s.by, "y")) - S * gun.at[1], bx = X(s.ex / 50 + pull(s.hit, "x")), by = Y(s.ey / 50 + pull(s.hit, "y")) - high(s), f = (t - s.t) / Math.max(1, s.end - s.t), px = lerp(ax, bx, f), py = lerp(ay, by, f), far = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / far, uy = (by - ay) / far, p = { px, py, ux, uy, K, far, go: f, t, color: c, ink: INK, core: BONE };
        if (big) streak(x, { ...p, size: 1.55, tail: Math.min(far * f, K * 6.5) }); else bullet(x, gun, p);
        if (big && !quiet) for (let n = 0; n < 2; n++) { const r = K * (2 + ((t * 0.35 + n * 0.5) % 1) * 1.6); x.globalAlpha = 0.7 * (1 - ((t * 0.35 + n * 0.5) % 1)); x.strokeStyle = c; x.lineWidth = K * 0.26; x.beginPath(); x.ellipse(px - ux * K, py - uy * K, r * 0.45, r, Math.atan2(uy, ux), 0, 7); x.stroke(); x.globalAlpha = 1; }
        if (t - s.t < (big ? 3 : 2) && star(s, s.by, s.hit)) burst(ax + ux * K * 0.8, ay + uy * K * 0.8, K * (big ? 2.4 : gun.flash), big ? 11 : 7, big ? c : "#ffd26a", s.id);
        x.restore();
      } else {
        const p = s.path, pos = (u) => { let a = [s.t, s.x, s.y], b = a; for (let q = 0; q < p.length; q += 3) { b = [p[q], p[q + 1], p[q + 2]]; if (b[0] >= u) break; a = b; } const f = b[0] > a[0] ? clamp((u - a[0]) / (b[0] - a[0]), 0, 1) : 1, g = clamp((u - s.t) / Math.max(1, s.end - s.t), 0, 1); return [X(lerp(a[1], b[1], f) / 50 + lerp(pull(s.by, "x"), pull(s.hit, "x"), g)), Y(lerp(a[2], b[2], f) / 50 + lerp(pull(s.by, "y"), pull(s.hit, "y"), g)) - lift]; };
        for (let q = 14; q > 0; q--) { const u = t - q * 1.3; if (u < s.t) continue; const [a, b] = pos(u); x.globalAlpha = 0.65 * (1 - q / 15); x.fillStyle = q < 4 ? "#ffcf24" : "#d8d4cc"; x.beginPath(); x.arc(a, b, K * (0.25 + q * 0.055), 0, 7); x.fill(); } x.globalAlpha = 1;
        const [a, b] = pos(t), [a0, b0] = pos(t - 1.5), ang = Math.atan2(b - b0, a - a0); x.save(); x.translate(a, b); x.rotate(ang); x.fillStyle = c; x.strokeStyle = INK; x.lineWidth = K * 0.16; x.beginPath(); x.moveTo(K * 1.3, 0); x.lineTo(K * 0.4, -K * 0.42); x.lineTo(-K * 0.9, -K * 0.42); x.lineTo(-K * 1.3, -K * 0.85); x.lineTo(-K * 1.1, 0); x.lineTo(-K * 1.3, K * 0.85); x.lineTo(-K * 0.9, K * 0.42); x.lineTo(K * 0.4, K * 0.42); x.closePath(); x.stroke(); x.fill(); x.restore();
      }
    }
    /* 当たり・爆発・叫びの文字 */
    const glow = (who, at) => lit.some((e) => e.who === who && Math.abs(e.t - at) <= 1); // 明るい火花も、光らせてよい当たりだけ。ほかは暗い色で出す
    for (const s of shots) if (s.kind === "gun" && s.hit !== null && t >= s.end && t < s.end + 4 && star(s, s.by, s.hit)) burst(X(s.ex / 50 + pull(s.hit, "x")), Y(s.ey / 50 + pull(s.hit, "y")) - high(s), K * (s.hit === "wall" ? 0.7 : 1.25), 7, s.hit === "wall" ? "#8d8a86" : glow(s.hit, s.end) ? "#ffd26a" : "#a8622a", s.id);
    // 当たった所から、装甲の破片が、弾の進む向きへ飛ぶ
    if (!quiet) for (const s of shots) if (s.kind !== "missile" && s.hit !== null && t >= s.end && t < s.end + 7 && (s.kind === "super" || star(s, s.by, s.hit))) {
      const f = (t - s.end) / 7, big = s.kind === "super", ox = X(s.ex / 50 + pull(s.hit, "x")), oy = Y(s.ey / 50 + pull(s.hit, "y")) - high(s), turn = Math.atan2((s.ey - s.y) * TILT, s.ex - s.x); x.globalAlpha = 1 - f * f;
      for (let n = 0; n < (big ? 14 : 5); n++) { const a = turn + (((n * 37 + s.id * 11) % 100) / 100 - 0.5) * (big ? 3.2 : 1.9), r = K * (0.6 + f * (2.2 + ((n * 13 + s.id) % 7) * (big ? 0.9 : 0.4))), w = K * (big ? 0.5 : 0.34); x.save(); x.translate(ox + Math.cos(a) * r, oy + Math.sin(a) * r + f * f * K * 1.6); x.rotate(a + f * 5); x.fillStyle = INK; x.fillRect(-w - K * 0.08, -w * 0.5 - K * 0.08, w * 2 + K * 0.16, w + K * 0.16); x.fillStyle = n % 3 && typeof s.hit === "number" ? COLORS[s.hit] : "#8d8a86"; x.fillRect(-w, -w * 0.5, w * 2, w); x.restore(); }
      x.globalAlpha = 1;
    }
    // 大技の、名乗りの文字。当たった後は、当たった所の文字だけにする
    for (const s of shots) if (s.kind === "super" && t >= s.t && t < s.t + 12 && !(typeof s.hit === "number" && (t >= s.end || s.end - s.t < 6))) { const b = state[s.by], f = (t - s.t) / 12; shout("大技！！", X(b.x), Y(b.y) - K * (8 + f * 1.2), K * 2.6, BONE, 1 - f * f * f, b.dir * -0.1, COLORS[s.by]); }
    for (const e of near(dashes, 8)) { const a = 1 - (t - e.t) / 8, p = read.bot(e.by, e.t), q = state[e.by]; x.globalAlpha = a; x.strokeStyle = BONE; x.lineWidth = K * 0.14; x.beginPath(); for (let j = -2; j <= 2; j++) { x.moveTo(X(p.x), Y(p.y) - K * (2.4 + j * 0.8)); x.lineTo(lerp(X(p.x), X(q.x), 0.8), lerp(Y(p.y), Y(q.y), 0.8) - K * (2.4 + j * 0.8)); } x.stroke(); x.globalAlpha = 1; }
    // 会場の画面では、叫びの文字は一番新しい一撃の1つだけにし、殴った機体の色で縁取る。弾き飛ばした一撃は、後の一撃に消されない
    const struck = near(swings, 7).filter((e) => e.hit && star(e, e.by, e.to) && (!cast || e.blow)), loud = struck.findLast((e) => e.blow) ?? struck.at(-1);
    // 当たった火花は3刻みで消す。よろけた姿勢が見えるように
    for (const e of near(swings, 7)) { if (!star(e, e.by, e.to)) continue; const a = state[e.by], b = state[e.to], f = (t - e.t) / 7, far = stage ? 1.05 : 0.6, ax = lerp(X(a.x), X(b.x), far), ay = lerp(Y(a.y), Y(b.y), far) - K * 2.4; /* 会場の画面では、伸ばした腕を隠さないよう、火花と弧は拳の先に出す */ x.save(); x.translate(ax, ay); x.scale(a.dir, 1); x.globalAlpha = 1 - f; for (const [w, col] of [[1.1, INK], [0.7, COLORS[e.by]], [0.25, "#fff"]]) { x.strokeStyle = col; x.lineWidth = K * w * (1 - f * 0.6); x.beginPath(); x.arc(-K, 0, K * 2.9, -1.3 + f, 0.5 + f * 0.8); x.stroke(); } x.restore(); if (e.hit) { if (t - e.t < 3 && glow(e.to, e.t)) burst(ax, ay, K * (stage ? 0.85 + f * 1.2 : 1.1 + f * 1.6), 11, "#ffe9c0", e.t); x.globalAlpha = 1; if (!stage || e === loud) shout(e.big ? "大技 ズガァァン！！" : e.blow ? "ドッゴォォン！" : e.t % 3 ? "ドガッ" : "ガギィン", stage ? lerp(X(a.x), X(b.x), 0.5) : ax + a.dir * K * 2, stage ? Math.min(H - K * 2, Math.max(Y(a.y), Y(b.y)) + K * ((cast ? 7.4 : 4.6) + f * 0.6)) : ay - K * (2.2 + f * 1.4), K * (e.blow ? 2.5 : 1.9), stage ? BONE : "#ffcf24", 1 - f * f, a.dir * -0.14, stage && COLORS[e.by]); } x.globalAlpha = 1; }
    const supersHit = near(ends, 12).filter((e) => e.big && typeof e.hit === "number"), top = supersHit.findLast((e) => outs.some((o) => o.t === e.t && o.who === e.hit)) ?? supersHit.at(-1); // 大技が同時に当たったら、文字は1つだけ。倒した方を優先する
    for (const e of near(ends, 12)) { if (!e.big && !star(e, e.by, e.hit)) continue; const f = (t - e.t) / 12, px = X(e.x + pull(e.hit, "x")), py = Y(e.y + pull(e.hit, "y")) - K * 1.8, big = typeof e.hit === "number"; x.globalAlpha = 1 - f; burst(px, py, K * (big ? 2.2 + f * 3 : 1.3 + f * 1.5), 13, "#ff7a2a", e.t); burst(px, py, K * (big ? 1.4 + f * 1.8 : 0.8 + f), 9, "#fff0a8", e.t + 3); x.globalAlpha = 1; if (e.big && !quiet && !outs.some((o) => o.t === e.t)) { x.globalAlpha = 1 - f; ring2(px, py + K, K * (2 + f * 9), BONE); x.globalAlpha = 1; } if (big) e.big ? e === top && shout(stage ? "大技 ズガァァン！！" : "大技！！", clamp(px, W * 0.25, W * 0.75), Math.max(H * 0.2, py - K * (7 + f * 1.5)), K * 2.7, BONE, 1 - f * f, -0.1, COLORS[e.by]) : shout("ズドォン", px, py - K * (3 + f * 1.5), K * 2.2, "#ff8a3c", 1 - f * f, -0.1); }
    for (const e of near(hits, 14)) { const b = read.bot(e.to, e.t), f = (t - e.t) / 14, big = e.kind !== "gun", v = Math.round(e.dmg); if (v < 1 || (stage && !big)) continue; if (cast) { if (e.kind !== "super" && !star(e, e.by, e.to)) continue; const c = state[e.to], mate = state.findIndex((_, i) => i !== e.to && cast[i].star > 0.5), third = mate >= 0 && mate !== e.by, out = Math.sign(c.x - state[third ? mate : e.by].x) || 1; x.globalAlpha = (1 - f ** 4) * (e.kind === "super" || e.blow ? 1 : cast[e.to].star); /* 後ろの機体からの一撃の数字は、主役どうしの数字に重ならないよう、さらに外側へ出す */ tally(`${v}`, X(c.x) + K * out * (third ? 6.4 : 2.2), Y(c.y) - K * (10.5 + f * 1.4), K * (e.blow || e.kind === "super" ? 4.6 : 3.4), COLORS[e.by]); x.globalAlpha = 1; continue; } /* 混戦の間は、主役の一撃だけを、当てた機体の色で縁取って出す */ /* 銃の細かい数字は、会場の画面では出さない。HPの棒で分かる */ x.globalAlpha = 1 - f * f; const off = stage && big && e.by !== undefined ? (b.x >= read.bot(e.by, e.t).x ? 1 : -1) * (e.blow ? 5.4 : 4) : 0; /* 殴られた機体の体に重ならない、外側へ出す */ text(`${v}`, X(b.x) + K * (off + (((e.t * 7) % 5) - 2) * 0.6), Y(b.y) - K * ((e.kind === "super" ? 1.6 : 6.4) + f * 2.2), K * (e.blow ? 3.8 : big ? 2.6 : 1.05), big ? "#ffcf24" : BONE, `800 `, NUM); x.globalAlpha = 1; }
    for (const e of near(heals, 24)) { if (!e.amount) continue; const b = state[e.who], f = (t - e.t) / 24; x.globalAlpha = 1 - f; ring2(X(b.x), Y(b.y), K * (1.5 + f * 4), "#7fe0ae"); text(`+${e.amount}`, X(b.x), Y(b.y) - K * (6.5 + f * 3), K * 2.2, "#7fe0ae", "800 ", NUM); x.globalAlpha = 1; }
    for (const e of near(jams, 18)) { const b = state[e.by], f = (t - e.t) / 18; if (!b.dead && (!stage || hot1 === e)) shout("過熱！", X(b.x), Y(b.y) - K * (7 + f), K * 1.7, "#ff8a3c", 1 - f * f, 0.05); }
    for (const e of near(outs, 30)) { const b = state[e.who], f = (t - e.t) / 30, px = X(b.x), py = Y(b.y) - K * 1.6; x.globalAlpha = 1 - f; ring2(px, py + K, K * (2 + f * 13), BONE); if (f < 0.2) { burst(px, py, K * (3 + f * 24), 16, "#ff5a2c", e.t); burst(px, py, K * (2 + f * 13), 12, "#ffe27a", e.t + 5); } for (let j = 0; j < 12; j++) { const a = j * 0.53 + e.who, r = K * (1 + f * (5 + (j * 37) % 5)); x.fillStyle = j % 3 ? COLORS[e.who] : "#8d8a86"; x.save(); x.translate(px + Math.cos(a) * r, py + Math.sin(a) * r * 0.7 + f * f * K * 6); x.rotate(f * 9 + j); x.fillRect(-K * 0.35, -K * 0.2, K * 0.7, K * 0.4); x.restore(); } x.globalAlpha = 1; }
    /* 名札 */
    state.forEach((b, i) => {
      if (b.dead) return; if (cast) { const a = clamp((cast[i].star - 0.55) * 4, 0, 1); eased.name[i] = a; if (a > 0.05) { const z = Math.max(17, K * 1.9), py = Y(b.y) + K * 1.4 * BIG + z * 1.1; x.save(); x.globalAlpha = a; x.font = `900 ${z}px "Zen Kaku Gothic New", sans-serif`; const w = x.measureText(label(i)).width + z * 0.9; x.fillStyle = INK; x.fillRect(X(b.x) - w / 2 - 3, py - z * 0.72 - 3, w + 6, z * 1.44 + 6); x.fillStyle = COLORS[i]; x.fillRect(X(b.x) - w / 2, py - z * 0.72, w, z * 1.44); x.fillStyle = INK; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(label(i), X(b.x), py); x.restore(); } return; } // 混戦の間は、主役の2機だけに、機体の色の名札を付ける
      const px = X(b.x), py = Y(b.y) + K * 1.4 * BIG + fs * 1.05, wide = Math.max(fs * 2, label(i).length * fs * 0.5) + K * 2.6 * BIG;
      // 名前は足元に置く。手前の機体の体にかかる所では消す。だれかは、機体の色と、画面の端の札で分かる。自分の「あなた」だけは、いつも出す
      const hidden = i !== me && state.some((o, j) => j !== i && !o.dead && Math.abs(X(o.x) - px) < wide && Y(o.y) + K * 1.4 * BIG > py - fs && Y(o.y) - K * 6.6 * BIG < py), show = (eased.name[i] = ease(eased.name[i], hidden ? 0 : 1, 120)); if (show < 0.03) return;
      x.globalAlpha = show; text(label(i), px, py, fs * (i === me ? 1.15 : 1), i === me ? "#ffcf24" : "#fff", i === me ? "900 " : "700 ", '"Zen Kaku Gothic New", sans-serif'); x.globalAlpha = 1;
    });
    // 掛け声。言葉が機体の上に吹き出しで出る
    root.classList.toggle("yelling", !replaying && state.some((b, i) => !b.dead && crying(i) !== null)); // 1戦に1回だけの掛け声なので、出ている間は、作戦の言葉と説明の札をしまう
    if (!replaying) state.forEach((b, i) => { const f = crying(i); if (b.dead || f === null) return; const c = cries[i], size = clamp(K * 2.7, stage ? 30 : 17, W * (stage ? 0.05 : 0.07)); c.box ??= seat(c.word, X(b.x), Y(b.y) - S * 0.9, size, cries.filter((o, k) => k !== i && o?.box && crying(k) !== null).map((o) => o.box)); balloon(c.word, c.box, quiet ? 1 : Math.min(1, f * 9) * (1 + 0.15 * Math.max(0, 1 - f * 7)), COLORS[i], Math.min(1, (1 - f) * 6)); });
    // 声援が届いた機体は、足元の輪が一度広がる。言葉は、画面の上の札から出す（cheer）。機体の横に出すと、混戦を隠していた
    if (!replaying) for (const [i, b] of state.entries()) { const f = (performance.now() - cheers[i].at) / 1400; if (b.dead || f < 0 || f >= 1) continue; x.globalAlpha = 1 - f; ring2(X(b.x), Y(b.y), K * (3.4 + (quiet ? 0 : f * 2.6)), COLORS[i]); x.globalAlpha = 1; }
    // 強い一撃と撃破では、画面のふちから中心へ向かう墨の線（集中線）を出す。暗い色なので、点滅にはならない
    if (stage && !quiet) for (const [e, i, len] of [...near(hits, 9).filter((e) => e.blow).map((e) => [e, e.to, 9]), ...near(outs, 14).map((e) => [e, e.who, 14])]) {
      const b = state[i], px = X(b.x), py = Y(b.y) - K * 2, far = W + H, f = (t - e.t) / len; x.globalAlpha = 0.85 * (1 - f * f); x.fillStyle = INK; x.beginPath();
      for (let n = 0; n < 40; n++) { const a = n * 0.157 + ((n * 7) % 5) * 0.02, r = K * (15 + ((n * 13) % 7) * 1.6 + f * 6), w2 = 0.012 + ((n * 5) % 4) * 0.006; x.moveTo(px + Math.cos(a) * r, py + Math.sin(a) * r * 0.8); x.lineTo(px + Math.cos(a - w2) * far, py + Math.sin(a - w2) * far); x.lineTo(px + Math.cos(a + w2) * far, py + Math.sin(a + w2) * far); } x.fill(); x.globalAlpha = 1;
    }
    if (close > 0.02) atlas(t, close);
    if (ms < INTRO_MS - 3000) { x.fillStyle = "rgba(12,12,16,.55)"; x.fillRect(0, 0, W, H); }
    return state;
  }
  // 寄っている間に、離れた機体を見失わないための、全体の小さな地図
  function atlas(t, alpha) {
    const r = Math.min(W * 0.055, H * 0.13), cx = (W > 900 ? 16 : 8) + r + 6, cy = H - r * TILT - 14, z = zoneRadius(t / TICK, rule) / 48; x.save(); x.globalAlpha = alpha * 0.92;
    x.fillStyle = INK; x.beginPath(); x.ellipse(cx, cy, r + 5, r * TILT + 5, 0, 0, 7); x.fill(); x.fillStyle = "#3a1512"; x.beginPath(); x.ellipse(cx, cy, r, r * TILT, 0, 0, 7); x.fill(); x.fillStyle = "#33333b"; x.beginPath(); x.ellipse(cx, cy, Math.min(1, z) * r, Math.min(1, z) * r * TILT, 0, 0, 7); x.fill();
    alive4(t).forEach(({ i, b }) => { x.beginPath(); x.arc(cx + (b.x / 48) * r, cy + (b.y / 48) * r * TILT, Math.max(4, r * 0.11), 0, 7); x.fillStyle = COLORS[i]; x.lineWidth = 2; x.strokeStyle = "#fff"; x.fill(); x.stroke(); }); x.restore();
  }
  // 大技をためている間。周りの粒が機体へ吸い込まれ、足元の輪が脈を打つ。色は機体の色で、白くは光らせない
  function charging(i, a, b, K, t) {
    x.save(); x.globalAlpha = 0.34; x.fillStyle = COLORS[i]; x.beginPath(); x.ellipse(a, b, K * 4.2 * BIG, K * 2 * BIG, 0, 0, 7); x.fill();
    if (!quiet) for (let n = 0; n < 12; n++) { const f = (t * 0.07 + n * 0.29) % 1, u = n * 2.4 + i, r = K * (6.4 * (1 - f) + 0.8); x.globalAlpha = 0.9 * Math.min(1, f * 3); x.strokeStyle = COLORS[i]; x.lineWidth = K * 0.3; x.lineCap = "round"; const px = a + Math.cos(u) * r, py = b - K * 2.4 + Math.sin(u) * r * 0.8; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(u) * K * 1.1, py + Math.sin(u) * K * 0.9); x.stroke(); }
    x.restore();
  }
  // 吹き出しを出す所。出した時の機体の上に決めたら、消えるまで動かさない（機体に付いて動くと、文字の縁が細かく明滅する）。
  // 画面の端では切れない所へ寄せ、手元の画面では上の時計の下に出す。ほかの吹き出し（taken）とは重ねない
  function seat(s, a, b, size, taken) {
    x.save(); x.font = `${size}px ${SHOUT}`; const w = x.measureText(s).width / 2 + size * 0.7, h2 = size * 0.95; x.restore();
    const edge = stage && W > 900 ? W * 0.2 : 8, px = clamp(a, edge + w, W - edge - w), top = h2 * 1.2 + (stage ? H * 0.04 : 62), low = H - h2 * 1.8, base = clamp(b - h2 - size * 0.7, top, Math.max(top, low));
    const free = (py) => py >= top && py <= low && taken.every((o) => Math.abs(o.px - px) > (o.w + w) * 1.08 || Math.abs(o.py - py) > (o.h2 + h2) * 1.25);
    return { px, py: Array.from({ length: 33 }, (_, n) => base + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * h2 * 0.5).find(free) ?? base, w, h2, size, lean: clamp(a - px, -w * 0.6, w * 0.6) };
  }
  // とがった吹き出し。pop は出る時の大きさ
  function balloon(s, { px: cx, py: cy, w, h2, size, lean }, pop, c, alpha) {
    const px = 0, py = 0; x.save(); x.translate(cx, cy); x.scale(pop, pop); x.font = `${size}px ${SHOUT}`; x.globalAlpha = alpha;
    x.beginPath(); for (let n = 0; n < 28; n++) { const u = (n / 28) * 6.283, k = n % 2 ? 1 : 1.17; x.lineTo(px + Math.sign(Math.cos(u)) * Math.abs(Math.cos(u)) ** 0.6 * w * (n % 2 ? 1 : 1.06), py + Math.sign(Math.sin(u)) * Math.abs(Math.sin(u)) ** 0.6 * h2 * k); } x.closePath();
    const tail = () => { x.beginPath(); x.moveTo(lean - size * 0.4, h2 * 0.8); x.lineTo(lean * 1.2, h2 + size * 0.6); x.lineTo(lean + size * 0.4, h2 * 0.8); x.closePath(); };
    x.lineJoin = "round"; x.lineWidth = size * 0.26; x.strokeStyle = INK; x.stroke(); x.fillStyle = c; x.fill(); tail(); x.stroke(); x.fill(); x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = size * 0.2; x.strokeText(s, px, py); x.fillStyle = "#fff"; x.fillText(s, px, py); x.restore();
  }
  const ring2 = (a, b, r, c) => { x.strokeStyle = c; x.lineWidth = Math.max(2, r * 0.07); x.beginPath(); x.ellipse(a, b, r, r * TILT, 0, 0, 7); x.stroke(); };
  function burst(a, b, r, n, c, seed) { x.beginPath(); for (let i = 0; i < n * 2; i++) { const u = (i / (n * 2)) * 6.283 + seed, q = i % 2 ? r * 0.45 : r * (0.8 + ((seed * 13 + i * 7) % 5) * 0.1); x.lineTo(a + Math.cos(u) * q, b + Math.sin(u) * q); } x.closePath(); x.lineWidth = Math.max(1.5, r * 0.14); x.strokeStyle = INK; x.lineJoin = "miter"; x.stroke(); x.fillStyle = c; x.fill(); }
  function text(s, a, b, size, c, weight, font) { x.font = `${weight}${size}px ${font}`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; x.lineWidth = Math.max(3, size * 0.2); x.strokeStyle = INK; x.strokeText(s, a, b); x.fillStyle = c; x.fillText(s, a, b); }
  function tally(s, a, b, size, rim) { x.font = `italic 900 ${size}px ${NUM}`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; for (const [w, c] of [[0.5, INK], [0.36, rim], [0.12, INK]]) { x.lineWidth = size * w; x.strokeStyle = c; x.strokeText(s, a, b); } x.fillStyle = "#fff"; x.fillText(s, a, b); }
  function shout(s, a, b, size, c, alpha, turn, rim) { const half = Math.max(15, size) * s.length * 0.5, lane = (stage && W > 900 ? W * 0.3 : W / 2) - half; if (lane > 0) a = clamp(a, W / 2 - lane, W / 2 + lane); x.save(); // 左右の表示に隠れない所へ寄せる
 x.globalAlpha = clamp(alpha, 0, 1); x.translate(a, b); x.rotate(turn); if (rim) { const z = Math.max(15, size); x.font = `${z}px ${SHOUT}`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineJoin = "round"; for (const [w, col] of [[0.62, INK], [0.48, rim]]) { x.lineWidth = z * w; x.strokeStyle = col; x.strokeText(s, 0, 0); } } text(s, 0, 0, Math.max(15, size), c, "", SHOUT); x.restore(); }

  /* ---------- 文字の表示と音 ---------- */
  let told = []; // 最後に届いた、最終対決の予想の数
  let shown = {}; const put = (key, value, run) => { if (shown[key] !== value) { shown[key] = value; run(value); } };
  function hud(t, state) {
    const left = Math.max(0, RULE.SECONDS - t / TICK), sec = Math.ceil(left), now = t / TICK;
    put("clock", sec, (v) => { clock.textContent = v; clock.classList.toggle("hurry", v <= 15); });
    put("zone", duo && t >= duo.t ? (duel ? 5 : 6) : now < 4 ? 0 : now < rule.ZONE_START - 5 ? 4 : now < rule.ZONE_START ? 1 : now < rule.ZONE_STOP ? 2 : 3, (v) => { zoneNote.textContent = ["安全な円の中で戦え", "まもなく円が縮む", "円が縮んでいる", "円の縮小が止まった", "", `最終対決 攻撃${RULE.LAST_ATTACK}倍`, `一騎打ち 攻撃${RULE.LAST_ATTACK}倍`][v]; zoneNote.classList.toggle("warn", [1, 2, 5, 6].includes(v)); });
    // 予選などの一騎打ちの始まり。決勝では、代わりに最終対決の画面（versus）が出る
    if (!duel) put("duo", !!duo && t >= duo.t && t < Math.min(duo.t + 44, rec.ticks), (v) => { rally.classList.toggle("on", v); });
    if (!focus) put("mood", t >= rec.ticks ? 0 : outs.filter((e) => e.t <= t).length >= 2 ? 3 : now >= rule.ZONE_START ? 2 : 1, mood); // 曲を、円が縮み始めた時と、残り2機になった時に厚くする
    state.forEach((b, i) => {
      const c = cards[i], kills = outs.filter((e) => e.by === i && e.t <= t).length;
      put(`hp${i}`, b.hp, (v) => { c.hp.style.width = c.lag.style.width = `${v}%`; c.num.textContent = v; c.root.classList.toggle("low", v > 0 && v <= 30); });
      put(`heat${i}`, b.heat, (v) => { c.heat.style.width = `${v}%`; }); put(`jam${i}`, !!b.jam, (v) => c.root.classList.toggle("jam", v)); put(`pow${i}`, b.energy, (v) => { c.power.style.width = `${v}%`; });
      put(`ammo${i}`, b.ammo, (v) => { c.ammo.textContent = `ミサイル${v}`; c.ammo.title = "残りのミサイル"; }); put(`kill${i}`, kills, (v) => { c.kills.textContent = v ? `撃破 ${v}` : ""; });
      put(`out${i}`, b.dead, (v) => c.root.classList.toggle("out", v));
      put(`big${i}`, b.charged, (v) => c.root.classList.toggle("charged", v));
      put(`row${i}`, b.dead ? "x" : `${b.row}|${b.act}|${!!b.jam}|${b.charged}`, () => { c.row.textContent = b.dead ? "脱落" : b.row < 0 ? "標準" : `${b.row + 1}行目`; c.act.textContent = b.dead ? `${(b.out / TICK).toFixed(1)}秒` : b.charged ? "次の一撃が大技！" : b.jam && stage ? "過熱！攻撃不可" : b.jam && b.act === "wait" ? "過熱で攻撃できない" : ACTIONS[b.act]; });
    });
    if (planRows) put("mine", state[me].dead ? -9 : state[me].row, (v) => { planRows.forEach((li, k) => li.classList.toggle("on", k === v)); std.classList.toggle("on", v === -1); const box = std.parentNode, li = planRows[v] ?? std; if (v !== -9) box.scrollTop = li.offsetTop - box.offsetTop - (box.clientHeight - li.offsetHeight) / 2; });
    // 自分が脱落した時。見続けるだけの時間に、何が起きたかを画面に残す
    if (myEnd) put("fell", t >= myEnd.t, (v) => { fell.classList.toggle("on", v); if (v) fell.replaceChildren(h("b", {}, "あなたは脱落"), myEnd.by === null ? "円の外でHPがなくなりました" : `${roster[myEnd.by].name}にやられました`); if (v && prev > 0) play("you-out"); });
    put("lesson", lessons.findIndex(({ e }) => t >= e.t && t < e.t + LESSON), (v) => { lesson.classList.toggle("on", v >= 0); if (v < 0) return; const { e, words } = lessons[v]; lesson.style.setProperty("--c", COLORS[e.by]); lesson.replaceChildren(h("b", {}, label(e.by) + words[0]), h("span", {}, words[1])); hang(lesson, e.by); });
    if (stage) put("super", supers.some((s) => t >= s && t < s + 30), (v) => root.classList.toggle("super", v)); // 大技が出てから当たるまで、文字の札で隠さない
    const gone = outs.filter((e) => e.t <= t), latest = gone.at(-1);
    put("feed", gone.length, () => feed.replaceChildren(...gone.map((e) => h("li", {}, e.by === null ? [h("b", { vars: { c: COLORS[e.who] } }, roster[e.who].name), " が円の外で脱落"] : [h("b", { vars: { c: COLORS[e.by] } }, roster[e.by].name), " が ", h("b", { vars: { c: COLORS[e.who] } }, roster[e.who].name), " を撃破"]))));
    put("cut", latest && t - latest.t < 34 && t < rec.ticks && !(duel && t >= duel.t && latest.t < duel.t) ? latest.t * 4 + latest.who : null, (v) => { cut.classList.toggle("on", v !== null); if (v !== null) { dodge(cut); cut.style.setProperty("--c", COLORS[latest.by ?? latest.who]); const run = gone.filter((e) => e.by === latest.by).length, both = gone.filter((e) => e.t === latest.t); if (both.length > 1) return cut.replaceChildren(h("strong", {}, mutual(both) ? "相打ち！" : "同時に脱落！"), h("span", {}, both.map((e) => roster[e.who].name).join(" × "))); cut.replaceChildren(h("strong", {}, latest.by === null ? "円の外で脱落！" : run > 1 ? `${run}機撃破！` : "撃破！"), h("span", {}, latest.by === null ? roster[latest.who].name : `${roster[latest.by].name} → ${roster[latest.who].name}`)); } });
  }
  function opening(ms) {
    const left = INTRO_MS - ms, n = left > 3000 ? 9 : left > 0 ? Math.ceil(left / 1000) : left > -900 ? 0 : -1;
    put("intro", n, (v) => { intro.className = `intro ${v === 9 ? "show" : v >= 0 ? "counting" : "gone"}`; if (v >= 0 && v < 9) { const c = intro.querySelector(".count"); c.replaceChildren(h("b", {}, v || "始め！")); } });
  }
  function closing(done) {
    put("finish", done, (v) => {
      finish.classList.toggle("on", v); if (!v) return;
      const w = rec.ranking[0], r = roster[w.who], alone = rec.bots.filter((b) => b.alive).length === 1, hp = Math.ceil(rec.bots[w.who].hp / 100); finish.style.setProperty("--c", COLORS[w.who]);
      finish.replaceChildren(h("div", { class: "winner" }, robot(r.type, COLORS[w.who], 2), h("p", {}, alone ? (comeback(rec) ? `残りHP${hp}の大逆転` : hp <= CLOSE_HP ? `残りHP${hp}で勝利` : "最後の1機") : rec.ticks >= RULE.SECONDS * TICK ? "時間切れ 判定勝ち" : `${mutual(outs.filter((e) => e.t === rec.ticks)) ? "相打ち！" : "同時に脱落！"} 判定勝ち`), h("h2", {}, r.name), h("b", {}, w.drawn ? "同じ成績のため抽選で 1位" : "勝者")));
    });
  }
  // 音の一覧（track.js）を、時刻どおりに鳴らす。裏に回っていた間の分は、まとめて鳴らさない
  function noises(from, to, cam) {
    while (cue < track.length && track[cue].at <= to) { const c = track[cue++]; if (c.at > from && to - c.at < 400) play(c.name, { gain: c.gain, pan: c.x === undefined ? 0 : (c.x - cam.x) * cam.k * 2 / Math.max(1, W) }); }
  }

  function frame() {
    if (!alive) return;
    // 決着の一撃で少し止め、倒れる姿を見せてから、勝者の画面にする
    const ms = elapsed(), end = INTRO_MS + fightMs(rec), t = tickAt(rec, ms), done = ms >= winMs(rec), after = quiet ? 0 : clamp(ms - end - (focus ? 0 : 250), 0, FALL_MS) * TICK / 1000, back = ms - fallenMs(rec);
    replaying = !focus && !done && replayMs(rec) > 0 && back >= 0; // 見せ直しの間も、HPや知らせの表示は、決着した時のままにする
    if (W > 2 && H > 2) { if (replaying) draw(replayTick(rec, back), ms); else hud(t, draw(t + after, ms)); }
    if (duel && !focus) { // 見せ直しの間に戻ってきた画面でも消えるよう、hud とは別に、毎回決める
      put("versus", t >= duel.t && t < duel.t + 1 && duel.t < rec.ticks, (v) => { versus.classList.toggle("on", v); if (v) versus.replaceChildren(...faceoff.flat()); });
      put("poll", t < duel.t || t >= rec.ticks ? "" : ms < callTime(rec).until ? " on open" : " on", (v) => { poll.className = `poll${v}`; votes(...told); }); // 選べる間だけ、呼びかけを出す
    }
    put("again", replaying ? (replayHit(back) ? 2 : 1) : 0, (v) => { again.className = `again${v ? " on" : ""}${v === 2 ? " hit" : ""}`; });
    if (focus) { if (root.isConnected) return void (over(ms) ? (asleep = true) : requestAnimationFrame(frame)); alive = false; return watch.disconnect(); } // 見せ終わったら、描くのも休む
    opening(ms); noises(prev, ms, view); prev = ms; closing(done);
    if (done && !ended) { ended = true; onEnd?.(); }
    if (done && ms > winMs(rec) + 1000) return void (asleep = true); // 勝者の画面が出た後は動かないので、描くのを休む
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(() => { size(); prev = elapsed() < 1500 ? -1 : elapsed(); frame(); });
  // 参加者が書いた作戦の文を、そのとおりに動いた瞬間に出す。文は、動いた時に1行ずつサーバーから届く（公開してよいと答えた人の分だけ）
  //   late は、その動きからもう過ぎた時間。出しておく時間がほとんど残っていなければ、出さない
  // 会場の画面の札は、ふだんは下に出す。生きている機体が下の方に多い時は、上に出して、機体を隠さない
  function dodge(el) {
    if (!stage || !view.k || !H) return; const t = clamp(tickAt(rec, elapsed()), 0, rec.ticks), at = roster.map((_, i) => read.bot(i, t)).filter((b) => !b.dead).map((b) => 0.5 + ((b.y - view.y) * view.k * TILT) / H);
    el.classList.toggle("high", at.filter((y) => y > 0.68 && y < 1.1).length > at.filter((y) => y < 0.32 && y > -0.1).length);
  }
  // 作戦の言葉と説明は、会場の大きな画面では、その機体の札のすぐ下に出す。真ん中に出すと、戦っている機体に重なる
  function hang(el, i) { el.owner = i; const own = stage && W > 900; if (own) cards[i].root.append(el); else if (el.parentNode !== root.firstChild) root.firstChild.append(el); el.classList.toggle("hung", own); if (!own) dodge(el); else el.classList.remove("high"); }
  let hush; const speak =({ who, text, final }, late = 0) => {
    if (final) return void again.querySelector("q").replaceChildren(text);
    if (late > 1800) return;
    hang(phrase, who); phrase.style.setProperty("--c", COLORS[who]); phrase.replaceChildren(h("b", {}, `${roster[who].name}の作戦`), h("q", {}, text)); phrase.classList.remove("on"); void phrase.offsetWidth; phrase.classList.add("on"); clearTimeout(hush); hush = setTimeout(() => phrase.classList.remove("on"), 2800 - Math.max(0, late));
  };
  // 声援が届いた機体。足元の輪が1秒広がり、札の声援の数が増える
  //   札の棒は ROAR 回でいっぱいになり、いっぱいになるたびに「大声援」を出す。戦いの勝ち負けには関わらない
  //   人数が多い時は、長くて10秒ぶんがまとめて届く（site/crowd.js）。数字が跳ねないよう、少しずつ足す
  const cries = roster.map(() => null), CRY = 2000, crying = (i) => { // 戦っている人の掛け声。出しているのは2秒
    const c = cries[i]; if (!c || versus.classList.contains("on")) return null; // 最終対決の紹介で隠れている間は、終わるまで待つ
    if (c.from === null) { c.from = performance.now(); const pan = { pan: 0 }; play("entry", pan); play(`melee-${roster[i].type}`, pan); }
    const f = (performance.now() - c.from) / CRY; return f < 1 ? f : null;
  };
  // list は、これまでに出た掛け声の全部。画面を開いた時にもう出ていた物は、残りの時間だけ、音なしで出す
  let opened = false; const roars = (list) => { for (const { who, word, at } of list) cries[who] ??= { word: ROARS[word], from: opened ? null : performance.now() - (elapsed() - at) }; opened = true; };
  const ROAR = 40, cheers = roster.map(() => ({ n: 0, wait: 0, at: -9999 })); // n は札に出ている数、wait はこれから足す数
  const cheer = (i, n = 1, word = "") => {
    const c = cheers[i]; if (!c) return; const had = c.n + c.wait; c.wait += n; if (Math.floor((had + n) / ROAR) > Math.floor(had / ROAR)) roar(c, cards[i].root); c.at = performance.now(); if (word && stage) { const old = cards[i].root.querySelector(".shoutout"); old?.remove(); const el = h("b", { class: "shoutout", onanimationend: () => el.remove() }, word); cards[i].root.append(el); } if (!c.pour) { c.pour = setInterval(() => pour(i), 200); pour(i); }
  };
  const pour = (i) => {
    const c = cheers[i]; if (!c.wait) { clearInterval(c.pour); c.pour = 0; return; } const n = Math.ceil(c.wait / 12); c.wait -= n; c.n += n;
    const card = cards[i].root, el = card.querySelector(".voices") ?? card.appendChild(h("div", { class: "voices" }, h("i"), h("b"))); el.style.setProperty("--n", (c.n % ROAR) / ROAR); el.lastChild.textContent = `声援 ${c.n}`;
  };
  // 「大声援」は、数字が追いつくのを待たず、届いた数で決める。決着の直前に届いた分も逃さない
  const roar = (c, card) => {
    card.classList.remove("roar"); void card.offsetWidth; card.classList.add("roar"); if (stage) play("reveal"); clearTimeout(c.off); c.off = setTimeout(() => card.classList.remove("roar"), 2500);
  };
  // 最終対決の「どっちが勝つ？」の割れ方。count は、残った2機それぞれを選んだ人数。asking は、選べる人がいるか
  function votes(count, asking = false) {
    if (!duel) return; told = [count, asking]; const [a, b] = count ?? [0, 0], n = a + b; poll.classList.toggle("some", n > 0); poll.classList.toggle("asking", asking && !n); poll.style.setProperty("--a", n ? a / n : 0.5);
    poll.replaceChildren(h("span", {}, n ? "会場の予想" : "スマホで勝者を予想！"), n ? h("div", { class: "split" }, [a, b].map((n, k) => h("b", { vars: { c: COLORS[duel.bots[k]] } }, h("i", {}, label(duel.bots[k])), h("em", {}, `${n}人`)))) : "");
  }
  return { root, wake, speak, cheer, roars, votes, duel: duel?.bots ?? null, voices: () => cheers.map((c) => c.n + c.wait), stop() { alive = false; watch.disconnect(); clearTimeout(hush); for (const c of cheers) { clearInterval(c.pour); clearTimeout(c.off); } } };
}
