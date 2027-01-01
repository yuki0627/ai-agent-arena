// 観客のスマホの画面（/crowd/<ゲーム>/<部屋>）。中身は /crowd.js の crowdPhone。
import { crowdPhone } from "/crowd.js";

const [, game, room] = location.pathname.match(/^\/crowd\/([a-z0-9-]+)\/([\w-]{22})$/) ?? [], root = document.getElementById("crowd");
// URL の # の後ろは読まない。端末の番号として使うと、出場者が好きな番号で入り、除外（ask の except）を通り抜けてしまう。
// 出場者の鍵（admit）は、ゲームの手元の画面に埋め込んだ crowdPhone にだけ渡す
if (room) crowdPhone({ root, game, room });
else root.textContent = "URLが途中で切れています。会場のQRコードを、もう一度読み取ってください。";
