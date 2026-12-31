import { undone } from "./log.mjs";
import { ANALYSIS_MS, CANDIDATES, DAILY_MAX, INTERVALS, LOSS_MIN, LOSS_PLIES, MATE_MAX, OK_GAP } from "./config.mjs";
import { pickForDrill } from "./blunder.mjs";
import { fits, reach } from "./follow.mjs";
import { mateNext, materialLoss, passed, positionFrom, positionKey, takeable } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";
import { NAMES } from "./teach.mjs";

const pad = (n) => String(n).padStart(2, "0");
export const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function makeDrills(game, existing, today, focus = null) {
  const keys = new Set(existing.map((d) => d.key));
  const result = [];
  // もどした悪い手も、同じように問題にする
  const from = new Map([game, ...undone(game)].flatMap((g) => g.drops.map((d) => [d, g])));
  for (const drop of pickForDrill([...from.keys()], focus)) {
    const { ply, kind } = drop, source = from.get(drop), moves = source.moves.slice(0, ply);
    const key = positionKey(positionFrom(moves));
    if (keys.has(key)) continue;
    keys.add(key);
    result.push({
      id: `${source.id}-${ply}`, moves, key, kind, bestScore: source.evals[ply].score,
      stage: 0, due: today, graduated: false, history: [],
    });
  }
  return result;
}

export function todaysDrills(drills, today) {
  const answered = drills.flatMap((d) => d.history).filter((h) => h.date === today).length;
  return drills.filter((d) => !d.graduated && d.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, Math.max(0, DAILY_MAX - answered));
}

export function recordAnswer(drill, correct, today) {
  const history = [...drill.history, { date: today, correct }];
  if (correct && drill.stage === INTERVALS.length - 1) return { ...drill, history, graduated: true };
  const stage = correct ? drill.stage + 1 : 1;
  return { ...drill, history, stage, due: addDays(today, INTERVALS[stage]) };
}

// after は指したあとの、相手の手番の評価
export function isCorrect(drill, after) {
  const mine = flip(after.score);
  if (drill.kind === "missedMate") return matesWithin(mine, MATE_MAX - 1); // 自分が1手指した残り
  if (matesWithin(after.score, MATE_MAX)) return false;
  return toCp(drill.bestScore) - toCp(mine) <= OK_GAP;
}

// 候補手の評価を、その手を指したあとの相手の手番から見た形に直す
function afterMove({ score, pv }) {
  const seen = flip(score);
  return { score: "mate" in seen ? { ...seen, mate: Math.max(0, seen.mate - 1) } : seen, pv: pv.slice(1) };
}

// 問題の局面を調べ直す。候補を並べると1手ごとの読みが浅くなるので、1手に絞った探索もする
export async function studyDrill(engine, drill) {
  const [top] = (await engine.search(drill.moves, { movetime: ANALYSIS_MS })).lines;
  const { lines } = await engine.search(drill.moves, { movetime: ANALYSIS_MS, multipv: CANDIDATES });
  return { top, lines };
}

// 対局後の解析とは探索が別で評価がずれるので、保存した評価ではなく study の最善手と比べる
export async function gradeMove(engine, drill, { top, lines }, usi) {
  const near = (best, after) => isCorrect({ ...drill, bestScore: best.score }, after);
  const line = lines.find((l) => l.pv[0] === usi);
  if (usi === top.pv[0] || line === lines[0] || (line && near(lines[0], afterMove(line)))) return { correct: true, after: null };
  const [after] = (await engine.search([...drill.moves, usi], { movetime: ANALYSIS_MS })).lines;
  return { correct: near(top, after) || near(lines[0], after), after };
}

// 間違えた手を、どの種類として説明するか。駒を取られない手順を「駒を損する手」と言わない
export function wrongKind(drill, line, after) {
  if (matesWithin(after.score, MATE_MAX)) return "mated";
  if (drill.kind === "mated") return null;
  const loses = () => Array.from({ length: 1 + LOSS_PLIES }, (_, n) => materialLoss(drill.moves, line, n + 1)).some((l) => l >= LOSS_MIN);
  return drill.kind === "material" && !loses() ? null : drill.kind;
}

// 間違えたあとの手がかり。いちばん良い手が「見る順番」のどこに当たるかだけを言い、手は言わない
export function clue(moves, { score, pv: [usi] }, kind = null) {
  const pos = positionFrom(moves), next = pos.clone();
  next.doMove(next.createMoveByUSI(usi));
  const say = (ask, marks = {}) => ({ text: `次は、ここを見ましょう。\n${ask}`, marks });
  const king = (color) => pos.board.listSquaresByColor(color).find((s) => pos.board.at(s).type === "king").usi;
  if (kind === "missedMate" || ("mate" in score && score.win)) return say(`見る所1：詰ませられる？${next.checked ? "\n王手できる手を、さがしましょう。" : ""}`, { [king("white")]: "pick" });
  if (pos.checked || (mateNext(pos) && fits(pos, "guard", usi))) return say("見る所2：自分の玉は、危ない？", { [king("black")]: "pick" });
  if (fits(pos, "take", usi)) return say("見る所4：得して取れる駒は？");
  const threatened = takeable(passed(pos));
  if (threatened.includes(usi.slice(0, 2)) || takeable(next).length < threatened.length) return say("見る所3：取られそうな駒は？", Object.fromEntries(threatened.map((s) => [s, "pick"])));
  if (usi.endsWith("+")) return say("見る所5：裏返せる駒は？");
  if (reach(next).length > reach(pos).length) return say("見る所6：玉へ向かう駒を、増やせる？", { [king("white")]: "pick" });
  return say(`見る順番の1〜6に当てはまらない手です。\n使うのは、${NAMES[pos.createMoveByUSI(usi).pieceType]}です。`);
}

export const assistFor = (stage) => ({ attacks: stage <= 1, threatened: stage <= 2 });
