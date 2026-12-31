// 対戦の記録から、自分の機体がどう勝ったか・なぜ負けたかを、短い文にする。画面には触らない。
//   言うのは、記録にそのまま残っていることだけ（だれが、何で、いつ、どの行の時に）。推測はしない。
import { TICK } from "./engine.js";

// 見せ直す場面。負けたなら自分が倒れた時、勝ったなら最後の1機が倒れた時。時間切れまで残ったなら、ない
export const lastBlow = (rec, me) => { const outs = rec.events.filter((e) => e.type === "out"); return outs.find((e) => e.who === me) ?? outs.find((e) => e.t === rec.ticks && e.by === me) ?? null; };

const WAY ={ gun: "射撃", melee: "格闘", missile: "ミサイル", super: "大技" }, LAST = 3 * TICK; // 倒れる前の何刻みを見るか

// 倒れた時に、書いた行がどれも使えなかった理由。記録から分かる時だけ言う
function whyNone(rec, me, t, rules) {
  const hot = [t - 1, t - 2, t - 3].some((u) => (rec.frames?.[Math.floor(u / 2)]?.[me]?.[9] ?? 0) & 2);
  if (hot) return "倒れた時は、過熱して撃つことも殴ることもできず、標準の動きをしていました。熱がたまる前に離れる行（「熱が70以上なら離れる」など）を書くと防げます。";
  const search = rules.findIndex((x) => /^いつでも → .*敵を探す$/.test(x)); // 「いつでも」の行があるのに使えないのは、この行動だけ
  return search >= 0 ? `倒れた時は、標準の動きをしていました。${search + 1}行目の「敵を探す」は、敵が見えている間は使われません。見えている敵への行（「敵が見えたら撃つ」など）を足せます。` : "倒れた時は、書いた行がどれも使えず、標準の動きをしていました。";
}

// 勝った時に足す文。撃破した相手と与えたダメージで1文、一番長く使った行で1文。分からないことは言わない
function deeds(rec, me, names, rules, ticks, last) {
  const out = [], others = rec.events.filter((e) => e.type === "out" && e.by === me && e !== last).map((e) => names[e.who]);
  const who = others.length ? `${last ? "ほかに" : "自分で"}${others.join("と")}を撃破し` : "", total = Math.round((rec.bots[me]?.damage ?? 0) / 100);
  let dealt = "";
  if (total > 0) {
    const sum = {}, n = {};
    for (const e of rec.events) if (e.type === "hit" && e.by === me && e.dmg > 0) { sum[e.kind] = (sum[e.kind] ?? 0) + e.dmg; n[e.kind] = (n[e.kind] ?? 0) + 1; }
    const [a, b] = Object.keys(sum).sort((x, y) => sum[y] - sum[x]);
    // 記録の1発ごとの値は0.1に丸めてある。丸めで入れ替わるほどの差なら、どれが一番とは言わない
    const top = !a ? "" : !b ? `、すべて${WAY[a]}でした` : sum[a] - sum[b] > (n[a] + n[b]) * 0.05 ? `、一番多いのは${WAY[a]}の約${Math.round(sum[a])}でした` : "";
    dealt = `与えたダメージは合計${total}${top || "です"}。`;
  }
  if (who || dealt) out.push(who && dealt ? `${who}、${dealt}` : who ? `${who}ました。` : dealt);
  const all = ticks?.reduce((a, b) => a + b, 0), most = all ? Math.max(...ticks) : 0, i = ticks?.indexOf(most); // 0番は、書いた行がどれも使えない時
  if (most && ticks.filter((x) => x === most).length === 1) {
    const share = `全体の${Math.round((most / all) * 100)}%`;
    if (!i) out.push(`一番長かったのは、書いた行がどれも使えない時の標準の動きです（${share}）。`);
    else if (rules[i - 1]) out.push(`一番長く使ったのは、${i}行目「${rules[i - 1]}」です（${share}）。`);
  }
  return out;
}

// rec: 対戦の記録、me: 自分の番号、names: 4機の名前、rules: 自分の作戦の文（行ごと）
// ticks: 行ごとに使った時間。サーバーの記録には入っていないので、本人の画面が別に渡す
export function howItWent(rec, me, names, rules, ticks = rec.used?.[me]) {
  const outs = rec.events.filter((e) => e.type === "out"), end = outs.find((e) => e.who === me);
  if (!end) {
    // 順位は後から反則で変わることがあるので、ここでは言わない。足す文は、記録で1位の機体だけ
    if (rec.bots.filter((b) => b.alive).length > 1) return ["時間切れまで生き残りました。順位は、撃破した数、残りHP、与えたダメージの順で決まります。", ...(rec.ranking?.[0].who === me ? deeds(rec, me, names, rules, ticks) : [])];
    const last = outs.find((e) => e.t === rec.ticks && e.by === me); // 決着の瞬間に、自分が倒した相手
    return [last ? `最後は${names[last.who]}を${WAY[last.kind]}で倒しました。` : "ほかの3機が倒れ、最後まで残りました。", ...deeds(rec, me, names, rules, ticks, last)];
  }
  const at = (end.t / TICK).toFixed(1);
  const out = [end.by === null ? `${at}秒、円の外にいる間にHPがなくなりました。` : `${at}秒、${names[end.by]}の${WAY[end.kind]}で倒れました。`];
  const near = new Set(rec.events.filter((e) => e.type === "hit" && e.to === me && e.t <= end.t && e.t > end.t - LAST).map((e) => e.by));
  if (near.size > 1) out.push(`倒れる前の3秒間に、${near.size}機から攻撃を受けていました。`);
  out.push(rules[end.row] ? `倒れた時に動いていたのは、${end.row + 1}行目「${rules[end.row]}」です。` : whyNone(rec, me, end.t, rules));
  return out;
}
