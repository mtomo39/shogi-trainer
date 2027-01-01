// 成功の続き。棒銀が成功した盤から詰ますまで、自分の番のたびに、上から順に見て、最初に当てはまったことをする
import { DROP_MIN, FOLLOW_MOVES, FOLLOW_WINNING, LOSS_MIN, LOSS_PLIES, MATE_MAX } from "./config.mjs";
import { COURSES, FOLLOW_LAST } from "./course.mjs";
import { mateIn1, mateNext, materialLoss, positionFrom, takeable } from "./rules.mjs";
import { matesWithin, toCp } from "./score.mjs";
import { DEFEND, tell, threats } from "./tactic.mjs";
import { NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const BIG = ["rook", "bishop"];
const kingOf = (pos, color) => pos.board.listSquaresByColor(color).find((s) => pos.board.at(s).type === "king");
const foeKing = (pos) => kingOf(pos, "white");
const around = (pos, k = foeKing(pos)) => { return Square.all.filter((s) => Math.max(Math.abs(s.file - k.file), Math.abs(s.rank - k.rank)) <= 1); };

// 相手の玉とそのまわりのマスへ行ける、by の側の駒のマス。玉は数えない
export const reach = (pos, by = "black") => [...new Set(around(pos, kingOf(pos, by === "black" ? "white" : "black")).flatMap((s) => pos.listAttackers(s))
  .filter((s) => pos.board.at(s).color === by && pos.board.at(s).type !== "king").map((s) => s.usi))];
const after = (pos, usi) => { const next = pos.clone(); next.doMove(pos.createMoveByUSI(usi)); return next; };
const gained = (pos, usi) => reach(after(pos, usi)).length - reach(pos).length;

// usi が、その見る所に合う手か。詰ますと、駒を守るは、盤だけでは決められない
export function fits(pos, goal, usi) {
  if (goal === "guard") return mateIn1(after(pos, usi)) === null;
  if (goal === "take") return takeable(pos).includes(usi.slice(2, 4));
  if (goal === "promote") return usi.endsWith("+") && BIG.includes(pos.createMoveByUSI(usi).pieceType);
  return goal === "near" && gained(pos, usi) > 0;
}

// この番にすることと、そのための手。lines は今の局面（先手番）の候補で、良い順
export function guideFollow(moves, lines) {
  const pos = positionFrom(moves), [best] = lines, move = best.pv[0];
  if (matesWithin(best.score, MATE_MAX)) return { goal: "mate", move };
  if (mateNext(pos)) return { goal: "guard", move: lines.map((l) => l.pv[0]).find((m) => fits(pos, "guard", m)) ?? move };
  if (threats(pos).length > 0) return { goal: "defend", move };
  const fine = lines.filter((l) => (toCp(best.score) - toCp(l.score) < DROP_MIN || toCp(l.score) >= FOLLOW_WINNING)
    && materialLoss(moves, l.pv, 1 + LOSS_PLIES) < LOSS_MIN).map((l) => l.pv[0]);
  for (const goal of ["take", "promote"]) {
    const found = fine.find((m) => fits(pos, goal, m));
    if (found) return { goal, move: found };
  }
  const [near] = fine.map((m) => [gained(pos, m), m]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]);
  return near ? { goal: "near", move: near[1] } : { goal: "other", move };
}

const KING = "見る所2：自分の玉は、危ない？";
// 画面で言うこと。ask は見る所、name はすること。move がなければ、手がわかることは言わない
export function tellFollow(pos, goal, move) {
  const taken = move && pos.createMoveByUSI(move).capturedPieceType, big = move && NAMES[pos.createMoveByUSI(move).pieceType];
  const now = reach(pos).length;
  if (goal === "defend") return { ask: pos.checked ? KING : "見る所3：取られそうな駒は？", ...tell({ goals: { defend: DEFEND } }, pos, "defend", move) };
  return {
    mate: { ask: "見る所1：詰ませられる？", name: "詰ます", squares: [foeKing(pos).usi], why: `あと${MATE_MAX}手以内で、詰ませられます。\n玉が、どこへ逃げても取られる形にします。` },
    guard: { ask: KING, name: "自分の玉を守る", squares: goal === "guard" ? [mateNext(pos).slice(2, 4)] : [], why: "何もしないと、次に赤いマスへ来られて、玉が詰みます。\nこれが「詰めろ」です。先に、玉を守ります。" },
    take: { ask: "見る所4：得して取れる駒は？", name: "駒を取る", squares: takeable(pos), why: `${taken ? `相手の${NAMES[taken]}を、得して取れます。` : "緑のマスに、得して取れる駒があります。"}\n取った駒は、あとで好きな所に打てます。` },
    promote: { ask: "見る所5：飛車か角は、裏返せる？", name: "駒を裏返す", squares: [], why: `${big ?? "飛車か角"}を、裏返せます。\n裏返すと、行けるマスが増えて、強くなります。` },
    near: { ask: "見る所6：玉へ向かう駒を、増やせる？", name: "玉のまわりを攻める", squares: around(pos).map((s) => s.usi),
      why: `相手の玉のまわりへ行ける、あなたの駒は${now}枚です。\n${move ? `この手で、${now + gained(pos, move)}枚に増えます。` : "それを増やす手を、さがしましょう。"}` },
    other: { ask: "見る所に、当てはまるものなし", name: "次にそなえる", squares: [], why: `今すぐできる攻めは、ありません。\n${move ? "駒を損しないで、次にそなえる手を指します。" : "駒を損しない手の中から、指したあと相手が何をできるかを考えて選びます。"}` },
  }[goal];
}

// 迷ったときに見る順番
export const ORDER = "1 詰ませられる？　2 自分の玉は危ない？\n3 取られそうな駒は？　4 得して取れる？\n5 裏返せる？　6 玉へ向かう駒を増やせる？";

// 段階の始めに言うこと。番号は段階
const EACH = {
  1: ["棒銀が成功した盤です。\nここから、相手の玉を詰ますまで指します。\nどこへ逃げても取られる形が「詰み」で、勝ちです。",
    "自分の番が来るたびに、上から順に見ます。\n1 詰ませられる？\n2 自分の玉は、危ない？\n3 取られそうな駒は？",
    "4 得して取れる駒は？\n5 飛車か角は、裏返せる？\n6 玉へ向かう駒を、増やせる？\n最初に当てはまったことを、します。"],
  2: ["今度は、見る所だけを言います。\nどの駒を、どこへ動かすかは、自分で考えます。"],
  3: [`今度は、何も言いません。相手も、少し強くなります。\n${ORDER}`],
};

// 戦法の名前だけを入れ替えた、段階の始めの説明
export const opening = (stage, base = "bogin") => EACH[stage].map((text) => text.replace("棒銀", COURSES[base]));
export const OPENING = EACH;

// 自分の回に成功したものがないときの、始まりの盤
const MIGI_STARTS = [
  "4g4f 8c8d 2h4h 7c7d 4f4e 6c6d 4e4d 1c1d 4d4c+ 5c5d 4c5c 7d7e 4h4c+ 9c9d",
  "4g4f 8c8d 2h4h 4a3b 6i7h 8d8e 7g7f 7c7d 3i3h 9c9d 3h4g 7a6b 4g5f 1c1d 4f4e 5c5d 4e4d 8e8f 4d4c+ 3b4c 4h4c+ P*4b 4c5d 5a4a",
];
export const STARTS = [
  "2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 3c3d 2d2c+ 8d8e",
  "2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b 2e2d 2c2d 2f1e 5a4b 1e2d 8e8f 8g8f P*8e 2d2c+ 3b2c P*2d 2c2d 2h2d P*2c 2d2c+ 8e8f",
  "2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b 2e2d 2c2d 2f1e 5a4b 1e2d 8e8f 8g8f P*8e P*2c 8e8f P*8d 6b5c 2c2b+ 3b2b",
];
export const startsOf = (base) => (base === "migi" ? MIGI_STARTS : STARTS);
// その戦法の練習で、飛車が入ったか駒を得した回の盤から始める。3筋へ変えた回は互角なので、使わない
export function pickStart(practices, random = Math.random, base = "bogin") {
  const own = practices.filter((p) => (p.tactic ?? "bogin") === base && ["dragon", "gain"].includes(p.result)).map((p) => p.moves);
  const list = own.length > 0 ? own : startsOf(base).map((t) => t.split(" "));
  return [...list[Math.floor(random() * list.length)]];
}

// 1回の終わりに言うこと。before と after は、その回の前と後の段階
export function verdict(result, before, after, base = "bogin") {
  const news = before > FOLLOW_LAST ? "もう合格しているので、段階は変わりません。" : after > FOLLOW_LAST ? "助けなしで勝ちきりました。合格です！"
    : after > before ? `段階${after}に進みました。` : "もう1回、同じ段階をやりましょう。";
  const [title, text] = {
    mate: ["勝ちました！", `相手の玉は、どこへ逃げても取られます。\n${COURSES[base]}の成功を、勝ちにつなげられました。`],
    limit: ["ここで区切ります", `${FOLLOW_MOVES}手まで指したので、終わりにします。`],
    lose: ["ここで終わりです", "あなたの玉は、どこへ逃げても取られます。これを「詰み」といいます。"],
    draw: ["ここで終わりです", "同じ形が4回出ました。"],
  }[result];
  return { title, text: `${text}\n${news}` };
}
