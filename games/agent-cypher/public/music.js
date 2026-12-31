// 曲。素材は使わず、短い譜面をその場で合成して繰り返す。鳴らすのは、会場に映す画面か、1人で遊ぶ画面だけ。
// 実況と効果音が主役なので、小さく鳴らし、声の間はさらに下げる。
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// 1小節 = 16刻み。数字は音の高さ（MIDI）、0 は休み
const SONGS = {
  battle: { bpm: 138, kick: "x..x..x.x..x..x.", snare: "....x.......x..x", hat: "x.xxx.xxx.xxx.xx", bass: [[33, 0, 33, 33, 0, 33, 0, 36, 33, 0, 33, 33, 0, 38, 36, 0], [29, 0, 29, 29, 0, 29, 0, 33, 31, 0, 31, 31, 0, 35, 34, 0]], lead: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [57, 0, 0, 0, 0, 0, 60, 0, 0, 0, 59, 0, 0, 0, 55, 0]], order: [0, 0, 1, 0, 0, 0, 1, 1], volume: 0.15 },
  lobby: { bpm: 98, kick: "x.....x...x.....", snare: "....x.......x...", hat: "..x...x...x...x.", bass: [[33, 0, 0, 33, 0, 0, 40, 0, 0, 0, 36, 0, 38, 0, 0, 0], [29, 0, 0, 29, 0, 0, 36, 0, 0, 0, 31, 0, 35, 0, 0, 0]], lead: [[0, 0, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 60, 0, 0, 0], [0, 0, 0, 0, 65, 0, 0, 0, 0, 0, 0, 0, 62, 0, 59, 0]], order: [0, 0, 1, 1], volume: 0.1 },
};
const AHEAD = 0.25, EVERY = 90; // 何秒先まで予約するかと、予約を見直す間隔（ミリ秒）

export function createMusic() {
  let ctx = null, out = null, noise = null, song = null, step = 0, next = 0, timer = null, level = 0, talking = false, thick = 1;
  const volume = () => (song && (song !== "battle" || thick) ? SONGS[song].volume * level * (talking ? 0.35 : 1) : 0);
  const settle = (time = 0.25) => out?.gain.setTargetAtTime(volume(), ctx.currentTime, time);
  function hit(at, len, peak, make) { const g = ctx.createGain(); g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len); g.connect(out); const s = make(g); s.start(at); s.stop(at + len); }
  const osc = (type, from, to, at, len, peak, cut) => hit(at, len, peak, (g) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, at); if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + len); if (cut) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(cut, at); f.frequency.exponentialRampToValueAtTime(cut / 4, at + len); o.connect(f).connect(g); } else o.connect(g); return o; });
  const hiss = (hzFrom, at, len, peak) => hit(at, len, peak, (g) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noise; f.type = "highpass"; f.frequency.value = hzFrom; s.connect(f).connect(g); return s; });
  function put(s, n, at) {
    const k = n % 16, bar = s.order[Math.floor(n / 16) % s.order.length], len = 15 / s.bpm;
    const full = song !== "battle" || thick > 1; // 戦いの曲は、円が縮み始めるまで太鼓と低音だけ
    if (s.kick[k] === "x") osc("sine", 130, 42, at, 0.2, 1);
    if (song === "battle" && thick > 2) { osc("square", hz(69 + [0, 3, 7, 10][k % 4]), hz(69 + [0, 3, 7, 10][k % 4]), at, len * 0.9, 0.09, 2600); if (k % 4 === 2) osc("sine", 120, 45, at, 0.14, 0.7); } // 残り2機
    if (full && s.snare[k] === "x") { hiss(1500, at, 0.13, 0.4); osc("triangle", 210, 120, at, 0.1, 0.35); }
    if (s.hat[k] === "x") hiss(7500, at, 0.04, k % 4 ? 0.1 : 0.18);
    if (s.bass[bar][k]) osc("sawtooth", hz(s.bass[bar][k]), hz(s.bass[bar][k]), at, len * 1.7, 0.6, 900);
    if (full && s.lead[bar][k]) osc("square", hz(s.lead[bar][k]), hz(s.lead[bar][k]), at, len * 5, 0.14, 1800);
  }
  function tick() {
    if (!song || ctx.state !== "running") return;
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05; // 裏に回っていた間の分は、飛ばす
    while (next < ctx.currentTime + AHEAD) { put(SONGS[song], step++, next); next += 15 / SONGS[song].bpm; }
  }
  addEventListener("arena-voice", (e) => { talking = !!e.detail?.speaking; settle(0.08); });
  const start = () => { ctx.resume().catch(() => {}); timer ??= setInterval(tick, EVERY); }, stop = () => { clearInterval(timer); timer = null; };
  // 別のタブへ移った時・ページを離れた時は止め、戻ったら、その時の場面の曲から始める
  const away = () => { if (!ctx) return; if (document.hidden) { stop(); ctx.suspend().catch(() => {}); } else if (level && song) start(); };
  document.addEventListener("visibilitychange", away); addEventListener("pagehide", stop);
  return {
    // 戦いの曲の厚さ。0 で消える
    layer(n) { thick = n; settle(n ? 0.25 : 0.12); },
    // name は曲の名前か null、loud は 0〜1。画面が押された後に呼ぶと鳴り始める
    // 音を出せない端末では、曲だけを諦める。ゲームの画面は止めない
    set(name, loud) { try { this.change(name, loud); } catch (e) { console.warn(e); } },
    change(name, loud) {
      level = loud; if (name !== song) { song = name; step = 0; }
      if (!ctx) { const AC = window.AudioContext ?? window.webkitAudioContext; if (!song || !level || !AC || !navigator.userActivation?.hasBeenActive) return; ctx = new AC(); out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination); noise = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      if (level && song && !document.hidden) start(); else stop();
      settle();
    },
  };
}
