/**
 * 데이터베이스 초기화 + 예시 데이터 투입.
 *
 *   npm run db:reset
 *
 * schema.sql 은 DROP 으로 시작하므로 몇 번을 실행해도 같은 결과가 됩니다.
 * 채점·시연용 계정은 README 와 LMS 제출란에 적습니다(저장소에는 비밀번호를 넣지 않습니다).
 */
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const fs = require("node:fs");
const path = require("node:path");
const { query, closePool } = require("../src/db");
const { hashPassword } = require("../src/auth");

const DEMO_PASSWORD = process.env.SEED_PASSWORD || "password1234";

const DEMO_USERS = [
  { email: "minji@jbnu.ac.kr", name: "민지", role: "USER" },
  { email: "junho@jbnu.ac.kr", name: "준호", role: "USER" },
  { email: "seoyeon@jbnu.ac.kr", name: "서연", role: "USER" },
  { email: "doyun@jbnu.ac.kr", name: "도윤", role: "USER" },
  { email: "admin@jbnu.ac.kr", name: "관리자", role: "ADMIN" },
];

// 배포본은 채점 기간까지 모집 중인 모임이 남아 있도록 SEED_SHIFT_DAYS 만큼 모든 시각을 뒤로 미룹니다.
const SHIFT_HOURS = Number(process.env.SEED_SHIFT_DAYS || 0) * 24;
const hoursFromNow = (h) => new Date(Date.now() + (h + SHIFT_HOURS) * 3600 * 1000);

async function main() {
  console.log("[reset] 스키마 적용 중...");
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  await query(schema);

  console.log("[reset] 예시 사용자 생성 중...");
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userIds = {};
  for (const u of DEMO_USERS) {
    const r = await query(
      "INSERT INTO users (email, password_hash, name, role) VALUES ($1,$2,$3,$4) RETURNING id",
      [u.email, passwordHash, u.name, u.role]
    );
    userIds[u.email] = Number(r.rows[0].id);
  }

  console.log("[reset] 예시 모임 생성 중...");
  const meetings = [
    {
      owner: "minji@jbnu.ac.kr",
      title: "신시가지 초밥 같이 드실 분",
      place: "전주 신시가지 초밥집",
      menu: "연어 초밥",
      description: "점심에 같이 초밥 먹어요. 1인 1메뉴입니다.",
      capacity: 3,
      meetAt: hoursFromNow(48),
      deadlineAt: hoursFromNow(24),
    },
    {
      owner: "junho@jbnu.ac.kr",
      title: "모래내시장 칼국수 번개",
      place: "모래내시장 칼국수",
      menu: "들깨칼국수",
      description: "비 오는 날 칼국수 어때요?",
      capacity: 2,
      meetAt: hoursFromNow(30),
      deadlineAt: hoursFromNow(12),
    },
    {
      owner: "seoyeon@jbnu.ac.kr",
      title: "객사길 파스타 저녁 모임",
      place: "객사길 파스타집",
      menu: "트러플 크림 파스타",
      description: "저녁 7시에 만나요.",
      capacity: 4,
      meetAt: hoursFromNow(72),
      deadlineAt: hoursFromNow(48),
    },
    {
      owner: "doyun@jbnu.ac.kr",
      title: "한옥마을 비빔밥 점심",
      place: "한옥마을 비빔밥",
      menu: "육회비빔밥",
      description: "관광객 없는 시간에 갑니다.",
      capacity: 1,
      meetAt: hoursFromNow(26),
      deadlineAt: hoursFromNow(6),
    },
  ];

  const meetingIds = [];
  for (const m of meetings) {
    const r = await query(
      `INSERT INTO meetings (owner_id, title, place, menu, description, meet_at, deadline_at, capacity)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [userIds[m.owner], m.title, m.place, m.menu, m.description, m.meetAt, m.deadlineAt, m.capacity]
    );
    meetingIds.push(Number(r.rows[0].id));
  }

  // 시연용 신청 몇 건 (대기 1건, 승인 1건)
  await query(
    "INSERT INTO applications (meeting_id, user_id, status, message) VALUES ($1,$2,'PENDING',$3)",
    [meetingIds[0], userIds["junho@jbnu.ac.kr"], "초밥 좋아합니다!"]
  );
  await query(
    "INSERT INTO applications (meeting_id, user_id, status, message, decided_at, decided_by) VALUES ($1,$2,'APPROVED',$3, now(), $4)",
    [meetingIds[0], userIds["seoyeon@jbnu.ac.kr"], "같이 가요", userIds["minji@jbnu.ac.kr"]]
  );

  console.log("\n[reset] 완료");
  console.log(`  사용자 ${DEMO_USERS.length}명 / 모임 ${meetingIds.length}건`);
  console.log(`  데모 계정 비밀번호: ${DEMO_PASSWORD}  (SEED_PASSWORD 환경변수로 변경 가능)`);
  console.log("  예: minji@jbnu.ac.kr (주최자) / junho@jbnu.ac.kr (신청자) / admin@jbnu.ac.kr (관리자)");
}

main()
  .catch((err) => {
    console.error("[reset] 실패:", err.message);
    process.exitCode = 1;
  })
  .finally(closePool);
