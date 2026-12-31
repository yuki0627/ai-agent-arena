// 画面のコードは "/sound.js" のように、公開後の URL で共通部品を読み込む。Node のテストでは、それを site/ のファイルに読み替える。
// このファイルを import した後に、画面のコードを `await import("../public/room.js")` で読み込む（普通の import だと、読み替えが間に合わない）。
import { registerHooks } from "node:module";

registerHooks({ resolve: (spec, ctx, next) => next(["/voice.js", "/sfx.js", "/bgm.js", "/sound.js", "/tricks.js", "/qr.js", "/crowd.js", "/pass.js"].includes(spec) ? new URL(`../site${spec}`, import.meta.url).href : spec, ctx) });
