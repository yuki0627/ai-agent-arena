// 作戦の形。日本語の作戦文は、この形（基本の構え＋「〜の時に〜する」の一覧）に変えてから兵士に渡す。
// 変えるのは Claude（src/ai.js）。キーが無い時や失敗した時は、下の planFromWords が言葉の一致で変える。
import { RULES } from "./rules.js";

export const LIMITS = { name: 16, strategy: 400, rules: 8, summary: 60, unread: 3, unreadText: 60 };

export const STANCE = { attack: "攻める", balanced: "様子を見ながら進む", defend: "守りを固める", camp: "動かずに守る" };
export const FORMATION = { line: "横に広がる", flank: "半分が横から回り込む", together: "まとまって動く" };
// 回り込む時に通る側。画面で見た右と左で、青も橙も同じ。前に保存した作戦には無い（any とみなす）
export const ROUTE = { any: "横から", right: "右から", left: "左から", both: "左右から" };
export const FOCUS = { near: "近い敵", weak: "弱った敵", moving: "走っている敵" };
// value を使う条件は、[説明, 最小, 最大, 省いた時の値]
export const WHEN = {
  start: { text: () => "始まったらすぐ" },
  time_after: { text: (v) => `${v}秒たったら`, range: [1, 119, 30] },
  time_left: { text: (v) => `残り${v}秒になったら`, range: [1, 119, 40] },
  allies_at_most: { text: (v) => `味方が${v}人以下になったら`, range: [1, 4, 2] },
  enemies_at_most: { text: (v) => `敵が${v}人以下になったら`, range: [1, 4, 2] },
  losing: { text: () => "負けている時" },
  winning: { text: () => "勝っている時" },
  enemy_cluster: { text: (v) => `敵が${v}人以上かたまったら`, range: [2, 5, 2] },
  enemy_dug_in: { text: () => "敵が物陰から動かない時" },
  enemy_close: { text: () => "敵が近づいてきたら" },
  under_fire: { text: () => "激しく撃たれたら" },
};
export const DO = {
  frag: "手榴弾を投げる", smoke: "煙幕を使う", wall: "土のうを積む",
  attack: "攻めに切り替える", balanced: "様子見に切り替える", defend: "守りに切り替える",
  flank: "横から回り込む", together: "集まって動く", line: "横に広がる",
};

// rules の auto は、本人が書いていない決まり（使いどころを自動で選んだ道具など）の印。
// unread は、本人の作戦文のうち、兵士に伝えられなかった部分
export const DEFAULT_PLAN = {
  summary: "物陰を使い、少しずつ前へ出る", stance: "balanced", formation: "line", route: "any", focus: "near", retreatHp: 1, snipe: true,
  rules: [
    { when: "enemy_cluster", value: 2, do: "frag", times: 3, auto: true },
    { when: "under_fire", value: 0, do: "smoke", times: 2, auto: true },
    { when: "time_after", value: 8, do: "wall", times: 1, auto: true },
    { when: "time_left", value: 45, do: "attack", times: 1, auto: true },
  ],
  unread: [],
};
// 練習プログラムの作戦。道具は少なめで、狙い撃ちもしない
export const PROGRAM_PLAN = {
  ...DEFAULT_PLAN, summary: "決まった動きをする練習相手", snipe: false,
  rules: [{ when: "enemy_dug_in", value: 0, do: "frag", times: 2 }, { when: "time_after", value: 20, do: "wall", times: 1 }, { when: "time_left", value: 40, do: "attack", times: 1 }],
};

const int = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback);
// Claude の返事は、選択肢の大文字・小文字が違うことがある
const pick = (table, v, fallback) => { const k = typeof v === "string" ? v.trim().toLowerCase() : ""; return Object.hasOwn(table, k) ? k : fallback; };

// 改行・制御文字・見えない文字を除く
const tidy = (v) => (typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim() : "");
const cut = (text, n) => [...text].slice(0, n).join("").trim();
// 比べる時だけ、全角・半角の違いをそろえる（1文字ずつ変えるので、位置はずれない）
const same = (text) => [...text].map((c) => { const n = c.normalize("NFKC"); return n.length === c.length ? n : c; }).join("");

// 伝わらなかった文は、本人の作戦文の中にある部分だけを、本人が書いたとおりの文字で残す
function checkUnread(list, text) {
  const all = tidy(text), key = same(all), out = [];
  for (const item of list) {
    const want = same(tidy(item)), at = /[\p{L}\p{N}]/u.test(want) ? key.indexOf(want) : -1;
    const part = at < 0 ? "" : cut(all.slice(at, at + want.length), LIMITS.unreadText);
    if (part && !out.includes(part) && out.length < LIMITS.unread) out.push(part);
  }
  return out;
}
// 「敵が近づいたら撃つ」「見えたら撃つ」。兵士は、撃てる敵をもともと自動で撃つので、命令にはせず、伝わったとみなす。
// 「近づくまで撃たない」「引きつけてから撃つ」「一斉に撃つ」は、そのとおりにはならないので、当てはめない
const FIRE = /^(?!.*な[いかけくし])(?:(?:敵|相手)[がも][^、。]{0,6}?(?:近づ|近付|接近|寄って|来|見え|出て)[^、。]{0,3}?(?:たら|れば|[るた]時|[るた]とき|次第|[るく]と)[はに]?、?)?(?:(?:敵|相手)を)?(?:すぐに?|どんどん|必ず|自動で)?(?:(?:敵|相手)を)?撃(?:つ|て|って|とう|ちます|ち返す)[よね。!]*$/;
const fire = (item) => FIRE.test(same(tidy(item)));

// どこから来た作戦でも、ここを通った物だけを兵士に渡す。読めない所は安全な値にし、読めない条件は捨てる
// text は本人の作戦文。unread を確かめるのに使う
export function checkPlan(raw, text = "") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rules = [];
  for (const r of Array.isArray(raw.rules) ? raw.rules : []) {
    const when = pick(WHEN, r?.when, null), act = pick(DO, r?.do, null);
    if (!when || !act || rules.length >= LIMITS.rules) continue;
    const range = WHEN[when].range;
    rules.push({ when, value: range ? int(r.value || undefined, ...range) : 0, do: act, times: int(r.times, 1, 3, 1), ...(r.auto === true && { auto: true }), ...(act in TOOLS && int(r.keep, 0, 3, 0) && { keep: int(r.keep, 0, 3, 0) }) }); // keep: 手元にこの数が残るまで使う
  }
  const left = Array.isArray(raw.unread) ? raw.unread : [], fires = raw.fires === true || checkUnread(left.filter(fire), text).length > 0;
  return {
    ...(fires && { fires }), // 「撃つ」と書かれていた。兵士の動きは変わらず、命令書に「自動で撃つ」と出すだけ
    summary: cut(tidy(raw.summary), LIMITS.summary) || DEFAULT_PLAN.summary, stance: pick(STANCE, raw.stance, "balanced"), formation: pick(FORMATION, raw.formation, "line"), route: pick(ROUTE, raw.route, "any"),
    focus: pick(FOCUS, raw.focus, "near"), retreatHp: int(raw.retreatHp, 0, 2, 1), snipe: raw.snipe !== false, rules, unread: checkUnread(left.filter((item) => !fire(item)), text),
  };
}

// 全員に見せる、作戦のひとこと。Claude が書いた summary には本人の作戦文が混ざることがあるので、選択肢だけから組み立てる
export function outline(plan) {
  const parts = [`${STANCE[plan.stance]}作戦`], now = [], late = [];
  if (plan.formation === "flank" || plan.rules.some((r) => r.do === "flank")) parts.push(doText("flank", plan));
  for (const [k, name] of Object.entries(TOOLS)) {
    const rules = plan.rules.filter((r) => r.do === k);
    if (!rules.length) continue;
    if (rules.every((r) => r.when === "time_left")) late.push(`${name}は残り${Math.max(...rules.map((r) => r.value))}秒まで残す`); else now.push(name);
  }
  if (now.length) parts.push(`${now.join("・")}を使う`);
  return [...parts, ...late].join("。");
}
const doText = (act, plan) => (act === "flank" ? `${ROUTE[plan.route ?? "any"]}回り込む` : DO[act]);
// 画面に出す、決まり1つの文
export const ruleText = (r, plan) => ({ when: WHEN[r.when].text(r.value), do: doText(r.do, plan) });

// 作戦を、本人に見せる日本語の行にする
export function describe(plan) {
  const times = (n) => (n > 1 ? `（${n}回まで）` : "");
  return {
    basics: [
      ["構え", STANCE[plan.stance]], ["並び方", plan.formation === "flank" ? `半分が${doText("flank", plan)}` : FORMATION[plan.formation]], ["狙う相手", FOCUS[plan.focus]],
      ["下がる目安", plan.retreatHp ? `体力${plan.retreatHp}で物陰へ` : "下がらない"], ["狙い撃ち", plan.snipe ? "する" : "しない"],
    ],
    rules: plan.rules.map((r) => { const t = ruleText(r, plan); return { when: t.when, do: t.do + times(r.times), auto: !!r.auto }; }),
    unread: plan.unread ?? [], fires: !!plan.fires, // 前に保存した作戦には無い
  };
}

/* ---------- 言葉の一致で変える（Claude を使えない時） ---------- */
// 文ごとに「条件」「行動」「好み」などの言葉を左から拾い、条件を、その後ろの行動に結び付ける。
// 否定（攻めない）は行動として数えず、条件の付いた行動は最初の構えにしない。拾えなかった区切りは unread に残す。
const KANJI = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function num(t) {
  if (/^\d+$/.test(t)) return Number(t);
  if (/^ひと/.test(t)) return 1;
  if (/^ふた/.test(t)) return 2;
  const [, tens, one] = t.match(/^(?:(.?)十)?(.?)/);
  return (tens === undefined ? 0 : (KANJI[tens] ?? 1) * 10) + (KANJI[one] ?? 0);
}
const seconds = (t) => { const [, m, half, s] = t.match(/^(?:(.+?)分(半)?)?(?:(.+)秒)?$/); return (m ? num(m) * 60 : 0) + (half ? 30 : 0) + (s ? num(s) : 0); };

// 正規表現の部品。FOE から言葉までの間（G）には、別の条件をまたがない
const N = "(?:\\d+|[一二三四五六七八九十]+)", TIME = `(${N}分(?:半|${N}秒)?|${N}秒)`, MEN = "([1-5一二三四五](?=人)|ひとり|ふたり)人?";
const FOE = "(?:敵|相手|向こう)", US = "(?:味方|仲間|自分たち|自分|自軍|こちら|こっち|うち|兵士)", G = "(?:(?!まで|たら|時|とき|のを|[くる]と)[^、])";
const HUDDLE = "(?:固ま|かたま|集ま|密集|まとま|団子|群れ)", LOST = "(?:やられ|倒され|倒れ|死ん|死に|減[っるれ]|失)", BEAT = "(?:倒[しせす]|やっつけ|撃破)", GUY = "(?:敵|相手|奴|やつ)";
const re = (source) => new RegExp(source, "gu");
// [言葉, 条件, 値, 続き方, はたらき]。上にある物ほど先に当てる。条件が null の物は、決まりにできない条件
// 続き方: must=「〜たら」「〜の時」などが続く時だけ条件とみなす ／ short=すぐ後ろに続く時だけ含める ／ none=続きを見ない
const CONDITIONS = [
  ["最後まで(?=[^、]{0,6}(?:温存|取って|とって|残|我慢))", "time_left", () => 30, "none", "until"],
  [`${TIME}(?:ごと|おき)に?`, null, null, "none"],
  [`(?:残り|あと|ラスト|最後の)(?:時間)?[がはの]?約?${TIME}`, "time_left", seconds, "short"],
  [`${TIME}(?=前|に(?:なっ|なる|なれ)|を切|以下)前?`, "time_left", seconds, "short"],
  [`(?:開始|始まって|スタート)(?:から)?の?${TIME}(?=で|後|た|経|し|ご|頃|過)(?:後|ごろ|頃)?`, "time_after", seconds, "short"],
  [`${TIME}(?:後|た(?=[つっ])|経|過ぎ|すぎ|が(?=経|過|た[つっ])|し(?=たら|て)|ごろ|頃|で)`, "time_after", seconds, "short"],
  [`(?:最初|はじめ|始め|開始|開幕)?(?:から|の)?${TIME}(?:以内|間|くらい|ぐらい|ほど|だけ)*`, "time_after", seconds, "none", "until"],
  ["(?:手榴弾|爆弾|弾)が(?:飛んで|来|投げ)", "under_fire"],
  ["(?:体力|HP|ライフ|けが|怪我|傷|ダメージ)[^、]{0,8}?(?:減|少な|低|受け|負|つい|くら|喰ら|残り|[123一二三]|わずか|半分)|(?<!味方が|仲間が)(?:やられ|死に)そう", "hurt", null, "must"],
  [`(?:弱った|弱っている|傷ついた|負傷した|瀕死の|やられそうな)(?:${US}|人|者)`, "hurt", null, "none"],
  [`(?:${FOE}[^、]{0,6}?)?${MEN}[^、]{0,3}?${BEAT}`, "enemies_at_most", (t) => 5 - num(t), "must"],
  [`${FOE}[^、]{0,6}?${MEN}[^、]{0,3}?${LOST}`, "enemies_at_most", (t) => 5 - num(t), "must"],
  [`(?:${US}[^、]{0,6}?)?${MEN}(?:でも|が|も)*[^、]{0,2}?${LOST}`, "allies_at_most", (t) => 5 - num(t), "must"],
  [`(?:味方|仲間|誰か|だれか)${G}{0,6}?(?:やられ|倒され|倒れ|死ん)`, "allies_at_most", () => 4, "must"],
  ["(?:味方|仲間|人数)の?(?:数|人数)?が?(?:減っ|少な)", "allies_at_most", () => 3, "must"],
  [`${FOE}[^、]{0,4}?${MEN}(?:以上)?[^、]{0,3}${HUDDLE}`, "enemy_cluster", num],
  [`${FOE}(?![にへを])${G}{0,8}?${HUDDLE}`, "enemy_cluster", () => 2],
  [`${HUDDLE}[^、]{0,5}[たる](?:${GUY}|所|ところ)`, "enemy_cluster", () => 2],
  [`${FOE}[がのも]${G}{0,8}?(?:動か[なずん]|こも|籠|隠れ|出てこ|来な|こな|守っ|守り(?=に|が[固堅])|じっと|止まっ|物陰)`, "enemy_dug_in"],
  [`(?:動かな|隠れ|こもっ|止まっ|じっとし)[^、]{0,4}?[いたる]${GUY}`, "enemy_dug_in"],
  ["(?:動かな|出てこな)(?=い(?:時|とき|場合|なら))", "enemy_dug_in"],
  [`(?:${FOE}|誰か|だれか)(?:の兵士?|たち|さん|軍)?(?:[がも]|(?=来|近|接近))${G}{0,10}?(?:近づ|近付|近寄|近くに|ちかづ|接近|寄って|来|き(?=た|て)|攻めて|攻め込|突っ込んで|突撃|押し寄せ|迫|前に出)`, "enemy_close"],
  [`(?:近づ|近付|近寄|接近|寄っ|攻めて|突っ込んで|向かって)[^、]{0,5}[たる]${GUY}|近(?:い|くの|くにいる)${GUY}(?=に)`, "enemy_close"],
  ["近づいて(?:き|来)|近づかれ|(?<!に)近づいたら|寄って(?:き|来)|攻め(?:られ|込まれ|てき|て来)|来たら|(?<!(?<!ん)で)きたら|接近され|迫って", "enemy_close"],
  ["(?:引き(?:つけ|付け|寄せ)|ひきつけ|おびき(?:寄せ|よせ|出し)|誘い込ん)[てで](?:から)?", "enemy_close", null, "none"],
  ["負けて(?=い|る|たら|れば|、)|負けそう|不利(?=な(?:ら|時|とき|場合)|に|だ)|劣勢|ピンチ", "losing"],
  ["勝って(?=い|る|たら|れば|、)|勝ちそう|有利(?=な(?:ら|時|とき|場合)|にな|だ)|優勢|リード", "winning"],
  [`(?:撃たれ|攻撃され|狙われ|囲まれ|挟まれ|押され)(?![なず])|激しく|危な(?=い(?:時|とき|場合|なら|と思)|くな|かった)|${FOE}の(?:攻撃|射撃|銃撃|弾)が`, "under_fire"],
  [`${FOE}${G}{0,6}?${MEN}(?!以上)`, "enemies_at_most", num, "must"],
  [`${FOE}の?(?:人数|数)?が?(?:減[っるれ]|少な)`, "enemies_at_most", () => 3, "must"],
  [`${FOE}を[^、]{0,6}?${BEAT}`, "enemies_at_most", () => 4, "must"],
  [`(?:${US}[^、]{0,6}?|残り|最後の|あと)${MEN}`, "allies_at_most", num, "must"],
  [`${MEN}(?=(?:だけ)?に(?:なっ|なれ|なる|減))`, "allies_at_most", num, "must"],
  ["半分(?=に(?:なっ|減)|が?やられ)", "allies_at_most", () => 2, "must"],
  ["後半(?:戦)?|折り返し|時間が半分", "time_after", () => 60, "short"],
  ["中盤|途中(?=から|で)", "time_after", () => 40, "short"],
  ["(?:しばらく|少し)(?:し(?=[てた])|た(?=っ)|経|待(?=った))|時間が(?:た(?=っ)|経)", "time_after", () => 30],
  ["最後の(?:手段|切り札)", "time_left", () => 30, "none"],
  ["最後(?!まで|の(?:手段|砦|切り札|一人|1人|ひとり))|最終|終盤|ラスト|さいご(?!まで)|終わり(?:際|間際|ごろ|が近|に近)|終了間際|時間切れ|時間が(?:な|無|少な|迫)|残り(?:時間)?が?(?:わずか|少し|少な)", "time_left", () => 30, "short"],
  ["最初|さいしょ|はじめ|始め|始ま(?:った|り)|初手|開始|開幕|スタート|序盤|前半|しばらく", "start", null, "none"],
  ["まず(?!い)|すぐ|いきなり", "start", null, "none", "weak"], // ほかの条件が前にある時は、そちらを残す
].map(([source, name, value, tail = "", mode = "when"]) => ({ re: re(source), name, value, tail, mode }));
const LINK = "たら|だら|れば|けば|えば|せば|なら(?:ば)?|場合|とき|時(?![間々])|次第|ても|でも|まで|(?<=[るう])前に|のを待っ?[てち]?|[てで]から", PLACE = `ところ|所|${GUY}`;
const TAIL = { "": re(`^([^、]{0,10}?)(${LINK}|${PLACE})[はにもをへ]*`), must: re(`^([^、]{0,10}?)(${LINK})[はにもを]*`), short: re(`^([^、]{0,8}?)(${LINK})[はにもを]*`) };
// 上に無い条件（「敵が笑ったら」など）。決まりにはできないが、その後ろの行動を、いつもの行動とまちがえないために拾う
const OTHER_IF = re("(?:たら|だら|れば|けば|えば|せば|ならば?(?![ずべんな])|場合|(?<!と)とき(?!ど)|(?<![同一当])時(?![間々代計刻期])|次第)[はにもを]*");
const THEN = re("その(?:後|あと)[はに]?|それから|次に|続いて|あとは|後は|(?<=[てで])から");
const ALWAYS = re("基本(?:は|的には?)?|普段は|ふだんは|いつも|それ以外は?|それまでは?");

const ACTIONS = [
  [`(?<!${FOE}の)(?:手榴弾|手りゅう弾|てりゅうだん|しゅりゅうだん|手投げ弾|グレネード|グレ(?=[をで投])|爆弾|ボム)(?!が(?:来|き|飛)|を(?:投げられ|避|よけ|かわ|警戒|持っ)|に(?:気を|注意|当た)|から(?:逃|離))`, "frag"],
  [`(?<!${FOE}の)(?:煙幕|煙|えんまく|スモーク)`, "smoke"],
  [`(?<!${FOE}の)(?:土のう|土嚢|どのう|バリケード|防壁|壁(?=を(?:作|つく|築|積|建|立|置)))`, "wall"],
  ["道具|アイテム", "tools"],
  [`(?:[右左](?:側|手)?(?:から|[にへを])[^、]{0,6}?)?(?:回り込(?!ま[れせ])|まわりこ)|[右左](?:側|手)?の?(?:端|はし)(?=[をにへか])|側面|(?<!の)横から|左右から|両側から|[右左](?:側|手)?から|挟み撃ち|挟[むんめ]|二手に|背後|裏(?:取り|を(?:取|と|かく|かい|突|つ[いく])|[にへ]回|から(?:攻|回|襲|突))|${FOE}の(?:裏|後ろ|横)`, "flank"],
  ["まとまって|固まら?|かたまら?|集まら?(?=[っなずる])|一緒に|みんなで動|離れ(?:な|ず)|密集", "together"],
  ["広が|散開|散ら|ばらけ|[バば][ラら][バば][ラら]|横一列|横に並", "line"],
  [`攻撃[はこ]そ?最大の防御|攻め(?!させ)|せめ(?=[るてろ])|突撃|とつげき|突入|突進|特攻|前進|前[にへ](?:出|進|行)|前線を上げ|押し(?=込|て(?:い|行))|突っ込|つっこ|攻撃(?!され|を(?:避|防|受|かわ|耐|しの|警戒)|が|に(?:耐|備))|こうげき|攻勢|進軍|進撃|ラッシュ|詰め(?!込)|畳みかけ|追いかけ|追撃|追い詰め|ガンガン|がんがん|(?:隠れ|かくれ)(?:て|ながら|つつ)[^、]{0,6}?(?:近づ|近寄|接近|攻め|前進|前[にへ]|進[みむん])|近づ(?=い[てた]|く|き|こう|か(?:な|ず))|深追い|反撃|反攻|勝負[をに](?:かけ|出)|仕掛け`, "attack"],
  ["様子を?見|様子見|バランス|臨機応変|少しずつ|じわじわ|物陰から物陰", "balanced"],
  [`じっと|(?<!${FOE}[^、]{0,6})(?:動か(?:な[いく]|ず|んな)|動くな)|その場(?=[をにで])|自陣|自分(?:たち)?の(?:陣地?|側)`, "camp"],
  ["(?<!見)守|まもり|まもる|(?<!期)待[ちつっとた機]|防御|防衛|下が|さがる|引(?:い[てた]|く|け|き下)|退[くいけ避]|撤退|後退|逃げ|にげる|(?<!(?:煙幕?|スモーク)(?:で|に|の(?:中|陰)[にで]))(?:隠れ|かくれ)|潜[んむめ]|伏せ|籠|こも[るりっ]|立てこも|粘[るっり]|耐え|しのぐ|しのい|迎え撃|迎撃|陰から|裏から撃|(?:物陰|遮蔽物)[にで]|(?:近づけ|寄せ(?:付|つ)け|通さ)(?:な[いく]|ず)", "defend"],
].map(([source, act]) => [re(source), act]);
const TOOLS = { frag: "手榴弾", smoke: "煙幕", wall: "土のう" };
const USUAL = { frag: ["enemy_cluster", 2, 3], smoke: ["under_fire", 0, 2], wall: ["start", 0, 2] }; // 条件が書かれていない道具の使いどころ
const OPPOSITE = { attack: "defend", defend: "attack", camp: "attack",together: "line", line: "together" }; // 「攻めない」は守る、「固まらない」は広がる
// 試合を通しての好み。ok は、兵士がもともとしていること（書いてあれば伝わったとみなす）
const TASTES = [
  [`(?:弱った|弱っている|弱ってる|弱い|傷ついた|体力の(?:少ない|減った|低い)|瀕死の|手負いの)${GUY}|弱(?:った|い|そうな)(?:の|方|ほう|所)?(?:から|を)|集中(?:攻撃|砲火|して)|(?:一人|1人|ひとり)ずつ(?=倒|狙|確実)`, "focus", "weak"],
  [`(?:走って|動いて|移動して)い?る${GUY}`, "focus", "moving"], [`(?:近い|近くの|近くにいる|手前の|目の前の)${GUY}(?!に)`, "focus", "near"],
  ["下がら(?=[なず])|下がるな|退か(?=[なず])|退くな|退却し(?=な)|引か(?=[なず])|引くな|後退(?:し(?=な)|せず)|撤退し(?=な)|逃げ(?=[なず])|逃げるな|死ぬまで|死んでも|命を?(?:惜しま|捨て)|捨て身|玉砕", "retreatHp", 0],
  ["無理[をは]?し(?=な|ま)|無理せず|無茶[をは]?し(?=な)|命[をが]?(?:大事|だいじ|大切|第一|優先)|いのち[をが]?だいじ|慎重|安全(?:第一|に)|死な(?:ない|せない)", "retreatHp", 2],
  ["狙い撃ち|狙撃|スナイプ|スナイパー", "snipe", true],
  [`(?:物陰|遮蔽物)を(?:使|利用|活用)|${FOE}を(?:見つけ(?:たら|次第))?(?:倒|撃(?!た[なず]))|撃ちまく|撃ち続|全滅させ`, "ok", true],
].map(([source, key, value]) => ({ re: re(source), key, value }));

// 行動の後ろに続く言葉が、打ち消しかどうか。「惜しまず」「攻めるしかない」「味方に当てないように」は打ち消しではない
const NOT_REALLY = /だけ(?:で|じゃ)は?なく?|しかな[いく]|なければ(?:なら|いけ)?な?い?|なきゃ|ないと(?:いけない|だめ|ダメ|負け)|[^、]*?(?:ない|ず)(?:よう|様)に(?=[^しす])|(?:惜しま|おしま|ためらわ|迷わ|止まら|止め|休ま|緩め|無駄に?[しは]*|無駄遣い[はを]?し|諦め|あきらめ|構わ|かまわ|容赦|遠慮[はを]?[しせ]|間違い|逃が?さ|逃し|絶やさ|やめ)(?:な[いく]|ず)/g;
const NOT = /ない|なく(?!な[っるれ])|なしで?|無し|ません|まへん|へん|ぬ(?=$|よう)|[^\p{Script=Han}必まき]ず|^ず|[使出来見]ず|(?<=\p{Script=Han})[まさかがたなばわらり]ず|んな(?=$|よ)|[るすうくぐつむ]な(?=$|よ)|禁|やめ|の[はを]止め|控え|不要|ダメ|だめ|駄目|NG|より(?=$|も)|もったいな|温存|(?:取|と)って(?:お|置)|残し|残す|我慢|ふり(?=$|を)|見せかけ|たら(?:負け|だめ|ダメ|いけ)/u;
const HOLD = /温存|(?:取|と)って(?:お|置)|残し|残す|我慢/; // 「最後まで取っておく」は、最後に使うという意味
const denied = (tail) => {
  const own = tail.replace(NOT_REALLY, "").replace(/(?<!\p{Script=Han})まず/gu, "");
  // 打ち消すのは、その行動だけ。「攻めて〜しない」「投げるけど〜しない」の後ろ側は見ない
  return NOT.test(own.split(/(?<!ま|^)[てで](?!は|も|い[かく]|き|お|置)|けど|けれど|しかし|[るいた]が|ながら|つつ|ので/)[0]);
};
const COUNT = /([1-3一二三]|ひと|ふた)[つ個回発]/, ALL = /全部|すべて|全て|ありったけ|惜しま|まくる|まくれ/;
const FILLER = /絶対に?|とにかく|なるべく|できるだけ|でき(?:れば|たら)|可能なら|みんな|全員で?|必ず|しっかり|落ち着いて|よし|では|じゃあ|あとは?|そして|また|ただし|でも|しかし|その(?:後|あと)[はに]?|最初[はに]?|最後[はに]?|基本(?:は|的には?)?|いい(?:か|ね)?|よろしく(?:お?願いします|ね|頼む)?|お願い(?:します)?|頼(?:む|んだ)ぞ?|作戦[はも:]?|以上|です|ます|[ねよぞはにもを\p{P}\p{S}\s]/gu;

const routeOf = (t) => (/左右|両側|挟|二手|右.*左|左.*右/.test(t) ? "both" : /右/.test(t) ? "right" : /左/.test(t) ? "left" : "any");
const KEEP = /([1-3一二三]|ひと|ふた)[つ個回発](?:だけ|は|を)*(?:残|温存|(?:取|と)って)/; // 「1つ残す」は、残りを使うという意味

// 1つの文から、言葉を左から順に取り出す
function tokensOf(s) {
  const out = [], free = (from, to) => out.every((t) => t.to <= from || t.from >= to);
  const add = (from, to, rest) => { if (free(from, to)) out.push({ from, to, ...rest }); };
  const each = (r, fn) => { for (const m of s.matchAll(r)) if (m[0]) fn(m, m.index, m.index + m[0].length); };
  const has = (part, acts = ACTIONS) => acts.some(([r]) => part.search(r) >= 0);
  for (const c of CONDITIONS) each(c.re, (m, from, to) => {
    if (!free(from, to)) return;
    let { name, mode } = c, link = "";
    const v = m.slice(1).find((x) => x !== undefined), foe = /^enemy_/.test(name ?? "");
    const more = c.tail === "none" ? null : [...s.slice(to).matchAll(TAIL[c.tail])][0];
    const other = c.tail === "short" && /敵|相手|味方|負け|勝っ|撃たれ/.test(more?.[1] ?? ""); // 時刻の後ろに、別の条件が続いている
    if (more && !other && (foe || !has(more[1])) && free(to, to + more[0].length)) {
      link = more[2]; to += more[0].length;
      if (/ない|なかっ/.test(more[1]) && name !== "enemy_dug_in" && !name?.startsWith("time")) name = null;
    } else if (c.tail === "must") return;
    if (/^[てで]も$/.test(link)) mode = "though"; else if (link === "まで") mode = "until"; else if (link === "前に") name = "start";
    const value = name === "hurt" ? (/[1一]|わずか|瀕死/.test(m[0]) ? 1 : 2) : c.value ? c.value(v) : 0;
    add(from, to, { type: "if", name, value, mode, wait: link.startsWith("のを待") });
  });
  for (const t of TASTES) each(t.re, (m, from, to) => add(from, to, { type: "taste", key: t.key, value: t.value }));
  each(ALWAYS, (m, from, to) => add(from, to, { type: "always" }));
  each(OTHER_IF, (m, at, to) => {
    if (!free(at, to) || /(?:(?<!ん)でき|可能|よけ|もし)$/.test(s.slice(0, at))) return;
    if (/^(?:負け|だめ|ダメ|いけ)/.test(s.slice(to))) return; // 「攻めたら負け」は「攻めない」と同じ
    const from = Math.max(0, s.lastIndexOf("、", at) + 1, ...out.filter((t) => t.to <= at).map((t) => t.to)), part = s.slice(from, at);
    // 「煙幕を張ったら攻める」「守ったら次は〜」は、自分の行動の順番
    if (/^[ただ]ら/.test(m[0]) && !/なくな|敵|相手/.test(part) && ACTIONS.some(([r]) => [...part.matchAll(r)].some((a) => part[a.index + a[0].length] !== "が"))) add(at, to, { type: "then" });
    else add(from, to, { type: "if", name: null, value: 0, mode: "when" });
  });
  each(THEN, (m, from, to) => add(from, to, { type: "then" }));
  for (const [r, act] of ACTIONS) each(r, (m, from, to) => add(from, to, { type: "act", act, soft: m[0] === "深追い", ...(act === "flank" && { route: routeOf(m[0]) }) }));
  out.sort((a, b) => a.from - b.from);

  // 打ち消しは、次の言葉か読点までを見る。「手榴弾も煙幕も使わない」は、並んだ道具の全部にかける
  const isTool = (t) => t.act in TOOLS || t.act === "tools";
  const tailOf = (i, from = out[i].to) => {
    const next = out.slice(i + 1).find((t) => t.mode !== "weak"), text = s.slice(from, next?.from ?? s.length);
    return (/^[^、]{0,2}[はも]、/.test(text) ? text.replace("、", "") : text).split("、")[0];
  };
  for (let i = out.length - 1; i >= 0; i--) {
    const t = out[i], next = out[i + 1];
    if (t.type !== "act" && t.type !== "taste") continue;
    t.tail = tailOf(i); t.not = denied(t.tail);
    if (t.type !== "act") continue;
    if (isTool(t) && /(?:無駄に|むだに|むやみに|適当に)$/.test(s.slice(0, t.from))) t.not = false; // 「無駄に投げない」は、使うなという意味ではない
    t.cover = t.act === "smoke" && next?.act === "attack" && /^(?:隠|か)/.test(s.slice(next.from)); // 「煙幕で隠れて近づく」は、進み始める時に使う
    if (isTool(t) && KEEP.test(t.tail)) { t.not = false; t.keep = num(t.tail.match(KEEP)[1]); }
    const before = s.slice(Math.max(0, s.lastIndexOf("、", t.from) + 1, out[i - 1]?.to ?? 0), t.from);
    t.foe = /(?:敵|相手)[がも]/.test(before); // 敵がすること
    t.some = !isTool(t) && t.act !== "flank" && /(?:半分|[1-4一二三四]人|ひとり|ふたり|残り)(?:だけ|くらい)?(?:は|が|を|に|で|だけ|前)/.test(before + s[t.from]) ; // 一部の兵士だけへの命令
    if (isTool(t) && next?.type === "act" && isTool(next) && /^(?:も|と|や|か|、|・|とか|\s)*$/.test(s.slice(t.to, next.from))) { t.not = next.not; t.tail = next.tail; }
    // 「手榴弾は敵が来たら投げる」「手榴弾は温存して最後に使う」は、後ろの条件を先に読む
    if (next?.type === "if" && next.mode !== "though" && (/^[^、]{0,6}[はをも]、?(?:絶対に?|必ず|なるべく)?$/.test(s.slice(t.to, next.from)) || (HOLD.test(t.tail) && next.name !== "start"))) {
      t.late = true; t.tail = tailOf(i + 1, next.to); t.not = denied(t.tail) && !(next.name === "time_left" && HOLD.test(t.tail));
      if (isTool(t)) { t.keep = KEEP.test(t.tail) ? num(t.tail.match(KEEP)[1]) : 0; if (t.keep) t.not = false; } // 「2つ温存して、撃たれたら2つ使う」は、その時が来たら使い切ってよい
      out[i] = next; out[i + 1] = t;
    }
  }
  return out;
}

export function planFromWords(text) {
  const plan = { ...DEFAULT_PLAN, summary: "", rules: [], unread: [] }, banned = new Set();
  let stance = null, gate = null; // stance: 最初の構えと、それを読んだ文 ／ gate:「30秒までは守る」の30秒。次の構えを始める時になる
  let guess = null; // 「攻めない」とだけ書かれた時の構え
  const rule = (when, value, name, times, auto, keep) => {
    const act = name === "camp" ? "defend" : name; // 途中からの切り替えは、「守りに切り替える」にまとめる
    if (plan.rules.some((r) => r.when === when && r.value === value && r.do === act && !!r.auto === !!auto)) return true;
    if (act in STANCE && plan.rules.some((r) => r.when === when && r.value === value && r.do in STANCE)) return false; // 同じ時に、2つの構えはとれない
    if (plan.rules.filter((r) => !r.auto).length >= LIMITS.rules) return false;
    plan.rules.push({ when, value: WHEN[when].range ? int(value, ...WHEN[when].range) : 0, do: act, times, ...(auto && { auto }), ...(keep && { keep }) });
    return true;
  };

  let at = 0;
  for (const raw of same(text).replaceAll(",", "、").split(/(?<=[。!?\n\r])/)) {
    const base = at, s = raw.replace(/[。!?\n\r]+$/, "");
    at += raw.length;
    const tokens = tokensOf(s), parts = [];
    for (const m of s.matchAll(/[^、]+/g)) parts.push({ from: m.index, to: m.index + m[0].length, text: m[0], read: false, lost: false });
    const partOf = (t) => parts.find((p) => t.from < p.to) ?? parts.at(-1);
    let cond = null;
    const read = (t) => { partOf(t).read = true; if (cond) { cond.used = true; partOf(cond).read = true; } return true; };

    const setStance = (act) => {
      if (!stance) stance = { act, line: base };
      else if (stance.act === act) return true;
      else if ([stance.act, act].sort().join() === "camp,defend") stance.act = "camp"; // 「動かずに守る」
      else if (cond?.name === "start") { rule("time_after", 30, stance.act, 1); stance = { act, line: base }; } // 「攻める。ただし最初は守る」
      else if (stance.line === base) stance.act = "balanced"; // 「守りながら攻める」
      else return false;
      return true;
    };
    // 「1つ残す」と書かれた時に、使ってよい数。時間切れの前のために残す時は、残した分をそこで使うので、ここは通さない
    const spare = (t) => RULES.items[t.act] - t.keep;
    const usual = (t) => {
      const [when, value, times] = t.cover ? ["start", 0, 2] : USUAL[t.act];
      if (t.keep && spare(t) < 1) { banned.add(t.act); return true; } // 全部残すなら、使わない
      return rule(when, value, t.act, t.keep ? spare(t) : ALL.test(t.tail) ? 3 : COUNT.test(t.tail) ? int(num(t.tail.match(COUNT)[1]), 1, 3, times) : times, true, t.keep);
    };
    // 1つの行動を作戦に写す。写せなければ false（その区切りは unread になる）
    const apply = (t) => {
      const { act, not } = t, tool = act in TOOLS;
      if (act === "tools") return Object.keys(TOOLS).map((k) => apply({ ...t, act: k })).some(Boolean);
      if (t.foe || t.some) return false;
      if (act === "flank" && not) return true; // 並び方は、もともと回り込まない
      if (t.route && t.route !== "any") plan.route = plan.route === "any" || plan.route === t.route ? t.route : "both";
      let c = cond;
      if (c?.type === "then") {
        const change = !tool && act in STANCE && stance && stance.act !== act && !not;
        c = gate && !not ? { ...gate, mode: "when" } : change ? { name: "time_after", value: 30, mode: "when" } : null;
      }
      if (c?.mode === "though") c = null;
      if (c && !c.name) { if (tool && !not) usual(t); return false; }
      if (c?.name === "hurt") { // 傷ついた兵士だけに出せる命令は、物陰へ下がることだけ
        if ((act === "defend" || act === "camp") && !not) { plan.retreatHp = c.value; return true; }
        if (tool && !not) usual(t);
        return false;
      }
      const saved = tool && t.keep && c && c.mode !== "until" && c.name !== "time_left";
      if (saved && spare(t) < 1) { banned.add(act); return true; }
      const times = saved ? spare(t) : tool ? (ALL.test(t.tail) ? 3 : COUNT.test(t.tail) ? int(num(t.tail.match(COUNT)[1]), 1, 3, 2) : 2) : 1;
      if (c?.mode === "until" && !c.passed) {
        gate = { name: c.name, value: c.value };
        if (not || t.late) { // 「残り30秒までは攻めない」は、30秒になったら攻めるという意味
          if (!tool && act in OPPOSITE && !stance) guess = OPPOSITE[act];
          return rule(c.name, c.value, act, times);
        }
        if (!tool && act in STANCE) cond.passed = true;
        c = tool ? { name: "start", value: 0 } : null;
      }
      if (c && c.name !== "start") return not ? !tool && act in OPPOSITE && rule(c.name, c.value, OPPOSITE[act], 1) : rule(c.name, c.value, act, times, false, saved && t.keep);
      if (not || t.soft) {
        if (tool) banned.add(act);
        else if (act in STANCE) guess = /すぎ/.test(t.tail) || t.soft ? "balanced" : OPPOSITE[act] ?? guess;
        else if (OPPOSITE[act]) plan.formation = OPPOSITE[act];
        return true;
      }
      if (tool) return c ? rule("start", 0, act, times, false, saved && t.keep) : usual(t);
      if (act in STANCE) return setStance(act);
      plan.formation = act;
      return true;
    };

    for (const t of tokens) {
      if (t.type === "if") {
        if (t.mode === "weak" && cond && cond.mode !== "though") continue;
        const kept = cond?.type === "if" && cond.mode !== "though" && cond.name !== "start";
        if (t.mode === "though" && kept) { partOf(t).read = true; continue; }
        // 2つの条件を同時に満たす決まりは作れない。片方だけで決まりにすると意味が変わるので、どちらも伝わらなかったことにする
        if (kept && !cond.used) { partOf(cond).lost = true; t.name = null; }
        cond = t;
        if (t.wait && setStance("defend")) partOf(t).read = true;
      } else if (t.type === "then") {
        if (cond?.type !== "if" || cond.mode !== "when" || cond.name === "start") cond = t;
      } else if (t.type === "always") cond = null;
      else if (t.type === "taste") {
        if (cond?.type === "if" && cond.mode === "when" && cond.name !== "start" && t.key !== "ok") continue; // 好みは、途中では変えられない
        if (t.key !== "ok") plan[t.key] = t.key === "snipe" ? !t.not : t.value;
        read(t);
      } else if (apply(t)) read(t);
    }

    // 伝わらなかった区切りを、続いている所はまとめて残す
    let run = null;
    const flush = () => { if (run) plan.unread.push(text.slice(base + run.from, base + run.to)); run = null; };
    for (const p of parts) {
      if (p.read && !p.lost) flush();
      else if (tokens.some((t) => t.type !== "always" && t.type !== "then" && t.name !== "start" && partOf(t) === p) || [...p.text.replace(FILLER, "")].length > 1) run = { from: run?.from ?? p.from, to: p.to };
    }
    flush();
  }

  // 使わないと書かれた道具と、本人が使いどころを書いた道具には、自動の決まりを足さない
  plan.rules = plan.rules.filter((r, i, all) => !r.auto || (!banned.has(r.do) && !all.some((o, j) => o.do === r.do && (!o.auto || j < i)))).slice(0, LIMITS.rules);
  plan.stance = stance?.act ?? guess ?? "balanced";
  plan.summary = outline(plan);
  return checkPlan(plan, text);
}

/* ---------- 見本 ---------- */
export const SAMPLES = [
  { title: "速攻", text: "最初に煙幕を使って一気に攻める。敵がかたまったら手榴弾を投げる。弱った敵から狙う。下がらない。" },
  { title: "守って勝つ", text: "最初に土のうを積んで守りを固める。敵が近づいてきたら手榴弾を投げる。負けている時は攻める。" },
  { title: "回り込み", text: "半分は横から回り込む。撃たれたら煙幕を使う。敵が物陰から動かない時は手榴弾を投げる。敵が2人になったら攻める。" },
];
