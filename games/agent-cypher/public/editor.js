// 機体と作戦を作る所。能力の振り分け、作戦の読み取りと確認、練習、保存。
import { createArena, createReplay, robot } from "./arena.js";
import { STATS, RULE, simulate, validStats } from "./engine.js";
import { PHRASES, STAT_LABELS, STAT_NOTES, TYPES, TYPE_IDS, practiceBot, presetLoadout, restorePresetText, typeName } from "./presets.js";
import { MAX_TEXT, insertPlan, isAlways, ruleText, shadowed } from "./rules.js";
import { advice } from "./parts.js";
import { settle } from "./sound.js";
import { howItWent, lastBlow } from "./story.js";
import { button, h, store, toast } from "./util.js";

const size = (t) => [...t].length;
const CHANGED = "読み取っている間に、文が変わりました。もう一度押してください。";
const BY = { ai: "AIが読み取った行動", preset: "見本の作戦の行動" };

// last は、前の戦いで使った { rules, ticks }。同じ行には、使われた時間の割合を添える
export function rulesView(d, last = null) {
  const end = d.rules.findIndex((r) => isAlways(r) && r.do !== "approach"), above = shadowed(d.rules); // 「いつでも」より下の行と、上の行がいつも先に当てはまる行は、順番が回ってこない
  const same = last && JSON.stringify(last.rules) === JSON.stringify(d.rules), total = same && (last.ticks.reduce((a, b) => a + b, 0) || 1);
  return h("div", { class: `read ${d.by}` }, h("h4", {}, d.by === "words" ? "AIを使わず、決まった言葉から作った行動" : BY[d.by] ?? BY.preset),
    d.by === "words" && h("p", { class: "warn" }, `${d.reason ?? "AIを使えませんでした"}。代わりに、決まった言葉を探して読み取りました。違う所があれば、短い文に分けて書き直してください。`),
    d.missed?.length > 0 && h("div", { class: "missed" }, h("b", {}, "次の文は使われません"), h("ul", {}, d.missed.map((x) => h("li", {}, d.by === "words" ? `${x.replace(/（[^）]*）$/, "")}この文は使われません${(x.match(/（[^）]*）$/) || [""])[0]}` : x))),
      h("small", {}, "「敵が近ければ格闘する」「HPが30以下なら離れる」のように、いつ・何をするかを書いてください。使えるのは10行までです。",
        d.by === "ai" ? "「または」でつないだ条件は、条件ごとに別の行を使います。" : "AIを使わない時は「または」でつないだ文は使えません。条件ごとに行動を書き、句点で区切ってください。")),
    h("p", { class: "note" }, "上から順に調べ、最初に当てはまった行を実行します。"),
    h("ol", {}, d.rules.map((r, i) => { const [a, b] = ruleText(r).split(" → "), past = end >= 0 && i > end, by = past ? end : above[i], dead = by >= 0; return h("li", { class: dead ? "dead" : "" }, h("span", { class: "if" }, a), h("b", {}, b, same && h("em", {}, `前の戦い ${part(last.ticks[i + 1] ?? 0, total)}`)), dead ? h("small", {}, `ここは、ほとんど使われません。${by + 1}行目の「${ruleText(d.rules[by]).split(" → ")[0]}」が先に当てはまります。使うなら、${by + 1}行目より前に書いてください`) : r.source && h("small", {}, r.source)); })));
}

// 練習。通信せず、この端末の中だけで計算する。本番の場面が変わったら、部屋の画面の側から閉じる
let closeNow = null;
export const closePractice = () => { if (!closeNow) return false; closeNow(); return true; };
//   where は戦場か、戦場を返す関数。決勝の修正中は、次の戦場で練習する。友達が入って戦場が変わることがあるので、始めるたびに聞く
export function practice(loadout, name, where) {
  const field = typeof where === "function" ? where() : where, seed = Math.floor(Math.random() * 2 ** 32), first = Math.floor(Math.random() * 6), foes = [0, 1, 2].map((i) => practiceBot(first + i)), rec = simulate([loadout, ...foes], seed, null, field ?? null), from = performance.now();
  let arena; const close = () => { arena.stop(); settle(); if (music) home.append(music); box.remove(); document.body.classList.remove("locked"); closeNow = null; };
  const total = rec.used[0].reduce((a, b) => a + b, 0) || 1, place = rec.ranking.find((r) => r.who === 0).rank;
  const after = h("div", { class: "after" }), box = h("div", { class: "overlay", role: "dialog", "aria-label": "練習" }, h("header", {}, h("strong", {}, "練習　結果は記録されません"))), music = document.querySelector(".audio"), home = music?.parentNode; if (music) box.firstChild.append(music); // 音の入切は、部屋の画面の物を借りる
  arena = createArena({ rec, me: 0, final: !!field, roster: [{ name, type: loadout.type, rules: loadout.rules.map(ruleText) }, ...foes.map((f) => ({ name: f.name, type: f.type }))], elapsed: () => performance.now() - from, onEnd: () => {
    const blow = lastBlow(rec, 0), crew = [{ name, type: loadout.type }, ...foes.map((f) => ({ name: f.name, type: f.type }))], r = rec.ranking.find((x) => x.who === 0), tip = advice({ ...r, damage: Math.round(rec.bots[0].damage / 100), outAt: rec.bots[0].outAt }, { rules: loadout.rules, ticks: rec.used[0], shade: rec.shade[0] });
    after.replaceChildren(h("h3", {}, `練習の結果 ${place}位`), blow ? createReplay({ rec, roster: crew, me: 0, blow, final: !!field }) : "", h("div", { class: "story" }, howItWent(rec, 0, crew.map((x) => x.name), loadout.rules.map(ruleText)).map((x) => h("p", {}, x))), h("p", { class: "tip" }, h("b", {}, "次に試すなら"), tip), usedView(loadout.rules, rec.used[0], total), h("div", { class: "row" }, button("作戦に戻る", "", close), button("もう一度練習", "go", () => { close(); practice(loadout, name, where); }))); after.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } });
  box.append(arena.root, after, h("div", { class: "row quit" }, button("練習をやめる", "ghost", close))); document.body.append(box); document.body.classList.add("locked"); closeNow = close;
}
// どの行がどれだけ働いたか。本人にだけ見せる
export function usedView(rules, used, total = used.reduce((a, b) => a + b, 0) || 1) {
  const row = (label, text, n) => h("li", { class: n ? "" : "zero" }, h("b", {}, label), h("span", {}, text), h("i", { vars: { w: `${(n / total) * 100}%` } }), h("em", {}, part(n, total)));
  return h("div", { class: "used" }, h("h4", {}, "各行が使われた時間の割合"), h("ol", {}, rules.map((r, i) => row(i + 1, ruleText(r), used[i + 1] ?? 0)), row("他", "標準の動き。書いた行がどれも使えない時に、近い敵は殴り、見える敵は撃ち、いなければ中央へ向かう", used[0] ?? 0)),
    (used[0] ?? 0) / total >= 0.2 && !rules.some(isAlways) && h("p", { class: "note" }, "「他」が長いのは、どの行の条件にも合わない時間と、合っても弾・電力・熱のせいで実行できない時間が多かったからです。最後に「それ以外は敵を探す」のような行を足すと、その時間の動きも自分で決められます。"));
}
// ミサイルのように一瞬で終わる行動は、使っても割合がほぼ0になる。使わなかった行と見分けられるようにする
const part = (n, total) => { const p = Math.round((n / total) * 100); return n && !p ? "1%未満" : `${p}%`; };

// api: 部屋とのつながり。me: いまの自分。locked: 大会の途中なら、型と能力は変えられない
// start: 部屋を作った人だけに渡す、対戦を始める関数。保存だけのボタンの代わりに「保存して対戦を始める」を出す
export function createEditor({ api, me, locked, room = "", start = null, field = null }) {
  const solo = !!start;
  const old = me.loadout ?? (locked ? null : store.get("loadout")), base = old && Object.hasOwn(TYPES, old.type) && validStats(old.stats) ? old : presetLoadout("gorilla");
  const s = { type: locked ? me.loadout?.type ?? "standard" : base.type, stats: { ...(locked && me.loadout ? me.loadout.stats : base.stats) }, read: me.loadout ? { text: me.loadout.text, rules: me.loadout.rules, by: me.loadout.by, missed: me.loadout.missed } : null };
  const text = h("textarea", { id: "plan", rows: 7, spellcheck: false, placeholder: "例: 円の外なら戻る。敵が近ければ殴る。敵が遠ければ撃つ。" }), count = h("span", { class: "count" }), out = h("div", { class: "reading", "aria-live": "polite" }), left = h("p", { class: "sum", "aria-live": "polite" }), status = h("p", { class: "status", role: "status" });
  text.value = locked ? me.draft?.text ?? me.loadout?.text ?? "" : base.text;
  // 書きかけは、この端末に残す。読み込み直しても消えない。保存した作戦が変わっていたら、古い書きかけは使わない
  let base0 = me.loadout?.text ?? ""; const slot = `writing:${room}:${me.id}`, kept = store.get(slot), back = kept?.base === base0 && kept.text !== text.value;
  if (back) text.value = kept.text;
  if (!locked && !me.loadout) text.value = restorePresetText(text.value);
  const keep = () => store.set(slot, { base: base0, text: text.value });
  // 保存の時、サーバーは読み取ったばかりの下書きを先に使う。画面も同じものを見せる
  const unsaved = me.draft?.text === text.value && JSON.stringify(me.draft.rules) !== JSON.stringify(me.loadout?.rules);
  if (unsaved) { s.read = me.draft; status.textContent = "前に読み取った、まだ保存していない作戦です。使うなら保存してください。"; }
  if (back) status.textContent = "書きかけの作戦を戻しました。まだ保存していません。";
  const agree = h("input", { type: "checkbox", checked: me.consent });
  const face = h("div", { class: "bigface" }), sliders = {}, cards = {};
  const known = () => (s.read?.text === text.value ? s.read : Object.values(TYPES).find((t) => t.text === text.value) ? { text: text.value, rules: Object.values(TYPES).find((t) => t.text === text.value).rules, by: "preset" } : null);

  // 読み取れたら true。読めない文の時は、直し方をボタンの上に出したままにする
  const read = async () => {
    status.textContent = "読み取っています…";
    try { s.read = (await api.post("compile", { text: text.value })).draft; } catch (e) { status.textContent = e.code === "unreadable" ? e.message : ""; if (e.code === "unreadable") return false; throw e; }
    status.textContent = "上の順番で動きます。合っていたら保存してください。"; paint(); return true;
  };
  const show = () => out.scrollIntoView({ behavior: "smooth", block: "start" }), readBtn = button("作戦を読み取る", "", async () => { if (await read()) show(); });
  const tryBtn = button("練習する", "", async () => { if (!known() && !(await read())) return; const r = known(); if (!r) return void (status.textContent = CHANGED); if (!validStats(s.stats)) return toast("能力を合計100にしてください"); practice({ type: s.type, stats: { ...s.stats }, rules: r.rules }, me.name, field); });
  let savedRules = me.loadout?.rules, saved = me.loadout && !unsaved && { type: s.type, stats: { ...s.stats }, text: me.loadout.text, consent: me.consent };
  const now = () => ({ type: s.type, stats: { ...s.stats }, text: text.value, consent: agree.checked }), same = () => JSON.stringify([saved, savedRules]) === JSON.stringify([now(), known()?.rules]);
  // 保存できたら true。書きかけのまま始めてしまわないよう、開始のボタンからも呼ぶ
  const save = async () => {
    if (!locked && !validStats(s.stats)) return void toast("能力を合計100にしてください");
    const fresh = !known(); if (fresh && !(await read())) return; // まだ読み取っていなければ、読み取ってから保存する
    const r = known(), sent = now(); if (!r) return void (status.textContent = CHANGED); // 読み取りを待つ間に書き直した
    await api.post("save", sent); saved = sent; savedRules = r.rules; s.read = { ...r, text: sent.text }; base0 = api.view?.me?.loadout?.text ?? sent.text;
    store.set("loadout", { type: sent.type, stats: sent.stats, text: sent.text });
    if (text.value !== sent.text) { keep(); paint(); return void (status.textContent = "保存しました。そのあとに書いた分は、まだ保存していません。"); } // 返事を待つ間に書いた分は、書きかけのまま残す
    store.del(slot); status.textContent = `保存しました。${fresh ? "上の順番で動きます。" : ""}${locked ? "時間まで" : "始まるまで"}、何度でも直せます。`; if (fresh) show(); return true;
  }, saveBtn = button("この内容で保存", "go", solo ? async () => { if (same() || await save()) await start(); } : save);
  const paint = () => {
    const n = size(text.value), sum = STATS.reduce((a, k) => a + s.stats[k], 0), r = known();
    count.textContent = `${n} / ${MAX_TEXT}字`; count.classList.toggle("over", n > MAX_TEXT);
    left.textContent = sum === RULE.STAT_TOTAL ? "合計100。ちょうどです" : sum < RULE.STAT_TOTAL ? `能力の点が、あと${RULE.STAT_TOTAL - sum}残っています` : `能力の点を、合わせて${sum - RULE.STAT_TOTAL}減らしてください`; left.classList.toggle("bad", sum !== RULE.STAT_TOTAL);
    for (const k of STATS) if (sliders[k]) { sliders[k].range.value = s.stats[k]; sliders[k].num.textContent = s.stats[k]; }
    for (const id of TYPE_IDS) cards[id]?.setAttribute("aria-pressed", String(id === s.type));
    out.replaceChildren(r ? rulesView(r, me.last) : h("p", { class: "note" }, text.value.trim() ? "書いた作戦は、まだ読み取っていません。" : "「作戦を読み取る」を押すと、書いた文を「条件 → 行動」の順番に直します。"));
    saveBtn.textContent = !locked && !validStats(s.stats) ? "能力の合計を100にしてください" : solo ? "保存して対戦を始める" : "この内容で保存"; face.replaceChildren(robot(s.type, "#e8431a"), h("strong", {}, typeName(s.type)), h("span", {}, TYPES[s.type]?.plan ?? "基本の動き"));
  };
  text.addEventListener("input", () => { status.textContent = ""; keep(); paint(); });
  const pick = (id) => { const wasSample = !text.value.trim() || Object.values(TYPES).some((t) => t.text === text.value); s.type = id; s.stats = { ...TYPES[id].stats }; if (wasSample) text.value = TYPES[id].text; status.textContent = wasSample ? "" : "作戦の文は、書いたものをそのまま残しています。"; paint(); };
  const step = (k, d) => { s.stats[k] = Math.min(RULE.STAT_MAX, Math.max(RULE.STAT_MIN, s.stats[k] + d)); paint(); };

  const body = [
    !locked && h("section", { class: "block" }, h("h3", {}, "機体を選ぶ"), h("div", { class: "types" }, TYPE_IDS.map((id) => (cards[id] = h("button", { type: "button", onclick: () => pick(id) }, robot(id), h("b", {}, TYPES[id].name))))), face,
      h("h3", {}, "能力を振り分ける"), h("div", { class: "stats" }, STATS.map((k) => { const range = h("input", { type: "range", min: "10", max: "30", step: "1", "aria-label": STAT_LABELS[k] }), num = h("output", {}); range.addEventListener("input", () => { s.stats[k] = Number(range.value); paint(); }); sliders[k] = { range, num };
        return h("div", { class: "stat" }, h("b", {}, STAT_LABELS[k]), h("small", {}, STAT_NOTES[k]), h("button", { type: "button", "aria-label": `${STAT_LABELS[k]}を減らす`, onclick: () => step(k, -1) }, "−"), range, h("button", { type: "button", "aria-label": `${STAT_LABELS[k]}を増やす`, onclick: () => step(k, 1) }, "＋"), num); })), left),
    h("section", { class: "block" }, h("h3", {}, h("label", { for: "plan" }, "作戦を書く"), count), text,
      h("div", { class: "phrases" }, h("small", {}, "押すと、文を足せます"), h("div", {}, PHRASES.map((p) => h("button", { type: "button", onclick: () => { text.value = insertPlan(text.value, p); status.textContent = ""; keep(); paint(); } }, p)))),
      !locked && h("button", { type: "button", class: "mini", onclick: () => { text.value = TYPES[s.type].text; paint(); } }, "この型の見本に戻す"),
      out, h("label", { class: "agree" }, agree, h("span", {}, "作戦の文を全員に見せてよい（戦闘中はそのとおりに動いた行だけ、終わったら結果の画面に全文。優勝した時の表彰にも出ます）"))),
    h("div", { class: "actions" }, status, h("div", { class: "row" }, readBtn, tryBtn, saveBtn)),
  ];
  paint();
  // 直したい行の文を選んだ状態にして、その場所を見せる
  const point = (source) => { const at = text.value.normalize("NFKC").length === text.value.length ? text.value.normalize("NFKC").indexOf(source.normalize("NFKC")) : text.value.indexOf(source); requestAnimationFrame(() => { text.scrollIntoView({ block: "center" }); text.focus({ preventScroll: true }); if (at >= 0) text.setSelectionRange(at, at + source.length); }); };
  return Object.assign(h("div", { class: "editor" }, body), { point });
}
