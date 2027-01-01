// 観戦の「撮る予定」。観戦の画面は試合より少し遅れて流すので、だれがいつ倒れるかを先に知ってから、全部の倒れる瞬間に枠を取る。
// 時刻はすべて、試合の中の秒数。
export const BEFORE = 0.85, AFTER = 1.05; // 倒れる何秒前から、何秒後まで映すか
const JOIN = 0.75; // これより続けて倒れた時は、切り替えずに、1つの画面に一緒に入れる
const CUT = 0.3; // 切り替えが間に合わなくても、倒れる瞬間より、これだけ前には映す
const HOLD = 0.15; // 次の人へ切り替える前に、倒れた後をこれだけは見せる
const BRIEF = 0.4; // 落ちる物を映し始めるのを、これだけは遅らせてよい（その前に倒れた兵士を見せ終える分）

export class Reel {
  constructor() { this.clear(); }
  clear() { this.films = []; }

  // man = { t, x, z, y, by } を1つ予約する。soft は、狙い撃ちが当たっただけの時。倒れる瞬間と重なれば、そちらに譲る
  book(man, soft = false) {
    let last = this.films.at(-1);
    if (soft && last && man.t - BEFORE < last.to) return;
    if (last?.soft && !soft && last.to > man.t - BEFORE) { last.to = Math.min(last.to, man.t - BEFORE); if (last.to - last.from < BEFORE) { this.films.pop(); last = this.films.at(-1); } }
    if (last && !last.soft && man.t - last.men.at(-1).t < JOIN) { last.men.push(man); last.to = man.t + AFTER; last.view = null; return; }
    const from = Math.max(man.t - BEFORE, Math.min(last?.to ?? -Infinity, man.t - CUT));
    if (last) last.to = Math.min(last.to, from);
    this.films.push({ from, to: man.t + AFTER, men: [man], soft, view: null });
  }

  // 一緒には入らなかった時、いまの予定を分けて、順に映す。続けて倒れて、切り替えが間に合わない人たちは、分けない
  split() {
    const { from, to, men } = this.films.shift(), groups = [];
    for (const man of men) { const near = groups.at(-1); if (near && man.t - near.at(-1).t < CUT + HOLD) near.push(man); else groups.push([man]); }
    const starts = groups.map((g, i) => (i ? g[0].t - CUT : from));
    this.films.unshift(...groups.map((g, i) => ({ from: starts[i], to: starts[i + 1] ?? to, men: g, soft: false, view: null })));
    return this.films[0];
  }
  // from から to までの間（物が落ちる瞬間の前後）は、ほかの物を映さない。少し食い込むだけの予定は縮め、その間に倒れる分は捨てる。試合を決める一発だけは、残す
  // 続けて倒れた人たちの予定は、前に倒れる人と後に倒れる人に分け、間の人だけを捨てる
  // 毎コマ呼ばれる。映す人が変わらなければ、同じ予定の時刻だけを直す（作り直すと、カメラは別の予定とみなし、毎コマ切り替える）
  spare(from, to) {
    this.films = this.films.flatMap((f) => {
      if (f.to <= from || f.from >= to || f.men.some((m) => m.last)) return [f];
      const early = f.men.filter((m) => m.t + HOLD <= from + BRIEF), late = f.men.filter((m) => m.t >= to + 0.1), part = (men, more) => (men.length === f.men.length ? Object.assign(f, more) : { ...f, men, view: null, ...more });
      return [
        ...(early.length ? [part(early, { to: Math.min(f.to, Math.max(from, early.at(-1).t + HOLD)) })] : []),
        ...(late.length ? [part(late, { from: Math.max(f.from, to) })] : []),
      ];
    });
  }
  // clock までに倒れた分の予定を捨てる（隠れたタブで、場面を飛ばした時）。一緒に撮る予定だった人が残れば、残った人に合わせて撮り直す
  forget(clock) {
    this.films = this.films.filter((f) => {
      const men = f.men.filter((m) => m.t > clock);
      if (men.length && men.length < f.men.length) Object.assign(f, { men, from: Math.max(f.from, men[0].t - BEFORE), view: null });
      return men.length > 0;
    });
  }

  // いま映す物。終わった予定は捨てる
  now(clock) {
    while (this.films.length && this.films[0].to <= clock) this.films.shift();
    return this.films[0]?.from <= clock ? this.films[0] : null;
  }
  // 映している最中か、これから seconds 秒のうちに始まるか
  busy(clock, seconds) { return this.films.some((f) => f.to > clock && f.from - clock < seconds); }
}
