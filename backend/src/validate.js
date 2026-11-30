/**
 * 입력 형식 검사와 방어적 파라미터 파싱.
 *
 * 9주차에서 다룬 "방어적 파싱 + 정렬 화이트리스트"를 그대로 가져와
 * 문자열을 SQL에 직접 넣지 않도록 사전 매핑합니다.
 *
 * 주의: 여기서 통과한다고 업무를 허용하는 것은 아닙니다.
 *       형식이 맞아도 자격은 없을 수 있습니다. (11주차 p.3)
 */
const { ERRORS } = require("./errors");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireString(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== "string") throw ERRORS.VALIDATION(`${field}은(는) 문자열이어야 합니다.`, { field });
  const trimmed = value.trim();
  if (trimmed.length < min) throw ERRORS.VALIDATION(`${field}을(를) 입력해 주세요.`, { field });
  if (trimmed.length > max) throw ERRORS.VALIDATION(`${field}은(는) ${max}자 이하여야 합니다.`, { field });
  return trimmed;
}

function optionalString(value, field, { max = 2000 } = {}) {
  if (value === undefined || value === null || value === "") return null;
  return requireString(value, field, { min: 1, max });
}

function requireEmail(value) {
  const email = requireString(value, "이메일", { max: 254 }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw ERRORS.VALIDATION("이메일 형식이 올바르지 않습니다.", { field: "email" });
  return email;
}

function requirePassword(value) {
  const pw = requireString(value, "비밀번호", { min: 8, max: 72 });
  return pw;
}

function requireInt(value, field, { min, max } = {}) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isInteger(n)) throw ERRORS.VALIDATION(`${field}은(는) 정수여야 합니다.`, { field });
  if (min !== undefined && n < min) throw ERRORS.VALIDATION(`${field}은(는) ${min} 이상이어야 합니다.`, { field });
  if (max !== undefined && n > max) throw ERRORS.VALIDATION(`${field}은(는) ${max} 이하여야 합니다.`, { field });
  return n;
}

/** ISO 8601 문자열을 Date 로. 타임존이 없으면 거절합니다(경계 판단이 흐려지므로). */
function requireDate(value, field) {
  const raw = requireString(value, field, { max: 40 });
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw ERRORS.VALIDATION(`${field}의 날짜 형식이 올바르지 않습니다.`, { field });
  return d;
}

/** 목록 질의 파라미터. 범위를 벗어난 값은 거절하지 않고 안전한 값으로 교정합니다. */
const SORT_MAP = {
  latest: "m.created_at DESC, m.id DESC",
  deadline: "m.deadline_at ASC, m.id DESC",
  popular: "approved_count DESC, m.id DESC",
};

function parseListQuery(q = {}) {
  const page = clampInt(q.page, 1, 1, 10_000);
  const limit = clampInt(q.limit, 10, 1, 50);
  const sortKey = Object.prototype.hasOwnProperty.call(SORT_MAP, q.sort) ? q.sort : "latest";
  const search = typeof q.search === "string" ? q.search.trim().slice(0, 100) : "";
  const status = ["OPEN", "CLOSED", "COMPLETED", "CANCELED"].includes(q.status) ? q.status : null;
  return { page, limit, sortKey, orderBy: SORT_MAP[sortKey], search, status, offset: (page - 1) * limit };
}

function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

module.exports = {
  requireString, optionalString, requireEmail, requirePassword,
  requireInt, requireDate, parseListQuery, SORT_MAP,
};
