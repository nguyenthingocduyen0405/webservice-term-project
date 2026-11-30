const { chromium } = require("playwright");
const WEB = "http://localhost:5173";
const PW = "password1234";

async function login(browser, email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  await p.goto(WEB);
  await p.getByRole("button", { name: "로그인", exact: true }).click();
  await p.fill("#email", email);
  await p.fill("#password", PW);
  await p.locator("form button.primary").click();
  await p.waitForSelector(".nav .meta");
  return p;
}
async function open(p) {
  await p.getByRole("button", { name: "모임 목록", exact: true }).click();
  await p.waitForSelector(".list-item");
  await p.locator(".list-item", { hasText: "객사길 파스타 저녁 모임" }).first().click();
  await p.waitForSelector("section.card h2");
  await p.waitForTimeout(500);
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const a = await login(browser, "junho@jbnu.ac.kr");
  const b = await login(browser, "junho@jbnu.ac.kr");   // 별도 컨텍스트 = 화면 B
  await open(a); await open(b);
  console.log("A 버튼:", await a.getByRole("button",{name:"참가 신청",exact:true}).count(),
              "/ B 버튼:", await b.getByRole("button",{name:"참가 신청",exact:true}).count());

  await a.getByRole("button", { name: "참가 신청", exact: true }).click();
  await a.waitForSelector(".alert.success");
  console.log("A 신청 성공:", (await a.locator(".alert.success").textContent()).trim());

  await b.getByRole("button", { name: "참가 신청", exact: true }).click({ timeout: 8000 });
  await b.waitForSelector(".alert.error", { timeout: 8000 });
  console.log("B 거절 메시지:", (await b.locator(".alert.error").textContent()).trim());
  await browser.close();
  console.log("OK");
})().catch((e) => { console.log("실패:", e.message.split("\n")[0]); process.exit(1); });
