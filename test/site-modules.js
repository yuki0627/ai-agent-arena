// 画面のコードは "/voice.js" のように、公開後の URL で共通部品を読み込む。Node のテストでは、それを site/ のファイルに読み替える。
// 画面のコードを import する前に、このファイルを import する。
import { registerHooks } from "node:module";

registerHooks({ resolve: (spec, ctx, next) => next(spec === "/voice.js" ? new URL("../site/voice.js", import.meta.url).href : spec, ctx) });
