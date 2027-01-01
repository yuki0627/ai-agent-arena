// 観客席の画面。3つのゲームで共通に使う。使い方は CONTRIBUTING.md の「観客がスマホで参加する」。
//   crowdPhone … 参加する人のスマホ（/crowd/<ゲーム>/<部屋>。ゲームの手元の画面に埋め込んでもよい）
//   crowdBoard … 会場の画面に置く部品（QRコード、名札、客席）
// どちらも「名札」が主役。スマホに出る自分の名札が、会場の画面にも並ぶ。
import { LOOKS } from "./crowd/looks.js";
import { qrSvg } from "/qr.js";

const CROWDED = 8; // 答えられる人がこれを超えたら、名札に加えて割合の帯も出す
// 声援を続けて押した時に、まとめて送る間隔。5人までは2秒、20人なら8秒、21人からは10秒。人数が増えても、会場全体の通信の数がほぼ変わらないようにする
const bundleMs = (here) => 2000 * Math.min(5, Math.max(1, Math.ceil(here / 5)));
const ENDED = { 4401: ["この席には入れません", "会場のQRコードを、もう一度読み取ってください。"], 4404: ["観客席は閉まりました", "しばらく使われなかった観客席は、自動で消えます。"], 4429: ["満席です", "会場の画面でお楽しみください。"] };

/* ---------- 小さな道具 ---------- */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v != null && v !== false) { if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "style") e.style.cssText = v; else e.setAttribute(k, v === true ? "" : v); }
  e.append(...kids.flat(3).filter((x) => x != null && x !== false && x !== "")); return e;
}
const sheet = (href) => { if (!document.querySelector(`link[href="${href}"]`)) document.head?.append(h("link", { rel: "stylesheet", href })); };
const style = () => sheet("/crowd.css");
const buzz = (x) => { try { navigator.vibrate?.(x); } catch { /* 鳴らせない端末 */ } };
const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const recall = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 残せないだけ */ } };
const tint = (option) => (option?.color ? `--c: ${option.color}` : "");
const optionOf = (list, id) => list?.find((x) => x.id === id);

export const crowdUrl = (game, room) => `${location.origin}/crowd/${game}/${room}`;

/* ---------- 通信。切れたら、間を空けてつなぎ直す ---------- */
function link({ game, room, hello, on, onlost = () => {}, onended = () => {} }) {
  let ws = null, retry = 0, timer = 0, over = false;
  function connect() {
    clearTimeout(timer); if (over) return;
    const me = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/crowd/${game}/${room}`); ws = me;
    let alive = true; const beat = setInterval(() => { if (!alive) return me.close(); alive = false; if (me.readyState === 1) me.send("ping"); }, 45000);
    me.onopen = () => me.send(JSON.stringify({ type: "hello", ...hello() }));
    me.onmessage = (e) => { alive = true; if (e.data === "pong") return; const m = JSON.parse(e.data); if (m.type === "state") retry = 0; on[m.type]?.(m); };
    me.onclose = (e) => {
      clearInterval(beat); if (over || ws !== me) return;
      if (ENDED[e?.code]) { over = true; return onended(ENDED[e.code]); }
      onlost(retry); timer = setTimeout(connect, Math.min(15000, 800 * 2 ** retry++) * (0.8 + Math.random() * 0.4)); // 会場の全員が同時につなぎ直さないよう、少しずらす
    };
  }
  const wake = () => { if (!document.hidden && !over && ws && ws.readyState > 1) { retry = 0; connect(); } }; // 画面を点け直した時は、待たずにつなぐ
  document.addEventListener("visibilitychange", wake); connect();
  return { send(m) { if (ws?.readyState !== 1) return false; ws.send(JSON.stringify(m)); return true; }, close() { over = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); ws?.close(); } };
}

/* ---------- 名札 ---------- */
// 伏せている間は表に名前、めくると答えが出る。会場とスマホで同じ物を使う
function tag(name) {
  const face = h("span", { class: "answer" }), mark = h("i", { class: "mark", "aria-hidden": "true" }), who = h("b", {}, name), more = h("small", {});
  const el = h("div", { class: "crowd-tag" }, h("div", { class: "leaf" }, h("div", { class: "front" }, who, mark), h("div", { class: "back" }, h("b", {}, name), face, more)));
  return {
    el,
    // state: idle（ふだん）・wait（まだ）・done（答えた）・flip（めくった）・right・wrong
    set({ name: now, state, option = null, note = "" }) {
      for (const x of el.querySelectorAll("b")) if (x.textContent !== now) x.textContent = now;
      el.dataset.state = state; el.style.cssText = tint(option); face.textContent = option?.label ?? "―"; more.textContent = note;
      el.setAttribute("aria-label", `${now}${["flip", "right", "wrong"].includes(state) ? `: ${option?.label ?? "答えなし"}` : state === "done" ? ": 答えました" : ""}`);
    },
    // 声援。跳ねて、言葉が飛ぶ
    hop(word, option) {
      el.classList.remove("hop"); void el.offsetWidth; el.classList.add("hop");
      const fly = h("span", { class: "fly", style: `${tint(option)}; --x: ${Math.round(Math.random() * 60 - 30)}px` }, word); el.append(fly); setTimeout(() => fly.remove(), 1200);
      while (el.querySelectorAll(".fly").length > 2) el.querySelector(".fly").remove();
    },
  };
}
const flipped = (poll) => poll.state === "flipped" || poll.state === "shown";
const decided = (poll) => !!poll.vote && poll.state === "shown"; // 投票で決まった物。当たり・はずれは無い
const stateOf = (poll, pick) => (poll.state === "shown" && !poll.vote && poll.answer !== null && pick ? (pick === poll.answer ? "right" : "wrong") : flipped(poll) ? "flip" : pick ? "done" : "wait");
const turnOf = (pad) => (pad ? `${pad.id} ${pad.turn ?? ""} ${pad.ask ?? ""}` : null); // どの回の声援か。つなぎ直している間に、片付けて同じ id で出し直されても、of の質問を同じ名前で聞き直されても見分ける（turn は carry: false、ask は of の声援だけに付く）
const verdict = (poll) => { const top = optionOf(poll.options, poll.answer); return top ? `「${top.label}」に決まりました` : "決まりませんでした"; };
const noteOf = (state, person) => (state !== "right" ? "" : person.streak > 1 ? `${person.streak}連続 正解！` : "正解！");

// 残り時間の帯。長さは CSS のアニメーションで縮める
function clock() {
  const bar = h("i"), el = h("div", { class: "crowd-clock", hidden: true }, bar); let shown = null, timer = 0;
  return { el, set(poll, onend = () => {}) {
    const key = poll?.state === "open" && poll.ms ? poll.id : null; if (key === shown) return;
    shown = key; clearTimeout(timer); el.hidden = !key; if (!key) return;
    bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = `crowd-clock ${poll.ms}ms linear ${poll.left - poll.ms}ms both`; timer = setTimeout(onend, poll.left);
  } };
}

/* ---------- 参加する人のスマホ ---------- */
// この端末の、観客席での番号と名前。手元の画面と観客席が別のタブでも同じ番号になるよう、localStorage に残す。残せなければ（拒否・容量不足）、Cookie に残す。
// 書いた後に読み戻して確かめる。IndexedDB は localStorage と一緒に止められ、BroadcastChannel は両方のタブが同時に開いていないと届かないので、使わない
const COOKIE_SECONDS = 14 * 86400;
const isKey = (key) => typeof key === "string" && /^[\w-]{22}$/.test(key);
const readCookie = (save) => { try { return JSON.parse(decodeURIComponent(document.cookie.split("; ").find((x) => x.startsWith(`${save}=`)).slice(save.length + 1))); } catch { return null; } };
const writeCookie = (save, mine) => { try { document.cookie = `${save}=${encodeURIComponent(JSON.stringify(mine))}; path=/; max-age=${COOKIE_SECONDS}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`; } catch { /* 残せないだけ */ } };
const savedOf = (save) => [recall(save), readCookie(save)].find((x) => isKey(x?.key)) ?? null;
const keysOf = (save) => [recall(save), readCookie(save)].map((x) => x?.key).filter(isKey); // localStorage と Cookie に、別々の番号が残っていることもある
// 残せたら true。false なら、別のタブは違う番号になる
function remember(save, { key, name }) { keep(save, { key, name }); if (recall(save)?.key !== key) writeCookie(save, { key, name }); return savedOf(save)?.key === key; }
// 残っている番号が先。なければ key（このページがもう使っている番号）、それもなければ新しく作る
function device(save, { key = null, name = "" } = {}) { const saved = savedOf(save), mine = { key: saved?.key ?? key ?? newKey(), name: saved?.name || name }; return { ...mine, shared: remember(save, mine) }; }
// この端末の、いまの番号。key: もう一度呼ぶ時に、前に受け取った番号を渡す。出場者の手元の画面では、これではなく deviceSeat を使う
export const deviceKey = ({ game, room, name, key }) => device(`arena-crowd-${game}-${room}`, { key, name }).key;
// 出場者の手元の画面を開いた時に1回呼ぶ。返り値は関数で、ゲームの部屋への全部の通信に、その都度呼んだ結果を付ける（部屋は、これを登録してから、手や出目を返す）。ask の except に渡すと、この端末で開いた観客席からは答えられない。
// 先に観客席を開いていても、後から会場の QR コードを開いても同じ番号になる。別の端末までは分からない
//   結果は「番号」か「番号,番号,…」。最後に ",apart" が付くのは、番号をまだ残せていない時
// 呼ぶたびに、残っている番号と照らし合わせる。開いた後に保存できるようになり、観客席が先に別の番号を作っていたら、両方を並べる（部屋は、両方を外す）。
// apart の間は、この手元より後に観客席へ入った人が、同じブラウザかもしれない。部屋は、その人たちに、点の付く質問を答えさせない（ask の before）
// 先に入っていた観客席が、後から保存を止められて、手元と別の番号になった時は、観客席の側で気付く（crowdPhone の resync）
//   name を渡すと、この端末の観客席での名前として覚える（もう名前があれば、そのまま）
const SEAT_KEYS = 4; // 並べる番号の数。ゲームの部屋も、これより多い物は受け取らない
export function deviceSeat({ game, room }) {
  const save = `arena-crowd-${game}-${room}`; let keys = [];
  return (name = "") => {
    const saved = keysOf(save), now = device(save, { key: keys.at(-1), name });
    keys = [...new Set([...keys, ...saved, now.key])].slice(-SEAT_KEYS); return [...keys, ...(now.shared ? [] : ["apart"])].join(",");
  };
}
// key: 出場者がゲームから受け取った鍵（サーバーの admit が発行した物だけ。ほかの物では入れない）。なければ、この端末の番号で入り、最初に名前を聞く
// title: false で、上のゲーム名を省く（ゲームの画面に埋め込む時）
export function crowdPhone({ root, game, room, key = null, title = true }) {
  style();
  const save = `arena-crowd-${game}-${room}`, saved = key ? recall(save) : device(save), mine = { key: key ?? saved.key, name: saved?.name || (recall("arena-crowd-name") ?? "") };
  let apart = !key && !saved.shared; // いま、番号を残せていない。同じブラウザで手元の画面を開いていても、部屋には分からないので、点の付く質問には答えられないと、サーバーに伝える
  let known = [mine.key], said = null; // known: このブラウザの番号だと分かった物。先頭は、つないでいる番号。said: 最後にサーバーへ伝えた claim。まだ名乗っていなければ null
  let v = null, net = null, sig = "", late = "", wanted = null, editing = !key && !saved?.name, option = null, told = 0;
  const heading = h("p", { class: "game" }), score = h("p", { class: "score" }), status = h("p", { class: "status", role: "status" }), news = h("p", { class: "news", role: "alert", hidden: true }), body = h("section"), time = clock(), badge = tag(mine.name);
  const rename = h("button", { type: "button", class: "rename", onclick: () => { editing = true; draw(true); } }, "名前を変える");
  root.classList.add("crowd-phone"); root.replaceChildren(h("header", {}, title && heading, score), news, h("div", { class: "mine" }, badge.el, rename), status, time.el, body);

  // 残っている番号と、いまの番号を照らし合わせる。入った後で保存を止められると、手元の画面は、ここの番号を読めず、別の番号を作る。
  // その番号が読めれば also として伝え（サーバーは、どれか1つでも出場者の番号なら外す）、何も読めず、残し直すこともできなければ apart にする
  const claim = () => ({ ...(known.length > 1 && { also: known.slice(1) }), ...(apart && { apart }) });
  function check() {
    if (key) return; if (!keysOf(save).length) remember(save, mine);
    const now = keysOf(save); apart = !now.length; known = [mine.key, ...[...new Set([...known, ...now])].filter((x) => x !== mine.key).slice(1 - SEAT_KEYS)];
  }
  // 変わっていたら、サーバーに伝える。画面を切り替えた時、ほかのタブが番号を残した時、点の付く質問が届いた時と、それに答える直前に呼ぶ
  function resync() {
    if (key || !net || said === null) return; check();
    const before = said, now = JSON.stringify(claim()); if (now === said) return;
    said = now; if (!net.send({ type: "device", ...claim() })) said = before; // つながっていなければ、次の名乗りで伝わる
  }
  const checks = key ? [] : [[document, "visibilitychange"], [globalThis, "focus"], [globalThis, "storage"]];
  for (const [x, name] of checks) x.addEventListener?.(name, resync);

  const start = () => { net ??= link({ game, room, hello: () => { check(); said = JSON.stringify(claim()); return { role: "phone", key: mine.key, name: mine.name, ...(key && { issued: true }), ...claim() }; }, onlost: (n) => { status.textContent = n > 3 ? "つながりません。電波を確かめるか、QRコードを読み取り直してください" : "つなぎ直しています…"; }, onended: ([head, text]) => { net = null; v = null; root.replaceChildren(h("div", { class: "ended" }, h("h1", {}, head), h("p", {}, text))); }, on: { state, tell } }); };
  function state({ view }) {
    v = view; sift(v.cheer); status.textContent = ""; const polls = [v.poll, v.stay].filter(Boolean);
    if (wanted && !polls.some((x) => x.id === wanted.id && x.ask === wanted.ask && x.can)) wanted = null; // 同じ id でも、聞き直されたら、前の質問で押した答えは残さない。答えられなくなった時も同じ
    if (polls.some((x) => x.points && x.state === "open")) resync();
    draw();
  }
  function tell({ text, buzz: shake }) { news.textContent = text; news.hidden = false; news.classList.remove("in"); void news.offsetWidth; news.classList.add("in"); if (shake) buzz([60, 40, 140]); clearTimeout(told); told = setTimeout(() => { news.hidden = true; }, 4000); }

  // 名前を入れている間に、別のタブ（手元の画面など）が番号を残していたら、まだつないでいないうちは、そちらに合わせる。つないだ後は、つないでいる番号は変えず、ほかのタブが残した番号も消さない
  function store() {
    if (!net) { mine.key = savedOf(save)?.key ?? mine.key; known = [mine.key]; }
    if ((savedOf(save)?.key ?? mine.key) === mine.key) remember(save, mine); // 名前も一緒に残す
    resync();
  }
  function join(e) {
    e.preventDefault(); const name = new FormData(e.target).get("name").trim();
    mine.name = name; if (!key) store(); if (name) keep("arena-crowd-name", name);
    editing = false; if (net) net.send({ type: "name", name }); else start(); draw(true);
  }
  const form = () => h("form", { class: "entry", onsubmit: join }, h("h1", {}, v ? "名前を変える" : "観客席へようこそ"), h("p", {}, "この名札が、会場の画面に並びます。"),
    h("label", {}, "会場に出す名前", h("input", { name: "name", maxlength: 10, autocomplete: "off", enterkeyhint: "go", placeholder: "10文字まで", value: mine.name })), h("button", { class: "go" }, v ? "この名前にする" : "参加する"), !v && h("p", { class: "hint" }, "空のままでも参加できます（「ゲスト」になります）"));

  /* 答える */
  // poll.full は、選び直せる回数を使い切った印（worker/crowd/room.js の PICKS）。サーバーが覚えている答えだけを見せる
  // poll.ask は、聞くたびに変わる印。答えと一緒に送り、聞き直された後に遅れて届いても、新しい質問への答えと取り違えられないようにする
  function choose(poll, x) {
    if (late === poll.id || poll.full) return;
    if (poll.points && !key) {
      resync(); if (apart) return draw(true);
      keep(`${save}-touch`, Date.now()); // 同じブラウザの手元の画面に storage イベントを届け、番号をすぐ確かめ直してもらう（保存が止まっていた間に開いた手元は、ここの番号をまだ知らないかもしれない）
    }
    wanted = { id: poll.id, ask: poll.ask, pick: x.id }; buzz(30); if (!net.send({ type: "pick", poll: poll.id, ask: poll.ask, option: x.id })) wanted = null; draw(true);
  }
  const pickOf = (poll) => (poll.state === "open" && !poll.full && wanted?.id === poll.id && wanted.ask === poll.ask ? wanted.pick : poll.pick);
  function asking(poll) {
    const pick = pickOf(poll), chosen = optionOf(poll.options, pick), open = poll.state === "open" && late !== poll.id;
    if ((!poll.can || (apart && poll.points)) && !decided(poll)) return h("div", { class: "ask" }, h("h1", {}, poll.title), h("p", {}, apart && poll.points ? "このブラウザには端末の番号を保存できないため、点の付く質問には答えられません。Cookie を許可するか、別のブラウザで開き直すと、答えられます。" : "今回は、ほかの人が答えます。結果は会場の画面に出ます。"));
    if (open) return h("div", { class: "ask" }, h("h1", {}, poll.title), poll.note && h("p", {}, poll.note),
      h("div", { class: `options n${Math.min(poll.options.length, 5)}` }, poll.options.map((x) => h("button", { type: "button", style: tint(x), disabled: !!poll.full, "aria-pressed": String(x.id === pick), onclick: () => choose(poll, x) }, h("b", {}, x.label), x.note && h("small", {}, x.note)))),
      h("p", { class: "hint" }, poll.full ? "選び直せる回数を使い切りました。この答えで決まりです" : pick ? "締め切りまで、選び直せます" : "1つ選んでください"));
    const counts = poll.counts && h("ul", { class: "counts" }, poll.options.map((x) => h("li", { class: decided(poll) && x.id === poll.answer ? "top" : null, style: `${tint(x)}; --w: ${poll.total ? (poll.counts[x.id] / poll.total) * 100 : 0}%` }, h("span", {}, x.label), h("b", {}, `${poll.counts[x.id]}人`))));
    if (decided(poll)) {
      const top = optionOf(poll.options, poll.answer);
      return h("div", { class: "ask decided" }, h("h1", {}, verdict(poll)), h("p", {}, !top ? "会場の画面を見てください" : !poll.can ? "ほかの人の投票で決まりました" : chosen === top ? "あなたが選んだ物です" : chosen ? `あなたは「${chosen.label}」を選びました` : "次は選んでみてください"), counts);
    }
    const won = poll.state === "shown" && poll.answer !== null, right = won && pick === poll.answer;
    return h("div", { class: `ask ${won && pick ? (right ? "right" : "wrong") : ""}` },
      h("h1", {}, won ? (!pick ? `答えは「${optionOf(poll.options, poll.answer)?.label}」` : right ? "当たり！" : "はずれ…") : chosen ? `「${chosen.label}」で締め切り` : "締め切りました"),
      h("p", {}, won ? (right && v.me.streak > 1 ? `${v.me.streak}連続で当てています` : right ? (poll.points ? "1点入りました" : "お見事！") : pick ? `答えは「${optionOf(poll.options, poll.answer)?.label}」でした` : "次は選んでみてください") : "会場の画面を見てください"), counts);
  }

  /* 応援する。1回目はすぐ、続きはまとめて送る（bundleMs） */
  let hits = new Map(), hitsFor = null, waiting = 0; // hits: 相手 → { 言葉の番号: 押した数 }。最後に押した相手が後ろ。hitsFor は、ためている声援の宛先
  function forget() { hits.clear(); hitsFor = null; clearTimeout(waiting); waiting = 0; } // 応援先が替わった・なくなった。次の1回目は、またすぐ送る
  // 新しい状態が届いたら、ためている声援のうち、もう送れない分を捨てる。サーバーの cheer と同じ決まり: いなくなった相手の分だけを捨て、最後に応援した相手がいなくなった時は全部捨てる（残すと、応援先が前の相手に戻る）
  function sift(pad) {
    if (hitsFor === null) return; if (turnOf(pad) !== hitsFor) return forget();
    const all = [...hits.keys()], gone = all.filter((to) => !optionOf(pad.options, to));
    if (gone.length && gone.includes(all.at(-1))) forget(); else for (const to of gone) hits.delete(to);
  }
  function flush() { waiting = 0; const list = [...hits]; hits.clear(); if (!list.length || !v?.cheer) return; for (const [to, n] of list) net?.send({ type: "cheer", id: v.cheer.id, turn: v.cheer.turn, option: to, hits: n }); waiting = setTimeout(flush, bundleMs(v.here)); }
  function shout(pad, to, word) { const n = hits.get(to.id) ?? {}; n[word] = (n[word] ?? 0) + 1; hits.delete(to.id); hits.set(to.id, n); hitsFor = turnOf(pad); if (pad.carry === false) option = to.id; buzz(12); badge.hop(pad.words[word], to); if (!waiting) flush(); }
  // いま応援している相手。ふだんは、この端末で最後に押した相手（次の声援にも続く。start で初めから選ばれていた相手も、声援を送れば入る。shout）。carry が false の声援では、その声援の間に押した相手で、まだなら、サーバーが覚えている相手（start で選んだ相手か、最後に声援を送った相手）
  let chosenIn = null; // option を押した時の、声援の回（turnOf）
  const aimOf = (pad) => optionOf(pad.options, pad.of ? v.me.fan : pad.carry === false && chosenIn !== turnOf(pad) ? v.me.to : option) ?? (pad.of || pad.options.length > 1 ? null : pad.options[0]);
  function cheering(pad) {
    const to = aimOf(pad);
    if (!to && pad.of) return h("div", { class: "ask" }, h("h1", {}, pad.title), h("p", {}, "今回は選んでいません。次の試合で選べます。"));
    return h("div", { class: "ask cheer" }, h("h1", {}, pad.title), !pad.of && pad.options.length > 1 && h("div", { class: "targets", role: "group", "aria-label": "応援する相手" }, pad.options.map((x) => h("button", { type: "button", style: tint(x), "aria-pressed": String(x.id === to?.id), onclick: () => { option = x.id; chosenIn = turnOf(pad); draw(true); } }, x.label))),
      to ? [pad.of && h("p", { class: "target", style: tint(to) }, h("b", {}, to.label), to.note && h("small", {}, to.note)), h("div", { class: `words n${pad.words.length}`, style: tint(to) }, pad.words.map((w, i) => h("button", { type: "button", onclick: () => shout(pad, to, i) }, w)))] : h("p", { class: "hint" }, "応援する相手を選んでください"));
  }

  function draw(force = false) {
    const ask = v?.poll ?? v?.stay, done = ask && pickOf(ask); if (v && !v.cheer) chosenIn = null; // 片付いた後は、同じ id で出し直しても、新しい声援
    if (v) { heading.textContent = v.title; mine.name = v.me.fixed || mine.name ? mine.name : ""; score.textContent = v.me.score ? `${v.me.score}点` : ""; }
    const shown = v?.poll ?? (v?.stay && !(v.cheer && v.stay.state !== "open" && v.stay.state !== "shown") ? v.stay : null), state = shown ? (stateOf(shown, done) === "wait" && !shown.can ? "idle" : stateOf(shown, done)) : "idle";
    badge.set({ name: v?.me.name ?? (mine.name || "ゲスト"), state, option: optionOf(shown?.options, done), note: v ? noteOf(state, v.me) : "" });
    rename.hidden = editing || !v || v.me.fixed || !!v.poll; badge.el.parentElement.hidden = editing && !v && !mine.name;
    time.set(editing ? null : shown, () => { late = shown.id; draw(true); });
    // 受付中は、だれかが答えるたびに届く。押している途中のボタンが入れ替わらないよう、中身が変わった時だけ作り直す
    const strip = (x) => x && { ...x, left: 0, total: x.counts ? x.total : 0 }, now = JSON.stringify([editing, !!v, strip(v?.poll), strip(v?.stay), v?.cheer, v?.me.fan, v?.me.streak, v?.cheer && aimOf(v.cheer)?.id]);
    if (!force && now === sig) return; sig = now;
    if (wanted && shown?.pick === wanted.pick) wanted = null;
    if (editing) { if (!body.querySelector("form")) body.replaceChildren(form()); return; }
    const focus = document.activeElement?.closest?.("button")?.textContent, inside = body.contains(document.activeElement);
    body.replaceChildren(...(!v ? [h("p", { class: "hint" }, "接続しています…")] : [shown && asking(shown), !v.poll && v.cheer && !(shown?.state === "open") && cheering(v.cheer)].filter(Boolean)));
    if (v && !body.children.length) body.append(h("div", { class: "ask rest" }, h("h1", {}, "会場の画面を見てください"), h("p", {}, "出番が来ると、ここにボタンが出ます。画面はこのまま開いておいてください。")));
    if (inside) [...body.querySelectorAll("button")].find((b) => b.textContent === focus)?.focus();
  }
  // ゲームのページを丸ごと観客席にした時（body に crowd-page）も、/crowd/… で開いた時と同じ見た目にする。/crowd/… のページは、はじめから読み込んである
  if (LOOKS[game] && document.body?.classList.contains("crowd-page") && !location.pathname.startsWith("/crowd/")) sheet(LOOKS[game].css);
  if (!editing) start(); draw(true);
  return { close() { net?.close(); clearTimeout(waiting); clearTimeout(told); for (const [x, name] of checks) x.removeEventListener?.(name, resync); } };
}

/* ---------- 会場の画面 ---------- */
// 返す物を、ゲームの画面の好きな所へ置く
//   join  … 参加用のQRコードと、いまの人数。試合の前に大きく出す
//   el    … 聞いている物と、名札の列。ask の間だけ出る（stay の物は、受付中と、めくった時、投票で決まった時だけ）
//   seats … 客席。参加している人の名札が並び、声援で跳ねる
// onview(view) は観客席の状態が変わるたび、oncheer({ option, word, n, id }) は声援が届くたびに呼ばれる
// view.people[].to は、その人がいま応援している相手（声援のボタンが出ている間だけ）。サーバーが覚えているので、画面を開き直しても戻らない
// key は、サーバーの setup が返した screen（会場の画面の鍵）。url は QR コードの行き先（省くと、共通のページ /crowd/<ゲーム>/<部屋>）
export function crowdBoard({ game, room, key, url = crowdUrl(game, room), onview = () => {}, oncheer = () => {} }) {
  style();
  const count = h("p", { class: "count", role: "status" }), join = h("div", { class: "crowd-join" }); join.innerHTML = qrSvg(url); // 中身は、自分で組み立てた数字だけの SVG
  join.append(h("div", {}, h("strong", {}, "スマホで観客席へ"), h("p", {}, "カメラで読み取ると、観客席に名札が並びます"), count));
  const head = h("h2"), note = h("p", { class: "note" }), time = clock(), tags = h("div", { class: "tags" }), band = h("div", { class: "band", hidden: true }), el = h("section", { class: "crowd-board", hidden: true, "aria-live": "polite" }, h("header", {}, head, note), time.el, tags, band), seats = h("div", { class: "crowd-seats", hidden: true });
  const sets = { tags: new Map(), seats: new Map() }; let v = null, round = 0; // round: 応援先が替わるたびに増える

  // 名札は作り直さない（めくれる動きを見せるため）。いなくなった人だけを外す
  function lay(box, map, people, look) {
    for (const [id, x] of map) if (!people.some((p) => p.id === id)) { x.el.remove(); map.delete(id); }
    people.forEach((p, i) => { let x = map.get(p.id); if (!x) { x = tag(p.name); map.set(p.id, x); box.append(x.el); } x.el.style.order = i; x.set({ name: p.name, ...look(p) }); x.el.style.setProperty("--i", i); });
    box.dataset.size = people.length <= 4 ? "l" : people.length <= 8 ? "m" : people.length <= 20 ? "s" : "xs";
  }
  function draw() {
    const poll = v.poll ?? (v.stay && (v.stay.state === "open" || v.stay.state === "flipped" || decided(v.stay)) ? v.stay : null);
    count.textContent = v.here ? `いま ${v.here}人 が参加中` : "1人からでも参加できます"; time.set(poll); el.hidden = !poll; seats.hidden = !!poll || !v.people.length; // 名札の列が出ている間は、客席を隠す
    lay(seats, sets.seats, v.people, () => ({ state: "idle" }));
    if (!poll) { lay(tags, sets.tags, [], null); return; }
    const people = v.people.filter((p) => !poll.cannot.includes(p.id)), open = flipped(poll) && poll.counts;
    head.textContent = poll.title; note.textContent = poll.state === "open" ? `${poll.total} / ${people.length}人` : decided(poll) ? verdict(poll) : poll.note; el.dataset.state = poll.state;
    lay(tags, sets.tags, people, (p) => { const pick = poll.picks?.[p.id] ?? null, state = poll.done.includes(p.id) ? stateOf(poll, pick ?? "?") : flipped(poll) ? "flip" : "wait"; return { state, option: optionOf(poll.options, pick), note: noteOf(state, p) }; });
    band.hidden = !(open && people.length > CROWDED); if (!band.hidden) band.replaceChildren(...poll.options.filter((x) => poll.counts[x.id]).map((x) => h("div", { style: `${tint(x)}; flex-grow: ${poll.counts[x.id]}`, class: poll.state === "shown" && poll.answer === x.id ? "right" : "" }, h("span", {}, x.label), h("b", {}, `${Math.round((poll.counts[x.id] / poll.total) * 100)}%`))));
  }
  const net = link({ game, room, hello: () => ({ role: "screen", key }), on: {
    state: (m) => { if (turnOf(m.view.cheer) !== turnOf(v?.cheer)) round++; v = m.view; draw(); onview(v); },
    // まとめて届いた声援を、次が届くまでの間に散らして見せる。1つの言葉につき、1秒に3つまで。応援先が替わったら、残りは出さない
    cheer: (m) => { if (m.id !== v?.cheer?.id) return; const span = bundleMs(v.here), mine = round; for (const x of m.from) { const to = optionOf(v?.cheer?.options, x.option), word = v?.cheer?.words[x.word] ?? "", n = Math.min(x.n, (span / 1000) * 3); for (let i = 0; i < n; i++) setTimeout(() => { if (mine === round) sets.seats.get(x.id)?.hop(word, to); }, (i * span * 0.9) / n); const p = v.people.find((y) => y.id === x.id); if (p) p.to = x.option; oncheer({ ...x, word }); } },
  } });
  return { el, seats, join, view: () => v, close() { round++; net.close(); } };
}
