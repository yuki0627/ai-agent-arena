// 作戦の形。日本語の作戦文は、この形（基本の構え＋「〜の時に〜する」の一覧）に変えてから兵士に渡す。
// 変えるのは Claude（src/ai.js）。キーが無い時や失敗した時は、下の planFromWords が言葉の一致で変える。

export const LIMITS = { name: 16, strategy: 400, rules: 8, summary: 60 };

export const STANCE = { attack: "攻める", balanced: "様子を見ながら進む", defend: "守りを固める" };
export const FORMATION = { line: "横に広がる", flank: "半分が横から回り込む", together: "まとまって動く" };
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

export const DEFAULT_PLAN = {
  summary: "物陰を使い、少しずつ前へ出る", stance: "balanced", formation: "line", focus: "near", retreatHp: 1, snipe: true,
  rules: [
    { when: "enemy_cluster", value: 2, do: "frag", times: 3 },
    { when: "under_fire", value: 0, do: "smoke", times: 2 },
    { when: "time_after", value: 8, do: "wall", times: 1 },
    { when: "time_left", value: 45, do: "attack", times: 1 },
  ],
};
// 練習プログラムの作戦。道具は少なめで、狙い撃ちもしない
export const PROGRAM_PLAN = {
  ...DEFAULT_PLAN, summary: "決まった動きをする練習相手", snipe: false,
  rules: [{ when: "enemy_dug_in", value: 0, do: "frag", times: 2 }, { when: "time_after", value: 20, do: "wall", times: 1 }, { when: "time_left", value: 40, do: "attack", times: 1 }],
};

const int = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback);
// Claude の返事は、選択肢の大文字・小文字が違うことがある
const pick = (table, v, fallback) => { const k = typeof v === "string" ? v.trim().toLowerCase() : ""; return Object.hasOwn(table, k) ? k : fallback; };

// どこから来た作戦でも、ここを通った物だけを兵士に渡す。読めない所は安全な値にし、読めない条件は捨てる
export function checkPlan(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rules = [];
  for (const r of Array.isArray(raw.rules) ? raw.rules : []) {
    const when = pick(WHEN, r?.when, null), act = pick(DO, r?.do, null);
    if (!when || !act || rules.length >= LIMITS.rules) continue;
    const range = WHEN[when].range;
    rules.push({ when, value: range ? int(r.value || undefined, ...range) : 0, do: act, times: int(r.times, 1, 3, 1) });
  }
  const summary = typeof raw.summary === "string" ? [...raw.summary.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()].slice(0, LIMITS.summary).join("") : "";
  return {
    summary: summary || DEFAULT_PLAN.summary, stance: pick(STANCE, raw.stance, "balanced"), formation: pick(FORMATION, raw.formation, "line"),
    focus: pick(FOCUS, raw.focus, "near"), retreatHp: int(raw.retreatHp, 0, 2, 1), snipe: raw.snipe !== false, rules,
  };
}

// 作戦を、本人に見せる日本語の行にする
export function describe(plan) {
  const times = (n) => (n > 1 ? `（${n}回まで）` : "");
  return {
    basics: [
      ["構え", STANCE[plan.stance]], ["並び方", FORMATION[plan.formation]], ["狙う相手", FOCUS[plan.focus]],
      ["下がる目安", plan.retreatHp ? `体力${plan.retreatHp}で物陰へ` : "下がらない"], ["狙い撃ち", plan.snipe ? "する" : "しない"],
    ],
    rules: plan.rules.map((r) => ({ when: WHEN[r.when].text(r.value), do: DO[r.do] + times(r.times) })),
  };
}

/* ---------- 言葉の一致で変える（Claude を使えない時） ---------- */
const DIGIT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
const num = (t) => (t === undefined ? undefined : DIGIT[t] ?? Number(t));
const CONDITIONS = [
  [/残り(\d+)秒|(\d+)秒前/, "time_left"], [/(\d+)秒(?:後|た[つっ]|経|過ぎ)/, "time_after"],
  [/(?:敵|相手)[^。]{0,4}?([2-5二三四五])人(?:以上)?[^。]{0,3}(?:固ま|かたま|集ま|密集|まとま)/, "enemy_cluster"],
  [/(?:味方|仲間|自分|こちら)[^。]{0,6}?([1-4一二三四])人/, "allies_at_most"], [/(?:敵|相手)[^。]{0,6}?([1-4一二三四])人(?!以上)/, "enemies_at_most"],
  [/負けて|不利|劣勢|ピンチ/, "losing"], [/勝って|有利|優勢|リード/, "winning"],
  [/(?:敵|相手)[^。]{0,8}(?:固ま|かたま|集ま|密集|まとま)/, "enemy_cluster"], [/動かな|こもっ|隠れて|出てこな/, "enemy_dug_in"],
  [/近づ|近付|接近|寄って|来たら|きたら/, "enemy_close"], [/撃たれ|攻撃され|囲まれ|危な/, "under_fire"],
  [/最初|はじめ|始め|開始|まず|すぐ/, "start"],
];
const ACTIONS = [
  [/手榴弾|手りゅう弾|グレネード|爆弾/, "frag"], [/煙/, "smoke"], [/土のう|土嚢|壁|バリケード/, "wall"],
  [/回り込|側面|横から|裏から|裏を/, "flank"], [/まとまって|固まって|一緒に|集まって/, "together"],
  [/攻め|突撃|前進|前に出|押し込|突っ込|攻撃(?!され)/, "attack"], [/守|待ち|待つ|防御|下が|引い/, "defend"],
];
const USUAL = { frag: ["enemy_cluster", 2, 3], smoke: ["under_fire", 0, 2], wall: ["start", 0, 2] }; // 条件が書かれていない道具の使いどころ

export function planFromWords(text) {
  const plan = { ...DEFAULT_PLAN, summary: "", rules: [] };
  const found = { stance: false };
  for (const line of text.normalize("NFKC").split(/[。！!\n]+/).map((t) => t.trim()).filter(Boolean)) {
    if (/弱った|弱い敵|体力の少ない|傷つ/.test(line)) plan.focus = "weak";
    else if (/走って(?:いる|る)敵|動いて(?:いる|る)敵/.test(line)) plan.focus = "moving";
    if (/下がらない|退かない|引かない|死ぬまで/.test(line)) plan.retreatHp = 0;
    else if (/無理をしな|命を大事|慎重/.test(line)) plan.retreatHp = 2;
    // 1つの文に「〜したら〜、〜なら〜」と並ぶことがあるので、読点でも区切り、条件は次の区切りへ引き継ぐ
    let when = null;
    for (const part of line.split(/[、,]+/)) {
      for (const [re, name] of CONDITIONS) {
        const m = part.match(re);
        if (m) { const v = num(m[1] ?? m[2]), range = WHEN[name].range; when = [name, range ? int(v, ...range) : 0]; break; }
      }
      if (/使わな|使うな|投げな|置かな|いらない|しない/.test(part)) continue;
      const enemyOnly = when?.[0] === "enemy_cluster" || when?.[0] === "enemy_close";
      for (const [re, act] of ACTIONS) {
        if (!re.test(part) || (act === "together" && enemyOnly && /敵|相手/.test(part))) continue;
        if (!when && !USUAL[act]) {
          if (act === "flank" || act === "together") plan.formation = act;
          else if (!found.stance) { plan.stance = act; found.stance = true; }
          continue;
        }
        const [name, value, times] = when ? [...when, USUAL[act] ? 2 : 1] : USUAL[act];
        if (name === "start" && (act === "attack" || act === "defend") && !found.stance) { plan.stance = act; found.stance = true; continue; }
        plan.rules.push({ when: name, value, do: act, times });
      }
    }
  }
  const tools = [...new Set(plan.rules.map((r) => ({ frag: "手榴弾", smoke: "煙幕", wall: "土のう" })[r.do]).filter(Boolean))];
  plan.summary = `${STANCE[plan.stance]}作戦${tools.length ? `。${tools.join("・")}を使う` : ""}`;
  return checkPlan(plan);
}

/* ---------- 見本 ---------- */
export const SAMPLES = [
  { title: "速攻", text: "最初に煙幕を使って一気に攻める。敵がかたまったら手榴弾を投げる。弱った敵から狙う。下がらない。" },
  { title: "守って勝つ", text: "最初に土のうを積んで守りを固める。敵が近づいてきたら手榴弾を投げる。残り30秒になったら、負けている時は攻める。" },
  { title: "回り込み", text: "半分は横から回り込む。撃たれたら煙幕を使う。敵が物陰から動かない時は手榴弾を投げる。敵が2人になったら攻める。" },
];
