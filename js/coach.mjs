// 弱点ごとの直し方と、自分の対局の局面から作る基礎練習
import { squareName } from "./board.mjs";
import { LOSS_MIN } from "./config.mjs";
import { exchangeGain, legalMoves, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

// kind はドリルで先に出す悪手の種類。scene は、試された場面を数えられるものだけに付ける
export const CONCEPTS = {
  target: { kind: "material", quiz: "target", name: "ねらわれている駒に気づいていない", scene: "取られそうな駒があった場面",
    why: "相手が次に取れる駒を、そのままにして別の手を指しています。交代で1手ずつ指すので、放っておくと次に取られます。",
    steps: ["相手が指したら、自分の手を考える前に、相手が動かした駒を見る。", "その駒が次に行けるマスに、自分の駒がないか見る。", "あれば、逃げる、守る駒を足す、相手の駒を取る、のどれかを先に考える。"] },
  land: { kind: "material", quiz: "land", name: "動かす先が安全か見ていない",
    why: "動かした先に相手の駒が来られると、動かした駒を取られます。駒は、行けるマスと、行って安全なマスが違います。",
    steps: ["動かす先を決めたら、「指す」を押す前に手を止める。", "そのマスに来られる相手の駒をさがす。", "あれば、取られたあとに自分も取り返せるかを見る。取り返せなければ、別の手にする。"] },
  trade: { kind: "material", quiz: "land", name: "高い駒を、安い駒と交換している",
    why: "駒には高い安いがあります。目安は、歩1、香3、桂4、銀5、金6、角8、飛車10です。高い駒で安い駒を取り、取り返されると損をします。",
    steps: ["駒を取る前に、取ったマスへ来られる相手の駒をさがす。", "あれば、自分が取る駒と、取られる駒の点をくらべる。", "取られるほうが高ければ、取らずに別の手にする。"] },
  guard: { kind: "material", quiz: "target", name: "動かした駒の役目を忘れている",
    why: "駒は、今のマスで別の駒を守っていたり、相手の駒の通り道をふさいでいたりします。動かすと、うしろの駒が取られることがあります。",
    steps: ["動かす前に、その駒が守っている自分の駒を見る。", "動かしたあとの盤を見るつもりで、相手の飛車、角、香の通り道が開かないか見る。", "取られる駒ができるなら、別の駒を動かす。"] },
  take: { kind: "material", quiz: "take", name: "得して取れる駒を見つけていない", scene: "得して取れる駒があった場面",
    why: "取っても損をしない相手の駒があるのに、別の手を指しています。取った駒は持ち駒として使えるので、とても大きな得です。",
    steps: ["相手が指したら、守られていない相手の駒をさがす。", "自分の駒が、そこへ行けるか見る。", "行けたら、取り返されても損しないかを見て、よければ取る。"] },
  king: { kind: "mated", quiz: "king", name: "自分の玉の危険に気づいていない",
    why: "相手があと少しで玉を詰ませられるのに、別の手を指しています。玉を取られると、駒をいくら持っていても負けです。",
    steps: ["相手の駒が玉の近くに来たら、相手が王手できる手をさがす。", "王手されたとき、玉が逃げられるマスを数える。", "少なければ、玉を先に逃がすか、近くの相手の駒を取る。"] },
  mate: { kind: "missedMate", quiz: "mate", name: "相手の玉を詰ませる形が見えていない", scene: "3手以内で詰ませられた場面",
    why: "勝てる手順があるのに、別の手を指しています。詰みは、王手をしたときに玉の逃げるマスがない形です。",
    steps: ["相手の玉が逃げられるマスを数える。", "少なければ、王手できる手を、持ち駒もふくめて全部さがす。", "逃げるマスがなくなる王手を選ぶ。1手詰と3手詰の詰将棋も、この練習になります。"] },
  castle: { kind: "mated", name: "玉を守る前に、戦いを始めている",
    why: "40手まで、玉が最初のマスのままでした。まん中にいる玉は、左右から攻められやすく、逃げにくくなります。",
    steps: ["最初の20手くらいのうちに、玉を飛車と反対の左へ、2マスか3マス動かす。", "金か銀を、玉のとなりに置く。", "それから攻める。"] },
};

const FROM_PLY = 8; // 始まったばかりの局面は出さない
const ANSWERS_MAX = 6;
const name = (pos, s) => `${squareName(s)}の${NAMES[pos.board.at(Square.newByUSI(s)).type]}`;
// 手番の側の駒のうち、square を取りに来られるもの
const comers = (pos, square) => pos.listAttackers(Square.newByUSI(square))
  .filter((s) => pos.board.at(s).color === pos.color).map((s) => name(pos, s.usi)).join("と");

function kingMoves(pos) {
  const king = pos.board.listSquaresByColor(pos.color).find((s) => pos.board.at(s).type === "king").usi;
  return { king, to: legalMoves(pos).filter((m) => m.startsWith(king)).map((m) => m.slice(2, 4)) };
}

// 駒を1つ選び、行くと取られて損するマスを答えさせる
export function landQuiz(pos, random) {
  const after = (usi) => { const next = pos.clone(); next.doMove(pos.createMoveByUSI(usi)); return next; };
  const legal = legalMoves(pos);
  const options = pos.board.listSquaresByColor(pos.color)
    .filter((s) => pos.board.at(s).type !== "king" && pieceValue(pos.board.at(s).type) >= LOSS_MIN).flatMap(({ usi: from }) => {
      const to = new Map(legal.filter((m) => m.startsWith(from)).map((m) => [m.slice(2, 4), m])); // 成るしかないマスもある
      const bad = [...to].filter(([s, m]) => {
        const taken = pos.createMoveByUSI(m).capturedPieceType;
        return exchangeGain(after(m), s) > (taken ? pieceValue(taken) : 0);
      });
      return bad.length > 0 && (bad.length < to.size || to.size === 1) ? [{ from, bad: new Map(bad) }] : [];
    });
  if (options.length === 0) return null;
  const { from, bad } = options[Math.floor(random() * options.length)];
  return { ask: `${name(pos, from)}が行くと損するマスは？`, from, answers: [...bad.keys()],
    why: (s) => `${squareName(s)}は、相手の${comers(after(bad.get(s)), s)}に取られます。` };
}

const QUIZZES = {
  target(pos) {
    const foe = passed(pos);
    return { ask: "取られると損する自分の駒は？", answers: takeable(foe),
      why: (s) => `${name(foe, s)}は、相手の${comers(foe, s)}に取られます。` };
  },
  take(pos) {
    return { ask: "取ると得する相手の駒は？", answers: takeable(pos), why: (s) => `${name(pos, s)}は、${comers(pos, s)}で取れます。` };
  },
  land: landQuiz,
  king(pos) {
    const { king, to } = kingMoves(pos);
    return { ask: "自分の玉が動けるマスは？", from: king, answers: to, why: (s) => `${squareName(s)}は、相手の駒が来られないので動けます。` };
  },
  mate(pos) {
    const { king, to } = kingMoves(passed(pos));
    return { ask: "相手の玉が逃げられるマスは？", from: king, answers: to, why: (s) => `${squareName(s)}は、あなたの駒が来られないので逃げられます。` };
  },
};

// 弱点 id の問題を、対局の局面から count 問まで作る。answers はさわるべきマス全部
export function makeQuiz(id, games, count, random = Math.random) {
  const make = QUIZZES[CONCEPTS[id].quiz];
  if (!make) return [];
  const spots = games.flatMap((g) => g.moves.map((_, ply) => ({ g, ply }))).filter(({ ply }) => ply >= FROM_PLY && ply % 2 === 0)
    .map((spot) => ({ spot, order: random() })).sort((a, b) => a.order - b.order);
  const result = [], used = new Set();
  for (const { spot: { g, ply } } of spots) {
    if (result.length === count) break;
    const moves = g.moves.slice(0, ply), pos = positionFrom(moves);
    if (pos.checked || used.has(pos.getSFEN(1))) continue;
    used.add(pos.getSFEN(1));
    const quiz = make(pos, random);
    if (quiz && quiz.answers.length > 0 && quiz.answers.length <= ANSWERS_MAX) result.push({ moves, ...quiz });
  }
  return result;
}
