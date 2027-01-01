// 入口。URL の形で、部屋を作る画面か、部屋の画面かを決める。
import { BASE } from "./base.js";
import { home } from "./home.js";
import { enterRoom } from "./room.js";
import { h } from "./util.js";

const root = document.getElementById("app"), path = location.pathname.slice(BASE.length), m = path.match(/^\/r\/([\w-]{22})\/(spectator|blue|orange)$/);
if (m) enterRoom(root, m[1], m[2], location.hash.slice(1));
else if (path === "/") home(root);
else root.replaceChildren(h("main", { class: "paper lost" }, h("h1", {}, "このページはありません"), h("p", {}, "URLが途中で切れていないか確かめてください。"), h("a", { class: "btn go", href: `${BASE}/` }, "最初の画面へ")));
// 同じ部屋の別のURLを同じタブに貼った時（# だけが違う時）にも開き直す
addEventListener("hashchange", () => location.reload());
// 入口から部屋へは、開き直さずに入る（home.js）。戻る・進むの時は、その URL の画面を開き直す
addEventListener("popstate", () => location.reload());
