// 公開する静的ファイルを generated/public/ にまとめる。wrangler の dev と deploy の前に自動で動く。
//   site/              → /
//   games/<id>/public/ → /games/<id>/   （games/registry.js に登録したものだけ）
//   games/<id>/sfx.json → /games/<id>/sfx/sounds.json   （効果音の一覧。画面に要る項目だけ）
//   site/crowd.html と、ゲームの CSS → /crowd/<id>.html   （観客のスマホ。見た目を決めたゲームだけ。site/crowd/looks.js か、game.js の crowd）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GAMES, baseOf } from "../games/registry.js";
import { lookOf } from "../site/crowd/looks.js";
import { manifest } from "./sounds.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = /<!-- GAMES:.*?-->/, WATCH = /<!-- WATCH:.*?-->/;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// clip は試合の映像（音なし・短く繰り返す）。画面に入った時に hub.js が再生する。それまでと、動きを減らす設定の人には art を見せる
const picture = (g) => { const art = esc(`${baseOf(g)}/${g.art}`); return g.clip ? `<video src="${esc(`${baseOf(g)}/${g.clip}`)}" poster="${art}" width="1200" height="750" muted loop playsinline preload="none" aria-hidden="true" tabindex="-1"></video>` : `<img src="${art}" alt="" width="1200" height="750">`; };
// watch は、開くとすぐに見本の試合が始まる場所（例: "?watch"）
const watch = (g, cls, text) => `<a class="${cls}" href="${esc(`${baseOf(g)}/${g.watch}`)}" aria-label="${esc(g.title)}の試合を見る">${text}</a>`;

export const card = (g) => `<li class="card">
        <div class="art">${picture(g)}</div>
        <div class="body">
          <h3>${esc(g.title)}</h3>
          <p class="catch">${esc(g.catch)}</p>
          <p>${esc(g.description)}</p>
          <ul class="facts">${g.facts.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          <div class="go"><a class="btn gold play" href="${esc(baseOf(g))}/" aria-label="${esc(g.title)}で遊ぶ">遊ぶ</a>${g.watch ? watch(g, "btn plain", "見るだけ") : ""}</div>
        </div>
      </li>`;

// 観客のスマホのページに、ゲームの見た目を足す。game.js の crowd は { css, theme }。css は public/ の中のファイルで、共通の /crowd.css の後に読む。theme はスマホの上の帯の色。crowd が無いゲームは site/crowd/looks.js の見た目を使う
export function crowdPage(html, game) {
  const { id, title, crowd } = game, { css, theme = "#070b18" } = lookOf(game);
  if (crowd && !/^([\w-]+\/)*[\w-]+(\.[\w-]+)*\.css$/.test(crowd.css)) throw new Error(`games/${id}/game.js: crowd.css に、public/ の中の CSS の名前を書いてください（使える文字は、半角の英数字と - _ . /）`);
  if (!/^#[0-9a-f]{6}$/i.test(theme)) throw new Error(`games/${id}/game.js: crowd.theme は #rrggbb です`);
  const swap = (text, mark, to) => { if (!text.includes(mark)) throw new Error(`site/crowd.html に印がありません: ${mark}`); return text.replace(mark, () => to); };
  const base = `<link rel="stylesheet" href="/crowd.css">`;
  return [["<title>観客席", `<title>${esc(title)} ─ 観客席`], [`content="#070b18"`, `content="${theme}"`], [base, `${base}\n  <link rel="stylesheet" href="${esc(css)}">`]].reduce((text, [mark, to]) => swap(text, mark, to), html);
}

// 隠しファイル（.dev.vars など）が紛れていたら、公開せずに止める
function copy(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: (src) => {
    if (src !== from && path.basename(src).startsWith(".")) throw new Error(`公開フォルダに隠しファイルがあります: ${path.relative(ROOT, src)}`);
    if (fs.lstatSync(src).isSymbolicLink()) throw new Error(`公開フォルダにシンボリックリンクがあります: ${path.relative(ROOT, src)}`);
    return true;
  } });
}

export function assemble(out, games = GAMES) {
  fs.rmSync(out, { recursive: true, force: true });
  copy(path.join(ROOT, "site"), out);
  for (const g of games) copy(path.join(ROOT, "games", g.id, "public"), path.join(out, "games", g.id));
  for (const g of games) {
    const sounds = manifest(path.join(ROOT, "games", g.id)), dir = path.join(out, "games", g.id, "sfx");
    if (sounds) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "sounds.json"), JSON.stringify(sounds)); }
  }
  for (const g of games.filter(lookOf)) {
    const page = crowdPage(fs.readFileSync(path.join(out, "crowd.html"), "utf8"), g);
    if (!fs.existsSync(path.join(out, lookOf(g).css))) throw new Error(`${g.crowd ? `games/${g.id}/public/${g.crowd.css} がありません（game.js の crowd.css）` : `site${lookOf(g).css} がありません（site/crowd/looks.js）`}`);
    fs.mkdirSync(path.join(out, "crowd"), { recursive: true }); fs.writeFileSync(path.join(out, "crowd", `${g.id}.html`), page);
  }
  const index = path.join(out, "index.html"), html = fs.readFileSync(index, "utf8");
  for (const mark of [MARK, WATCH]) if (!mark.test(html)) throw new Error(`site/index.html に印がありません: ${mark}`);
  const first = games.find((g) => g.watch); // 入口の大きいボタンは、見本の試合がある最初のゲームへ
  fs.writeFileSync(index, html.replace(MARK, () => games.map(card).join("\n      ")).replace(WATCH, () => (first ? watch(first, "btn gold big", "いま1試合見る") : "")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assemble(path.join(ROOT, "generated", "public"));
  console.log(`公開ファイルをまとめました（ゲーム ${GAMES.length} 件）`);
}
