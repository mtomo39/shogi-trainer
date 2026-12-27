// 記録の共有の画面と、送受信を始めるきっかけ。ui は app.mjs の部品
import { SYNC_URL } from "./config.mjs";
import { addMissing, exchange, newLink, openLink, saveLink, stamp } from "./sync.mjs";

const CODE = /^[A-Za-z0-9-]{16,}$/; // iPhone が作るパスワードにはハイフンが入る

export function createShare({ h, btn, show, home, redraw, isHome, save, setNotice, store }) {
  let link = null; // 合言葉を入れていなければ null
  let trouble = null; // "code"（合言葉が違う）か "full"（端末がいっぱい）
  let busy = false, again = false;
  let el = null; // ホームに出している枠

  const keep = () => saveLink(localStorage, link);
  const waiting = () => stamp(store().state, link, Date.now()).length;

  async function post(body) {
    const res = await fetch(SYNC_URL, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${link.code}`, "content-type": "application/json" } });
    return { status: res.status, data: res.status === 200 ? await res.json() : null };
  }

  // 画面を待たせずに送受信する。動いている間に頼まれたら、終わってからもう一度行う
  async function run() {
    if (!link) return;
    if (busy) { again = true; return; }
    busy = true;
    const { rev } = store().state;
    try {
      do {
        again = false;
        const result = await exchange(store(), link, { post, now: Date.now, canMerge: isHome, persist: keep });
        trouble = ["code", "full"].includes(result) ? result : null;
      } while (again);
    } catch (e) {
      if (e.code !== "stale") throw e;
      save(() => { throw e; }); // 「別のタブで更新されました」を出す
      return;
    } finally {
      busy = false;
    }
    if (link.skipped > 0) {
      setNotice(`読めない記録が${link.skipped}件あり、飛ばしました。`);
      link.skipped = 0;
      try { keep(); } catch { /* 次にまた知らせるだけ */ }
    }
    if (!isHome()) return;
    if (store().state.rev !== rev) redraw();
    else if (el?.isConnected) el.replaceWith(card());
  }

  function card() {
    const n = link ? waiting() : 0;
    const enter = () => btn("合言葉を入れる", ask, "main");
    const [text, button] = !link ? ["合言葉を入れると、iPhoneとiPadで同じ記録を使えます。", btn("合言葉を入れる", ask)]
      : trouble === "code" ? ["合言葉がちがいます。入れ直してください。記録は消えていません。", enter()]
      : trouble === "full" ? ["端末がいっぱいで、受け取れません。"]
      : n > 0 ? [`まだ送っていない記録が${n}件あります。つながったときに送ります。`, btn("今送る", run)]
      : ["全部送りました。"];
    el = h("div", { className: "card" }, h("b", {}, "記録の共有"), h("p", { role: "status" }, text), button ?? null);
    return el;
  }

  function ask() {
    const input = h("input", { type: "password", autocomplete: "current-password", name: "password", ariaLabel: "合言葉" });
    const wrong = h("p", { className: "warn", role: "alert" });
    const connect = (e) => {
      e.preventDefault();
      const code = input.value.trim();
      if (!CODE.test(code)) { wrong.textContent = "合言葉は英数字16文字以上です。"; return; }
      if (!save()) return; // つまずきに付けた ID を残してから送る
      link = link ? { ...link, code } : newLink(code);
      trouble = null;
      try { keep(); } catch { trouble = "full"; }
      home();
    };
    show("link", h("h1", {}, "合言葉を入れる"), h("p", {}, "今まで使っていた端末から、先に入れてください。"),
      h("p", {}, "一度入れれば、この端末では次から入れなくてかまいません。"),
      h("form", { onsubmit: connect }, input, h("button", { className: "main" }, "つなぐ")), wrong, btn("やめる", home));
  }

  addEventListener("online", run);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") return run();
    if (!link || busy) return;
    try { waiting(); keep(); } catch { /* 次に開いたときに付け直す */ }
  });

  return {
    card, run,
    open() { link = openLink(localStorage, store().recovered); },
    linked: () => link !== null,
    settled: () => link !== null && !trouble && waiting() === 0,
    // 足りない件だけを足した、新しい記録を作る
    merged(next) {
      const state = { ...store().state };
      addMissing(state, link, next, Date.now());
      return state;
    },
  };
}
