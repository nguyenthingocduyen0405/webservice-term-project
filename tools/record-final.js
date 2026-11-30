/**
 * 제출용 시연 영상 녹화 (JCloud 배포본, 자막 포함).
 *
 *   cd tools
 *   DEMO_PW='<배포본 시연 비밀번호>' SSH_KEY=~/key.pem node record-final.js
 *
 * 하는 일
 *   1) 배포 서버(SSH)에서 DB 를 시연용 상태로 준비
 *      - 정원 1명 모임에 대기 2건, 칼국수 모임 마감 경과, 초밥 모임에 준호 대기
 *   2) 실제 Chrome 으로 배포 주소에 접속해 정상 흐름과 대표 예외를 녹화
 *   3) 규칙을 검사하는 코드(decide)와 배포 서버 DB 조회 결과를 화면으로 보여 주며 녹화
 *   4) 내레이션 자막을 시간에 맞춰 SRT 로 만들고, ffmpeg 로 영상에 입혀 mp4 로 저장
 *   5) 배포 DB 를 깨끗한 예시 데이터로 되돌림
 *
 * 결과
 *   docs/evidence/demo-video/final-raw.webm      자막 없는 원본
 *   docs/evidence/demo-video/final-subtitles.srt 자막(더빙 대본 겸용)
 *   docs/evidence/demo-video/final.mp4           자막을 입힌 영상
 *
 * 자막은 읽는 속도에 맞춰 길이를 잡았습니다. 자막을 보며 그대로 읽으면 더빙이 영상과 맞습니다.
 */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const WEB = process.env.WEB_BASE || "http://s.jedutools.io:23101";
const PW = process.env.DEMO_PW;
const SSH_KEY = process.env.SSH_KEY || path.join(os.homedir(), "seungyeon-202410034.pem");
const SSH = ["-i", SSH_KEY, "-p", "13101", "-o", "BatchMode=yes", "ubuntu@s.jedutools.io"];
const OUT = path.join(__dirname, "..", "docs", "evidence", "demo-video");
const SRC = path.join(__dirname, "..", "backend", "src", "services", "applicationService.js");

if (!PW) {
  console.error("DEMO_PW 환경변수(배포본 시연 계정 비밀번호)가 필요합니다.");
  process.exit(1);
}

const M = {
  chobap: "신시가지 초밥 같이 드실 분",
  kalguksu: "모래내시장 칼국수 번개",
  pasta: "객사길 파스타 저녁 모임",
  bibimbap: "한옥마을 비빔밥 점심",
};

const log = (...a) => console.log("  ", ...a);
const ssh = (cmd) => execFileSync("ssh", [...SSH, cmd], { encoding: "utf8" });
const psql = (sql) =>
  ssh(`sudo -u postgres psql -d meetup -P pager=off -c ${JSON.stringify(sql).replace(/\$/g, "\\$")}`);
const reseed = () =>
  ssh(`cd ~/term-project/backend && SEED_PASSWORD='${PW}' SEED_SHIFT_DAYS=40 npm run -s db:reset >/dev/null && echo reseeded`);

// ── API 도우미 (시연 데이터 준비와 "다른 기기에서의 취소" 장면용) ──────────
async function api(method, url, token, body) {
  const res = await fetch(WEB + "/api" + url, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const tokenOf = async (email) => (await api("POST", "/auth/login", null, { email, password: PW })).token;
const meetingId = async (title) =>
  (await api("GET", `/meetings?search=${encodeURIComponent(title.split(" ")[1])}&limit=5`)).items
    .find((m) => m.title === title).id;

async function prepare() {
  log("배포 DB 를 시연용 상태로 준비합니다...");
  log(reseed().trim());
  const bib = await meetingId(M.bibimbap);
  await api("POST", `/meetings/${bib}/applications`, await tokenOf("minji@jbnu.ac.kr"), {});
  await api("POST", `/meetings/${bib}/applications`, await tokenOf("junho@jbnu.ac.kr"), {});
  psql("UPDATE meetings SET deadline_at = now() - interval '1 minute' WHERE title LIKE '모래내시장%'");
  log("준비 완료: 비빔밥 대기 2건, 칼국수 마감 경과, 초밥 준호 대기");
}

// ── 자막 ────────────────────────────────────────────────────────────
const subs = [];
let t0 = 0;
/** 자막을 띄우고 읽는 데 걸리는 시간만큼 기다립니다. 다른 동작과 Promise.all 로 겹쳐 쓸 수 있습니다. */
function say(text) {
  const chars = text.replace(/\s/g, "").length;
  const ms = Math.max(2000, Math.round((chars / 6.6) * 1000) + 400);
  subs.push({ start: Date.now() - t0, text });
  return new Promise((r) => setTimeout(r, ms));
}
const fmt = (ms) => {
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor(ms / 60000) % 60).padStart(2, "0");
  const s = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  return `${h}:${m}:${s},${String(ms % 1000).padStart(3, "0")}`;
};
function writeSrt(file, totalMs) {
  const lines = subs.map((s, i) => {
    const end = Math.min(i + 1 < subs.length ? subs[i + 1].start - 80 : totalMs, s.start + 9000);
    return `${i + 1}\n${fmt(s.start)} --> ${fmt(end)}\n${s.text}\n`;
  });
  fs.writeFileSync(file, lines.join("\n"), "utf8");
}

// ── 코드 화면과 터미널 화면 ─────────────────────────────────────────
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 한 줄을 주석, 문자열, 나머지로 나눈 뒤 각각 이스케이프해서 색을 입힙니다. */
function highlight(line) {
  const ci = line.indexOf("//");
  const code = ci >= 0 ? line.slice(0, ci) : line;
  const comment = ci >= 0 ? line.slice(ci) : "";
  const parts = code.split(/("[^"]*")/g).map((seg, i) =>
    i % 2 === 1
      ? `<span class="s">${esc(seg)}</span>`
      : esc(seg).replace(/\b(async|function|return|await|const|if|throw|new)\b/g, '<span class="k">$1</span>'));
  return parts.join("") + (comment ? `<span class="c">${esc(comment)}</span>` : "");
}

function codeHtml(from, to) {
  const lines = fs.readFileSync(SRC, "utf8").split(/\r?\n/);
  const rows = [];
  for (let n = from; n <= to; n++) {
    const t = highlight(lines[n - 1] || "");
    rows.push(`<div class="ln" id="L${n}"><span class="no">${n}</span><span class="tx">${t || " "}</span></div>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#1e1e1e;color:#d4d4d4;font:16px/1.55 Consolas,"Malgun Gothic",monospace}
    .bar{background:#2d2d2d;color:#ccc;padding:8px 16px;font:14px "Malgun Gothic",sans-serif;position:sticky;top:0;z-index:2}
    .bar b{color:#fff}
    .wrap{padding:10px 0 400px}
    .ln{display:flex;white-space:pre;padding:0 16px;transition:background .3s}
    .no{width:44px;color:#858585;text-align:right;margin-right:18px;flex:none}
    .k{color:#569cd6}.s{color:#ce9178}.c{color:#6a9955}
    .hl{background:#3a3d41;box-shadow:inset 4px 0 0 #f0c674}
    .dim .ln:not(.hl){opacity:.45}
  </style></head><body><div class="bar"><b>backend/src/services/applicationService.js</b> &nbsp; decide() : 승인·거절 처리</div>
  <div class="wrap" id="w">${rows.join("")}</div></body></html>`;
}

function termHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#0c0c0c;color:#e5e5e5;font:16px/1.45 Consolas,"Malgun Gothic",monospace}
    .bar{background:#2d2d2d;color:#ccc;padding:8px 16px;font:14px "Malgun Gothic",sans-serif}
    pre{margin:0;padding:14px 18px;white-space:pre-wrap}
    .p{color:#16c60c}.q{color:#f9f1a5}
  </style></head><body><div class="bar">ubuntu@seu-web-design (JCloud 배포 서버) : PostgreSQL 16</div><pre id="t"></pre></body></html>`;
}

// ── 녹화 ────────────────────────────────────────────────────────────
let browser;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const rawDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetup-rec-"));
  await prepare();

  browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADLESS === "1", slowMo: 120 });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    locale: "ko-KR",
    recordVideo: { dir: rawDir, size: { width: 1280, height: 720 } },
  });
  ctx.setDefaultTimeout(20_000);
  const page = await ctx.newPage();
  t0 = Date.now();

  const btn = (name) => page.getByRole("button", { name, exact: true });
  const row = (name) => page.locator("table tbody tr", { hasText: name });
  const wait = (ms) => page.waitForTimeout(ms);

  /** 알림이 뜨면 화면 위쪽(자막에 가리지 않는 곳)으로 스크롤합니다. */
  async function showAlert(kind) {
    const el = page.locator(`.alert.${kind}`).first();
    await el.waitFor();
    await el.evaluate((n) => {
      const y = n.getBoundingClientRect().top + window.scrollY - 140;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    });
    await wait(300);
  }

  async function login(email) {
    await btn("로그인").click();
    await page.fill("#email", email);
    await page.fill("#password", PW);
    await page.locator("form button.primary").click();
    await page.waitForSelector(".nav .meta");
    await wait(500);
  }
  async function logout() {
    await btn("로그아웃").click();
    await page.waitForSelector(".list-item");
  }
  async function open(title) {
    await btn("모임 목록").click();
    await page.waitForSelector(".list-item");
    await page.locator(".list-item", { hasText: title }).first().click();
    await page.waitForSelector("section.card h2");
    await wait(400);
  }

  // 0. 소개 ───────────────────────────────────────────────
  log("0. 소개");
  await page.goto(WEB);
  await page.waitForSelector(".list-item");
  await say("웹서비스설계 Term Project, 202410034 승연입니다.");
  await say("'같이 먹을래?'는 학생이 맛집 모임을 열고, 신청을 받아 주최자가 정원 안에서 승인하는 서비스입니다.");
  await Promise.all([
    say("JCloud 배포 주소로 시연합니다. 로그인 없이도 목록과 남은 자리를 볼 수 있습니다."),
    (async () => {
      await wait(1500);
      await page.fill('input[type="search"]', "초밥");
      await wait(2000);
      await page.fill('input[type="search"]', "");
    })(),
  ]);

  // 1. 정상 흐름 ───────────────────────────────────────────
  log("1. 정상 흐름");
  await Promise.all([
    say("먼저 정상 흐름입니다. 준호로 로그인해 파스타 모임에 신청합니다."),
    (async () => {
      await login("junho@jbnu.ac.kr");
      await open(M.pasta);
      await page.fill("#msg", "파스타 좋아합니다!");
    })(),
  ]);
  await btn("참가 신청").click();
  await showAlert("success");
  await say("접수되면 '승인 대기' 상태가 되고, 다음 단계를 안내합니다.");
  await Promise.all([
    say("이 모임의 주최자인 서연으로 로그인하면 신청 명단이 보입니다."),
    (async () => {
      await logout();
      await login("seoyeon@jbnu.ac.kr");
      await open(M.pasta);
    })(),
  ]);
  await say("명단은 주최자에게만 보이고, 다른 사람이 요청하면 서버가 403으로 막습니다.");
  await row("준호").getByRole("button", { name: "승인" }).click();
  await showAlert("success");
  await say("승인하면 '참가 승인'으로 바뀌고 승인 인원이 올라갑니다.");

  // 2. 예외 ① 정원 ──────────────────────────────────────────
  log("2. 예외 ① 정원");
  await Promise.all([
    say("예외 첫 번째, 마지막 한 자리입니다. 정원 1명 모임에 대기 신청이 2건 있습니다."),
    (async () => {
      await logout();
      await login("doyun@jbnu.ac.kr");
      await open(M.bibimbap);
    })(),
  ]);
  await row("민지").getByRole("button", { name: "승인" }).click();
  await showAlert("success");
  await say("민지를 승인하면 승인 1/1명, 남은 자리 0이 되고 모임이 자동으로 마감됩니다.");
  await row("준호").getByRole("button", { name: "승인" }).click();
  await showAlert("error");
  await say("이어서 준호를 승인하면 '정원이 마감되어 승인할 수 없습니다'로 거부되고, 준호는 대기 상태 그대로입니다.");

  // 3. 예외 ② 취소 후 승인 ───────────────────────────────────
  log("3. 예외 ② 취소 후 승인");
  await Promise.all([
    say("두 번째, 취소된 신청의 승인입니다. 주최자 민지의 화면에는 준호가 아직 '승인 대기'로 보입니다."),
    (async () => {
      await logout();
      await login("minji@jbnu.ac.kr");
      await open(M.chobap);
    })(),
  ]);
  // 준호가 "다른 기기에서" 취소한다. 민지 화면은 새로 고치지 않는다.
  const jt = await tokenOf("junho@jbnu.ac.kr");
  const mine = await api("GET", "/me/applications", jt);
  const target = mine.items.find((a) => a.meetingTitle === M.chobap);
  await api("DELETE", `/applications/${target.id}`, jt);
  await say("이 화면을 열어 둔 사이, 준호가 다른 기기에서 신청을 취소했습니다.");
  await row("준호").getByRole("button", { name: "승인" }).click();
  await showAlert("error");
  await say("그대로 승인을 누르면, 서버가 저장된 상태를 다시 읽어 CANCELED 이므로 거부합니다.");

  // 4. 예외 ③ 마감 경과 ─────────────────────────────────────
  log("4. 예외 ③ 마감 경과");
  await Promise.all([
    say("세 번째, 신청 마감 시각이 지난 모임입니다."),
    (async () => {
      await logout();
      await login("seoyeon@jbnu.ac.kr");
      await open(M.kalguksu);
    })(),
  ]);
  await btn("참가 신청").click();
  await showAlert("error");
  await say("신청하면 '신청 마감 시각이 지났습니다'로 거절됩니다. 기준은 브라우저가 아니라 DB의 서버 시각입니다.");

  // 5. 규칙을 검사하는 코드 ──────────────────────────────────
  log("5. 코드");
  await page.setContent(codeHtml(123, 181));
  const focus = async (from, to) => {
    await page.evaluate(([a, b]) => {
      document.getElementById("w").classList.add("dim");
      document.querySelectorAll(".ln").forEach((el) => {
        const n = Number(el.id.slice(1));
        el.classList.toggle("hl", n >= a && n <= b);
      });
      document.getElementById("L" + a).scrollIntoView({ block: "center", behavior: "smooth" });
    }, [from, to]);
    await wait(300);
  };
  await focus(123, 124);
  await say("방금 본 거부는 모두 서버의 decide 함수에서 나옵니다. 승인 처리 전체를 하나의 트랜잭션으로 묶습니다.");
  await focus(129, 130);
  await say("먼저 모임 행을 FOR UPDATE로 잠가, 같은 모임에 대한 요청이 차례로 처리되게 합니다.");
  await focus(132, 134);
  await say("R5, 그 모임의 주최자인지 확인합니다. 화면에서 버튼을 숨겨도 서버가 다시 검사합니다.");
  await focus(142, 146);
  await say("R4, 신청 상태를 화면 값이 아니라 잠근 뒤 다시 읽고, PENDING이 아니면 거부합니다.");
  await focus(148, 152);
  await say("R3, 잠금 안에서 승인 인원을 세므로 동시에 승인해도 정원을 넘지 않습니다.");
  await focus(164, 171);
  await say("정원이 차면 같은 트랜잭션에서 모임까지 마감하고, 중간에 실패하면 모두 되돌립니다. 테스트 T8로 확인했습니다.");

  // 6. DB 반영 ──────────────────────────────────────────────
  log("6. DB");
  const q1 =
    "SELECT m.title, m.capacity, m.status, " +
    "count(*) FILTER (WHERE a.status='APPROVED') AS approved, " +
    "count(*) FILTER (WHERE a.status='PENDING') AS pending " +
    "FROM meetings m LEFT JOIN applications a ON a.meeting_id = m.id " +
    "WHERE m.title LIKE '한옥마을%' GROUP BY m.id;";
  const q2 =
    "SELECT action, target_type AS target, before_status AS before, after_status AS after, reason " +
    "FROM audit_logs ORDER BY id DESC LIMIT 6;";
  const r1 = psql(q1).trimEnd();
  const r2 = psql(q2).trimEnd();
  await page.setContent(termHtml());
  const type = async (html) => page.evaluate((h) => { document.getElementById("t").innerHTML += h; window.scrollTo(0, 1e6); }, html);
  await type(`<span class="p">meetup=#</span> `);
  for (const chunk of q1.match(/.{1,24}/g)) { await type(esc(chunk)); await wait(60); }
  await type("\n" + esc(r1) + "\n\n");
  await say("JCloud 서버의 DB를 보면, 정원 1명 모임은 승인 1건, 대기 1건, 상태 CLOSED로 화면과 일치합니다.");
  await type(`<span class="p">meetup=#</span> `);
  for (const chunk of q2.match(/.{1,24}/g)) { await type(esc(chunk)); await wait(60); }
  await type("\n" + esc(r2) + "\n");
  await say("모든 상태 변경은 감사 로그에 남아, 누가 어떤 상태에서 어떤 상태로 바꿨는지 추적할 수 있습니다.");

  // 7. 마무리 ───────────────────────────────────────────────
  log("7. 마무리");
  await page.goto(WEB);
  await page.waitForSelector(".list-item");
  await say("중복·마감·정원·상태·권한, 다섯 가지 규칙을 서버에서 검사하고 자동 테스트 15건이 모두 통과했습니다. 감사합니다.");
  const total = Date.now() - t0;

  const video = page.video();
  await ctx.close();
  await browser.close();
  browser = null;

  const raw = path.join(OUT, "final-raw.webm");
  fs.copyFileSync(await video.path(), raw);
  const srt = path.join(OUT, "final-subtitles.srt");
  writeSrt(srt, total);
  log(`녹화 길이 ${(total / 1000).toFixed(1)}초, 자막 ${subs.length}개`);

  // 자막 입히기 (ffmpeg 는 상대 경로로 넘겨야 Windows 드라이브 문자 문제를 피합니다)
  log("자막을 입혀 mp4 로 저장합니다...");
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-i", "final-raw.webm",
    "-vf", "subtitles=final-subtitles.srt:force_style='FontName=Malgun Gothic,FontSize=20,PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,MarginV=18'",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "22", "-an",
    "final.mp4",
  ], { cwd: OUT, stdio: "inherit" });

  log("배포 DB 를 깨끗한 예시 데이터로 되돌립니다...");
  log(reseed().trim());
  console.log(`\n완료: docs/evidence/demo-video/final.mp4 (+ final-raw.webm, final-subtitles.srt)`);
}

main().catch(async (err) => {
  console.error("녹화 실패:", err.message.split("\n")[0]);
  try { if (browser) await browser.close(); } catch { /* 무시 */ }
  process.exit(1);
});
