import { attackedSquares, legalMoves, threatenedPieces } from "./rules.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const NAMES = { pawn: "歩", lance: "香", knight: "桂", silver: "銀", gold: "金", bishop: "角", rook: "飛", king: "玉",
  promPawn: "と", promLance: "杏", promKnight: "圭", promSilver: "全", horse: "馬", dragon: "龍" };
const HAND_ORDER = ["rook", "bishop", "gold", "silver", "knight", "lance", "pawn"];
const DROP_LETTER = { rook: "R", bishop: "B", gold: "G", silver: "S", knight: "N", lance: "L", pawn: "P" };
const OWNER = { black: "自分", white: "相手" };

export const squareName = (usi) => usi[0] + "一二三四五六七八九"["abcdefghi".indexOf(usi[1])];

// 「7六歩」「2四角打」「2二角成」の形。pos は指す前の局面
export function moveName(pos, usi) {
  const move = pos.createMoveByUSI(usi);
  const suffix = usi[1] === "*" ? "打" : move.promote ? "成" : "";
  return squareName(move.to.usi) + NAMES[move.pieceType] + suffix;
}

function button(className, text, label) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  el.textContent = text;
  el.setAttribute("aria-label", label);
  return el;
}

// 盤と持ち駒を描き、指す手を選ばせる。手が決まると onPick(usi)、取り消しで onPick(null)
export function createBoard(root, onPick) {
  let view, legal = [], from = null, to = null, choices = [];

  function pick(usi) {
    choices = [];
    render();
    onPick(usi);
  }

  function select(origin) {
    const had = to !== null;
    from = origin === from ? null : origin;
    to = null;
    choices = [];
    render();
    if (had) onPick(null);
  }

  // origin は「7g」か、持ち駒なら「P*」
  function tapSquare(usi) {
    const options = from ? legal.filter((m) => m.startsWith(from + usi)) : [];
    if (options.length > 0) {
      to = usi;
      if (options.length === 1) return pick(options[0]);
      choices = options;
      render();
      return onPick(null);
    }
    const piece = view.pos.board.at(Square.newByUSI(usi));
    if (piece?.color === view.pos.color) select(usi);
  }

  function handRow(color) {
    const row = document.createElement("div");
    row.className = `hand ${color}`;
    const name = document.createElement("span");
    name.textContent = OWNER[color];
    row.append(name);
    for (const type of HAND_ORDER) {
      const n = view.pos.hand(color).count(type);
      if (n === 0) continue;
      const origin = `${DROP_LETTER[type]}*`;
      const mine = color === view.pos.color;
      const el = button(`piece ${color}${mine && from === origin ? " sel" : ""}`, "", `${OWNER[color]}の持ち駒 ${NAMES[type]} ${n}枚`);
      const face = document.createElement("span");
      face.textContent = NAMES[type];
      el.append(face);
      if (n > 1) {
        const count = document.createElement("small");
        count.textContent = n;
        el.append(count);
      }
      el.dataset.hand = `${color}-${type}`;
      el.disabled = !mine || !view.canMove;
      el.onclick = () => select(origin);
      row.append(el);
    }
    return row;
  }

  function grid() {
    const { pos, canMove, assist, lastMove } = view;
    const foe = pos.color === "black" ? "white" : "black";
    const attacks = new Set(assist.attacks ? attackedSquares(pos, foe) : []);
    const threatened = new Set(assist.threatened ? threatenedPieces(pos, pos.color) : []);
    const dests = new Set(from && !to ? legal.filter((m) => m.startsWith(from)).map((m) => m.slice(2, 4)) : []);
    const el = document.createElement("div");
    el.className = "board";
    for (const square of Square.all) {
      const { usi } = square;
      const piece = pos.board.at(square);
      const marks = [];
      if (lastMove?.slice(2, 4) === usi) marks.push("last");
      if (attacks.has(usi)) marks.push("attacked");
      if (threatened.has(usi)) marks.push("threatened");
      if (dests.has(usi)) marks.push("dest");
      if (from === usi) marks.push("sel");
      if (to === usi) marks.push("to");
      const label = squareName(usi) + (piece ? ` ${OWNER[piece.color]}の${NAMES[piece.type]}` : "")
        + (threatened.has(usi) ? " 取られる駒" : "");
      const cell = button(["cell", ...marks].join(" "), "", label);
      if (piece) {
        const face = document.createElement("span");
        face.className = `${piece.color}${piece.type !== piece.unpromoted().type ? " promoted" : ""}`;
        face.textContent = NAMES[piece.type];
        cell.append(face);
      }
      cell.dataset.sq = usi;
      cell.disabled = !canMove;
      cell.onclick = () => tapSquare(usi);
      el.append(cell);
    }
    if (choices.length > 0) {
      const box = document.createElement("div");
      box.className = "promote";
      for (const usi of choices) {
        const text = usi.endsWith("+") ? "成る" : "成らない";
        const b = button("", text, text);
        b.onclick = () => pick(usi);
        box.append(b);
      }
      el.append(box);
    }
    return el;
  }

  function render() {
    root.replaceChildren(handRow("white"), grid(), handRow("black"));
  }

  function clear() {
    from = to = null;
    choices = [];
    render();
  }

  return {
    show(next) {
      view = next;
      legal = view.canMove ? legalMoves(view.pos) : [];
      clear();
    },
    clear,
  };
}
