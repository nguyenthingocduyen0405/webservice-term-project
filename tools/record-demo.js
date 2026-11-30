/**
 * 시연 영상용 화면 녹화 (무음).
 *
 * 실제 Chrome 을 Playwright 로 구동하면서 화면을 녹화합니다.
 * 결과물은 해설이 없는 참고용 영상입니다. 제출용 영상은 이 화면 위에
 * docs/demo-script.md 의 대본대로 직접 설명을 입혀 촬영하세요.
 *
 * 준비:  docker compose up -d db / backend npm start / frontend npm run dev
 * 실행:  cd tools && npm run record
 * 결과:  docs/evidence/demo-video/*.webm
 */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const WEB = process.env.WEB_BASE || "http://localhost:5173";
const API = process.env.API_BASE || "http://127.0.0.1:8000";
const VIDEO_DIR = path.join(__dirname, "..", "docs", "evidence", "demo-video");
const PW = "password1234";

const M = {
  chobap: "신시가지 초밥 같이 드실 분",
  kalguksu: "모래내시장 칼국수 번개",
  pasta: "객사길 파스타 저녁 모임",
  bibimbap: "한옥마을 비빔밥 점심",
};

const log = (...a) => console.log("  ", ...a);

/** 실패했을 때도 반드시 닫아야 합니다. 브라우저가 열려 있으면 node 가 종료되지 않습니다. */
let browser;

async function main() {
  for (const f of (fs.existsSync(VIDEO_DIR) ? fs.readdirSync(VIDEO_DIR) : [])) {
    try { fs.unlinkSync(path.join(VIDEO_DIR, f)); } catch { /* 사용 중인 파일은 건너뛴다 */ }
  }
  fs.mkdirSync(VIDEO_DIR, { recursive: true });

  log("시연용 데이터를 준비합니다...");
  execFileSync("node", [path.join(__dirname, "demo-setup.js")], { stdio: "inherit" });

  // 기본은 창을 띄워서(headed) 돌립니다. 녹화되는 과정을 눈으로 보면서 확인할 수 있고,
  // 나중에 이 영상에 해설을 입힐 때 어디서 무슨 일이 일어나는지 미리 알 수 있습니다.
  // 창 없이 조용히 돌리려면: HEADLESS=1 npm run record
  const headless = process.env.HEADLESS === "1";
  log(headless ? "headless 모드로 녹화합니다." : "창을 띄워 녹화합니다. 화면에 Chrome 창이 나타납니다.");
  browser = await chromium.launch({ channel: "chrome", headless, slowMo: 140 });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    locale: "ko-KR",
    recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
  });
  ctx.setDefaultTimeout(20_000);
  const page = await ctx.newPage();

  const btn = (name) => page.getByRole("button", { name, exact: true });
  const row = (name) => page.locator("table tbody tr", { hasText: name });
  const beat = (ms = 1800) => page.waitForTimeout(ms);

  async function login(email, who) {
    await btn("로그인").click();
    await beat(900);
    await page.fill("#email", email);
    await page.fill("#password", PW);
    await beat(700);
    await page.locator("form button.primary").click();
    await page.waitForSelector(".nav .meta");
    log(`로그인: ${who}`);
    await beat();
  }

  async function logout() {
    await btn("로그아웃").click();
    await page.waitForSelector(".list-item");
    await beat(1200);
  }

  async function open(title) {
    await btn("모임 목록").click();
    await page.waitForSelector(".list-item");
    await beat(900);
    await page.locator(".list-item", { hasText: title }).first().click();
    await page.waitForSelector("section.card h2");
    await beat();
  }

  // ── 1. 서비스 소개: 공개 목록과 검색 ───────────────────────────
  log("1. 공개 목록과 검색");
  await page.goto(WEB);
  await page.waitForSelector(".list-item");
  await beat(2600);

  await page.fill('input[type="search"]', "초밥");
  await beat(2200);
  await page.fill('input[type="search"]', "");
  await beat(1600);

  // ── 2. 정상 흐름: 신청 ─────────────────────────────────────────
  log("2. 준호가 파스타 모임에 신청");
  await login("junho@jbnu.ac.kr", "준호(신청자)");
  await open(M.pasta);
  await page.fill("#msg", "파스타 좋아합니다!");
  await beat(1400);
  await btn("참가 신청").click();
  await page.waitForSelector(".alert.success");
  await beat(2600);

  await btn("내 신청").click();
  await page.waitForSelector("table tbody tr");
  await beat(2400);

  // ── 3. 정상 흐름: 주최자 승인 ──────────────────────────────────
  log("3. 서연(주최자)이 승인");
  await logout();
  await login("seoyeon@jbnu.ac.kr", "서연(파스타 모임 주최자)");
  await open(M.pasta);
  await beat(2200);
  await row("준호").getByRole("button", { name: "승인" }).click();
  await page.waitForSelector(".alert.success");
  await beat(2800);

  // ── 4. 예외 ①: 마지막 한 자리 ─────────────────────────────────
  log("4. 정원 마지막 한 자리 (도윤의 정원 1명 모임)");
  await logout();
  await login("doyun@jbnu.ac.kr", "도윤(정원 1명 모임 주최자)");
  await open(M.bibimbap);
  await beat(2600); // 대기 2건이 보인다
  await row("민지").getByRole("button", { name: "승인" }).click();
  await page.waitForSelector(".alert.success");
  await beat(2600); // 승인 1/1, 자동 마감
  await row("준호").getByRole("button", { name: "승인" }).click();
  await page.waitForSelector(".alert.error");
  await beat(3400); // "정원이 마감되어 승인할 수 없습니다."

  // ── 5. 예외 ②: 취소한 신청의 승인 ─────────────────────────────
  //   주최자가 명단을 "열어 둔 사이" 신청자가 취소하는 상황이어야 하므로
  //   창(컨텍스트)이 두 개 필요합니다. 주최자 화면은 별도 영상 파일로 저장됩니다.
  //   (화면을 새로 고친 뒤에는 승인 버튼이 비활성화되어 이 상황을 재현할 수 없습니다.)
  log("5. 취소 후 승인 거부 — 주최자 창을 먼저 열어 둔다");
  await logout();
  await login("junho@jbnu.ac.kr", "준호");
  await open(M.chobap);
  await beat(1600);

  const ownerCtx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    locale: "ko-KR",
    recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
  });
  ownerCtx.setDefaultTimeout(20_000);
  const owner = await ownerCtx.newPage();
  const oBtn = (name) => owner.getByRole("button", { name, exact: true });

  await owner.goto(WEB);
  await oBtn("로그인").click();
  await owner.fill("#email", "minji@jbnu.ac.kr");
  await owner.fill("#password", PW);
  await owner.locator("form button.primary").click();
  await owner.waitForSelector(".nav .meta");
  await oBtn("모임 목록").click();
  await owner.waitForSelector(".list-item");
  await owner.locator(".list-item", { hasText: M.chobap }).first().click();
  await owner.waitForSelector("section.card h2");
  await owner.waitForTimeout(2200); // 준호가 "승인 대기" 로 보이는 상태

  log("   준호가 다른 창에서 취소합니다...");
  await btn("신청 취소").click();
  await page.waitForSelector(".alert.success");
  await beat(2600);

  log("   주최자 화면에서 승인을 누릅니다 (거부되어야 함)...");
  await owner
    .locator("table tbody tr", { hasText: "준호" })
    .getByRole("button", { name: "승인" })
    .click();
  await owner.waitForSelector(".alert.error");
  await owner.waitForTimeout(3600); // "현재 신청 상태(CANCELED)에서는 ..."
  await ownerCtx.close(); // 주최자 화면 영상 저장

  // ── 6. 예외 ③: 마감 시각 경과 ─────────────────────────────────
  //   칼국수 모임의 주최자는 준호이므로, 준호로는 신청 버튼 자체가 없습니다
  //   ("본인이 만든 모임입니다"). 신청자가 될 수 있는 서연으로 바꿔서 시연합니다.
  log("6. 마감 경과");
  await logout();
  await login("seoyeon@jbnu.ac.kr", "서연");
  await open(M.kalguksu);
  await beat(1800);
  await btn("참가 신청").click();
  await page.waitForSelector(".alert.error");
  await beat(3200); // "신청 마감 시각이 지났습니다."

  // ── 7. API 문서 ───────────────────────────────────────────────
  log("7. Swagger UI");
  await page.goto(API + "/api-docs/");
  await page.waitForSelector(".opblock");
  await beat(2600);
  await page.locator(".opblock", { hasText: "/applications/{id}/approve" }).first().click();
  await beat(3600);

  await ctx.close(); // 영상은 여기서 저장된다
  await browser.close();

  const files = fs.readdirSync(VIDEO_DIR).filter((f) => f.endsWith(".webm"));
  console.log(`\n녹화 완료: ${files.map((f) => path.join("docs/evidence/demo-video", f)).join(", ")}`);
}

main().catch(async (err) => {
  console.error("녹화 실패:", err.message.split("\n")[0]);
  // 브라우저를 닫지 않으면 node 가 계속 떠 있습니다(지난번 멈춘 원인).
  try {
    if (browser) await browser.close();
  } catch { /* 이미 닫혔으면 무시 */ }
  process.exit(1);
});
