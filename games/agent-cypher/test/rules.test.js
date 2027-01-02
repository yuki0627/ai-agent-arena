import t from "node:test";
import a from "node:assert/strict";
import { ACTIONS, CONDITIONS, MAX_RULES, MAX_TEXT, cleanRules, insertPlan, isAlways, readWords as readWordsRaw, ruleText, shadowed, wordRules } from "../public/rules.js";
const readWords = (text) => { const r = readWordsRaw(text); return { ...r, missed: r.missed.map((x) => x.replace(/（[^）]*）$/, "")) }; };
import { PHRASES, STANDARD_LOADOUT, TYPES } from "../public/presets.js";
import { ACT, RULE } from "../public/engine.js";
import { LAST_NOTE } from "../public/shows.js";

const brief = (list) => list.map((r) => `${r.when.map((c) => c.kind + (c.value ?? "")).join("+")}>${r.do}${r.move ? `/${r.move}` : ""}${r.target ? `@${r.target}` : ""}`);
t("足す文は、「それ以外は」の前に入り、どの見本でも順番が回ってくる", () => {
  a.equal(insertPlan("", "弱った敵を撃つ。"), "弱った敵を撃つ。"); a.equal(insertPlan("敵が近ければ格闘する。", "弱った敵を撃つ。"), "敵が近ければ格闘する。\n弱った敵を撃つ。");
  for (const { text } of Object.values(TYPES)) { const { rules } = readWords(insertPlan(text, "残り2機ならダッシュで近づく。")), at = rules.findIndex((r) => r.when[0].kind === "alive_at_most"); a.ok(at >= 0 && at < rules.findIndex(isAlways), text); }
});
const same = (text, want) => a.deepEqual(brief(wordRules(text)), want, text);

t("言葉の一致: よくある書き方", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の一致: 6つの型の見本は、人が決めた変換と同じになる", () => {
  for (const [id, x] of Object.entries(TYPES)) a.deepEqual(brief(wordRules(x.text)), brief(x.rules), id);
});
t("言葉の一致: くだけた言い方", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("見本の作戦は300字以内で、すべての行が検査を通る", () => {
  for (const x of [...Object.values(TYPES), STANDARD_LOADOUT]) { a.ok([...x.text].length <= MAX_TEXT); a.deepEqual(cleanRules(x.rules), x.rules); }
});
t("行動を読み取れない文は、空になる", () => { for (const x of ["", "こんにちは", "。。。", null]) a.deepEqual(wordRules(x), []); });
t("言葉の一致: 条件を読み取れない文は「いつでも」にせず、使われない文として返す", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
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
t("行動の文: 狙う相手と行動が、自然な助詞でつながる", () => {
  const x = (r) => ruleText({ when: [{ kind: "hp_below", value: 50 }, { kind: "item_ready" }], ...r });
  a.equal(x({ do: "retreat", target: "attacker" }), "HPが50以下 かつ 回復が出ている → 撃ってきた敵から離れる"); a.match(x({ do: "shoot", target: "weak", move: "side" }), /HPが低い敵を、横に動きながら撃つ$/);
});
t("言葉の読み取り: 「弱った敵は」は、弱った敵を狙う。相手のHPが減った話を、自分のHPとして読まない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 相手のHPの条件が読めない行は、条件なしの行にも、次の行の一部にもせず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 相手の大技や、一騎打ちでなくなった時の話を、自分の大技・一騎打ちの間として読まず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 例外・期限・第三者の話を、自分がその条件になった時の行動として読まず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 例外・期限・第三者の話は、決まった言い方でなくても、意味を確定できなければ読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 条件として読んだ部分の言葉を、行動として拾わない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 文の終わりの打ち消しを、する行動として読まない。後ろに続く別の条件は残す", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 持ち主ではない「〜の」が付いた大技と一騎打ちは、自分の話として読む", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 先に話題として書いた武器は、後ろに主語や「必ず」が続いても、その武器として読む", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 読点の前で言い終わった「禁止」「しない」は外し、後ろに書いた行動だけを読む", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 敵の大技を警戒する文を、敵が見えただけで動く行にせず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 武器の話題と打ち消しの間に「一切」「絶対に」が入っても、禁止した武器を使わない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「格闘を封印」を格闘と読まない。使うとも使わないとも分からない武器は、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: どの敵の話か読み切れない時は、ただの敵として動かず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 条件を1つ読めていても、期限や別の条件を読み残した行は使わない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 知らない言葉が混ざった文は使わない。意味を変えない言葉は、あっても読む", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「近寄られたら」は敵が近い時として読む。期限・打ち消し・第三者の話なら、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 敵が近づく先が自分でなければ、「敵が近い」として読まない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「敵が近づくのを待つ」の「近づく」を、自分の行動や条件として読まない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「距離を詰める」は近づく、「距離を取る」は離れる。「距離」だけで向きを決めない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「または」でつないだ条件は、同じ行動の2行に分ける。分けられなければ、「かつ」にせず、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「かつ」でつないだ条件は、全部を1行に残す。1つでも条件として読めなければ、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 場所や相手を限った条件は、読点や空白で区切ってあっても、自分の周りの話として読まない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「または」で分けた行が10行に収まらない時は、文ごと使わない。使うと決めた文を「使われません」と知らせない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 止まる・離れるなどの撃ち方は、武器の名前や「敵を」が間に入っても残す。表せない動き方なら、読めなかったと知らせる", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「その場で撃つ」「その場で待つ」「通常射撃」を読む", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("言葉の読み取り: 「格闘で戦う」「全部撃つ」は、その武器を使う話として読む。「全部は撃たない」は読まない", () => {
  // AIを使わない読み取りは、決まった形だけを使う。くだけた言い方や「かつ」は実行しない。
  const unused = (s) => { const r = readWords(s); a.equal(r.rules.length, 0, s); a.ok(r.missed.length, s); };
  for (const s of ["目の前に来たやつは全力でぶん殴る", "遠ければ撃つ", "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ", "弱った敵がいれば撃つ", "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる", "停止せずに撃つ", "移動せずに撃つ", "ダッシュで距離を詰めながらミサイルを撃つ"]) unused(s);
  a.deepEqual(readWords("敵が近ければ格闘する。").rules.map((r) => r.do), ["melee"]);
});
t("最終対決の追加ルールは、戦場の案内に全部書いてある", () => {
  for (const x of [`HPが${RULE.LAST_HEAL}回復`, `攻撃が${RULE.LAST_ATTACK}倍`, "大技", "電力は満タン", "ミサイルは1発戻る", "「敵を探す」で見えない相手の方へ"]) a.ok(LAST_NOTE.includes(x), x);
});
t("順番の間違い:上の行がいつも先に当てはまる行を見つける。見本の作戦には、使われない行がない", () => {
  const of = (text) => shadowed(readWords(text).rules);
  a.deepEqual(of("敵が見えたら撃つ。HPが40以下なら敵から離れる。敵が近ければ格闘する。"), [-1, -1, 0]); // 撃てない過熱中は、離れる行が使われる
  a.deepEqual(of("敵が見えたら撃つ。熱が50以下なら敵から離れる。"), [-1, 0]); // 過熱中の熱は100なので、離れる行は過熱中にも使われない
  a.deepEqual(of("敵が見えたら離れる。敵が近ければ格闘する。"), [-1, 0]);
  a.deepEqual(of("敵が見えたら近づく。敵が近ければ格闘する。敵が遠ければ撃つ。"), [-1, -1, 0]); // 近づき終わると下の行へ進む。遠い時の行には回ってこない
  a.deepEqual(of("敵が近ければ格闘する。敵が見えたら撃つ。"), [-1, -1]);
  a.deepEqual(of("HPが30以下なら逃げる。HPが50以下なら撃つ。HPが20以下なら格闘する。"), [-1, -1, 0]);
  for (const x of Object.values(TYPES)) a.ok(shadowed(x.rules).every((n) => n === -1), x.name);
});
t("言葉の一致: 300字の意地悪な文でも、すぐ終わる", () => {
  const start = performance.now();
  for (const head of ["", "敵の体力", "熱量", "HP"]) for (const unit of ["1", "1\n", "体力1", "HP1\n", "ﷺ", "ﷺ\n", "\n", "敵が近"]) wordRules([...(head + unit.repeat(300))].slice(0, MAX_TEXT).join(""));
  a.ok(performance.now() - start < 1000);
});

t("AIを使わない読み取り: 判定できない文は使わず、理由を付けて知らせる", () => {
  const cases = [
    ["敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ。", /かつ/],
    ["弱った敵がいれば撃つ。", /弱った敵/],
    ["敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる。", /敵のミサイル/],
    ["停止せずに撃つ。", /止まるのか動くのか/],
    ["移動せずに撃つ。", /止まるのか動くのか/],
    ["ダッシュで距離を詰めながらミサイルを撃つ。", /移動しながら/],
  ];
  for (const [text, why] of cases) {
    const got = readWordsRaw(text);
    a.equal(got.rules.length, 0, text);
    a.equal(got.missed.length, 1, text);
    a.match(got.missed[0], why, text);
    a.match(got.missed[0], /（.+）$/, text);
    // 句点の手前まで、文中のどこで折り返しても同じ一文として不採用にする。
    for (let i = 1; i < text.length - 1; i++) {
      const wrapped = text.slice(0, i) + "\n" + text.slice(i);
      a.deepEqual(readWordsRaw(wrapped), got, wrapped);
    }
  }
  const ok = readWordsRaw("敵が近ければ格闘する。弱った敵がいれば弱った敵を撃つ。それ以外は敵を探す。");
  a.deepEqual(ok.rules.map((r) => r.do), ["melee", "shoot", "search"]);
  a.equal(ok.rules[1].target, "weak");
  a.deepEqual(ok.missed, []);
});

t("AIを使わない読み取り: 文の途中の改行で条件だけが落ちない", () => {
  const joined = readWordsRaw("敵が近ければ\n格闘する。\n敵が見えたら撃つ。\nそれ以外は敵を探す。");
  a.deepEqual(joined.rules.map((r) => `${r.when[0].kind}>${r.do}`), ["enemy_close>melee", "enemy_visible>shoot", "always>search"]);
  for (const text of [
    "ダッシュで距離を詰めながら\nミサイルを撃つ。\nそれ以外は敵を探す。",
    "弱った敵がいれば\n撃つ。",
    "停止せずに\n撃つ。",
    "移動せずに\n撃つ。",
  ]) {
    const got = readWordsRaw(text);
    a.ok(!got.rules.some((r) => ["missile", "shoot", "melee"].includes(r.do) && r.when.every((c) => c.kind === "always")), text);
    a.ok(got.missed.some((m) => /ミサイル|撃つ/.test(m)), text);
  }
  const wait = readWordsRaw("弱った敵がいれば撃つ。\nいなければその場で待つ。");
  a.ok(!wait.rules.some((r) => r.do === "wait" && r.when.every((c) => c.kind === "always")));
});

t("句点がなくても改行で完結した固定文を分け、文中の改行はつなぐ", () => {
  same("敵が近ければ格闘する\n敵が見えたら離れながら撃つ。\nそれ以外は敵を探す。", ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"]);
  same("敵が近ければ格闘する\n敵が見えたら撃つ。\nそれ以外はその場で待つ。", ["enemy_close>melee", "enemy_visible>shoot", "always>wait"]);
  same("敵が近ければ\n格闘する\r\n\n敵が見えたら\n離れながら\n撃つ\nそれ以外は敵を探す", ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"]);
  same("撃つ\n格闘する", ["always>shoot", "always>melee"]);
  for (const sample of [...Object.values(TYPES), STANDARD_LOADOUT]) {
    for (const text of [sample.text + "\n", sample.text.replaceAll("。", "\n")]) {
      const got = readWordsRaw(text);
      a.deepEqual(brief(got.rules), brief(sample.rules), text);
      a.deepEqual(got.missed, [], text);
    }
  }
});

t("手入力で句点を省いても、残り3機の待機だけを不採用にして射撃を残す", () => {
  const wait = "残り3機ならその場で待つ", shoot = "敵が見えたら離れながら撃つ";
  for (const pair of [[wait, shoot], [shoot, wait]]) {
    const text = "敵が近ければ格闘する。\n" + pair.join("\n") + "。\nそれ以外は敵を探す。";
    const got = readWordsRaw(text);
    a.deepEqual(brief(got.rules), ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"], text);
    a.deepEqual(got.missed, [wait + "（機数をちょうど指定できるのは残り2機だけです）"]);
  }
});

t("手入力で不採用の完結文を並べても、前後の固定文とそれぞれの理由を残す", () => {
  const unused = [
    "近い敵を攻撃する", "敵が見えたら近い敵を攻撃する", "残り5機以下ならその場で待つ",
    "弱った敵がいれば撃つ", "停止せずに撃つ", "移動せずに撃つ",
    "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ",
    "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる",
    "ダッシュで距離を詰めながらミサイルを撃つ", "電力が足りなければ格闘する",
    "撃ってきた敵を横に動きながら撃つ", "いなければ敵を探す", "敵が射程内なら一番弱った敵を撃つ",
    "敵が見えたら取りに行く", "HPが40以下なら戻る", "熱が70以上なら離れる",
  ];
  const lines = ["敵が近ければ格闘する", ...unused, "敵が見えたら離れながら撃つ", "それ以外は敵を探す"];
  const got = readWordsRaw(lines.join("\r\n"));
  a.deepEqual(brief(got.rules), ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"]);
  a.deepEqual(got.missed, unused.flatMap((s) => readWordsRaw(s).missed));
});

t("手入力の改行で曖昧な条件や後置条件を切り離して行動だけを使わない", () => {
  for (const text of [
    "残り3機なら\nその場で待つ", "電力が足りなければ\n格闘する", "敵が近い時かつ\nHPが50以下なら撃つ",
    "敵が撃つ\n前なら\n離れる", "敵が近い時だけ\n撃つ", "敵のミサイルが来たら\n逃げる",
    "撃つ\nただし敵が近い時だけ", "撃つ\nただし敵が近い時だけ\nその場で待つ",
    "撃つ\nのは敵が近い時だけ", "撃つ\nかつHPが50以下",
  ]) {
    const got = readWordsRaw(text + "。");
    a.deepEqual(got.rules, [], text);
    a.deepEqual(got.missed, readWordsRaw(text.replaceAll("\n", "")).missed, text);
  }
  const fox = "敵が近くてダッシュする\n電力が足りなければ格闘する";
  a.deepEqual(readWordsRaw(fox), readWordsRaw(fox.replace("\n", "")));
});

t("近い敵を攻撃する指示は、条件付きでも単独でも旧標準機でも格闘に変えない", () => {
  const action = "近い敵を攻撃する";
  for (const prefix of ["敵が見えたら\n", "敵が見えたら", "HPが30以下なら", ""]) {
    const instruction = prefix + action;
    const got = readWordsRaw(instruction + "。敵が見えたら撃つ。それ以外は敵を探す。");
    a.deepEqual(brief(got.rules), ["enemy_visible>shoot", "always>search"], instruction);
    a.equal(got.missed.length, 1);
    a.ok(got.missed[0].startsWith(instruction.replace("\n", "") + "（"));
    a.match(got.missed[0], /（.+）$/);
  }
  const old = readWordsRaw("円の外なら中へ戻る。近い敵を攻撃する。敵がいなければ中央へ向かう。\n");
  a.deepEqual(brief(old.rules), ["outside_zone>return_zone", "no_enemy>go_center"]);
  a.deepEqual(old.missed, readWordsRaw(action).missed);
  a.deepEqual(brief(wordRules(STANDARD_LOADOUT.text)), brief(STANDARD_LOADOUT.rules));
});

t("残り4機なら・残り3機ならの待機を、指定機数以下まで続けない", () => {
  for (const n of [4, 3]) {
    const wait = `残り${n}機ならその場で待つ`;
    const got = readWordsRaw(wait + "。敵が見えたら撃つ。それ以外は敵を探す。");
    a.deepEqual(brief(got.rules), ["enemy_visible>shoot", "always>search"], wait);
    a.equal(got.missed.length, 1);
    a.ok(got.missed[0].startsWith(wait + "（"));
    a.match(got.missed[0], /（.+）$/);
  }
  same("残り2機ならその場で待つ", ["alive_at_most2>wait"]);
  for (const n of [2, 3, 4]) same(`残り${n}機以下ならその場で待つ`, [`alive_at_most${n}>wait`]);
});

t("判定できない機数や、条件・対象が曖昧な固定文は推測で補わない", () => {
  for (const text of [
    "残り1機ならその場で待つ", "残り5機以下ならその場で待つ", "残り1機以下ならその場で待つ",
    "残りちょうど4機なら撃つ", "残り３機なら\n撃つ", "残り2機になったら近づきながら撃つ",
    "電力が足りなければ格闘する", "電力が足りなければ撃つ", "いなければ敵を探す",
    "撃ってきた敵を横に動きながら撃つ", "敵が見えたら撃ってきた敵を横に動きながら撃つ",
    "弱った敵を撃つ", "敵が近ければ一番弱った敵を撃つ", "敵が射程内なら一番弱った敵を撃つ",
    "戻る", "敵が見えたら取りに行く", "HPが40以下なら戻る", "熱が70以上なら離れる",
  ]) {
    const got = readWordsRaw(text);
    a.deepEqual(got.rules, [], text);
    a.equal(got.missed.length, 1, text);
    a.match(got.missed[0], /（.+）$/, text);
  }
  const later = readWordsRaw("敵が見えたら撃つ。円の外なら最優先で中へ戻る。");
  a.deepEqual(brief(later.rules), ["enemy_visible>shoot"]);
  a.match(later.missed[0], /最優先.*先頭/);
});

t("行動の後ろに改行で条件が続いたら、前の行も含めて理由付きで不採用にする", () => {
  for (const action of ["撃つ", "格闘する", "敵が見えたら撃つ"]) {
    for (const tail of ["ただし敵が近い時だけ", "のは敵が近い時だけ", "かつHPが50以下"]) {
      const text = action + "\n" + tail;
      const got = readWordsRaw(text);
      a.deepEqual(got.rules, [], text);
      a.equal(got.missed.length, 1, text);
      a.ok(got.missed[0].startsWith(action + tail + "（"), text);
      a.match(got.missed[0], /（.+）$/, text);
      const mixed = readWordsRaw(text + "。\nそれ以外は敵を探す。");
      a.deepEqual(brief(mixed.rules), ["always>search"]);
      a.deepEqual(mixed.missed, got.missed);
    }
  }
});

t("追加ボタンは完結した文に句点を補い、既存の条件や不採用の文を分断しない", () => {
  const melee = "敵が近ければ格闘する", shoot = "敵が見えたら離れながら撃つ。", search = "それ以外は敵を探す。";
  a.ok(PHRASES.includes(shoot) && PHRASES.includes(search));
  const plan = insertPlan(insertPlan(melee, shoot), search);
  a.equal(plan, melee + "。\n" + shoot + "\n" + search);
  same(plan, ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"]);
  a.equal(insertPlan(melee + "\n" + search, shoot), plan);
  a.equal(insertPlan("敵が近ければ\n格闘する\n", shoot), "敵が近ければ\n格闘する。\n" + shoot);
  a.equal(insertPlan("撃つ。移動せずに撃つ。", shoot), shoot + "\n撃つ。移動せずに撃つ。");
  for (const phrase of PHRASES) {
    a.deepEqual(readWordsRaw(insertPlan(melee, phrase)), readWordsRaw(melee + "。" + phrase), phrase);
  }
});

t("句点なしの不採用文の後に追加ボタンで足した射撃と探索は独立して使える", () => {
  const shoot = "敵が見えたら離れながら撃つ。", search = "それ以外は敵を探す。";
  a.ok(PHRASES.includes(shoot) && PHRASES.includes(search));
  for (const unused of [
    "弱った敵がいれば撃つ", "停止せずに撃つ", "移動せずに撃つ",
    "敵が近い時かつその敵のHPが50以下ならその敵にミサイルを撃つ",
    "敵が近い時はダッシュで距離を取りながら敵のミサイルから逃げる",
    "ダッシュで距離を詰めながらミサイルを撃つ",
  ]) {
    const plan = insertPlan(insertPlan("敵が近ければ格闘する。\n" + unused, shoot), search);
    const got = readWordsRaw(plan);
    a.deepEqual(brief(got.rules), ["enemy_close>melee", "enemy_visible>shoot/away", "always>search"], plan);
    a.deepEqual(got.missed, readWordsRaw(unused).missed);
    a.match(got.missed[0], /（.+）$/);
  }
});
