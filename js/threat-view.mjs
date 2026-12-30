// 詰めろに気づく練習の画面。見分けて、詰めろなら受ける。記録には残さない。ui は app.mjs の部品
import { kingUsi } from "./escape.mjs";
import { mateIn1 } from "./rules.mjs";
import { describe } from "./teach.mjs";
import { makeThreats, savers, foresee } from "./threat.mjs";

export function createThreat(ui) {
  const { btn, home, table } = ui;

  function begin() {
    const list = makeThreats(ui.state().games), startedAt = new Date().toISOString();
    let right = 0;

    function pose(index) {
      const { pos, own } = list[index], t = table("quiz", home), seen = foresee(pos), danger = seen.mated;
      const king = { [kingUsi(pos)]: "missed" };
      let missed = 0;
      t.side.textContent = `${index + 1} / ${list.length}`;
      const next = btn(index < list.length - 1 ? "次の盤へ" : "おわり", () => (index < list.length - 1 ? pose(index + 1)
        : ui.quizDone({ startedAt, topic: "threat", count: list.length, right }, home, [btn("もう一度", begin)], { kept: false })), "main");
      const view = (at, more = {}) => t.show({ pos: at, canMove: false, assist: { attacks: false, threatened: false }, ...more });
      const done = () => { if (missed === 0) right++; };

      function ask() {
        t.say("次に、玉は詰まされる？", own ? "あなたの対局の盤です" : "あなたの番です");
        t.talk("赤いマスが、あなたの玉です。\nあなたが1回休んだとします。相手の次の1手で、玉は詰みますか？ 相手が持ち駒を打つ手も見ます。");
        view(pos, { marks: king });
        t.buttons(btn("詰まされる", () => judge(true)), btn("まだ大丈夫", () => judge(false)));
      }
      function judge(picked) {
        if (picked !== danger) missed++;
        t.say(danger ? "次に詰まされます" : "まだ大丈夫です", picked === danger ? "合っています" : "ここを見ます");
        t.talk(seen.text);
        view(seen.pos, { lastMove: seen.usi ?? undefined, arrow: true, marks: king });
        if (danger) return t.buttons(btn("受ける手を考える", defend, "main"));
        done();
        t.buttons(next);
      }
      function defend() {
        t.say("詰まされないように、受けてください", "1手だけ指します");
        t.talk("玉を逃げ道のあるほうへ動かす。ねらっている駒を取る。\n来られるマスを、自分の駒で守る。\nこの3つを、順にさがします。");
        view(pos, { canMove: true, marks: king });
        t.ask(answer, missed > 0 && btn("答えを見る", () => reveal(savers(pos)[0], "受けの1つです")));
      }
      function answer(usi) {
        const after = pos.clone();
        after.doMove(after.createMoveByUSI(usi));
        const mate = mateIn1(after);
        if (!mate) { done(); return reveal(usi, "受けられました"); }
        missed++;
        const end = after.clone();
        end.doMove(end.createMoveByUSI(mate));
        t.say("まだ、詰まされます", "相手の次の手です");
        t.talk(`${describe(pos, usi)}\nでも、${describe(after, mate, false)}\n玉は、どこへも逃げられません。`);
        view(end, { lastMove: mate, arrow: true, marks: { [kingUsi(end)]: "missed" } });
        t.buttons(btn("もう一度考える", defend, "main"));
      }
      function reveal(usi, title) {
        const after = pos.clone();
        after.doMove(after.createMoveByUSI(usi));
        t.say(title, "相手の次の1手では、もう詰みません");
        t.talk(`${describe(pos, usi)}\nこの練習では、次の1手で詰まないかだけを見ています。\n駒の損や、その先の詰みまでは調べていません。`);
        view(after, { lastMove: usi });
        t.buttons(next);
      }
      ask();
    }
    pose(0);
  }
  return { begin };
}
