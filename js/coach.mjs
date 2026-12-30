// 弱点ごとの直し方と、自分の対局の局面から作る基礎練習
import { squareName } from "./board.mjs";
import { LOSS_MIN } from "./config.mjs";
import { exchangeGain, legalMoves, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { NAMES } from "./teach.mjs";
import { pseudo } from "./tutor.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

// 玉を左へ動かして、金をとなりに置くまで。相手は8筋の歩をのばす
const CASTLE_MOVES = "7g7f 8c8d 5i6h 8d8e 8h7g 5a4b 6h7h 4b3b 6i6h".split(" ");
const after = (n, text, marks) => ({ moves: CASTLE_MOVES.slice(0, n), text, marks });

// 自分で動かす練習で間違えたとき、駒と行き先のどちらを思いちがいしたかを言う
export function castleSlip(pos, want, got) {
  const piece = (usi) => NAMES[pos.board.at(Square.newByUSI(usi.slice(0, 2))).type];
  if (got.slice(0, 2) === want.slice(0, 2)) return `${piece(want)}であっています。行き先がちがいます。`;
  if (piece(want) === "歩" && piece(got) === "歩") return `動かすのは、${want[0]}筋の歩です。`;
  return piece(got) === piece(want) ? `動かすのは、もう1つの${piece(want)}です。` : `動かすのは${piece(want)}です。今のは${piece(got)}を動かしました。`;
}

// kind はドリルで先に出す悪手の種類
export const CONCEPTS = {
  target: { kind: "material", quiz: "target", name: "ねらわれている駒に気づいていない",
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
  take: { kind: "material", quiz: "take", name: "得して取れる駒を見つけていない",
    why: "取っても損をしない相手の駒があるのに、別の手を指しています。取った駒は持ち駒として使えるので、とても大きな得です。",
    steps: ["相手が指したら、守られていない相手の駒をさがす。", "自分の駒が、そこへ行けるか見る。", "行けたら、取り返されても損しないかを見て、よければ取る。"] },
  king: { kind: "mated", quiz: "king", name: "自分の玉の危険に気づいていない",
    why: "相手があと少しで玉を詰ませられるのに、別の手を指しています。玉を取られると、駒をいくら持っていても負けです。",
    steps: ["相手の駒が玉の近くに来たら、相手が王手できる手をさがす。", "王手されたとき、玉が逃げられるマスを数える。", "少なければ、玉を先に逃がすか、近くの相手の駒を取る。"] },
  mate: { kind: "missedMate", quiz: "mate", name: "相手の玉を詰ませる形が見えていない",
    why: "勝てる手順があるのに、別の手を指しています。詰みは、王手をしたときに玉の逃げるマスがない形です。",
    steps: ["相手の玉が逃げられるマスを数える。", "少なければ、王手できる手を、持ち駒もふくめて全部さがす。", "逃げるマスがなくなる王手を選ぶ。1手詰と3手詰の詰将棋も、この練習になります。"] },
  castle: { kind: "mated", name: "玉を守る前に、戦いを始めている",
    why: "40手まで、玉が最初のマスのままでした。まん中にいる玉は、左右から攻められやすく、逃げにくくなります。",
    steps: ["最初の20手くらいのうちに、玉を飛車と反対の左へ、2マスか3マス動かす。", "金か銀を、玉のとなりに置く。", "それから攻める。"],
    demo: { label: "玉を安全な所へ動かす手順を見る", title: "玉を安全な所へ", moves: CASTLE_MOVES, asks: [ // 自分の手ごとの指示
      "まず、角の道が開くように、7筋の歩を1マス進めてください。",
      "相手は、8筋の歩を進めました。\n玉を、ななめ左へ1マス動かしてください。",
      "相手の歩が、8筋をのびてきました。\n角を、ななめ右へ1マス上げて、8六を守ってください。",
      "相手は、玉を動かしはじめました。\n玉を、もう1マス左へ動かしてください。",
      "玉の右下にいる金を、まっすぐ1マス上げて、玉のとなりに置いてください。",
    ], steps: [
      after(0, "始めの盤です。赤いマスがあなたの玉です。\nこれを、飛車と反対の左へ動かします。相手も、1手ずつ指します。", { "5i": "missed" }),
      after(1, "まず、角が上がれるように、7筋の歩を進めます。"),
      after(3, "相手は、8筋の歩を進めました。\n玉を、ななめ左へ1マス動かします。"),
      after(5, "相手の歩が、8筋をのびてきました。\n角を7七に上げて、次に歩が来る8六を、歩と角の2枚で守ります。"),
      after(7, "相手は、玉を動かしはじめました。\n玉を、もう1マス左へ動かします。"),
      after(9, "金を、玉のとなりに上げます。\n玉は左へ2マス動き、まわりに金と銀と角がいます。ここまでできてから、攻めます。\n青いマスが玉、緑のマスが金です。", { "7h": "asked", "6h": "hit" }),
    ] } },
};

const FROM_PLY = 8; // 始まったばかりの局面は出さない
const ANSWERS_MAX = 6;
const REACH_MAX = 8;
const name = (pos, s) => `${squareName(s)}の${NAMES[pos.board.at(Square.newByUSI(s)).type]}`;
// 手番の側の駒のうち、square を取りに来られるもの
const comers = (pos, square) => pos.listAttackers(Square.newByUSI(square))
  .filter((s) => pos.board.at(s).color === pos.color).map((s) => name(pos, s.usi)).join("と");

function kingMoves(pos) {
  const king = pos.board.listSquaresByColor(pos.color).find((s) => pos.board.at(s).type === "king").usi;
  return { king, to: legalMoves(pos).filter((m) => m.startsWith(king)).map((m) => m.slice(2, 4)) };
}

// 玉を to に置いて、相手に手番を渡した局面。行けないマスでも、来られる駒を聞くために作る
function kingAt(pos, king, to) {
  const next = passed(pos), from = Square.newByUSI(king), piece = next.board.at(from);
  next.board.remove(from);
  next.board.set(Square.newByUSI(to), piece);
  return next;
}
const kingQuiz = (pos, ask, why) => {
  const { king, to } = kingMoves(pos);
  return { ask, pos, from: king, king: true, answers: to, why, view: (s) => kingAt(pos, king, s) };
};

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
  const moveTo = (s) => bad.get(s) ?? legal.find((m) => m.startsWith(from + s));
  return { ask: `${name(pos, from)}が行くと損するマスは？`, pos, from, answers: [...bad.keys()],
    view: (s) => after(moveTo(s)), taken: (s) => pos.createMoveByUSI(moveTo(s)).capturedPieceType,
    why: (s) => `${squareName(s)}は、相手の${comers(after(bad.get(s)), s)}に取られます。` };
}

// 手番の側の駒のうち、次に取られると損するものを答えさせる
export function targetQuiz(pos) {
  const foe = passed(pos);
  return { ask: "取られると損する自分の駒は？", pos, owner: pos.color, view: () => foe, answers: takeable(foe),
    also: takeable(foe, 1).filter((s) => exchangeGain(foe, s) < LOSS_MIN),
    why: (s) => `${name(foe, s)}は、相手の${comers(foe, s)}に取られます。` };
}

const QUIZZES = {
  target: targetQuiz,
  take(pos) {
    return { ask: "取ると得する相手の駒は？", pos, owner: passed(pos).color, view: () => pos, answers: takeable(pos),
      also: takeable(pos, 1).filter((s) => exchangeGain(pos, s) < LOSS_MIN), why: (s) => `${name(pos, s)}は、${comers(pos, s)}で取れます。` };
  },
  land: landQuiz,
  king(pos) {
    return kingQuiz(pos, "自分の玉が動けるマスは？", (s) => `${squareName(s)}は、相手の駒が来られないので動けます。`);
  },
  mate(pos) {
    return kingQuiz(passed(pos), "相手の玉が逃げられるマスは？", (s) => `${squareName(s)}は、あなたの駒が来られないので逃げられます。`);
  },
};

// 駒の動きだけの問題。type の駒が動けるマスを全部答えさせる
const reachQuiz = (type) => (pos, random) => {
  const options = pos.board.listNonEmptySquares().filter((s) => pos.board.at(s).type === type).flatMap(({ usi: from }) => {
    const { color } = pos.board.at(Square.newByUSI(from));
    const answers = Square.all.filter((s) => pos.board.at(s)?.color !== color && pseudo(pos, s.usi, color).includes(from)).map((s) => s.usi);
    return answers.length > 0 && answers.length <= REACH_MAX ? [{ from, color, answers }] : [];
  });
  if (options.length === 0) return null;
  const { from, color, answers } = options[Math.floor(random() * options.length)];
  return { ask: `${color === "black" ? "自分" : "相手"}の${name(pos, from)}が動けるマスは？`, pos, from, reach: true, answers,
    why: (s) => `${squareName(s)}へ行けます。` };
};

// 弱点 id の問題を、対局の局面から count 問まで作る。answers はさわるべきマス全部、also はさわってもよいマス
export const makeQuiz = (id, games, count, random = Math.random) => collect(QUIZZES[CONCEPTS[id].quiz], games, count, random, ANSWERS_MAX);
export const makeReach = (type, games, count, random = Math.random) => collect(type === "king" ? null : reachQuiz(type), games, count, random, REACH_MAX);

function collect(make, games, count, random, max) {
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
    if (quiz && quiz.answers.length > 0 && quiz.answers.length <= max) result.push({ moves, ...quiz });
  }
  return result;
}
