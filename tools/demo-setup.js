/**
 * 시연(영상 촬영)용 데이터 준비.
 *
 *   cd tools && npm run demo
 *
 * 하는 일:
 *   1) DB 를 예시 데이터 상태로 초기화
 *   2) 정원 1명 모임(한옥마을 비빔밥)에 민지·준호의 대기 신청 2건을 만든다
 *      → 영상에서 "마지막 한 자리" 장면을 바로 찍을 수 있습니다.
 *   3) 칼국수 모임의 마감 시각을 1분 전으로 돌린다
 *      → "마감 경과" 장면을 바로 찍을 수 있습니다.
 *
 * 주의: 준호의 초밥 모임 신청(대기)은 시드에 이미 있으므로 그대로 둡니다.
 *       영상에서 준호가 직접 취소 → 민지가 승인 시도하는 장면에 씁니다.
 */
const { execFileSync } = require("node:child_process");
const path = require("node:path");

const API = process.env.API_BASE || "http://127.0.0.1:8000";
const PW = "password1234";

const sql = (statement) =>
  execFileSync(
    "docker",
    ["exec", "-i", "meetup-db", "psql", "-U", "meetup", "-d", "meetup", "-c", statement],
    { encoding: "utf8" }
  ).trim();

async function login(email) {
  const res = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PW }),
  });
  if (!res.ok) throw new Error(`로그인 실패(${email}): ${res.status}`);
  return (await res.json()).token;
}

async function findMeetingId(titleLike) {
  const res = await fetch(`${API}/api/meetings?search=${encodeURIComponent(titleLike)}&limit=1`);
  const data = await res.json();
  if (!data.items.length) throw new Error(`모임을 찾지 못했습니다: ${titleLike}`);
  return data.items[0].id;
}

async function apply(token, meetingId) {
  const res = await fetch(`${API}/api/meetings/${meetingId}/applications`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(`신청 실패: ${JSON.stringify(await res.json())}`);
}

async function main() {
  console.log("  [demo] DB 초기화...");
  execFileSync("npm", ["run", "db:reset"], {
    cwd: path.join(__dirname, "..", "backend"),
    stdio: "ignore",
    shell: true,
  });

  console.log("  [demo] 정원 1명 모임에 대기 신청 2건 생성...");
  const bibimbap = await findMeetingId("비빔밥");
  await apply(await login("minji@jbnu.ac.kr"), bibimbap);
  await apply(await login("junho@jbnu.ac.kr"), bibimbap);

  console.log("  [demo] 칼국수 모임의 마감 시각을 1분 전으로 변경...");
  sql("UPDATE meetings SET deadline_at = now() - interval '1 minute' WHERE title LIKE '모래내시장%'");

  console.log("  [demo] 준비 완료");
  console.log("     · 한옥마을 비빔밥(정원 1) — 민지·준호 대기 중  → 마지막 한 자리 장면");
  console.log("     · 신시가지 초밥 — 준호 대기 중                 → 취소 후 승인 장면");
  console.log("     · 모래내시장 칼국수 — 마감 경과                → 마감 경과 장면");
}

main().catch((err) => {
  console.error("  [demo] 실패:", err.message);
  process.exitCode = 1;
});
