// ヘッダーなしサーバーのページを開き、自動リロード後にエンジンが動くか確認する
const puppeteer = require("puppeteer-core");
const url = process.argv[2];
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage();
  page.on("console", (m) => console.log("[console]", m.text()));
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.goto(url);
  let text = "";
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    try {
      text = await page.$eval("#status", (e) => e.textContent);
      if (/完了|失敗/.test(text)) break;
    } catch (e) { /* リロード中は取れないことがある */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log("status:", text);
  try { console.log(await page.$eval("#report", (e) => e.textContent)); } catch (e) { console.log("report取得失敗", e.message); }
  await browser.close();
})().catch((e) => { console.error("ERR", e.message); process.exit(1); });
