// 公開する静的ファイルを generated/public/ にまとめる。wrangler の dev と deploy の前に自動で動く。
//   site/              → /
//   games/<id>/public/ → /games/<id>/   （games/registry.js に登録したものだけ）
//   games/<id>/sfx.json → /games/<id>/sfx/sounds.json   （効果音の一覧。画面に要る項目だけ）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GAMES, baseOf } from "../games/registry.js";
import { manifest } from "./sounds.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = /<!-- GAMES:.*?-->/;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const card = (g) => `<li class="card open">
        <div class="art"><img src="${esc(`${baseOf(g)}/${g.art}`)}" alt="" width="1200" height="750"></div>
        <div class="body">
          <h3>${esc(g.title)}</h3>
          <p class="catch">${esc(g.catch)}</p>
          <p>${esc(g.description)}</p>
          <ul class="facts">${g.facts.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          <a class="btn gold" href="${esc(baseOf(g))}/" aria-label="${esc(g.title)}で遊ぶ">遊ぶ</a>
        </div>
      </li>`;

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
  const index = path.join(out, "index.html"), html = fs.readFileSync(index, "utf8");
  if (!MARK.test(html)) throw new Error("site/index.html に GAMES の印がありません");
  fs.writeFileSync(index, html.replace(MARK, () => games.map(card).join("\n      ")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assemble(path.join(ROOT, "generated", "public"));
  console.log(`公開ファイルをまとめました（ゲーム ${GAMES.length} 件）`);
}
