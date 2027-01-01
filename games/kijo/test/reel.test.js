// 観戦の「撮る予定」。倒れる瞬間が、1つも抜けないこと。
import test from "node:test";
import assert from "node:assert/strict";
import { AFTER, BEFORE, Reel } from "../public/reel.js";

const man = (t, name = String(t)) => ({ t, name, x: 0, z: 0 });
// 時計を進めながら、いつ、だれを映しているかを調べる
const watch = (men, upto = 30) => {
  const reel = new Reel(), shown = [], left = [...men].sort((a, b) => a.t - b.t);
  for (let clock = 0; clock < upto; clock += 1 / 60) {
    while (left.length && left[0].t - 1.85 <= clock) { const m = left.shift(); reel.book(m, m.soft); } // 2秒前に知る
    shown.push([clock, reel.now(clock)?.men.map((m) => m.name) ?? []]);
  }
  return (name, t) => shown.find(([c]) => c >= t)[1].includes(name);
};

test("撮る予定: 離れて倒れた時も、続けて倒れた時も、同時の時も、倒れる瞬間に全員を映している", () => {
  for (const times of [[5], [5, 9], [5, 5], [5, 5.4, 5.9], [5, 6], [5, 6, 7, 8], [5, 5.8, 6.7, 7.4]]) {
    const men = times.map((t, i) => man(t, `${i}`)), on = watch(men);
    for (const m of men) for (const at of [m.t - 0.15, m.t, m.t + 0.15]) assert.ok(on(m.name, at), `${times} の ${m.name} を ${at} 秒に映していない`);
  }
  const on = watch([man(5, "a")]); assert.ok(on("a", 5 - BEFORE + 0.05) && on("a", 5 + AFTER - 0.05)); assert.ok(!on("a", 5 - BEFORE - 0.1) && !on("a", 5 + AFTER + 0.1));
});

test("撮る予定: 物が落ちる前後と重なる時は、間に倒れる人だけを外し、前と後に倒れる人は映す", () => {
  const reel = new Reel(); for (const t of [7.1, 7.8, 8.4, 9]) reel.book(man(t)); assert.equal(reel.films.length, 1); reel.spare(7.7, 8.5); // 着地は8秒
  assert.deepEqual(reel.films.map((f) => f.men.map((m) => m.t)), [[7.1, 7.8], [9]]); assert.ok(reel.films[0].to < 8 && reel.films[1].from >= 8.5);
});

test("撮る予定: 物が落ちる前後を毎コマ空けても、映す人が変わらない予定は、同じ物のまま、時刻だけが変わる。分けた予定も、2回目からは同じ物", () => {
  for (const [t, key, at] of [[7.8, "to", 7.95], [8.8, "from", 8.5]]) {
    const reel = new Reel(), view = {}; reel.book(man(t)); const [film] = reel.films; film.view = view;
    for (let i = 0; i < 3; i++) { reel.spare(7.7, 8.5); assert.equal(reel.films.length, 1); assert.equal(reel.films[0], film, `${t}秒: 作り直すと、カメラが毎コマ切り替わる`); assert.equal(film.view, view); assert.ok(Math.abs(film[key] - at) < 1e-9, `${key} ${film[key]}`); }
  }
  const reel = new Reel(); for (const t of [7.1, 7.8, 8.4, 9]) reel.book(man(t)); reel.spare(7.7, 8.5); const first = [...reel.films]; assert.equal(first.length, 2);
  for (let i = 0; i < 3; i++) { reel.spare(7.7, 8.5); assert.equal(reel.films.length, 2); first.forEach((f, k) => assert.equal(reel.films[k], f)); }
});

test("撮る予定: 当たっただけの狙い撃ちは、倒れる瞬間に譲る", () => {
  const on = watch([{ ...man(5, "hit"), soft: true }, man(5.9, "fall")]); assert.ok(on("fall", 5.75) && on("fall", 5.9));
  const alone = watch([{ ...man(5, "hit"), soft: true }]); assert.ok(alone("hit", 5));
  const reel = new Reel(); reel.book(man(5)); reel.book(man(5.5), true); assert.equal(reel.films.length, 1);
});

test("撮る予定: 1つの画面に入らない時は、1人ずつに分けて順に映す", () => {
  const reel = new Reel(); reel.book(man(5, "a")); reel.book(man(5.5, "b")); assert.equal(reel.films.length, 1);
  reel.split(); assert.deepEqual([5, 5.4].map((t) => reel.now(t).men[0].name), ["a", "b"]);
  const same = new Reel(); for (const n of ["a", "b", "c"]) same.book(man(5, n)); same.split(); assert.deepEqual(same.now(5).men.map((m) => m.name), ["a", "b", "c"], "同時の時は分けない");
});

test("撮る予定: 飛ばした場面の分は捨て、これからの分は残す", () => {
  const reel = new Reel(); reel.book(man(5)); reel.book(man(9)); reel.forget(6); assert.deepEqual(reel.films.map((f) => f.men[0].t), [9]);
  const both = new Reel(); both.book(man(5)); both.book(man(5.5)); both.forget(5.2); assert.deepEqual(both.films.map((f) => [f.men.map((m) => m.t), f.from]), [[[5.5], 5.5 - BEFORE]], "一緒に撮る予定でも、飛ばした人は外す");
});
