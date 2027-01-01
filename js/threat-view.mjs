// 詰めろに気づく練習の画面。見分けて、相手の最初の王手をさがし、受ける。ui は app.mjs の部品
import { REPLY_NODES } from "./config.mjs";
import { kingUsi } from "./escape.mjs";
import { whyBad } from "./reply.mjs";
import { createRound } from "./round.mjs";
import { mateIn3, passed, positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";
import { foresee, makeThreats, nearest } from "./threat.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

// 相手の番の盤で、詰みにつながる王手が来るマスを1つさわらせる。done には、自分で見つけたかを渡す
export function askNext(t, btn, { pos, lastMove, line, text }, done) {
  const king = { [kingUsi({ board: pos.board, color: "black" })]: "missed" }, answer = line[0].slice(2, 4);
  const view = (more) => t.show({ pos, canMove: false, assist: NO_ASSIST, lastMove, ...more });
  t.say("相手なら、どこへ指す？", "マスを1つさわってください");
  t.talk(`${text}\n相手の番になったつもりで、王手をさがします。相手の駒が次に来るマスはどこですか？`);
  view({ marks: king, onTap: judge });
  t.buttons(btn("わからない", () => judge(null)));
  function judge(square) {
    const seen = square !== null && (square === answer || mateIn3(pos, square) !== null);
    const at = seen ? square : answer;
    t.say(seen ? "見つけました" : "ここです", "緑のマスです");
    t.talk(seen ? "そのとおりです。相手の手を、自分で見つけられました。\nこの1手を、自分が指す前にさがします。"
      : `${describe(pos, line[0], false)}\n${line[0][1] === "*" ? "相手の持ち駒は、空いているマスのほとんどに打てます。盤の駒だけでなく、持ち駒も見ます。" : "この駒が、ここまで来られました。相手の駒の動けるマスを、1つずつたどります。"}`);
    view({ marks: { ...king, ...(line[0][1] !== "*" && !seen ? { [line[0].slice(0, 2)]: "asked" } : {}), [at]: "hit" } });
    t.buttons(btn("この先を見る", () => done(seen), "main"));
  }
}

// 詰めろを受ける手を1手指させ、エンジンで確かめる。clean は、ここまで間違えていないか。
// done からは、最後に出すボタンを受け取る。onMiss には、詰まされる受けを渡す。save がなければ、答えもエンジンで調べる
export function askDefence(ui, t, { moves, save }, clean, done, onMiss) {
  const { btn, engine, playSteps } = ui, pos = positionFrom(moves);
  const view = (at, more = {}) => t.show({ pos: at, canMove: false, assist: NO_ASSIST, ...more });
  const search = async (at) => (await engine.search(at, { nodes: REPLY_NODES })).lines[0];
  const wait = () => { t.say("調べています", "少し待ってください"); t.buttons(); };

  function defend() {
    t.say("詰まされないように、受けてください", "1手だけ指します");
    t.talk("玉を逃げ道のあるほうへ動かす。ねらっている駒を取る。\n来られるマスを、自分の駒で守る。\nこの3つを、順にさがします。");
    view(pos, { canMove: true, marks: { [kingUsi(pos)]: "missed" } });
    t.ask(answer, !clean && btn("答えを見る", reveal));
  }
  async function answer(usi) {
    wait();
    view(positionFrom([...moves, usi]), { lastMove: usi });
    let found;
    try { found = await search([...moves, usi]); } catch { if (ui.isCurrent(t.id)) t.engineFailed(() => answer(usi)); return; }
    if (!ui.isCurrent(t.id)) return;
    const { score, pv } = found;
    if (!("mate" in score && score.win)) return end(usi, "受けられました");
    clean = false;
    onMiss(usi);
    playSteps(t, moves, { title: `まだ、${score.mate}手で詰まされます`, steps: [{ moves: [...moves, usi], text: `${describe(pos, usi)}\nでも、相手の攻めは止まっていません。` }, ...whyBad(moves, usi, { kind: "mated", line: pv.slice(0, score.mate) })] }, null,
      [btn("もう一度考える", defend, "main")]);
  }
  async function reveal() {
    if (save) return end(save, "受けの1つです");
    wait();
    let found;
    try { found = await search(moves); } catch { if (ui.isCurrent(t.id)) t.engineFailed(reveal); return; }
    if (ui.isCurrent(t.id)) end(found.pv[0], "受けの1つです");
  }
  function end(usi, title) {
    t.say(title, "すぐの詰みは、見つかりません");
    t.talk(`${describe(pos, usi)}\nエンジンで調べて、この手のあとに詰みは見つかりませんでした。\n駒の損までは調べていません。`);
    view(positionFrom([...moves, usi]), { lastMove: usi });
    t.buttons(...done());
  }
  defend();
}

export function createThreat(ui) {
  const { btn, home, table } = ui;

  function begin() {
    const list = makeThreats(ui.state().games), round = createRound("threat", ui.keepQuiz);

    function pose(index) {
      const { moves, line, save, own } = list[index], pos = positionFrom(moves), t = table("quiz", home);
      const king = { [kingUsi(pos)]: "missed" };
      let clean = true;
      const miss = (detail) => { clean = false; round.miss(detail); };
      round.pose({ moves });
      t.side.textContent = `${index + 1} / ${list.length}`;
      const next = btn(index < list.length - 1 ? "次の盤へ" : "おわり", () => (index < list.length - 1 ? pose(index + 1)
        : ui.quizDone(round.result(), home, [btn("もう一度", begin)])), "main");
      const view = (at, more = {}) => t.show({ pos: at, canMove: false, assist: NO_ASSIST, ...more });

      function ask() {
        t.say("放っておくと、詰まされる？", own ? "あなたの対局の盤です" : "あなたの番です");
        t.talk("あなたが1回休んだとします。\n相手は、王手を続けて、3手以内で玉を詰ませられますか？\n相手の持ち駒も見ます。");
        view(pos, { marks: king, lastMove: moves.at(-1) });
        t.buttons(btn("詰まされる", () => judge(true)), btn("まだ大丈夫", () => judge(false)));
      }
      function judge(picked) {
        if (picked !== (line !== null)) miss({ step: "judge", picked });
        if (line) return askNext(t, btn, { pos: passed(pos), line, text: picked ? "合っています。詰めろです。" : "いいえ、詰まされます。詰めろです。" }, (seen) => { if (!seen) miss({ step: "see" }); look(0); });
        const seen = nearest(pos);
        t.say("まだ大丈夫です", picked ? "ここを見ます" : "合っています");
        t.talk(seen.text);
        view(seen.pos, { lastMove: seen.usi ?? undefined, arrow: true, marks: king });
        round.solved();
        t.buttons(next);
      }
      function look(i) {
        const steps = foresee(pos, line), { pos: at, usi, text } = steps[i];
        t.say("相手が続けて指すと", `${i + 1} / ${steps.length}手目`);
        t.talk(text);
        view(at, { lastMove: usi, arrow: true });
        t.buttons(i < steps.length - 1 ? btn("次へ", () => look(i + 1), "main") : btn("受ける手を考える", () => askDefence(ui, t, { moves, save }, clean, () => { round.solved(); return [next]; }, (usi) => miss({ step: "defend", usi })), "main"));
      }
      ask();
    }
    pose(0);
  }
  return { begin };
}
