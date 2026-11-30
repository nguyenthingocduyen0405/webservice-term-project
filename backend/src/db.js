/**
 * PostgreSQL 연결과 트랜잭션 헬퍼.
 *
 * 업무 규칙 중 R3(정원)·R4(상태 재확인)는 "확인과 변경 사이에 다른 요청이 끼어들 수 있다"는
 * 문제(11주차)를 다뤄야 하므로, 반드시 withTransaction 안에서 행 잠금과 함께 실행합니다.
 */
const { Pool } = require("pg");

let pool;

function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL 환경변수가 없습니다. backend/.env 를 확인하세요.");
    }
    pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 10_000,
    });
    pool.on("error", (err) => console.error("[pg pool error]", err));
  }
  return pool;
}

/** 단건 질의. 트랜잭션이 필요 없을 때 사용합니다. */
function query(text, params) {
  return getPool().query(text, params);
}

/**
 * 하나의 트랜잭션으로 묶어 실행합니다.
 * 콜백이 예외를 던지면 ROLLBACK 되어, 일부만 저장되는 상태가 남지 않습니다.
 *
 *   await withTransaction(async (tx) => {
 *     await tx.query("UPDATE ...");
 *     await tx.query("UPDATE ...");
 *   });
 */
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("[rollback failed]", rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

/** 테스트에서 커넥션 풀을 닫을 때 사용합니다. */
async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

module.exports = { getPool, query, withTransaction, closePool };
