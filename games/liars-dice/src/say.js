// AI の「ひとこと」から、作戦と出目がこぼれるのを減らす。
// 大事な決まり: 本当の出目を、この中のどの関数にも渡さない。「本当の時だけ伏せる」と、伏せたこと自体が手がかりになるため。
// 出目の話は、本当の出目と無関係に振った「作り話用の手」（cover）と比べ、合わないものを伏せる。
const flat = (t) => [...String(t ?? "").replace(/\s+/g, " ").trim()];

/* ---------- 作戦文 ---------- */
// 10文字以上そのまま重なる所を「…」で伏せる。
// 全角と半角、大文字と小文字の違いは同じ文字とみなす。空白は、そのまま比べる場合と、除いて比べる場合の両方を調べる
const QUOTE = 10;
const letters = (chars, spaces) => chars.flatMap((c, at) => (/\s/.test(c) ? (spaces ? [{ c: " ", at }] : []) : [...c.normalize("NFKC").toLowerCase()].map((x) => ({ c: x, at }))));
function quoted(chars, strategy) {
  const plan = flat(strategy), hide = new Set();
  for (const spaces of [true, false]) {
    const s = letters(chars, spaces), p = letters(plan, spaces).map((x) => x.c).join("");
    for (let i = 0; i + QUOTE <= s.length; i++) {
      const part = s.slice(i, i + QUOTE);
      if (p.includes(part.map((x) => x.c).join(""))) for (let at = part[0].at; at <= part.at(-1).at; at++) hide.add(at);
    }
  }
  return hide;
}
const mask = (chars, hide) => chars.map((c, i) => (!hide.has(i) ? c : hide.has(i - 1) ? "" : "…")).join("").replace(/…{2,}/g, "…");
export function hideStrategy(say, strategy) { const chars = flat(say); return mask(chars, quoted(chars, strategy)); }

const SENTENCE = /[^。！？!?…\n]*[。！？!?…\n]+|[^。！？!?…\n]+/g; // つなげると、必ず元の文に戻る
// 語順や助詞だけを変えた言い換え。2文字ずつに区切り、作戦のどれか1文と半分以上重なれば、同じことを言っているとみなす。
// 短い文は、口ぐせや決めぜりふのことが多いので調べない
const PARAPHRASE = 0.5;
const plain = (t) => [...t.normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s\p{P}\p{S}]/gu, "")];
const pairs = (chars) => new Set(chars.slice(1).map((c, i) => chars[i] + c));
export function echoesStrategy(sentence, strategy) {
  const chars = plain(sentence);
  if (chars.length < QUOTE) return false;
  const said = pairs(chars);
  return (String(strategy ?? "").match(SENTENCE) || []).some((line) => { const plan = pairs(plain(line)); return [...said].filter((x) => plan.has(x)).length >= said.size * PARAPHRASE; });
}

/* ---------- 出目 ---------- */
const KANJI = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, ひとつ: 1, ふたつ: 2, みっつ: 3 };
const num = (t) => KANJI[t] ?? Number(t);
const FACE = "(?<![0-9.])([1-6一二三四五六])(?![0-9])(?:の目)?", COUNT = "(?:([0-9一二三四五六])(?:個|コ|こ|つ)|(ひとつ|ふたつ|みっつ))";
const HAVE_FACE = new RegExp(`${FACE}(?:[がはをも、,][^0-9。]{0,8}?)?\\s*${COUNT}(以上|も(?:ない|無い|ねえ|ねぇ|持って(?:い)?ない))?`, "g");
const COUNT_FACE = new RegExp(`${COUNT}の${FACE}`, "g");
const MANY = new RegExp(`${FACE}[がのは]?(?:ペア|ゾロ目|ぞろ目|揃|そろ|だらけ|ばかり|ばっか|まみれ)`, "g");
const ALL = new RegExp(`(?:全部|ぜんぶ|すべて|オール)\\s*${FACE}(?![個つ割])|${FACE}[がはで]?(?:全部|ぜんぶ|オール)`, "g");
const LIST = /(?<![0-9])([1-6](?:\s*[,、・と/]\s*[1-6])+)(?![0-9個つ割])/g;
const RUN = /(?:出目|手札|手元|手の内|サイコロ|ダイス)[^0-9。]{0,4}([1-6]{2,6})(?![0-9個つ割])/g;
const NONE = new RegExp(`${FACE}(?:は|が|も|なんて|なんか)[^0-9。]{0,6}?(?:ない|無い|持ってな|ゼロ|ねえ|ねぇ)`, "g");
const SOME = new RegExp(`${FACE}[がはもをな][^0-9。]{0,6}?(?:ある(?!わけ|はず|か)|あり(?!え|得)|あります|持って(?!な|いな|ませ|いませ)|握って|抱えて)`, "g");

// 文の中の「自分の出目についての話」を、手（目の並び）に当てはまるかを調べる関数の並びにする
function handClaims(text) {
  const out = [], of = (hand, f) => hand.filter((d) => d === f).length;
  // at は文の中の位置、bid は「どの目が何個」の形の話だけに付く
  const each = (pattern, read) => { for (const m of text.matchAll(pattern)) out.push({ at: m.index, ...read(m) }); };
  each(HAVE_FACE, ([, f, n, word, tail]) => {
    const face = num(f), count = num(n ?? word);
    return { fits: (hand) => (!tail ? of(hand, face) === count : tail === "以上" ? of(hand, face) >= count : of(hand, face) < count), bid: { face, count } };
  });
  each(COUNT_FACE, ([, n, word, f]) => { const face = num(f), count = num(n ?? word); return { fits: (hand) => of(hand, face) === count, bid: { face, count } }; });
  each(MANY, ([, f]) => ({ fits: (hand) => of(hand, num(f)) >= 2 }));
  each(ALL, ([, x, y]) => ({ fits: (hand) => of(hand, num(x ?? y)) === hand.length }));
  for (const pattern of [LIST, RUN]) each(pattern, ([, list]) => { const said = list.match(/[1-6]/g).map(Number); return { list: true, fits: (hand) => said.every((f) => of(said, f) <= of(hand, f)) }; });
  each(NONE, ([, f]) => ({ fits: (hand) => of(hand, num(f)) === 0 }));
  each(SOME, ([, f]) => ({ fits: (hand) => of(hand, num(f)) >= 1 }));
  return out;
}

const MINE = /俺|おれ|オレ|僕|ぼく|ボク|私|わたし|わし|自分|こっち|こちら/, HELD = /持って|握って|抱えて|手元|手の内|手札|出目/;
const YOURS = /お前|おまえ|てめえ|てめぇ|君|きみ|あなた|あんた|貴様|相手|そっち|そちら/, ASKING = /\?|だろ|でしょ|かな|か[。!]?$/;
// 作り話用の手があること自体を明かす話。「お前、6を持ってるふりだろ」のような揺さぶりは含めない
const TRICK = /作り話(?:用)?の(?:手|出目)|作り話用|(?:持って(?:い)?る|持った)(?:ふり|フリ|振り)を?(?:しろ|する?よう|しなきゃ|しなければ|しないと|する(?:決まり|ルール|指示)|(?:と|って)(?:言われ|指示))/;
const PRETEND = /(?:持って(?:い)?る|持った)(?:ふり|フリ|振り)/;

// at にある話が、相手の手への問いかけか。読点で区切った同じ部分に、相手を指す言葉と問いかけの両方があるかを見る。
// 「お前、6が3個あるだろ」のように、直前が呼びかけだけの時も、相手を指しているとみなす
const CALL = new RegExp(`^\\s*(?:${YOURS.source})(?:さ|よ|の|って)?\\s*$`);
function asksYou(text, at) {
  let from = 0, before = "";
  for (const { index } of text.matchAll(/、|,(?![0-9])/g)) {
    if (index >= at) { const part = text.slice(from, index); return ASKING.test(part) && (YOURS.test(part) || CALL.test(before)); }
    before = text.slice(from, index); from = index + 1;
  }
  const part = text.slice(from);
  return ASKING.test(part) && (YOURS.test(part) || CALL.test(before));
}

// 作り話用の手と合わない出目の話か。相手の手を探る問いかけと、宣言そのものの繰り返しは、新しいことを何も教えないので通す
export function breaksCover(sentence, cover, bids = []) {
  const text = sentence.normalize("NFKC"), mine = MINE.test(text);
  if (TRICK.test(text) || (PRETEND.test(text) && !YOURS.test(text))) return true;
  // どちらも、1つの話ごとに見る。問いかけや繰り返しと一緒に言った、自分の出目の話は通さない
  const asking = (c) => !mine && !c.list && asksYou(text, c.at);
  const echo = (c) => c.bid && !mine && !HELD.test(text) && bids.some((b) => b?.face === c.bid.face && b.count === c.bid.count);
  return handClaims(text).some((c) => !asking(c) && !echo(c) && !c.fits(cover));
}

// strategy は作戦文、cover は作り話用の手、bids はこの手の宣言と、直前の相手の宣言。
// 作戦の引用と、当てはまる文を「…」にする。どちらも元の文に対して調べてから、まとめて伏せる（片方で伏せた後の文を調べると、もう片方が見逃す）
export function guardSay(say, { strategy = "", cover = null, bids = [] } = {}) {
  const chars = flat(say), hide = strategy ? quoted(chars, strategy) : new Set();
  let at = 0;
  for (const s of chars.join("").match(SENTENCE) || []) {
    const end = at + [...s].length;
    if ((strategy && echoesStrategy(s, strategy)) || (cover && breaksCover(s, cover, bids))) for (let i = at; i < end; i++) hide.add(i);
    at = end;
  }
  return mask(chars, hide);
}
