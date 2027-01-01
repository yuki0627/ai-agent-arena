// 読み上げの共通部品。どのゲームの画面からも `import { createVoice } from "/voice.js"` で使う。
// サーバーが作った声（ElevenLabs）を鳴らし、作れない時・遅い時は、その文だけブラウザの声で読む。
// 文の中身を決めるのはサーバー。画面は { id, voice, text } を受け取り、id で音声を取りに行く。
// local: true の文（人が書いた文）は取りに行かず、いつもブラウザの声で読む。
export const WAIT_MS = 2500; // サーバーの声を待つ長さ。過ぎたらブラウザの声にする
const REST_MS = 60000; // キーがない・上限に届いた時に、次に取りに行くまで
const REST_CODES = ["off", "resting", "room_limit", "daily_limit"];
const PITCH = { blue: 1.25, red: 0.75 };

/* ---------- ブラウザの声（Web Speech API） ---------- */
const synth = () => (typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : null);
// 読み終わるか、失敗するか、終わるはずの時刻を過ぎるまで待つ（終わりの通知が来ないブラウザがある）
function browserSay({ voice, text }, volume, onstop, onstart) {
  return new Promise((done) => {
    const s = synth(); if (!s) return done();
    const finish = () => { clearTimeout(timer); done(); };
    const halt = () => { try { s.cancel(); } catch { /* 止めるものがない */ } finish(); };
    const timer = setTimeout(halt, 1500 + [...text].length * 300);
    onstop(halt);
    try {
      const u = new window.SpeechSynthesisUtterance(text);
      Object.assign(u, { lang: "ja-JP", rate: 1.15, pitch: PITCH[voice] ?? 1, volume, onstart, onend: finish, onerror: finish });
      s.speak(u);
    } catch { finish(); }
  });
}

// 音声の前後の無音を除いた範囲（秒）。作った音声は、終わりに0.2〜0.3秒の無音が付くことが多く、続けて読むと間のびする
function sounding(buffer) {
  const all = { from: 0, length: buffer.duration }, x = buffer.getChannelData?.(0), rate = buffer.sampleRate;
  if (!x || !rate) return all;
  const loud = (v) => v > 0.01 || v < -0.01, pad = 0.05;
  let a = 0, b = x.length - 1;
  while (a < b && !loud(x[a])) a++;
  while (b > a && !loud(x[b])) b--;
  if (a >= b) return all;
  const from = Math.max(0, a / rate - pad);
  return { from, length: Math.min(buffer.duration, b / rate + pad) - from };
}

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 覚えられないだけ */ } };

// get(line, signal): その文の音声を取りに行く fetch。部屋の鍵の付け方はゲームが決める
// audience: 観戦画面なら true。会場で同じ文があちこちから鳴らないよう、最初から鳴らすのは観戦画面だけにする
// hello: 入れた時に読む文（なくてもよい）
// onoff: 読み上げが切られた時に呼ぶ（なくてもよい）
// onidle: 頼まれた文を全部読み終えた時に呼ぶ（なくてもよい）
// 読んでいる間かどうかは、window の "arena-voice" イベント（detail.speaking）でも知らせる。効果音（/sfx.js）が、声の間だけ音量を下げる
// 返り値: el = ボタンと音量、play(lines, { cut, more, onstart }) = 新しい場面の文を順番に読む、hush() = 止める、on() = 入れてあるか、open() = 音が出る状態か
export function createVoice({ get, audience = false, hello = null, onoff = null, onidle = null }) {
  const key = `arena-voice-${audience ? "audience" : "player"}`, saved = read(key);
  let on = typeof saved.on === "boolean" ? saved.on : audience, volume = saved.volume >= 0 && saved.volume <= 1 ? saved.volume : 0.8;
  let audio = null, gain = null, touched = false, restUntil = 0, queue = [], current = null, busy = false, stop = null;

  /* ---------- 音の出口。ブラウザは、画面が一度押されるまで音を出させない ---------- */
  const Context = window.AudioContext ?? window.webkitAudioContext;
  const open = () => (audio ? audio.state === "running" : touched);
  function wake() {
    touched = true;
    if (!on) return Promise.resolve();
    if (!audio && Context) try { audio = new Context(); gain = audio.createGain(); gain.gain.value = volume; gain.connect(audio.destination); audio.onstatechange = draw; } catch { audio = null; }
    return Promise.resolve(audio && audio.state !== "running" ? audio.resume() : null).catch(() => {}).then(draw);
  }
  // pointerdown では始めない。ボタンの文字が変わって画面がずれ、押したかったボタンから外れることがある
  for (const type of ["click", "keydown"]) addEventListener(type, () => { if (on && !open()) wake(); });
  addEventListener("pagehide", () => hush());

  /* ---------- 操作 ---------- */
  const button = document.createElement("button"), slider = document.createElement("input"), el = document.createElement("div");
  el.className = "voice"; button.type = "button"; button.className = "btn small plain";
  for (const [k, v] of Object.entries({ type: "range", min: "0", max: "100", "aria-label": "読み上げの音量" })) slider.setAttribute(k, v);
  slider.value = String(Math.round(volume * 100));
  function draw() {
    button.textContent = !on ? "🔇 読み上げ OFF" : open() ? "🔊 読み上げ ON" : "🔊 画面を押すと声が出ます";
    button.setAttribute("aria-pressed", String(on)); slider.hidden = !on;
  }
  const save = () => write(key, { on, volume });
  // 「画面を押すと声が出ます」の時に押されたら、切るのではなく鳴るようにする。
  // キーで押すと、keydown が click より先に届いて音の出口が開くので、押す前に閉じていたことを覚えておく
  let wasShut = false;
  button.addEventListener("keydown", () => { wasShut = !open(); });
  button.addEventListener("click", async () => {
    const off = on && open() && !wasShut; wasShut = false;
    on = !off; save();
    if (off) { hush(); draw(); return onoff?.(); }
    await wake(); draw();
    if (hello) play([hello]);
  });
  slider.addEventListener("input", () => { volume = Math.min(1, Math.max(0, Number(slider.value) / 100)); if (gain) gain.gain.value = volume; save(); });
  el.append(button, slider);

  /* ---------- 順番に読む ---------- */
  // 音声を取りに行く。届いた音声の読み取り（decodeAudioData）が終わらない時も、WAIT_MS か、捨てられた時に待つのをやめる
  function load(job) {
    if (job.line.local || !audio || Date.now() < restUntil) return Promise.resolve(null);
    const timer = setTimeout(() => job.ctl.abort(), WAIT_MS);
    const given = new Promise((done) => job.ctl.signal.addEventListener("abort", () => done(null)));
    const got = (async () => {
      const res = await get(job.line, job.ctl.signal);
      if (!res.ok) {
        const code = (await res.json().catch(() => null))?.error?.code;
        if (REST_CODES.includes(code)) restUntil = Date.now() + REST_MS;
        return null;
      }
      return await audio.decodeAudioData(await res.arrayBuffer());
    })().catch(() => null);
    return Promise.race([got, given]).finally(() => clearTimeout(timer));
  }
  function ring(buffer, begin) {
    return new Promise((done) => {
      const { from, length } = sounding(buffer), source = audio.createBufferSource(), finish = () => { clearTimeout(timer); done(); };
      stop = () => { try { source.stop(); } catch { /* もう止まっている */ } finish(); };
      const timer = setTimeout(stop, length * 1000 + 1000);
      source.buffer = buffer; source.connect(gain); source.onended = finish;
      source.start(0, from, length); begin();
    });
  }
  // 取りに行くのは、読む順番が来た文と、その次の文だけ。試合が速くて読まれずに捨てる文に、文字数を使わないため
  const fetchOnce = (job) => { if (job) job.sound ??= load(job); return job?.sound; };
  let told = false;
  const tell = (speaking) => { if (speaking === told) return; told = speaking; try { window.dispatchEvent(new window.CustomEvent("arena-voice", { detail: { speaking } })); } catch { /* 効果音の音量が下がらないだけ */ } };
  async function run() {
    busy = true;
    while (queue.length) {
      const job = current = queue.shift(), sound = fetchOnce(job); fetchOnce(queue[0]);
      tell(job.from - Date.now() <= 800); // 長く待つ間は、BGM と効果音の大きさを戻しておく
      const buffer = await sound;
      if (!job.dead && job.from > Date.now()) await new Promise((done) => { const timer = setTimeout(done, job.from - Date.now()); stop = () => { clearTimeout(timer); done(); }; }).then(() => { stop = null; });
      if (job.dead) continue;
      job.started = true; tell(true);
      const begin = () => { if (!job.dead) try { job.onstart?.(job.line); } catch (e) { console.error(e); } }; // 画面側の失敗で、声を止めない
      try { await (buffer && open() ? ring(buffer, begin) : browserSay(job.line, volume, (f) => { stop = f; }, begin)); } catch { /* 声が出ないだけ */ }
      stop = null;
    }
    current = null; busy = false; tell(false);
    try { onidle?.(); } catch (e) { console.error(e); }
  }
  function drop(jobs) { for (const job of jobs) if (job && !job.started) { job.dead = true; job.ctl.abort(); } }
  // 新しい場面の文。前の場面で読み残した文は捨てるので、遅れは「いまの1文」より長くならない。
  // 順番が来て音声を待っている文は捨てない。捨てると、試合が速い時に取り消しが続いて、ずっと無音になる
  // cut: いまの文も止めて、すぐに始める（割り込みの場面だけに使う）
  // onstart(line): その文の声が実際に出始めた時に呼ぶ。画面の演出を声に合わせるために使う。捨てられた文や、鳴らせなかった文では呼ばないので、待つ側は上限を決めておく
  // 文に after（ミリ秒）を付けると、前の文が早く終わっても、play を呼んでからその長さがたつまで読まない。画面が答えを見せる前に、声が言わないようにするため
  // 声を出せない時は false を返す
  // more: まだ読んでいない文を捨てずに、その後ろへ足す（同じ場面の続きが、後から届いた時）
  function play(lines, { cut = false, more = false, onstart = null } = {}) {
    if (!on || !open()) return false;
    if (cut) hush(); else if (!more) drop(queue);
    queue = (more ? queue : []).concat(lines.map((line) => ({ line, onstart, from: Date.now() + (line.after ?? 0), ctl: new AbortController(), dead: false, started: false })));
    if (!busy) run();
    return true;
  }
  function hush() { drop([...queue, current]); queue = []; stop?.(); }

  draw();
  return { el, play, hush, on: () => on, open };
}
