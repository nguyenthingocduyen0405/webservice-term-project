/**
 * 서버 실행 진입점.
 * 시작 시점에 필수 환경변수를 검사해, 잘못된 설정으로 뜨는 일을 막습니다.
 */
require("dotenv").config();

const { createApp } = require("./app");
const { query, closePool } = require("./db");

const PORT = Number(process.env.PORT || 8000);

function checkEnv() {
  const problems = [];
  if (!process.env.DATABASE_URL) problems.push("DATABASE_URL 이 없습니다.");
  const secret = process.env.JWT_SECRET || "";
  if (!secret) problems.push("JWT_SECRET 이 없습니다.");
  else if (secret.length < 32) problems.push("JWT_SECRET 이 너무 짧습니다(32자 이상 권장: 64자리 16진수).");
  else if (/^(change|example|secret|test)/i.test(secret)) problems.push("JWT_SECRET 이 예시 값입니다. 새 난수로 바꾸세요.");

  if (problems.length) {
    console.error("[설정 오류] backend/.env 를 확인하세요:");
    for (const p of problems) console.error("  - " + p);
    process.exit(1);
  }
  if (process.env.FAULT_INJECT) {
    console.warn(`[주의] FAULT_INJECT=${process.env.FAULT_INJECT} 가 켜져 있습니다. 테스트 전용 설정입니다.`);
  }
}

async function main() {
  checkEnv();

  try {
    const r = await query("SELECT now() AS now");
    console.log("[db] 연결 확인:", r.rows[0].now);
  } catch (err) {
    console.error("[db] 연결 실패:", err.message);
    console.error("      docker compose up -d db  로 데이터베이스를 먼저 띄우세요.");
    process.exit(1);
  }

  const server = createApp().listen(PORT, () => {
    console.log(`[server] http://127.0.0.1:${PORT}`);
    console.log(`[server] API 문서: http://127.0.0.1:${PORT}/api-docs`);
  });

  const shutdown = async (signal) => {
    console.log(`\n[server] ${signal} 수신, 종료합니다.`);
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
