// 機体の型・作戦の見本・練習機。能力の数字はルールブック2ページのとおり。型の名前で特別な能力は付かない。
import { STANDARD, cleanRules } from "./rules.js";

const s = (attack, speed, armor, sensor, power) => ({ attack, speed, armor, sensor, power });
// 大会の形の案内。人数の区切りは、cup.js の cupSize と同じ
export const cupShape = (people) => (people <= 4 ? "4人までなら、予選なしの全3戦。全員が毎回戦い、合計点で優勝を決めます。" : people <= 8 ? "5人から8人なら、2組の予選と決勝で全7戦。各組の上位2人が決勝へ進みます。" : "9人からは、5組の予選、準決勝、決勝で全15戦です。");
const w = (kind, value) => (value === undefined ? { kind } : { kind, value });
export const STAT_LABELS = { attack: "攻撃", speed: "速度", armor: "装甲", sensor: "索敵", power: "電力" };
export const STAT_NOTES = { attack: "一撃が重くなる", speed: "速く動ける", armor: "受けるダメージが減る", sensor: "遠くの敵を見つける", power: "ダッシュと回避を多く使える" };

// rules は text を人が読んで決めた変換結果。見本を選んだだけなら AI を呼ばずに済む
const zone = (source) => ({ when: [w("outside_zone")], do: "return_zone", source });
export const TYPES = {
  gorilla: { name: "ゴリラ", plan: "近づいて一撃を狙う", stats: s(30, 18, 26, 12, 14),
    text: "円の外なら中へ戻る。HPが50以下で回復があれば取りに行く。敵が近ければ格闘する。最初の8秒は壁に隠れる。敵が見えたらダッシュで近づく。敵が見えたら近づきながら撃つ。それ以外は敵を探す。",
    rules: [zone("円の外なら中へ戻る"), { when: [w("hp_below", 50), w("item_ready")], do: "get_item", source: "HPが50以下で回復があれば取りに行く" }, { when: [w("enemy_close")], do: "melee", source: "敵が近ければ格闘する" }, { when: [w("time_before", 8)], do: "hide", source: "最初の8秒は壁に隠れる" }, { when: [w("enemy_visible")], do: "dash_in", source: "敵が見えたらダッシュで近づく" }, { when: [w("enemy_visible")], do: "shoot", move: "close", source: "敵が見えたら近づきながら撃つ" }, { when: [w("always")], do: "search", source: "それ以外は敵を探す" }] },
  cheetah: { name: "チーター", plan: "撃ったらすぐ離れる", stats: s(24, 30, 16, 14, 16),
    text: "円の外なら最優先で中へ戻る。HPが40以下で回復があれば取りに行く。敵が近ければダッシュで離れる。敵が見えたら離れながら撃つ。それ以外は敵を探す。",
    rules: [zone("円の外なら最優先で中へ戻る"), { when: [w("hp_below", 40), w("item_ready")], do: "get_item", source: "HPが40以下で回復があれば取りに行く" }, { when: [w("enemy_close")], do: "dash_away", source: "敵が近ければダッシュで離れる" }, { when: [w("enemy_visible")], do: "shoot", move: "away", source: "敵が見えたら離れながら撃つ" }, { when: [w("always")], do: "search", source: "それ以外は敵を探す" }] },
  turtle: { name: "タートル", plan: "中央で攻撃に耐える", stats: s(11, 13, 26, 25, 25),
    text: "円の外なら中へ戻る。HPが75以下で回復があれば取りに行く。弾が飛んできたら横へダッシュする。敵が近ければ格闘する。敵が射程内なら止まって撃つ。最初の3秒は壁に隠れる。それ以外は中央へ向かう。",
    rules: [zone("円の外なら中へ戻る"), { when: [w("hp_below", 75), w("item_ready")], do: "get_item", source: "HPが75以下で回復があれば取りに行く" }, { when: [w("incoming")], do: "dash_side", source: "弾が飛んできたら横へダッシュする" }, { when: [w("enemy_close")], do: "melee", source: "敵が近ければ格闘する" }, { when: [w("in_range")], do: "shoot", move: "stop", source: "敵が射程内なら止まって撃つ" }, { when: [w("time_before", 3)], do: "hide", source: "最初の3秒は壁に隠れる" }, { when: [w("always")], do: "go_center", source: "それ以外は中央へ向かう" }] },
  eagle: { name: "イーグル", plan: "遠くから先に見つける", stats: s(25, 15, 14, 30, 16),
    text: "円の外なら中へ戻る。HPが50以下で回復があれば取りに行く。敵が近ければダッシュで離れる。敵が遠ければミサイルを撃つ。敵が見えたら横に動きながら撃つ。それ以外は敵を探す。",
    rules: [zone("円の外なら中へ戻る"), { when: [w("hp_below", 50), w("item_ready")], do: "get_item", source: "HPが50以下で回復があれば取りに行く" }, { when: [w("enemy_close")], do: "dash_away", source: "敵が近ければダッシュで離れる" }, { when: [w("enemy_far")], do: "missile", source: "敵が遠ければミサイルを撃つ" }, { when: [w("enemy_visible")], do: "shoot", move: "side", source: "敵が見えたら横に動きながら撃つ" }, { when: [w("always")], do: "search", source: "それ以外は敵を探す" }] },
  snake: { name: "スネーク", plan: "壁の横から奇襲する", stats: s(22, 20, 14, 26, 18),
    text: "円の外なら中へ戻る。攻撃されたら横へダッシュする。敵が近ければ格闘する。射程内に敵がいれば見える敵の中で一番弱った敵を撃つ。最初の8秒は壁に隠れる。それ以外は敵を探す。",
    rules: [zone("円の外なら中へ戻る"), { when: [w("under_fire")], do: "dash_side", source: "攻撃されたら横へダッシュする" }, { when: [w("enemy_close")], do: "melee", source: "敵が近ければ格闘する" }, { when: [w("in_range")], do: "shoot", target: "weak", source: "射程内に敵がいれば見える敵の中で一番弱った敵を撃つ" }, { when: [w("time_before", 8)], do: "hide", source: "最初の8秒は壁に隠れる" }, { when: [w("always")], do: "search", source: "それ以外は敵を探す" }] },
  fox: { name: "フォックス", plan: "回避して反撃する", stats: s(20, 24, 14, 18, 24),
    text: "円の外なら中へ戻る。弾が飛んできたら横へダッシュする。HPが50以下で回復があれば取りに行く。敵が近ければダッシュで離れる。敵が近くてダッシュする電力が足りなければ格闘する。敵が見えたら最後に攻撃してきた敵を優先して横に動きながら撃つ。それ以外は敵を探す。",
    rules: [zone("円の外なら中へ戻る"), { when: [w("incoming")], do: "dash_side", source: "弾が飛んできたら横へダッシュする" }, { when: [w("hp_below", 50), w("item_ready")], do: "get_item", source: "HPが50以下で回復があれば取りに行く" }, { when: [w("enemy_close")], do: "dash_away", source: "敵が近ければダッシュで離れる" }, { when: [w("dash_short"), w("enemy_close")], do: "melee", source: "敵が近くてダッシュする電力が足りなければ格闘する" }, { when: [w("enemy_visible")], do: "shoot", move: "side", target: "attacker", source: "敵が見えたら最後に攻撃してきた敵を優先して横に動きながら撃つ" }, { when: [w("always")], do: "search", source: "それ以外は敵を探す" }] },
};
for (const t of Object.values(TYPES)) t.rules = cleanRules(t.rules);
export const TYPE_IDS = Object.keys(TYPES);

// 端末から復元する時だけ、行動が同じだった旧見本の全文を置き換える。空白や句読点の編集も残す。
const oldPresets = new Map([
  ["円の外なら中へ戻る。弾が飛んできたら横へダッシュする。HPが50以下で回復があれば取りに行く。敵が近ければダッシュで離れる。電力が足りなければ格闘する。撃ってきた敵を横に動きながら撃つ。いなければ敵を探す。", TYPES.fox],
  ["円の外なら中へ戻る。攻撃されたら横へダッシュする。敵が近ければ格闘する。敵が射程内なら一番弱った敵を撃つ。最初の8秒は壁に隠れる。それ以外は敵を探す。", TYPES.snake],
]);
export const restorePresetText = (text) => oldPresets.get(text)?.text ?? text;

// 作戦を保存しなかった人は、この機体で出場する
export const STANDARD_LOADOUT = { type: "standard", stats: s(20, 20, 20, 20, 20), text: "円の外なら中へ戻る。敵が近ければ格闘する。敵が見えたら撃つ。それ以外は中央へ向かう。", rules: STANDARD };
// 人気賞の候補。参加した人が2人以上いれば、人だけ。1人だけの大会では、その人が選べる練習機
export const candidates = (players) => { const people = players.filter((p) => !p.bot); return people.length > 1 ? people : players.filter((p) => p.bot); };
export const typeName = (id) => (id === "standard" ? "標準機" : TYPES[id].name);
export const presetLoadout = (id) => ({ type: id, stats: { ...TYPES[id].stats }, text: TYPES[id].text, rules: TYPES[id].rules });

// 書き出しに困った時に差し込む一文
export const PHRASES = [
  "円の外なら中へ戻る。", "HPが40以下で回復があれば取りに行く。", "敵が近ければ格闘する。", "敵が近ければダッシュで離れる。", "弾が飛んできたら横へダッシュする。",
  "敵が遠ければミサイルを撃つ。", "敵が見えたら離れながら撃つ。", "弱った敵がいれば弱った敵を撃つ。", "熱量が70以上なら壁に隠れる。", "残り2機ならダッシュで近づく。", "大技が使えるなら近づきながら撃つ。", "それ以外は敵を探す。",
];
const NAMES = ["ハガネ", "ツムジ", "コハク", "イカヅチ", "スミレ", "ゲンブ", "アカツキ", "ホムラ", "シグレ", "カゲロウ", "ムラサメ", "ヒバナ", "クロガネ", "ミカヅキ", "アラシ", "トウロウ", "サザナミ", "オボロ", "ギンガ", "ライゴウ"];
// 練習機。n 番目は必ず同じ機体になる（練習相手を全員共通にするため）
export const practiceBot = (n) => { const id = TYPE_IDS[n % TYPE_IDS.length]; return { name: `練習機 ${NAMES[n % NAMES.length]}`, ...presetLoadout(id) }; };
