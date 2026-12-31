// 入口。URL の形で、部屋を作る画面か、部屋の画面かを決める。
import { h } from "./util.js";
import { installDefs } from "./art.js";
import { BASE } from "./base.js";
import { home } from "./home.js";
import { enterRoom } from "./room.js";
import { enterVote } from "./vote.js";
import { watch } from "./watch.js";

installDefs();
const root = document.getElementById("app"), path = location.pathname.slice(BASE.length), m = path.match(/^\/r\/([\w-]{22})\/(spectator|blue|red|vote)$/);
if (m?.[2] === "vote") enterVote(root, m[1]);
else if (m) enterRoom(root, m[1], m[2], location.hash.slice(1));
else if (path === "/") { if (new URLSearchParams(location.search).has("watch")) watch(root); else home(root); }
else root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, "このページはありません"), h("p", {}, "URLが途中で切れていないか確かめてください。"), h("a", { class: "btn gold", href: `${BASE}/` }, "最初の画面へ")));
// 同じ部屋の別のURLを同じタブに貼った時（# だけが違う時）にも開き直す
addEventListener("hashchange", () => location.reload());
