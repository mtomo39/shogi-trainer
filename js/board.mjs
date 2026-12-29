import { attackedSquares, legalMoves, threatenedPieces } from "./rules.mjs";
import { clack } from "./sound.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const NAMES = { pawn: "歩", lance: "香", knight: "桂", silver: "銀", gold: "金", bishop: "角", rook: "飛", king: "玉",
  promPawn: "と", promLance: "杏", promKnight: "圭", promSilver: "全", horse: "馬", dragon: "龍" };
const HAND_ORDER = ["rook", "bishop", "gold", "silver", "knight", "lance", "pawn"];
const DROP_LETTER = { rook: "R", bishop: "B", gold: "G", silver: "S", knight: "N", lance: "L", pawn: "P" };
const OWNER = { black: "自分", white: "相手" };

const RANKS = "一二三四五六七八九";
export const squareName = (usi) => usi[0] + RANKS["abcdefghi".indexOf(usi[1])];

// 盤の外の数字。マスの名前は読み上げにも入っているので、見た目だけにする
function ruler(className, text) {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("aria-hidden", "true");
  for (const c of text) {
    const label = document.createElement("span");
    label.textContent = c;
    el.append(label);
  }
  return el;
}

// 動いた元から先への矢印。打った手には出さない
function arrow(usi) {
  const at = (s) => [9.5 - Number(s[0]), "abcdefghi".indexOf(s[1]) + 0.5];
  const [x1, y1] = at(usi), [x2, y2] = at(usi.slice(2));
  const len = Math.hypot(x2 - x1, y2 - y1), k = (len - 0.35) / len;
  const box = document.createElement("div");
  box.className = "arrow";
  box.innerHTML = `<svg viewBox="0 0 9 9" aria-hidden="true"><defs><marker id="head" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L4 2L0 4z"/></marker></defs>
    <line x1="${x1}" y1="${y1}" x2="${x1 + (x2 - x1) * k}" y2="${y1 + (y2 - y1) * k}" marker-end="url(#head)"/></svg>`;
  return box;
}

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

// 前に見せた盤から、ちょうど1手進んだか
function isNextMove(before, { pos, lastMove }) {
  const move = lastMove && before?.pos.createMoveByUSI(lastMove);
  if (!move) return false;
  const next = before.pos.clone();
  return next.doMove(move) && next.getSFEN(1) === pos.getSFEN(1);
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
      if (view.marks?.[usi]) marks.push(view.marks[usi]);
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
      cell.disabled = !canMove && !view.onTap;
      cell.onclick = () => (view.onTap ? view.onTap(usi) : tapSquare(usi));
      if (view.onTap) cell.setAttribute("aria-pressed", view.marks?.[usi] === "chosen");
      el.append(cell);
    }
    if (view.arrow && lastMove && lastMove[1] !== "*") el.append(arrow(lastMove));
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
    const area = document.createElement("div");
    area.className = "area";
    area.append(ruler("files", "987654321"), grid(), ruler("ranks", RANKS));
    root.replaceChildren(handRow("white"), area, handRow("black"));
  }

  function clear() {
    from = to = null;
    choices = [];
    render();
  }

  return {
    show(next) {
      if (isNextMove(view, next)) clack();
      view = next;
      legal = view.canMove ? legalMoves(view.pos) : [];
      clear();
    },
    // 選んでいる駒を残したまま、印だけを替える
    mark(marks) { view = { ...view, marks }; render(); },
    clear,
  };
}
