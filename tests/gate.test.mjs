import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { problems } from "../.github/gate/check.mjs";
import { compare } from "../.github/gate/records.mjs";

const versions = (n) => Array.from({ length: n }, (_, i) => ({ at: `2026-12-${String(10 + n - i)} 09:00`, changes: ["直しました。"] }));
const NOW = Date.parse("2026-12-13T09:30:00+09:00");
const MAIL = "1+a@users.noreply.github.com";
// 通る申し込み。over で1か所だけ外す
const plan = (over = {}) => ({ now: NOW, baseVersions: versions(2), headVersions: versions(3), text: "右四間飛車の説明を直す", mails: [MAIL, "noreply@github.com"],
  changed: [{ path: "js/migi-story.mjs", mode: "100644" }, { path: "js/versions.mjs", mode: "100644" }],
  files: [{ path: "js/migi-story.mjs", before: "const a = 1;\n", after: "const a = 1;\nconst b = \"4筋\";\n" }], ...over });
const added = (line, path = "js/app.mjs", before = "") => plan({ changed: [{ path, mode: "100644" }], files: [{ path, before, after: `${before}${line}\n` }] });
const refused = (p, pattern) => assert.match(problems(p).join("\n"), pattern);

test("関所: 決まりどおりの申し込みは通る", () => assert.deepEqual(problems(plan()), []));

test("関所: 守る所と、知らない場所の変更は断る", () => {
  for (const path of ["js/store.mjs", "js/sync.mjs", "js/share.mjs", "js/isolate.mjs", "js/engine.mjs", "js/boot.mjs", "index.html", "check.html", "coi-serviceworker.js", "engine/a.js", "vendor/a.js",
    "server/worker.mjs", ".github/workflows/gate.yml", ".github/gate/check.mjs", "tools/package.json", "tools/package-lock.json", "tools/serve-noheaders.js",
    "tests/store.test.mjs", "tests/sync.test.mjs", "tests/server.test.mjs", "tests/d1.mjs", "tests/gate.test.mjs", ".gitignore", "NOTES.md", "js/sub/a.mjs", "a.js"]) {
    refused(plan({ changed: [{ path, mode: "100644" }], files: [] }), /変えられない所/);
  }
  refused(plan({ changed: [{ path: "js/link.mjs", mode: "120000" }] }), /ふつうのファイルではない/);
});
test("関所: 新しい戦法、画面、テスト、説明書は変えてよい", () => {
  const changed = ["js/new.mjs", "js/app.mjs", "js/course.mjs", "style.css", "tests/new.test.mjs", "tools/run-app-check.js", "tools/run-new-sim.mjs", "README.md", "GLOSSARY.md", "docs/a.md"].map((path) => ({ path, mode: "100644" }));
  assert.deepEqual(problems(plan({ changed })), []);
});
test("関所: 保存、通信、文字を動かす命令を新しく使うと断る", () => {
  for (const line of ["localStorage.clear();", "await fetch(x);", "el.innerHTML = x;", "eval(x);", "new Function(x);", "await import(x);", "new WebSocket(x);", "navigator.sendBeacon(x);",
    "location.href = x;", "window.open(x);", "document.cookie = x;", "new Worker(x);", "el.setAttribute(\"onclick\", x);"]) refused(added(line), /使えない命令/);
  const old = "store = new Store(localStorage);\n";
  assert.deepEqual(problems(added("const a = 1;", "js/app.mjs", old)), []); // 前からある行は数えない
  refused(added(old.trim(), "js/app.mjs", old), /使えない命令/);
  assert.deepEqual(problems(added("await page.evaluate(() => localStorage.getItem(1));", "tools/run-app-check.js")), []); // 公開ページでは動かない
});
test("関所: 個人情報、鍵、新しいURLは断る", () => {
  refused(added("// someone@example.com"), /メールアドレス/);
  refused(plan({ text: "someone@example.com" }), /メールアドレス/);
  refused(added(`const k = "${"a1B2".repeat(10)}";`), /鍵らしい/);
  refused(added("// ghp_abcdefghijklmnopqrstuv"), /鍵らしい/);
  refused(added("// C:\\Users\\someone\\a"), /PCの場所/);
  refused(added("const u = \"https://example.com/x\";"), /新しいURL/);
  refused(plan({ mails: ["someone@example.com"] }), /書いた人/);
  assert.deepEqual(problems(plan({ text: "直す\n\nCo-Authored-By: Claude <noreply@anthropic.com>" })), []);
});
test("関所: 改変履歴に、新しい版がちょうど1つ足されている", () => {
  refused(plan({ headVersions: versions(2) }), /改変履歴/);
  refused(plan({ headVersions: versions(4) }), /改変履歴/);
  refused(plan({ headVersions: [versions(3)[0], ...versions(2).map((v, i) => (i ? { ...v, changes: ["別。"] } : v))] }), /改変履歴/);
  refused(plan({ now: Date.parse("2026-12-11T00:00:00+09:00") }), /改変履歴/);
});

const load = async (...names) => Object.assign({}, ...await Promise.all(names.map((n) => import(`../js/${n}.mjs`))));
const sample = JSON.parse(fs.readFileSync(new URL("../.github/gate/sample.json", import.meta.url), "utf8"));
test("関所: 記録が残る版は通り、減る版と段階が下がる版は断る", async () => {
  const app = await load("store");
  assert.deepEqual(compare(app, app, sample), []);
  const broken = (change) => ({ ...app, Store: class extends app.Store { constructor(s) { super(s); change(this.state); } } });
  assert.match(compare(app, broken((s) => s.games.pop()), sample).join(), /games/);
  assert.match(compare(app, broken((s) => { s.bogin.stage = 1; }), sample).join(), /bogin/);
  assert.match(compare(app, { ...app, parseImport() { throw new Error("x"); } }, sample).join(), /読めない/);
});
test("関所: 見本の記録に、全部の種類が入っている", async () => {
  const { COURSES, FOLLOW } = await load("course");
  const { games, drills, causes, practices, quizzes } = sample;
  assert.ok([games, drills, causes, quizzes].every((l) => l.length > 0) && sample.current);
  assert.deepEqual(new Set(practices.map((p) => p.tactic ?? "bogin")), new Set([...Object.keys(COURSES).slice(0, 2), FOLLOW]));
});

test("検査で断ったときは実行を失敗にしない。そのかわり、合格の印がなければ公開しない", () => {
  const yml = fs.readFileSync(new URL("../.github/workflows/gate.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const job = (name) => yml.split(`\n  ${name}:\n`)[1].split(/\n  \w+:\n/)[0];
  assert.match(job("check"), /\n    continue-on-error: true\n/);
  assert.match(job("check").trimEnd().split("\n      - ").at(-1), /^id: passed\n/); // 最後の手順なので、前の検査が1つでも落ちると動かない
  assert.match(job("publish"), /\n    if: .*&& needs\.check\.outputs\.passed == 'true'\n/);
  assert.match(job("report"), /needs\.check\.outputs\.passed == 'true' && 'success' \|\| 'failure'/);
});
