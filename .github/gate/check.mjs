// 関所の前半。公開の申し込みの中身を、動かさずに調べる。main にあるこのファイルを使い、申し込みの側のものは使わない
//   node check.mjs <main のフォルダ> <申し込みのフォルダ>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

// 変えてよい場所。ここにないものは、全部守る所
const FREE = [/^js\/[\w-]+\.mjs$/, /^style\.css$/, /^tests\/[\w-]+\.test\.mjs$/, /^tools\/run-app-check\.js$/, /^tools\/[\w-]+\.mjs$/, /^(README|GLOSSARY)\.md$/, /^docs\/[\w/-]+\.md$/];
const KEPT = [/^js\/(store|sync|share|isolate|engine)\.mjs$/, /^tests\/(store|sync|server|gate)\.test\.mjs$/];
// 端末の保存場所、通信、別のページへの移動、文字をプログラムとして動かす命令
const RISKY = new RegExp(["localStorage", "sessionStorage", "indexedDB", "\\bcaches\\b", "\\.cookie", "\\bfetch\\s*\\(", "XMLHttpRequest", "sendBeacon", "WebSocket", "WebTransport", "EventSource", "RTCPeerConnection",
  "\\beval\\b", "\\bFunction\\s*\\(", "\\bimport\\s*\\(", "(inner|outer)HTML", "insertAdjacentHTML", "document\\.write", "srcdoc", "Worker\\s*\\(", "serviceWorker", "window\\.open",
  "location\\s*=", "location\\.(href|assign|replace)", "setAttribute\\(\\s*[\"'`]on"].join("|"));
const AGENTS = /^(\d+\+)?[\w[\]-]+@users\.noreply\.github\.com$|^noreply@(github|anthropic)\.com$/;
const MAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const hosts = (text) => [...text.matchAll(/(?:https?|wss?):\/\/([\w.-]+)/g)].map((m) => m[1]);
const isKey = (t) => /^[0-9a-f]{32,}$/i.test(t) || (/\d/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t));

// 前からある行を除いた、足された行
function newLines(before, after) {
  const left = new Map();
  for (const line of before.split(/\r?\n/)) left.set(line, (left.get(line) ?? 0) + 1);
  return after.split(/\r?\n/).filter((line) => {
    const n = left.get(line) ?? 0;
    if (n > 0) left.set(line, n - 1);
    return n === 0;
  });
}

// 断る理由を全部返す。空なら通る。text は申し込みの題名、説明、変更の説明
export function problems({ changed, files, text, mails, baseVersions, headVersions, now }) {
  const found = [];
  for (const { path: p, mode } of changed) {
    if (!FREE.some((r) => r.test(p)) || KEPT.some((r) => r.test(p))) found.push(`自動では変えられない所: ${p}`);
    if (!["100644", "000000"].includes(mode)) found.push(`ふつうのファイルではない: ${p}`);
  }
  const known = new Set(files.flatMap((f) => hosts(f.before)));
  for (const { where, lines, p } of [{ where: "題名か説明", lines: text.split(/\r?\n/) }, ...files.map((f) => ({ where: f.path, p: f.path, lines: newLines(f.before, f.after) }))]) {
    for (const line of lines) {
      const say = (what) => found.push(`${what}: ${where}`); // 記録は公開されるので、見つけた中身は出さない
      if (p?.startsWith("js/") && RISKY.test(line)) say("使えない命令");
      if ((line.match(MAIL) ?? []).some((m) => !AGENTS.test(m))) say("メールアドレス");
      if (/\b(gh[a-z]_|github_pat_|sk-|AKIA)\w{12,}|BEGIN [A-Z ]*PRIVATE KEY/.test(line) || (line.match(/[A-Za-z0-9+_]{32,}/g) ?? []).some(isKey)) say("鍵らしい文字");
      if (/[A-Za-z]:[\\/]+Users[\\/]|\/(home|Users)\/\w/.test(line)) say("PCの場所");
      if (hosts(line).some((h) => !known.has(h))) say("新しいURL");
    }
  }
  if (mails.some((m) => !AGENTS.test(m))) found.push("書いた人のメールアドレスが、公開用のものではない");
  const [top, ...rest] = headVersions, at = Date.parse(`${top?.at?.replace(" ", "T")}:00+09:00`);
  if (!isDeepStrictEqual(rest, baseVersions) || !(top.at > baseVersions[0].at) || !(at <= now + 3600000)) found.push("改変履歴の先頭に、今の日時の新しい版が、ちょうど1つ足されていない");
  return [...new Set(found)];
}

async function main([base, head]) {
  const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  const from = git(base, "rev-parse", "HEAD").trim();
  if (git(head, "merge-base", from, "HEAD").trim() !== from) return ["今の main から作り直していない"];
  const raw = git(head, "diff", "--raw", "--no-renames", "-z", from, "HEAD").split("\0");
  const changed = [];
  for (let i = 0; i + 1 < raw.length; i += 2) changed.push({ path: raw[i + 1], mode: raw[i].split(" ")[1] });
  const show = (dir, p) => { try { return git(dir, "show", `HEAD:${p}`); } catch { return ""; } }; // ないファイルは空とみなす
  const files = changed.map(({ path: p }) => ({ path: p, before: show(base, p), after: show(head, p) }));
  const pr = process.env.GITHUB_EVENT_PATH ? JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).pull_request : null;
  const text = [pr?.title, pr?.body, git(head, "log", "--format=%B", `${from}..HEAD`)].filter(Boolean).join("\n");
  const mails = git(head, "log", "--format=%ae%n%ce", `${from}..HEAD`).split("\n").filter(Boolean);
  // 版の一覧を読むには、申し込みのプログラムを動かすことになる。守る所と命令に問題がないとわかってから読む
  const { VERSIONS } = await import(pathToFileURL(path.resolve(base, "js/versions.mjs")));
  const first = problems({ changed, files, text, mails, baseVersions: VERSIONS, headVersions: [{ at: "9999", changes: [] }, ...VERSIONS], now: Infinity }).filter((p) => !p.startsWith("改変履歴"));
  if (first.length > 0) return first;
  const next = await import(pathToFileURL(path.resolve(head, "js/versions.mjs")));
  return problems({ changed, files, text, mails, baseVersions: VERSIONS, headVersions: next.VERSIONS, now: Date.now() });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = await main(process.argv.slice(2));
  console.log(found.length > 0 ? `断る理由:\n${found.join("\n")}` : "申し込みの中身は、決まりどおり");
  process.exitCode = found.length > 0 ? 1 : 0;
}
