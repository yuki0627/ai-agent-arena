// 入口の画面。タイトル、部屋づくり、できた3つのURL。
import { BASE } from "./base.js";
import { choices, deskField, nameField, strategyField, timeField } from "./form.js";
import { guide } from "./guide.js";
import { invite, progress, rivalList } from "./ladder.js";
import { TRICKS } from "./tricks.js";
import { KIND, SIDE_NAME, api, copyButton, fill, h, toast } from "./util.js";
import { passHeader } from "/pass.js";
import { qrSvg } from "/qr.js";
import { createTricks } from "/tricks.js";
import { SAMPLES } from "./shared/plan.js";
import { SIDES } from "./shared/rules.js";

const open = (body) => api(`${BASE}/api/rooms`, { body, extra: passHeader() }); // 部屋を作る

const sideForm = (side, title, start) => {
  const value = { ...start }, brain = strategyField(value.strategy, (v) => { value.strategy = v; });
  const hint = h("p", { class: "note" }), show = () => {
    brain.hidden = value.kind !== "ai";
    hint.textContent = { human: "URLを開いた人が、指かマウスで兵士を動かします。", ai: "作戦は、URLを渡した人が後から書き直すこともできます。", program: "決まった動きをする、やさしめの相手です。" }[value.kind];
  };
  const el = h("section", { class: `side ${side}` }, h("h3", {}, title), choices("だれが戦う？", Object.entries(KIND), value.kind, (k) => { value.kind = k; show(); }), nameField(value.name, (v) => { value.name = v; }), brain, hint);
  show();
  return { el, value, pick: (kind) => el.querySelector(`input[value=${kind}]`).click() }; // pick: 入口のボタンから選ぶ。本人が選び直した時と同じ道を通す
};

export function home(root) {
  const blue = sideForm("blue", "青軍", { name: "青軍", kind: "human", strategy: SAMPLES[0].text }), orange = sideForm("orange", "橙軍", { name: "橙軍", kind: "ai", strategy: SAMPLES[1].text });
  const tricks = createTricks({ list: TRICKS, key: "kijo" }); // 前にこの端末で選んだ値から始まる
  // 部屋を作っている間は、入口のほかのボタンも押せなくする。続けて押すと、2つの部屋が同じ画面で動いてしまう
  const lock = (on) => { for (const b of root.querySelectorAll("button.way, .make button[type=submit]")) b.disabled = on; };
  let desk = "turn"; const field = deskField(desk, (v) => { desk = v; });
  let strategyTime = false; const time = timeField(strategyTime, (v) => { strategyTime = v; }); // この欄で作る部屋だけに効く。「すぐ戦う」「試合を見る」は、いつも「なし」
  const warn = h("p", { class: "note warn", hidden: true }), go = h("button", { type: "submit", class: "btn go big" }, "対戦の部屋を作る");
  const form = h("form", {
    class: "paper make", id: "make", onsubmit: async (e) => {
      e.preventDefault(); if (go.disabled) return; lock(true); go.textContent = "作っています…";
      try { made(form, await open({ blue: blue.value, orange: orange.value, desk, tricks: tricks.value(), ...(strategyTime && { strategyTime }) }), { blue: blue.value.kind, orange: orange.value.kind }); } catch (err) { toast(err.message); }
      lock(false); go.disabled = false; go.textContent = "対戦の部屋を作る";
    },
  }, h("h2", {}, "対戦の組み合わせ"), h("div", { class: "versus" }, blue.el, orange.el), field.el, time.el, tricks.el, warn, go);

  // 相手を待たずに、1回押すだけで始められる入口。部屋を作って、そのまま入る
  const enter = async (role, sides) => {
    lock(true);
    try {
      // 観戦では、選んだ仕掛けを使う。ルールが変わる物は、始める前に見せる画面がないので、最初からオンの物（ピンセットの救助）だけを、選んだとおりに渡す。練習相手と1人で遊ぶ時は、どれも渡さない
      const kept = Object.fromEntries(TRICKS.filter((x) => !x.rule || x.on).map((x) => [x.id, tricks.value()[x.id]]));
      const { roomId, urls } = await open({ ...sides, desk, ...(role === "spectator" && { tricks: kept }) });
      try { sessionStorage.setItem(linksKey(roomId), JSON.stringify(urls)); sessionStorage.setItem(goKey(roomId), "1"); if (role !== "spectator") sessionStorage.setItem(aloneKey(roomId), "1"); } catch { /* 覚えられなくても遊べる */ }
      // ページを開き直さずに部屋へ入る。開き直すと、もう一度押されるまで、ブラウザが音を出させない
      const to = new URL(urls[role], location.href);
      if (to.origin !== location.origin) { location.href = to.href; return; }
      const { enterRoom } = await import("./room.js");
      history.pushState(null, "", to.href); scrollTo(0, 0); enterRoom(root, roomId, role, to.hash.slice(1));
      root.click(); // 音の部品は「画面が押された時」に音を出し始める。部品ができる前に押されているので、もう一度知らせる
    } catch (err) { toast(err.message); lock(false); }
  };
  const quick = (label, text, cls, role, sides) => h("button", { type: "button", class: cls, onclick: () => enter(role, sides) }, h("b", {}, label), h("small", {}, text));
  const versus = (rival) => ({ blue: { name: "あなた", kind: "human", strategy: "" }, orange: { kind: "program", rival, strategy: "" } });
  const ladder = progress(), rivals = rivalList((rival) => enter("blue", versus(rival))); // ladder: 勝ち抜きで、次に戦う相手
  root.className = "home";
  fill(root,
    h("header", { class: "hero" },
      h("a", { class: "exit", href: "/" }, "← ゲーム一覧"),
      h("div", { class: "title" }, h("h1", {}, "机上作戦"), h("p", { class: "lead" }, "いつもの机が、戦場になる。")),
      h("div", { class: "ways" },
        quick("試合を見る", "AI同士・約40秒", "way", "spectator", { blue: { name: "青軍", kind: "ai", strategy: SAMPLES[0].text }, orange: { name: "橙軍", kind: "ai", strategy: SAMPLES[1].text } }),
        h("a", { class: "way", href: "#make", onclick: (e) => { e.preventDefault(); blue.pick("human"); orange.pick("human"); form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } }, h("b", {}, "2人で対戦"), h("small", {}, "URLを渡して呼ぶ")),
        quick("すぐ戦う", invite(ladder), "way go", "blue", versus(ladder.at)))),
    h("main", {}, rivals, form, h("a", { class: "solo", href: `${BASE}/solo/` }, h("b", {}, "自分の机で遊ぶ（1人用）"), h("span", {}, "スマホのカメラで写した机が、そのまま戦場になります。")), guide()));
  if (rivals && location.hash === "#rivals") rivals.scrollIntoView(); // 結果の紙の「相手を選ぶ」から来た時
  api(`${BASE}/api/meta`).then((m) => { if (!m.aiReady) { warn.textContent = "いまはAI（Claude）につながっていません。作戦文は、言葉の一致で読み取ります。"; warn.hidden = false; } }).catch(() => {});
}

// スマホのカメラで読むと、その側の画面が開く。この端末の中で絵にするので、URLは外に出ない
function qrBox(url) { const box = h("div", { class: "code", role: "img", "aria-label": "スマホのカメラで読むQRコード" }); try { box.innerHTML = qrSvg(url); } catch { box.hidden = true; } return box; }

export const linksKey = (roomId) => `kijo-links-${roomId}`, goKey = (roomId) => `kijo-go-${roomId}`, aloneKey = (roomId) => `kijo-alone-${roomId}`; // go = 開いたらすぐ始める、alone = 練習相手と1人で遊ぶ部屋
// できた部屋の URL。人がいる側だけを「渡す」順に出し、最後に大きな画面を開いてもらう
function made(form, { roomId, urls }, kinds) {
  const give = { human: "この人が、兵士を動かします。", ai: "この人が、作戦を書きます。渡さなければ、いまの作戦で戦います。" };
  const CARDS = [...SIDES.filter((s) => kinds[s] !== "program").map((s) => [s, `${SIDE_NAME[s]}軍の人に渡す`, give[kinds[s]]]), ["spectator", "大きな画面で開く", "観戦用です。試合の開始も、ここからできます。"]];
  // 観戦の画面を同じタブで開いた後も、相手にURLを渡せるように、このタブを閉じるまで覚えておく
  try { sessionStorage.setItem(linksKey(roomId), JSON.stringify(urls)); } catch { /* 覚えられなくても遊べる */ }
  const title = h("h2", { tabindex: -1 }, "部屋ができました"); form.closest(".home")?.classList.add("ready"); // 入口の大きな絵をたたみ、できたURLを上に出す
  form.replaceWith(h("section", { class: "paper make" }, title, h("p", { class: "note" }, "URLを知っている人だけが入れます。番号の順に進めてください。QRコードを読んだ人も入れるので、この画面は会場に映さないでください。"),
    h("ol", { class: "links" }, CARDS.map(([role, label, text], i) => h("li", { class: `link ${role}` }, h("h3", {}, h("i", {}, String(i + 1)), label), h("p", {}, text), role !== "spectator" && qrBox(urls[role]),
      h("input", { type: "text", readonly: true, value: urls[role], "aria-label": `${label} URL`, onfocus: (e) => e.target.select() }),
      h("div", { class: "row" }, copyButton("URLをコピー", urls[role]), h("a", { class: `btn small ${role === "spectator" ? "go" : ""}`, href: urls[role], target: "_blank", rel: "noopener" }, role === "spectator" ? "観戦画面を開く" : "この端末で開く"))))),
    SIDES.every((s) => kinds[s] === "human") && h("p", { class: "note" }, "相手が来ない時は、観戦画面の「だれが戦う？」で、その軍を「AI」か「練習プログラム」に替えると、1人でも始められます。")));
  title.scrollIntoView({ block: "center" }); title.focus({ preventScroll: true });
}
