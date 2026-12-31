// 取られそうな駒の助け方を選ぶ練習。逃げる・取る・間に置く・味方で守る手から、損をしない手を選ぶ
import { DROP_MIN, SAVE_LINES, SAVE_SURE } from "./config.mjs";
import { legalMoves, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const at = (pos, usi) => pos.board.at(Square.newByUSI(usi));
const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };

// 手番の側が1回休むと取られて損をする駒のうち、いちばん強いもの
export const target = (pos) => (pos.checked ? null
  : takeable(passed(pos)).sort((a, b) => pieceValue(at(pos, b).type) - pieceValue(at(pos, a).type))[0] ?? null);

// usi を指したあと、square にいた駒が、取られて損をする形でなくなる
export const rescued = (pos, usi, square) => !takeable(after(pos, usi)).includes(usi.slice(0, 2) === square ? usi.slice(2, 4) : square);

// 駒の助け方の名前。王手をするだけの手や、駒にかかわらない手は null
export function way(pos, usi, square) {
  const next = after(pos, usi), from = usi.slice(0, 2), goal = usi.slice(2, 4);
  if (next.checked || !rescued(pos, usi, square)) return null;
  const on = (p, sq, color) => p.listAttackers(Square.newByUSI(sq)).filter((s) => p.board.at(s).color === color).map((s) => s.usi);
  const foe = pos.color === "black" ? "white" : "black", before = on(pos, square, foe);
  if (before.includes(goal)) return "取る";
  if (from === square) return "逃げる";
  if (on(next, square, foe).length < before.length) return "間に置く";
  return on(next, square, pos.color).length > on(pos, square, pos.color).length ? "味方で守る" : null;
}

// lines は、良い順の SAVE_LINES 手。いちばん良い手が駒を助け、最後の手がはっきり悪い盤だけ使う（候補の外の手は、もっと悪い）
export function gradeSave(moves, lines) {
  const pos = positionFrom(moves), square = target(pos), [top] = lines;
  if (!square || !top || "mate" in top.score || Math.abs(top.score.cp) > SAVE_SURE || way(pos, top.pv[0], square) === null) return null;
  const ok = lines.filter((l) => toCp(top.score) - toCp(l.score) < DROP_MIN).map((l) => l.pv[0]);
  if (ok.length === lines.length || lines.length < Math.min(SAVE_LINES, legalMoves(pos).length)) return null;
  return { square, ok };
}

// js/save-boards.mjs の形から戻す
export const unpack = ({ moves, ok, trap, line }) => {
  const list = moves.split(" ");
  return { moves: list, square: target(positionFrom(list)), ok: ok.split(" "), trap, line: line.split(" ") };
};

// 1回分の間違いから、次に何を見ればよいかを言う。misses は { way, saves, seen }
export function verdict(misses) {
  if (misses.length === 0) return ["5つとも、1回で良い助け方を選べました。対局でも、助ける手を2つ以上くらべてから指しましょう。"];
  const count = new Map();
  for (const m of misses) {
    const name = m.saves ? m.way ?? "" : null; // "" は、駒は助かるが4つの助け方でない手
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  const [name, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  const said = [name === null ? `駒を助けない手を${n}回選びました。指す前に、ねらわれた駒がまだ取られないかを見ましょう。`
    : name === "" ? `駒は助かるけれど、もっと良い手がある所が${n}回ありました。指す前に、手を2つ以上くらべましょう。`
    : `${name}手で、まちがえたのが${n}回ありました。${name}手を思いついても、すぐ指さずに、ほかの助け方とくらべましょう。`];
  const asked = misses.filter((m) => m.seen !== null), seen = asked.filter((m) => m.seen).length;
  if (asked.length > 0) said.push(seen * 2 >= asked.length ? `相手の次の手は、${asked.length}回のうち${seen}回、自分で見つけられました。指す前に、1回さがすことが大事です。`
    : `相手の次の手は、${asked.length}回のうち${seen}回しか見つかりませんでした。動かしたあと、相手の駒がどこへ来られるかを、1つずつ見ましょう。`);
  return said;
}
