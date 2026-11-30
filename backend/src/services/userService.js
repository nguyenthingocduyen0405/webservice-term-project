/**
 * 회원가입 · 로그인.
 * 비밀번호는 평문으로 저장하지 않고 bcrypt 해시로만 보관합니다.
 */
const { query } = require("../db");
const { ERRORS } = require("../errors");
const v = require("../validate");
const { hashPassword, verifyPassword, signToken } = require("../auth");

const UNIQUE_VIOLATION = "23505";

function publicUser(row) {
  return {
    id: Number(row.id),
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

async function signup(body) {
  const email = v.requireEmail(body.email);
  const password = v.requirePassword(body.password);
  const name = v.requireString(body.name, "이름", { max: 40 });

  const passwordHash = await hashPassword(password);
  try {
    const result = await query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'USER') RETURNING *`,
      [email, passwordHash, name]
    );
    const user = publicUser(result.rows[0]);
    return { user, token: signToken(user) };
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) throw ERRORS.DUPLICATE_EMAIL();
    throw err;
  }
}

async function login(body) {
  const email = v.requireEmail(body.email);
  const password = v.requireString(body.password, "비밀번호", { max: 72 });

  const result = await query("SELECT * FROM users WHERE email = $1", [email]);
  const row = result.rows[0];

  // 이메일이 없는 경우와 비밀번호가 틀린 경우를 구분해서 알려 주지 않습니다.
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw ERRORS.UNAUTHENTICATED("이메일 또는 비밀번호가 올바르지 않습니다.");
  }

  const user = publicUser(row);
  return { user, token: signToken(user) };
}

async function getMe(actor) {
  const result = await query("SELECT * FROM users WHERE id = $1", [actor.id]);
  if (!result.rows[0]) throw ERRORS.NOT_FOUND("사용자를 찾을 수 없습니다.");
  return publicUser(result.rows[0]);
}

module.exports = { signup, login, getMe, publicUser };
