// 作戦タイムの画面。対戦する人には、戦況の一覧と、命令のボタン・読みの欄。観戦の画面には、両方の読み。
// 人が書いた読みは、必ず文字として入れる（util.js の h と fill は、HTML として解釈させない）。
import { SIDE_NAME, fill, h } from "./util.js";
import { COUNCIL, ORDERS } from "./shared/council.js";
import { SIDES } from "./shared/rules.js";

const AFTER = 4000; // 観戦の画面で、動き出した後も読みを残しておく長さ（ミリ秒）
const PAUSE = 300; // 読みを打つ手が止まってから、書きかけをサーバーに預けるまでの長さ（ミリ秒）
const secondsTo = (until) => Math.max(0, Math.ceil((until - performance.now()) / 1000));

// どちらも { el, open(届いた物, 締め切りの時刻), close(届いた物), clear() } の形。観戦だけ reveal と state、対戦する人だけ refuse がある
export const council = ({ me, send }) => (me ? forPlayer(me, send) : forHost());

function forPlayer(me, send) {
  let now = null, picked = null, until = 0, timer = 0, waiting = 0, sent = false;
  const title = h("h2", {}), clock = h("strong", { class: "council-clock" }), list = h("dl", {}), note = h("p", { class: "council-note", role: "status" });
  const buttons = Object.fromEntries(Object.entries(ORDERS).map(([k, o]) => [k, h("button", { type: "button", "aria-pressed": "false", onclick: () => { pick(k); keep(); } }, h("b", {}, o.name), h("small", {}, o.text))]));
  const read = h("input", { type: "text", name: "read", maxlength: COUNCIL.read, autocomplete: "off", placeholder: "例: 相手は、端から回り込んでくる", oninput: () => { clearTimeout(waiting); waiting = setTimeout(keep, PAUSE); } });
  const go = h("button", { type: "submit", class: "btn go" }, "命令を出す");
  const form = h("form", { class: "council-form", onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("div", { class: "council-orders", role: "group", "aria-label": "命令" }, Object.values(buttons)),
    h("label", { class: "field" }, h("span", {}, `相手の動きの読み（${COUNCIL.read}字まで。なくてもよい。相手には見えない。命令を選んだまま時間が切れると、書きかけでも観戦の画面に出る）`), read), go);
  const el = h("section", { class: `council ${me}`, hidden: true, "aria-label": "作戦タイム" }, h("header", {}, title, clock), h("details", { open: true }, h("summary", {}, "戦況"), list), form, note);

  function pick(k) { picked = k; for (const [key, b] of Object.entries(buttons)) b.setAttribute("aria-pressed", String(key === k)); go.disabled = sent || !k; }
  // 選んだ命令と書きかけの読みを、サーバーに預ける。時間が切れたら、サーバーが最後に預かった物を出す。それまでは何度でも変えられる
  function keep() { clearTimeout(waiting); if (now && picked && !sent) send({ type: "council", no: now.no, order: picked, read: read.value, draft: true }); }
  function submit() {
    if (!now || !picked || sent) return;
    clearTimeout(waiting); sent = true; go.disabled = true; note.textContent = "送っています…";
    send({ type: "council", no: now.no, order: picked, read: read.value });
  }
  function tick() { const left = secondsTo(until); clock.textContent = `残り${left}秒`; clock.classList.toggle("hurry", left <= 5); }
  const halt = () => { clearInterval(timer); clearTimeout(waiting); timer = 0; };

  return {
    el,
    open(m, at) {
      if (now?.no !== m.no) { read.value = m.draft?.read ?? ""; sent = false; pick(m.draft?.order ?? null); } // 新しい回か、開き直した画面（預けた物を元に戻す）。同じ回の続報では、書きかけを消さない
      now = m; until = at; if (m.mine) sent = true;
      el.hidden = false; el.classList.remove("running"); form.hidden = m.auto || !!m.mine;
      title.textContent = `作戦タイム ${m.no}/${m.of}`;
      fill(list, m.lines.map(([name, text]) => h("div", {}, h("dt", {}, name), h("dd", {}, text))));
      const own = m.mine && `「${ORDERS[m.mine.order].name}」を出しました。`;
      note.textContent = m.auto ? own || "この側は、自動で命令を出します。" : own ? `${own}相手を待っています。` : sent ? "送っています…" : m.foe ? "相手は、もう命令を出しました。" : "命令を選んで「命令を出す」を押す。両方が出したら、同時に動きます。";
      halt(); timer = setInterval(tick, 200); tick(); keep(); // 通信が切れていた間に選び直した分も、ここで預け直す
    },
    close(m) {
      halt(); now = null; el.hidden = !m.told; el.classList.add("running");
      if (m.told) note.textContent = `${m.mine?.late ? "時間切れ。" : ""}「${ORDERS[m.told].name}」で交戦中`;
    },
    // サーバーが命令を断った。まだ出せる時は、選び直せるようにする
    refuse() { if (now && !now.mine) { sent = false; go.disabled = !picked; } },
    clear() { halt(); now = null; sent = false; el.hidden = true; },
  };
}

function forHost() {
  let now = null, shown = null, until = 0, timer = 0, leaving = 0; // shown: そろった命令と読み { no, reveal }
  const title = h("h2", {}), clock = h("strong", { class: "council-clock" });
  const cards = Object.fromEntries(SIDES.map((s) => { const c = { name: h("small", {}, `${SIDE_NAME[s]}軍`), order: h("b", {}), read: h("p", {}) }; c.el = h("section", { class: s }, c.name, c.order, c.read); return [s, c]; }));
  const el = h("section", { class: "council-host", hidden: true, "aria-label": "作戦タイム" }, h("header", {}, title, clock), h("div", { class: "council-reads" }, SIDES.map((s) => cards[s].el)));

  function draw() {
    const found = shown && shown.no === now.no ? shown.reveal : null;
    title.textContent = `作戦タイム ${now.no}/${now.of}`;
    for (const s of SIDES) {
      const c = cards[s], x = found?.[s];
      c.el.classList.toggle("told", !!x);
      c.order.textContent = x ? ORDERS[x.order].name : now.given?.[s] ? "命令を出した" : "考えています…";
      c.read.textContent = !x ? "" : x.read ? `「${x.read}」` : x.late ? "（時間切れ。前の命令のまま）" : "（読みは書いていない）";
    }
    tick();
  }
  function tick() { clock.textContent = shown?.no === now.no ? "命令がそろった" : `残り${secondsTo(until)}秒`; }
  const halt = () => { clearInterval(timer); clearTimeout(leaving); timer = 0; };

  return {
    el,
    open(m, at) { halt(); now = m; until = at; el.hidden = false; draw(); timer = setInterval(tick, 200); },
    // 戦場の絵より先に届く。止まった戦場の上で、すぐに見せる
    reveal(m) { if (!m.reveal) return; shown = m; if (now) draw(); },
    close(m) { halt(); if (m.reveal && now) leaving = setTimeout(() => { now = null; el.hidden = true; }, AFTER); else { now = null; el.hidden = true; } },
    clear() { halt(); now = shown = null; el.hidden = true; },
    state(view) { for (const s of SIDES) cards[s].name.textContent = view.sides[s].name; },
  };
}
