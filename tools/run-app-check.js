// アプリを Chrome で通しで確かめる。
//   node run-app-check.js            手元のファイルを確かめる
//   node run-app-check.js <URL>      公開ページを確かめる
//   ONLY=文字 node run-app-check.js  名前にその文字を含む確認だけ
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const assert = require("assert/strict");
const puppeteer = require("puppeteer-core");

const checks = [];
const check = (name, run) => checks.push({ name, run });

async function open(context, url) {
  const page = await context.newPage();
  page.problems = [];
  page.on("pageerror", (e) => page.problems.push(e.message));
  await page.setViewport({ width: 375, height: 553 });
  await page.goto(url);
  await ready(page);
  return page;
}
// 初回は Service Worker のために自動で読み直される
async function ready(page) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    if (await page.evaluate(() => crossOriginIsolated && !!document.querySelector("#app")?.dataset.screen).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("アプリが始まらない");
}
const tap = async (page, selector) => { await page.waitForSelector(selector, { timeout: 5000 }); await page.$eval(selector, (e) => e.click()); };
const sq = (s) => `[data-sq="${s}"]`;
const list = (page, selector) => page.$$eval(selector, (es) => es.map((e) => e.dataset.sq));

check("盤: 駒を選ぶと行き先が出る", async ({ context, url }) => {
  const page = await open(context, url);
  await tap(page, sq("7g"));
  assert.deepEqual(await list(page, ".dest"), ["7f"]);
  await tap(page, sq("7f"));
  assert.deepEqual(await list(page, ".to"), ["7f"]);
});
check("盤: 相手の駒は選べない", async ({ context, url }) => {
  const page = await open(context, url);
  await tap(page, sq("3c"));
  assert.deepEqual(await list(page, ".sel, .dest"), []);
});
check("盤: 1マス40px", async ({ context, url }) => {
  const page = await open(context, url);
  const box = await page.$eval(sq("5e"), (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  assert.deepEqual(box, [40, 40]);
});

// 読み直しが Service Worker の準備より早いと、設定が付かないまま止まることがあった
check("起動: 初めて開いても必ず始まる", async ({ browser, url }) => {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let i = 0; i < 6; i++) {
      const context = await browser.createBrowserContext();
      await open(context, url);
      await context.close();
    }
  }));
});

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

(async () => {
  let url = process.argv[2], server;
  if (!url) {
    const port = await freePort();
    server = spawn(process.execPath, [path.join(__dirname, "serve-noheaders.js"), path.join(__dirname, ".."), String(port)]);
    await new Promise((resolve) => server.stdout.once("data", resolve));
    url = `http://localhost:${port}/`;
  }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new" });
  let failed = 0;
  const todo = checks.filter((c) => c.name.includes(process.env.ONLY || ""));
  // エンジンを使う確認が多いので、同時に走らせるのは3つまで
  await Promise.all([0, 1, 2].map(async () => {
    for (let c; (c = todo.shift());) {
      const context = await browser.createBrowserContext();
      const t = Date.now();
      try {
        await c.run({ browser, context, url });
        for (const p of await context.pages()) assert.deepEqual(p.problems ?? [], []);
        console.log(`ok   ${c.name} (${Date.now() - t}ms)`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${c.name}\n     ${e.message.split("\n").slice(0, 12).join("\n     ")}`);
      }
      await context.close();
    }
  }));
  await browser.close();
  server?.kill();
  console.log(failed ? `${failed}件 失敗` : "全部 OK");
  process.exitCode = failed ? 1 : 0;
})();
