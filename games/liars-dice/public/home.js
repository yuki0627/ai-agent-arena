// 入口の画面。タイトル、部屋づくり、できた4つのURL。
import { api, copyButton, h, toast } from "./util.js";
import { BASE } from "./base.js";
import { beast, cupScene, logo } from "./art.js";
import { choices, fighterForm } from "./form.js";
import { PRESETS } from "./presets.js";
import { TRICKS } from "./tricks.js";
import { createTricks } from "/tricks.js";

export const RULES = [["rounds", "3本先取"], ["dice", "サイコロ減少"]];
export const RULE_NOTE = { rounds: "先に3ラウンド取った方が勝ち。1試合は2〜3分です。", dice: "負けるたびにサイコロが1個減り、0個になったら負け。じっくり戦えます。" };

export function home(root) {
  let mode = "rounds"; const tricks = createTricks({ list: TRICKS, key: "liars-dice" });
  const ruleNote = h("p", { class: "note" }, RULE_NOTE[mode]), keyNote = h("p", { class: "note warn", hidden: true });
  const blue = fighterForm("blue", { ...PRESETS[0], kind: "ai" }, { title: "プレイヤーA（青）" }), red = fighterForm("red", { ...PRESETS[1], kind: "ai" }, { title: "プレイヤーB（赤）" });
  const go = h("button", { type: "submit", class: "btn gold big" }, "対戦ルームを作る");
  const form = h("form", {
    class: "glass", id: "make", onsubmit: async (e) => {
      e.preventDefault(); go.disabled = true; go.textContent = "作っています…";
      try { const { urls } = await api(`${BASE}/api/rooms`, { mode, tricks: tricks.value(), blue: blue.value(), red: red.value() }); keep(urls); again?.remove(); made(form, urls); } catch (err) { toast(err.message); }
      go.disabled = false; go.textContent = "対戦ルームを作る";
    },
  }, h("h2", {}, "対戦カードを組む"), choices("ルール", RULES, mode, (m) => { mode = m; ruleNote.textContent = RULE_NOTE[m]; }), ruleNote, tricks.el, h("div", { class: "versus" }, blue.el, red.el), keyNote, go);

  const solo = h("button", { type: "button", class: "btn plain big", onclick: async () => {
    solo.disabled = true;
    try { location.href = (await api(`${BASE}/api/rooms`, { mode, tricks: tricks.value(), blue: { name: "あなた", kind: "human", strategy: "", intro: "" }, red: { name: "練習相手", kind: "program", strategy: "", intro: "" } })).urls.blue; } catch (err) { toast(err.message); }
    solo.disabled = false;
  } }, "ひとりで練習");
  const last = kept(), again = last && h("button", { type: "button", class: "btn plain", onclick: () => { again.remove(); made(form, last); } }, "さっき作った対戦ルームのURLを見る");
  root.className = "home";
  root.replaceChildren(
    h("header", { class: "hero" },
      h("a", { class: "exit", href: "/" }, "← ゲーム一覧"),
      h("h1", {}, logo("wide"), logo("tall")),
      h("p", { class: "lead" }, "あなたの作戦で、AIがウソをつく。"), h("p", { class: "sub" }, "騙し切るか。見破るか。"),
      h("div", { class: "faceoff" }, beast("blue"), cupScene(), beast("red")),
      h("a", { class: "btn gold big", href: "#make", onclick: (e) => { e.preventDefault(); form.scrollIntoView(); } }, "対戦をはじめる"), solo, again || []),
    h("main", {}, form,
      h("section", { class: "rules" }, h("h2", {}, "遊び方"),
        h("p", {}, "2人がサイコロを3個ずつ振り、自分の出目だけを見ます。「5が2個以上」のように、2人の合計で何個あるかを交互に宣言します。ウソでもかまいません。"),
        h("p", {}, "次の人は、個数を増やすか、同じ個数で大きい目に上げます。ウソだと思ったら「ダウト！」。全部を開けて、宣言が本当なら宣言した側、ウソならダウトした側の勝ちです。1の目も、ふつうの目として数えます。"))));
  api(`${BASE}/api/meta`).then((m) => { if (!m.aiReady) { keyNote.textContent = "いまはAIにつながっていません。AIを選んだ側は、練習プログラムが代わりに戦います。"; keyNote.hidden = false; } }).catch(() => {});
}

// 作った部屋の URL は、このタブを閉じるまで覚えておく（読み直しても配り直せるように）。鍵を含むので、ほかのタブや次の日には残さない
const KEEP = "liars-dice:made", ROLES = ["spectator", "blue", "red", "vote"];
const keep = (urls) => { try { sessionStorage.setItem(KEEP, JSON.stringify(urls)); } catch { /* 覚えられないだけ */ } };
const kept = () => { try { const x = JSON.parse(sessionStorage.getItem(KEEP)); return ROLES.every((k) => x[k].startsWith(`${location.origin}${BASE}/r/`)) ? x : null; } catch { return null; } };

const CARDS = [["spectator", "📺 観戦用", "両方の出目と本音が見えます。試合の開始と設定もここから。"], ["blue", "🔵 プレイヤーA用", "青の手元。相手に見せないでください。"], ["red", "🔴 プレイヤーB用", "赤の手元。相手に見せないでください。"], ["vote", "🙋 観客の予想用", "どちらが勝つかを予想できます。だれに渡しても大丈夫。観戦の画面にはQRコードも出ます。"]];
function made(form, urls) {
  const title = h("h2", { tabindex: -1 }, "対戦ルームができました");
  form.replaceWith(h("section", { class: "glass made" }, title, h("p", { class: "note" }, "このタブを閉じると、URLは確認できなくなります。先に、渡す相手ごとにコピーしてください。最後に使ってから14日で、部屋は自動で消えます。"),
    h("div", { class: "links" }, CARDS.map(([role, label, text]) => h("article", { class: `link ${role}` }, h("h3", {}, label), h("p", {}, text),
      h("input", { type: "text", readonly: true, value: urls[role], "aria-label": `${label}のURL`, onfocus: (e) => e.target.select() }),
      h("div", { class: "row" }, copyButton("URLをコピー", urls[role]), h("a", { class: "btn small plain", href: urls[role], target: "_blank", rel: "noopener" }, "別のタブで開く")))))));
  title.scrollIntoView({ block: "center" }); title.focus({ preventScroll: true });
}
