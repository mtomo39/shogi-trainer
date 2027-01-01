// 悪かった手を、自分で試しながら学ぶ画面。相手の手だけをアプリが指し、あなたの手は、いつも盤で選ぶ。ui は app.mjs の部品
import { reviewMove } from "./analyze.mjs";
import { ANALYSIS_MS } from "./config.mjs";
import { purpose, sideText } from "./hint.mjs";
import { legalMoves, positionFrom } from "./rules.mjs";
import { flip } from "./score.mjs";
import { moveMarks } from "./tactic-view.mjs";
import { describe, explain } from "./teach.mjs";
import { askText, outcome, resultText, resultTitle } from "./whatif.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

// moves は悪かった手の直前まで、drop はその手。ending は終わりのボタンを作る関数で、見つけた手を渡す。note は、見つけたあとに添える文。log は、ためしたことを記録に残す関数。
// retry があれば、指し直しと正誤はそちらに任せる（ドリル）。title は最初の画面の見出し
export function createWhatIf(ui) {
  const { btn, engine, isCurrent, playSteps } = ui;

  return function whatIf(t, moves, drop, ending, { note = "", log = () => {}, retry = null, title = "あなたの手です" } = {}) {
    const best = drop.best[0];
    let tries = []; // 今の悪い手について、試した結果
    const view = (at, more = {}) => t.show({ pos: positionFrom(at), canMove: false, assist: NO_ASSIST, lastMove: at.at(-1), ...more });
    const why = (from) => btn("理由を\n見る", () => playSteps(t, moves, explain(moves, from), null, [btn("前の盤から\n指し直す", () => redo(), "main")]));

    async function think(at, work, next) {
      view(at);
      t.say("調べています", "少し待ってください");
      t.talk("相手の手を調べています。");
      t.buttons();
      let found;
      try { found = await work(); } catch { if (isCurrent(t.id)) t.engineFailed(() => think(at, work, next)); return; }
      if (isCurrent(t.id)) next(found);
    }

    // 悪かった手と、それへの相手の手を見せ、そのあとを指してもらう
    function flow(from) {
      const [reply] = from.line, played = [from.move, reply];
      if (!reply || from.kind === "missedMate") return first(from);
      t.say(title, `${moves.length + 1}手目`);
      view([...moves, from.move], { arrow: true });
      t.talk(`${describe(positionFrom(moves), from.move)}\n相手がどう来るか、考えてから「次へ」を押してください。`);
      t.buttons(btn("次へ", () => (outcome(moves, played, 0) ? finish(from, played, outcome(moves, played, 0)) : ask(from, played, 0)), "main"));
    }
    function first(from) {
      const text = from.kind === "missedMate" ? "ここで、相手の玉を詰ませる手がありました。" : "ここでは、もっと良い手がありました。";
      redo(`${describe(positionFrom(moves), from.move)}\n${text}\n1手もどしました。さがしてみましょう。`);
    }
    function ask(from, played, turns) {
      t.say("もしこうなったら？", `${tries.length + 1}通り目`);
      t.talk(askText(moves, played, turns));
      view([...moves, ...played], { canMove: true, arrow: true });
      t.ask((usi) => answer(from, [...played, usi], turns + 1), why(from), btn("前の盤から\n指し直す", () => redo()));
    }
    function answer(from, played, turns) {
      const at = [...moves, ...played], over = outcome(moves, played, turns);
      if (over) return finish(from, played, over);
      return think(at, async () => (await engine.search(at, { movetime: ANALYSIS_MS })).lines[0], ({ score, pv: [usi] }) => {
        const next = legalMoves(positionFrom(at)).includes(usi) ? [...played, usi] : played;
        const end = next === played ? { kind: "safe" } : outcome(moves, next, turns);
        if (end) finish(from, next, end, sideText(flip(score)));
        else ask(from, next, turns);
      });
    }
    function finish(from, played, result, side) {
      tries = [...tries.filter((r) => r.first !== played[2]), { ...result, first: played[2] }]; // 同じ手は1通りに数える
      log({ t: "try", ply: moves.length, moves: played, kind: result.kind });
      view([...moves, ...played], { arrow: true });
      const [last] = played.slice(-1), foe = played.length % 2 === 0;
      t.say(resultTitle(result), `${tries.length}通り目`);
      t.talk(`${foe ? `${describe(positionFrom([...moves, ...played.slice(0, -1)]), last)}\n` : ""}${resultText(moves, played, tries, side)}`);
      const again = btn("ちがう手を\nためす", () => ask(from, played.slice(0, 2), 0), tries.length < 2 && ["mated", "loss"].includes(result.kind) && played.length > 2 ? "main" : "");
      const back = btn("前の盤から\n指し直す", () => redo(), again.className === "main" ? "" : "main");
      t.buttons(...(played.length > 2 ? [again] : [why(from)]), back);
    }

    // 悪かった手の前の盤。かわりの手を、自分でさがす
    function redo(text = "悪かった手の、前の盤です。\nここで、どう指せばよかったでしょう？\n盤で指してみてください。") {
      if (retry) return retry();
      t.say("どう指せばよかった？", `${moves.length + 1}手目`);
      t.talk(text);
      view(moves, { canMove: true });
      t.ask(judge, best && btn("答えを\n見る", () => show(best, "こう指せました")), ...ending().slice(-1).map((b) => { b.className = ""; return b; }));
    }
    function judge(usi) {
      if (usi === best) return show(usi, "良い手です");
      if (usi === drop.move) return redo("それは、さっきと同じ手です。\nほかの手を、さがしてみましょう。");
      const at = [...moves, usi];
      if (legalMoves(positionFrom(at)).length === 0) return show(usi, "詰ませました");
      return think(at, () => reviewMove(at, engine), (found) => {
        log({ t: "again", ply: moves.length, move: usi, bad: found.bad });
        if (!found.bad) return show(usi, "良い手です");
        tries = [];
        return flow({ ...found, best: drop.best });
      });
    }
    function show(usi, title) {
      const pos = positionFrom(moves);
      t.say(title, `${moves.length + 1}手目`);
      t.talk(`${describe(pos, usi, false)}\n${purpose(pos, usi)}${usi === best || !best ? "" : "\nこの手でも、大きな損はしません。"}${note && `\n${note}`}`);
      view(moves, { marks: moveMarks(usi) });
      t.buttons(...ending(usi));
    }
    flow(drop);
  };
}
