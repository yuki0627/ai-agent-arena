// 公開する静的ファイルのまとめ方と、一覧ページの中身。
import t from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { JSDOM } from "jsdom";
import { GAMES, baseOf } from "../games/registry.js";
import { assemble, card } from "../scripts/assemble.js";

const out = fs.mkdtempSync(path.join(os.tmpdir(), "arena-"));
t.after(() => fs.rmSync(out, { recursive: true, force: true }));
assemble(out);
const page = (file) => new JSDOM(fs.readFileSync(path.join(out, file), "utf8")).window.document;
// URL を、Cloudflare と同じ決まりでファイルに読み替える
const exists = (url) => fs.existsSync(path.join(out, (url = url.split("?")[0]).endsWith("/") ? `${url}index.html` : url));

t("一覧ページ: 登録順にカードが並び、それぞれのゲームへリンクする。見本の試合があるゲームは、入口からすぐ見られる", () => {
  const doc = page("index.html"), cards = [...doc.querySelectorAll(".cards > .card")], first = GAMES.find((g) => g.watch);
  a.deepEqual(cards.map((c) => c.querySelector("a.play").getAttribute("href")), GAMES.map((g) => `${baseOf(g)}/`));
  a.deepEqual(cards.map((c) => c.querySelector("h3").textContent), GAMES.map((g) => g.title));
  if (first) a.equal(doc.querySelector(".start a").getAttribute("href"), `${baseOf(first)}/${first.watch}`);
  a.doesNotMatch(fs.readFileSync(path.join(out, "index.html"), "utf8"), /<!-- (GAMES|WATCH)/);
});
t("一覧ページ: 名前を読み上げられ、見出しは1つで、ボタンの行き先が同じページにある", () => {
  const doc = page("index.html"); a.equal(doc.documentElement.lang, "ja"); a.equal(doc.querySelectorAll("h1").length, 1);
  a.equal(doc.querySelector("h1 svg").getAttribute("aria-label"), "AI AGENT ARENA"); a.ok(doc.querySelector(doc.querySelector('.start a[href^="#"]').getAttribute("href")));
  const ids = [...doc.querySelectorAll("[id]")].map((e) => e.id); a.equal(new Set(ids).size, ids.length);
});
t("どの HTML も、読み込むファイルとリンク先が実際にあり、CSP で止まる書き方をしていない", () => {
  for (const file of ["index.html", "404.html", ...GAMES.map((g) => `games/${g.id}/index.html`)]) {
    const doc = page(file);
    for (const e of doc.querySelectorAll("[href], [src]")) { const url = e.getAttribute("href") ?? e.getAttribute("src"); if (url.startsWith("/")) a.ok(exists(url), `${file}: ${url}`); else a.match(url, /^(https:\/\/|#)/, `${file}: ${url}`); }
    for (const s of doc.querySelectorAll("script")) a.ok(s.getAttribute("src") && !s.textContent.trim(), file);
    a.ok(![...doc.querySelectorAll("*")].some((e) => e.getAttributeNames().some((n) => n.startsWith("on"))), file);
  }
});
t("公開するのは site/ と public/ だけ。サーバーのコードや設定は入らない", () => {
  const all = fs.readdirSync(out, { recursive: true }).map(String);
  a.ok(all.includes("_headers")); a.ok(!all.some((f) => /(^|\/)(src|test|classic|worker|node_modules)(\/|$)|wrangler|game\.js$|(^|\/)\./.test(f)), all.join());
});
t("カード: 登録した文字は HTML として解釈しない", () => {
  const html = card({ id: "x", title: "<img src=x onerror=alert(1)>", catch: '"&', description: "a", facts: ["<b>"], art: "card.svg" });
  const doc = new JSDOM(html).window.document; a.equal(doc.querySelectorAll("img").length, 1); a.equal(doc.querySelector("h3").textContent, "<img src=x onerror=alert(1)>"); a.equal(doc.querySelector(".facts li").textContent, "<b>");
});
t("カード: 試合の映像があれば、音なしで繰り返す動画にし、絵を代わりの画像にする", () => {
  const doc = new JSDOM(card({ id: "x", title: "a", catch: "b", description: "c", facts: [], art: "card.svg", clip: "clip.mp4", watch: "?watch" })).window.document, v = doc.querySelector("video");
  a.equal(v.getAttribute("src"), "/games/x/clip.mp4"); a.equal(v.getAttribute("poster"), "/games/x/card.svg"); for (const k of ["muted", "loop", "playsinline"]) a.ok(v.hasAttribute(k), k); a.equal(doc.querySelector(".go .plain").getAttribute("href"), "/games/x/?watch");
});
