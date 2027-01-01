// 試合中の表示。上に両軍の人数・時間・優勢、横に倒れた記録、中央に見せ場の大きな文字、下に実況の字幕と、道具（人）か作戦（AI）。
import { ITEM, KIND, SIDE_NAME, fill, h, icon } from "./util.js";
import { dist } from "./shared/battlefield.js";
import { CALM, DROP, FRAG, RULES, SIDES, SNIPE, leftOf, other } from "./shared/rules.js";

export { leftOf }; // 計算は、作戦タイムの戦況の文（shared/council.js）と同じ物を使う
const standing = (f, side) => f.units.filter((u) => SIDES[u[1]] === side && u[8] > 0).length;
// 実況の文を、画面のほかの所と同じ呼び名にして字幕に出す。声は作った時の文のまま（文を変えると、声とずれる）
export const shown = (text) => text.replaceAll("青チーム", "青軍").replaceAll("オレンジチーム", "橙軍").replaceAll("両チーム", "両軍").replaceAll("どのう", "土のう");

const clock = (s) => { const n = Math.max(0, Math.ceil(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
const HOW = { frag: "投げる場所を押す", smoke: "煙を出す場所を押す", wall: "置く場所を押す。横に引くと向きが決まる" }; // 道具のボタンを押した後の案内
const CAUSE = { boom: ["frag", "手榴弾"], snipe: ["scope", "狙い撃ち"], shot: ["shot", "銃"] };

export function hud({ me, sounds, onarm }) {
  const camp = Object.fromEntries(SIDES.map((s) => {
    const c = { name: h("b", { class: "name" }), kind: h("span", { class: "kind" }), wins: h("span", { class: "wins" }), left: h("strong", {}, String(RULES.soldiers)), men: h("ol", { class: "men" }), items: h("ul", { class: "items" }) };
    c.el = h("section", { class: `camp ${s}`, "aria-label": `${SIDE_NAME[s]}軍` }, h("div", { class: "who" }, c.name, h("p", { class: "sub" }, c.kind, c.wins), c.men, c.items), c.left);
    return [s, c];
  }));
  const time = h("time", {}), share = h("i", {}), lead = h("p", { class: "lead" }), kills = h("ol", { class: "kills", "aria-label": "倒れた記録" }), feed = h("p", { class: "feed", role: "status" });
  const shoutText = h("b", {}), shoutSub = h("span", {}), shout = h("div", { class: "shout", role: "status" }, shoutText, shoutSub);
  const acts = Object.fromEntries(SIDES.map((s) => [s, h("p", { class: `act ${s}` })])); // 動いた作戦（観戦だけ）
  const words = h("p", { class: "caption", hidden: true }); // 実況の字幕
  const top = h("header", { class: "top" }, h("div", { class: "score" }, camp.blue.el, h("div", { class: "clock" }, time, lead), camp.orange.el), h("div", { class: "share", role: "img", "aria-label": "優勢" }, share), kills, !me && h("div", { class: "acts" }, acts.blue, acts.orange));

  const tools = Object.fromEntries(Object.keys(ITEM).map((k, i) => {
    const n = h("b", {}, String(RULES.items[k])), b = h("button", { type: "button", class: "tool", "aria-pressed": "false", title: `キー ${i + 1}`, onclick: () => onarm(k) }, icon(k), h("span", {}, ITEM[k]), n);
    return [k, { b, n }];
  }));
  const bar = h("div", { class: "tools" }, Object.values(tools).map((t) => t.b)), charge = h("i", {}), aimText = h("span", {}), aim = h("p", { class: "aim" }, charge, aimText), orders = h("ol", { class: "orders" });
  const bottom = h("footer", { class: "bottom" }, words, feed, aim, bar, orders);
  let human = false, readyAt = 0, plan = null, last = null, cooling = false, fired = 0, synced = false, cause = "shot", fallen = { at: -9999, count: 0, side: null }, rank = 0; // cooling: 狙い撃ちを待っている。fired: 動いた決まりの数
  let warned = -9999, spoke = 0, flipped = null; // flipped: 「逆転！」を出している間の、上回った軍 ／ warned: 「逃げろ！」を出した時刻 ／ spoke: 字幕を出した時刻
  const timers = {}, keys = {};
  const after = (name, ms, work) => { clearTimeout(timers[name]); timers[name] = setTimeout(work, ms); };
  const restart = (e, cls) => { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); };

  const say = (text, tone = "") => { feed.textContent = text; feed.className = `feed show ${tone}`; after("feed", 2400, () => { feed.className = "feed"; }); };

  // 見せ場の大きな文字。大事な方（weight が大きい方）を残す
  function big(text, { sub = "", tone = "", weight = 1, seconds = 1.5 } = {}) {
    if (weight < rank) return false;
    rank = weight; flipped = null; shoutText.textContent = text; shoutSub.textContent = sub;
    shout.className = `shout ${tone}`; shout.style.setProperty("--n", [...text].length); restart(shout, "show"); // --n: 勝ち名乗りの文字を、幅に収まる大きさにする
    after("shout", seconds * 1000, quiet); return true;
  }
  const quiet = () => { clearTimeout(timers.shout); rank = 0; flipped = null; shout.className = "shout"; };
  const mute = () => { clearTimeout(timers.words); words.hidden = true; }; // 字幕を消す。前の字幕のタイマーも解く（次の字幕を、途中で消さないように）

  // 書いた作戦の決まりが動いた。観戦の画面で、その軍の側に出す
  function ordered([side, what]) {
    const e = acts[side]; fill(e, h("small", {}, "作戦発動"), h("b", {}, what)); restart(e, "show"); after(`act-${side}`, 3200, () => e.classList.remove("show")); sounds.rule();
  }

  function fell(unit, by, stage, won) { // won: 自分の指示が効いて倒した時の一言（stage.js）
    const [picture, label] = CAUSE[cause], killer = by ? stage.units?.get(by) : null, tag = (u) => h("b", { class: u.side }, `${SIDE_NAME[u.side]}${u.number}`);
    const row = h("li", { "aria-label": `${SIDE_NAME[unit.side]}軍の${unit.number}番が、${label}で倒れた` }, killer && tag(killer), icon(picture), h("s", {}, tag(unit)));
    kills.prepend(row); setTimeout(() => row.remove(), 7000);
    while (kills.children.length > (me ? 3 : 5)) kills.lastChild.remove();
    if (cause === "boom") won = null; // 手榴弾は、動かした先とは関わりがない
    // 続けて倒れた時は、まとめて1つの見せ場にする
    const now = performance.now(); if (now - spoke > 900) words.hidden = true; // 人数が変わったので、前の字幕（「リード！」など）は残さない
    const winner = other(unit.side), hero = killer && (me || stage.onscreen(killer)) ? killer : null; // 倒した兵士が画面の外にいる時は、大きな文字では言わない（見ている人が探してしまう）
    fallen = now - fallen.at < 700 ? { at: now, count: fallen.count + 1, side: fallen.side === unit.side ? unit.side : null, same: fallen.same && fallen.cause === cause, cause } : { at: now, count: 1, side: unit.side, same: true, cause };
    if (fallen.count > 1) big(!fallen.side ? "相打ち！" : fallen.same && cause === "boom" ? `${fallen.count}人まとめて！` : `続けて${fallen.count}人！`, { sub: fallen.same ? label : "", // 倒れ方が違う時は、1つの倒れ方を書かない
 tone: fallen.side ? winner : "gold", weight: 4, seconds: 1.8 });
    else if (cause === "snipe") big("狙い撃ち！", { sub: `${hero ? `${SIDE_NAME[hero.side]}${hero.number}番が、` : ""}${SIDE_NAME[unit.side]}${unit.number}番を倒した`, tone: winner, weight: 4, seconds: 1.8 });
    else if (!me) big(hero ? `${SIDE_NAME[hero.side]}${hero.number}番が${SIDE_NAME[unit.side]}${unit.number}番を倒した！` : `${SIDE_NAME[unit.side]}${unit.number}番 倒れる`, { sub: label, tone: `${winner} long`, weight: 2, seconds: 1.8 });
    else if (won && !won.startsWith("動かした") && killer) big(won, { sub: `動かした${killer.number}番が、敵の${unit.number}番を倒した`, tone: me, weight: 3, seconds: 1.6 });
    if (me) say(unit.side === me ? `味方の${unit.number}番が倒れた（${label}）` : `${won ?? ""}敵の${unit.number}番を倒した（${label}）`, unit.side === me ? "warn" : "good");
  }

  return {
    top, bottom, shout, say, big, quiet,
    arm(tool) { for (const [k, t] of Object.entries(tools)) t.b.setAttribute("aria-pressed", String(k === tool)); if (tool) say(HOW[tool]); else if (Object.values(HOW).includes(feed.textContent)) feed.className = "feed"; }, // 取り消したら、案内も消す

    state(view) {
      for (const s of SIDES) {
        const p = view.sides[s], away = p.kind === "human" && !p.here;
        camp[s].name.textContent = p.rival > 0 && innerWidth < 560 ? p.name.split("の").at(-1) : p.name; // 狭い画面では、勝ち抜きの相手を短い名前（ホチキスなど）で呼ぶ
        camp[s].kind.textContent = away ? "接続が切れています" : { ai: "AIが指揮", human: s === me ? "あなたが指揮" : "人が指揮", program: KIND.program }[p.kind];
        camp[s].wins.textContent = view.wins[s] ? `${view.wins[s]}勝` : "";
      }
      human = !!me && view.sides[me].kind === "human" && !view.strategyTime; // 作戦タイムのある試合では、手で使う道具と狙い撃ちを出さない
      plan = me && view.sides[me].kind === "ai" ? view.mine.plan : null;
      bar.hidden = aim.hidden = !human; orders.hidden = !plan;
    },

    // 実況の字幕。読み終わる頃に消す。次の文が来たら、すぐ入れ替える。stay = 次の試合まで消さない（決着の一言）
    caption(line, stay = false) { mute(); if (!line) return; const text = shown(line.text); words.textContent = text; words.hidden = false; spoke = performance.now(); if (!stay) after("words", 1200 + [...text].length * 160, mute); },

    // 実況が見つけた流れの変わり目を、大きな文字でも出す。番号の形は「試合-場面-側-回数」
    turn(id) {
      const [, scene, side] = id.split("-"), name = SIDE_NAME[side];
      if (scene === "flip") { if ((!last || standing(last, side) > standing(last, other(side))) && big("逆転！", { sub: `${name}軍が上回った`, tone: side, weight: 5, seconds: 1.9 })) flipped = side; }
      else if (scene === "last") big("最後の1人", { sub: me ? (side === me ? "あなたの軍は、残り1人" : "敵は、残り1人") : `${name}軍、追いつめられた`, tone: side, weight: 6, seconds: 2.2 });
      else if (scene === "duel") big("一騎打ち", { sub: "先に倒した方の勝ち", tone: "gold", weight: 7, seconds: 2.4 });
      else if (scene === "hurry") big("残り20秒", { sub: "時間切れなら、人数の多い方の勝ち", tone: "gold", weight: 3, seconds: 1.8 });
    },

    begin() {
      readyAt = 0; cooling = false; last = null; fallen = { at: -9999, count: 0, side: null }; feed.className = "feed"; mute(); quiet(); kills.replaceChildren();
      share.style.width = "50%"; lead.textContent = "互角"; time.textContent = clock(RULES.timeLimit); time.classList.remove("hurry"); // 前の試合の数字を残さない
      for (const s of SIDES) { keys[s] = ""; camp[s].left.textContent = RULES.soldiers; }
      this.mine({ aim: { readyAt: 0 }, log: [] }); synced = false;
    },

    // 本人にだけ届く、狙い撃ちの準備と、動いた条件
    mine({ aim: a, log }) {
      readyAt = a.readyAt;
      if (last && log.length > fired && (synced || last.t < 1.5)) { // 途中から開いた時の最初の1回は、それまでの分がまとめて届くので知らせない
        const r = plan?.rules[log.at(-1).rule];
        sounds.rule(); if (r) say(`作戦どおり「${r.do}」`, "good");
      }
      fired = log.length; synced = true;
      if (plan) fill(orders, plan.rules.map((r, i) => { const hits = log.filter((l) => l.rule === i); return h("li", { class: hits.length ? "done" : "" }, h("span", {}, r.when), h("b", {}, r.do), hits.length > 0 && h("em", {}, `${hits.at(-1).at}秒`)); }));
    },

    frame(f, stage) {
      const left = {}, hp = {};
      for (const [i, s] of SIDES.entries()) {
        const men = f.units.filter((u) => u[1] === i), c = camp[s];
        left[s] = men.filter((u) => u[8] > 0).length; hp[s] = men.reduce((n, u) => n + u[8], 0);
        const key = JSON.stringify([men.map((u) => u[8]), f.items[s]]);
        if (keys[s] === key) continue;
        keys[s] = key;
        if (c.left.textContent !== String(left[s])) { c.left.textContent = left[s]; restart(c.left, "bump"); }
        fill(c.men, men.map((u, n) => h("li", { class: u[8] ? "" : "down", "aria-label": `${n + 1}番 体力${u[8]}` }, h("b", {}, String(n + 1)), h("i", { class: "hp" }, Array.from({ length: RULES.hp }, (_, k) => h("i", { class: k < u[8] ? "on" : "" }))))));
        fill(c.items, Object.keys(ITEM).map((k) => h("li", { class: f.items[s][k] ? "" : "none", "aria-label": `${ITEM[k]} 残り${f.items[s][k]}` }, icon(k), String(f.items[s][k]))));
      }
      if (flipped && left[flipped] <= left[other(flipped)]) quiet(); // すぐ並んだ・抜き返された。「逆転！」を残さない
      const rest = leftOf(f);
      time.textContent = clock(rest); time.classList.toggle("hurry", rest <= 20);
      if (f.closeAt && !last?.closeAt) big("にらみ合い", { sub: `${CALM.count}秒だれも撃たなければ、${left.blue === left.orange ? "残りの体力" : "人数"}の多い方の勝ち`, tone: "gold", weight: 6, seconds: 2.6 });
      const ratio = hp.blue / (hp.blue + hp.orange || 1), gap = left.blue - left.orange || hp.blue - hp.orange;
      share.style.width = `${ratio * 100}%`;
      const ahead = Math.abs(left.blue - left.orange); // 人数の差で言う。同じ人数の時だけ、残りの体力で「少し優勢」
      lead.textContent = gap === 0 ? "互角" : `${SIDE_NAME[gap > 0 ? "blue" : "orange"]}が${ahead > 2 ? "圧倒" : ahead === 2 ? "大きく優勢" : ahead ? "優勢" : "少し優勢"}`;
      if (human) {
        for (const [k, t] of Object.entries(tools)) { t.n.textContent = f.items[me][k]; t.b.disabled = !f.items[me][k]; }
        const wait = Math.ceil(readyAt - f.t), seen = stage.aim?.foe || stage.aim?.can.length; // 狙える敵がいる時だけ、黄色くして勧める
        aimText.textContent = stage.aim?.foe ? "輪が重なったら、もう一度押す" : wait > 0 ? `狙い撃ちまで ${wait}秒` : seen ? "照準の付いた敵を押すと、狙い撃ち" : "狙える敵がいない。兵士を動かそう"; aim.classList.toggle("ready", wait <= 0 && !!seen);
        charge.style.width = `${Math.max(0, Math.min(1, 1 - (readyAt - f.t) / SNIPE.cooldown)) * 100}%`;
        if (cooling && wait <= 0) sounds.ready();
        cooling = wait > 0;
      }
      // 自分の側（観戦ならどちらか）が最後のひとりになったら、心臓の音を続ける
      if (SIDES.every((s) => left[s]) && SIDES.some((s) => (!me || s === me) && left[s] === 1)) sounds.heart();
      last = f;
    },

    event(name, { unit, args, won }, stage) {
      if (name === "boom") cause = "boom";
      else if (name === "shot") {
        cause = args[4] ? "snipe" : "shot";
        if (args[4] && !me && args[3] === "body" && unit) big("狙い撃ち 命中", { sub: `撃ったのは${SIDE_NAME[unit.side]}${unit.number}番`, tone: `${unit.side} minor`, weight: 3 }); // 1試合に何度も出るので、山場（逆転・最後の1人など）より小さくする
      } else if (name === "throw") {
        const g = stage.nades.get(args[0]), danger = me && args[1] === "frag" && unit?.side !== me && g && stage.list(me).some((u) => dist(u, g) < FRAG.radius + 0.06);
        if (danger && performance.now() - warned < 3500) sounds.warn(); // 続けて投げ込まれた時は、音だけにして、画面の真ん中を空ける
        else if (danger) { warned = performance.now(); big("逃げろ！", { sub: "赤い輪の外へ", tone: "danger", weight: 3, seconds: 1.3 }); sounds.warn(); } else if (unit) say(`${SIDE_NAME[unit.side]}軍が${ITEM[args[1]]}を使った`, unit.side);
      } else if (name === "order") { if (!me) ordered(args); } else if (name === "wall") say(`${SIDE_NAME[args[0]]}軍が土のうを積み始めた`, args[0]);
      else if (name === "lift" && unit) { big("ピンセット救助！", { sub: me ? (unit.side === me ? `味方の${unit.number}番を助けに来た` : `敵の${unit.number}番を助けに来た`) : `${SIDE_NAME[unit.side]}${unit.number}番を助けに来た`, tone: unit.side, weight: 6, seconds: 1.9 }); sounds.rule(); }
      else if (name === "back" && unit) { big(`${SIDE_NAME[unit.side]}${unit.number}番が復帰！`, { sub: `ピンセット救助。体力${unit.hp}から再開`, tone: unit.side, weight: 6, seconds: 1.9 }); sounds.ready(); }
      else if (name === "vote") big("机に何を落とす？", { sub: me ? "観客がスマホで選んでいます" : "スマホで選んでください", tone: "gold", weight: 3, seconds: 2.6 });
      else if (name === "shadow") { big(`${DROP.things[args[0]].name}落下！`, { sub: "影の下の兵士は、押し出される", tone: "gold", weight: 6, seconds: 2.4 }); if (me) sounds.warn(); }
      else if (name === "die" && unit) fell(unit, args[1], stage, won);
    },
  };
}
