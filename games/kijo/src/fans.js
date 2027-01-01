// 推しの兵士・勝つ方の予想・机に落とす物の投票。観客がスマホで選び、名前がその兵士の上に出る。席・名前・点は、共通の観客席（worker/crowd/）が預かる。
// 観客席は、なくても、止まっても、試合は続く。ここから試合の計算（battle.js）には、何も渡さない。
// スマホに出すのは、会場の画面にもう出た物だけにする（対戦する人も、同じページを開けるため）。
import { crowdOf } from "../../../worker/crowd/index.js";
import { DROP, RULES, SIDES } from "../public/shared/rules.js";

const NAME = { blue: "青", orange: "橙" }, COLOR = { blue: "#1f6fc4", orange: "#c2540f" };
// 推しを選べるのは、試合が始まるまで。短い試合は25秒ほどで終わるので、早く声援へ移る。試合の直前や途中に聞いた時だけは、聞いてからこの長さ（ミリ秒）を取る。
// その間にだれかが倒れたら、BLIND 後に締め切る。点になるのは、倒れた時刻までに選んだ答えだけ（award）
export const CHOOSE = 8000;
// だれかが倒れてから、推しと予想の受付を閉じるまでの長さ。会場の画面に出るのは、いちばん早くても 2140 ミリ秒後なので、その前に閉じる。
// すぐ閉じないのは、閉じると「何かあった」と分かるため。会場の画面より先になるのは、ふつう0.4秒、いちばん遅い時で1.7秒ほど。だれが倒れたかは、SEEN がたつまで出さない。
// 対戦している人の画面には、この遅れがなく、閉じる前に見てから変えられる。だから、点が付くかどうかを、閉じた時刻や会場の画面の時刻で決めないこと
export const BLIND = 1800;
export const FIRST = 25; // だれも倒れなくても、試合が始まってこの秒数がたったら、推しを締め切り、机に落とす物も聞き始める
// スマホが会場の画面より先に知らせないよう、待つ長さ。会場の画面は、試合より2.14秒遅れて出て（room.js の AHEAD と stage.js の DELAY）、狙い撃ちの後のゆっくりと決着の場面で、さらに遅れる。
// AI どうしの300試合で測ると、真ん中で約2.2秒、いちばん遅い時は、通信が揺れなければ3.2秒、0.6秒揺れると3.5秒だった（test/seen.test.js）
export const SEEN = 3600;
export const TRIES = 6, AGAIN = 2000; // 締め切り・声援のボタン・点が観客席に届かなかった時に、やり直す回数と間
const BET = 5000; // 勝つ方を予想できる長さ。この間は声援を送れないので、短くする
export const READ = 12000; // 当たり・はずれを読む長さ。この後に、次の試合の推しを聞く
export const fanId = (side, number) => `${side}-${number}`;
// 色の最後の1桁は、兵士の番号。見ても違いは分からない。スマホのボタンに付く目印は色だけなので、だれかが倒れても残りの兵士のボタンが動かないよう、public/seat.css がこの桁で列を決める
const SOLDIERS = Array.from({ length: RULES.soldiers }, (_, i) => SIDES.map((s) => ({ id: fanId(s, i + 1), label: `${NAME[s]}${i + 1}番`, color: `${COLOR[s].slice(0, -1)}${i + 1}` }))).flat();
const TINT = { eraser: "#3a5f9a", sugar: "#6b5a3d", pencil: "#b3261e" }, THINGS = Object.entries(DROP.things).map(([id, { name }]) => ({ id, label: name, color: TINT[id] }));
const RULE = "得点は最初の兵士が倒れるまでに選んだ答えで決まります"; // 受付は BLIND だけ長く開いているので、いつまでの答えが点になるかを、推しと予想の説明に書く。説明は全部で60文字まで（観客席の LIMITS.text）
const labelOf = (u) => `${NAME[u.side]}${u.number}番`;

export class Fans {
  constructor(env, roomId) {
    this.crowd = crowdOf(env, "kijo", roomId);
    this.line = Promise.resolve(); // 観客席への頼みごとは、順番どおりに1つずつ
    this.likes = new Set(); // だれかの推しになっている兵士
    this.timers = new Set(); this.waking = 0; this.voted = null; this.bet = null; // waking: 次に続きをする予約（wake） ／ voted:出したままの投票や予想の片付け ／ bet: 勝つ方の予想 { id, open, poll }
    this.left = new Set(); // 片付けが、まだ届いていない投票や予想の番号
    this.onfree = () => {}; // 途中の投票や予想を片付けた時に呼ぶ
    this.onlock = () => {}; // 推しの締め切りが、観客席に届いた時に呼ぶ
    this.nopoint = 0; // 推しを聞けず、声援だけを送る試合の番号
    this.guessed = 0; //勝つ方の予想を、最後に聞いた試合の番号
    this.telling = null; // 予想の当たり・はずれを知らせている印。次の推しか声援を出したら、2回目は出さない
    this.closing = null; // 推しの締め切りの印。やり直しは、これが替わったらやめる
    this.era = {}; // 次の試合へ進むたびに替わる印。前の試合の知らせを出さないために見る
    this.fell = 0; // この試合で、最初の1人が倒れた時刻
    this.up = SOLDIERS; this.known = ""; this.padded = 0; // up: 会場の画面で、いま立っている兵士 ／ known: 最後に見た、立っている兵士 ／ padded: 声援のボタンを出している試合の番号
  }
  run(work) { return (this.line = this.line.then(work).catch((e) => console.error("kijo_fans_error", e?.name))); }
  later(ms, work) { const id = setTimeout(() => { this.timers.delete(id); work(); }, ms); this.timers.add(id); return id; }
  wake(ms, work) { clearTimeout(this.waking); this.timers.delete(this.waking); this.waking = this.later(ms, work); } // 続きの予約は、いつも1つだけ

  async open() { return (await this.crowd.setup({ title: "机上作戦" }))?.screen ?? null; }
  // 出したままの物を片付ける。all なら、投票・予想・声援の全部。そうでなければ、片付けが届かなかった投票と予想だけ。全部届いたら true
  async tidy(all) {
    if (all) { if (!await this.crowd.clear()) return false; this.left.clear(); }
    for (const id of [...this.left]) await this.clean(id);
    return !this.left.size;
  }
  // keep: 前の返事が遅れただけで、もう受付が始まっていることがある。その間に選んだ推しを消さずに、続ける
  async ask(no) {
    this.likes.clear(); this.bet = this.telling = null; this.padded = 0; await this.crowd.cheer(null);
    return this.crowd.ask({ id: `fan-${no}`, title: "推しの兵士を1人選んでください", note: `いちばん多く倒せば1点。${RULE}。推しが倒れたら、別の兵士を応援できます`, options: SOLDIERS, stay: true, secret: false, points: true, keep: true });
  }
  // 推しの受付が、観客席で始まっているか（ask の返事が無かった時に確かめる）。届かなければ null
  there(no) { return this.crowd.has(`fan-${no}`); }
  // 推しを締め切る。まだ差が付いていない今のうちに、勝つ方の予想を聞き（bet() が true の時だけ）、その後ろに声援のボタンを用意しておく。
  // スマホは、予想が出ている間は声援のボタンを隠す。先に声援を出すと、その画面が一瞬だけ見えてしまう
  // 観客席に届かなかった時（null）は、間をあけてやり直す。次の試合へ進むか、結果を発表したら（live() が false）、やめる
  async close(no, bet = () => false) {
    const turn = (this.closing = {}), live = () => this.closing === turn;
    await this.retry(live, async () => {
      const out = await this.lock(no);
      if (out && live()) await this.closed(no, out, bet, live);
      return out;
    });
  }
  // 推しの受付だけを締め切る。届いたら onlock(番号) を呼ぶ
  async lock(no) { const out = await this.crowd.close(`fan-${no}`, { flip: true }); if (out) this.onlock(no); return out; }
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
  // points: false は、推しを聞けなかった試合（一番の働きの1点は付かない）。倒れて出し直す時も、同じ文にする
  async pad(no, points = this.nopoint !== no) {
    this.telling = null; if (!points) this.nopoint = no;
    const options = SIDES.flatMap((s) => this.up.filter((x) => x.id.startsWith(s)));
    this.padded = no; return this.crowd.cheer(!options.length ? null : { id: `cheer-${no}`, title: `${options.length > 1 ? "兵士を選んで" : `最後の${options[0].label}に`}声援を送ろう（${points ? "1点は最初の推しで決まる" : "この試合は、点は付きません"}）`, options, words: ["がんばれ！", "いけー！", "よけて！"], start: `fan-${no}` });
  }
  // 勝つ方の予想。見ている人がいなければ、すぐ片付ける
  async guess(no) {
    const id = `win-${no}`, poll = this.hold(id); this.guessed = no;
    const seen = await this.crowd.ask({ id, title: "勝つのはどっち？", note: `当たったら1点。${RULE}`, options: SIDES.map((s) => ({ id: s, label: `${NAME[s]}軍`, color: COLOR[s] })), ms: BET, points: true });
    if (!poll.live()) return;
    if (!seen?.here) { if (seen) this.guessed = 0; return void (await poll.put()); }
    this.bet = { id, open: true, poll }; this.later(Math.min(BET + 200, this.fell ? Math.max(0, this.fell + BLIND - Date.now()) : Infinity), () => this.shut()); // 返事を待つ間に、だれかが倒れることもある
  }
  // 予想を締め切る。決着した時も、すぐ締め切る。対戦している人の端末には、もう結果が出ているので、待つと、勝った側へ変えられる。スマホに出るのは、時間切れと同じ「締め切り」だけ
  // 締め切りだけは、順番（run）に並ばず、すぐに頼む。声援のボタンなどの返事を待つと、兵士が倒れたのを見てから変えられる。それでも遅れた分は、award が受け付けた時刻で見分ける
  async shut() {
    const { bet } = this; if (!bet?.open) return;
    bet.open = false; await this.crowd.close(bet.id);
    await this.run(() => bet.poll.live() && bet.poll.put()); // すぐ声援の画面へ戻す。当たり・はずれは、結果の時に知らせる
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
  // 最初の1人が倒れた。この時刻より後に変えた推しと予想には、受付が開いていても、点を付けない（award）。何度呼んでも、時刻は最初の1回のまま
  // 配信（saw）は計算2回に1回なので、それを待って時刻を決めると、倒れてから配信までの間に変えた答えに、点が付いてしまう
  // open: 推しを、まだ締め切れていない。倒れた時刻を観客席へ知らせ、締め切りが届かない間に何度選び直されても、間に合った推しが残るようにする
  fallen(no, open = false) {
    if (this.fell) return;
    const at = (this.fell = Date.now()), { era } = this; this.later(BLIND, () => this.shut());
    if (open) this.retry(() => this.era === era, () => this.crowd.mark(`fan-${no}`, at)); // 予想は5秒で必ず閉じ、選び直せる数が観客席の覚えておく数を超えないので、知らせない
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
      this.fallen(no); // ふつうは、部屋が先に呼んでいる（room.js の noteFall）
      const fell = units.find((u) => u.id === id), killer = units.find((u) => u.id === by);
      tell(fell, `推しの${labelOf(fell)}が倒れた… 残った兵士を選んで、応援を続けよう`); if (killer && killer.side !== fell.side) tell(killer, `推しの${labelOf(killer)}が、${labelOf(fell)}を倒した！`);
    }
  }
  hush() { this.padded = 0; return this.crowd.cheer(null); } // 声援のボタンを片付ける
  // 当たった人に点を付け、結果をスマホに出す。bet: 勝つ方の予想も聞いた。両方の返事があった時だけ true。同じ試合で何度呼んでも、点は1回だけ（観客席の show が見ている）
  // fell: 最初の1人が倒れた時刻 ／ over: 決着した時刻。見てから変えた答えに点を付けないよう、間に合ったかは、観客席が答えを受け付けた時刻で決める。締め切りの返事が届いたかどうかは、点に関係しない
  // 推しも予想も、最初の1人が倒れた時刻まで。対戦している人の画面にはすぐ出るので、会場の画面の遅れは足さない。後から変えた人は、間に合った最後の答えで決まる
  // 前のバージョンで保存した試合には、fell が無く、over だけの物がある
  // 推しと予想は、別々に点を付ける。片方の返事が届かなくても、もう片方は付ける。返事があった方は、渡された due に印（fan・win）を残し、やり直す時は、まだの方だけを頼む
  async award(due) {
    const { no, best, winner, bet, fell, over } = due, by = fell ?? over ?? Infinity;
    this.padded = 0; this.closing = null; this.bet = null; // 締め切りと声援のやり直しも、ここで終わり
    if (!due.fan) due.fan = !!await this.crowd.show(`fan-${no}`, best && fanId(best.side, best.number), { by });
    if (due.fan) await this.crowd.cheer(null);
    if (bet && !due.win) due.win = !!await this.crowd.show(`win-${no}`, winner, { by });
    if (!due.fan || (bet && !due.win)) return false;
    if (bet) await this.news(due);
    return true;
  }
  // 予想の当たり・はずれは、結果の画面には残せない（観客席が残して見せるのは、推しの方）。知らせは4秒で消え、その時につながっていないスマホには届かないので、結果を読む間に、もう一度だけ出す
  async news({ no, winner }) {
    const now = (this.telling = {}), tell = async () => { for (const s of SIDES) await this.crowd.tell(!winner ? "引き分けでした。勝つ方の予想に、点は付きません" : s === winner ? `予想が当たり！ 勝ったのは${NAME[winner]}軍（+1点）` : `予想ははずれ… 勝ったのは${NAME[winner]}軍`, { poll: `win-${no}`, pick: s }); };
    await tell(); this.later(READ / 2, () => this.run(() => this.telling === now && tell()));
  }
  // 次へ進む時に、残っている知らせと予約をやめる。続きの予約は、部屋（openSeats）が取り直す
  settle() { this.era = {}; for (const id of this.timers) clearTimeout(id); this.timers.clear(); this.likes.clear(); this.fell = 0; this.up = SOLDIERS; this.known = ""; this.padded = 0; this.closing = null; this.putAway(); }
  off() { this.settle(); this.bet = null; return this.run(() => this.crowd.clear()); }
}
