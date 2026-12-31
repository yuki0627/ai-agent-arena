import t from "node:test";
import a from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { TICK, simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { howItWent, lastBlow } from "../public/story.js";
import { ruleText } from "../public/rules.js";

t("画面のコードに、書き間違いで動かないファイルがない", () => {
  const dir = new URL("../public/", import.meta.url); for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) execFileSync(process.execPath, ["--check", fileURLToPath(new URL(f, dir))], { stdio: "pipe" });
});
t("結果の説明: 40戦の全機で、倒した相手・時刻が記録と合い、空の言葉が混ざらない", () => {
  for (let n = 0; n < 40; n++) {
    const crew = [0, 1, 2, 3].map((i) => practiceBot(n + i * 3)), rec = simulate(crew, n * 31 + 5), names = ["ア", "イ", "ウ", "エ"];
    names.forEach((_, me) => {
      const text = howItWent(rec, me, names, crew[me].rules.map(ruleText)).join(""), out = rec.events.find((e) => e.type === "out" && e.who === me);
      a.ok(text && !/undefined|null|NaN/.test(text), text); const blow = lastBlow(rec, me); a.equal(blow?.who === me, !!out); if (!out && blow) a.equal(blow.t, rec.ticks); // 見せ直す場面
      if (out) { a.ok(text.startsWith(`${(out.t / TICK).toFixed(1)}秒`)); if (out.by !== null) a.ok(text.includes(`${names[out.by]}の`)); }
      else a.ok(/^最後|^ほかの|^時間切れ/.test(text), text);
    });
  }
});
t("結果の説明: 円の外で倒れた時と、時間切れ", () => {
  const rec = { ticks: 1800, bots: [{ alive: false }, { alive: true }, { alive: true }, { alive: false }], events: [{ type: "out", who: 0, by: null, kind: null, row: 0, t: 200 }] };
  a.deepEqual(howItWent(rec, 0, ["ア", "イ", "ウ", "エ"], ["隠れる"]), ["10.0秒、円の外にいる間にHPがなくなりました。", "倒れた時に動いていたのは、1行目「隠れる」です。"]); a.match(howItWent(rec, 1, ["ア", "イ", "ウ", "エ"], [])[0], /^時間切れ/);
});
t("結果の説明: 勝った時は、撃破した相手・多かった攻撃・長く使った行を言う。サーバーの記録（使った時間が入っていない）でも同じ", () => {
  const names = ["ア", "イ", "ウ", "エ"], out = (who, by, kind, t) => ({ type: "out", who, by, kind, row: -1, t }), hit = (kind, dmg) => ({ type: "hit", by: 0, to: 1, kind, dmg, t: 100 });
  const rec = { ticks: 700, bots: [{ alive: true, damage: 6000 }, {}, {}, {}], ranking: [{ who: 0 }], events: [hit("melee", 45), hit("gun", 15), out(3, 0, "melee", 500), out(2, 1, "gun", 600), out(1, 0, "gun", 700)] }; // サーバーの記録の形
  a.deepEqual(howItWent(rec, 0, names, ["敵を撃つ", "格闘する"], [25, 25, 50]), ["最後はイを射撃で倒しました。", "ほかにエを撃破し、与えたダメージは合計60、一番多いのは格闘の約45でした。", "一番長く使ったのは、2行目「格闘する」です（全体の50%）。"]);
  a.equal(howItWent({ ...rec, used: [[60, 20, 20]] }, 0, names, ["敵を撃つ", "格闘する"])[2], "一番長かったのは、書いた行がどれも使えない時の標準の動きです（全体の60%）。"); // 練習の記録は、使った時間を持っている
  const time = { ...rec, ticks: 1800, bots: [{ alive: true, damage: 1500 }, { alive: true }, {}, {}], events: [hit("gun", 15)] };
  a.deepEqual(howItWent(time, 0, names, [], [0, 0]), ["時間切れまで生き残りました。順位は、撃破した数、残りHP、与えたダメージの順で決まります。","与えたダメージは合計15、すべて射撃でした。"]);
  for (let n = 0; n < 40; n++) {
    const crew = [0, 1, 2, 3].map((i) => practiceBot(n + i * 3)), full = simulate(crew, n * 31 + 5), { used, shade, dealt, ...sent } = full, me = full.ranking[0].who;
    const text = howItWent(sent, me, names, crew[me].rules.map(ruleText), used[me]);
    const hits = full.events.filter((e) => e.type === "hit" && e.by === me);
    a.ok(Math.abs(hits.reduce((s, e) => s + e.dmg, 0) - full.bots[me].damage / 100) <= hits.length * 0.05 + 0.01, "1発ごとの値の合計が、合計の値と合う");
    a.ok(text.length >= 2 && text.length <= 3 &&!/undefined|null|NaN/.test(text.join("")), text.join(""));
  }
});
t("結果の説明: 前に1機倒していても、決着の瞬間に倒したのでなければ、決め手とは言わない。武器は、撃破を決めた攻撃を言う", () => {
  const names = ["ア", "イ", "ウ", "エ"], bots = [{ alive: true }, {}, {}, {}], out = (who, by, kind, t) => ({ type: "out", who, by, kind, row: -1, t });
  a.deepEqual(howItWent({ ticks: 700, bots, events: [out(3, 0, "melee", 500), out(1, 2, "gun", 700), out(2, 1, "gun", 700)] }, 0, names, []), ["ほかの3機が倒れ、最後まで残りました。", "自分でエを撃破しました。"]);
  const rec = { ticks: 626, bots, events: [{ type: "hit", by: 0, to: 1, kind: "missile", t: 626 }, { type: "hit", by: 0, to: 1, kind: "gun", t: 626 }, out(1, 0, "missile", 626)] };
  a.match(howItWent(rec, 0, names, [])[0], /イをミサイルで/); a.match(howItWent(rec, 1, names, [])[0], /アのミサイルで/);
});
