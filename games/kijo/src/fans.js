// 推しの兵士。観客がスマホで兵士を1人選び、名前がその兵士の上に出る。席・名前・点は、共通の観客席（worker/crowd/）が預かる。
// 観客席は、なくても、止まっても、試合は続く。ここから試合の計算（battle.js）には、何も渡さない。
// スマホに出すのは、会場の画面にもう出た物だけにする（対戦する人も、同じページを開けるため）。
import { crowdOf } from "../../../worker/crowd/index.js";
import { DROP, RULES, SIDES } from "../public/shared/rules.js";

const NAME = { blue: "青", orange: "橙" }, COLOR = { blue: "#1f6fc4", orange: "#c2540f" };
export const PICK_SECONDS = 12; // 試合が始まってから、推しを選べる長さ。撃ち合いで差がつく前に締め切る
const SEEN = 1900; // 会場の画面は、見せ場にカメラを向けるために遅れて出る。スマホが先に知らせないよう、その分だけ待つ
const READ = 12000; // 当たり・はずれを読む長さ。この後に、次の試合の推しを聞く
export const fanId = (side, number) => `${side}-${number}`;
const SOLDIERS = Array.from({ length: RULES.soldiers }, (_, i) => SIDES.map((s) => ({ id: fanId(s, i + 1), label: `${NAME[s]}${i + 1}番`, color: COLOR[s] }))).flat();
const TINT = { eraser: "#3a5f9a", sugar: "#6b5a3d", pencil: "#b3261e" }, THINGS = Object.entries(DROP.things).map(([id, { name }]) => ({ id, label: name, color: TINT[id] }));
const labelOf = (u) => `${NAME[u.side]}${u.number}番`;

export class Fans {
  constructor(env, roomId) {
    this.crowd = crowdOf(env, "kijo", roomId);
    this.line = Promise.resolve(); // 観客席への頼みごとは、順番どおりに1つずつ
    this.likes = new Set(); // だれかの推しになっている兵士
    this.timers = new Set(); this.rest = null; this.voted = null; // rest: 結果の発表が、まだ済んでいない時の続き ／ voted: 出したままの投票の片付け
  }
  run(work) { return (this.line = this.line.then(work).catch((e) => console.error("kijo_fans_error", e?.name))); }
  later(ms, work) { const id = setTimeout(() => { this.timers.delete(id); work(); }, ms); this.timers.add(id); return id; }

  async open() { return (await this.crowd.setup({ title: "机上作戦" }))?.screen ?? null; }
  async ask(no) {
    this.likes.clear(); await this.crowd.cheer(null);
    return this.crowd.ask({ id: `fan-${no}`, title: "推しの兵士を1人選んでください", note: "名前がその兵士の上に出ます。一番の働きをしたら1点", options: SOLDIERS, stay: true, secret: false, points: true });
  }
  // 締め切って、声援のボタンを出す
  async close(no) {
    const out = await this.crowd.close(`fan-${no}`, { flip: true });
    if (!out?.total) return;
    this.likes = new Set(out.people.map((p) => p.pick));
    await this.crowd.cheer({ id: `cheer-${no}`, title: "推しに声援を送ろう", options: SOLDIERS, words: ["がんばれ！", "いけー！", "よけて！"], of: `fan-${no}` });
  }
  // 机に落とす物の投票。見ている人がいなければ、すぐ done(null)。始まったら begin()、決まったら done(物)。同じ票数なら抽選
  // 落ちる所は、だれも選べない。スマホにも「両軍の間に落ちる」とだけ書く
  // used は、この試合でもう落ちた物。次の投票では選べない
  vote(no, times, used, begin, done) {
    const id = `drop-${no}-${times}`, things = THINGS.filter((t) => !used.includes(t.id)), put = () => { this.voted = null; return this.crowd.clear(id); };
    return this.run(async () => {
      this.voted = put;
      const seen = await this.crowd.ask({ id, title: "机に何を落とす？", note: "いちばん多い物が、両軍の間に落ちます。兵士は、押し出されるだけです", options: things, ms: DROP.vote * 1000 });
      if (!seen?.here) { if (seen) await put(); return done(null); }
      begin();
      this.later(DROP.vote * 1000 + 200, () => this.run(async () => {
        const out = await this.crowd.close(id, { flip: true }), most = Math.max(0, ...Object.values(out?.counts ?? {})), top = things.filter((t) => most && out.counts[t.id] === most);
        done(top[Math.floor(Math.random() * top.length)]?.id ?? null);
        this.later(4000, () => this.run(put)); // 結果を読む間だけ残して、声援の画面へ戻す
      }));
    });
  }
  // 推しが倒した・倒れたことを、その推しの人だけに知らせる
  saw(no, events, units) {
    if (!this.likes.size) return;
    const tell = (u, text) => { const pick = fanId(u.side, u.number); if (this.likes.has(pick)) this.later(SEEN, () => this.crowd.tell(text, { poll: `fan-${no}`, pick, buzz: true })); };
    for (const [name, id, , by] of events) {
      if (name !== "die") continue;
      const fell = units.find((u) => u.id === id), killer = units.find((u) => u.id === by);
      tell(fell, `推しの${labelOf(fell)}が倒れた…`); if (killer) tell(killer, `推しの${labelOf(killer)}が、${labelOf(fell)}を倒した！`);
    }
  }
  // 試合が終わった。会場の画面で結果の紙が出る頃に、一番の働きを発表する。next は、読み終わる頃に呼ぶ
  end(no, best, wait, next) {
    const show = () => { this.rest = null; return this.run(async () => { await this.crowd.show(`fan-${no}`, best && fanId(best.side, best.number)); await this.crowd.cheer(null); }); };
    this.rest = show; this.later(wait, () => { show(); this.later(READ, next); });
  }
  // 次へ進む時に、残っている知らせをやめる。まだ発表していない結果だけは、点が消えないよう、先に済ませる
  settle() { for (const id of this.timers) clearTimeout(id); this.timers.clear(); if (this.voted) this.run(this.voted); this.rest?.(); }
  off() { this.settle(); this.likes.clear(); return this.run(() => this.crowd.clear()); }
}
