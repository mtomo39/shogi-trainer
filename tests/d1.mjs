// テストと画面確認で、D1 のかわりに使う。本物と同じ schema.sql から表を作る
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8"));
  const prepare = (sql) => {
    const make = (args) => ({ bind: (...next) => make(next), run: () => db.prepare(sql).all(...args), all: async () => ({ results: db.prepare(sql).all(...args) }) });
    return make([]);
  };
  return {
    prepare,
    async batch(list) {
      db.exec("BEGIN");
      try {
        const results = list.map((s) => ({ results: s.run() }));
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

export const CODE = "test-code-0123456789";
export const READ = "read-key-0123456789";
export const fakeEnv = (over = {}) => ({ DB: fakeD1(), LIMIT: { limit: async () => ({ success: true }) }, APP_CODE: CODE, READ_KEY: READ, ORIGIN: "https://app.example", ...over });
