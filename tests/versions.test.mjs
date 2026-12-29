import assert from "node:assert/strict";
import test from "node:test";
import { versionLine, VERSIONS } from "../js/versions.mjs";

test("改変履歴: 新しい順に並び、番号が1つずつ減って1で終わる", () => {
  VERSIONS.forEach(({ at, changes }, i) => {
    assert.match(at, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.ok(!Number.isNaN(Date.parse(`${at.replace(" ", "T")}:00+09:00`)), at);
    if (i > 0) assert.ok(at < VERSIONS[i - 1].at, `${at} の順番`);
    assert.ok(changes.length > 0 && changes.every((c) => c.endsWith("。")), at);
  });
});
test("改変履歴: 番号と更新日時の読み方", () => {
  assert.equal(versionLine(VERSIONS.length - 1), "バージョン1（2026年12月26日 10:54 更新）");
  assert.match(versionLine(), new RegExp(`^バージョン${VERSIONS.length}（`));
});
