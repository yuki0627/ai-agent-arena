// 作戦タイムの画面。対戦する人には、戦況の一覧と、命令のボタン・読みの欄。観戦の画面には、両方の読み。
// 人が書いた読みは、必ず文字として入れる（util.js の h と fill は、HTML として解釈させない）。
import { SIDE_NAME, fill, h } from "./util.js";
import { COUNCIL, ORDERS } from "./shared/council.js";
import { SIDES } from "./shared/rules.js";

const AFTER = 4000; // 観戦の画面で、動き出した後も読みを残しておく長さ（ミリ秒）
const PAUSE = 300, LAST = 2000, HURRY = 100; // 読みを打っている間、書きかけをサーバーに預ける間隔。締め切りまで LAST を切ったら HURRY にする（ミリ秒）
const secondsTo = (until) => Math.max(0, Math.ceil((until - performance.now()) / 1000));

// どちらも { el, open(届いた物, 締め切りの時刻), close(届いた物), clear() } の形。観戦だけ reveal と state、対戦する人だけ refuse と relink がある
export const council = ({ me, send }) => (me ? forPlayer(me, send) : forHost());

function forPlayer(me, send) {
  let now = null, picked = null, until = 0, timer = 0, waiting = 0, sent = false;
  // 同じ席を、ほかの画面でも開いていることがある。by: この画面の印 ／ seen: 最後に見た、サーバーの預かり物の番号 ／ seq: この画面で変えるたびに増える番号 ／ dirty: この画面で変えて、預かったという返事がまだ無い ／ lost: 通信が切れて、つなぎ直した
  const by = Math.random().toString(36).slice(2, 10); let seen = 0, seq = 0, dirty = false, lost = false;
  // held: 出した命令の返事が来ないまま、つなぎ直した。切れた方の通信から、その命令が後で届くことがある。先に新しい番号で預け直し、預かったという返事が来てから、選び直せるようにする。
  // こうすると、古い提出は、預け直しより先に届けばそのまま決まり（画面はまだ変えられない）、後に届けば断られる。選び直した後に、古い提出で決まることはない
  let held = false;
  const touch = () => { seq++; dirty = true; };
  const title = h("h2", {}), clock = h("strong", { class: "council-clock" }), list = h("dl", {}), note = h("p", { class: "council-note", role: "status" });
  const buttons = Object.fromEntries(Object.entries(ORDERS).map(([k, o]) => [k, h("button", { type: "button", "aria-pressed": "false", onclick: () => { pick(k); touch(); keep(); } }, h("b", {}, o.name), h("small", {}, o.text))]));
  const read = h("input", { type: "text", name: "read", maxlength: COUNCIL.read, autocomplete: "off", placeholder: "例: 相手は、端から回り込んでくる", oninput: () => { if (sent) return; touch(); if (!read.value.trim()) keep(); else waiting ||= setTimeout(keep, until - performance.now() < LAST ? HURRY : PAUSE); } }); // 打ち続けている間も預ける。全部消した時は、消した読みが観戦の画面に出ないよう、すぐに預ける
  const go = h("button", { type: "submit", class: "btn go" }, "命令を出す");
  const form = h("form", { class: "council-form", onsubmit: (e) => { e.preventDefault(); submit(); } },
    h("div", { class: "council-orders", role: "group", "aria-label": "命令" }, Object.values(buttons)),
    h("label", { class: "field" }, h("span", {}, `相手の動きの読み（${COUNCIL.read}字まで。なくてもよい。相手には見えない。命令を選んだまま時間が切れると、書きかけでも観戦の画面に出る）`), read), go);
  const el = h("section", { class: `council ${me}`, hidden: true, "aria-label": "作戦タイム" }, h("header", {}, title, clock), h("details", { open: true }, h("summary", {}, "戦況"), list), form, note);

  function pick(k) { picked = k; for (const [key, b] of Object.entries(buttons)) b.setAttribute("aria-pressed", String(key === k)); go.disabled = sent || !k; }
  // 出した命令の返事を待つ間は、命令も読みも変えられない
  function lock() { for (const b of [...Object.values(buttons), read]) b.disabled = sent; go.disabled = sent || !picked; }
  const message = () => ({ type: "council", ...(now.match && { match: now.match }), no: now.no, order: picked, read: read.value, base: seen, by, seq });
  // 選んだ命令と書きかけの読みを、サーバーに預ける。時間が切れたら、サーバーが最後に預かった物を出す。それまでは何度でも変えられる
  function keep() { rest(); if (now && picked && (!sent || held)) send({ ...message(), draft: true }); }
  const rest = () => { clearTimeout(waiting); waiting = 0; };
  // サーバーが預かっている物に、この画面を合わせる
  function adopt(m) { rest(); dirty = false; seen = m.rev ?? 0; read.value = m.draft?.read ?? ""; pick(m.draft?.order ?? null); }
  function submit() {
    if (!now || !picked || sent) return;
    rest(); sent = dirty = true; lock(); note.textContent = "送っています…"; // 届かずに切れた時は、つなぎ直した後に、選んだ物として預け直す（relink）
    send(message());
  }
  function tick() { const left = secondsTo(until); clock.textContent = `残り${left}秒`; clock.classList.toggle("hurry", left <= 5); }
  const halt = () => { clearInterval(timer); timer = 0; };

  return {
    el,
    open(m, at) {
      if (now?.no !== m.no) { sent = held = false; adopt(m); } // 新しい回か、開き直した画面（預けた物を元に戻す）
      else if (m.rev > seen && m.by !== by) { if (!sent || held) { sent = held = false; adopt(m); } } // ほかの画面で、後から選び直した。この画面の古い提出は、後から届いても、サーバーが断る
      else { // 同じ回の続報。書きかけは消さない
        seen = m.rev ?? seen;
        if (m.by === by && m.seq === seq) { dirty = false; if (held) sent = held = false; } // 最後の変更まで預かってもらえた。中身では比べない（「攻める → 守る → 攻める」と戻した時に、1つ目への遅れた返事を、3つ目への返事とまちがえる）
        if (lost && !dirty) adopt(m); // つなぎ直した時、送り直す物が無ければ、サーバーが預かっている物を表示する
      }
      now = m; until = at; if (m.mine) { sent = true; held = false; }
      lock();
      el.hidden = false; el.classList.remove("running"); form.hidden = m.auto || !!m.mine;
      title.textContent = `作戦タイム ${m.no}/${m.of}`;
      fill(list, m.lines.map(([name, text]) => h("div", {}, h("dt", {}, name), h("dd", {}, text))));
      const own = m.mine && `「${ORDERS[m.mine.order].name}」を出しました。`;
      note.textContent = m.auto ? own || "この側は、自動で命令を出します。" : own ? `${own}相手を待っています。` : held ? "命令が届いたか、確かめています…" : sent ? "送っています…" : m.foe ? "相手は、もう命令を出しました。" : "命令を選んで「命令を出す」を押す。両方が出したら、同時に動きます。";
      halt(); timer = setInterval(tick, 200); tick();
      if (lost && dirty) keep(); // 通信が切れていた間に選び直した分だけ、預け直す。ほかの続報では送らない（使っていない画面の古い選択で、新しい命令を上書きしないように）
      lost = false;
    },
    close(m) {
      halt(); rest(); now = null; el.hidden = !m.told; el.classList.add("running");
      if (m.told) note.textContent = `${m.mine?.late ? "時間切れ。" : ""}「${ORDERS[m.told].name}」で交戦中`;
    },
    // サーバーが命令を断った。まだ出せる時は、選び直せるようにする
    refuse() { lost = true; if (now && !now.mine) { sent = held = false; lock(); } },
    // 通信をつなぎ直した。出した命令の返事がまだなら、番号を進めて預け直す（送るのは、次の open で、いまの様子が分かってから）
    relink() { lost = true; if (now && !now.mine && sent && !held) { held = true; touch(); } },
    clear() { halt(); rest(); now = null; sent = held = dirty = lost = false; el.hidden = true; },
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
