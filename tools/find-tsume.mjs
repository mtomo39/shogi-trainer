// やさしい5手詰の問題をさがす。駒をでたらめに並べ、1手目が1通りに決まる5手詰だけを残し、いらない駒を外す。
//   node tools/find-tsume.mjs [秒] [前に出した問題のファイル]
// ファイルを渡すと、その問題の駒を替えるところから始めるので、早く見つかる
// 1行に、むずかしさ（王手と受けの数の合計。捨て駒は1つ4）と、js/tsume-boards.mjs に入れる形の問題を出す。
// 盤にない駒は、玉のほかは全部、相手の持ち駒。合駒も数えて5手以内に詰むものだけを使う
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// 駒は1〜8（歩香桂銀金角飛玉）、成りは+8。自分は正、相手は負。盤は左上から右へ81マス
const [P, L, N, S, G, B, R, K] = [1, 2, 3, 4, 5, 6, 7, 8], TOTAL = [0, 18, 4, 4, 4, 4, 2, 2, 1];
const LETTER = " PLNSGBRK", DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]], CROSS = [[0, -1], [-1, 0], [1, 0], [0, 1]];
const GOLD = [...CROSS, [-1, -1], [1, -1]], ALL = [...CROSS, ...DIAG];
const STEP = { [P]: [[0, -1]], [N]: [[-1, -2], [1, -2]], [S]: [[0, -1], ...DIAG], [G]: GOLD, [K]: ALL, [P + 8]: GOLD, [L + 8]: GOLD, [N + 8]: GOLD, [S + 8]: GOLD, [B + 8]: CROSS, [R + 8]: DIAG };
const SLIDE = { [L]: [[0, -1]], [B]: DIAG, [R]: CROSS, [B + 8]: DIAG, [R + 8]: CROSS };
const on = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 9;

function* targets(b, from, side) {
  const type = b[from] * side, x = from % 9, y = (from - x) / 9;
  for (const [dx, dy] of STEP[type] ?? []) if (on(x + dx, y + dy * side)) yield x + dx + (y + dy * side) * 9;
  for (const [dx, dy] of SLIDE[type] ?? []) {
    for (let i = x + dx, j = y + dy * side; on(i, j); i += dx, j += dy * side) { yield i + j * 9; if (b[i + j * 9]) break; }
  }
}
// square に side の駒が利いているか。square から外へたどる
const has = (table, type, dx, dy) => table[type]?.some(([x, y]) => x === dx && y === dy);
function attacked(b, square, side) {
  const x = square % 9, y = (square - x) / 9;
  for (const [dx, dy] of ALL) {
    for (let i = x - dx, j = y - dy * side, first = true; on(i, j); i -= dx, j -= dy * side, first = false) {
      const type = b[i + j * 9] * side;
      if (type === 0) continue;
      if (type > 0 && ((first && has(STEP, type, dx, dy)) || has(SLIDE, type, dx, dy))) return true;
      break;
    }
  }
  return [-1, 1].some((dx) => on(x + dx, y + 2 * side) && b[x + dx + (y + 2 * side) * 9] === N * side);
}
const stuck = (type, y, side) => { const row = side > 0 ? y : 8 - y; return ((type === P || type === L) && row === 0) || (type === N && row < 2); };
const row = (s) => Math.floor(s / 9);

function play({ b, hand }, m, side) {
  const next = { b: b.slice(), hand: { 1: hand[1].slice(), [-1]: hand[-1].slice() } };
  if (m.drop) { next.hand[side][m.drop]--; next.b[m.to] = m.drop * side; return next; }
  const got = Math.abs(b[m.to]);
  if (got) next.hand[side][got > 8 ? got - 8 : got]++;
  next.b[m.to] = b[m.from] + (m.up ? 8 * side : 0);
  next.b[m.from] = 0;
  return next;
}
// 調べる手が多すぎる問題は、やさしくないので途中でやめる
let budget = 0;
const TOO_BIG = new Error("too big");
// 指せる手と、指したあとの盤。攻める側は王手だけ、受ける側は王手をのがれる手だけ
function moves(st, side) {
  if (budget-- <= 0) throw TOO_BIG;
  const { b, hand } = st, list = [], king = b.indexOf(-K);
  const add = (m) => {
    const old = b[m.to], from = b[m.from], at = from === -K ? m.to : king;
    b[m.to] = m.drop ? m.drop * side : from + (m.up ? 8 * side : 0);
    if (!m.drop) b[m.from] = 0;
    const ok = attacked(b, at, 1) === side > 0;
    if (!m.drop) b[m.from] = from;
    b[m.to] = old;
    if (ok) list.push({ ...m, next: play(st, m, side) });
  };
  for (let from = 0; from < 81; from++) {
    if (b[from] * side <= 0) continue;
    const type = b[from] * side;
    for (const to of targets(b, from, side)) {
      if (b[to] * side > 0) continue;
      if (type < K && type !== G && [from, to].some((s) => (side > 0 ? row(s) < 3 : row(s) > 5))) add({ from, to, up: true });
      if (!stuck(type, row(to), side)) add({ from, to });
    }
  }
  // 受ける側の持ち駒は、玉のとなり以外からの王手のときだけ、間に打てる
  const [kx, ky] = [king % 9, row(king)], near = (s) => Math.max(Math.abs(s % 9 - kx), Math.abs(row(s) - ky));
  for (let drop = 1; drop < K; drop++) {
    if (!hand[side][drop]) continue;
    for (let to = 0; to < 81; to++) {
      if (b[to] || stuck(drop, row(to), side) || (side > 0 && near(to) > 2 && drop !== R && drop !== B && drop !== L)) continue;
      if (side < 0 && !((to % 9 === kx) || (row(to) === ky) || (Math.abs(to % 9 - kx) === Math.abs(row(to) - ky)))) continue;
      if (drop === P && [0, 1, 2, 3, 4, 5, 6, 7, 8].some((y) => b[to % 9 + y * 9] === P * side)) continue;
      add({ drop, to });
    }
  }
  return list;
}
const name = (s) => 9 - s % 9 + "abcdefghi"[row(s)];
const usi = (m) => (m.drop ? `${LETTER[m.drop]}*` : name(m.from)) + name(m.to) + (m.up ? "+" : "");
const left = (st) => st.hand[1].reduce((a, n) => a + n, 0);

// n 手以内で詰む手を全部。どの手にも、いちばん長く逃げられたときの手順を付ける。first なら1つ見つけて終わる
function wins(st, n, first = true) {
  const found = [], checks = moves(st, 1);
  for (const m of checks) {
    const line = answer(m, n);
    if (Array.isArray(line)) { found.push({ m, line: [m, ...line] }); if (first) break; }
  }
  return { found, checks };
}
// 王手 m への受け。n 手以内で詰むなら残りの手順、詰まなければ { save: 助かる受け }
function answer(m, n) {
  const replies = moves(m.next, -1);
  if (replies.length === 0) return m.drop === P ? { save: null } : [];
  if (n < 3) return { save: replies[0] };
  let best = null;
  for (const r of replies) {
    let line = null;
    for (let k = 1; k <= n - 2 && !line; k += 2) line = wins(r.next, k).found[0]?.line ?? null;
    if (!line) return { save: r };
    const whole = [r, ...line];
    if (!best || whole.length > best.length || (whole.length === best.length && left(whole.at(-1).next) < left(best.at(-1).next))) best = whole;
  }
  return best;
}
// 1手目が1通りに決まる、ちょうど5手の詰みなら手順。駒が余るものは使わない
function solve(st) {
  budget = 700;
  try { return search(st); } catch (e) { if (e !== TOO_BIG) throw e; return null; }
}
function search(st) {
  if (attacked(st.b, st.b.indexOf(-K), 1) || wins(st, 1).found.length || wins(st, 3).found.length) return null;
  const { found, checks } = wins(st, 5, false);
  if (found.length !== 1 || found[0].line.length !== 5 || left(found[0].line[4].next) > 0) return null;
  return { line: found[0].line, checks };
}

function sfen({ b, hand }) {
  const rows = [];
  for (let y = 0; y < 9; y++) {
    let text = "", gap = 0;
    for (let x = 0; x < 9; x++) {
      const v = b[x + y * 9], t = Math.abs(v);
      if (!v) { gap++; continue; }
      const c = LETTER[t > 8 ? t - 8 : t];
      text += (gap || "") + (t > 8 ? "+" : "") + (v > 0 ? c : c.toLowerCase());
      gap = 0;
    }
    rows.push(text + (gap || ""));
  }
  const held = (side) => [R, B, G, S, N, L, P].map((t) => { const n = hand[side][t]; return n ? (n > 1 ? n : "") + (side > 0 ? LETTER[t] : LETTER[t].toLowerCase()) : ""; }).join("");
  return `${rows.join("/")} b ${held(1) + held(-1)} 1`;
}

function parse(text) {
  const [rows, , held] = text.split(" "), b = new Int8Array(81), hand = { 1: new Array(9).fill(0), [-1]: new Array(9).fill(0) };
  const code = (c) => LETTER.indexOf(c.toUpperCase()) * (c === c.toUpperCase() ? 1 : -1);
  let at = 0;
  for (const [, gap, up, c] of rows.replaceAll("/", "").matchAll(/(\d)|(\+?)([a-zA-Z])/g)) { if (gap) at += Number(gap); else b[at++] = code(c) + (up ? 8 * Math.sign(code(c)) : 0); }
  for (const [, n, c] of held.matchAll(/(\d*)([a-zA-Z])/g)) hand[Math.sign(code(c))][Math.abs(code(c))] = Number(n || 1);
  return { b, hand };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
function shape() {
  const b = new Int8Array(81), used = new Array(9).fill(0), hand = { 1: new Array(9).fill(0), [-1]: new Array(9).fill(0) };
  const kx = 8 - pick([0, 0, 1, 1, 1, 2, 2, 3]), ky = pick([0, 0, 0, 1, 1, 2]);
  b[kx + ky * 9] = -K;
  const put = (side, types, far) => {
    const t = pick(types), base = t > 8 ? t - 8 : t, x = kx + pick(far), y = ky + pick(side > 0 ? [0, 1, 1, 2, 2, 3] : [-1, 0, 0, 1, 1, 2]), s = x + y * 9;
    if (!on(x, y) || b[s] || used[base] >= TOTAL[base] || stuck(t, y, side)) return;
    if (t === P && [0, 1, 2, 3, 4, 5, 6, 7, 8].some((r) => b[x + r * 9] === P * side)) return;
    b[s] = t * side; used[base]++;
  };
  for (let i = pick([1, 2, 2, 3]); i > 0; i--) put(1, [P, P, N, S, S, G, G, B, R, P + 8, B + 8, R + 8, L], [-3, -2, -1, -1, 0, 0, 1, 1, 2]);
  for (let i = pick([0, 1, 2, 2, 3, 4]); i > 0; i--) put(-1, [P, P, P, L, N, S, G], [-2, -1, -1, 0, 1, 1, 2]);
  for (let i = pick([1, 2, 2, 3]); i > 0; i--) { const t = pick([G, G, S, S, N, B, R, L, P]); if (used[t] < TOTAL[t]) { used[t]++; hand[1][t]++; } }
  for (let t = 1; t < K; t++) hand[-1][t] = TOTAL[t] - used[t];
  return { b, hand };
}
// 見つけた問題の駒を1つか2つ替えて、別の問題をさがす
function change(st) {
  const next = { b: st.b.slice(), hand: { 1: st.hand[1].slice(), [-1]: st.hand[-1].slice() } }, { b, hand } = next;
  for (let i = pick([1, 2, 2]); i > 0; i--) {
    const s = pick([...b.keys()].filter((q) => b[q])), v = b[s], to = s + pick([-10, -9, -8, -1, 1, 8, 9, 10]);
    const side = pick([1, 1, -1]), t = pick([P, P, L, N, S, G, B, R]), kind = Math.random();
    if (kind < 0.4) { if (b[to] === 0 && Math.abs(to % 9 - s % 9) < 2 && !stuck(Math.abs(v), row(to), Math.sign(v))) { b[to] = v; b[s] = 0; } }
    else if (kind < 0.6) { if (Math.abs(v) !== K) { const a = Math.abs(v); b[s] = 0; hand[-1][a > 8 ? a - 8 : a]++; } }
    else if (hand[-1][t] === 0) continue;
    else if (kind < 0.8) { if (b[to] === 0 && !stuck(t, row(to), side)) { b[to] = t * side; hand[-1][t]--; } }
    else { const old = [1, 2, 3, 4, 5, 6, 7].find((x) => hand[1][x]); if (old && Math.random() < 0.7) { hand[1][old]--; hand[-1][old]++; } hand[1][t]++; hand[-1][t]--; }
  }
  for (let x = 0; x < 9; x++) for (const p of [P, -P]) if ([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((y) => b[x + y * 9] === p).length > 1) return change(st);
  return next;
}
// なくても同じ答えになる駒を外す
function trim(st, first) {
  for (let s = 0; s < 81; s++) {
    const t = Math.abs(st.b[s]);
    if (!t || t === K) continue;
    const less = { b: st.b.slice(), hand: { 1: st.hand[1], [-1]: st.hand[-1].slice() } };
    less.b[s] = 0;
    less.hand[-1][t > 8 ? t - 8 : t]++;
    const got = solve(less);
    if (got && usi(got.line[0]) === first) return trim(less, first);
  }
  return st;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
  const old = process.argv[3] ? readFileSync(process.argv[3], "utf8").trim().split("\n").map((l) => JSON.parse(l.split("\t")[2]).sfen) : [];
  const pool = old.map(parse), seen = new Set(old);
  while (Date.now() < until) {
    const raw = pool.length && Math.random() < 0.7 ? change(pick(pool)) : shape(), got = solve(raw);
    if (!got) continue;
    const st = trim(raw, usi(got.line[0])), { line, checks } = solve(st), key = sfen(st);
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push(st);
    budget = Infinity;
    const sacs = [0, 2].filter((i) => line[i + 1].to === line[i].to).length;
    const score = checks.length + moves(line[1].next, 1).length + moves(line[3].next, 1).length + moves(line[0].next, -1).length + moves(line[2].next, -1).length + sacs * 4;
    const wrong = checks.filter((m) => m !== line[0] && usi(m) !== usi(line[0])).flatMap((m) => { const { save } = answer(m, 5); return save ? [`${usi(m)} ${usi(save)}`] : []; });
    console.log(`${score}\t${sacs}\t${JSON.stringify({ sfen: sfen(st), line: line.map(usi).join(" "), wrong: wrong.join(",") })}`);
  }
}
