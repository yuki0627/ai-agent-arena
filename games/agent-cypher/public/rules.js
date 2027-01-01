// 作戦の言葉。「条件 → 行動」に使える種類は、ここにあるものだけ。
// AI の返事も、言葉の一致での変換も、必ず cleanRules を通してから使う（サーバーと画面の両方で読む）。
export const MAX_TEXT = 300, MAX_RULES = 10, MAX_WHEN = 4;

// value があるものは [最小, 最大, 既定]
export const CONDITIONS = {
  always: { label: () => "いつでも" },
  outside_zone: { label: () => "円の外にいる" },
  near_edge: { label: () => "円の端が近い" },
  hp_below: { value: [1, 100, 40], label: (v) => `HPが${v}以下` },
  hp_above: { value: [1, 100, 50], label: (v) => `HPが${v}以上` },
  item_ready: { label: () => "回復が出ている" },
  enemy_visible: { label: () => "敵が見える" },
  no_enemy: { label: () => "敵が見えない" },
  enemy_close: { label: () => "敵が近い" },
  enemy_far: { label: () => "敵が遠い" },
  in_range: { label: () => "敵が射程内" },
  enemy_hp_below: { value: [1, 100, 40], label: (v) => `敵のHPが${v}以下` },
  energy_below: { value: [1, 100, 30], label: (v) => `残りの電力が${v}%以下` },
  energy_above: { value: [1, 100, 50], label: (v) => `残りの電力が${v}%以上` },
  dash_short: { label: () => "ダッシュする電力が足りない" },
  heat_above: { value: [1, 100, 70], label: (v) => `熱が${v}以上` },
  heat_below: { value: [1, 100, 50], label: (v) => `熱が${v}以下` },
  overheated: { label: () => "過熱で攻撃できない" },
  missile_left: { label: () => "ミサイルが残っている" },
  under_fire: { label: () => "攻撃を受けた直後" },
  incoming: { label: () => "弾が飛んできている" },
  zone_shrinks: { label: () => "円が縮み始めた後" },
  time_after: { value: [1, 89, 30], label: (v) => `開始${v}秒より後` },
  time_before: { value: [1, 90, 30], label: (v) => `開始${v}秒まで` },
  alive_at_most: { value: [2, 4, 2], label: (v) => `残り${v}機以下` },
  duel: { label: () => "一騎打ちの間" },
  super_ready: { label: () => "次の一撃が大技" },
};

export const ACTIONS = {
  return_zone: "円の中へ戻る", go_center: "中央へ向かう", get_item: "回復を取りに行く",
  shoot: "撃つ", melee: "格闘", missile: "ミサイル",
  dash_side: "横へダッシュ", dash_away: "ダッシュで離れる", dash_in: "ダッシュで近づく",
  approach: "近づく", retreat: "離れる", hide: "壁に隠れる", search: "敵を探す", wait: "その場で待つ",
};
const ATTACKS = ["shoot", "melee", "missile"];
const AIMED = [...ATTACKS, "dash_side", "dash_away", "dash_in", "approach", "retreat"]; // 相手を選ぶ行動
export const MOVES = { auto: "", close: "近づきながら", away: "離れながら", side: "横に動きながら", stop: "止まって" };
export const TARGETS = { near: "一番近い敵", weak: "HPが低い敵", attacker: "撃ってきた敵" };

const pick = (table, x, fallback) => { const k = typeof x === "string" ? x.toLowerCase() : ""; return Object.hasOwn(table, k) ? k : fallback; };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function cleanWhen(list) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const kind = pick(CONDITIONS, c?.kind, null);
    if (!kind || out.some((x) => x.kind === kind)) continue;
    const range = CONDITIONS[kind].value, n = Number(c.value);
    out.push(range ? { kind, value: Number.isFinite(n) && c.value != null ? clamp(Math.round(n), range[0], range[1]) : range[2] } : { kind });
  }
  const real = out.filter((c) => c.kind !== "always");
  return { when: real.length ? real.slice(0, MAX_WHEN) : [{ kind: "always" }], cut: real.length > MAX_WHEN };
}

// 知らない種類・範囲の外の値・多すぎる行を取り除く。読めない条件が混ざった行は、
// 意味が変わってしまうので行ごと捨てる
export function cleanRules(list) {
  const rules = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (rules.length >= MAX_RULES) break;
    const action = pick(ACTIONS, r?.do, null);
    if (!action || !Array.isArray(r.when) || r.when.some((c) => !pick(CONDITIONS, c?.kind, null))) continue;
    const { when, cut } = cleanWhen(r.when);
    if (cut) continue;
    const rule = { when, do: action };
    const move = pick(MOVES, r.move, "auto"), target = pick(TARGETS, r.target, "near");
    if ((action === "shoot" || action === "missile") && move !== "auto") rule.move = move;
    if (AIMED.includes(action) && target !== "near") rule.target = target;
    if (typeof r.source === "string" && r.source.trim()) rule.source = [...r.source.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").trim()].slice(0, 80).join("");
    rules.push(rule);
  }
  return rules;
}

export const whenText = (rule) => rule.when.map((c) => CONDITIONS[c.kind].label(c.value)).join(" かつ ");
const TO = { shoot: "を、", missile: "へ、", dash_side: "に対して、", dash_away: "から", retreat: "から" }; // 行動に合う助詞。ほかは「に」
export const doText = (rule) => `${rule.target ? `${TARGETS[rule.target]}${TO[rule.do] ?? "に"}` : ""}${MOVES[rule.move ?? "auto"]}${ACTIONS[rule.do]}`;
export const ruleText = (rule) => `${whenText(rule)} → ${doText(rule)}`;

// 標準機の動き（ルールブック2ページ）。どの行にも当てはまらない時は、全機がこれに従う
export const STANDARD = cleanRules([
  { when: [{ kind: "outside_zone" }], do: "return_zone" },
  { when: [{ kind: "enemy_close" }], do: "melee" },
  { when: [{ kind: "enemy_visible" }], do: "shoot" },
  { when: [{ kind: "always" }], do: "go_center" },
]);

/* ---------- 言葉の一致での変換（AI が使えない時） ---------- */
const zen = (t) => t.replace(/^\s*[①-⑳]\s*/gm, "").normalize("NFKC").replace(/[^\S\n]+/g, " ");
const num = (t, re, d) => { const m = t.match(re); return m ? Number(m[1]) : d; };
const WEAK_ONE = /(?:弱った|弱ってい?る|瀕死の)(?:やつ|奴|敵|相手)(?:は|には|なら)/; // 「弱った敵は」は、条件でもあり、狙う相手でもある
const FOE = "(?:敵|相手)",FOE_HP = /(?:敵|相手|やつ|奴)の?(?:残り)?(?:HP|体力)/i, FOE_HP_GAP = /(敵|相手|やつ|奴)\s*(の?)\s*((?:残り)?)\s*(?=HP|体力)/gi;

// [言葉, 条件, 打ち消しの形で1つの条件になる言葉なら true]。上にあるものほど優先し、当てはまった部分は消してから次を見る
const COND_WORDS = [
  [/(?:安全な|安全)?(?:円|エリア|サークル|安全地帯)の?外/, () => ({ kind: "outside_zone" })],
  [/(?:(?:円|エリア|サークル|安全地帯)から(?:はみ)?|(?<![のいな])外に(?:はみ)?)(?:出|で)(?:たら|れば|ると|た(?:時|とき)|ちゃったら|ちゃえば|てしまったら|てたら|ていたら)/, () => ({ kind: "outside_zone" })],
  [/(?:円|エリア)の(?:端|はし|ふち|縁)(?:っこ)?|端っこ(?=に?(?:来|き|い)(?:たら|るなら|る時|るとき)|なら)/, () => ({ kind: "near_edge" })],
  [/(?:敵|相手|やつ|奴)の?(?:残り)?(?:HP|体力)[^、。]*?(?<!\d)(\d+|半分)[^、。]*?(?:以下|未満|より低|を切)/i, (m) => ({ kind: "enemy_hp_below", value: m[1] === "半分" ? 50 : +m[1] })],
  [/(?:(?:敵|相手)が)?弱そう(?:なら|な(?:とき|時))/, () => ({ kind: "enemy_hp_below", value: 40 })],
  [/(?:弱った|弱っている|瀕死の|HPが低い|体力が低い|HPの低い)(?:敵|相手)がい(?:たら|れば|る)/i, () => ({ kind: "enemy_hp_below", value: 40 })],
  [/(?:敵|相手)が弱っ(?:たら|てきたら|てたら|ていたら|てい?る(?:なら|時|とき))/, () => ({ kind: "enemy_hp_below", value: 40 })],
  // 「半分以上減ったら」「30以上削られたら」は、残りではなく、減った量
  [/(?:HP|体力)[がをは]?(半分|\d+)(?:%|くらい|ぐらい|以上|ほど|も)*(?:が|を|は)?(?:減|削|けず|なくな|無くな|失|へっ)[^、。]*?(?:たら|れば|とき|時|なら|ら)/i, (m) => ({ kind: "hp_below", value: m[1] === "半分" ? 50 : Math.min(99, Math.max(1, 100 - m[1])) })],
  [/(?:HP|体力)[^、。]*?(?<!\d)(\d+)[^、。\d]*?(?:以下|未満|より低|を切|を下回)/i, (m) => ({ kind: "hp_below", value: +m[1] })],
  [/(?:HP|体力)[^、。]*?(?<!\d)(\d+)[^、。\d]*?(?:以上|より高|あれば|ある)/i, (m) => ({ kind: "hp_above", value: +m[1] })],
  [/(?:HP|体力)が?(?:半分|半分くらい)(?:以上|より(?:多|高|上)|(?:は|も)?(?:ある|あれ|あった|残って))[^、。]*?(?:なら|たら|ら|ば|うち|とき|時|間)(?:は|に)?/i, () => ({ kind: "hp_above", value: 50 })],
  [/(?:HP|体力)が(?:減|少な|低|やば|危な|ピンチ|半分)[^、。]*?(?:たら|れば|とき|時|なら|ときは|時は|と、|けれ)/i, (m) => ({ kind: "hp_below", value: /半分/.test(m[0]) ? 50 : 40 })],
  [/(?:HP|体力)が(?:高|多|十分|満タン)[^、。]*/i, () => ({ kind: "hp_above", value: 60 })],
  [/ピンチ(?:なら|になったら|の時|のとき)?|(?:やば|ヤバ|危な|あぶな)[^、。]*?(?:たら|れば|とき|時|なら)|(?:死に|負け|やられ)そう[^、。]*?(?:たら|れば|とき|時|なら)/, () => ({ kind: "hp_below", value: 35 })],
  [/回復(?:アイテム)?が?(?:あれば|出たら|出ていれば|出てい?る|出現したら|ある)/, () => ({ kind: "item_ready" })],
  [/(?:電力|エネルギー|電池)[^、。]*?(?<!\d)(\d+)[^、。\d]*?(?:以下|未満)/, (m) => ({ kind: "energy_below", value: +m[1] })],
  [/(?:電力|エネルギー|電池)[^、。]*?(?<!\d)(\d+)[^、。\d]*?以上/, (m) => ({ kind: "energy_above", value: +m[1] })],
  [/(?:電力|エネルギー|電池)が?(?:足りな|少な|無|な|切れ)[^、。]*?(?:たら|れば|とき|時|なら)/, () => ({ kind: "dash_short" }), true],
  [/(?:電力|エネルギー|電池)が?(?:あれば|ある|足り|残って|十分)[^、。]*/, () => ({ kind: "energy_above", value: 40 })],
  [/オーバーヒート(?!しな)[^、。]*?(?:たら|れば|とき|時|なら|中は?|している間は?)|熱で(?:攻撃でき|撃て|止ま)[^、。]*/, () => ({ kind: "overheated" }), true],
  [/熱(?:量)?[^、。]*?(?<!\d)(\d+)[^、。\d]*?(?:以上|超え)/, (m) => ({ kind: "heat_above", value: +m[1] })],
  [/熱(?:量)?[^、。]*?(?<!\d)(\d+)[^、。\d]*?(?:以下|未満)/, (m) => ({ kind: "heat_below", value: +m[1] })],
  [/熱(?:くな|(?:量)?が(?:高|たま|溜ま|上が))[^、。]*?(?:たら|れば|とき|時|なら)/, () => ({ kind: "heat_above", value: 70 })],
  [/ミサイルが(?:あれば|残って|ある|撃てる)[^、。]*?(?:ば|たら|とき|時|なら|うち|間)?/, () => ({ kind: "missile_left" })],
  [/(?:残り時間)[^、。]*?(?<!\d)(\d+)秒/, (m) => ({ kind: "time_after", value: 90 - m[1] })],
  [/(?:開始)?(?<!\d)(\d+)秒(?:より後|以降|経ったら|たったら|後|を過ぎ|過ぎ)[^、。]*?(?:は|たら|ら|に)?/, (m) => ({ kind: "time_after", value: +m[1] })],
  [/(?:開始|最初の|最初は)?(?:から)?(?<!\d)(\d+)秒(?:まで|以内|間)?は?/, (m) => ({ kind: "time_before", value: +m[1] })],
  [/(?:最初|序盤|開始直後)は/, () => ({ kind: "time_before", value: 20 })],
  [/(?:終盤|最後)は/, () => ({ kind: "time_after", value: 60 })],
  [/(?:敵が|相手が)?(?:残り|のこり)(\d)(?:機|体|人)/, (m) => ({ kind: "alive_at_most", value: +m[1] })],
  // 一騎打ちと大技は、条件の終わりの形まで決めて読む。当てはまらない言い方は、下の LEFT で「読めない」と知らせる
  [/(?:一騎打ち|最終対決)(?:(?:に|が)?(?:なっ|入っ|始まっ|はじまっ)(?:たら|た(?:なら|とき|時|後|あと)|てから|てい?る(?:なら|とき|時|うち|間))|に(?:なれば|入れば)|が(?:始まれ|はじまれ)ば|なら|だったら|の(?:時|とき|うち|間|場合)|中|時|で|に?は)(?:は|に|だけ)?/, () => ({ kind: "duel" })],
  [/(?:次の一撃が)?大技(?:が|を|の)?(?:(?:使え|出せ|撃て|打て)(?:る(?:よ(?:う|ー)?に(?:なっ(?:たら|た(?:なら|とき|時|後|あと)|てから)|なれば)|なら|とき|時|うち|間|場合)|れば|たら)|(?:たまっ|溜まっ|貯まっ)(?:たら|た(?:なら|とき|時|後|あと)|てから|てい?(?:たら|れば|る(?:なら|とき|時|うち|間)))|(?:たま|溜ま|貯ま)れば|(?:ある|持ってい?る)(?:なら|とき|時|うち|間)|あれば|あったら|持ってい?(?:たら|れば)|になったら|なら|とき|時)(?:は|に|だけ)?/, () => ({ kind: "super_ready" })],
  [/(?:1対1|タイマン)(?:に?なったら|なら|の時|のとき)?/, () => ({ kind: "alive_at_most", value: 2 })],
  [/(?<!(?:敵|相手)(?:が|の))元気(?:な(?:うち|間|とき|時|ら)|だったら)(?:は|に|なら)?/, () => ({ kind: "hp_above", value: 60 })],
  [/(?:円|エリア|サークル|安全地帯)が(?:狭|せま|小さ|縮)[^、。]{0,8}?(?:たら|れば|とき|時|なら|と、)/, () => ({ kind: "zone_shrinks" })], // 縮み始める時刻は、差し入れで変わる
  [/(?:攻撃を受け|攻撃され|撃たれ|殴られ|攻められ|狙われ|ボコられ|ダメージを受け|被弾し)(?:たら|れば|た時|たとき|ると|た)|(?:撃って|殴って|攻撃して|攻めて)きたら/, () => ({ kind: "under_fire" })],
  [/(?:弾|ミサイル|攻撃)が(?:飛んで|来|き|迫)[^、。]*?(?:たら|れば|とき|時|なら|と)/, () => ({ kind: "incoming" })],
  [new RegExp(`${FOE}が(?:見え(?:てい?)?な|いな|見つからな|みえな)[^、。]*?(?:ければ|かったら|くなったら|くなれば|くなった(?:とき|時)|いとき|い時|いなら|いと|い間|ければ)`), () => ({ kind: "no_enemy" }), true],
  [new RegExp(`${FOE}が(?:近く)(?:に?い)?な[^、。]*?(?:ければ|かったら|い(?:とき|時|なら|間))`), () => ({ kind: "enemy_far" }), true],
  [new RegExp(`${FOE}が(?:遠く)(?:に?い)?な[^、。]*?(?:ければ|かったら|い(?:とき|時|なら|間))`), () => ({ kind: "enemy_close" }), true],
  [new RegExp(`(?:${FOE}[がと]?の?(?:すぐ)?(?:近|接近|そば|目の前|寄って)|(?:^|、| )(?:近け|近い|近く|近づ))[^、。]*?(?:たら|れば|とき|時|なら|と、|ときは|時は|けれ)`), () => ({ kind: "enemy_close" })],
  [new RegExp(`(?:${FOE}が?(?:遠|離れて)|(?:^|、| )(?:遠|離れてい))[^、。]*?(?:たら|れば|とき|時|なら|と、)`), () => ({ kind: "enemy_far" })],
  // くだけた言い方。「敵」と書かずに、相手の居場所を言う形。「一番近くにいる敵を撃つ」は条件ではないので、「は」「なら」「たら」まで見る
  [/(?<!番)(?:(?:目の前|そば|近く)(?:(?:に|まで|にまで)(?:来た|きた|来る|寄ってきた|寄ってくる|いる)(?:ら|(?:やつ|奴|敵|相手|の)(?:は|には|なら))|の(?:やつ|奴|敵|相手)(?:は|には|なら))|近い(?:やつ|奴|敵|相手)(?:は|には|なら))/,() => ({ kind: "enemy_close" })],
  [/(?:寄って|近寄って|近づいて|詰めて)(?:きた|くる)(?:ら|(?:やつ|奴|敵|相手)(?:は|には|なら))|(?:近寄ら|近づか|詰め寄ら|詰めら)れ(?:たら|れば|ると|た(?:時|とき))|(?:敵|相手|やつ|奴)が(?:来|き)たら/, () => ({ kind: "enemy_close" })],
  [WEAK_ONE, () => ({ kind: "enemy_hp_below", value: 40 })],
  [/(?:遠くにいる|離れてい?る|離れた|遠くの|遠い)(?:(?:うち|間)(?:は|に|なら|だけ)|(?:やつ|奴|敵|相手)(?:は|には|なら))/, () => ({ kind: "enemy_far" })],
  [/(?:誰|だれ)も(?:い|見え|見つから)な(?:ければ|かったら|い(?:とき|時|なら|間))/, () => ({ kind: "no_enemy" }), true],
  [/射程(?:内|に入)[^、。]*?(?:なら|たら|れば|時|とき|の)|射程(?:内に(?:いる|入った)|に入(?:った|っている|る))(?=敵|相手|やつ|奴)/, () => ({ kind: "in_range" })],
  [new RegExp(`${FOE}[がを](?:見え|見つけ|いた|いれ|いる|発見)[^、。]*?(?:たら|れば|とき|時|なら|ら)?`), () => ({ kind: "enemy_visible" })],
];
// 「距離」だけでは、どちらへ動くか分からない。「取る・空ける」は離れる、「詰める・縮める」は近づく。動詞まで見て決める
const GAP_BY = "距離[をは]?(?:ダッシュで|全力で|急いで|もっと|少し|大きく|十分に?|一気に|素早く|すぐに?|とにかく|しっかり|なるべく|できるだけ)*";
const GAP_OUT = `${GAP_BY}(?:取|と[らりるれろっ]|空け|あけ|開け|離|広げ|お[くいき])`, GAP_IN = `${GAP_BY}(?:詰|つめ|縮|ちぢめ)`, WIDEN = new RegExp(GAP_OUT), CLOSE_IN = new RegExp(GAP_IN);
const ACT_WORDS = [
  [/(?:円|エリア|安全地帯|内側|中)の?(?:中|内側|内)?[にへ]?(?:戻|もど|復帰|入る|入って)|(?<!中央[へに])(?<!真ん中[へに])(?<!中心[へに])(?:戻る|戻れ|戻って|もどる|帰る)/, "return_zone"],
  [/回復[^、。]*(?:取|拾|向か|行|狙)|取りに行/, "get_item"],
  [/(?:横|左右|サイド)[^、。]*(?:ダッシュ|回避|避け|よけ|かわ)|回避|避け|よけ|かわす/, "dash_side"],
  [new RegExp(`(?:ダッシュ|全力|急い)[^、。]*(?:離れ|逃げ|下が|${GAP_OUT})|(?:離れ|逃げ|後ろ)[^、。]*ダッシュ|(?=距離[^、。]*ダッシュ)${GAP_OUT}`), "dash_away"],
  [new RegExp(`ダッシュ[^、。]*(?:近|詰め|突|攻|${GAP_IN})|突撃|突っ込`), "dash_in"],
  [/ミサイル|爆弾|追尾弾/, "missile"],
  [/殴|格闘|パンチ|近接|噛|かみつ|体当たり|ぶん殴|斬|ぶっ飛ば|ぶっとば|ボコ|タックル/, "melee"],
  [/撃つ|撃て|撃ち|射撃|攻撃|狙い撃|倒す|戦う|ビーム|発砲|ぶっ放|ぶっぱ|攻め(?!られ)|狙[うえ]/, "shoot"],
  [/隠れ|壁|盾/, "hide"],
  [/ダッシュ/, "dash_side"],
  [new RegExp(`離れ|逃げ|${GAP_OUT}|下が|退`), "retreat"],
  [/敵を?探|索敵|探す|さがす|見つけに|巡回|うろ/, "search"],
  [/中央|真ん中|中心/, "go_center"],
  [new RegExp(`近づ|追い|追う|追え|接近する|詰め|寄る|${GAP_IN}`), "approach"],
  [/待|休|止ま|動かな|じっと/, "wait"],
];
const findAction = (t) => ACT_WORDS.find(([re]) => re.test(t))?.[1];

const MIDDLE = /(?:(?:中くらい|中ぐらい|中間|ほどほど|ちょうどいい|ちょうど良い)の?|中)距離/g; // 近いとも遠いとも言えない所は、弾の届く所として読む
const NOT_NEXT = /^(?:に出?|て|い|で|じゃ|は|く)*(?:な(?:い|けれ|かった)|(?<=[てでくはゃい])なくな|ませ?ん|の?(?:とき|時|間|場合)?以外|ず(?=に|、|$|[^ぁ-んー]))/, NOT_IN = /な(?:けれ|かった|い(?:とき|時|なら|間|$))|(?<!以上)なくな|ませ?ん|以外|より(?:も)?(?:遠|近)|[かがさたなばらわえけげせてべめれ]ず(?=に|[^ぁ-んー])/; // 条件のすぐ後ろ・条件の中の、打ち消し
// 打ち消した後に続きがある形。「逃げず」「隠れず」は、打ち消したのが行動の時だけ消す（「ミサイルを諦めずに撃つ」のミサイルは残す）
const NOT_THEN = /[^、。]*?(?:せずに?|[かがさたなばまらわ]ずに|[かがさたならわ]ず(?![かれ])|ないで|ないように|(?:では|じゃ|こと[はも]?)なく(?!な|て[はも])て?|(?:禁止|封印)(?:で|にして|として|して|し)?|(?:格闘|ミサイル|射撃|攻撃|ダッシュ)は?(?:なし|無し|抜き)で|(?:やめ|控え|ひかえ)(?:て|(?=、)))(?=.)/g, NOT_THEN_E = /[^、。]*?[えけげべめれ]ず(?:に|(?![からりるれっん]))(?=.)/g;
// 打ち消したまま終わる形。「逃げず」「逃げることなく」「逃げないし」のように、読点の前で切れた文も、行動として読まない
const TAIL = "(?:よ|ね|し|が|けど|けれど|ので|から|まま|、)*$", NEVER = new RegExp(`(?:ない(?:こと|ように(?:する)?|で)?|ません|[るつくぐぬすうぶむ]な|禁止|控える|やめる|やめて|なくて(?:も)?(?:いい|良い|よい|OK|大丈夫)|(?<!なく)(?:ちゃ|じゃ|ては|では)(?:ダメ|だめ|駄目)|(?<=格闘|ミサイル|射撃|攻撃|ダッシュ|ビーム|パンチ|タックル|体当たり|突撃)[はもを]?(?:NG|なし|無し|ナシ|だめ|ダメ|駄目|厳禁|封印(?:する|して|し)?)で?|不要|(?<!必)ずに?|(?<!死)ぬ|(?:では|じゃ|こと[はも]?|[かがさたなばまらわけげせめれ])なくて?)${TAIL}`), STAY = new RegExp(`(?:動か|うごか)ない${TAIL}`);
const denied = (t) => NEVER.test(t) && !STAY.test(t); // 「動かない」は、その場で待つ行動
// 打ち消しの形をしていても、「する」ことを強めているだけの言葉。「ミサイルを惜しまず撃つ」「例外なく撃つ」
const IDIOM = /(?:迷わ|惜しま|ためらわ|躊躇せ|休ま|構わ|かまわ|絶え|諦め|あきらめ|思わ|気づかれ|かなら)ず(?:に)?|(?:例外|容赦|遠慮|間違い|迷い|ためらい|躊躇|休み|絶え間)(?:なく|無く)/g;
// しない事を外して、する事だけを残す。「格闘しない、撃つ」のように、読点の前で言い終わった打ち消しも外す（「まず、」「必ず、」は、打ち消しではない）
const affirm = (t) => {
  const list = t.replace(IDIOM, "").replace(NOT_THEN, "、").replace(NOT_THEN_E, (m) => (findAction(m.replace(/ずに?$/, "").replace(/^.*[をにでへはも]/, "")) ? "、" : m)).split("、");
  return list.map((x, i) => (!/ずに?$/.test(x) && denied(x) && findAction(x) && list.slice(i + 1).some((y) => y.trim()) ? "" : x)).join("、");
};
const POWER = ["energy_below", "energy_above", "dash_short"]; // 電力の条件。自分で書いた行は、前の行の分を引き継がない
const FLEEING = /逃げ(?:る|てい?る|ていく|た)(?:やつ|奴|敵|相手)(?:は|を|なら)?/g, VAGUE_FOE = /(?:強い|強そうな|硬い|固い|速い|早い|でかい|大きい|怖い|こわい|元気な|しぶとい)(?:やつ|奴|敵|相手)/;
// 条件を読み終えた後に残った、一騎打ちと大技の話。「なるまで」「使える前」など、当てはまる条件が無い言い方なので、読まずに知らせる。「大技を撃つ」「大技で殴る」だけは、行動として読む
const LEFT = /一騎打ち|最終対決|大技(?!(?:を|で)(?:撃(?:つ|ち|て(?![るたばな])|と)|打(?:つ|ち|て(?![るたばな])|と)|出す|出し|放つ|放て|当て|決め|狙|攻撃|格闘|殴|叩|倒|敵|相手|目の前))|大技(?:[^、。]*?(?:まで|(?<!目の)前|まえ))|大技[^、。]*?そう(?:な|に|だ(?!と)|で)/;
// 大技の前にある言葉から、だれの大技かを見分ける。「敵の機体が大技を」は相手の話で、それを見る条件は無い。「敵が見えて大技が」「敵が近い時に大技が」は、相手の話がそこで終わっているので、自分の大技
// 「他の」「別の」「自分以外」も相手の話。「その他の時は」「それ以外は」は、だれの話でもないので入れない
const SELF = "(?:自分|自身|自機|俺|私|僕|おれ|わたし|ぼく|こちら|こっち)", NOT_US = `(?:${SELF}|味方|仲間)以外`;
// 「敵」「相手」と書かない、ほかの人の呼び方。「もう一人が」は人の話で、「一人で」「一人の時」は人数の話
const RIVAL = "(?:対戦|参加|挑戦|出場|競技|第三)者|[あそ]いつ|片方|(?:(?<!自分)[一二三四1-4](?:人|体(?!\\d)|機|名)(?:目|とも)?|(?:ひと|ふた)り)(?!で(?!も)|に|の?(?:時|とき|場合))";
const FOES = new RegExp(`敵|相手|やつ|奴|${RIVAL}|ライバル|向こう|誰|だれ|みんな|全員|味方|仲間|${NOT_US}|(?:(?<!その)(?:他|ほか)(?=[のが人者機])|(?<!特)別(?=[の人]))(?!の?(?:時|とき|場合))|(?<!自|危|(?:${SELF}|こ)の)(?:機(?!会)|プレイヤー|プレーヤー|選手|ロボ)`, "g");
// 「大技を撃ちそうな敵」「大技を撃ってくる相手」。大技の話が、そのまま敵の説明になっている。「大技が使えるなら近い敵を」「大技で目の前の敵を」は、敵の説明ではない
const THEIR_SUPER = new RegExp(`大技(?:(?!たら|れば|なら|とき|時|間|うち|場合|まで|ので|から|ため|ながら|つつ|目の前|敵|相手|て(?![いくる来き]))[^、。])*?(?:[うくぐすつぬぶむるただいな]|(?:準備中?|構え|気|体勢|態勢|最中|途中|つもり|予定)の)(?:敵|相手|やつ|奴|機体|ロボ|プレイヤー|プレーヤー|選手|ライバル|${RIVAL})`);
const THEIRS = /^の(?!み|行動|動き|作戦|方針|攻撃)/; // 「大技を持っている時の相手は」。だれの話に続くか分からないので、「時のみ」などのほかは読まない
const FOE_DONE = /^と、|^体?[がを](?:見え|見つけ|発見)(?!な)|たら|れば|なら|(?<=[るいたな])(?:時(?!間)|とき|間|うち|場合)|(?:自分|自身|自機|俺|私|僕|おれ|わたし|ぼく|こちら|こっち)(?:の機体)?[がもは]$/;
const foesTurn = (before) => { const last = [...before.matchAll(FOES)].at(-1); return !!last && !FOE_DONE.test(before.slice(last.index + last[0].length)); };
// 呼び方は数えきれないので、上の言葉に無くても、「〜が」「〜の」が自分の話だと分からなければ、大技と一騎打ちは読まない（「隣の大技が」「ボスが大技を」）
// SAID は、言い終わった前の条件。「次の大技」「次の攻撃が大技」の「次の」は、持ち主ではない。「逃げるが、」の「が」は、主語ではない
const SAID = /^.*(?:たら|れば|なら|(?<=[るいたな])(?:時(?!間)|とき|間|うち|場合)|(?:見え|見つけ)(?:ており|てい?[てる]|て|る|た))(?:に|は|も|が|、)*/;
const WHICH = /(?:次|今|現在|最初|最後|ラスト|決勝|とどめ|渾身|必殺|得意|自慢|最強|本当|真|回目|発目|(?:^|、|もし)[そこ])の(?:(?:一撃|攻撃|一発|ビーム|格闘|弾)[がは])?$/;
const MINE = new RegExp(`(?:${SELF}(?:の(?:機体?|ロボ(?:ット)?|プレイヤー|プレーヤー|エージェント|キャラ|方|ほう))?(?:だけ|たち|達)?|この機体|ゲージ|チャージ|準備|と|対\\d|試合|戦い|勝負|戦闘|状況|展開)$`);
const OWNER = /([^、]*?)(?:(?<!る|い|だ|す|(?<!あな)た)が(?![っらりるれん])|の$)/g;
// atEnd なら、すぐ前の「〜が」「〜の」だけを見る。「敵が減って一騎打ちになったら」は、自分の一騎打ち
const notMine = (before, atEnd) => {
  const tail = before.replace(SAID, "").replace(/、$/, "").replace(WHICH, "");
  return [...tail.matchAll(OWNER)].some((m) => {
    const end = m.index + m[0].length === tail.length;
    if (atEnd && !end) return false;
    return m[1] ? !MINE.test(m[1]) : end && m[0] === "が"; // 「残り1人が」は、「残り1人」を読んで消した後なので、「が」だけが残る
  });
};
const OTHERS = new RegExp(`(?:敵|相手|やつ|奴|機体?|${RIVAL})(?:たち|達)?(?:どうし|同士|だけ)[がでのは]?$|(?:ほか|他|別)の[^、。]*[がはの]$|(?:(?:誰|だれ)か|他機|以外(?:の(?:機体?|プレイヤー))?)(?:どうし|同士)?[がの]$`); // 「敵同士が一騎打ちの間は」。自分が戦っていない一騎打ちは無い
// 自分の様子だけを見る条件。「敵が円の外なら」「敵の電力が足りなければ」を、自分のこととして読まない
const OWN = ["outside_zone", "near_edge", "energy_below", "energy_above", "dash_short", "overheated", "heat_above", "heat_below", "missile_left"];
const OTHER = `(?:敵|相手|やつ|奴|${RIVAL}|(?:誰|だれ)か|味方|仲間|(?<!その)(?:他|ほか)(?:の[^、。がのもは]+|人|者|機)|(?<!特)別の[^、。がのもは]+|${NOT_US}(?:の[^、。がのもは]+)?|(?<!${SELF}の)(?:プレイヤー|プレーヤー))(?:の機体|たち|達)?`;
const FOE_OWN = new RegExp(`${OTHER}[がのも](?:先に|もう|すでに|既に)?$`), OTHER_HP = new RegExp(`(?:敵|相手|やつ|奴)の?(?:残り)?$|${OTHER}[がの](?:残り)?$`);
// 「大技が使える時を除いて」「時は別として」。条件の反対を表す言い方は無いので、文のどこにあっても読まない。「時は別の敵を狙う」は、例外の話ではない
const EXCEPT = /(?<!取り?)除(?:[いきくけ]|外)|[をは]のぞ[いきくけ]|(?<![特区個差])別(?:だ|です|扱い|枠|問題|物|もの|の話|として|とすれ|に(?:して|すれ|考え)|、|$)|(?:は|なら)別で|例外(?!なく|なし|無く|無し)/;
// 「大技が使える時は違うが、それ以外は逃げる」。条件の行動を書かないまま「それ以外は」と続く時、後ろの行動は、その条件の物ではない
const ELSE = /(?:(?:それ|これ|そ|こ)の?(?:以外|他|ほか)|(?:^|[、がどで])(?:他|ほか))(?:は|で|なら|の?(?:時|とき|場合))/;
const elseOnly = (after) => { const at = after.search(ELSE); return at >= 0 && (denied(after.slice(0, at)) || !findAction(affirm(after.slice(0, at)))); };
// 「残り2機になるまで」。なる前の話なので、なった時の条件として読まない。「HPが30以下になるまで減ったら」は、なった時の話
const DUE = /^(?:(?:[にと]?(?:なる(?!べく|ほど|はや)|出る)|が(?:来る|くる|訪れる|近づく))[^、。はにをま]{0,8}?(?:まで|(?<!目の)前|まえ|間際|のを待)|までは)(?!(?:減|削|けず|下が|上が|追い|やられ|ダメージ)[^、。]*?(?:たら|れば|なら|とき|時))/;
const BRINK = /^(?:直前|寸前|間際|手前|(?:少し|ちょっと)(?:前|まえ)|ぎりぎり|ギリギリ)/; // 「大技が使える時ギリギリまで」。「時は直前まで引きつけて」は、期限ではない
// 一騎打ちと大技の、すぐ後ろの打ち消し。「一騎打ちで」まで読んだ後の「なくなったら」や、「大技が使える時に」まで読んだ後の「なるまで」も見つける
const UNDONE = /^(?:では?|じゃ|[にはもがの])*(?:(?:な|無)(?:い|く|けれ|かった)|(?:あり)?ません|以外|まで|(?<=の)直?(?:前|まえ)|(?:なる|(?<=が)(?:来る|くる|訪れる))(?:まで|前|まえ))/;
// 「一騎打ちで」「一騎打ち中」のように、条件が言い終わっていない形。続きの「いられなくなったら」「終わったら」で、意味が逆になる。相手の話（「敵が見えなければ」）は、別の条件として読む
const OPEN = /(?:(?:打ち|対決)(?:で|に)?は|で|中|時|とき|間|うち|場合)$/, OFF = /^(?:(?!敵|相手|誰|だれ|見え|見つか|近|遠)[^、。])*?(?:(?:な|無)(?:い|く|けれ|かった)|ません|終わ|おわ)[^、。]*?(?:たら|れば|なら|とき|時|後|あと|間|うち|場合)/;
// 条件の言葉のすぐ前に付いている部分。「次の攻撃が（大技なら）」「格闘で（攻撃されたら）」「殴られて（HPが減ったら）」は、条件の主語や成り行きで、自分の行動ではない
//   条件を消した場所（cuts）ごとに、前の読点までを行動から外す。「次の攻撃が、大技なら」のように、主語の後に読点があれば、その前まで
//   「30秒まで」「終盤は」は、行動の途中にも入る言葉なので、前を外さない（「壁に隠れて30秒まで待つ」）
const HANGS = /(?:(?<![うくぐすつぬぶむるたいだ])が|[のはを])$/, ANYTIME = ["time_before", "time_after"], ARMS = ["melee", "missile"];
const leadAt = (s) => { const at = s.lastIndexOf("、") + 1; return at > 1 && HANGS.test(s.slice(0, at - 1)) ? s.lastIndexOf("、", at - 2) + 1 : at; };
function takeLeads(rest, cuts) {
  const leads = []; let own = rest, last = rest.length;
  for (const cut of [...cuts].sort((p, q) => q - p)) { const p = Math.min(cut, last); last = leadAt(own.slice(0, p)); leads.push(own.slice(last, p)); own = own.slice(0, last) + own.slice(p); }
  return { own, leads };
}
// 条件の前に書いた武器の話題。「ミサイルは敵が（射程に入ったら）撃つ」「ミサイルは必ず（敵が遠い時に）撃つ」のように、後ろに主語や「必ず」が続いても見つける
const ARM = "(?:ミサイル|爆弾|追尾弾|格闘|パンチ|近接|体当たり|タックル)", ARM_TOPIC = new RegExp(`^(?:(?!敵|相手|やつ|奴)[^、])*?(${ARM})(?:攻撃|戦|だけ|の(?:方|ほう)|に(?:関して|ついて))*([はもをで])、?(.*)$`);
const ARM_WAITS = new RegExp(`^${ARM}(?:攻撃|だけ)*[はもを](?:必ず|まず|なるべく|できるだけ|絶対に?|常に|いつも|基本的に|主に|すぐに?|とにかく)$`); // 「ミサイルは必ず、（敵が遠い時に撃つ）」。まだ行動を書き終えていない
// あってもなくても、する事が変わらない言葉。武器と打ち消しの間に入っても見失わないよう、外してから調べる
const ADVS = /必ず|かならず|(?<![一-龠々しこ])まず|なるべく|できるだけ|できる限り|可能な限り|絶対に?|常に|いつも|基本的に|基本は?|主に|すぐさま|すぐに?|ただちに|即座に|とにかく|ひたすら|ずっと|どんどん|ガンガン|がんがん|バンバン|しっかり|きちんと|ちゃんと|全力で|本気で|一気に|急いで|最優先で|優先して|優先的に|積極的に|徹底的に|思い切り|思いっきり|思い切って|素早く|すばやく|落ち着いて|慎重に|確実に|先に|さらに|もっと|もう(?!一)|また/g;
const plainly = (t) => t.replace(ADVS, ""), flatly = (t) => plainly(t).replace(/一切|決して|けっして|全く|まったく|もはや|あまり|極力|二度と|ほとんど/g, ""); // flatly は、打ち消しを強める言葉も外す
const NOT_USED = "(?:使わ|使用せ|撃た|打た|出さ|放た|頼ら|行わ|やら|せ|し)(?:ず|な(?:い|く))", PUT_AWAY = "(?:使用)?(?:やめ|止め|控え|ひかえ|禁止|避け|捨て|諦め|なし|無し|抜き|残し|温存|封印|[取と]ってお|節約|我慢)";
const SPARED = new RegExp(`^(?:${NOT_USED}|${PUT_AWAY})(?:し|て|で|に|よう|おい|おき|い[てる]|[、\\s])*(?:(?:敵|相手|やつ|奴)(?:の機体)?[がに]?、?)?$`); // 「ミサイルは温存して」「一切使わず」。その武器を使わない話
const AT_FOE = /^(?:(?:敵|相手|やつ|奴)(?:の機体)?[がに]?)?、?$/; // 武器の話題の後ろに来てよいのは、条件の主語だけ
const ARM_NAMED = new RegExp(`^(?:(?!敵|相手|やつ|奴)[^])*?${ARM}`), ARM_OFF = new RegExp(`${ARM}(?:攻撃)?[はを]?(?:${NOT_USED}|${PUT_AWAY})`);
const REFUSED = new RegExp(`^[、\\sばにはも]*(?:${NOT_USED}|(?:使用)?(?:禁止|封印|やめて|控えて))`); // 「格闘は（敵が遠い時は）せずに撃つ」
// 条件の言葉のすぐ後ろに残る、条件の終わりの形。「（円の外）にいたら」「（HPが30以下）になった時は」
const TAIL_OF = "(?:[ぁ-ん%側方減下落込切残近来過経状態程度以未満]){0,14}?(?:たら|だら|れば|なら|とき|時(?!間)|うち|間|場合|限り|次第|瞬間|途端|直?後(?!ろ|方)|あと|際|ば(?!ら)|(?<=[うくぐすつぬぶむるい])と(?![いよ良思きもこ]))(?:には?|は|だけ|のみ)?";
const USE = new RegExp(`^[、\\s]*(?:${TAIL_OF})?[ばにはの]?(?:(?:だけ|のみ)に?)?(?:使(?:う|え|用(?:する)?|って)|発射(?:する)?|放[つて]|飛ばす|出す|行う|やる|する|限る|限定|向かう|行く)?$`); // 武器の名前を話題にした時の、残りの言い方
// 武器が分かればその行動、どちらとも読めなければ null、話題でなければ undefined。「ミサイルを敵に（撃たれたら）」は、敵が撃つ話
// 使うとも使わないとも決められない言葉（「強いので」など）が続く時は、武器を推し量らず null にする
function armTopic(lead) {
  const m = lead.match(ARM_TOPIC); if (!m) return !ARM_NAMED.test(lead) || ARM_OFF.test(flatly(lead)) ? undefined : null;
  const [, arm, mark, tail] = m;
  if (SPARED.test(flatly(tail)) || (mark === "を" && /^(?:敵|相手|やつ|奴)(?:の機体)?に$/.test(tail))) return undefined;
  return mark !== "で" && AT_FOE.test(plainly(tail)) ? findAction(arm) : null; // 「格闘で（攻撃されたら）撃つ」と「ミサイルで（敵が遠い時に）攻撃する」は、見分けられない
}
// 行動を決める。「ミサイルは（敵が遠い時に）撃つ」「格闘は（敵が近い時）だけ」のように、先に話題として書いた武器は、行動の一部として読む
function actionOf(rest, cuts) {
  const { own, leads } = takeLeads(rest, cuts), act = (t) => findAction(affirm(t).replace(FLEEING, "")), plain = act(own); // 「逃げるやつは追う」の「逃げる」は、相手の様子で、自分の行動ではない
  if (plain && plain !== "shoot") return plain;
  const topics = leads.map(armTopic), arm = topics.includes(null) ? null : topics.find(Boolean);
  const held = act([...leads.filter((x) => /(?<!敵|相手|やつ|奴)[はを]、?$/.test(x) && !/(?:敵|相手|やつ|奴)が[^、]*を、?$/.test(x)), own].join("、")); // 「敵がミサイルを（撃ってきたら）」は、敵の行動
  const refused = REFUSED.test(flatly(own)), cut = refused || affirm(own) !== own.replace(IDIOM, ""); // cut は、何かをしない話が入っている時
  if (!plain) return cut || !USE.test(plainly(own)) ? undefined : held ?? (arm && /[^、\s]/.test(own) ? arm : undefined);
  if (arm === null || leads.some((x) => /で、?$/.test(x) && ARMS.includes(act(x)))) return undefined;
  if (refused) return plain;
  const named = arm ?? (ARMS.includes(held) ? held : undefined);
  return named && cut ? undefined : named ?? plain; // しないのが、話題の武器なのか別の事なのか、決められない
}

/* 読み切れたかの確認。言葉の一致は、知らない言葉を黙って飛ばす。飛ばした所に打ち消しや期限があると、反対の行動になる。
   そこで、行にする前に、残りなく読めたかを調べる。危ない言い方を数え上げるのではなく、読めた言い方だけを通し、1つでも分からなければ、読めなかったと知らせる。
   言葉を足す時は、意味を変えない言葉か、ほかの所で必ず見ている言葉だけを WORDS と STEMS に入れる */
// 1. 知っている言葉だけで書かれているか。漢字・カタカナ・英字の言葉を調べる。STEMS は、漢字が続かない時だけ（「中」と「止」を知っていても、「中止」は知らない）
//    「近寄」は、COND_WORDS で「敵が近い」と読む形の時だけ。「近寄りにくい時」「近寄りそうなら」は、知らない言葉のまま
const WORDS = new RegExp("近寄(?=られ(?:たら|れば|ると|た(?:時|とき))|って(?:きた|くる)(?:ら|(?:やつ|奴|敵|相手)(?:は|には|なら))|ったら|れば)|その場(?!合)|通常(?=射撃)|(?<=距離[をは]?)(?:[空開](?=け)|広(?=げ))|最終対決|一騎打|一対一|大技|一番|一気|一撃|一発|一人|二人|三人|四人|一切|対戦相手|対戦者|対戦|参加者|相手|敵|味方|仲間|自分|自身|自機|自慢|機体|全員|全弾|全速力|全力|全部|安全地帯|安全|円|外側|内側|中央|中心|真ん中|中距離|中間|遠距離|近距離|距離|左右|真横|横|後方|背後|正面|周囲|付近|方向|"
  + "射程圏|射程|電力|電池|体力|熱量|熱|追尾弾|爆弾|弾|壁際|壁|盾|秒|時間|開始|直後|直前|寸前|間際|最初|最後|最優先|最強|最終|優先的|優先|序盤|中盤|終盤|決勝|試合|勝負|展開|現在|渾身|得意|回目|発目|以上|以下|未満|以降|以内|以外|下回|上回|半分|満タン|十分|残量|状態|状況|場合|程度|瞬間|途端|次第|"
  + "射撃|攻撃|格闘|近接|接近|突撃|突進|突入|回避|反撃|追撃|迎撃|応戦|戦闘|連射|連打|連発|連続|乱射|集中|先制|奇襲|発射|発砲|索敵|探索|巡回|移動|待機|停止|後退|退避|退却|撤退|撃破|復帰|回復|出現|発見|警戒|準備|使用|可能|無理|元気|瀕死|体当|仕掛|仕留|目の前|"
  + "本気|絶対|基本的|基本|積極的|徹底的|慎重|冷静|素早|即座|確実|例外|容赦|遠慮|躊躇|本当|極力|禁止|厳禁|封印|温存|節約|我慢|不要|"
  + "ミサイル|ダッシュ|エリア|サークル|エネルギー|オーバーヒート|ピンチ|タイマン|ビーム|パンチ|タックル|プレイヤー|プレーヤー|エージェント|キャラ|ロボット|ロボ|ラスト|ゲージ|チャージ|アイテム|スピード|サイド|ジグザグ|ガンガン|バンバン|ボコボコ|ボコ|ギリギリ|ダメ|ヤバ|HP|OK|NG", "giu");
const STEMS = /(?<!\p{Script=Han})[戻帰近殴遠撃打探取拾逃回向隠離倒見来出急寄突込攻少狙切追減削失休当避動使持引先待入行飛残足弱低高多無強早速直下上中外内後前側方間時機体人発対次今他別誰奴俺私僕必常主即諦捨控抜溜貯迫受被狭小大縮過経超始終落危噛斬叩蹴決放詰集守耐構思押返走駆進退迎戦死負勝端縁止続浴目元真全合迷惜絶気射良](?!\p{Script=Han})/gu;
const strange = (t) => /[\p{Script=Han}\p{Script=Katakana}A-Za-z]/u.test(t.replace(WORDS, " ").replace(STEMS, " "));
// 2. 「〜まで」「〜する前」の期限を、読み残していないか。期限を表す条件は無いので、時刻・行き先・「倒れるまで撃つ」のほかは読まない
const LIMIT = /まで|迄|(?<=[うくぐすつぬぶむる])の?(?:直|寸|少し|ちょっと|すぐ)?(?:前|まえ)|直前|寸前|間際/;
const LIMIT_OK = new RegExp(["(?<!\\d)\\d+秒(?:に(?:なる)?|が?(?:た|経)つ)?の?(?:直|寸|少し|ちょっと)?前?(?:まで|に)?",
  "(?:\\d+(?:機|人|体)?|半分|以下|未満)(?:%|くらい|ぐらい|ほど)*(?:になる|に)?まで(?=[^、。]*?(?:減|削|けず|下が|落ち|追い|やられ|回復)[^、。]*?(?:たら|れば|なら|とき|時))",
  "(?:近く|そば|目の前)に?まで(?=来|き|寄|よ|近|引|接)", "(?:中央|中心|真ん中|中|内側|安全地帯|壁)(?:の(?:近く|そば|後ろ|横))?まで(?=(?:すぐに?|急いで|全力で)?(?:行|戻|もど|向|走|移|逃|退|下が|進|近|ダッシュ))",
  "最後まで|どこまでも|あくまで", "(?:直前|ぎりぎり|ギリギリ)まで(?=引き|ひき)", "(?:倒れる|倒す|たおれる|たおす|死ぬ|撃破する)まで(?=[^、。]*(?:撃|攻|殴|格闘|ミサイル|戦|追))"].join("|"), "g");
//    「敵が近づくのを待つ」も期限。待つ相手の動きを、自分の行動や条件として読まない。「敵を待つ」「撃つのをやめて待つ」は、ただ待つ話なので読む
const WAITS = new RegExp(["[うくぐすつぬぶむるたい](?:の|ところ?|こと|時|とき|瞬間)を(?!やめ|止め|控え|ひかえ|諦め|あきらめ)[^。]*?(?:待|ま[つちっ])", "[うくぐすつぬぶむるたい]の(?:は|も|だけ)?(?:待|ま[つち])",
  "(?<!敵|相手|やつ|奴|機体)を、?(?:じっと|その場で|止まって|壁に|壁で|隠れて|中央で)*待", "近づく(?:敵|相手|やつ|奴)を[^。]*?待",
  "(?:敵|相手|やつ|奴)(?:の機体)?[がのはも](?:(?!たら|れば|なら|とき|時|ので|のに)[^、。])*?[うくぐすつぬぶむるたい](?:の|ところ?|こと)を"].join("|"));
//    「または」でつないだ条件。1行の条件は「かつ」でしか重ねられない。分けて読めるのは eitherOf だけで、残りは読まない
//    「か」は、後ろに言葉が続く時だけ（「近いか大技が」）。「誰か」「しか残って」は、選ぶ話ではない。文の始めの「または」は、前の文とのつなぎ
const EITHER = /(?<!^)(?:または|もしくは|あるいは|それとも)|(?<!誰|だれ|どれ|何|なに|なん|どこ|どちら|いずれ|どっち|静|確|し|僅|わず|ほ|な|いつ|いくつ|明ら|ひそ|まさ|ば)か(?!無)(?=[、\s\dA-Za-z\p{Script=Han}\p{Script=Katakana}]|やば|やられ|だれ|そば)|(?:時(?!間)|とき|場合|うち)(?:とか|と|や|でも|も)(?=[^。]*?(?:時(?!間)|とき|場合|うち))|(?:時|とき|場合|たら|れば|なら|以下|以上|い|る)[・/|]|(?:どちら|いずれ|どっち)か(?:の(?:時|とき|場合)|なら|でも|が)|たり[^。]*?たり/u;
const ALL = "(?:全部|ぜんぶ|全弾|すべて|全て)"; // 「全部撃つ」は使う話。「全部は撃たない」は、いくつ使うのか分からない
// 3. 打ち消しの打ち消しや、「見つからず」のような条件の打ち消し、敵が撃つ話（「ミサイルを敵が撃ってきたら」）
const MUDDLED = new RegExp(`${ALL}は[^、。]*?(?:な[いく]|ず|ません)|(?:やめ|止め|控え|ひかえ)(?:な[いく]|ず)|(?:封印|禁止|温存)(?:せず|しな)|ないわけ|ない(?:こと|の)[はも]な|なくはな(?!ら)|(?:敵|相手|誰|だれ)[がも](?:見つから|見え|おら)ず|${ARM}(?:攻撃)?を(?:敵|相手|やつ|奴)が(?:撃|打|使|放|出|し)`);
// 4. 条件を1つ読めていても、読み残した条件が無いか。CLOSED は、終わりの形まで読んだ条件
const CLOSED = /(?:たら|だら|れば|なら|とき|時|うち|間|場合|から|は|に|だけ|と)、?$/, COND_END = new RegExp(`^${TAIL_OF}`);
const FEW = /しか[ぁ-ん残]*?な(?:い|かった|くな|けれ)/, TAIL_NOT = /な(?:い|けれ|かった|く)|(?<!必|ま)ず|[かがさたなばまらわ]ぬ|そう|にく/; // 「（残り2機）しかいなくなったら」は、打ち消しではない
const UNREAD = /(?<!始まっ|はじまっ|開始し)(?:たら|だら)(?![なずぬ]|いい|良い|よい)|(?<!でき|なけ)れば(?!いい|良い|よい)|(?<!例|たと)[えけげせてねべめ]ば(?!いい|良い|よい)|なら(?!ば?ない|[ずべぶ])|(?:[いるたな]|(?<![とそ])の)(?:時(?!間)|とき|うち|間|場合|瞬間|途端|たび|度|限り|際)|次第|[たの]直?後(?!ろ|退|方)|(?<=[たの])あと|[てで]から|(?<!や|あい|そい)[うくぐすつぬぶむるい]と(?![いよ良思きもこなのっ])/;
const STATE = /射程|(?:HP|体力|電力|エネルギー|電池|熱量|熱)[がのはにも]/i, WEAK_HP = /(?:残り)?(?:HP|体力)[がの](?:一番|最も)?(?:低い|少ない|減った|減っている)(?=敵|相手|やつ|奴)|(?:HP|体力)の回復/gi;
const GIVE_UP = /^[、\s]*(?:もし)?(?:弾|無理|だめ|ダメ|でき|撃て)[^、。]*?(?:なら|たら|れば|とき|時)は?/; // 「無理なら」。前の文を受ける言い方なので、読み残しではない
// 5. どの敵の話か。「大技を撃つつもりの敵」「ミサイルを撃つ敵」「（HPが30以下）の敵」を、ただの敵として読まない
const KNOWN_FOE = /(?:(?:近く|遠く|目の前|そば)に(?:いる|来た|きた)|弱(?:った|ってい?る)|(?:撃って|攻撃して|殴って|近づいて|寄って|向かって|攻めて)(?:きた|くる|来た|来る)|見え(?:る|た|ている)|見つけた|減った|減っている)(?=敵|相手|やつ|奴)/g;
const KNOWN_MOD = /(?:逃げ(?:る|てい?る|ていく|た)|近い|近くの|遠い|遠くの|(?:近く|遠く|目の前|そば)にいる|目の前の|弱った|弱ってい?る|弱い|(?:^|[、\s])(?:その|この|他の|ほかの|別の))$/;
const SOME_FOE = /(?:[うすつぬぶむるた]|そうな|(?:つもり|予定|準備中|構え)の)(?:敵|相手|やつ|奴)/, TIED = /^[ぁ-ん側]{0,8}(?<=[のいるたな])(?<!^[そこあど]の)(?:敵|相手|やつ|奴)/;
const FOE_ARM = /(?:敵|相手|やつ|奴)(?:の機体)?[のが](?:次の|強い)?(?:攻撃|ミサイル|格闘|射撃|ビーム|弾)(?!を(?:避|よけ|かわ))/; // 「敵の攻撃から逃げる」の「攻撃」は、自分の行動ではない
// 大技を撃つのは、条件を全部書いた後の、文の終わりの行動の時だけ。「大技を撃つために近づく」は読まない
const OWN_SUPER = /^大技[をで](?:目の前の|近くの|近い|一番|弱った|弱い|別の|他の|その|敵|相手|やつ|奴|機体|[をにへの、])*(?:撃|打|出|放|当て|決め|狙|攻撃|格闘|殴|叩|倒|ぶ)(?:つ|とう|ちまく|ち続け|ち込|ちのめ|に行く|っ放|っ飛ば|っとば|っぱな|ん殴|て|す|し|せ|る|う|え|っ|け|む|ろ|よ|ね|ぞ|だけ|のみ)*(?:、|$)/;
// 6. 名前の出た武器を、使うと言い切っているか。「格闘を封印」「格闘より」「格闘の代わりに」のように、使うと分からない続き方は読まない
const NAMED = /(?:ミサイル|爆弾|追尾弾|格闘|パンチ|近接|体当たり|タックル|射撃|攻撃|ビーム|ダッシュ|突撃|回避)+/g;
const DOES = new RegExp("^(?:" + ALL + "(?=[をもで]?(?:[撃打][つてちとっ]|発射|放[つてっ]|使[うえいっ]|ぶっ放|ぶっぱ|出[すしせ]))|(?:敵|相手|やつ|奴)との(?=距離)|攻撃|戦|だけ|のみ|ばかり|中心|主体|一択|優先|から|一番|(?:最も|近い|近くの|遠い|遠くの|目の前の|弱った|弱い|(?:HP|体力)[がの](?:低|少な)い|別の|他の|その)(?=[^、]{0,8}(?:敵|相手|やつ|奴))|敵|相手|やつ|奴|機体|[はをもでにのへ、\\s])*(?:$|戦(?:う(?!の)|え(?=$|、|よ)|おう)|撃|打|使|発射|放|飛|出|ぶ[っちん]|ボコ|かま[すし]|する|し(?!な)|せよ|やる|やれ|やっ|行|いく|狙|当て|あて|決め|続け|仕掛|攻|倒|叩|たた|殴|蹴|斬|噛|浴び|離|逃|近(?:づ|寄)|詰|突|距離|下が|避|よけ|かわ|横|左右|後ろ|戻|もど|向|隠|回|追|移動|接近|中|円|壁|安全|エリア|取|止ま|動|入|反撃|連射|連打|連発|乱射|だ(?:$|[よねぞ])|です|寄|迎|走|急|射)", "i");
const WEAPONS = [/格闘|パンチ|近接|体当たり|タックル|殴|噛|斬/, /ミサイル|爆弾|追尾弾/, /射撃|ビーム|発砲/]; // 2種類が残ったら、どちらを使うのか決められない
// 7. する事だけを残した後に、打ち消し・見せかけが残っていないか
const NEG_OK = /(?:少|危|あぶ|動か|うごか|しか)ない|なく(?:ちゃ|ては?)(?=だめ|ダメ|駄目|いけ|なら)|なくちゃ|捨て身/g;
const NEG_LEFT = /ない|なく|ず(?!っと|つ|ら|る|れ)|[かがさたなばまらわ]ぬ|やめ|止め|控え|ひかえ|禁止|厳禁|封印|諦め|あきらめ|捨て|なし(?!て)|無し|抜き|温存|我慢|NG|ふり|つもり|見せかけ|みせかけ|たまに|ときどき|かわりに|代わり|(?:格闘|射撃|ミサイル)戦?[はを]?(?:避け|よけ)て(?=.)/;
function sure(clause, rest, cuts, open, spot, action, goesOn) {
  if (strange(clause) || LIMIT.test(clause.replace(LIMIT_OK, "")) || MUDDLED.test(clause) || WAITS.test(clause) || EITHER.test(clause)) return false;
  if (clause.includes("通常") && /大技|一騎打|最終対決/.test(clause)) return false; // 大技がたまっている時の射撃は、必ず大技になる。「大技が使えるなら通常射撃」は、できない
  if (rest.slice(0, Math.max(0, spot)).includes("大技") || [...rest.matchAll(/大技/g)].some((m) => !OWN_SUPER.test(plainly(rest.slice(m.index))))) return false;
  if (goesOn) rest = rest.replace(GIVE_UP, (x) => "、".repeat(x.length)); // cuts の場所がずれないように、長さは変えない
  for (const p of [...new Set(open)].sort((x, y) => y - x)) { // 読めた条件の、終わりの形を外す
    const after = rest.slice(p + 1), tail = after.match(COND_END)?.[0] ?? "";
    if ((!tail && TIED.test(after)) || TAIL_NOT.test(tail.replace(FEW, ""))) return false;
    rest = rest.slice(0, p + 1) + after.slice(tail.length); cuts = cuts.map((q) => (q > p ? q - tail.length : q));
  }
  const left = plainly(rest.replace(IDIOM, "").replace(ELSE, "、"));
  if (UNREAD.test(left) || STATE.test(left.replace(WEAK_HP, "")) || SOME_FOE.test(left.replace(FLEEING, "").replace(KNOWN_FOE, ""))) return false;
  const own = affirm(takeLeads(rest, cuts).own).replace(FLEEING, ""), said = own.replace(KNOWN_FOE, ""), flat = plainly(said), was = findAction(own);
  if (was && was !== findAction(said)) return false; // 「攻撃してきた敵から離れる」の「攻撃」を、自分の行動として読んでいた
  if ([...flat.matchAll(NAMED)].some((m) => !DOES.test(flat.slice(m.index + m[0].length))) || WEAPONS.filter((re) => re.test(flat)).length > 1) return false;
  // 距離の話と、動く向きが合っているか。どちら向きか分からない「距離」が残ったダッシュも読まない
  const away = action === "dash_away" || action === "retreat", near = action === "dash_in" || action === "approach";
  if ((away && CLOSE_IN.test(flat)) || (near && WIDEN.test(flat))) return false;
  if (action.startsWith("dash") && /(?<![近遠中])距離/.test(away ? flat.replace(WIDEN, "") : near ? flat.replace(CLOSE_IN, "") : flat)) return false;
  return !NEG_LEFT.test(flat.replace(NEG_OK, "")) && !(ATTACKS.includes(action) && FOE_ARM.test(flat));
}
// 敵が近づく先が、自分ではない時。「敵が近い」は自分との距離だけを見るので、「敵が回復アイテムに近寄ってきたら」「敵が壁の近くに来たら」は読まない
//   GOAL は「〜に（敵が）（ダッシュで）近寄って」の「〜」。自分の周りを指す言葉（HERE）でなければ、ほかの場所や機体の話
const FOE_ONE = "(?:敵|相手|やつ|奴)(?:の機体)?", ME = `(?:${SELF}|この機体|ここ)(?:の(?:機体?|ロボ(?:ット)?|方|ほう))*側?`;
const NEAR = "(?:かなり|とても|すごく|少し)?(?:近く|そば|目の前|真?横|後ろ|背後|正面|周囲|近距離|接近戦?|近接(?:距離|戦)?|近い(?:距離|ところ))";
const HERE = new RegExp(`^(?:.*(?:ず|よう|ため|うち|時|とき|場合|次|急|的|次第|最初|最後|以内|以降|直後)|${ME}|(?:(?:${ME}|${FOE_ONE})[がとの]?)?${NEAR})?$`);
const GOAL = new RegExp(`([^、。\\sがはもをでてにへ]*)(?:にまで|に|へ|まで)(?:も|は|だけ)?(?:${FOE_ONE}[がはも])?(?:(?!隠れ|待っ|止ま|戻|い[てる])[^、。がにへ]*?(?:ながら|つつ|[っいん][てで]|で))?(?=近|寄|詰|接近|来|き[たて]|く[るれ]|い[るたれ])`, "g");
const NEAR_IT = new RegExp(`(?<!${SELF}(?:の機体?)?|${FOE_ONE})の$`), NEAR_THING = /(?:近く|そば|目の前|近い)の(?!時|とき|場合|うち|間|なら|だ|敵|相手|やつ|奴|機体|プレイヤー|ロボ|距離|方|ほう)/;
const TO_THING = /(?:回復|アイテム|中央|中心|真ん中)(?!し|中|から|で)[^、。はが]*?(?:近寄|近づ|寄って|接近|来|きた)/; // 「回復アイテムめがけて近寄って」「回復を取ろうと近寄って」
function elsewhere(text, before) {
  const lead = plainly(before.replace(SAID, "").replace(/^.*[、\s]/, "")), full = (/^[、\s]/.test(text) ? plainly(text.slice(1)) : lead + plainly(text)).replace(/もし(?!くは)/g, "");
  if (NEAR_THING.test(text) || TO_THING.test(full) || (/^(?:近く|そば|目の前)/.test(text) && NEAR_IT.test(lead))) return true;
  const byFoe = /^(?:近寄ら|近づか|詰め寄ら|詰めら)れ/.test(text); // 「敵に近寄られたら」の「敵に」は、近づく先ではない
  return [...full.matchAll(GOAL)].some(([, to]) => !HERE.test(to) && !(byFoe && /(?:敵|相手|やつ|奴|機体|プレイヤー)$/.test(to)));
}
// 読めた条件そのものが、書いた人の考えと違う時。「HPが低い敵がいたら」の HP は自分の物ではなく、「残り30秒」「30秒になったら」は、開始30秒までの話ではない
function misfit(c, text, before, after) {
  if ([...OWN, "hp_below", "hp_above"].includes(c.kind) && /敵|相手|やつ|奴/.test(text)) return true;
  if (/^(?:近寄ら|近づか|詰め寄ら|詰めら)れ/.test(text) && FOE_OWN.test(before.replace(/(?:敵|相手|やつ|奴)に$/, ""))) return true; // 「味方が敵に近寄られたら」は、自分の話ではない
  if (c.kind === "enemy_close" && elsewhere(text, before)) return true;
  if (/^(?:敵|相手|やつ|奴)/.test(text)) { const b = plainly(before); if (/[うくぐすつぬぶむるたいなの]$/.test(b) && !KNOWN_MOD.test(b)) return true; }
  const after0 = /(?:開始|始まって|はじまって)(?:から|して)?$/.test(before), alone = !/[^、\s]/.test(before) || after0;
  if (c.kind === "time_after") return /秒(?:後|経ったら|たったら)/.test(text) && !text.startsWith("開始") && !alone; // 「敵が見えたら3秒後に」
  if (c.kind !== "time_before") return false;
  if (/(?:残り|のこり|最後の?|ラスト|あと|終盤の?)$/.test(before) || (!/最初|まで|以内|は$/.test(text) && /^[^、。]{0,8}?(?:たら|だら|れば|なら|時|とき|後)/.test(after))) return true;
  return !/最初|開始|まで|以内/.test(text) && !alone && !/^[^、。]{0,6}?(?:まで|前)/.test(after); // 「敵が見えたら3秒待つ」
}
// loose は、行の区切りを決める時だけ使う。読み切れない文でも、そこで文が終わっていれば、次の行とつながない
function readClause(clause, prev, loose = false) {
  if (EXCEPT.test(clause)) return null;
  let rest = clause.replace(FOE_HP_GAP, "$1$2$3").replace(MIDDLE, "射程内"), cuts = [], open = [], spot = -1; const when = []; // open は終わりの形が残っている条件、spot は最後の条件の場所
  for (const [re, make, not] of COND_WORDS) {
    const m = rest.match(re);
    if (!m) continue;
    // 「残っていなければ」を「残っている」と読むと、書いた人の考えと逆に動く。言い換えられない打ち消しは、読まずに知らせる
    const before = rest.slice(0, m.index), after = rest.slice(m.index + m[0].length);
    if (NOT_NEXT.test(after) || (!not && NOT_IN.test(m[0].replace(/少な|危な|あぶな/g, "")))) return null;
    const c = make(m);
    if (/^(?:enemy_(?:close|far|visible)|in_range)$/.test(c.kind) && m[0].includes("大技")) return null; // 「敵が近くて大技を撃つなら」。自分の大技の条件は先に読んで消してあるので、残っているのは読めない話
    if (elseOnly(after)) return null;
    if (c.kind !== "time_before" && DUE.test(after)) return null; // 「30秒になるまで」は、time_before のとおり
    if (["duel", "super_ready"].includes(c.kind) && (UNDONE.test(after) || (OPEN.test(m[0]) && (OFF.test(after) || BRINK.test(after))) || notMine(before, c.kind === "duel"))) return null;
    if (c.kind === "super_ready" && (foesTurn(before) || THEIRS.test(after))) return null;
    if ((c.kind === "duel" && OTHERS.test(before)) || (OWN.includes(c.kind) && FOE_OWN.test(before))) return null;
    // 相手のHPの話で、上の「〜以下」に当てはまらなかった物。自分のHPとして読まず、条件なしの行にもせず、読めなかったと知らせる
    if (["hp_below", "hp_above"].includes(c.kind) && (FOE_HP.test(m[0]) || OTHER_HP.test(before))) return null;
    if (!loose && misfit(c, m[0], before, after)) return null;
    if (!when.some((x) => x.kind === c.kind)) when.push(c);
    // 「次の攻撃が大技なら」の「次の攻撃が」は、条件の一部として一緒に消す
    const bare = before.replace(/、$/, ""), head = c.kind === "super_ready" && WHICH.test(bare) ? bare.replace(WHICH, "") : before, end = m.index + m[0].length;
    const shift = (p) => (p >= end ? p - end + head.length + 1 : Math.min(p, head.length));
    cuts = cuts.map(shift); open = open.map(shift); spot = Math.max(shift(spot), head.length);
    if (!ANYTIME.includes(c.kind)) cuts.push(head.length);
    if (!CLOSED.test(m[0])) open.push(head.length);
    rest = `${head}、${after}`;
  }
  if (FOE_HP.test(rest) && /(?:間|うち|場合)(?:は|に|だけ|、|$)/.test(rest)) return null; // 「敵のHPが多い間は」
  if (LEFT.test(rest) || THEIR_SUPER.test(clause)) return null;
  // 「できなければ撃つ」は、前の文の続き。それ以外で「〜なければ」が残ったら、条件が分からない
  const goesOn = prev && /^(?:もし)?(?:電力|エネルギー|電池|弾|熱|無理|だめ|ダメ|でき|撃て)/.test(clause);
  if (!goesOn && !/^[、\s]*(?:(?:敵|相手|誰|だれ)[もがは]?)?(?:見え|見つから|い)な/.test(rest) && /な(?:ければ|かったら)(?!なら|いけ|だめ|ダメ)|ない(?:とき|時|なら|間)/.test(rest)) return null;
  // 「格闘しない」を格闘と読むと、書いた人の考えと逆に動く。「攻撃せずに離れる」は、離れる方だけを読む
  const action = actionOf(rest, cuts), whole = rest;
  rest = affirm(rest); if (denied(rest)) return null;
  if (!when.length && VAGUE_FOE.test(rest)) return null; // どの相手か分からないまま読むと、全部の相手への行になる
  if (!action || (!loose && !sure(clause, whole, cuts, open, spot, action, goesOn))) return null;
  // 「電力が足りなければ格闘する」「無理なら撃つ」は、前の文の条件を引き継ぐ
  if (goesOn && when.every((c) => ["energy_below", "dash_short", "overheated"].includes(c.kind))) {
    for (const c of prev.when) if (c.kind !== "always" && !(POWER.includes(c.kind) && when.some((x) => POWER.includes(x.kind))) && !when.some((x) => x.kind === c.kind)) when.push(c);
  }
  if (!when.length && UNKNOWN_COND.test(rest)) return null; // 条件が分からないまま「いつでも」にすると、書いた人の考えと逆に動く
  const has = (k) => when.some((c) => c.kind === k); if (has("no_enemy") && SEES.some(has) || (has("enemy_close") && has("enemy_far"))) return null; // 両方は同時に起きない
  const rule = { when: when.length ? when : [{ kind: "always" }], do: action, source: clause };
  if (/離れ(?:ながら|つつ)|下がりながら|逃げながら|引き撃ち/.test(clause)) { rule.move = "away"; if (["retreat", "dash_away"].includes(action)) rule.do = "shoot"; }
  else if (/近づきながら|詰めながら/.test(clause)) { rule.move = "close"; if (action === "approach") rule.do = "shoot"; }
  else if (/横に(?:動|移動)|回り込み/.test(clause)) rule.move = "side";
  else if (/止まって|その場で(?:撃|射)/.test(clause)) rule.move = "stop";
  if (/(?:撃って|攻撃して)きた(?:敵|相手)/.test(clause) && !when.length) rule.when = [{ kind: "enemy_visible" }];
  if (/(?:弱|HPが(?:低|少)|体力が(?:低|少)|HPの低|瀕死)[^、。]*(?:敵|相手|やつ|奴)|(?:敵|相手)[^、。]*弱/i.test(rest) || WEAK_ONE.test(clause)) rule.target = "weak";
  else if (/(?:撃って|攻撃して)きた(?:敵|相手)|反撃/.test(clause)) rule.target = "attacker";
  return rule;
}

// 「大技が使える時または敵が近い時は格闘する」を、同じ行動の2行に分ける。条件は「かつ」でしか重ねられないので、1行のままでは、両方がそろうまで動かない
//   どちらも1つの条件として読み切れて、行動が同じになる時だけ。それ以外は null を返し、読めなかったと知らせる
const OR_SPLIT = /^(.+?(?:たら|れば|なら|とき|時(?!間)|場合))(?:に?は|に)?、?(?:または|もしくは|あるいは|か)、?(.+)$/, AFTER_COND = /^.*(?:たら|れば|なら|とき|時(?!間)|場合)(?:に?は|に|だけ|のみ)*、?(.+)$/;
function eitherOf(clause) {
  const [, left, right] = clause.match(OR_SPLIT) ?? [], act = right?.match(AFTER_COND)?.[1];
  if (!act) return null;
  const first = readClause(`${left}、${act}`, null), rest = eitherOf(right) ?? [readClause(right, null)];
  if ([first, ...rest].some((r) => !r || r.when.length !== 1 || isAlways(r) || r.do !== first.do || r.move !== first.move || r.target !== first.target)) return null;
  // 「敵のHPが30以下の時または電力が足りない時は」。だれの電力か分からない
  if (/(?:敵|相手|やつ|奴)の/.test(left) && rest.some((r) => [...OWN, "hp_below", "hp_above"].includes(r.when[0].kind))) return null;
  return [first, ...rest].map((r) => ({ ...r, source: clause }));
}

// 「勝てそうな時だけ」のように、条件らしいのに読み取れなかった所。「始まったら」「できれば」は、条件がないのと同じに扱う
const UNKNOWN_COND = /(?<!始まっ|はじまっ|開始し)(?:たら|だら)(?!な)|(?<!でき|なけ)れば|なら(?!ば?ない)|そうな(?:時|とき)|(?:い|る|た|な|の)(?:時|とき|うち)(?:は|に|だけ|、|$)/;
const HAS_COND =/(?:たら|れば|なら|とき|時|以外|まで|以降|(?:やつ|奴)に?は|うちは|(?:(?:遠く|近く|目の前|そば)(?:の|にいる)|近い|遠い|離れた|離れてい?る|弱った|弱ってい?る|瀕死の)(?:敵|相手)(?:は|には))/;
// 改行は文の終わりとして扱う。ただし「円の外なら（改行）戻る」「止まって（改行）撃つ」のように、続きがある所では次の行へつなぐ
const GOES_ON = /(?:て|で|ながら|つつ|たら|れば|なら|とき|時|[はがをにへと、])$/;
// 条件が読めなくても、行動まで書き終えている行。次の行とつなぐと、書いた人の考えと違う1行になる
const wrote = (s) => { const after = s.match(/^.*(?:たら|れば|なら|とき|時|間|うち|場合)(?:は|に)?、?(.+)$/); return after ? !!findAction(after[1]) : /[るつくぐぬすうぶむ]$/.test(s) && !!findAction(s); };
const PAUSE = /(?:(?<!必)ず|なく)$/; // 「攻撃せず（改行）離れる」は続き。次の行に条件があれば（「逃げず（改行）敵が近ければ格闘する」）、別の文
function* sentences(text) {
  for (const s of text.split(/[。;！!]+/)) {
    let now = "", joined = 0;
    for (const line of s.split("\n").map((x) => x.trim()).filter(Boolean)) {
      const next = now && !/(?:て|で|、|ながら|まま|つつ)$/.test(now) && readClause(line, null, true);
      if (next && (PAUSE.test(now) ? !isAlways(next) : readClause(now, null, true))) { yield now; now = ""; joined = 0; } // 次の行だけで「条件 → 行動」になっている
      now += line; // つなぐのは4行まで。長い文を何度も読み直して、時間がかかりすぎないようにする
      if (++joined >= 4 || (!GOES_ON.test(now) && !PAUSE.test(now) && (NEVER.test(now) || wrote(now) || readClause(now, null, true)))) { yield now; now = ""; joined = 0; } // 「格闘しない」は、次の行とつながない
    }
    if (now) yield now;
  }
}
export const wordRules = (text) => readWords(text).rules;
// missed は、行動に直せなかった文。画面で「使われません」と知らせる
export const readWords = (text) => readAll(text, false);
function readAll(text, loose) {
  const rules = [], missed = []; let prev = null; // すぐ前の文が読めなかった時は、もっと前の文の条件を引き継がない
  for (const sentence of sentences(zen(String(text ?? "")).slice(0, MAX_TEXT * 2))) {
    const parts = sentence.replace(/^\s*(?:\d+[.)、:]|[・\-]|\d{1,2}(?!\d|\s*(?:秒|対|機|体|人|%|割|発|つ|以)))\s*/, "").split("、").map((x) => x.trim()).filter(Boolean);
    // 「近ければ殴る、遠ければ撃つ」のように、行動の後に次の条件が続く所で分ける
    const clauses = []; let now = "";
    for (const p of parts) {
      // 「次の攻撃が、」「ミサイルは、」は、まだ行動を書き終えていない。「撃たず、」は、しない事を書き終えている。ただし「それ以外は」が続く時は、分けると「いつでも」になってしまう
      const left = now.replace(/[^、]*(?:たら|れば|なら|とき|時)は?、?/g, ""), hangs = ARM_WAITS.test(left) || (HANGS.test(left) && (left === now || !left.endsWith("を")));
      const done = !hangs && (left !== now && denied(left) ? !ELSE.test(p) : findAction(left));
      if (done && HAS_COND.test(p)) { clauses.push(now); now = p; } else now = now ? `${now}、${p}` : p;
    }
    if (now) clauses.push(now);
    for (const c of clauses) {
      const both = loose ? null : eitherOf(c); if (both) { rules.push(...both); prev = null; continue; } // 次の「無理なら」が、どちらの条件を引き継ぐのか決められない
      prev = readClause(c, prev, loose); if (prev) rules.push(prev); else missed.push(c);
    }
  }
  // 条件が多すぎて使えない行と、10行からあふれた行も、使われない文として知らせる
  const good = rules.filter((r) => { const ok = cleanRules([r]).length; if (!ok) missed.push(r.source ?? ""); return ok; });
  return { rules: cleanRules(good), missed: tidy([...missed, ...good.slice(MAX_RULES).map((r) => r.source ?? "")]) };
}
const tidy = (list) => [...new Set(list.map((x) => x.trim()).filter((x) => [...x].length > 1))].slice(0, 40).map((x) => [...x].slice(0, 60).join(""));
export const isAlways = (r) => r.when.every((c) => c.kind === "always");
// 行ごとに、いつも先に当てはまってしまう上の行の番号（なければ -1）。戦わせる前に、書いた順番の間違いを知らせる
//   敵が見えている時の行動は、「敵が見えたら」と書いていなくても、見えている時にしか動かない
const SEES = ["enemy_close", "enemy_far", "in_range", "enemy_hp_below"], ACTS = ["shoot", "melee", "approach", "retreat"];
const facts = (r) => { const w = r.when.filter((c) => c.kind !== "always"); return ACTS.includes(r.do) || w.some((c) => SEES.includes(c.kind)) ? [...w, { kind: "enemy_visible" }] : w; };
const implies = (c, d) => (c.kind === d.kind ? c.value === undefined || (/below|before|at_most/.test(c.kind) ? c.value <= d.value : c.value >= d.value) : c.kind === "enemy_close" && d.kind === "in_range") || (c.kind === "outside_zone" && d.kind === "near_edge");
//   撃つ・格闘は、過熱している間は実行できず、下の行へ進む。下の行が攻撃でなければ、使われる時があるので知らせない
//   ただし過熱中の熱は100なので、「熱が50以下なら」のような行は、過熱中にも使われない
const cool = (r) => r.when.some((c) => c.kind === "heat_below" && c.value < 100);
//   「近づく」は、近づき終わると下の行へ進む。遠い時だけの行には、順番が回ってこない
const runs = (up, r) => up.do === "approach" ? r.when.some((c) => c.kind === "enemy_far") : !ATTACKS.includes(up.do) || ATTACKS.includes(r.do) || cool(r);
export const shadowed = (rules) => rules.map((r, j) => rules.slice(0, j).findIndex((up) => (ACTS.includes(up.do) || ["wait", "go_center"].includes(up.do)) && runs(up, r) && facts(up).every((d) => facts(r).some((c) => implies(c, d)))));
// 足す文は、「それ以外は〜」の前に入れる。後ろに足しても、順番が回ってこない
export function insertPlan(text, phrase) {
  const last = readAll(text, true).rules.find((r) => isAlways(r) && r.source), at = last ? text.lastIndexOf(last.source) : -1;
  if (at < 0) return `${text.trimEnd()}${text.trim() ? "\n" : ""}${phrase}`;
  const before = text.slice(0, at).trimEnd(); return `${before}${before ? "\n" : ""}${phrase}\n${text.slice(at)}`;
}
// AI が読み取った時に、どの行の元にもなっていない文
export function unusedText(text, rules) {
  const flat = (x) => x.normalize("NFKC").replace(/[\s、。！!？?「」]+/g, ""), used = rules.map((r) => flat(r.source ?? "")).filter(Boolean);
  if (used.length < rules.length) return []; // 元の文が分からない行があるなら、決めつけない
  return tidy(text.split(/[。！!？?\n]+/).filter((s) => { const x = flat(s); return x && !used.some((u) => u.includes(x) || x.includes(u)); }));
}
