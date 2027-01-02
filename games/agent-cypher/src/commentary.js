// 実況。何を、いつ読むかを決める。AI は呼ばず、決まった文に参加者の名前を入れる。
//   1戦ぶんは、戦闘を計算した時に全部決まる。結果が先に伝わらないよう、画面へ配るのは鳴らす時刻になってから（room.js）。
//   返すのは合図の一覧: { at: 始まりからのミリ秒, cut: いまの文を止めて読むか, lines: [{ id, voice, text, tone }] }
//   tone は演技の札。声を張る文にだけ付ける。名前の入らない文は、何試合しても同じ音声を使い回せる。
import { RULE, TICK, ruleOf } from "../public/engine.js";
import { typeName } from "../public/presets.js";
import { FINISH_NAME, finishName } from "../public/director.js";
import { HIT_AT, INTRO_MS, comeback, fallenMs, lastDuel, msAt, mutual, replayMs, tickAt, winMs } from "../public/timeline.js";

const COLOR = ["赤", "青", "黄色", "緑"]; // public/util.js の COLORS と同じ順
const GROUP = ["エー", "ビー", "シー", "ディー", "イー"];
const BIG_HIT = 12, LOW_HP = 20; // 「大きな一撃」と呼ぶダメージと、「あとがない」と呼ぶ残りHP
const HOT = "excited", LOUD = ["go", "first", "melee", "missile", "super", "duel", "showdown", "hurry"]; // 声を張る文
export const POOL = {
  open: ["さあ、注目の一戦です！", "全機、位置につきました！", "勝ち残るのは、どの機体か！"],
  go: ["試合開始！", "いま、動き出した！", "戦闘開始です！"],
  first: ["最初の攻撃が当たった！", "さあ、ぶつかり合いだ！", "先に仕掛けた！"],
  melee: ["強烈な一撃！", "重い一撃が入った！", "これは痛い！", "まともに食らった！"],
  missile: ["ミサイルが命中！", "ミサイルが直撃だ！"],
  super: ["大技が決まった！", "大技が、直撃だ！"],
  soon: ["まもなく、円が縮みます！", "円が縮む時間が、近づいてきた！"],
  zone: ["円が縮み始めた！", "安全な場所が狭くなる！", "さあ、中央へ追い込まれる！"],
  mid: ["どの機体も、まだ譲らない！", "誰が抜け出すか、目が離せません！", "作戦の読み合いが続きます！"],
  last: ["どちらが先に倒れるか！", "次の一撃が、勝負を分ける！"],
  duel: ["ここからは、一騎打ちだ！", "残るは、ふたつの機体だけ！", "最後の勝負です！"],
  showdown: ["残るは2機！ 最終対決だ！", "さあ、最終対決です！"], // 決勝だけ
  hurry: ["残り時間は、あとわずか！", "時間がない！ 誰が残る！"],
  finish: ["決着！", "勝負あり！", "決まったあ！"],
  timeup: ["時間切れ！ 判定です！"],
};
const hash = (s) => { let n = 2166136261; for (const c of s) n = Math.imul(n ^ c.codePointAt(0), 16777619) >>> 0; return n; };
const line = (id, [text, tone]) => ({ id, voice: "host", text, ...(tone && { tone }) });
const hot = (text) => [text, HOT];
const pooled = (kind, text) => (LOUD.includes(kind) ? hot(text) : [text]);
// 同じ id なら、いつも同じ文になる。1戦の中で続けて同じ文は出さない
const pick = (kind, no, i = 0) => pooled(kind, POOL[kind][(hash(`${no}-${kind}`) + i) % POOL[kind].length]);
// 声に出す名前。記号は読まない（[ ] などは、読み方の指示として働くことがある）。記号だけの名前は、機体の型で呼ぶ
//   1文字が何文字にも伸びる文字（㍿ など）があるので、直した後にも長さを切る
export const spoken = (name, type = "standard") => [...name.normalize("NFKC").replace(/[\p{P}\p{S}\s]+/gu, " ").trim()].slice(0, 16).join("").trim() || typeName(type);
const AGAIN = ["いまの一撃を、もう一度！"], MOVE = (name) => hot(`決まり手は、${name}！`);
const KO_BOTH = hot("なんと、同時に脱落！");
const TITLE = { qual: (g) => hot(`予選、${GROUP[g]}組！`), semi: (g) => hot(`準決勝、${GROUP[g]}組！`), final: ["いよいよ、決勝です！", "決勝の、次の戦いです！", "決勝も、最後の戦いです！"].map(hot) };
const TABLE = { qualified: hot("準決勝へ進む機体が、出そろいました！"), finalists: hot("決勝へ進む機体が、決まりました！") };
const VOTE = ["さあ、優勝の発表の前に、人気賞の投票です！"];
export const speakMs = (text) => 500 + [...text].length * 130; // 読む長さの見込み

// 機体の紹介。大会で、戦いの前の画面に出す。色と名前の組を、ここで覚えてもらう
export function introCue(match, players) {
  const title = match.stage === "final" ? TITLE.final[match.round] : TITLE[match.stage](match.group);
  return { at: 0, cut: true, lines: [line(`${match.id}-title`, title), ...players.map((p, i) => line(`${match.id}-in${i}`, [`${COLOR[i]}、${typeName(p.type)}、${spoken(p.name, p.type)}！`]))] };
}

// 1戦ぶん。大事な文から場所を取り、重なる時は少し遅らせるか、読まない。names は、出場順の声に出す名前
export function battleCues(rec, no, names) {
  const rule = ruleOf(rec.gift);
  const down = fallenMs(rec) - 500, again = replayMs(rec), end = winMs(rec) - 500, taken = [], cues = []; // down から先は、倒れる姿と決まり手の見せ直し
  const add = (at, id, says, { late = 0, cut = false } = {}) => {
    const need = says.reduce((n, [text]) => n + speakMs(text), 0); let from = at;
    for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) if (from < b && from + need > a) from = b;
    if (from - at > late || (from < down && from + need > down)) return false; // 決着の声にかぶる文は読まない
    taken.push([from, from + need]); cues.push({ at: Math.round(from), cut, lines: says.map((s, i) => line(`${no}-${id}${i || ""}`, s)) }); return true;
  };
  const of = (type) => rec.events.filter((e) => e.type === type), ms = (t) => msAt(rec, t), outs = of("out"), hits = of("hit"), during = (seconds) => seconds * TICK < rec.ticks;
  const alone = rec.bots.filter((b) => b.alive).length === 1, win = rec.ranking[0].who, timeup = rec.ticks >= RULE.SECONDS * TICK && !alone;
  // 決着と勝者の名前は、1つの文にする。分けると、すぐ後の順位の合図で名前が捨てられることがある
  taken.push([end, Infinity]); cues.push({ at: Math.round(end), cut: true, lines: [line(`${no}-finish`, hot(`${comeback(rec) ? "残りわずかからの、大逆転！" : alone || timeup ? pick(timeup ? "timeup" : "finish", no)[0] : mutual(outs.filter((e) => e.t === rec.ticks)) ? "最後は、相打ち！ 判定です！" : "最後は、同時に脱落！ 判定です！"} 勝者、${names[win]}！`))] });
  if (again) { taken.push([down, end]); cues.push({ at: Math.round(down + 300), cut: true, lines: [line(`${no}-again`, AGAIN)] }, { at: Math.round(down + 500 + HIT_AT + 250), cut: true, lines: [line(`${no}-move`, MOVE(finishName(rec)))] }); }
  add(150, "open", [pick("open", no)], { cut: true });
  add(INTRO_MS, "go", [pick("go", no)], { cut: true });
  // 決勝の最終対決。時間が止まっている間に言い切る。撃破の文より先に場所を取る
  const duel = lastDuel(rec); if (duel && duel.t < rec.ticks) add(ms(duel.t) + 250, "last", [pick("showdown", no)], { cut: true });
  // 予選などの一騎打ち。始まる瞬間に合わせる。撃破の文は、その前に言い切れない時は短くなる
  const duo = of("duo")[0]; if (duo && duo.t < rec.ticks) add(ms(duo.t) + 100, "duel", [pick("duel", no)], { cut: true });
  // 撃破。同じ瞬間に2機落ちたら1つにまとめる。最後の撃破は、決着の声が受け持つ
  let left = 4;
  for (const t of new Set(outs.map((e) => e.t))) {
    const now = outs.filter((e) => e.t === t); left -= now.length; if (t >= rec.ticks) continue;
    const [e] = now, ko = now.length > 1 ? KO_BOTH : hot(e.by === null ? `${names[e.who]}、円の外で脱落！` : `${names[e.by]}が、${names[e.who]}を撃破！`), how = { late: 1500, cut: true };
    // 長くて入らない時は、短くしてでも撃破は伝える
    if (!add(ms(t), `out${t}`, [ko], how) && now.length === 1) add(ms(t), `out${t}`, [hot(`${names[e.who]}、脱落！`)], how);
  }
  if (during(rule.ZONE_START)) add(ms(rule.ZONE_START * TICK), "zone", [pick("zone", no)], { late: 2500 });
  if (hits.length) add(ms(hits[0].t), "first", [pick("first", no)], { late: 800 });
  if (during(RULE.SECONDS - 12)) add(ms((RULE.SECONDS - 12) * TICK), "hurry", [pick("hurry", no)], { late: 2500 });
  for (const e of of("heal")) add(ms(e.t), `heal${e.t}`, [[`${names[e.who]}、ここで回復！`]], { late: 1000 });
  // 残りHPが少なくなった機体。1機につき1回、1戦で2回まで。すぐに脱落する時は言わない
  let warned = 0;
  names.forEach((name, i) => {
    const at = rec.frames.findIndex((f) => f[i] && f[i][4] <= LOW_HP) * 2, out = outs.find((e) => e.who === i)?.t ?? Infinity;
    if (at >= 0 && warned < 2 && out - at > 3 * TICK && add(ms(at), `low${i}`, [hot(`${name}、もうあとがない！`)], { late: 700 })) warned++;
  });
  let n = 0, last = -Infinity;
  for (const e of hits) if (e.kind !== "gun" && e.dmg >= BIG_HIT && e.t < rec.ticks && ms(e.t) - last > 5000 && add(ms(e.t), `big${e.t}`, [pick(e.kind, no, n)], { late: 300 })) { n++; last = ms(e.t); }
  if (during(rule.ZONE_START - 5)) add(ms((rule.ZONE_START - 5) * TICK), "soon", [pick("soon", no)], { late: 1500 });
  // 何も読まない時間が8秒を超えたら、その時の様子を1つ足す。残りHPがはっきり抜けた機体がいればその名前（1戦に1回）、いなければ決まった文
  let from = INTRO_MS + 2500, told = false, idle = 0; const end3 = down - 3000;
  for (const [a, b] of [...taken, [end3, end3]].sort((p, q) => p[0] - q[0])) {
    for (; Math.min(a, end3) - from > 8000; from += 6500) {
      const at = from + 3000, f = rec.frames[Math.floor(tickAt(rec, at) / 2)] ?? [], live = f.map((x, who) => ({ who, hp: x?.[4] ?? 0 })).filter((x) => x.hp > 0).sort((p, q) => q.hp - p.hp);
      if (!told && live.length > 1 && live[0].hp - live[1].hp >= 15 && add(at, `lead${Math.round(at)}`, [[`残りHPで先頭に立つのは、${names[live[0].who]}！`]])) told = true;
      else add(at, `mid${Math.round(at)}`, [live.length > 2 ? pick("mid", no, idle++) : pick("last", no, idle++)]);
    }
    from = Math.max(from, b);
  }
  return cues.sort((a, b) => a.at - b.at);
}

// 結果の画面。1位と2位を名前で読む。rows は cup.js の scored（反則は最後に並ぶ）、names は出場順の声に出す名前
export const resultCue = (no, rows, cut, names) => ({ at: 0, cut, lines: [line(`${no}-rank${rows.map((r) => r.who + (r.dq ? "x" : "")).join("")}`, [rows.map((r, i) => (r.dq ? `${names[r.who]}は、反則。` : i < 2 ? `${i + 1}位、${names[r.who]}。` : "")).join("")])] });
export const tableCue = (kind) => (TABLE[kind] ? { at: 0, cut: true, lines: [line(`cup-${kind}`, TABLE[kind])] } : null);
const GIFT_ASK = hot("観客の差し入れタイム！ スマホで選んでください！"), GIFT = { heal: hot("差し入れは、大きな回復！"), zone: hot("差し入れは、早く縮む円！"), items: hot("差し入れは、何度も出る回復！") };
export const giftAskCue = () => ({ at: 0, cut: true, lines: [line("gift-ask", GIFT_ASK)] });
export const giftCue = (id) => ({ at: 0, cut: true, lines: [line(`gift-${id}`, GIFT[id])] });
export const voteCue = () => ({ at: 0, cut: true, lines: [line("cup-vote", VOTE)] });
const CEREMONY = ["お待たせしました。表彰です！"], DRUM = ["そして、優勝は……"], RACE = ["では、伏せていた決勝3戦目の点を、下の順位から開きます！"];
const some = (names) => `${names.slice(0, 2).join("と、")}${names.length > 2 ? "、ほか" : ""}`;
// 表彰。予想の名人 → 人気賞 → 優勝の順に発表する。名前は、声に出す名前。show は、その時に画面へ出す物（parts.js）
//   losers は、決勝の4位と3位の名前。渡した時は、伏せていた点を下の順位から1人ずつ開き、最後の2人は優勝の発表と一緒に開く
//   known は、優勝がもう決まっていた時。「そして、優勝は……」と溜めずに発表する
export function awardCues({ champion, favorites = [], seers = [], losers = null, known = false }) {
  let at = 0; const cues = [], add = (id, says, show = null, gap = 900) => { cues.push({ at, cut: !cues.length || show === "champion", show, lines: [line(`cup-${id}`, says)] }); at += speakMs(says[0]) + gap; };
  add("ceremony", CEREMONY);
  if (seers.length) add("seers", [`予想の名人は、${some(seers)}！`], "seers");
  if (favorites.length) add("favorite", [`人気賞は、${some(favorites)}！`], "favorite");
  if (losers) { add("race", RACE, "race", 1000); add("place4", [`4位は、${losers[0]}。`], "place4", 1200); add("place3", [`3位は、${losers[1]}。`], "place3", 1400); }
  if (!known) add("drum", DRUM, "drum", losers ? 2200 : 1200);
  add("champion", hot(`${champion}！ おめでとうございます！`), "champion");
  return cues;
}

// 名前の入らない、どの試合でも使い回す文の全部。先に音声を作っておくため（say.js）
export function fixedLines() {
  // 続けて読む文は battleCues と同じく別々の文。勝者の名前が続く「決着」は、ここには入らない
  const list = [...Object.entries(POOL).filter(([k]) => k !== "finish" && k !== "timeup").flatMap(([k, v]) => v.map((x) => pooled(k, x))), KO_BOTH, AGAIN, GIFT_ASK, ...Object.values(GIFT), ...[...Object.values(FINISH_NAME), "三連撃"].map(MOVE), RACE,...GROUP.map((_, g) => TITLE.qual(g)), TITLE.semi(0), TITLE.semi(1), ...TITLE.final, ...Object.values(TABLE), VOTE, CEREMONY, DRUM];
  return list.map((says, i) => line(`fixed-${i}`, says));
}
