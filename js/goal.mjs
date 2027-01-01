// 次に目指すこと。盤で確かめられる形だけを目標にし、その目標に近づく手を選ぶ。攻めを続けるか変えるかも、駒の数で見分ける
import { BOGIN, silverPaths } from "./bogin.mjs";
import { moveName, squareName } from "./board.mjs";
import { FOLLOW_WINNING, LOSS_MIN, OK_GAP } from "./config.mjs";
import { guideFollow, reach, tellFollow } from "./follow.mjs";
import { MIGI } from "./migi.mjs";
import { balance, exchangeGain, legalMoves, passed, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { at, is, mine, nextGoal, paint, tell } from "./tactic.mjs";
import { NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const GUARDS = ["gold", "silver", "promSilver"], LONG = ["rook", "bishop", "dragon", "horse"];
const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };

// s へ来られる color の駒のマス。前の駒がどいたあとに来られる、うしろの飛車や角も数える
export function comers(pos, s, color) {
  const next = pos.clone(), to = Square.newByUSI(s), found = [];
  for (;;) {
    const near = next.listAttackers(to).filter((q) => next.board.at(q).color === color);
    if (near.length === 0) return found;
    for (const q of near) { found.push(q.usi); next.board.remove(q); }
  }
}

// ---- 攻めを続けるか、変えるか ----

// door は攻めの入口の2マス、team は入口へ向かう途中の銀のマス、attack は攻めの目標
const LANES = { bogin: { door: ["2d", "2c"], team: ["3i", "3h", "2g", "2f"], attack: ["file2", "file3", "rook"], file: "2筋", turn: "file3" },
  migi: { door: ["4d", "4c"], team: ["3i", "3h", "4g", "5f"], attack: ["attack", "enter"], file: "4筋" } };

// 今の盤で進めている戦法。飛車のいる筋と、進めた歩で見る。はっきり勝っていれば、もう戦法は終わり
// どちらでもなければ、案内している戦法 guided
export function tacticOn(pos, guided = null) {
  if (mine(pos, ["dragon"]).length > 0 || balance(pos) / 2 >= LOSS_MIN) return null;
  const rook = mine(pos, ["rook"])[0]?.[0];
  if (rook === "2" && !is(pos, "2g", "black", "pawn")) return BOGIN;
  return rook === "4" && !is(pos, "4g", "black", "pawn") ? MIGI : guided;
}

// 入口へ来られる駒を、両方数える。stuck は、銀が前へ進めない
export function lane(tactic, pos) {
  const { door, team } = LANES[tactic.id], both = (p, color) => [...new Set(door.flatMap((s) => comers(p, s, color)))];
  const silver = team.find((s) => is(pos, s, "black", "silver")), rest = pos.clone();
  if (silver) rest.board.remove(Square.newByUSI(silver)); // うしろの飛車を数えるため、いったんどける
  // 4六の歩は、次に4五へ進んで入口をねらう。うしろの飛車も、いっしょに数える
  const pawn = tactic === MIGI && is(rest, "4f", "black", "pawn") && !at(rest, "4e");
  if (pawn) { rest.board.set(Square.newByUSI("4e"), at(rest, "4f")); rest.board.remove(Square.newByUSI("4f")); }
  const stuck = silver === "2f" && silverPaths(pos).length === 0;
  return { door, stuck, mine: [...both(rest, "black").map((s) => (pawn && s === "4e" ? "4f" : s)), ...(silver && !stuck ? [silver] : [])], foe: both(pos, "white") };
}

// 続けるか変えるかは、駒の数だけで決める。エンジンの評価は番ごとに上下するので、使うと答えが入れかわる。
// まだ攻める前なら ask は false
export function judgeAttack(tactic, pos) {
  const { attack, file, turn } = LANES[tactic.id], want = nextGoal(tactic, pos);
  if (want === "defend") return null;
  const count = lane(tactic, pos), more = count.mine.length > count.foe.length;
  return { ...count, file, go: more && want !== turn, ask: attack.includes(want) };
}
// その筋へ進む手か
const pushes = (tactic, usi) => {
  const { attack, turn, door } = LANES[tactic.id];
  return door.includes(usi.slice(2, 4)) || attack.some((g) => g !== turn && tactic.goals[g].moves[usi]);
};

// この番に言うこと。見分けの答え verdict と、すすめる手 aim が食いちがわないようにする。told は guide の答え { goal, move, tried }。
// ask は、見分けを話してよいか。push は、その筋へ進む手をすすめるか。wait は、攻めは続けるが、先にすることがある。
// once は、数は足りないが、この1手だけは進む
export function planTurn(moves, lines, tactic, told) {
  const verdict = tactic && judgeAttack(tactic, positionFrom(moves));
  if (!verdict) return { aim: nextAim(moves, lines, tactic, told), verdict };
  const answer = (aim, ask) => {
    const push = pushes(tactic, aim.move), calm = !aim.urgent;
    return { aim, verdict: { ...verdict, push, ask: ask && calm, wait: !ask && !push && calm,
      once: !ask && push && calm && verdict.ask && !verdict.go, tried: told.tried && pushes(tactic, told.tried.move) ? told.tried : null } };
  };
  const turned = told.goal === LANES[tactic.id].turn;
  if (!verdict.ask || verdict.go) return answer(nextAim(moves, lines, tactic, told), verdict.ask && !turned && told.goal !== "defend");
  const aim = nextAim(moves, lines, turned ? tactic : null, told);
  if (aim.urgent || !pushes(tactic, aim.move)) return answer(aim, true);
  const other = lines.filter((l) => !pushes(tactic, l.pv[0]) && (toCp(lines[0].score) - toCp(l.score) <= 2 * OK_GAP || toCp(l.score) >= FOLLOW_WINNING));
  // ほかの手がはっきり劣るときだけ、進む手をすすめる。見分けの決まりとは合わないので、そう断る
  return other.length > 0 ? answer(nextAim(moves, other), true) : answer(nextAim(moves, lines, tactic, told), false);
}

const doors = (v) => v.door.map(squareName).join("と");
export const askJudge = (v) => ({ marks: paint(v.door, "dest"),
  text: `見分けどきです。${v.file}の攻めを、続けますか？\n入口の${doors(v)}へ来られる駒を、両方数えます。\nあなたのほうが多ければ、続けます。\n同じか少なければ、変えます。` });
// was は、この対局で前に見分けたときの答え。答えが変わったら、盤の何が変わったからかを先に言う
function changed(v, was) {
  if (!was || was.go === v.go) return "";
  const say = (who, a, b) => `前とちがい、${who}が、${a}枚から${b}枚に${b > a ? "増えました" : "減りました"}。\n`;
  const foe = v.foe.length - was.foe.length, mine = v.mine.length - was.mine.length;
  if (v.go ? foe < 0 : foe > 0) return say("相手の守り", was.foe.length, v.foe.length);
  return mine === 0 ? "" : say("あなたの駒", was.mine.length, v.mine.length);
}
export const tellJudge = (v, was = null) => ({ marks: { ...paint(v.door, "dest"), ...paint(v.mine, "asked"), ...paint(v.foe, "missed") },
  text: `${changed(v, was)}あなたの青が${v.mine.length}枚、相手の赤が${v.foe.length}枚です。\n${v.stuck ? "銀は、1五も3五も、行くと取られるので数えません。\n" : ""}${
    v.go ? "あなたのほうが多いので、取り合いで勝てます。\nだから、続けます。"
      : `今${v.file}へ進んでも、取り返されます。\nだから先に、ほかの目標へ変えます。`}` });
export const tellOnce = (v) => ({ ...tellJudge(v),
  text: `あなたの青が${v.mine.length}枚、相手の赤が${v.foe.length}枚です。数は足りません。\nでも今は、ほかの手だと、もっと悪くなります。\nだから、この1手だけ、${v.file}へ進みます。\n次の番に、また数えます。` });
// 攻めの途中で、先にすることがあるとき。moves は今の盤まで
export function tellWait(v, moves, aim) {
  const pos = positionFrom(moves), tried = v.tried;
  return `${v.file}の攻めは、やめません。${tried ? `でも、今すぐ${moveName(pos, tried.move)}と攻めると、${moveName(after(pos, tried.move), tried.reply)}で悪くなります。` : "でも、今すぐは攻めません。"}\n先にすること：${aim.name}`;
}

// ---- 目標 ----

const kingOf = (pos) => pos.board.listSquaresByColor("black").find((s) => pos.board.at(s).type === "king");
// 玉の守り。side は飛車と反対の側、far はそこまでの筋の数、guards はとなりの金と銀の数
export function castle(pos) {
  const k = kingOf(pos), rook = mine(pos, ["rook", "dragon"]).map((s) => Number(s[0])), left = rook.length === 0 ? k.file >= 5 : rook[0] <= 5;
  const guards = mine(pos, GUARDS).map((s) => Square.newByUSI(s)).filter((s) => Math.max(Math.abs(s.file - k.file), Math.abs(s.rank - k.rank)) === 1).length;
  return { side: left ? "左" : "右", far: Math.max(0, left ? 6 - k.file : k.file - 4), guards, need: Math.max(0, left ? 6 - k.file : k.file - 4) + Math.max(0, 2 - guards) };
}
export const room = (pos) => { const from = mine(pos, LONG); return legalMoves(pos).filter((m) => from.includes(m.slice(0, 2))).length; };
// 飛車か角が、取られずに裏返れるマス。pos は自分の番
const openings = (pos) => [...new Set(legalMoves(pos).filter((m) => m.endsWith("+") && ["rook", "bishop"].includes(pos.createMoveByUSI(m).pieceType) && exchangeGain(after(pos, m), m.slice(2, 4)) === 0)
  .map((m) => `${m.slice(2, 4)}${pos.createMoveByUSI(m).pieceType}`))];
const CAMP = [..."123456789"].flatMap((f) => [..."bcd"].map((r) => f + r));

// 目標の候補。上から順に見て、その手で近づくなら、目標の名前、理由、手がどう近づけるかを返す
const PLANS = [
  function capture(pos, next, usi) {
    const s = usi.slice(2, 4), taken = pos.createMoveByUSI(usi).capturedPieceType;
    return taken && exchangeGain(pos, s) > 0 ? { id: "take", name: `相手の${squareName(s)}の${NAMES[taken]}を取る`, marks: { [s]: "hit" }, why: "取っても、損をしない駒です。\n小さい駒でも、取れるときは取っておきます。", how: "取った駒は、あとで好きな所に打てます。" } : null;
  },
  function guardKing(pos, next) {
    const was = castle(pos), now = castle(next);
    if (now.need >= was.need) return null;
    return { id: "king", name: "玉を、守りの中へ入れる", marks: { [kingOf(pos).usi]: "asked" },
      why: `玉を飛車と反対の${was.side}へ寄せ、となりに金と銀を2枚置きます。\n今、となりの守りは${was.guards}枚です。`,
      how: now.far < was.far ? "玉が、飛車のある側から離れます。" : `玉のとなりの守りが、${now.guards}枚になります。` };
  },
  function turnOver(pos, next) {
    const had = openings(pos), spot = openings(next).find((x) => !had.includes(x));
    if (!spot) return null;
    const s = spot.slice(0, 2), name = NAMES[spot.slice(2)];
    return { id: "attack", name: `${name}を、${squareName(s)}で裏返す`, marks: { [s]: "hit" }, why: `緑の${squareName(s)}に入れば、${name}を裏返して強くできます。\nそこへ行く道を、先に作ります。`,
      how: `次に、${name}が${squareName(s)}へ入れます。` };
  },
  function threaten(pos, next) {
    const had = takeable(pos), [s] = takeable(next).filter((x) => !had.includes(x));
    return s ? { id: "take", name: `相手の${squareName(s)}の${NAMES[at(next, s).type]}を取る`, marks: { [s]: "hit" }, why: "取れる形を先に作って、次に取ります。\n相手が逃げれば、その間に、ほかの駒を進められます。",
      how: `次に、${squareName(s)}の${NAMES[at(next, s).type]}を取れます。` } : null;
  },
  function gather(pos, next) {
    const spots = CAMP.map((s) => ({ s, was: comers(pos, s, "black").length, now: comers(next, s, "black").length, foe: comers(next, s, "white").length }))
      .filter((x) => x.now > x.was && x.now >= 2 && x.foe > 0 && x.now >= x.foe).sort((a, b) => (b.now - b.foe) - (a.now - a.foe) || b.now - a.now);
    const [x] = spots;
    return x ? { id: "attack", name: `${squareName(x.s)}に、攻める駒を集める`, marks: { [x.s]: "hit" }, why: `緑の${squareName(x.s)}へ来られる駒は、あなた${x.was}枚、相手${x.foe}枚です。\n相手より多くなれば、そこから入れます。`,
      how: `${squareName(x.s)}へ来られる駒が、${x.now}枚になります。` } : null;
  },
  function free(pos, next) {
    return room(next) - room(pos) >= 2 ? { id: "open", name: "飛車と角を、動きやすくする", marks: paint(mine(pos, LONG), "asked"), why: "飛車と角は、道があいているほど強い駒です。\n前をふさいでいる駒を、どけます。", how: "飛車や角の行けるマスが、増えます。" } : null;
  },
];
const WAIT = { id: "open", name: "損をしないで、形を整える", marks: {}, why: "急いで攻める所も、守る所もありません。\nこういう番は、取られる駒を作らない手を選びます。", how: "この手のあとも、取られて損する駒はありません。" };
const KINDS = { mate: "attack", guard: "king", defend: "save", take: "take", promote: "attack", near: "attack" };

// 今の盤の目標と、それに近づく手。lines は今の盤の候補で良い順、told は戦法の案内（あれば）。
// 答えの id は手のねらいの種類、urgent は先にすませること
export function nextAim(moves, lines, tactic = null, told = null) {
  const pos = positionFrom(moves), [best] = lines, close = (move) => {
    const line = lines.find((l) => l.pv[0] === move);
    return line && (toCp(best.score) - toCp(line.score) <= OK_GAP || toCp(line.score) >= FOLLOW_WINNING);
  };
  let { goal, move } = guideFollow(moves, lines);
  if (["near", "promote"].includes(goal) && !close(move)) goal = "other";
  const urgent = ["mate", "guard", "defend", "take"].includes(goal);
  if (!urgent && tactic && told && told.goal !== "defend") {
    const { name, why, squares } = tell(tactic, pos, told.goal, told.move);
    const kind = { gold: "king", bishop: "open" }[told.goal] ?? "attack";
    return { id: kind, goal: told.goal, move: told.move, urgent, name, why, how: tactic.goals[told.goal].moves[told.move], marks: paint(squares, "hit") };
  }
  if (goal !== "other") {
    const { ask, name, why, squares } = tellFollow(pos, goal, goal === "defend" ? move : undefined), taking = name === "駒を取る";
    const next = after(pos, move), free = !pos.checked && takeable(next).length === 0, count = reach(passed(next)).length;
    // 駒を助けるより先に、することがあるとき
    const other = goal === "defend" && !pos.checked && !taking && !free, taken = pos.createMoveByUSI(move).capturedPieceType;
    const first = other && (taken ? ["take", `先に、相手の${NAMES[taken]}を取る`] : next.checked ? ["attack", "先に、王手をかける"] : ["attack", "守らずに、攻め合う"]);
    const title = first?.[1] ?? (goal === "near" ? `玉へ向かう駒を、${count}枚に増やす` : name);
    return { id: first?.[0] ?? (taking ? "take" : KINDS[goal]), goal, move, urgent, name: title, look: taking ? "見る所4：得して取れる駒は？" : ask, why: first ? why.replace("先に助けます。", "でも今は、もっとよい手があります。") : why,
      how: goal === "near" ? `玉のまわりへ行ける駒が、${count}枚になります。` : goal === "defend" && !taking && free ? "取られそうな駒が、なくなります。" : "",
      marks: paint(squares, !taking && ["mate", "guard", "defend"].includes(goal) ? "missed" : "hit") };
  }
  const fine = lines.map((l) => l.pv[0]).filter(close);
  for (const plan of PLANS) for (const usi of fine) {
    const next = after(pos, usi);
    if (takeable(next).length > 0) continue;
    const found = plan(pos, passed(next), usi);
    if (found) return { goal: plan.name, move: usi, urgent: false, ...found };
  }
  const safe = takeable(after(pos, best.pv[0])).length === 0;
  return { goal: "other", move: best.pv[0], urgent: false, ...WAIT, how: safe ? WAIT.how : "" };
}

// ---- 手のねらい ----

export const AIMS = { attack: "相手を攻める", take: "駒を取る", save: "駒を助ける", king: "玉を守る", open: "動きやすくする", none: "なんとなく" };

// 指した手 usi が、ねらい aim に合っているか。text は、盤で確かめた理由
export function serves(moves, usi, aim, tactic = null) {
  const pos = positionFrom(moves), move = pos.createMoveByUSI(usi), foe = after(pos, usi), next = passed(foe), name = NAMES[move.pieceType];
  const say = (ok, yes, no) => ({ ok, text: ok ? yes : no });
  if (aim === "attack") {
    const was = reach(pos).length, now = reach(next).length;
    if (foe.checked) return say(true, "王手をかけています。");
    if (tactic && Object.values(tactic.goals).some((g) => g.moves[usi])) return say(true, `${tactic.id === "migi" ? "右四間飛車" : "棒銀"}の攻めを進める手です。`);
    if (now > was) return say(true, `玉のまわりへ行ける駒が、${was}枚から${now}枚に増えました。`);
    const more = CAMP.some((s) => comers(next, s, "black").length > comers(pos, s, "black").length);
    return say(more, "相手の陣地へ行ける駒が、増えました。", "相手の陣地へ行ける駒は、増えていません。");
  }
  if (aim === "take") {
    if (move.capturedPieceType) return say(true, `相手の${NAMES[move.capturedPieceType]}を取りました。`);
    const had = takeable(pos, 1), [s] = takeable(next, 1).filter((x) => !had.includes(x));
    return say(Boolean(s), s && `次に、${squareName(s)}の${NAMES[at(next, s).type]}を取れる形です。`, "この手のあと、新しく取れる駒はありません。");
  }
  if (aim === "save") {
    if (pos.checked) return say(true, "王手を受けました。");
    const risky = takeable(passed(pos)), left = takeable(foe);
    if (risky.length === 0) return say(false, "", "指す前の盤に、取られて損する駒は、ありませんでした。");
    return say(left.length === 0, "取られそうな駒が、なくなりました。", left.length > 0 && `まだ、${squareName(left[0])}の${NAMES[at(foe, left[0]).type]}が取られそうです。`);
  }
  if (aim === "king") {
    if (pos.checked) return say(true, "王手を受けました。");
    const was = castle(pos), now = castle(next);
    return say(now.need < was.need, "玉の守りが、前よりよくなりました。", `玉の場所も、となりの守りの数（${now.guards}枚）も、よくなっていません。`);
  }
  if (aim === "open") {
    const ok = room(next) > room(pos) || (usi[1] !== "*" && move.pieceType !== "king" && usi[3] < usi[1]);
    return say(ok, room(next) > room(pos) ? "飛車や角の行けるマスが、増えました。" : `${name}が、前へ出ました。`, `${name}も、飛車や角も、動きやすくなっていません。`);
  }
  return { ok: false, text: "" };
}

// ねらいと、その盤の目標をくらべて言うこと。best は nextAim の答え、bad は悪い手か
export function gradeAim(aim, served, best, bad) {
  const fit = aim === best.id, goal = `この盤の目標は「${best.name}」でした。`;
  if (aim === "none") return { title: "目標を決めてから、手を選ぶ", text: `${goal}\n${best.why}` };
  if (!fit && (best.urgent || !served.ok || bad)) return { title: best.urgent ? "先にすることが、ありました" : "ねらいを、見直しましょう", text: `ねらい「${AIMS[aim]}」：${served.text}\n${best.urgent ? "でも、それより先に、することがありました。" : ""}\n${goal}`.replace("\n\n", "\n") };
  if (!served.ok) return { title: "ねらいは良い。手が合っていません", text: `「${AIMS[aim]}」は、この盤に合うねらいです。\nでも、${served.text}` };
  if (bad) return { title: "ねらいは良い。手に問題があります", text: `「${AIMS[aim]}」は、この盤に合うねらいです。\n${served.text}\nでも、この手には、別の損があります。` };
  return { title: "ねらいに合った手です", text: `${served.text}\n${fit ? goal : "この手で、大きな損もしていません。"}` };
}
