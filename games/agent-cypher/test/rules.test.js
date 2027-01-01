import t from "node:test";
import a from "node:assert/strict";
import { ACTIONS, CONDITIONS, MAX_RULES, MAX_TEXT, cleanRules, insertPlan, isAlways, readWords, ruleText, shadowed, wordRules } from "../public/rules.js";
import { STANDARD_LOADOUT, TYPES } from "../public/presets.js";
import { ACT, RULE } from "../public/engine.js";
import { LAST_NOTE } from "../public/shows.js";

const brief = (list) => list.map((r) => `${r.when.map((c) => c.kind + (c.value ?? "")).join("+")}>${r.do}${r.move ? `/${r.move}` : ""}${r.target ? `@${r.target}` : ""}`);
t("足す文は、「それ以外は」の前に入り、どの見本でも順番が回ってくる", () => {
  a.equal(insertPlan("", "弱った敵を撃つ。"), "弱った敵を撃つ。"); a.equal(insertPlan("敵が近ければ格闘する。", "弱った敵を撃つ。"), "敵が近ければ格闘する。\n弱った敵を撃つ。");
  for (const { text } of Object.values(TYPES)) { const { rules } = readWords(insertPlan(text, "残り2機ならダッシュで近づく。")), at = rules.findIndex((r) => r.when[0].kind === "alive_at_most"); a.ok(at >= 0 && at < rules.findIndex(isAlways), text); }
});
const same = (text, want) => a.deepEqual(brief(wordRules(text)), want, text);

t("言葉の一致: よくある書き方", () => {
  same("円の外なら戻る。敵が近ければ殴る。遠ければ撃つ。", ["outside_zone>return_zone", "enemy_close>melee", "enemy_far>shoot"]);
  same("円の外なら最優先で戻る。敵が近いときは横にダッシュする。電力が足りなければ格闘する。それ以外は敵を探す。", ["outside_zone>return_zone", "enemy_close>dash_side", "dash_short+enemy_close>melee", "always>search"]);
  same("敵が近ければ殴る、遠ければミサイル、いなければ中央へ", ["enemy_close>melee", "enemy_far>missile", "always>go_center"]);
  same("HPが30以下で回復があれば取りに行く！\n敵のHPが50以下なら突撃", ["hp_below30+item_ready>get_item", "enemy_hp_below50>dash_in"]);
  same("とにかく逃げ回る", ["always>retreat"]);
  same("30秒以降は中央に向かう。30秒までは隠れる。1対1なら殴る。", ["time_after30>go_center", "time_before30>hide", "alive_at_most2>melee"]); // 数字で始まる条件を、行の番号と間違えない
  same("1. 円の外なら戻る\n2) 敵が近ければ殴る\n③遠ければ撃つ", ["outside_zone>return_zone", "enemy_close>melee", "enemy_far>shoot"]);
  same("1近ければ殴る。2遠ければ撃つ。3 敵を探す", ["enemy_close>melee", "enemy_far>shoot", "always>search"]);
  same("敵が射程内なら止まって\n撃つ\nダッシュで\n離れる", ["in_range>shoot/stop", "always>dash_away"]);
  same("電力が足りなければ殴る。電力が50%以下なら逃げる。", ["dash_short>melee", "energy_below50>retreat"]);
  same("敵がいなければ中央へ\n敵が近ければ格闘する", ["no_enemy>go_center", "enemy_close>melee"]);
  a.equal(wordRules("敵がいなければ中央へ\n敵がいる間は撃つ").length, 2);
  same("敵が射程内なら止まって\n敵が倒れるまで撃つ", ["in_range>shoot/stop"]);
  for (const x of ["中くらいの距離", "中距離", "ほどほどの距離"]) same(`敵が${x}ならミサイルを撃つ`, ["in_range>missile"]);
  same("敵が中距離にいる時は撃つ", ["in_range>shoot"]);
  same("敵が中距離に入った時のみミサイルを撃つ", ["in_range>missile"]);
  // 打ち消しや比べる言い方は、逆に読んだり、条件を落として「いつでも」にしたりせず、読めなかったと知らせる
  for (const d of ["中距離", "射程内"]) for (const x of ["でないなら", "以外なら", "の時以外は", "より遠い時は", "より近ければ", "でなくなったら", "にいないなら", "にいなければ"]) a.deepEqual(readWords(`敵が${d}${x}近づく`), { rules: [], missed: [`敵が${d}${x}近づく`] });
  for (const x of ["敵が近い時以外は撃つ", "敵が近くなくなったら撃つ", "電力が30以下の時以外はダッシュする"]) a.deepEqual(readWords(x).rules, []);
  same("敵が見えなくなったら探す。敵がいなくなったら中央へ向かう", ["no_enemy>search", "no_enemy>go_center"]);
  same("電力が80%以上なら横へダッシュ。電力が足りなければ殴る。HPが1000以下なら逃げる", ["energy_above80>dash_side", "dash_short>melee", "hp_below100>retreat"]);
  same("円の外なら\n戻る\n敵が見えたら撃つ", ["outside_zone>return_zone", "enemy_visible>shoot"]); // 文の途中の改行
});
t("言葉の一致: 6つの型の見本は、人が決めた変換と同じになる", () => {
  for (const [id, x] of Object.entries(TYPES)) a.deepEqual(brief(wordRules(x.text)), brief(x.rules), id);
});
t("言葉の一致: くだけた言い方", () => {
  for (const [s, ...want] of [
    ["目の前に来たやつは全力でぶん殴る", "enemy_close>melee"], ["円から出たらすぐ戻る", "outside_zone>return_zone"], ["エリアから出たら急いで戻る", "outside_zone>return_zone"], ["外に出ちゃったら中に戻る", "outside_zone>return_zone"],
    ["端っこに来たら中に戻る", "near_edge>return_zone"], ["近くに来たやつは殴る", "enemy_close>melee"], ["そばに寄ってきたらぶっ飛ばす", "enemy_close>melee"], ["寄ってきた奴はボコる", "enemy_close>melee"],
    ["敵が来たら殴る", "enemy_close>melee"], ["近寄られたらダッシュで逃げる", "enemy_close>dash_away"], ["離れてるやつは撃つ", "enemy_far>shoot"], ["遠くにいるうちはミサイルぶっぱなす", "enemy_far>missile"],
    ["誰もいなかったら真ん中に行く", "no_enemy>go_center"], ["相手が弱ってたら一気に突っ込む", "enemy_hp_below40>dash_in"], ["残り2人になったらガンガン攻める", "alive_at_most2>shoot"], ["体力が少ないやつから狙う", "always>shoot@weak"],
    ["電池なくなったら撃つ", "dash_short>shoot"], ["敵が撃ってきたら隠れる", "under_fire>hide"], ["敵に攻められたら逃げる", "under_fire>retreat"], ["体力やばくなったら隠れる", "hp_below35>hide"], ["HPが半分切ったら逃げる", "hp_below50>retreat"],
    ["近いやつは殴る", "enemy_close>melee"], ["近くまで来たやつは殴る", "enemy_close>melee"], ["攻めてきたら隠れる", "under_fire>hide"],
    ["逃げなくちゃダメ", "always>retreat"], ["隠れなくてはだめ", "always>hide"], ["一番近いやつは撃つ", "always>shoot"], // 「しないとだめ」は、打ち消しではない
    ["逃げるやつは追う", "always>approach"], ["逃げる敵を追え", "always>approach"], ["円がせまくなってきたら中央へ", "zone_shrinks>go_center"], ["近い敵は殴る、遠い敵は撃つ", "enemy_close>melee", "enemy_far>shoot"], ["HPが半分以上減ったら逃げる", "hp_below50>retreat"], ["HPが半分以上削られたら隠れる", "hp_below50>hide"], ["体力が半分以上なくなった時に逃げる", "hp_below50>retreat"], ["HPが30以上減ったら逃げる", "hp_below70>retreat"], ["HPが半分以上残っていたら撃つ", "hp_above50>shoot"],
    ["敵が見えなければ中央へ、離れた敵は撃つ。近い敵は殴る", "no_enemy>go_center", "enemy_far>shoot", "enemy_close>melee"], ["HPが30減ったら逃げる、弱っている敵は撃つ", "hp_below70>retreat", "enemy_hp_below40>shoot@weak"], ["近い敵は殴る、瀕死の敵は追う", "enemy_close>melee", "enemy_hp_below40>approach@weak"], ["弱った敵は追う", "enemy_hp_below40>approach@weak"], ["HPが半分以上なら攻める", "hp_above50>shoot"], ["HPが半分以下なら逃げる", "hp_below50>retreat"], ["体力が半分あるうちは撃つ", "hp_above50>shoot"], ["元気なうちは攻める", "hp_above60>shoot"], ["狙われたら隠れる", "under_fire>hide"], ["ボコられたら逃げる", "under_fire>retreat"],
    ["近くのやつは殴る、遠くのやつは撃つ","enemy_close>melee","enemy_far>shoot"], ["一番近くにいる敵を撃つ", "always>shoot"], // 相手の選び方は、条件にしない
  ]) same(s, want);
  // 打ち消しと、言い換えられない条件は、行動にしない
  for (const s of ["回復は取りに行かなくていい", "突っ込んじゃダメ", "撃っちゃだめ", "殴ってはダメ", "撃たなくていいよ", "円から出ない", "近づかれても殴らないで", "撃ちまくるな","ビビったら逃げる", "強いやつは避ける", "敵が元気なうちは隠れる", "円がせまくならないうちは隠れる"]) a.deepEqual(readWords(s), { rules: [], missed: [s] }, s);
});
t("見本の作戦は300字以内で、すべての行が検査を通る", () => {
  for (const x of [...Object.values(TYPES), STANDARD_LOADOUT]) { a.ok([...x.text].length <= MAX_TEXT); a.deepEqual(cleanRules(x.rules), x.rules); }
});
t("行動を読み取れない文は、空になる", () => { for (const x of ["", "こんにちは", "。。。", null]) a.deepEqual(wordRules(x), []); });
t("言葉の一致: 条件を読み取れない文は「いつでも」にせず、使われない文として返す", () => {
  const { rules, missed } = readWords("気分が乗ったらミサイルを撃つ。敵が近ければ格闘する。やばくなったら逃げる");
  a.deepEqual(rules.map((r) => r.do), ["melee", "retreat"]); a.equal(rules[1].when[0].kind, "hp_below"); a.equal(missed.length, 1); a.match(missed[0], /気分が乗ったら/);
  a.deepEqual(readWords("敵が近ければ格闘する。無理なら撃つ").missed, []);
  a.deepEqual(readWords("敵が近くなければ撃つ。敵が遠くないなら殴る。敵が近くにいなければ探す").rules.map((r) => r.when[0].kind), ["enemy_far", "enemy_close", "enemy_far"]);
  // 打ち消しの文を、逆の行動にしない
  for (const s of ["敵が近くても格闘しない", "ミサイルは撃つな", "絶対に攻撃しない", "回復は取らない", "敵が近ければ攻撃しません", "HPが50以下でなければ撃つ", "円の外でないなら撃つ"]) a.deepEqual(readWords(s), { rules: [], missed: [s] });
  for (const [s, ...want] of [["敵が近ければ攻撃せずに離れる", "retreat"], ["敵が見えたら逃げないで撃つ", "shoot"], ["HPが30以下なら動かない", "wait"], ["必ず撃つ", "shoot"], ["敵の攻撃に当たらないように避ける", "dash_side"], ["熱くなったら休む", "wait"], ["まず壁に隠れる", "hide"], ["敵が見えないなら探す", "search"], ["敵がいなければ中央へ向かう", "go_center"], ["電力が足りないなら格闘する", "melee"]]) a.deepEqual(readWords(s).rules.map((r) => r.do), want, s);
  for (const s of ["敵が射程内でなければ近づく", "ミサイルが残っていなければ逃げる", "ミサイルがなければ逃げる", "HPが減っていなければ撃つ", "撃たれていなければ撃つ", "オーバーヒートしなければ撃つ", "円の外に出ないように中央へ"]) a.deepEqual(readWords(s), { rules: [], missed: [s] });
  for (const [s, ...want] of [["敵が近くなかったら撃つ", "enemy_far>shoot"], ["敵が見えていなければ探す", "no_enemy>search"], ["敵が近くなったら殴る", "enemy_close>melee"], ["格闘しない\n敵が見えたら撃つ", "enemy_visible>shoot"], ["攻撃しない\n逃げる", "always>retreat"], ["ミサイルを撃たず逃げる", "always>retreat"], ["攻撃しないように逃げる", "always>retreat"], ["ミサイルをまず撃つ", "always>missile"]]) a.deepEqual(readWords(s).rules.map((r) => `${r.when[0].kind}>${r.do}`), want, s);
  const many = readWords(Array.from({ length: 12 }, (_, i) => `HPが${20 + i}以下なら逃げる`).join("。")); a.equal(many.rules.length, 10); a.equal(many.missed.length, 2);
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
  for (const x of ["弱った敵は追う", "瀕死の敵は撃つ", "弱ってる敵には格闘する"]) a.equal(readWords(x).rules[0].target, "weak", x);
  for (const x of ["敵HPが30減ったら撃つ", "相手HPが30減ったら逃げる", "敵のHPが半分減ったら撃つ", "敵の残りHPが30減ったら撃つ"]) { const { rules, missed } = readWords(x); a.ok(!rules.some((r) => r.when.some((c) => c.kind === "hp_below")), x); a.ok(rules.length || missed.length, x); }
});
t("言葉の読み取り: 相手のHPの条件が読めない行は、条件なしの行にも、次の行の一部にもせず、読めなかったと知らせる", () => {
  const read = (x) => { const { rules, missed } = readWords(x); return [brief(rules), missed]; }, two = "敵のHPが半分以上なら逃げる\n敵が見えたら撃つ";
  a.deepEqual(read(two), [["enemy_visible>shoot"], ["敵のHPが半分以上なら逃げる"]]); a.equal(readWords(two).rules[0].source, "敵が見えたら撃つ"); // 会場の画面に出すのは、この文
  a.deepEqual(read("強い敵からは逃げる\n敵が見えたら撃つ"), [["enemy_visible>shoot"], ["強い敵からは逃げる"]]);
  for (const x of ["敵のHPが30以上の間は隠れる", "敵のHPが多い間は隠れる", "相手の HPが半分減ったら逃げる", "敵 の 残り HPが30減ったら撃つ"]) a.deepEqual(read(x), [[], [x]], x);
  a.deepEqual(read("近い敵は殴る、弱ったやつにはミサイル"), [["enemy_close>melee", "enemy_hp_below40>missile@weak"], []]);
  a.deepEqual(read("敵の残りHPが30以下なら殴る。敵のHPが半分以下なら撃つ"), [["enemy_hp_below30>melee", "enemy_hp_below50>shoot"], []]);
  a.deepEqual(read("円の外なら\n戻る。敵が遠ければミサ\nイル"), [["outside_zone>return_zone", "enemy_far>missile"], []]); // 途中で折り返した文は、今までどおりつなぐ
});
t("言葉の読み取り: 相手の大技や、一騎打ちでなくなった時の話を、自分の大技・一騎打ちの間として読まず、読めなかったと知らせる", () => {
  for (const x of [
    "敵の機体が大技を使える時は逃げる", "相手の機体に大技がたまったら離れる", "ほかの機体が大技を使えるなら隠れる", "敵の次の一撃が大技なら避ける", "相手が、大技を使える時は逃げる", "敵が自分に大技を使える時は逃げる", "大技を持っている時の相手は避ける", "一騎打ちで敵が大技を使える時は逃げる",
    "大技が使えない時は撃つ", "大技が使えなくなったら離れる", "大技が使える時でなければ撃つ", "大技が使える時以外は撃つ", "大技が使える時まで待つ",
    "一騎打ちでなくなったら逃げる", "一騎打ちではなくなったら撃つ", "一騎打ちじゃなくなったら逃げる", "最終対決でなくなったら離れる", "一騎打ちでない時は隠れる", "一騎打ち中でなければ撃つ", "一騎打ちでいられなくなったら逃げる", "一騎打ちが終わったら離れる", "一騎打ちの時まで逃げる", "敵同士が一騎打ちの間は隠れる",
    "敵が円の外なら撃つ", "敵の電力が足りなければ殴る", "相手がオーバーヒートしたら突っ込む", "円の外にいなくなったら撃つ",
    // 「を除いて」の打ち消しと、「敵」と書かない相手の話
    "大技が使える時を除いて逃げる", "大技が使える時を除き逃げる", "大技が使える場合を除いて、逃げる", "大技が使える時ではないなら逃げる", "大技が使える時じゃないなら逃げる", "敵が近い時を除いて撃つ", "一騎打ちの時を除いて隠れる",
    "他のプレイヤーが大技を使えるなら逃げる", "別のプレイヤーが大技を使えるなら逃げる", "誰かが大技を使えるなら逃げる", "他機が大技を使えるなら逃げる", "自分以外が大技を使えるなら逃げる", "味方以外が大技を使えるなら逃げる", "別の機体の大技がたまったら離れる",
    "他のプレイヤーが円の外なら撃つ", "誰かの電力が足りなければ殴る", "他のプレイヤーのHPが30以下なら逃げる", "誰かが一騎打ちの間は隠れる",
  ])a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  // 自分の話は、今までどおり読む。相手の話がほかの条件として終わっている時も同じ
  for (const [x, want] of [
    ["自分の機体が大技を使えるなら近づく", "super_ready>approach"], ["自機が大技を使える時は殴る", "super_ready>melee"], ["敵が見えて大技が使えるなら撃つ", "super_ready+enemy_visible>shoot"], ["敵が近い時に大技が使えるなら殴る", "super_ready+enemy_close>melee"], ["大技が使えるなら敵の機体を殴る", "super_ready>melee"],
    ["敵と一騎打ちになったら撃つ", "duel>shoot"], ["一騎打ちでは中央へ向かう", "duel>go_center"], ["一騎打ちになったら動かない", "duel>wait"], ["一騎打ちで敵が見えなければ探す", "duel+no_enemy>search"], ["一騎打ちで大技が使えるなら撃つ", "duel+super_ready>shoot"],
    ["それ以外は大技が使えるなら撃つ", "super_ready>shoot"], ["大技が使えるなら他のプレイヤーを殴る", "super_ready>melee"], ["自分のプレイヤーが大技を使えるなら近づく", "super_ready>approach"], ["他のプレイヤーと一騎打ちになったら撃つ", "duel>shoot"],
  ]) same(x, [want]);
});
t("言葉の読み取り: 例外・期限・第三者の話を、自分がその条件になった時の行動として読まず、読めなかったと知らせる", () => {
  for (const x of [
    // 例外
    "大技が使える時は別として逃げる", "大技が使える時は別として、逃げる", "大技が使える時は別にして逃げる", "大技が使えるなら別だが逃げる", "大技が使える時は例外として逃げる", "大技が使える場合以外は逃げる", "敵が近い時は別として撃つ",
    // 期限
    "大技が使える時になるまで逃げる", "大技が使える時になるまでは逃げる", "大技が使える時までは逃げる", "大技が使える時が来るまで逃げる", "大技が使えるようになるまで逃げる", "大技が使える時になる前に逃げる", "一騎打ちの時になるまで隠れる", "一騎打ちになるまで隠れる",
    "残り2機になるまで隠れる", "残り2機までは隠れる", "HPが30以下になるまでは撃つ", "HPが50以上になるまで隠れる",
    // 第三者
    "対戦者が大技を使えるなら逃げる", "対戦者の大技がたまったら離れる", "対戦相手が大技を使えるなら逃げる", "他の参加者が大技を使えるなら逃げる", "あいつが大技を使えるなら逃げる", "大技を持っている時の対戦者は避ける",
    "対戦者が円の外なら撃つ", "対戦者のHPが30以下なら逃げる", "対戦者同士が一騎打ちの間は隠れる",
  ]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  // 似た言葉が入っていても、自分の条件として書いてある文は、今までどおり読む
  for (const [x, want] of [
    ["大技が使える時は逃げる", "super_ready>retreat"], ["大技が使える時は敵が倒れるまで撃つ", "super_ready>shoot"], ["大技が使える時は別の敵を狙う", "super_ready>shoot"], ["大技が使えるなら対戦者を殴る", "super_ready>melee"],
    ["対戦者と一騎打ちになったら撃つ", "duel>shoot"], ["対戦者と一騎打ちで大技が使えるなら撃つ", "duel+super_ready>shoot"],
    ["30秒までは隠れる", "time_before30>hide"], ["30秒になるまで隠れる", "time_before30>hide"], ["HPが30以下まで減ったら逃げる", "hp_below30>retreat"], ["HPが30以下になるまで減ったら逃げる", "hp_below30>retreat"],
    ["例外なく撃つ", "always>shoot"], ["それ以外は敵を探す", "always>search"],
  ]) same(x, [want]);
  a.deepEqual(readWords("大技が使える時になるまで逃げる\n敵が見えたら撃つ"), { rules: [{ when: [{ kind: "enemy_visible" }], do: "shoot", source: "敵が見えたら撃つ" }], missed: ["大技が使える時になるまで逃げる"] }); // 次の行は巻き込まない
});

t("言葉の読み取り: 例外・期限・第三者の話は、決まった言い方でなくても、意味を確定できなければ読めなかったと知らせる", () => {
  for (const x of [
    "大技が使える時だけは別だが、それ以外は逃げる", "大技が使える時になる直前まで逃げる", "もう一人が大技を使えるなら逃げる",
    "大技が使える時を除いて逃げる", "大技が使える時になるまで逃げる", "対戦者が大技を使えるなら逃げる",
    "大技が使える時は違うが、それ以外は逃げる", "大技が使える時は別扱いで逃げる", "敵が近い時だけは別だが、それ以外は撃つ", "HPが30以下なら動かず、それ以外は撃つ",
    "大技が使える時になる少し前まで逃げる", "大技が使える時になる寸前まで逃げる", "大技が使える時の直前まで逃げる", "大技が使える時ギリギリまで逃げる", "大技が使える時が近づくまで逃げる", "一騎打ちの時になる直前まで隠れる", "一騎打ちになる直前まで隠れる",
    "残り2機になる直前まで隠れる", "HPが30以下になる直前まで撃つ", "HPが30以下になる前に逃げる",
    "もう一人が円の外なら撃つ", "もう一人のHPが30以下なら逃げる", "もう一人が一騎打ちの間は隠れる",
  ]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  for (const [x, want] of [
    ["大技が使える時は逃げる", "super_ready>retreat"], ["もし大技が使えるなら撃つ", "super_ready>shoot"], ["大技が使える時のみ撃つ", "super_ready>shoot"], ["大技が使えるならなるべく離れる", "super_ready>retreat"], ["大技が使える時は直前まで引きつけて殴る", "super_ready>melee"],
    ["次の大技が使えるなら撃つ", "super_ready>shoot"], ["次の攻撃が大技なら撃つ", "super_ready>shoot"], ["自分が先に大技を使えるなら撃つ", "super_ready>shoot"], ["大技が使えるならもう一人を殴る", "super_ready>melee"], ["敵が見える、かつ大技が使えるなら撃つ", "super_ready+enemy_visible>shoot"], ["基本は逃げるが大技が使えるなら撃つ", "super_ready>shoot"],
    ["最後の一騎打ちになったら撃つ", "duel>shoot"], ["敵との一騎打ちになったら撃つ", "duel>shoot"], ["敵が減って一騎打ちになったら撃つ", "duel>shoot"], ["30秒になる直前まで隠れる", "time_before30>hide"],
  ]) same(x, [want]);
  same("大技が使える時は撃つ、それ以外は逃げる", ["super_ready>shoot", "always>retreat"]);
  same("もう一人が大技を使えるなら逃げる\n敵が見えたら撃つ", ["enemy_visible>shoot"]);
});
t("言葉の読み取り: 条件として読んだ部分の言葉を、行動として拾わない", () => {
  const rest = "敵が近ければ格闘する。\n敵が見えたら撃つ。\nそれ以外は敵を探す。", tail = ["enemy_close>melee", "enemy_visible>shoot", "always>search"];
  same(`次の攻撃が大技なら近づく。\n${rest}`, ["super_ready>approach", ...tail]);
  for (const [x, want] of [
    ["次の攻撃が大技なら離れる", "super_ready>retreat"], ["次の攻撃が、大技なら近づく", "super_ready>approach"], ["次の攻撃は大技なら待つ", "super_ready>wait"], ["次の格闘が大技なら離れる", "super_ready>retreat"], ["次の弾が大技なら隠れる", "super_ready>hide"], ["次の攻撃が大技なら格闘する", "super_ready>melee"],
    ["敵に格闘で攻撃されたら逃げる", "under_fire>retreat"], ["殴られてHPが減ったら逃げる", "hp_below40>retreat"], ["逃げる敵が見えたら追う", "enemy_visible>approach"],
    // 話題として先に書いた行動と、「30秒まで」の前に書いた行動は、今までどおり読む
    ["ミサイルは敵が遠い時に撃つ", "enemy_far>missile"], ["ミサイルは、敵が遠い時に撃つ", "enemy_far>missile"], ["格闘は敵が近い時だけ", "enemy_close>melee"], ["壁に隠れて30秒まで待つ", "time_before30>hide"],
  ]) same(x, [want]);
  for (const x of ["次の攻撃が大技なら様子を見る", "敵に格闘で攻撃されたら撃つ"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
});
t("言葉の読み取り: 文の終わりの打ち消しを、する行動として読まない。後ろに続く別の条件は残す", () => {
  const { rules, missed } = readWords("大技が使える時は逃げず、敵が近ければ格闘する。\n敵が見えたら撃つ。\nそれ以外は敵を探す。");
  a.deepEqual([brief(rules), missed], [["enemy_close>melee", "enemy_visible>shoot", "always>search"], ["大技が使える時は逃げず"]]);
  for (const x of ["大技が使える時は逃げず", "大技が使える時は逃げずに", "大技が使える時は攻撃せず", "大技が使える時は撃たず", "大技が使える時は逃げないし", "大技が使える時は逃げることなく", "大技が使える時は撃つのではなく", "敵が見えたら近づかず"]) {
    a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
    for (const gap of ["、", "\n"]) { if (gap === "\n" && /[にし]$/.test(x)) continue; const r = readWords(`${x}${gap}敵が近ければ格闘する`); a.deepEqual([brief(r.rules), r.missed], [["enemy_close>melee"], [x]], x + gap); }
  }
  // 「それ以外は」の範囲が分からない時と、条件の方を打ち消した時は、読まずに知らせる
  for (const x of ["大技が使える時は逃げず、それ以外は撃つ", "敵が見えず、HPが30以下なら逃げる"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  for (const [x, want] of [
    ["敵が見えたら避けずに近づく", "enemy_visible>approach"], ["敵が近ければ隠れずに逃げる", "enemy_close>retreat"], ["敵が近ければ攻撃せず\n離れる", "enemy_close>retreat"], ["格闘ではなく撃つ", "always>shoot"],
    ["ミサイルを諦めずに撃つ", "always>missile"], ["敵が近ければ必ず殴る", "enemy_close>melee"], ["敵が近ければまず殴る", "enemy_close>melee"], ["一騎打ちになったらずっと撃つ", "duel>shoot"], ["HPが30以下なら動かない", "hp_below30>wait"],
  ]) same(x, [want]);
});
t("言葉の読み取り: 持ち主ではない「〜の」が付いた大技と一騎打ちは、自分の話として読む", () => {
  for (const [x, want] of [["とどめの大技が使えるなら撃つ", "super_ready>shoot"], ["ラストの一騎打ちになったら撃つ", "duel>shoot"], ["決勝の最終対決になったら撃つ", "duel>shoot"]]) same(x, [want]);
  for (const x of ["隣の大技が使えるなら撃つ", "ボスの大技が使えるなら逃げる"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
});
const REST = "敵が近ければ格闘する。\n敵が見えたら撃つ。\nそれ以外は敵を探す。", REST_RULES = ["enemy_close>melee", "enemy_visible>shoot", "always>search"];
const firstLine = (line) => { const { rules, missed } = readWords(`${line}。\n${REST}`); return [brief(rules), missed]; };
t("言葉の読み取り: 先に話題として書いた武器は、後ろに主語や「必ず」が続いても、その武器として読む", () => {
  a.deepEqual(firstLine("ミサイルは敵が射程に入ったら撃つ"), [["in_range>missile", ...REST_RULES], []]);
  a.deepEqual(brief(wordRules("ミサイルは敵が射程に入ったら撃つ")), brief(wordRules("敵が射程に入ったらミサイルを撃つ")));
  for (const [x, want] of [
    ["ミサイルは敵に撃たれたら撃つ", "under_fire>missile"], ["ミサイルは必ず敵が遠い時に撃つ", "enemy_far>missile"], ["ミサイルは必ず、敵が遠い時に撃つ", "enemy_far>missile"], ["ミサイルは敵が、射程に入ったら撃つ", "in_range>missile"],
    ["ミサイルを敵が射程に入ったら撃つ", "in_range>missile"], ["ミサイルだけは敵が射程に入ったら撃つ", "in_range>missile"], ["ミサイルは敵が射程に入ったら使う", "in_range>missile"], ["格闘は敵が射程に入った時だけ", "in_range>melee"],
    // その武器を使わない話と、敵が撃つ話は、自分の武器の指定ではない
    ["格闘はせずに敵が近ければ撃つ", "enemy_close>shoot"], ["ミサイルは温存して敵が近ければ撃つ", "enemy_close>shoot"], ["ミサイルを敵に撃たれたら撃つ", "under_fire>shoot"], ["敵がミサイルを撃ってきたら撃つ", "under_fire>shoot"],
    ["ミサイルは敵が射程に入ったら逃げる", "in_range>retreat"],
  ]) same(x, [want]);
  for (const x of ["格闘は苦手なので敵が近ければ撃つ", "ミサイルで敵が射程に入ったら攻撃する", "ミサイルは敵が射程に入ったら様子を見る", "ミサイルは敵が近ければ使用禁止だ"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
});
t("言葉の読み取り: 読点の前で言い終わった「禁止」「しない」は外し、後ろに書いた行動だけを読む", () => {
  for (const x of ["大技が使えるなら格闘禁止、射撃のみ", "大技が使えるなら格闘しない、撃つ", "大技が使えるなら格闘せず、射撃のみ", "大技が使えるなら格闘はダメ、射撃のみ", "大技が使えるなら格闘なし、射撃のみ", "大技が使えるなら格闘禁止で射撃のみ", "大技が使えるなら格闘をやめて撃つ"]) a.deepEqual(firstLine(x), [["super_ready>shoot", ...REST_RULES], []], x);
  for (const [x, want] of [["敵が近ければ射撃禁止、格闘のみ", "enemy_close>melee"], ["敵が近ければ攻撃しない、逃げる", "enemy_close>retreat"], ["ミサイルをまず、撃つ", "always>missile"], ["敵が近ければ必ず、殴る", "enemy_close>melee"], ["HPが30以下なら動かない、待つ", "hp_below30>wait"]]) same(x, [want]);
  // する事が書かれていない時と、「それ以外は」の範囲が分からない時は、読まずに知らせる
  for (const x of ["大技が使えるなら格闘禁止", "大技が使えるなら格闘禁止、様子を見る", "大技が使えるなら格闘禁止、それ以外は撃つ", "格闘なし"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  a.deepEqual(readWords("格闘なし\n敵が見えたら撃つ").missed, ["格闘なし"]); same("格闘なし\n敵が見えたら撃つ", ["enemy_visible>shoot"]);
});
t("言葉の読み取り: 敵の大技を警戒する文を、敵が見えただけで動く行にせず、読めなかったと知らせる", () => {
  for (const x of [
    "大技を撃ちそうな敵がいたら逃げる", "大技を使いそうな敵がいたら逃げる", "大技を撃ってくる敵がいたら逃げる", "大技を撃つ敵がいたら逃げる", "大技を撃とうとしている相手がいたら離れる", "大技を撃つ構えの敵がいたら隠れる", "敵が見えて大技を撃ちそうなら逃げる", "敵が近くて大技を撃つなら逃げる",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [
    ["大技が使えるなら近い敵を殴る", "super_ready>melee"], ["大技が使えるなら弱った敵を撃つ", "super_ready>shoot@weak"], ["大技が使える時は別の敵を狙う", "super_ready>shoot"], ["敵が見えたら大技を撃つ", "enemy_visible>shoot"], ["敵が近ければ大技で殴る", "enemy_close>melee"], ["敵が見えたら大技で目の前の敵を殴る", "enemy_visible>melee"],
  ]) same(x, [want]);
});
t("言葉の読み取り: 武器の話題と打ち消しの間に「一切」「絶対に」が入っても、禁止した武器を使わない", () => {
  for (const [x, want] of [["ミサイルは一切使わず敵が射程に入ったら撃つ", "in_range>shoot"], ["ミサイルは絶対に使わずに敵が射程に入ったら撃つ", "in_range>shoot"], ["ミサイルは使わず敵が射程に入ったら撃つ", "in_range>shoot"], ["格闘は絶対にせず敵が見えたら撃つ", "enemy_visible>shoot"], ["ミサイルは敵が射程に入ったら一切使わず撃つ", "in_range>shoot"]]) a.deepEqual(firstLine(x), [[want, ...REST_RULES], []], x);
  for (const x of ["必ず使う", "すぐ使う", "必ず撃つ", "使う"]) a.deepEqual(firstLine(`ミサイルは敵が射程に入ったら${x}`), [["in_range>missile", ...REST_RULES], []], x);
  for (const x of ["ミサイルは敵が射程に入ったら一切使わない", "ミサイルは強いやつが射程に入ったら撃つ", "ミサイルは敵が近ければ様子を見る", "ミサイルを敵が撃ってきたら撃つ"]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
});
t("言葉の読み取り: 「格闘を封印」を格闘と読まない。使うとも使わないとも分からない武器は、読めなかったと知らせる", () => {
  for (const x of ["格闘を封印、射撃のみ", "格闘を封印して射撃のみ", "格闘は封印、射撃のみ", "格闘は封印して撃つ"]) a.deepEqual(firstLine(`大技が使えるなら${x}`), [["super_ready>shoot", ...REST_RULES], []], x);
  same("敵が近ければ射撃を封印、格闘のみ", ["enemy_close>melee"]); a.deepEqual(readWords("大技が使えるなら格闘を封印"), { rules: [], missed: ["大技が使えるなら格闘を封印"] });
  for (const x of ["格闘を自粛、射撃のみ", "格闘をあきらめて射撃のみ", "格闘よりも射撃", "格闘以外で攻撃する", "格闘の代わりに撃つ", "格闘中止、射撃のみ", "ミサイルを残して撃つ", "格闘するふりをして逃げる"]) a.deepEqual(firstLine(`大技が使えるなら${x}`), [REST_RULES, [`大技が使えるなら${x}`]], x);
});
t("言葉の読み取り: どの敵の話か読み切れない時は、ただの敵として動かず、読めなかったと知らせる", () => {
  for (const x of [
    "大技を撃つつもりの敵がいたら逃げる", "大技を撃つために近づく敵がいたら逃げる", "大技を狙っている敵がいたら逃げる", "ミサイルを撃つ敵がいたら逃げる", "敵が見えたら大技を撃つために近づく",
    "HPが30以下の敵を撃つ", "HPが低い敵が見えたら逃げる", "円の外にいる敵を撃つ", "敵の攻撃から逃げる", "攻撃してきた敵から離れる",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [["逃げる敵が見えたら追う", "enemy_visible>approach"], ["射程内の敵を撃つ", "in_range>shoot"], ["一番近くにいる敵を撃つ", "always>shoot"], ["HPが低い敵を撃つ", "always>shoot@weak"]]) same(x, [want]);
});
t("言葉の読み取り: 条件を1つ読めていても、期限や別の条件を読み残した行は使わない", () => {
  for (const x of [
    "大技が使えるなら敵が射程に入るまで待つ", "大技が使えるなら敵が近づくまで待つ", "敵が射程に入るまで待つ", "敵が近づく前に撃つ", "敵を倒した後は逃げる", "敵が見えたら撃ってから逃げる",
    "大技が使えるなら勝てそうな時だけ撃つ", "敵が動けば撃つ", "敵が見えたら3秒待つ", "30秒になったら中央へ向かう", "残り30秒になったら突撃する", "残り3機以上なら隠れる",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [["大技が使えるなら敵が倒れるまで撃つ", "super_ready>shoot"], ["円の外側にいたら戻る", "outside_zone>return_zone"], ["敵が見えると撃つ", "enemy_visible>shoot"], ["残り2機しかいなくなったら撃つ","alive_at_most2>shoot"], ["HPが30以下になった時は逃げる", "hp_below30>retreat"]]) same(x, [want]);
});
t("言葉の読み取り: 知らない言葉が混ざった文は使わない。意味を変えない言葉は、あっても読む", () => {
  for (const x of ["敵が見えたら偶数秒だけ撃つ", "敵が近ければ格闘を断念", "敵が見えたら一度だけ撃つ", "敵が見えたらフェイントで撃つ"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
  for (const [x, want] of [["敵が見えたら素早く撃つ", "enemy_visible>shoot"], ["敵が近ければ迷わず格闘する", "enemy_close>melee"], ["敵が見えたらミサイルを惜しまず撃つ", "enemy_visible>missile"], ["敵が近ければ全力でダッシュして逃げる", "enemy_close>dash_away"]]) same(x, [want]);
  // すぐ前の文が読めなかった時は、もっと前の文の条件を引き継がない
  a.deepEqual(readWords("敵が近ければ格闘する。気分が乗ったら逃げる。無理なら撃つ").missed, ["気分が乗ったら逃げる", "無理なら撃つ"]);
});
t("言葉の読み取り: 「近寄られたら」は敵が近い時として読む。期限・打ち消し・第三者の話なら、読めなかったと知らせる", () => {
  for (const [x, want] of [["近寄られたらダッシュで逃げる", "enemy_close>dash_away"], ["敵に近寄られたら逃げる", "enemy_close>retreat"], ["近寄ってきたら殴る", "enemy_close>melee"], ["近寄ってくる敵は撃つ", "enemy_close>shoot"], ["敵が近寄ったら殴る", "enemy_close>melee"]]) same(x, [want]);
  for (const x of ["敵が近寄るまで待つ", "近寄られる前に逃げる", "近寄られなければ撃つ", "敵が近寄りにくい時は撃つ", "味方が敵に近寄られたら逃げる", "他のプレイヤーが敵に近寄られたら逃げる"]) a.deepEqual(readWords(x), { rules: [], missed: [x] }, x);
});
t("言葉の読み取り: 敵が近づく先が自分でなければ、「敵が近い」として読まない", () => {
  for (const x of [
    "敵が回復アイテムに近寄ってきたらミサイルを撃つ", "敵が回復アイテムに近づいてきたらミサイルを撃つ", "敵が回復アイテムに近寄ったらミサイルを撃つ", "敵が回復アイテムにダッシュで近寄ってきたら撃つ", "敵が中央に近寄ってきたらミサイルを撃つ", "中央に敵が近寄ってきたら撃つ",
    "敵が壁に近寄ってきたらミサイルを撃つ", "敵が壁の近くに来たら撃つ", "敵が近くの壁に寄ってきたら撃つ", "敵が別の機体に近寄ってきたら撃つ",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [
    ["敵が近寄ってきたらミサイルを撃つ", "enemy_close>missile"], ["敵がこちらに近寄ってきたらミサイルを撃つ", "enemy_close>missile"], ["敵が自分に近寄ってきたら殴る", "enemy_close>melee"], ["敵が自分の近くに来たら殴る", "enemy_close>melee"], ["敵が近くに来たら殴る", "enemy_close>melee"], ["敵に近寄られたら逃げる", "enemy_close>retreat"],
  ]) a.deepEqual(firstLine(x), [[want, ...REST_RULES], []], x);
});
t("言葉の読み取り: 「敵が近づくのを待つ」の「近づく」を、自分の行動や条件として読まない", () => {
  for (const x of ["大技が使えるなら敵が近づくのを待つ", "大技が使えるなら敵が射程に入るのを待つ", "大技が使えるなら敵が近づくのをじっと待つ", "大技が使えるなら敵が近づくのをまつ", "大技が使えるなら敵の接近を待つ", "敵が近づくのを待って撃つ", "敵が近づいてくるのを待つ", "回復が出るのを待つ"]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [["大技が使えるなら待つ", "super_ready>wait"], ["大技が使えるなら撃つのをやめて待つ", "super_ready>wait"], ["敵が射程に入ったら待つ", "in_range>wait"]]) same(x, [want]);
});
t("言葉の読み取り: 「距離を詰める」は近づく、「距離を取る」は離れる。「距離」だけで向きを決めない", () => {
  for (const [x, want] of [
    ["ダッシュで距離を詰める", "dash_in"], ["ダッシュで距離を縮める", "dash_in"], ["ダッシュで敵との距離を詰める", "dash_in"], ["距離をダッシュで詰める", "dash_in"], ["ダッシュで近づく", "dash_in"],
    ["ダッシュで距離を取る", "dash_away"], ["ダッシュで距離をとる", "dash_away"], ["ダッシュで距離を空ける", "dash_away"], ["ダッシュで敵との距離を取る", "dash_away"], ["ダッシュで離れる", "dash_away"],
    ["距離を詰める", "approach"], ["全力で距離を詰める", "approach"], ["距離を縮める", "approach"], ["距離を取る", "retreat"], ["距離を空ける", "retreat"],
  ]) a.deepEqual(firstLine(`大技が使えるなら${x}`), [[`super_ready>${want}`, ...REST_RULES], []], x);
  same("敵が近寄ってきたらダッシュで距離を詰める", ["enemy_close>dash_in"]);
  a.deepEqual(readWords("敵が見えたらダッシュで距離を見る"), { rules: [], missed: ["敵が見えたらダッシュで距離を見る"] });
});
t("言葉の読み取り: 「または」でつないだ条件は、同じ行動の2行に分ける。分けられなければ、「かつ」にせず、読めなかったと知らせる", () => {
  const line = "大技が使える時または敵が近い時は格闘する", r = readWords(`${line}。\n敵が見えたら撃つ。\nそれ以外は敵を探す。`);
  a.deepEqual([brief(r.rules), r.missed], [["super_ready>melee", "enemy_close>melee", "enemy_visible>shoot", "always>search"], []]); a.deepEqual(r.rules.slice(0, 2).map((x) => x.source), [line, line]);
  for (const [x, ...want] of [
    ["敵が近い時もしくは大技が使える時は格闘する", "enemy_close>melee", "super_ready>melee"], ["一騎打ちの時か敵が近い時は格闘する", "duel>melee", "enemy_close>melee"], ["敵が近ければ、または大技が使えるなら格闘する", "enemy_close>melee", "super_ready>melee"],
    ["大技が使える時または敵が近い時またはHPが30以下の時は格闘する", "super_ready>melee", "enemy_close>melee", "hp_below30>melee"],
  ]) { same(x, want); a.deepEqual(readWords(x).missed, [], x); }
  for (const x of ["大技が使えるまたは敵が近い時は格闘する", "敵が近いか大技が使える時は格闘する", "敵が近い時や大技が使える時は格闘する", "大技が使える時または勝てそうな時は格闘する", "敵が近い時は格闘または離れる", "敵が見えたら撃つか離れる"]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  // 「かつ」の条件と、選ぶ話ではない「か」は、今までどおり
  for (const [x, want] of [["敵が見える、かつ大技が使えるなら撃つ", "super_ready+enemy_visible>shoot"], ["残り2機しかいなくなったら撃つ", "alive_at_most2>shoot"], ["敵が近い時かならず殴る", "enemy_close>melee"]]) same(x, [want]);
  a.deepEqual(readWords(`${line}。無理なら撃つ`).missed, ["無理なら撃つ"]); // どちらの条件を引き継ぐのか、決められない
});
t("言葉の読み取り: 「かつ」でつないだ条件は、全部を1行に残す。1つでも条件として読めなければ、読めなかったと知らせる", () => {
  for (const [x, want] of [
    ["敵が近い時かつ一騎打ちの時はミサイルを撃つ", "duel+enemy_close>missile"], ["敵が近い時かつHPが30以下の時はミサイルを撃つ", "hp_below30+enemy_close>missile"], ["敵が近い時、かつ、HPが30以下の時はミサイルを撃つ", "hp_below30+enemy_close>missile"],
    ["敵が近い時かつ大技が使える時は格闘する", "super_ready+enemy_close>melee"], ["大技が使える時かつ敵が近い時は格闘する", "super_ready+enemy_close>melee"], ["HPが30以下かつ敵が近い時は逃げる", "hp_below30+enemy_close>retreat"], ["敵が近いかつ大技が使えるなら格闘する", "super_ready+enemy_close>melee"],
    ["ミサイルは敵が近い時かつ一騎打ちの時に撃つ", "duel+enemy_close>missile"],
  ]) a.deepEqual(firstLine(x), [[want, ...REST_RULES], []], x);
  // 「または」と混ざった文、片方が読めない文、「かつ」と書かずに条件を重ねて片方が読めない文
  for (const x of [
    "敵が近い時かつ一騎打ちの時またはHPが30以下の時は撃つ", "敵が近い時または一騎打ちの時かつHPが30以下の時は撃つ", "敵が近い時かつ勝てそうな時は撃つ", "敵が近い時は離れ、かつ撃つ",
    "敵が近くて一騎打ちの時は撃つ", "敵が近くて弱っている時は格闘する", "HPが低くて敵が近い時は逃げる",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
});
t("言葉の読み取り: 場所や相手を限った条件は、読点や空白で区切ってあっても、自分の周りの話として読まない", () => {
  for (const x of [
    "回復アイテムに、敵が近寄ってきたらミサイルを撃つ", "敵が回復アイテムに 近寄ってきたらミサイルを撃つ", "敵が、回復アイテムに近寄ってきたら撃つ", "回復アイテム、敵が近寄ってきたら撃つ",
    "回復アイテムの近くに敵がいたらミサイルを撃つ", "壁のそばに敵がいたら撃つ", "味方の近くに敵がいたら撃つ", "中央に敵が見えたら撃つ", "味方が攻撃されたら逃げる",
    // 行動の方の行き先。近づく・ダッシュは、敵を基準に動く
    "敵が見えたら回復アイテムに近づく", "敵が見えたら中央へダッシュする",
  ]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
  for (const [x, want] of [
    ["近くに敵がいたら格闘する", "enemy_close>melee"], ["自分の近くに敵がいたら格闘する", "enemy_close>melee"], ["目の前に敵がいたら格闘する", "enemy_close>melee"], ["近寄られたらダッシュで逃げる", "enemy_close>dash_away"],
    ["HPが30以下で敵が見えたら逃げる", "hp_below30+enemy_visible>retreat"], ["最初に敵が見えたら撃つ", "enemy_visible>shoot"],
  ]) a.deepEqual(firstLine(x), [[want, ...REST_RULES], []], x);
});
t("言葉の読み取り: 「または」で分けた行が10行に収まらない時は、文ごと使わない。使うと決めた文を「使われません」と知らせない", () => {
  const nine = ["円の外なら戻る", "オーバーヒートしたら壁に隠れる", "HPが20以下なら逃げる", "回復アイテムがあれば取りに行く", "一騎打ちなら格闘する", "弾が飛んできたら横にダッシュ", "敵が遠い時は近づく", "熱が70以上なら待つ", "敵が見えなければ敵を探す"], both = "敵が近い時またはHPが30以下の時はミサイルを撃つ";
  const read = (list) => { const { rules, missed } = readWords(list.join("。\n")); a.ok(rules.length <= MAX_RULES); a.ok(!missed.some((x) => rules.some((r) => r.source === x)), "使う文と使わない文の両方に入っている"); return [rules.map((r) => r.source), missed]; };
  a.deepEqual(read([...nine, both]), [nine, [both]]);
  a.deepEqual(read([...nine.slice(1), both]), [[...nine.slice(1), both, both], []]); // ちょうど10行
  a.deepEqual(read([...nine, both, "それ以外は中央へ向かう"]), [[...nine, "それ以外は中央へ向かう"], [both]]); // 後ろの1行の文は、残りの1行に入る
  a.deepEqual(read([...nine, "敵が見えたら撃つ", "円の外なら戻る"]), [[...nine, "敵が見えたら撃つ"], []]); // 同じ文の繰り返しは、上の行が使われている
});
t("言葉の読み取り: 止まる・離れるなどの撃ち方は、武器の名前や「敵を」が間に入っても残す。表せない動き方なら、読めなかったと知らせる", () => {
  for (const [x, want] of [
    ["敵が近い時はその場で通常射撃する", "enemy_close>shoot/stop"], ["敵が見えたらその場でミサイルを撃つ", "enemy_visible>missile/stop"], ["大技が使えるならその場で大技を撃つ", "super_ready>shoot/stop"], ["大技が使えるならその場で敵を撃つ", "super_ready>shoot/stop"], ["敵が見えたら動かずに撃つ", "enemy_visible>shoot/stop"],
    ["敵が近い時は距離を広げながら撃つ", "enemy_close>shoot/away"], ["敵が近い時は離れながらミサイルを撃つ", "enemy_close>missile/away"], ["敵が見えたら距離を詰めながら撃つ", "enemy_visible>shoot/close"], ["敵が見えたら左右に動きながら撃つ", "enemy_visible>shoot/side"],
    ["敵が見えたら逃げないで撃つ", "enemy_visible>shoot"], ["敵が見えたら動きながら撃つ", "enemy_visible>shoot"],
  ]) a.deepEqual(firstLine(x), [[want, ...REST_RULES], []], x);
  for (const x of ["敵が見えたらその場で離れながら撃つ", "敵が近ければその場で格闘する", "敵が見えたら中央へ向かいながら撃つ", "敵が見えたら壁に隠れながら撃つ"]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
});
t("言葉の読み取り: 「その場で撃つ」「その場で待つ」「通常射撃」を読む", () => {
  for (const [x, want] of [["敵が見えたらその場で撃つ", "enemy_visible>shoot/stop"], ["大技が使えるならその場で撃つ", "super_ready>shoot/stop"], ["その場で待つ", "always>wait"], ["敵が見えたらその場で待つ", "enemy_visible>wait"], ["敵が見えたら通常射撃する", "enemy_visible>shoot"]]) same(x, [want]);
  a.deepEqual(readWords("大技が使えるなら通常射撃する"), { rules: [], missed: ["大技が使えるなら通常射撃する"] }); // たまっている時の射撃は、必ず大技になる
});
t("言葉の読み取り: 「格闘で戦う」「全部撃つ」は、その武器を使う話として読む。「全部は撃たない」は読まない", () => {
  for (const [x, want] of [["敵が近ければ格闘で戦う", "enemy_close>melee"], ["残り2機になったらミサイルを全部撃つ", "alive_at_most2>missile"], ["一騎打ちならミサイルを全弾発射する", "duel>missile"]]) same(x, [want]);
  for (const x of ["敵が近ければ格闘で戦わない", "敵が見えたらミサイルを全部は撃たない", "敵が見えたらミサイルを全部は撃たずに撃つ", "一騎打ちならミサイルを全弾発射しない"]) a.deepEqual(firstLine(x), [REST_RULES, [x]], x);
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
