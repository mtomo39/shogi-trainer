// 起動の入口。エンジンに必要な設定が付いてから、アプリの部品を読み込む。
// 先に読み込むと、初めて開いたときの読み直しと重なって、読み込みが止まったままになることがある
import { ensureIsolated } from "./isolate.mjs";

const el = (tag, props) => Object.assign(document.createElement(tag), props);
const app = document.querySelector("#app");

const giveUp = () => app.replaceChildren(el("h1", { textContent: "この端末では動かせません" }),
  el("p", { textContent: "エンジンに必要な機能が使えません。" }), el("a", { href: "check.html", textContent: "くわしく調べる" }));

if (ensureIsolated(giveUp)) import("./app.mjs");
else {
  const p = el("p", { textContent: "準備中…" });
  p.setAttribute("role", "status");
  app.replaceChildren(p);
}
