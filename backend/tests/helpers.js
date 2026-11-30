/**
 * 테스트 공용 준비 코드.
 *
 * 실제 PostgreSQL 에 붙어서 돌립니다. 정원 동시 승인(R3)과 트랜잭션 롤백(T8)은
 * 가짜 DB로는 확인할 수 없기 때문입니다.
 *
 *   docker compose up -d db
 *   cd backend && npm test
 */
const fs = require("node:fs");
const path = require("node:path");

const BACKEND = path.join(__dirname, "..");
require("dotenv").config({ path: path.join(BACKEND, ".env") });

// 테스트용 기본값 — .env 에 값이 있으면 그 값을 씁니다.
process.env.JWT_SECRET = process.env.JWT_SECRET || "0".repeat(64);
process.env.TOKEN_TTL = process.env.TOKEN_TTL || "3600";

const { createApp } = require(path.join(BACKEND, "src", "app"));
const { query, closePool } = require(path.join(BACKEND, "src", "db"));

let server;
let baseUrl;

/** 테스트 서버를 임의 포트로 띄웁니다. */
async function startServer() {
  if (server) return baseUrl;
  await new Promise((resolve) => {
    server = createApp().listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  return baseUrl;
}

async function stopServer() {
  if (server) await new Promise((resolve) => server.close(resolve));
  server = undefined;
  await closePool();
}

/** 스키마를 다시 적용해 빈 상태로 되돌립니다. */
async function resetDatabase() {
  const schema = fs.readFileSync(path.join(BACKEND, "db", "schema.sql"), "utf8");
  await query(schema);
}

/** fetch 래퍼. 상태 코드와 본문을 함께 돌려줍니다. */
async function api(method, pathname, { token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`${baseUrl}/api${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let parsed = null;
  const text = await res.text();
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed };
}

/** 회원가입 후 토큰을 돌려줍니다. */
async function createUser(email, name) {
  const res = await api("POST", "/auth/signup", {
    body: { email, password: "password1234", name },
  });
  if (res.status !== 201) throw new Error(`회원가입 실패: ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user };
}

const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

/** 기본값이 채워진 모임을 만듭니다. */
async function createMeeting(token, overrides = {}) {
  const res = await api("POST", "/meetings", {
    token,
    body: {
      title: "테스트 모임",
      place: "전주 어딘가",
      menu: "칼국수",
      capacity: 2,
      meetAt: hoursFromNow(48),
      deadlineAt: hoursFromNow(24),
      ...overrides,
    },
  });
  if (res.status !== 201) throw new Error(`모임 생성 실패: ${JSON.stringify(res.body)}`);
  return res.body;
}

/** 마감 시각을 직접 바꿉니다(과거로 돌리는 것은 API로는 불가능하므로). */
async function setDeadline(meetingId, isoOrSql) {
  await query("UPDATE meetings SET deadline_at = $1::timestamptz WHERE id = $2", [isoOrSql, meetingId]);
}

module.exports = {
  startServer, stopServer, resetDatabase, api,
  createUser, createMeeting, setDeadline, hoursFromNow, query,
};
