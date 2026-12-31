import t from "node:test";
import a from "node:assert/strict";
import { TICK, simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { howItWent } from "../public/story.js";
import { ruleText } from "../public/rules.js";

t("結果の説明: 40戦の全機で、倒した相手・時刻が記録と合い、空の言葉が混ざらない", () => {
  for (let n = 0; n < 40; n++) {
    const crew = [0, 1, 2, 3].map((i) => practiceBot(n + i * 3)), rec = simulate(crew, n * 31 + 5), names = ["ア", "イ", "ウ", "エ"];
    names.forEach((_, me) => {
      const text = howItWent(rec, me, names, crew[me].rules.map(ruleText)).join(""), out = rec.events.find((e) => e.type === "out" && e.who === me);
      a.ok(text && !/undefined|null|NaN/.test(text), text);
      if (out) { a.ok(text.startsWith(`${(out.t / TICK).toFixed(1)}秒`)); if (out.by !== null) a.ok(text.includes(`${names[out.by]}の`)); }
      else a.ok(/^最後|^ほかの|^時間切れ/.test(text), text);
    });
  }
});
t("結果の説明: 円の外で倒れた時と、時間切れ", () => {
  const rec = { frames: [], bots: [{ alive: false }, { alive: true }, { alive: true }, { alive: false }], events: [{ type: "out", who: 0, by: null, t: 200 }] };
  a.deepEqual(howItWent(rec, 0, ["ア", "イ", "ウ", "エ"], []), ["10.0秒、円の外にいる間にHPがなくなりました。"]); a.match(howItWent(rec, 1, ["ア", "イ", "ウ", "エ"], [])[0], /^時間切れ/);
});
