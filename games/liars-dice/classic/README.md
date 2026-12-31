# ライアーズダイス（claude.ai 版）

オンライン版の元になった、1画面で遊ぶ版。自分対 AI と、AI 同士の観戦ができる。このサイトでは公開していない。

| ファイル | 役目 |
|---|---|
| `engine.js` | 進行と判定だけ。画面にも AI にも依存しない。変化は `events` で返す |
| `players.js` | Claude に渡す文、返事の読み取り、反則の扱い、練習プログラム（AI ではない）、作戦の見本4つ |
| `app.js` / `index.html` / `style.css` | 画面。出来事のたびに `document` へ `liarsdice` イベントを送る |
| `test/` | 判定と、画面の操作の通しテスト（jsdom） |
| `tools/measure.js` | 練習プログラム同士2万試合の集計 |
| `tools/arena.js` | 別々の AI エージェント2人に指させる審判 |

claude.ai のページとして開くと、ページの `sample` 機能で、開いている人の Claude の利用枠を使う（API キーなし）。手元のファイルとして開くと Claude は呼べず、練習プログラムとだけ遊べる。
