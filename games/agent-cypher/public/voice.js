// 実況の読み上げ。声を鳴らすのは、3つのゲーム共通の部品（/voice.js、ElevenLabs の声）。
// 音声を作れない時・遅い時は、その文だけブラウザの声になる。最初から鳴らすのは観戦画面（audience）だけ。
import { createVoice as shared } from "/voice.js";
import { BASE } from "./base.js";

export const createVoice = ({ room, token, audience = false }) => shared({
  audience, hello: { id: "hello", voice: "host", text: "実況を始めます。", local: true },
  get: (line, signal) => fetch(`${BASE}/api/rooms/${room}/voice/${line.id}`, { signal, headers: { authorization: `Bearer ${token}` } }),
});
