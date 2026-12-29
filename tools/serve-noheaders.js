// ヘッダーを一切付けない静的サーバー(GitHub Pages相当)。動作確認用。
// 環境変数 SYNC_URL があれば、記録の受付のアドレスだけを差し替えて返す。
const http = require("http");
const fs = require("fs");
const path = require("path");
const root = path.resolve(process.argv[2]);
const port = Number(process.argv[3] || 8081);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm", ".mjs": "text/javascript", ".css": "text/css; charset=utf-8", ".md": "text/plain; charset=utf-8" };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
  if (process.env.SYNC_URL && ["config.mjs", "index.html"].includes(path.basename(f))) {
    return res.end(fs.readFileSync(f, "utf8").replaceAll("https://shogi-records.pages.dev", new URL(process.env.SYNC_URL).origin));
  }
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log("listening", port));
