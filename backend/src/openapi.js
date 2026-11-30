/**
 * OpenAPI 3.0 명세 — /api-docs 에서 Swagger UI 로 확인합니다. (7주차)
 * 실패 응답 규격 { code, message } 를 한 곳에 정의해 모든 API가 참조합니다.
 */

const Error = {
  type: "object",
  properties: {
    code: { type: "string", example: "CAPACITY_FULL" },
    message: { type: "string", example: "정원이 마감되어 승인할 수 없습니다." },
    details: { type: "object", nullable: true },
  },
};

const Meeting = {
  type: "object",
  properties: {
    id: { type: "integer" },
    ownerId: { type: "integer" },
    ownerName: { type: "string" },
    title: { type: "string" },
    place: { type: "string" },
    menu: { type: "string", nullable: true },
    description: { type: "string", nullable: true },
    meetAt: { type: "string", format: "date-time" },
    deadlineAt: { type: "string", format: "date-time" },
    capacity: { type: "integer" },
    approvedCount: { type: "integer" },
    remaining: { type: "integer" },
    status: { type: "string", enum: ["OPEN", "CLOSED", "COMPLETED", "CANCELED"] },
    viewCount: { type: "integer" },
  },
};

const Application = {
  type: "object",
  properties: {
    id: { type: "integer" },
    meetingId: { type: "integer" },
    meetingTitle: { type: "string" },
    userId: { type: "integer" },
    userName: { type: "string" },
    status: { type: "string", enum: ["PENDING", "APPROVED", "REJECTED", "CANCELED"] },
    message: { type: "string", nullable: true },
    createdAt: { type: "string", format: "date-time" },
    decidedAt: { type: "string", format: "date-time", nullable: true },
  },
};

const err = (description) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });
const ok = (description, schemaRef) => ({ description, content: { "application/json": { schema: schemaRef } } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const auth = [{ bearerAuth: [] }];
const idParam = { name: "id", in: "path", required: true, schema: { type: "integer" } };

module.exports = {
  openapi: "3.0.3",
  info: {
    title: "같이 먹을래? API",
    version: "1.0.0",
    description:
      "캠퍼스 맛집 모임 모집·참가 서비스. " +
      "모든 업무 규칙(중복 신청 금지, 마감 시각, 정원, 상태 전이, 주최자 권한)은 서버에서 최종 검사합니다.",
  },
  servers: [{ url: "/api" }],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: { Error, Meeting, Application },
  },
  tags: [
    { name: "auth", description: "회원가입 · 로그인" },
    { name: "meetings", description: "모임 모집 글" },
    { name: "applications", description: "참가 신청 · 승인 · 취소" },
  ],
  paths: {
    "/health": {
      get: { tags: ["auth"], summary: "서버 상태 확인", responses: { 200: { description: "ok" } } },
    },
    "/auth/signup": {
      post: {
        tags: ["auth"],
        summary: "회원가입",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password", "name"],
                properties: {
                  email: { type: "string", example: "minji@jbnu.ac.kr" },
                  password: { type: "string", minLength: 8, example: "password1234" },
                  name: { type: "string", example: "민지" },
                },
              },
            },
          },
        },
        responses: { 201: { description: "가입 성공 (토큰 포함)" }, 409: err("이미 가입된 이메일") },
      },
    },
    "/auth/login": {
      post: {
        tags: ["auth"],
        summary: "로그인",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: { email: { type: "string" }, password: { type: "string" } },
              },
            },
          },
        },
        responses: { 200: { description: "토큰 발급" }, 401: err("이메일 또는 비밀번호 불일치") },
      },
    },
    "/auth/me": {
      get: { tags: ["auth"], summary: "내 정보", security: auth, responses: { 200: { description: "ok" }, 401: err("인증 필요") } },
    },
    "/meetings": {
      get: {
        tags: ["meetings"],
        summary: "모임 목록 (검색 · 정렬 · 페이지네이션)",
        parameters: [
          { name: "search", in: "query", schema: { type: "string" }, description: "제목·장소·메뉴 부분 일치" },
          { name: "sort", in: "query", schema: { type: "string", enum: ["latest", "deadline", "popular"] } },
          { name: "status", in: "query", schema: { type: "string", enum: ["OPEN", "CLOSED", "COMPLETED", "CANCELED"] } },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 10, maximum: 50 } },
        ],
        responses: {
          200: ok("items + meta", {
            type: "object",
            properties: { items: { type: "array", items: ref("Meeting") }, meta: { type: "object" } },
          }),
        },
      },
      post: {
        tags: ["meetings"],
        summary: "모임 등록",
        security: auth,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title", "place", "capacity", "meetAt", "deadlineAt"],
                properties: {
                  title: { type: "string", example: "신시가지 초밥 같이 드실 분" },
                  place: { type: "string", example: "전주 신시가지 초밥집" },
                  menu: { type: "string", example: "연어 초밥" },
                  description: { type: "string" },
                  capacity: { type: "integer", minimum: 1, maximum: 50, example: 4 },
                  meetAt: { type: "string", format: "date-time" },
                  deadlineAt: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
        responses: { 201: ok("생성됨", ref("Meeting")), 400: err("입력 형식 오류"), 401: err("인증 필요") },
      },
    },
    "/meetings/{id}": {
      get: { tags: ["meetings"], summary: "모임 상세", parameters: [idParam], responses: { 200: ok("ok", ref("Meeting")), 404: err("없음") } },
      patch: {
        tags: ["meetings"],
        summary: "모임 수정 (주최자, 모집 중일 때만)",
        security: auth,
        parameters: [idParam],
        responses: { 200: ok("ok", ref("Meeting")), 403: err("주최자 아님"), 409: err("모집 중이 아님") },
      },
    },
    "/meetings/{id}/close": {
      post: { tags: ["meetings"], summary: "조기 마감 (주최자)", security: auth, parameters: [idParam], responses: { 200: ok("ok", ref("Meeting")), 409: err("허용되지 않는 상태 전이") } },
    },
    "/meetings/{id}/complete": {
      post: { tags: ["meetings"], summary: "모임 완료 처리 (주최자, 마감 이후)", security: auth, parameters: [idParam], responses: { 200: ok("ok", ref("Meeting")), 409: err("허용되지 않는 상태 전이") } },
    },
    "/meetings/{id}/cancel": {
      post: { tags: ["meetings"], summary: "모임 취소 (주최자 또는 관리자). 대기 중 신청은 함께 거절 처리", security: auth, parameters: [idParam], responses: { 200: ok("ok", ref("Meeting")), 403: err("권한 없음") } },
    },
    "/meetings/{id}/applications": {
      post: {
        tags: ["applications"],
        summary: "참가 신청",
        description:
          "거절 사유: DUPLICATE_APPLICATION(이미 신청함) · DEADLINE_PASSED(마감 경과) · " +
          "SELF_APPLICATION(본인 모임) · INVALID_MEETING_STATE(모집 중 아님)",
        security: auth,
        parameters: [idParam],
        requestBody: { content: { "application/json": { schema: { type: "object", properties: { message: { type: "string" } } } } } },
        responses: { 201: ok("신청 접수", ref("Application")), 401: err("인증 필요"), 409: err("업무 규칙 위반") },
      },
      get: {
        tags: ["applications"],
        summary: "신청 명단 (주최자만)",
        security: auth,
        parameters: [idParam],
        responses: { 200: ok("items", { type: "object", properties: { items: { type: "array", items: ref("Application") } } }), 403: err("주최자 아님") },
      },
    },
    "/me/applications": {
      get: { tags: ["applications"], summary: "내 신청 목록", security: auth, responses: { 200: { description: "ok" }, 401: err("인증 필요") } },
    },
    "/applications/{id}": {
      get: { tags: ["applications"], summary: "신청 상세 (본인 또는 주최자)", security: auth, parameters: [idParam], responses: { 200: ok("ok", ref("Application")), 403: err("권한 없음") } },
      delete: {
        tags: ["applications"],
        summary: "신청 취소 (본인, 대기 중일 때만)",
        security: auth,
        parameters: [idParam],
        responses: { 200: ok("취소됨", ref("Application")), 403: err("본인 아님"), 409: err("대기 상태가 아님") },
      },
    },
    "/applications/{id}/approve": {
      post: {
        tags: ["applications"],
        summary: "참가 승인 (그 모임의 주최자만)",
        description:
          "정원 확인과 승인 저장을 하나의 트랜잭션으로 묶어, 마지막 한 자리에 동시 승인이 들어와도 " +
          "승인 인원이 정원을 넘지 않습니다. 거절 사유: CAPACITY_FULL · INVALID_APPLICATION_STATE · FORBIDDEN",
        security: auth,
        parameters: [idParam],
        responses: { 200: ok("승인됨", ref("Application")), 403: err("그 모임의 주최자가 아님"), 409: err("정원 마감 또는 대기 상태 아님") },
      },
    },
    "/applications/{id}/reject": {
      post: { tags: ["applications"], summary: "참가 거절 (주최자)", security: auth, parameters: [idParam], responses: { 200: ok("거절됨", ref("Application")), 409: err("대기 상태 아님") } },
    },
  },
};
