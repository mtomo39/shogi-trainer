// 終盤の速さくらべの画面。先に詰むのはどちらかで、することを選び、盤で指す。ui は app.mjs の部品
import { reviewMove } from "./analyze.mjs";
import { kingUsi } from "./escape.mjs";
import { compare, makeRaces, PLANS, raceVerdict, threatens, winsBy } from "./race.mjs";
import { createRound } from "./round.mjs";
import { legalMoves, mateIn1, passed, positionFrom } from "./rules.mjs";
import { describe, explain } from "./teach.mjs";
import { askDefence, askNext } from "./threat-view.mjs";
import { nearest } from "./threat.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createRace(ui) {
  const { h, btn, engine, home, table, playSteps } = ui;

  function begin() {
    const list = makeRaces(ui.state().games), round = createRound("race", ui.keepQuiz), wrong = [];

    function over() {
      const detail = h("div", { className: "card" }, h("b", {}, "先生の見立て"), ...raceVerdict(wrong).map((s) => h("p", {}, s)));
      ui.quizDone(round.result(), home, [btn("もう一度", begin)], { detail });
    }

    function pose(index) {
      const { moves, plan, save, move: best, own } = list[index], pos = positionFrom(moves), t = table("quiz", home);
      const { win, danger } = compare(pos), kings = { [kingUsi(pos)]: "missed", [kingUsi(passed(pos))]: "asked" };
      let clean = true;
      const miss = (detail) => { clean = false; round.miss(detail); };
      round.pose({ moves });
      t.side.textContent = `${index + 1} / ${list.length}`;
      const next = index < list.length - 1 ? btn("次の盤へ", () => pose(index + 1), "main") : btn("おわり", over, "main");
      const view = (at, more = {}) => t.show({ pos: at, canMove: false, assist: NO_ASSIST, ...more });
      const finish = () => { round.solved(); return [next]; };
      const tell = (title, sub, text, button) => { t.say(title, sub); t.talk(text); t.buttons(button); };

      function ask() {
        t.say("今、することは？", own ? "あなたの対局の盤です" : "先に詰むのは、どちらの玉？");
        t.talk("青い玉が、3手以内で詰むなら「詰ます」。\n赤い玉が、放っておくと3手以内で詰まされるなら「受ける」。\nどちらもすぐ詰まないなら「攻める」。");
        view(pos, { marks: kings, lastMove: moves.at(-1) });
        t.buttons(...Object.entries(PLANS).map(([id, name]) => btn(name, () => judge(id))));
      }
      function judge(picked) {
        const hit = picked === plan;
        if (!hit) { miss({ step: "plan", plan, picked }); wrong.push({ plan, picked }); }
        const title = hit ? "合っています" : `ここは「${PLANS[plan]}」です`;
        if (plan === "mate") {
          return tell(title, "相手の玉が先に詰みます", `相手の玉は、今から${win.length}手で詰みます。\n${danger ? "あなたの玉も詰めろです。でも、先に詰ませば、あなたの勝ちです。" : "あなたの玉は、まだ大丈夫です。先に詰ませば勝ちです。"}`, btn("詰ます手を考える", mate, "main"));
        }
        if (plan === "guard") {
          const defend = () => askDefence(ui, t, { moves, save }, clean, finish, (usi) => miss({ step: "guard", usi }));
          if (!hit) return askNext(t, btn, { pos: passed(pos), line: danger, text: "相手の玉は、3手では詰みません。その間に、あなたが詰まされます。" }, defend);
          return tell(title, "あなたの玉が先に詰みます", "相手の玉は、3手では詰みません。\nあなたの玉は、放っておくと詰まされます。\nだから、今は受ける番です。", btn("受ける手を考える", defend, "main"));
        }
        if (!hit && picked === "guard") {
          const seen = nearest(pos);
          view(seen.pos, { lastMove: seen.usi ?? undefined, arrow: true });
          return tell(title, "あなたの玉には、余裕があります", seen.text, btn("攻める手を考える", attack, "main"));
        }
        tell(title, "どちらも、すぐには詰みません", "相手の玉は、3手では詰みません。\nあなたの玉も、放っておいて3手では詰まされません。\n余裕がある今のうちに、攻めを進めます。", btn("攻める手を考える", attack, "main"));
      }

      // 詰ます: 1手目と3手目を指す。相手の受けは盤から決める
      function mate() {
        t.say("相手の玉を、詰ませてください", `${win.length}手で詰みます。1手目`);
        t.talk("王手をして、相手がどう受けても、次で詰む形にします。\n青い玉の逃げ道を、先に数えましょう。");
        view(pos, { canMove: true, marks: { [kingUsi(passed(pos))]: "asked" } });
        t.ask((usi) => {
          const line = [...moves, usi], at = positionFrom(line);
          if (!winsBy(pos, usi)) {
            miss({ step: "mate", usi });
            view(at, { lastMove: usi });
            return tell("その手では、詰みません", "3手以内では詰みません", `${describe(pos, usi)}\n${at.checked ? "王手ですが、相手に助かる受けがあります。" : "王手ではないので、相手は自由に指せます。"}`, btn("もう一度考える", mate, "main"));
          }
          const replies = legalMoves(at);
          if (replies.length === 0) return won(line);
          last([...line, usi === win[0] ? win[1] : replies[0]]);
        }, !clean && btn("答えを見る", show));
      }
      function last(line) {
        const at = positionFrom(line);
        t.say("次で詰みです", "3手目");
        t.talk(`${describe(positionFrom(line.slice(0, -1)), line.at(-1))}\n玉の逃げ道を全部ふさぐ王手で、詰ませてください。`);
        view(at, { canMove: true, lastMove: line.at(-1), marks: { [kingUsi(passed(at))]: "asked" } });
        t.ask((usi) => {
          const end = positionFrom([...line, usi]);
          if (end.checked && legalMoves(end).length === 0 && !usi.startsWith("P*")) return won([...line, usi]);
          miss({ step: "mate", moves: line, usi });
          view(end, { lastMove: usi });
          tell("まだ、詰んでいません", "相手に、指せる手があります", describe(at, usi) + (end.checked ? `\nこのあと、${describe(end, legalMoves(end)[0], false)}` : "\n王手ではないので、相手は自由に指せます。"), btn("もう一度考える", () => last(line), "main"));
        }, !clean && btn("答えを見る", () => won([...line, mateIn1(at)])));
      }
      function won(line) {
        const at = positionFrom(line);
        t.say("詰みました", "あなたの勝ちです");
        t.talk(`${describe(positionFrom(line.slice(0, -1)), line.at(-1))}\n相手の玉は、どこへ逃げても取られます。\n${danger ? "あなたの玉も危ない盤でしたが、先に詰ませたので勝ちです。" : "詰みがあるときは、ほかの手より先に詰ませます。"}`);
        view(at, { lastMove: line.at(-1), marks: { [kingUsi(at)]: "asked" } });
        t.buttons(...finish());
      }
      function show() {
        const steps = explain(moves, { ply: moves.length, move: win[0], kind: "missedMate", best: win, line: [] }).steps.slice(2, -1);
        playSteps(t, moves, { title: "詰みの手順", steps }, null, finish());
      }

      // 攻める: 詰めろをかける手がいちばん。悪くない手も認め、詰めろの手を見せる
      function attack() {
        t.say("攻めを進めてください", "相手の玉を、詰めろにできますか？");
        t.talk("次に詰ませられる形を作ると、相手は受けるしかありません。\n玉へ向かう駒を増やす手か、逃げ道をふさぐ手をさがします。\n指す前に、その駒が取られないかも見ます。");
        view(pos, { canMove: true, marks: { [kingUsi(passed(pos))]: "asked" } });
        t.ask(tryAttack, !clean && btn("答えを見る", () => pressed(best, "詰めろをかける手です")));
      }
      async function tryAttack(usi) {
        if (usi === best) return pressed(usi, "いい攻めです");
        t.say("調べています", "少し待ってください");
        view(positionFrom([...moves, usi]), { lastMove: usi });
        t.buttons();
        let found;
        try { found = await reviewMove([...moves, usi], engine); } catch { if (ui.isCurrent(t.id)) t.engineFailed(() => tryAttack(usi)); return; }
        if (!ui.isCurrent(t.id)) return;
        if (found.bad) { miss({ step: "attack", usi }); return playSteps(t, moves, explain(moves, { ...found, best: [] }), null, [btn("もう一度考える", attack, "main")]); }
        if (threatens(pos, usi)) return pressed(usi, "いい攻めです");
        t.say("悪くない手です", "まだ、詰めろではありません");
        t.talk(`${describe(pos, usi)}\n損はありません。ただ、相手には、まだ余裕があります。`);
        t.buttons(btn("詰めろの手を見る", () => pressed(best, "詰めろをかける手です"), "main"));
      }
      function pressed(usi, title) {
        const at = positionFrom([...moves, usi]);
        t.say(title, "相手の玉が、詰めろになりました");
        t.talk(`${describe(pos, usi)}\n相手が受けなければ、次に${describe(passed(at), threatens(pos, usi)[0], false).replace("あなたは、", "")}\nそこから詰みます。だから、相手は受けるしかありません。`);
        view(at, { lastMove: usi });
        t.buttons(...finish());
      }
      ask();
    }
    pose(0);
  }
  return { begin };
}
