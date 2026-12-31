// 対局中にあったこと（もどした手、見たヒント、ためした手、手のねらい）を、対局の記録に残し、分析で使えるようにする
import { positionFrom } from "./rules.mjs";

// event は { t: 種類, ply: 手数, ... }。種類は undo, hint, help, judge, aim, try, again
export function note(game, event) {
  game.log ??= [];
  const last = game.log.at(-1);
  if (event.t === "hint" && last?.t === "hint" && last.ply === event.ply) game.log.pop(); // 同じ番のヒントは、いちばん先の段だけ残す
  if (event.t === "help" && last?.t === "help" && last.ply === event.ply) return;
  game.log.push(event);
}
const events = (game) => (Array.isArray(game.log) ? game.log.filter((e) => e && typeof e === "object") : []);

// 指す前に助けを見た手。できていても、わかった証拠には数えない
export const helped = (game) => new Set(events(game).filter((e) => ["hint", "help"].includes(e.t)).map((e) => e.ply));
// 続けるか変えるかを、対局中に見分けた結果
export const judged = (game) => events(game).filter((e) => e.t === "judge" && typeof e.right === "boolean").map((e) => e.right);

const isScore = (s) => Number.isFinite(s?.cp) || (Number.isInteger(s?.mate) && typeof s.win === "boolean");
const cache = new WeakMap(); // 終わった対局は変わらない
// もどした悪い手を、その手で終わる対局と同じ形にしたもの。ほかの端末や読み込んだファイルから来るので、読めないものは飛ばす
export function undone(game) {
  if (game.drops === null) return [];
  if (!cache.has(game)) cache.set(game, events(game).flatMap((e, i) => {
    if (e.t !== "undo" || !e.drop) return [];
    try {
      const { ply, moves, drop, before, after } = e, { move, kind, best, line } = drop;
      if (moves.length !== ply + 1 || ply % 2 !== 0 || moves[ply] !== move || !isScore(before) || !isScore(after) || !Number.isFinite(drop.drop)
        || ![null, "mated", "missedMate", "material"].includes(kind)) return [];
      positionFrom([...moves.slice(0, ply), ...best]);
      positionFrom([...moves, ...line]);
      return [{ id: `${game.id}-u${i}`, startedAt: game.startedAt, moves, drops: [{ ply, move, kind, drop: drop.drop, best, line }], evals: { [ply]: { score: before }, [ply + 1]: { score: after } } }];
    } catch { return []; }
  }));
  return cache.get(game);
}
