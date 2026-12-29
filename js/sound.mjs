// 駒を盤に置く音。ファイルを使わず、その場で作る
let audio = null;

// iPhone は、さわったときにしか音を使えるようにできない。電話などで止まっても、次にさわれば戻る。自動テストには画面がない
globalThis.addEventListener?.("click", () => {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state !== "running") audio.resume().catch(() => {});
}, true);

export function clack() {
  if (audio?.state !== "running") return;
  const length = audio.sampleRate * 0.07, buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / audio.sampleRate;
    data[i] = 0.5 * (Math.random() * 2 - 1) * Math.exp(-t * 400) + 0.5 * Math.sin(2 * Math.PI * 950 * t) * Math.exp(-t * 90);
  }
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.start();
}
