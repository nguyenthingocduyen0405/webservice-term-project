/**
 * 보고서용 화면 캡처.
 *
 * 실제 Chrome 을 Playwright 로 구동해, 정상 흐름과 대표 예외를 차례대로 재현하고
 * 캡처합니다. 사람이 브라우저에서 직접 조작하는 것과 같은 경로를 지나갑니다.
 *
 * 준비:
 *   docker compose up -d db
 *   cd backend && npm start          (다른 터미널)
 *   cd frontend && npm run dev       (다른 터미널)
 *
 * 실행:
 *   cd tools && npm run capture
 */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const WEB = process.env.WEB_BASE || "http://localhost:5173";
const API = process.env.API_BASE || "http://127.0.0.1:8000";
const OUT = path.join(__dirname, "..", "docs", "evidence");
const PW = "password1234";
const VIEWPORT = { width: 1280, height: 900 };

const USERS = {
  minji: "minji@jbnu.ac.kr",
  junho: "junho@jbnu.ac.kr",
  seoyeon: "seoyeon@jbnu.ac.kr",
  doyun: "doyun@jbnu.ac.kr",
};

const MEETINGS = {
  chobap: "신시가지 초밥 같이 드실 분", // 민지 · 정원 3
  kalguksu: "모래내시장 칼국수 번개", // 준호 · 정원 2
  pasta: "객사길 파스타 저녁 모임", // 서연 · 정원 4
  bibimbap: "한옥마을 비빔밥 점심", // 도윤 · 정원 1
};

const log = (...a) => console.log("  ", ...a);
let shotNo = 0;

async function shot(page, name) {
  shotNo += 1;
  const file = path.join(OUT, `${String(shotNo).padStart(2, "0")}-${name}.png`);
  await page.screenshot({ path: file });
  log(`캡처 ${path.basename(file)}`);
}

/** 버튼을 이름으로 누릅니다. */
const btn = (page, name) => page.getByRole("button", { name, exact: true });

/** 사용자마다 별도 컨텍스트를 써서 localStorage(토큰)를 분리합니다. */
async function loginAs(browser, email, who) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, locale: "ko-KR" });
  ctx.setDefaultTimeout(15_000);
  const page = await ctx.newPage();
  await page.goto(WEB);
  await btn(page, "로그인").click();
  await page.fill("#email", email);
  await page.fill("#password", PW);
  await page.locator("form button.primary").click();
  await page.waitForSelector(".nav .meta");
  log(`로그인: ${who}`);
  return { ctx, page };
}

/** 목록에서 제목으로 모임을 열고 상세가 뜰 때까지 기다립니다. */
async function openMeeting(page, title) {
  await btn(page, "모임 목록").click();
  await page.waitForSelector(".list-item");
  await page.locator(".list-item", { hasText: title }).first().click();
  await page.waitForSelector("section.card h2");
  await page.waitForTimeout(400); // 신청 상태 조회까지 기다린다
}

/** 신청 명단에서 특정 사람의 행을 집습니다. */
const row = (page, name) => page.locator("table tbody tr", { hasText: name });

/** DB 를 직접 준비해야 하는 경우(과거 마감 시각)에만 psql 을 씁니다. */
function sql(statement) {
  return execFileSync(
    "docker",
    ["exec", "-i", "meetup-db", "psql", "-U", "meetup", "-d", "meetup", "-c", statement],
    { encoding: "utf8" }
  ).trim();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) {
    if (f.endsWith(".png")) fs.unlinkSync(path.join(OUT, f));
  }

  log("DB 를 예시 데이터 상태로 되돌립니다...");
  execFileSync("npm", ["run", "db:reset"], {
    cwd: path.join(__dirname, "..", "backend"),
    stdio: "ignore",
    shell: true,
  });

  const browser = await chromium.launch({ channel: "chrome", headless: true });

  // ================================================================
  // 01~03 · 비로그인 공개 조회
  // ================================================================
  const anonCtx = await browser.newContext({ viewport: VIEWPORT, locale: "ko-KR" });
  anonCtx.setDefaultTimeout(15_000);
  const anon = await anonCtx.newPage();
  await anon.goto(WEB);
  await anon.waitForSelector(".list-item");
  await shot(anon, "public-list");

  await anon.fill('input[type="search"]', "칼국수");
  await anon.waitForTimeout(800); // 300ms 디바운스 + 응답
  await shot(anon, "search");

  await anon.fill('input[type="search"]', "");
  await anon.waitForTimeout(800);
  await openMeeting(anon, MEETINGS.pasta);
  await shot(anon, "detail-anonymous");

  // ================================================================
  // 04~07 · 신청 정상 흐름과 중복 신청 차단
  //   준호가 같은 모임 상세를 두 탭에 열어 둔 뒤 양쪽에서 신청합니다.
  // ================================================================
  const junho = await loginAs(browser, USERS.junho, "준호(신청자)");
  await shot(junho.page, "logged-in");

  await openMeeting(junho.page, MEETINGS.pasta);

  // 강의 시연 1 과 같은 상황: 같은 계정이 두 화면을 열어 둔 상태.
  // 별도 컨텍스트(별도 창)로 열어야 백그라운드 탭 제약 없이 실제 조작을 재현할 수 있습니다.
  const junhoB = await loginAs(browser, USERS.junho, "준호(화면 B)");
  const tabB = junhoB.page;
  await openMeeting(tabB, MEETINGS.pasta); // 신청 전 상태로 열어 둔다

  await junho.page.fill("#msg", "파스타 좋아합니다!");
  await shot(junho.page, "apply-form");

  await btn(junho.page, "참가 신청").click();
  await junho.page.waitForSelector(".alert.success");
  await shot(junho.page, "apply-success");

  log("두 번째 화면에서 같은 모임에 다시 신청합니다...");
  await btn(tabB, "참가 신청").click();
  await tabB.waitForSelector(".alert.error");
  await shot(tabB, "duplicate-blocked");
  await junhoB.ctx.close();

  // ================================================================
  // 08~09 · 주최자 화면에서 승인
  // ================================================================
  const minji = await loginAs(browser, USERS.minji, "민지(주최자)");
  await openMeeting(minji.page, MEETINGS.chobap);
  await shot(minji.page, "owner-applications");

  await row(minji.page, "준호").getByRole("button", { name: "승인" }).click();
  await minji.page.waitForSelector(".alert.success");
  await shot(minji.page, "owner-approved");

  // ================================================================
  // 10~11 · 마지막 한 자리 (도윤의 정원 1명 모임)
  // ================================================================
  log("정원 1명 모임에 두 명이 신청합니다...");
  await openMeeting(minji.page, MEETINGS.bibimbap);
  await btn(minji.page, "참가 신청").click();
  await minji.page.waitForSelector(".alert.success");

  await openMeeting(junho.page, MEETINGS.bibimbap);
  await btn(junho.page, "참가 신청").click();
  await junho.page.waitForSelector(".alert.success");

  const doyun = await loginAs(browser, USERS.doyun, "도윤(정원 1명 모임 주최자)");
  await openMeeting(doyun.page, MEETINGS.bibimbap);
  await shot(doyun.page, "capacity-two-pending");

  await row(doyun.page, "민지").getByRole("button", { name: "승인" }).click();
  await doyun.page.waitForSelector(".alert.success");
  log("정원이 찼습니다. 남은 대기자를 승인해 봅니다...");
  await row(doyun.page, "준호").getByRole("button", { name: "승인" }).click();
  await doyun.page.waitForSelector(".alert.error");
  await shot(doyun.page, "capacity-full-rejected");

  // ================================================================
  // 12~13 · 취소한 신청을 승인하려 할 때
  // ================================================================
  const seoyeon = await loginAs(browser, USERS.seoyeon, "서연(파스타 모임 주최자)");
  await openMeeting(seoyeon.page, MEETINGS.pasta); // 준호의 대기 신청이 보인다

  log("주최자가 명단을 열어 둔 사이, 준호가 신청을 취소합니다...");
  await openMeeting(junho.page, MEETINGS.pasta);
  await btn(junho.page, "신청 취소").click();
  await junho.page.waitForSelector(".alert.success");
  await shot(junho.page, "applicant-canceled");

  await row(seoyeon.page, "준호").getByRole("button", { name: "승인" }).click();
  await seoyeon.page.waitForSelector(".alert.error");
  await shot(seoyeon.page, "approve-after-cancel-rejected");

  // ================================================================
  // 14 · 마감 시각이 지난 모임에 신청
  // ================================================================
  log("칼국수 모임의 마감 시각을 1분 전으로 바꿉니다(경계 재현)...");
  sql("UPDATE meetings SET deadline_at = now() - interval '1 minute' WHERE title LIKE '모래내시장%'");

  await openMeeting(seoyeon.page, MEETINGS.kalguksu);
  await btn(seoyeon.page, "참가 신청").click();
  await seoyeon.page.waitForSelector(".alert.error");
  await shot(seoyeon.page, "deadline-passed");

  // ================================================================
  // 15 · 내 신청 목록
  // ================================================================
  await btn(junho.page, "내 신청").click();
  await junho.page.waitForSelector("table tbody tr");
  await shot(junho.page, "my-applications");

  // ================================================================
  // 16 · API 문서 (Swagger UI)
  // ================================================================
  const apiCtx = await browser.newContext({ viewport: VIEWPORT, locale: "ko-KR" });
  apiCtx.setDefaultTimeout(20_000);
  const apiPage = await apiCtx.newPage();
  await apiPage.goto(API + "/api-docs/");
  await apiPage.waitForSelector(".opblock");
  await apiPage.waitForTimeout(600);
  await shot(apiPage, "swagger");

  await browser.close();
  console.log(`\n완료: ${shotNo}장을 docs/evidence 에 저장했습니다.`);
}

main().catch((err) => {
  console.error("캡처 실패:", err.message);
  process.exitCode = 1;
});
