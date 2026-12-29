// 関所の後半。見本の記録を、今の版と新しい版で開き、1件も変わらないかを調べる
//   node records.mjs <main のフォルダ> <申し込みのフォルダ>
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

function open({ Store }, text) {
  const data = new Map([["shogi-trainer", text]]);
  const store = new Store({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) });
  return { store, data };
}

// before と after は、それぞれの版の store.mjs
export function compare(before, after, sample) {
  const text = JSON.stringify(sample), found = [];
  const differs = (a, b, what) => {
    for (const k of Object.keys(a)) if (!["rev", "lastExport"].includes(k) && !isDeepStrictEqual(a[k], b[k])) found.push(`${what}: ${k}`);
  };
  try {
    const old = open(before, text).store, { store, data } = open(after, text);
    if (old.recovered || store.recovered) return ["見本の記録を読めない"];
    differs(old.state, store.state, "新しい版で開くと変わる");
    store.save();
    const back = open(before, data.get("shogi-trainer")).store; // 前の版に戻したとき
    if (back.recovered) return [...found, "新しい版の記録を、前の版で読めない"];
    differs(old.state, back.state, "前の版に戻すと変わる");
    const exported = store.exportText("2026-12-29");
    differs(before.parseImport(text), after.parseImport(exported), "書き出して読み込むと変わる");
  } catch (e) {
    found.push(`記録を読めない: ${e.message}`);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const load = (dir) => import(pathToFileURL(path.resolve(dir, "js/store.mjs")));
  const [base, head] = process.argv.slice(2);
  const sample = JSON.parse(fs.readFileSync(new URL("sample.json", import.meta.url), "utf8"));
  const found = compare(await load(base), await load(head), sample);
  console.log(found.length > 0 ? `断る理由:\n${found.join("\n")}` : "見本の記録は、そのまま残る");
  process.exitCode = found.length > 0 ? 1 : 0;
}
