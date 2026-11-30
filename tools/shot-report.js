const { chromium } = require("playwright");
const path = require("node:path");
const url = require("node:url").pathToFileURL(path.join(process.cwd(), "..", "docs", "report.html")).href;
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage({ viewport: { width: 900, height: 1250 } });
  await p.goto(url);
  await p.evaluate(() => { const h = document.querySelectorAll("h1")[2]; if (h) h.scrollIntoView(); });
  await p.waitForTimeout(500);
  await p.screenshot({ path: "report-check.png", type: "png" });
  await b.close();
  console.log("ok");
})();
