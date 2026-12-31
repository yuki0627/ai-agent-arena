// オープニングの飾り。青と赤の力が中央でぶつかり、火花と火の粉が舞う。
// 飾りなので、動きを減らす設定の人には動かさず、画面の外にある間は止める。このファイルがなくても一覧は使える。
import { readPass } from "./pass.js";
readPass(); addEventListener("hashchange", readPass); // 会場用のURL（/#pass=…）で開いた時だけ働く
const hero = document.querySelector(".hero"), canvas = document.getElementById("clash"), pen = canvas.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const [BLUE, RED, GOLD] = ["0,212,255", "255,51,102", "255,207,74"];
const STACKED = matchMedia("(max-width: 640px), (max-aspect-ratio: 4/5)"); // hub.css と同じ条件
const START = 1100; // CSS の入場演出で、ロゴが着地する頃（ミリ秒）

let W = 0, H = 0, spot = null, sparks = [], embers = [], last = 0, frame = 0, seen = true, burst = false;
const t0 = performance.now(), rand = (a, b) => a + Math.random() * (b - a);

// 2体の位置から、ぶつかる場所を決める。演出の途中のずれを拾わないよう、transform を含まない offset を使う
function measure() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = hero.clientWidth; H = hero.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr; pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  const at = (sel) => { const e = document.querySelector(sel); return { x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }; };
  const b = at(".faceoff .beast.blue"), r = at(".faceoff .beast.red"), stage = document.querySelector(".podium").getBoundingClientRect(), top = stage.top - hero.getBoundingClientRect().top;
  const stacked = STACKED.matches;
  spot = {
    from: [{ x: b.x + b.w * (stacked ? .5 : .86), y: b.y + b.h * (stacked ? .86 : .6), c: BLUE }, { x: r.x + r.w * (stacked ? .5 : .14), y: r.y + r.h * (stacked ? .86 : .6), c: RED }],
    x: W / 2, y: stacked ? top + stage.height * .3 : b.y + b.h * .5, size: Math.min(W, H) * (stacked ? .1 : .085),
  };
  embers = Array.from({ length: Math.round(Math.min(70, W / 16)) }, () => ember(rand(0, H)));
}
const ember = (y = H + 10) => { const x = rand(0, W); return { x, y, v: rand(14, 46), sway: rand(0, 6), r: rand(.8, 2.4), c: Math.random() < .3 ? GOLD : x < W / 2 ? BLUE : RED }; };
const throwSparks = (n, power) => { for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), v = rand(.25, 1) * power; sparks.push({ x: spot.now, y: spot.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * .25, life: 1, fade: rand(.9, 2), c: Math.random() < .6 ? GOLD : Math.random() < .5 ? BLUE : RED }); } };

function beam({ x, y, c }, t, strength) {
  const dx = spot.now - x, dy = spot.y - y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, N = 28;
  for (let k = 0; k < 3; k++) {
    pen.beginPath();
    for (let i = 0; i <= N; i++) {
      const p = i / N, w = Math.sin(p * Math.PI) * spot.size * .42 * (Math.sin(p * 9 - t * 7 + k * 2.1) + .5 * Math.sin(p * 21 - t * 11 + k * 4.3));
      pen.lineTo(x + dx * p + nx * w, y + dy * p + ny * w);
    }
    for (const [width, alpha, color] of [[spot.size * .34, .1, c], [spot.size * .11, .45, c], [1.6, .9, "255,255,255"]]) { pen.lineWidth = width; pen.strokeStyle = `rgba(${color},${alpha * strength})`; pen.stroke(); }
  }
}

function draw(now) {
  frame = 0;
  const age = now - t0, dt = Math.min(.05, (now - last) / 1000), t = now / 1000, strength = Math.min(1, Math.max(0, (age - START) / 500)); last = now;
  pen.clearRect(0, 0, W, H); pen.globalCompositeOperation = "lighter"; pen.lineCap = pen.lineJoin = "round";
  embers.forEach((e, i) => { e.y -= e.v * dt; if (e.y < -10) embers[i] = ember(); pen.fillStyle = `rgba(${e.c},${.75 * Math.min(1, e.y / (H * .5))})`; pen.beginPath(); pen.arc(e.x + Math.sin(t + e.sway) * 12, e.y, e.r, 0, 7); pen.fill(); });
  if (strength) {
    spot.now = spot.x + (Math.sin(t * .9) + .5 * Math.sin(t * 2.3)) * spot.size * .35; // 押し合い
    if (!burst) { burst = true; throwSparks(90, spot.size * 9); }
    for (const from of spot.from) beam(from, t, strength);
    const r = spot.size * (1 + .08 * Math.sin(t * 6)) * strength, glow = pen.createRadialGradient(spot.now, spot.y, 0, spot.now, spot.y, r * 2.6);
    for (const [at, color] of [[0, "rgba(255,255,255,1)"], [.14, "rgba(255,246,207,.9)"], [.3, `rgba(${GOLD},.36)`], [.55, `rgba(${GOLD},.1)`], [.8, `rgba(${GOLD},.02)`], [1, `rgba(${GOLD},0)`]]) glow.addColorStop(at, color);
    pen.fillStyle = glow; pen.beginPath(); pen.arc(spot.now, spot.y, r * 2.6, 0, 7); pen.fill();
    if (Math.random() < dt * 34) throwSparks(1, spot.size * 5);
  }
  sparks = sparks.filter((s) => (s.life -= s.fade * dt) > 0);
  for (const s of sparks) {
    s.vy += spot.size * 7 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
    pen.lineWidth = 2.2; pen.strokeStyle = `rgba(${s.c},${s.life})`; pen.beginPath(); pen.moveTo(s.x, s.y); pen.lineTo(s.x - s.vx * .035, s.y - s.vy * .035); pen.stroke();
  }
  run();
}
const run = () => { if (!frame && seen && !still.matches && !document.hidden) frame = requestAnimationFrame(draw); };

// カードの試合の映像は、見えている間だけ流す
const clips = new IntersectionObserver((list) => list.forEach(({ target: v, isIntersecting }) => { if (isIntersecting && !still.matches) v.play().catch(() => {}); else v.pause(); }), { threshold: .4 });
document.querySelectorAll(".card video").forEach((v) => clips.observe(v));

measure(); run();
addEventListener("resize", () => { measure(); run(); });
addEventListener("load", measure);
document.fonts?.ready.then(measure);
document.addEventListener("visibilitychange", run);
still.addEventListener("change", () => { pen.clearRect(0, 0, W, H); run(); });
new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(hero);
if (matchMedia("(hover: hover)").matches && !still.matches) hero.addEventListener("pointermove", (e) => { const s = document.documentElement.style; s.setProperty("--px", (e.clientX / innerWidth * 2 - 1).toFixed(3)); s.setProperty("--py", (e.clientY / innerHeight * 2 - 1).toFixed(3)); });
