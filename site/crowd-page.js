// 観客のスマホの画面（/crowd/<ゲーム>/<部屋>）。中身は /crowd.js の crowdPhone。
import { crowdPhone } from "/crowd.js";

const [, game, room] = location.pathname.match(/^\/crowd\/([a-z0-9-]+)\/([\w-]{22})$/) ?? [], root = document.getElementById("crowd");
// # の後ろは、出場者がゲームから受け取った鍵。ふつうの観客にはない
if (room) crowdPhone({ root, game, room, key: location.hash.slice(1) || null });
else root.textContent = "URLが途中で切れています。会場のQRコードを、もう一度読み取ってください。";
