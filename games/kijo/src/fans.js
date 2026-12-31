// 推しの兵士・勝つ方の予想・机に落とす物の投票。観客がスマホで選び、名前がその兵士の上に出る。席・名前・点は、共通の観客席（worker/crowd/）が預かる。
// 観客席は、なくても、止まっても、試合は続く。ここから試合の計算（battle.js）には、何も渡さない。
// スマホに出すのは、会場の画面にもう出た物だけにする（対戦する人も、同じページを開けるため）。
import { crowdOf } from "../../../worker/crowd/index.js";
import { DROP, RULES, SIDES } from "../public/shared/rules.js";

const NAME = { blue: "青", orange: "橙" }, COLOR = { blue: "#1f6fc4", orange: "#c2540f" };
// 推しを選べるのは、試合が始まるまで。短い試合は25秒ほどで終わるので、早く声援へ移る。試合の直前や途中に聞いた時だけは、聞いてからこの長さ（ミリ秒）を取る。
// その間にだれかが倒れたら、BLIND 後に締め切る（倒れたのを見てから選べると、1点が不公平になる）
export const CHOOSE = 8000;
// だれかが倒れてから、推しと予想を締め切るまでの長さ。会場の画面に出るのは、いちばん早くても 2140 ミリ秒後なので、見てからは変えられない。
// 締め切りで「何かあった」とは分かるが、会場の画面より先になるのは、ふつう0.4秒、いちばん遅い時で1.7秒ほど。だれが倒れたかは、SEEN がたつまで出さない
export const BLIND = 1800;
export const FIRST = 25; // だれも倒れなくても、試合が始まってこの秒数がたったら、推しを締め切り、机に落とす物も聞き始める
// スマホが会場の画面より先に知らせないよう、待つ長さ。会場の画面は、試合より2.14秒遅れて出て（room.js の AHEAD と stage.js の DELAY）、狙い撃ちの後のゆっくりと決着の場面で、さらに遅れる。
// AI どうしの300試合で測ると、真ん中で約2.2秒、いちばん遅い時は、通信が揺れなければ3.2秒、0.6秒揺れると3.5秒だった（test/seen.test.js）
export const SEEN = 3600;
const TRIES = 6; export const AGAIN = 2000; // 締め切りと声援のボタンが観客席に届かなかった時に、やり直す回数と間
const BET = 5000; // 勝つ方を予想できる長さ。この間は声援を送れないので、短くする
export const READ = 12000; // 当たり・はずれを読む長さ。この後に、次の試合の推しを聞く
export const fanId = (side, number) => `${side}-${number}`;
const SOLDIERS = Array.from({ length: RULES.soldiers }, (_, i) => SIDES.map((s) => ({ id: fanId(s, i + 1), label: `${NAME[s]}${i + 1}番`, color: COLOR[s] }))).flat();
const TINT = { eraser: "#3a5f9a", sugar: "#6b5a3d", pencil: "#b3261e" }, THINGS = Object.entries(DROP.things).map(([id, { name }]) => ({ id, label: name, color: TINT[id] }));
const labelOf = (u) => `${NAME[u.side]}${u.number}番`;

export class Fans {
  constructor(env, roomId) {
    this.crowd = crowdOf(env, "kijo", roomId);
    this.line = Promise.resolve(); // 観客席への頼みごとは、順番どおりに1つずつ
    this.likes = new Set(); // だれかの推しになっている兵士
    this.timers = new Set(); this.rest = null; this.voted = null; this.bet = null; // rest: 結果の発表が、まだ済んでいない時の続き ／ voted: 出したままの投票や予想の片付け ／ bet: 勝つ方の予想 { id, open, poll }
    this.left = new Set(); // 片付けが、まだ届いていない投票や予想の番号
    this.onfree = () => {}; // 途中の投票や予想を片付けた時に呼ぶ
    this.guessed = 0; //勝つ方の予想を、最後に聞いた試合の番号
    this.closing = null; // 推しの締め切りの印。やり直しは、これが替わったらやめる
    this.era = {}; // 次の試合へ進むたびに替わる印。前の試合の知らせを出さないために見る
    this.fell = 0; // この試合で、最初の1人が倒れた時刻
    this.up = SOLDIERS; this.known = ""; this.padded = 0; // up: 会場の画面で、いま立っている兵士 ／ known: 最後に見た、立っている兵士 ／ padded: 声援のボタンを出している試合の番号
  }
  run(work) { return (this.line = this.line.then(work).catch((e) => console.error("kijo_fans_error", e?.name))); }
  later(ms, work) { const id = setTimeout(() => { this.timers.delete(id); work(); }, ms); this.timers.add(id); return id; }

  async open() { return (await this.crowd.setup({ title: "机上作戦" }))?.screen ?? null; }
  sweep() { return this.crowd.clear(); } // 出したままの投票・予想・声援を、全部片付ける
  async ask(no) {
    this.likes.clear(); this.bet = null; this.padded = 0; await this.crowd.cheer(null);
    return this.crowd.ask({ id: `fan-${no}`, title: "推しの兵士を1人選んでください", note: "いちばん多く倒せば1点。倒れたら別の兵士を応援できます（点は最初の推しで決まる）", options: SOLDIERS, stay: true, secret: false, points: true });
  }
  // 推しを締め切る。まだ差が付いていない今のうちに、勝つ方の予想を聞き（bet() が true の時だけ）、その後ろに声援のボタンを用意しておく。
  // スマホは、予想が出ている間は声援のボタンを隠す。先に声援を出すと、その画面が一瞬だけ見えてしまう
  // 観客席に届かなかった時（null）は、間をあけてやり直す。次の試合へ進むか、結果を発表したら（live() が false）、やめる
  async close(no, bet = () => false) {
    const turn = (this.closing = {}), live = () => this.closing === turn;
    await this.retry(live, async () => {
      const out = await this.crowd.close(`fan-${no}`, { flip: true });
      if (out && live()) await this.closed(no, out, bet, live);
      return out;
    });
  }
  // work() が null を返したら、TRIES 回まで、AGAIN ミリ秒ずつあけてやり直す。待つ間も、ほかの頼みごとは先へ進める
  async retry(live, work, left = TRIES) {
    if (!live() || await work() || !left) return;
    this.later(AGAIN, () => this.run(() => this.retry(live, work, left - 1)));
  }
  async closed(no, out, bet, live) {
    this.likes = new Set(out.people.map((p) => p.pick));
    if (bet()) await this.guess(no);
    if (live()) await this.retry(live, () => this.pad(no));
  }
  // 声援のボタン。いま立っている兵士を1人選んで送る。倒れた兵士を応援していた人のスマホは、選び直しの画面になる（何度でも）。推しを選ばなかった人も、途中から来た人も送れる。
  // 選び直しは投票にしない。観客席に残せる投票は2つ（推しと、勝つ方の予想）だけで、3つ目を聞くと、どちらかの点が消える
  // start: この試合で選んだ推しから始める。前の試合の相手は残らない。だれも立っていなければ（相打ち）、ボタンを片付ける
  async pad(no) {
    const options = SIDES.flatMap((s) => this.up.filter((x) => x.id.startsWith(s)));
    this.padded = no; return this.crowd.cheer(!options.length ? null : { id: `cheer-${no}`, title: `${options.length > 1 ? "兵士を選んで" : `最後の${options[0].label}に`}声援を送ろう（1点は最初の推しで決まる）`, options, words: ["がんばれ！", "いけー！", "よけて！"], start: `fan-${no}` });
  }
  // 勝つ方の予想。見ている人がいなければ、すぐ片付ける
  async guess(no) {
    const id = `win-${no}`, poll = this.hold(id); this.guessed = no;
    const seen = await this.crowd.ask({ id, title: "勝つのはどっち？", note: "当たったら1点", options: SIDES.map((s) => ({ id: s, label: `${NAME[s]}軍`, color: COLOR[s] })), ms: BET, points: true });
    if (!poll.live()) return;
    if (!seen?.here) { if (seen) this.guessed = 0; return void (await poll.put()); }
    this.bet = { id, open: true, poll }; this.later(Math.min(BET + 200, this.fell ? Math.max(0, this.fell + BLIND - Date.now()) : Infinity), () => this.shut()); // 返事を待つ間に、だれかが倒れることもある
  }
  shut() {
    this.run(async () => {
      const { bet } = this; if (!bet?.open) return;
      bet.open = false; await this.crowd.close(bet.id);
      if (bet.poll.live()) await bet.poll.put(); // すぐ声援の画面へ戻す。当たり・はずれは、結果の時に知らせる
    });
  }
  // 途中で聞く投票と予想は、一度に1つだけ。put() で片付ける。片付けた後と、次へ進んだ後（settle）は live() が false になり、順番や返事を待っていた続きは、何もしない
  hold(id) {
    const put = () => { if (this.voted === put) this.voted = null; this.left.add(id); if (this.left.size > 3) this.left.delete([...this.left][0]); return this.clean(id).then(() => this.onfree()); }; // 観客席が止まったままでも、やり直しを溜めない
    this.voted = put; return { put, live: () => this.voted === put };
  }
  // 観客席は、届かなかった時に null を返す（例外にはしない）。届くまで番号を left に残し、次へ進む時に、もう一度片付ける
  async clean(id) { if (this.left.has(id) && await this.crowd.clear(id)) this.left.delete(id); }
  putAway() { const put = this.voted, again = [...this.left]; this.voted = null; for (const id of again) this.run(() => this.clean(id)); if (put) this.run(put); }
  // 机に落とす物の投票。見ている人がいなければ、すぐ done(null)。始まったら begin()、決まったら done(物)。同じ票数なら抽選
  // 落ちる所は、だれも選べない。スマホにも「両軍の間に落ちる」とだけ書く
  // used は、この試合でもう落ちた物。次の投票では選べない
  vote(no, times, used, begin, done) {
    const id = `drop-${no}-${times}`, things = THINGS.filter((t) => !used.includes(t.id)), { put, live } = this.hold(id);
    return this.run(async () => {
      if (!live()) return;
      const seen = await this.crowd.ask({ id, title: "机に何を落とす？", note: "いちばん多い物が、両軍の間に落ちます。兵士は、押し出されるだけです", options: things, ms: DROP.vote * 1000 });
      if (!live()) return;
      if (!seen?.here) { await put(); return void done(null); } // 返事がなかった時（null）も、観客席では開いているかもしれないので、片付ける
      begin();
      this.later(DROP.vote * 1000 + 200, () => this.run(async () => {
        if (!live()) return;
        const top = (await this.crowd.close(id))?.top ?? [], thing = top[Math.floor(Math.random() * top.length)] ?? null;
        if (!live()) return;
        done(thing); await put(); // すぐ声援の画面へ戻す。何に決まったかは、落ちた後に出す（landed）
      }));
    });
  }
  // 物が机に落ちた。会場の画面で落ちた後に、短い知らせで出す。影が出た時に知らせると、会場の画面がピンセットの救助を映していて題字を待たせている時に、スマホの方が先になる
  landed(kind) {
    const { era } = this;
    this.later(SEEN, () => this.run(() => this.era === era && this.crowd.tell(`${THINGS.find((x) => x.id === kind).label}が机に落ちました`)));
  }
  // 推しが倒した・倒れたことを、その推しの人だけに知らせる。
  // 途中で推しを聞いた時は、最初の1人が倒れてもまだ締め切る前なので、だれの推しかは、知らせる時になってから見る。立っている兵士が変わったら（倒れた・ピンセットで戻った）、声援のボタンも出し直す。
  // 知らせが届くのは、最初に選んだ兵士のことだけ
  saw(no, events, units) {
    const up = SOLDIERS.filter((x) => units.some((u) => !u.dead && fanId(u.side, u.number) === x.id)), known = up.map((x) => x.id).join();
    if (known !== this.known) { this.known = known; this.later(SEEN, () => { this.up = up; if (this.padded === no) this.run(() => this.padded === no && this.pad(no)); }); }
    const tell = (u, text) => { const pick = fanId(u.side, u.number); this.later(SEEN + 200, () => this.run(() => this.likes.has(pick) && this.crowd.tell(text, { poll: `fan-${no}`, pick, buzz: true }))); };
    for (const [name, id, what, by] of events) {
      if (name === "landed") this.landed(what);
      if (name !== "die") continue;
      if (!this.fell) { this.fell = Date.now(); this.later(BLIND, () => this.shut()); } // 人数の差を見てからは、予想を変えられない
      const fell = units.find((u) => u.id === id), killer = units.find((u) => u.id === by);
      tell(fell, `推しの${labelOf(fell)}が倒れた… 残った兵士を選んで、応援を続けよう`); if (killer && killer.side !== fell.side) tell(killer, `推しの${labelOf(killer)}が、${labelOf(fell)}を倒した！`);
    }
  }
  // 試合が終わった。会場の画面で結果の紙が出る頃に、一番の働きと、勝った側を発表する。next は、読み終わる頃に呼ぶ。paid は、点が観客席に届いた時に呼ぶ
  end(no, best, winner, wait, next, paid = () => {}) {
    this.shut(); // 予想をまだ受け付けていたら、すぐ締め切る。対戦している人の端末には、もう結果が出ているので、待つと、勝った側へ変えられる。スマホに出るのは、時間切れと同じ「締め切り」だけ
    const show = () => {
      this.rest = null; this.padded = 0; this.closing = null;
      return this.run(async () => { const bet = this.guessed === no; this.bet = null; if (await this.award({ no, best, winner, bet })) paid(); });
    };
    this.rest = show; this.later(wait, () => { show(); this.later(READ, next); });
  }
  // 当たった人に点を付け、結果をスマホに出す。bet: 勝つ方の予想も聞いた。届いたら true。同じ試合で何度呼んでも、点は1回だけ（観客席の show が見ている）
  async award({ no, best, winner, bet }) {
    if (!await this.shown(`fan-${no}`, best && fanId(best.side, best.number))) return false;
    await this.crowd.cheer(null); if (!bet) return true;
    const id = `win-${no}`; if (!await this.shown(id, winner)) return false;
    for (const s of winner ? SIDES : []) await this.crowd.tell(s === winner ? `予想が当たり！ 勝ったのは${NAME[winner]}軍（+1点）` : `予想ははずれ… 勝ったのは${NAME[winner]}軍`, { poll: id, pick: s });
    return true;
  }
  // 観客席は、届かなかった時も、聞いた物がもう無い時も null を返す。つながっているのに2回続けて null なら、もう無いとみなして先へ進む
  async shown(id, answer) { return !!(await this.crowd.show(id, answer) || (await this.crowd.status() && (await this.crowd.show(id, answer), true))); }
  // 次へ進む時に、残っている知らせをやめる。まだ発表していない結果だけは、点が消えないよう、先に済ませる
  settle() { this.era = {}; for (const id of this.timers) clearTimeout(id); this.timers.clear(); this.fell = 0; this.up = SOLDIERS; this.known = ""; this.padded = 0; this.closing = null; this.putAway(); this.rest?.(); }
  off() { this.settle(); this.likes.clear(); this.bet = null; return this.run(() => this.crowd.clear()); }
}
