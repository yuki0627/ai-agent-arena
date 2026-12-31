// 題字の太い書体（Dela Gothic One）は、字ごとに分かれたファイルで届く。使う時に取り寄せると、その字だけ別の書体で出るので、使う字を先に全部そろえる。
import { RIVALS } from "./shared/rivals.js";
import { DROP } from "./shared/rules.js";

// 試合の題字に出る字。hud.js と room.js の big() に渡す文を足したら、ここにも足す（test/letters.test.js が見つける）
export const LETTERS = ["0123456789:開始！決着勝利敗北引き分け青橙軍の相打ち続けて人まとめ狙い撃命中番がを倒した倒れる逆転最後一騎残り秒にらみ合逃げろぴったり早遅外れた…ピンセット救助復帰机に何を落とす？落下もう度作戦答え合わせ目", ...RIVALS.map((r) => r.name), ...Object.values(DROP.things).map((d) => d.name)].join("");

// 字がそろうまで待つ。取れない時も、limit ミリ秒で先へ進む（別の書体のまま遊べる）
export const inked = (text, limit = 2500, fonts = document.fonts) => Promise.race([Promise.resolve(fonts?.load('400 1em "Dela Gothic One"', text)).catch(() => {}), new Promise((go) => setTimeout(go, limit))]);
