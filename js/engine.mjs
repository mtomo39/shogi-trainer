const OPTIONS = ["USI_Hash value 16", "Threads value 1", "USI_OwnBook value false", "EnteringKingRule value NoEnteringKing"];
const DEFAULT_MS = 5000; // movetime の指定がない探索を待つ長さ

export function parseInfo(line) {
  const score = /^info .*?score (cp|mate) ([+-]?)(\d+)/.exec(line);
  const pv = / pv (.+)$/.exec(line);
  if (!score || !pv) return null;
  const n = Number(score[3]);
  const minus = score[2] === "-";
  return {
    multipv: Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1),
    // 詰まされた局面は「mate -0」。数にすると符号が消えるので文字で見る
    score: score[1] === "mate" ? { mate: n, win: !minus } : { cp: minus && n ? -n : n },
    pv: pv[1].trim().split(/\s+/),
    bound: /(lower|upper)bound/.test(line),
  };
}

const deadline = (promise, ms) => {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("エンジンが応答しません")), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

export class Engine {
  #factory; #graceMs; #running = null; #queue = Promise.resolve();

  constructor(factory, { graceMs = 10000 } = {}) {
    this.#factory = factory;
    this.#graceMs = graceMs;
  }

  // moves は平手の初期局面からの手。lines は良い順
  search(moves, options) {
    const result = this.#queue.then(async () => {
      try {
        return await this.#searchOnce(moves, options);
      } catch {
        this.dispose(); // 裏に回って止まったときなど。1回だけ起動し直す
        try {
          return await this.#searchOnce(moves, options);
        } catch (e) {
          this.dispose();
          throw e;
        }
      }
    });
    this.#queue = result.catch(() => {});
    return result;
  }

  dispose() {
    this.#running?.instance.terminate();
    this.#running = null;
  }

  async #searchOnce(moves, { nodes, movetime, multipv = 1 }) {
    const running = this.#running ?? await this.#start();
    const exact = new Map(), rough = new Map();
    running.onInfo = (line) => {
      const info = parseInfo(line);
      if (info) (info.bound ? rough : exact).set(info.multipv, { score: info.score, pv: info.pv });
    };
    const { instance } = running;
    instance.postMessage(`setoption name MultiPV value ${multipv}`);
    instance.postMessage(`position startpos${moves.length ? ` moves ${moves.join(" ")}` : ""}`);
    const go = movetime ? `go movetime ${movetime}` : `go nodes ${nodes}`;
    const reply = await deadline(running.ask(go, "bestmove"), (movetime ?? DEFAULT_MS) + this.#graceMs);
    const lines = [...(exact.size ? exact : rough)].sort((a, b) => a[0] - b[0]).map(([, line]) => line);
    if (lines.length === 0) throw new Error("エンジンが評価を返しませんでした");
    return { best: reply.split(" ")[1], lines };
  }

  async #start() {
    const instance = await deadline(this.#factory(), this.#graceMs);
    const running = { instance, onInfo: () => {} };
    let waiting = null;
    instance.addMessageListener((line) => {
      if (line.startsWith("info")) running.onInfo(line);
      else if (waiting && line.startsWith(waiting.key)) { waiting.resolve(line); waiting = null; }
    });
    running.ask = (command, key) => new Promise((resolve) => {
      waiting = { key, resolve };
      instance.postMessage(command);
    });
    this.#running = running; // 起動の途中で止まっても dispose で片付くように先に入れる
    await deadline(running.ask("usi", "usiok"), this.#graceMs);
    for (const option of OPTIONS) instance.postMessage(`setoption name ${option}`);
    await deadline(running.ask("isready", "readyok"), this.#graceMs);
    return running;
  }
}

let script = null;
export async function browserFactory() {
  script ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = "engine/yaneuraou.k-p.js";
    el.onload = resolve;
    el.onerror = () => { script = null; el.remove(); reject(new Error("エンジンを読み込めませんでした")); };
    document.head.append(el);
  });
  await script;
  return window.YaneuraOu_K_P();
}
