// 観客の画面。始まる前に、どちらが勝つかを予想する。出目や作戦は届かないので、だれが開いてもよい。
import { api, bidText, fill, h, toast } from "./util.js";
import { BASE } from "./base.js";
import { beast, die, logo } from "./art.js";
import { live } from "./live.js";
import { askSound, buzz, howto } from "./effects.js";
import { createSound } from "/sound.js";
import { crowdPhone } from "/crowd.js";

const SIDES = ["blue", "red"];
export const share = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : "0%");
export const hitText = ({ right, total }) => (total ? `${total}人中${right}人が的中（${share(right, total)}）` : "予想した人はいませんでした");

// 票の割れ方の帯。観戦の画面でも使う
export function split(votes, nameOf) {
  return h("div", { class: "split", role: "img", "aria-label": SIDES.map((s) => `${nameOf(s)} ${votes[s]}票`).join("、") },
    SIDES.map((s) => h("div", { class: s, style: `flex-grow: ${votes[s] || 0.001}` }, h("b", {}, `${votes[s]}票`), h("span", {}, share(votes[s], votes.total)))));
}

// この端末の番号と、何試合目にどちらを選んだか。保存できない設定の端末でも、開いている間は動くようにする
function memory(roomId) {
  const key = `liars-dice:vote:${roomId}`, fresh = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  let data = null;
  try { data = JSON.parse(localStorage.getItem(key)); } catch { /* 読めなければ新しく作る */ }
  if (typeof data?.voter !== "string") data = { voter: fresh(), match: 0, side: null };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* 残せないだけ */ } };
  save();
  return { voter: data.voter, pick: (match) => (data.match === match ? data.side : null), keep(match, side) { if (match >= data.match) { Object.assign(data, { match, side }); save(); } } };
}

export function enterVote(root, roomId) {
  const mine = memory(roomId), status = h("p", { class: "status", role: "status" }, "接続しています…"), main = h("main", { class: "poll" }), audio = createSound({ sfx: { base: `${BASE}/sfx/` } }), { sfx } = audio, ask = askSound(sfx), rules = howto();
  let v = null, choice = null, stage = 2, timers = []; // stage: 0 ダウト！、1 判定、2 優勝まで。会場の画面より先に答えを出さない
  // 観客席がある部屋では、この URL も観客席にする（会場の QR コードを、1部屋に1つにする）。名前を入れて、予想も「ウソ」「本当」もここで選ぶ
  function sit() {
    const box = h("div");
    root.className = ""; root.replaceChildren(box); document.body.classList.add("crowd-page");
    crowdPhone({ root: box, game: "liars-dice", room: roomId });
  }
  const sending = new Set(); // 返事を待っている試合の番号
  root.className = "room audience";
  root.replaceChildren(h("header", { class: "bar" }, h("a", { href: `${BASE}/`, "aria-label": "最初の画面へ" }, logo("wide")), h("strong", {}, "🙋 勝者予想"), status, audio.el), main);
  const net = live({ root, roomId, role: "audience", apply, onended: () => audio.end(), onlost() { status.textContent = "接続が切れました。つなぎ直しています…"; } });
  const match = () => v.matchNo + (v.phase === "lobby" ? 1 : 0), nameOf = (s) => v.players[s].name;

  async function choose(side) {
    const at = match(); // 返事を待つ間に次の試合へ進んでも、押した時の試合への予想として扱う
    if (sending.has(at)) return;
    sending.add(at); draw();
    try { await net.post("vote", { voter: mine.voter, side, match: at }); mine.keep(at, side); sfx.play("vote"); buzz(40); } catch (e) { toast(e.message); if (e.status === 409) await net.refresh().catch(() => {}); }
    sending.delete(at); draw();
  }

  function apply(next) {
    if (v && next.rev < v.rev) return; // 追い越された古い状態
    const prev = v; v = next;
    const at = (x) => `${x?.matchNo}-${x?.result?.round}-${!!x?.story?.doubt}-${!!x?.story?.doubt?.waits}`;
    if (at(prev) !== at(v)) {
      timers.forEach(clearTimeout); timers = []; stage = 2;
      if (v.story?.doubt) {
        const { waits } = v.story.doubt, rest = waits ?? []; // 判定と優勝までの待ち時間。途中から開いた時は、残りの分だけになる。観客が選んでいる間は null で、めくった後に届く
        stage = rest.filter((ms) => ms <= 0).length;
        if (prev && !prev.story?.doubt && (!waits || rest[0] > 0)) { sfx.play("doubt"); buzz([90, 50, 220]); }
        timers = rest.map((ms, i) => ms > 0 && setTimeout(() => { stage = i + 1; draw(); if (stage === 1) sfx.play(v.story.doubt.truth ? "truth" : "lie"); else ended(); }, ms)).filter(Boolean);
      }
    }
    draw();
  }
  // 試合が決まった時に、予想の結果を音と振動でも知らせる
  function ended() {
    const picked = mine.pick(v.matchNo); if (v.phase !== "match_over" || !picked) return;
    const right = picked === v.result.winner; sfx.play(right ? "hit" : "miss"); buzz(right ? [60, 40, 60, 40, 60, 40, 300] : 250);
  }
  // いまの宣言か、ダウトの結果
  function story() {
    const { bid, doubt, turn } = v.story;
    if (doubt) return h("div", { class: `story ${doubt.by}` }, h("strong", { class: "cry" }, "ダウト！"), h("p", {}, `${nameOf(doubt.by)}が「${bidText(bid)}」を疑った`),
      stage ? [h("p", { class: `verdict ${doubt.truth ? "true" : "lie"}` }, doubt.truth ? "本当！" : "ウソ！"), h("p", {}, `あったのは${doubt.actual}個。${nameOf(doubt.winner)}がこのラウンドを取った`)] : h("p", { class: "verdict hold" }, "？"));
    if (!bid) return h("div", { class: `story ${turn}` }, h("p", {}, `第${v.result.round}ラウンド。${nameOf(turn)}から宣言します`));
    return h("div", { class: `story ${bid.by}` }, h("p", {}, `${nameOf(bid.by)}の宣言`), h("div", { class: "bid" }, die(bid.face), h("span", {}, "が"), h("b", {}, bid.count), h("span", {}, "個以上")), h("p", { class: "note" }, `${nameOf(turn)}は、上げるか、ダウトか`));
  }

  function draw() {
    if (!v) return;
    const picked = mine.pick(match()), { votes, result, story: told } = v, over = v.phase === "match_over" && stage === 2, open = votes.open;
    status.textContent = open ? "受付中" : over ? "試合終了" : `第${v.matchNo}試合 第${result.round}ラウンド`;
    const inside = (s) => { const p = v.players[s]; return [beast(s), h("strong", {}, p.name), h("span", { class: "catch" }, `「${p.catch}」`), picked === s && h("em", {}, "あなたの予想"), over && result.winner === s && h("em", { class: "gold" }, "勝者")]; };
    const look = (s) => `pick ${s} ${picked === s ? "mine" : ""} ${over && result.winner === s ? "won" : ""}`;
    if (open) return drawOpen(picked, inside, look);
    choice = null;
    // 判定を出すまでは、数える前の点
    const back = (s) => (stage === 0 && told?.doubt ? (v.mode === "dice" ? (told.doubt.winner === s ? 0 : 1) : told.doubt.winner === s ? -1 : 0) : 0);
    const score = result && (v.mode === "dice" ? `残りサイコロ ${result.count.blue + back("blue")} 対 ${result.count.red + back("red")}` : `${result.score.blue + back("blue")} 対 ${result.score.red + back("red")}`);
    const head = !over ? "予想は締め切りました" : !picked ? `${nameOf(result.winner)}の優勝！` : picked === result.winner ? "当たり！" : "はずれ…";
    const text = over ? hitText(votes) : picked ? `あなたの予想は「${nameOf(picked)}」。見届けよう。` : "次の試合が始まる前に、また予想できます。";
    fill(main, h("h1", { class: over && picked ? (picked === result.winner ? "hit" : "miss") : "" }, head), h("p", {}, text), !over && told && story(), h("p", { class: "tally" }, score),
      h("div", { class: "picks" }, SIDES.map((s) => h("div", { class: look(s) }, inside(s)))), votes.total > 0 && split(votes, nameOf));
  }

  // 受付中は、だれかが予想するたびに届く。押している途中のボタンが入れ替わらないよう、ボタンは作り直さず、変わった所だけを直す
  function drawOpen(picked, inside, look) {
    if (!choice) {
      choice = { text: h("p", {}), tally: h("div", { class: "now" }), shown: {}, buttons: Object.fromEntries(SIDES.map((s) => [s, h("button", { type: "button", onclick: () => choose(s) })])) };
      fill(main, ask, h("h1", {}, "どちらが勝つ？"), choice.text, h("div", { class: "picks" }, Object.values(choice.buttons)), choice.tally, rules);
    }
    choice.text.textContent = picked ? `「${nameOf(picked)}」で受け付けました。始まるまでは変えられます。` : "名前を押すと予想できます。始まると締め切ります。";
    for (const s of SIDES) {
      const b = choice.buttons[s], now = JSON.stringify([v.players[s], picked === s]);
      b.setAttribute("aria-disabled", String(sending.has(match()))); // disabled にすると、選んでいるボタンからフォーカスが外れる
      if (choice.shown[s] === now) continue;
      choice.shown[s] = now; b.className = look(s); b.setAttribute("aria-pressed", String(picked === s)); fill(b, inside(s));
    }
    fill(choice.tally, v.votes.total > 0 && split(v.votes, nameOf), h("p", { class: "note" }, `いま${v.votes.total}人が予想しています`));
  }

  // 観客席があるかを先に確かめる。あれば、ゲームの部屋にはつながない。確かめられるまでは、どちらの画面にも進まない
  function look() { api(`${BASE}/api/rooms/${roomId}/state?role=audience`).then((x) => (x.crowd ? sit() : net.connect()), (e) => { if (e.status === 404) return net.connect(); status.textContent = "つながりません。つなぎ直しています…"; setTimeout(look, 3000); }); } // 部屋がない時は、つなぐと、その知らせが出る
  look();
}
