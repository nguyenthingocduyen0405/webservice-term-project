/**
 * 인증(누구인가)과 인증 미들웨어.
 *
 * 권한(무엇을 할 수 있는가)은 여기서 결정하지 않습니다.
 * "누가·어떤 대상·어떤 상태"는 대상 데이터를 함께 봐야 알 수 있으므로
 * services/ 안의 업무 규칙에서 판단합니다. (11주차 p.12)
 */
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { ERRORS } = require("./errors");

const BCRYPT_ROUNDS = 10;

function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET 이 없거나 너무 짧습니다(32자 이상). backend/.env 를 확인하세요.");
  }
  return secret;
}

const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);
const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

function signToken(user) {
  const ttl = Number(process.env.TOKEN_TTL || 3600);
  return jwt.sign(
    { sub: String(user.id), email: user.email, name: user.name, role: user.role },
    getSecret(),
    { expiresIn: ttl }
  );
}

function readToken(req) {
  const header = req.get("authorization") || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function decode(token) {
  try {
    const payload = jwt.verify(token, getSecret());
    return { id: Number(payload.sub), email: payload.email, name: payload.name, role: payload.role };
  } catch (err) {
    if (err.name === "TokenExpiredError") throw ERRORS.TOKEN_EXPIRED();
    throw ERRORS.UNAUTHENTICATED("토큰이 올바르지 않습니다.");
  }
}

/** 로그인이 반드시 필요한 API 앞에 둡니다. */
function requireAuth(req, _res, next) {
  try {
    const token = readToken(req);
    if (!token) throw ERRORS.UNAUTHENTICATED();
    req.user = decode(token);
    next();
  } catch (err) {
    next(err);
  }
}

/** 로그인해도, 안 해도 되는 API(목록·상세)에 둡니다. */
function optionalAuth(req, _res, next) {
  try {
    const token = readToken(req);
    req.user = token ? decode(token) : null;
  } catch {
    req.user = null; // 만료된 토큰이어도 공개 조회는 막지 않는다
  }
  next();
}

module.exports = { hashPassword, verifyPassword, signToken, requireAuth, optionalAuth };
