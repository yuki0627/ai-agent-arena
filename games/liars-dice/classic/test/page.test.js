// 画面の動きの通し確認（jsdom。見た目の確認ではない）。window.claude は作り物。
const t = require("node:test"), a = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { JSDOM } = require("jsdom");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
function open(cfg = {}, old) {
  const dom = new JSDOM(read("index.html").replace(/<script src=.*?<\/script>/g, "").replace(/<link rel="stylesheet".*?>/g, ""), { url: "https://x.test/", runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window, seen = { prompts: [], opts: [], errors: [], events: [] }; w.scrollTo = () => {};
  const rt = w.setTimeout.bind(w); w.setTimeout = (f, ms, ...x) => rt(f, Math.min(ms, 2), ...x); // 演出の待ちを縮める
  w.console.error = (e) => seen.errors.push(String(e?.stack || e)); w.addEventListener("error", (e) => seen.errors.push(e.message));
  if (old) for (const [k, v] of Object.entries(old)) w.localStorage.setItem(k, v);
  let n = 0;
  const json = async (prompt, o) => {
    n++; seen.prompts.push(prompt); seen.opts.push(o); if (cfg.fail?.includes(n)) throw { code: cfg.code || "rate_limited" };
    if (cfg.foul && n % cfg.foul === 0) return { action: "bid", count: 1, face: 0 };
    const sec = prompt.split("# いま言える宣言")[1], legal = [...sec.matchAll(/^(\d)の目: (\d)個=/gm)].map((m) => ({ face: +m[1], count: +m[2] }));
    const cur = prompt.match(/いまの宣言「(\d)が(\d)個以上」/);
    if (cur && (+cur[2] >= 3 || !legal.length)) return { think: "本音B", action: "doubt", count: 0, face: 0, say: "開けて" };
    return { think: "本音A", action: "bid", ...legal[0], say: "<img src=x onerror=alert(1)>" };
  };
  w.claude = { use: async (k) => (k === "sample" && !cfg.none ? Object.assign(async () => {}, { json }) : null) };
  for (const f of ["engine.js", "players.js", "app.js"]) w.eval(read(f));
  w.document.addEventListener("liarsdice", (e) => seen.events.push(e.detail));
  const $ = (s) => w.document.querySelector(s), btn = (x) => [...w.document.querySelectorAll("button")].find((b) => b.textContent.includes(x) && !b.closest("[hidden]"));
  return { w, $, btn, seen, store: () => ({ ...w.localStorage }) };
}
async function finish(p, { doubtAt = 3, stopAfter = Infinity, onError = "もう一度たのむ" } = {}) {
  let turns = 0, t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > 20000) throw new Error("止まった: " + p.w.document.querySelector("#game").textContent);
    await new Promise((r) => setTimeout(r, 3)); a.deepEqual(p.seen.errors, []);
    if (p.$("#ctl .faces")) {
      if (turns >= stopAfter) return turns; turns++;
      const cur = p.$("#mid .bid")?.textContent.match(/(\d)個/), no = p.btn("ダウト！"); a.equal(no.disabled, !cur);
      if (cur && +cur[1] >= doubtAt) no.click(); else { const plus = p.$("[aria-label='個数を増やす']"); if (turns % 2) plus.click(); p.$(".acts .go").disabled ? no.click() : p.$(".acts .go").click(); }
    } else if (p.btn("もう一度たのむ") || p.btn("残りも練習プログラムで続ける")) p.btn(onError).click();
    else if (p.btn("次のラウンドへ") && !p.btn("次のラウンドへ").disabled) p.btn("次のラウンドへ").click();
    else if (p.btn("記録をコピー")) return turns;
  }
}
t("自分対Claude: 最後まで遊べて、結果と本音が出る", async () => {
  for (let i = 0; i < 15; i++) {
    const p = open(); p.$("#goPlay").click(); p.$("#start").click(); await finish(p);
    a.match(p.$("#mid").textContent, /の優勝！/); a.match(p.$("#ctl").textContent, /本音/); a.equal(p.w.document.querySelectorAll("img").length, 0);
    a.equal(p.seen.opts[0].cache, false); a.equal(p.seen.opts[0].modelTier, "default"); a.ok(p.seen.prompts.every((x) => x.includes("氷の計算機")));
    a.equal(p.seen.events[0].type, "match_start"); a.equal(p.seen.events.at(-1).type, "match_end");
  }
});
t("対戦中、相手の出目と本音は画面に出ない", async () => {
  const p = open(); p.$("#goPlay").click(); p.$("#start").click(); await finish(p, { stopAfter: 1 });
  if (!p.$("#mid .shout,.slots")) { a.ok(!p.$("#game").textContent.includes("本音")); a.equal(p.$("#red .dice").getAttribute("aria-hidden"), "true"); a.ok([...p.w.document.querySelectorAll("#red .die")].every((d) => d.classList.contains("f1"))); }
});
t("AI同士の観戦: 両方の出目・本音・本当かウソかが見え、最後まで進む", async () => {
  const p = open(); p.$("#goWatch").click(); a.equal(p.w.document.querySelectorAll(".card").length, 2); p.$("#start").click(); await finish(p);
  a.match(p.$("#mid").textContent, /の優勝！/); a.match(p.$("#red").textContent + p.$("#blue").textContent, /本音/); a.ok(p.seen.prompts.some((x) => x.includes("ハッタリ番長")) && p.seen.prompts.some((x) => x.includes("氷の計算機")));
});
t("途中の失敗: もう一度たのむ、またはプログラムに切り替えて続けられる", async () => {
  let p = open({ fail: [2, 3] }); p.$("#goWatch").click(); p.$("#start").click(); await finish(p);
  p = open({ fail: [2], code: "refused" }); p.$("#goWatch").click(); p.$("#start").click(); await finish(p, { onError: "残りも練習プログラムで続ける" }); a.equal(p.seen.prompts.length, 2);
});
t("Claudeを呼べない場所では、そう伝えて練習プログラムで遊べる", async () => {
  const p = open({ none: true }); p.$("#goPlay").click(); p.$("#start").click(); await finish(p, { onError: "残りも練習プログラムで続ける" }); a.match(p.$("#mid").textContent, /の優勝！/);
});
t("反則ばかりのClaudeでも止まらず、代わりに決めた手の数を出す。サイコロが減る方式", async () => {
  const p = open({ foul: 1 }); p.$("#goWatch").click(); p.$("#modeDice").checked = true; p.$("#modeDice").onchange(); p.$("#start").click(); await finish(p); a.match(p.$("#ctl").textContent, /手は、Claudeの代わりに/); a.ok(p.seen.events.some((e) => e.type === "die_lost"));
});
t("練習プログラム: Claudeを一度も呼ばない。やめる、続きから、書いた作戦の保存", async () => {
  let p = open(); p.$("#goPlay").click(); p.$("#kindProgram").checked = true; p.$("#kindProgram").onchange(); const s = p.$("#redStrategy"); s.value = "ぼくの作戦"; s.oninput(); p.$("#start").click(); await finish(p, { stopAfter: 1 });
  p.$("#quit").click(); a.equal(p.$("#home").hidden, false); p = open({}, p.store()); a.equal(p.$("#resume").hidden, false); p.$("#goPlay").click(); a.equal(p.$("#redStrategy").value, "ぼくの作戦"); p.$("#back").click(); p.$("#resume").click(); await finish(p); a.equal(p.seen.prompts.length, 0); a.match(p.$("#mid").textContent, /の優勝！/);
});
