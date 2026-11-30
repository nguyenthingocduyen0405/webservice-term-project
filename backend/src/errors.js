/**
 * 서비스 전역 오류 규격.
 *
 * 화면이 "왜 실패했는지"를 안내할 수 있어야 하므로(Term Project 안내문 02장),
 * 모든 실패 응답은 { code, message } 한 가지 모양으로만 내보냅니다.
 */

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 미리 정의한 실패 사유. 테스트와 화면이 code 문자열로 분기합니다. */
const ERRORS = {
  // 400 입력 형식
  VALIDATION: (msg, details) => new AppError(400, "VALIDATION", msg, details),
  // 401 인증
  UNAUTHENTICATED: (msg = "로그인이 필요합니다.") => new AppError(401, "UNAUTHENTICATED", msg),
  TOKEN_EXPIRED: () => new AppError(401, "TOKEN_EXPIRED", "로그인 유효 시간이 지났습니다. 다시 로그인해 주세요."),
  // 403 권한
  FORBIDDEN: (msg = "이 작업을 수행할 권한이 없습니다.") => new AppError(403, "FORBIDDEN", msg),
  // 404
  NOT_FOUND: (msg = "대상을 찾을 수 없습니다.") => new AppError(404, "NOT_FOUND", msg),
  // 409 업무 규칙 위반
  DUPLICATE_EMAIL: () => new AppError(409, "DUPLICATE_EMAIL", "이미 가입된 이메일입니다."),
  DUPLICATE_APPLICATION: (appId) =>
    new AppError(409, "DUPLICATE_APPLICATION", "이미 신청한 모임입니다. 기존 신청을 확인하세요.", { applicationId: appId }),
  DEADLINE_PASSED: () => new AppError(409, "DEADLINE_PASSED", "신청 마감 시각이 지났습니다."),
  CAPACITY_FULL: () => new AppError(409, "CAPACITY_FULL", "정원이 마감되어 승인할 수 없습니다."),
  INVALID_MEETING_STATE: (cur) =>
    new AppError(409, "INVALID_MEETING_STATE", `현재 모임 상태(${cur})에서는 할 수 없는 작업입니다.`, { status: cur }),
  INVALID_APPLICATION_STATE: (cur) =>
    new AppError(409, "INVALID_APPLICATION_STATE", `현재 신청 상태(${cur})에서는 할 수 없는 작업입니다.`, { status: cur }),
  SELF_APPLICATION: () => new AppError(409, "SELF_APPLICATION", "본인이 만든 모임에는 신청할 수 없습니다."),
  // 500
  INTERNAL: (msg = "서버에서 처리하지 못했습니다.") => new AppError(500, "INTERNAL", msg),
};

/** Express 오류 처리 미들웨어. 항상 마지막에 등록합니다. */
function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    const body = { code: err.code, message: err.message };
    if (err.details) body.details = err.details;
    return res.status(err.status).json(body);
  }
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ code: "VALIDATION", message: "요청 본문이 올바른 JSON이 아닙니다." });
  }
  console.error("[unhandled]", err);
  return res.status(500).json({ code: "INTERNAL", message: "서버에서 처리하지 못했습니다." });
}

/** async 라우트 핸들러의 예외를 next()로 넘겨 주는 래퍼. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { AppError, ERRORS, errorHandler, asyncHandler };
