// 詰めろに気づく練習。自分の番の盤で、相手が続けて指したら1手で詰むかを見分け、詰むなら受ける
import { THREAT_GAMES, THREAT_TURNS } from "./config.mjs";
import { wayOf } from "./escape.mjs";
import { legalMoves, mateIn1, mateNext, passed, positionFrom, takeable } from "./rules.mjs";
import { describe } from "./teach.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";

const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };
const shuffle = (list, random) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

// tools/find-mate-threats.mjs で集めた盤。どれも先手（あなた）の番。DANGER は詰めろで、SAFE は1手では詰まない
export const DANGER = [
  "lnsgkgsnl/7b1/b1ppppppp/9/p3P2Pn/8P/P1PP1PP2/4s1KR1/L1+r2GSNL b Pgp 1",
  "ln3g1nl/3g1k1s1/p1pspp1pp/6p2/5P3/Pr+b1P1S1P/2b1n1PPL/3G1G3/L+p2K1SN1 b Pr3p 1",
  "lnsgkgsnl/9/p1pppp1pp/4P1p2/9/1pP4PP/PG2+b1P2/6+n1R/L1+p1KGSNL b Srb2p 1",
  "l4g2l/3sgks2/p4pn2/2p3ppp/5r3/2P5P/PP1Sn1P2/1B4GS1/LN1G2KNL b B2Pr5p 1",
  "ln3gsnl/4p4/p2p1kpp1/2p2p2p/9/2PBn3P/P2P2PP1/G2+bP1S2/L+r2GKGNL b 2Pr2sp 1",
  "l2g1k1nl/g1s1rsg2/ppn2p1pp/2pP2p2/9/PPP4PP/Nb2PPP2/3S1S2L/L1+b1KG1N1 b Prp 1",
  "l1sgk1snl/4g4/n1pppp1pp/6p2/4b4/4n4/2PP1PPPP/3S2SR1/+rP+b1KG1NL b gl4p 1",
  "ln1gkg1nl/1r4s2/p2ppp1pp/1p1s4P/6N2/5P3/PP1PP1PP1/+b1+r3Sg1/4GK1NL b B3Psl 1",
  "l3kg1nl/3sg1s2/p1npppbp1/2p3p1p/7P1/P4PP1P/2PPPGN+bL/L+r4S2/1N1+p1RK2 b gsp 1",
  "ln1g3nl/1rs2kg2/p1ppppspp/1P4p2/9/P1PB4P/SG1PPPPP1/L1+r1GK3/1N1b2SNL b P 1",
  "+R4g1n1/4gk1s1/n1p1pp1p1/pp4p2/2P1s4/1G3L3/PPN1P+bP+n+b/1+l3R1P1/L4LK1S b Pgs4p 1",
  "+Pns1k2nl/3g1sg2/p2ppp1p1/6p2/P7P/1p3bSPL/3P2P2/1S1G1G2+p/LNKB+r1rN1 b L4p 1",
  "l2g1gsnl/1Rs1k4/p1npp1pp1/5p2p/1n2P4/1PrS2P2/Pg1P3PP/L1G2S3/2K4+b1 b bnl4p 1",
];
export const SAFE = [
  "lnsgk3l/6g2/p1pp+B2pp/6pPb/2P2n3/3s5/P1N1PPPrP/1SGK1S3/L3G2NL b 2Pr3p 1",
  "ln2k1bnl/3sg1s2/p1p3gpp/4ppp2/+b2p1P3/2PPP2PP/4KGP1L/N+rS4R1/L5SN1 b Pg2p 1",
  "ln1gk1sn1/3s2g2/2+rppp1pb/1P4p2/p1P6/2GPP2P1/P4PP2/1BRSGKS+l1/LN5N1 b 2Pl2p 1",
  "ln1gk1sn1/3s2g1P/3ppp1p1/4b1p2/p1P6/2GPP2P1/P1S+s1PP2/1+p+r2BK2/LN2R2NL b 2Pglp 1",
  "ln2k2n1/6g2/1+r1spsbpl/p2p1p2p/2P3pP1/P2P1P2P/1+p1GPSNR1/5g1G1/L1BK4L b 2Psnp 1",
  "l3kg1nl/3sg1s2/p2p1p1pp/2p1p1pb1/3n4P/P3P4/B1PPGPP2/3S1KSR1/L+r5NL b Pgn2p 1",
  "ln1gk2nl/r2s1p3/1Ppp3ps/p3g1pbp/9/1p2g1P2/P2PP2PP/1S1K1G3/L2R1P1NL b bsn2p 1",
  "ln2k1snl/4g1gb1/p1pspp3/2rp2ppp/9/3PPPP1P/PP7/1BGG4L/LNSKS1rN1 b P2p 1",
  "ln1g1g1nl/1rs2k3/p1ppppspp/6p2/1p7/P5P1P/1P2PP1P1/1S1K2G2/L+b2G1+rNL b Bsn2p 1",
  "1+L1gk2nl/5rg2/2nsp1s2/2pb1pppp/1p1p5/p1P3P1P/1P1PPP2N/BKG1GS3/LN5RL b s2p 1",
  "1+L1gk2nl/P5g2/2nsp4/2p1rp1pp/1p1P5/p1P4+bP/1P2PP2N/BKG1G1+r2/LN1sS+s2L b P3p 1",
  "ln1g3nl/2s2gk2/2p1ppsp+P/p1+bp2p2/4PP1P1/3P5/P2GK1PBL/5+nS2/+p+r3G1N1 b Prsl2p 1",
  "ln1g3nl/4k1g2/p1pp2s2/2s1pppRp/9/P1P1P3P/L2+bBPP2/1+r3SG2/1N4KNL b Pgs4p 1",
  "ln2k1s1l/4g1g2/3ps2pp/p1pb1pp2/1r2S3P/P3P2P1/1PPP1PP1L/1KG5+b/L1+n2+r3 b 2Pgs2n 1",
];

// 詰まされて負けた対局のうち、終わり近くで詰めろだった自分の盤
export const ownThreats = (games) => games.filter((g) => g.result === "lose" && g.by === "mate").slice(-THREAT_GAMES).flatMap((g) => {
  const found = [];
  for (let ply = g.moves.length - g.moves.length % 2; ply >= 0 && ply > g.moves.length - THREAT_TURNS * 2; ply -= 2) {
    const pos = positionFrom(g.moves.slice(0, ply));
    if (mateNext(pos) && savers(pos).length > 0) found.push({ sfen: pos.getSFEN(1), own: true });
  }
  return found.slice(0, 1);
});

// 1回分。詰めろ3つと、まだ大丈夫な盤2つ。自分の対局の盤があれば、1つ入れる
export function makeThreats(games, random = Math.random) {
  const own = shuffle(ownThreats(games), random).slice(0, 1), pick = (list, n) => shuffle(list, random).slice(0, n).map((sfen) => ({ sfen }));
  return shuffle([...own, ...pick(DANGER, 3 - own.length), ...pick(SAFE, 2)], random).map((q) => ({ ...q, pos: Position.newBySFEN(q.sfen) }));
}

// 受けになる手。駒を損しにくい手から並べる
export const savers = (pos) => legalMoves(pos).map((usi) => ({ usi, next: after(pos, usi) })).filter(({ next }) => mateIn1(next) === null)
  .sort((a, b) => takeable(a.next).length - takeable(b.next).length).map(({ usi }) => usi);

// 相手が続けて指したときの盤と文。詰む手がなければ、いちばん逃げにくい王手を見せる。王手もなければ usi は null
export function foresee(pos) {
  const foe = passed(pos), mate = mateIn1(foe);
  if (mate) return { mated: true, usi: mate, pos: after(foe, mate), text: `相手が続けて指すと、こうなります。\n${describe(foe, mate, false)}\n取れず、逃げられません。これが「詰めろ」です。` };
  const checks = legalMoves(foe).map((usi) => ({ usi, next: after(foe, usi) })).filter(({ next }) => next.checked)
    .map((c) => ({ ...c, replies: legalMoves(c.next) })).sort((a, b) => a.replies.length - b.replies.length);
  if (checks.length === 0) return { mated: false, usi: null, pos, text: "相手が続けて指しても、王手になる手がありません。\nだから、次の1手では詰みません。" };
  const [{ usi, next, replies }] = checks, ways = new Set(replies.map((m) => wayOf(next, m)));
  const can = [ways.has("take") && "取れます", ways.has("block") && "間に置けます", ways.has("flee") && "逃げられます"].filter(Boolean).join("。");
  return { mated: false, usi, pos: next, text: `${describe(foe, usi, false)}\nこれは、${can}。\nだから、いちばんあぶない王手でも、詰みません。` };
}
