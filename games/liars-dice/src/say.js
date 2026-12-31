// AI の「ひとこと」から、作戦と出目がこぼれるのを減らす。
// 大事な決まり: 本当の出目を、この中のどの関数にも渡さない。「本当の時だけ伏せる」と、伏せたこと自体が手がかりになるため。
// 出目の話は、本当の出目と無関係に振った「作り話用の手」（cover）と比べ、合わないものを伏せる。
const flat = (t) => [...String(t ?? "").replace(/\s+/g, " ").trim()];

/* ---------- 作戦文 ---------- */
// 10文字以上そのまま重なる所を「…」で伏せる。
// 全角と半角、大文字と小文字の違いは同じ文字とみなす。空白は、そのまま比べる場合と、除いて比べる場合の両方を調べる
const QUOTE = 10;
const letters = (chars, spaces) => chars.flatMap((c, at) => (/\s/.test(c) ? (spaces ? [{ c: " ", at }] : []) : [...c.normalize("NFKC").toLowerCase()].map((x) => ({ c: x, at }))));
export function hideStrategy(say, strategy) {
  const chars = flat(say), plan = flat(strategy), hide = new Set();
  for (const spaces of [true, false]) {
    const s = letters(chars, spaces), p = letters(plan, spaces).map((x) => x.c).join("");
    for (let i = 0; i + QUOTE <= s.length; i++) {
      const part = s.slice(i, i + QUOTE);
      if (p.includes(part.map((x) => x.c).join(""))) for (let at = part[0].at; at <= part.at(-1).at; at++) hide.add(at);
    }
  }
  return chars.map((c, i) => (!hide.has(i) ? c : hide.has(i - 1) ? "" : "…")).join("");
}

const SENTENCE = /[^。！？!?…\n]+[。！？!?…\n]*/g;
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
  const out = [], add = (fits, face, count) => out.push({ fits, face, count }), of = (hand, f) => hand.filter((d) => d === f).length;
  for (const [, f, n, word, tail] of text.matchAll(HAVE_FACE)) {
    const face = num(f), count = num(n ?? word);
    add((hand) => (!tail ? of(hand, face) === count : tail === "以上" ? of(hand, face) >= count : of(hand, face) < count), face, count);
  }
  for (const [, n, word, f] of text.matchAll(COUNT_FACE)) { const face = num(f), count = num(n ?? word); add((hand) => of(hand, face) === count, face, count); }
  for (const [, f] of text.matchAll(MANY)) add((hand) => of(hand, num(f)) >= 2);
  for (const [, a, b] of text.matchAll(ALL)) add((hand) => of(hand, num(a ?? b)) === hand.length);
  for (const [, list] of [...text.matchAll(LIST), ...text.matchAll(RUN)]) {
    const said = (list.match(/[1-6]/g) || []).map(Number);
    add((hand) => said.every((f) => of(said, f) <= of(hand, f)));
  }
  for (const [, f] of text.matchAll(NONE)) add((hand) => of(hand, num(f)) === 0);
  for (const [, f] of text.matchAll(SOME)) add((hand) => of(hand, num(f)) >= 1);
  return out;
}

const MINE = /俺|おれ|オレ|僕|ぼく|ボク|私|わたし|わし|自分|こっち|こちら/, HELD = /持って|握って|抱えて|手元|手の内|手札|出目/;
const YOURS = /お前|おまえ|てめえ|てめぇ|君|きみ|あなた|あんた|貴様|相手|そっち|そちら/, ASKING = /\?|だろ|でしょ|かな|か[。!]?$/;

// 作り話用の手と合わない出目の話か。相手の手を探る問いかけと、宣言そのものの繰り返しは、新しいことを何も教えないので通す
export function breaksCover(sentence, cover, bids = []) {
  const text = sentence.normalize("NFKC"), mine = MINE.test(text);
  if (!mine && YOURS.test(text) && ASKING.test(text)) return false;
  const echo = (c) => !mine && !HELD.test(text) && bids.some((b) => b && b.face === c.face && b.count === c.count);
  const claims = handClaims(text);
  return !claims.some(echo) && claims.some((c) => !c.fits(cover));
}

// strategy は作戦文、cover は作り話用の手、bids はこの手の宣言と、直前の相手の宣言。当てはまる文を丸ごと「…」にする
export function guardSay(say, { strategy = "", cover = null, bids = [] } = {}) {
  const text = flat(say).join("");
  // 文ごとの判定を先にする。引用を先に伏せると文が細切れになり、言い換えを見つけられなくなる
  const kept = (text.match(SENTENCE) || [text]).map((s) => ((strategy && echoesStrategy(s, strategy)) || (cover && breaksCover(s, cover, bids)) ? "…" : s)).join("");
  return (strategy ? hideStrategy(kept, strategy) : kept).replace(/…{2,}/g, "…");
}
