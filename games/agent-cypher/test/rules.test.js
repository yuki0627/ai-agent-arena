import t from "node:test";
import a from "node:assert/strict";
import { ACTIONS, CONDITIONS, MAX_RULES, MAX_TEXT, cleanRules, ruleText, wordRules } from "../public/rules.js";
import { STANDARD_LOADOUT, TYPES } from "../public/presets.js";
import { ACT } from "../public/engine.js";

const brief = (list) => list.map((r) => `${r.when.map((c) => c.kind + (c.value ?? "")).join("+")}>${r.do}${r.move ? `/${r.move}` : ""}${r.target ? `@${r.target}` : ""}`);
const same = (text, want) => a.deepEqual(brief(wordRules(text)), want, text);

t("言葉の一致: よくある書き方", () => {
  same("円の外なら戻る。敵が近ければ殴る。遠ければ撃つ。", ["outside_zone>return_zone", "enemy_close>melee", "enemy_far>shoot"]);
  same("円の外なら最優先で戻る。敵が近いときは横にダッシュする。電力が足りなければ格闘する。それ以外は敵を探す。", ["outside_zone>return_zone", "enemy_close>dash_side", "energy_below30+enemy_close>melee", "always>search"]);
  same("敵が近ければ殴る、遠ければミサイル、いなければ中央へ", ["enemy_close>melee", "enemy_far>missile", "always>go_center"]);
  same("HPが30以下で回復があれば取りに行く！\n敵のHPが50以下なら突撃", ["hp_below30+item_ready>get_item", "enemy_hp_below50>dash_in"]);
  same("とにかく逃げ回る", ["always>retreat"]);
});
t("言葉の一致: 6つの型の見本は、人が決めた変換と同じになる", () => {
  for (const [id, x] of Object.entries(TYPES)) a.deepEqual(brief(wordRules(x.text)), brief(x.rules), id);
});
t("見本の作戦は300字以内で、すべての行が検査を通る", () => {
  for (const x of [...Object.values(TYPES), STANDARD_LOADOUT]) { a.ok([...x.text].length <= MAX_TEXT); a.deepEqual(cleanRules(x.rules), x.rules); }
});
t("行動を読み取れない文は、空になる", () => { for (const x of ["", "こんにちは", "。。。", null]) a.deepEqual(wordRules(x), []); });
t("検査: 知らない行動・条件の行は捨て、値は範囲に収め、余計な項目は残さない", () => {
  const got = cleanRules([
    { when: [{ kind: "hp_below", value: 999 }], do: "shoot", move: "away", target: "weak", evil: 1 }, { when: [{ kind: "always" }], do: "delete_all" }, { when: [{ kind: "god_mode" }], do: "shoot" },
    { when: [{ kind: "enemy_close", value: 5 }], do: "wait", move: "away", target: "weak" }, { do: "shoot" }, null, "x", { when: [], do: "search" }, { when: [{ kind: "constructor" }], do: "toString" }]);
  a.deepEqual(got, [{ when: [{ kind: "hp_below", value: 100 }], do: "shoot", move: "away", target: "weak" }, { when: [{ kind: "enemy_close" }], do: "wait" }, { when: [{ kind: "always" }], do: "search" }]);
  for (const x of [null, {}, "a", 3]) a.deepEqual(cleanRules(x), []);
  a.equal(cleanRules(Array(50).fill({ when: [], do: "wait" })).length, MAX_RULES);
});
t("戦闘の計算は、作戦に使える行動をすべて知っている。文にもできる", () => {
  a.deepEqual([...ACT].sort(), Object.keys(ACTIONS).sort());
  for (const kind of Object.keys(CONDITIONS)) a.match(ruleText(cleanRules([{ when: [{ kind }], do: "shoot" }])[0]), /^[^→]+ → 撃つ$/);
});
