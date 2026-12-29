// 過去の対局と戦法の練習の一覧。ui は app.mjs の部品
import { LIST_MAX } from "./config.mjs";
import { gameRow, practiceRow, practiceSteps } from "./history.mjs";

export function createHistory({ h, btn, show, home, table, playSteps, state, result, analysis }) {
  let shown = {}; // 欄ごとに出している件数。見返して戻っても変えない

  const any = () => state().games.length + state().practices.length > 0;

  function section(name, items, row, onPick) {
    if (items.length === 0) return [];
    const max = shown[name] ??= LIST_MAX;
    const rows = items.slice(-max).reverse().map((item) => {
      const { title, note } = row(item), el = btn("", () => onPick(item));
      el.append(h("b", {}, title), h("small", {}, note));
      return el;
    });
    const more = () => {
      shown[name] += LIST_MAX;
      const y = scrollY;
      list();
      scrollTo(0, y);
    };
    return [h("h2", {}, name), h("div", { className: "list" }, ...rows), items.length > max ? btn("もっと見る", more) : null];
  }

  function replay(practice) {
    playSteps(table("bogin", home), [], { title: practiceRow(practice).title, steps: practiceSteps(practice) }, list, [btn("一覧へ", list, "main")]);
  }

  function list() {
    const { games, practices } = state();
    show("history", h("h1", {}, "過去の対局"),
      ...section("対局", games, gameRow, (g) => (g.drops ? result(g, 0, list) : analysis(g, list))),
      ...section("戦法の練習", practices, practiceRow, replay),
      btn("ホームへ", home));
  }

  return { any, open() { shown = {}; list(); } };
}
