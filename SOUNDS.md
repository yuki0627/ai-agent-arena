# 音源の出どころ

このリポジトリの効果音と BGM は、すべて [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)（作者が権利を手放した音源）から作っています。表記の義務はありませんが、作者に感謝して、ここに残します。

## BGM（`site/bgm/`）

大きさを -23 LUFS 前後にそろえ、繰り返しのつなぎ目のために、前後へ0.25秒ずつ続きの音を足しています。

| 曲 | 元の名前 | 作者 | 配布ページ |
|---|---|---|---|
| トランス | Trance Battle | MintoDog | <https://opengameart.org/content/trance-battle> |
| ロック | Battle Theme | Theodore Kerr（Wolfgang_） | <https://opengameart.org/content/battle-theme-0> |
| ファイト | Fast Fight / Battle Music (Looped) | Ville Nousiainen（繰り返し用の編集は XCVG） | <https://opengameart.org/content/fast-fight-battle-music-looped> |
| 8ビット | 8-Bit Battle Loop | Theodore Kerr（Wolfgang_） | <https://opengameart.org/content/8-bit-battle-loop> |

「ロック」は、終わりの余韻を頭に重ねて、繰り返せるようにしました。

## 効果音（`games/<id>/public/sfx/`）

| パック | 作者 | 配布ページ |
|---|---|---|
| Casino Audio | Kenney | <https://kenney.nl/assets/casino-audio> |
| Impact Sounds | Kenney | <https://kenney.nl/assets/impact-sounds> |
| Interface Sounds | Kenney | <https://kenney.nl/assets/interface-sounds> |
| Sci-Fi Sounds | Kenney | <https://kenney.nl/assets/sci-fi-sounds> |

どの音をどう重ねたかは、`games/<id>/sfx.json` の `mix` か `source` にあります。机上作戦の音は、`games/kijo/tools/make-sounds.mjs` で、計算で作った合成音も重ねています。

## 作り直す

パックを `<フォルダ>/sfx/casino-audio/Audio/*.ogg` のように、曲を `<フォルダ>/bgm/` に置いて、次を動かします（ffmpeg が要ります）。

```bash
node scripts/make-sound.js --from <フォルダ>
```
