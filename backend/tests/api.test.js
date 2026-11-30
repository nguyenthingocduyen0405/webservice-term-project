/**
 * 업무 규칙 자동 테스트 (T1 ~ T8).
 *
 * 각 테스트는 "준비 상태 / 수행 동작 / 예상 결과 / 실제 결과" 네 가지를 남깁니다.
 * 정상 동작뿐 아니라 "거절되어야 하는 동작"을 함께 확인합니다.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const h = require("./helpers");

test.before(async () => {
  await h.startServer();
});

test.beforeEach(async () => {
  await h.resetDatabase();
});

test.after(async () => {
  await h.stopServer();
});

// =====================================================================
// T1 · 정상 처리 — 조건을 만족한 사용자가 신청하고, 주최자가 승인한다
// =====================================================================
test("T1 정상 흐름: 신청 -> 승인 -> 명단과 승인 인원에 반영", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token, { capacity: 2 });

  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, {
    token: applicant.token,
    body: { message: "같이 가요" },
  });
  assert.equal(applied.status, 201);
  assert.equal(applied.body.status, "PENDING");

  const approved = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: owner.token });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.status, "APPROVED");

  // 저장 결과가 조회에도 보여야 한다
  const detail = await h.api("GET", `/meetings/${meeting.id}`);
  assert.equal(detail.body.approvedCount, 1);
  assert.equal(detail.body.remaining, 1);
});

// =====================================================================
// T2 · [R1] 같은 학생이 같은 모임에 두 번 신청 -> 기록은 한 건
// =====================================================================
test("T2 중복 신청: 두 번째 요청은 409, 신청 기록은 1건만 남는다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token);

  const first = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });
  const second = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });

  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "DUPLICATE_APPLICATION");

  const list = await h.api("GET", `/meetings/${meeting.id}/applications`, { token: owner.token });
  assert.equal(list.body.items.length, 1, "신청 기록은 한 건이어야 한다");
});

test("T2b 중복 신청 동시 전송: 두 요청이 겹쳐도 기록은 1건", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token);

  const [a, b] = await Promise.all([
    h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token }),
    h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token }),
  ]);

  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409], "하나만 접수되어야 한다");

  const rows = await h.query("SELECT COUNT(*)::int AS c FROM applications WHERE meeting_id = $1", [meeting.id]);
  assert.equal(rows.rows[0].c, 1);
});

// =====================================================================
// T3 · [R4] 본인이 취소한 뒤 주최자가 승인 -> 승인 거부, 취소 상태 유지
// =====================================================================
test("T3 취소 후 승인 시도: 409로 거부되고 취소 상태가 유지된다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token);

  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });
  const canceled = await h.api("DELETE", `/applications/${applied.body.id}`, { token: applicant.token });
  assert.equal(canceled.status, 200);
  assert.equal(canceled.body.status, "CANCELED");

  // 주최자는 취소 직전 화면을 열어 둔 상태였다고 가정한다.
  const approve = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: owner.token });
  assert.equal(approve.status, 409);
  assert.equal(approve.body.code, "INVALID_APPLICATION_STATE");

  const after = await h.api("GET", `/applications/${applied.body.id}`, { token: applicant.token });
  assert.equal(after.body.status, "CANCELED", "취소 상태가 유지되어야 한다");
});

// =====================================================================
// T4 · [R3] 마지막 한 자리에 두 승인이 동시에 들어오면 하나만 승인
// =====================================================================
test("T4 정원 경쟁: 동시 승인 요청 중 하나만 성공하고 승인 인원은 정원 이하", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const a = await h.createUser("a@jbnu.ac.kr", "준호");
  const b = await h.createUser("b@jbnu.ac.kr", "서연");
  const meeting = await h.createMeeting(owner.token, { capacity: 1 }); // 남은 자리 1

  const appA = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: a.token });
  const appB = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: b.token });

  const [r1, r2] = await Promise.all([
    h.api("POST", `/applications/${appA.body.id}/approve`, { token: owner.token }),
    h.api("POST", `/applications/${appB.body.id}/approve`, { token: owner.token }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409], "하나만 승인되어야 한다");

  const failed = [r1, r2].find((r) => r.status === 409);
  assert.equal(failed.body.code, "CAPACITY_FULL");

  const approved = await h.query(
    "SELECT COUNT(*)::int AS c FROM applications WHERE meeting_id = $1 AND status = 'APPROVED'",
    [meeting.id]
  );
  assert.ok(approved.rows[0].c <= 1, "승인 인원은 정원을 넘을 수 없다");
  assert.equal(approved.rows[0].c, 1);
});

// =====================================================================
// T5 · [R2] 마감 시각 경계
//   허용 조건은 "서버 처리 시각 < 마감 시각" 이므로 정각은 포함하지 않는다.
// =====================================================================
test("T5 마감 경계: 마감 전은 접수, 마감 시각 이후는 DEADLINE_PASSED", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const early = await h.createUser("early@jbnu.ac.kr", "준호");
  const late = await h.createUser("late@jbnu.ac.kr", "서연");

  const meeting = await h.createMeeting(owner.token);

  // 마감 1분 전 -> 접수 가능
  await h.setDeadline(meeting.id, new Date(Date.now() + 60_000).toISOString());
  const ok = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: early.token });
  assert.equal(ok.status, 201);

  // 마감 시각이 지난 뒤 -> 접수 종료
  await h.setDeadline(meeting.id, new Date(Date.now() - 1_000).toISOString());
  const tooLate = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: late.token });
  assert.equal(tooLate.status, 409);
  assert.equal(tooLate.body.code, "DEADLINE_PASSED");

  const rows = await h.query("SELECT COUNT(*)::int AS c FROM applications WHERE meeting_id = $1", [meeting.id]);
  assert.equal(rows.rows[0].c, 1, "마감 후 신청은 저장되지 않아야 한다");
});

// =====================================================================
// T6 · [R5] 권한 — 남의 모임 신청을 승인할 수 없다
// =====================================================================
test("T6 권한 위반: 그 모임의 주최자가 아니면 승인할 수 없다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const stranger = await h.createUser("stranger@jbnu.ac.kr", "도윤");
  const meeting = await h.createMeeting(owner.token);

  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });

  const res = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: stranger.token });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, "FORBIDDEN");

  // 신청자 본인이라도 스스로 승인할 수는 없다
  const selfApprove = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: applicant.token });
  assert.equal(selfApprove.status, 403);

  // 명단 조회도 주최자만
  const peek = await h.api("GET", `/meetings/${meeting.id}/applications`, { token: stranger.token });
  assert.equal(peek.status, 403);

  const after = await h.query("SELECT status FROM applications WHERE id = $1", [applied.body.id]);
  assert.equal(after.rows[0].status, "PENDING", "거부되었으므로 기존 상태가 유지되어야 한다");
});

test("T6b 본인 신청만 취소할 수 있다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const stranger = await h.createUser("stranger@jbnu.ac.kr", "도윤");
  const meeting = await h.createMeeting(owner.token);

  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });
  const res = await h.api("DELETE", `/applications/${applied.body.id}`, { token: stranger.token });

  assert.equal(res.status, 403);
  const after = await h.query("SELECT status FROM applications WHERE id = $1", [applied.body.id]);
  assert.equal(after.rows[0].status, "PENDING");
});

// =====================================================================
// T7 · 인증 — 비로그인 요청 거절
// =====================================================================
test("T7 인증: 비로그인 신청은 401, 목록 조회는 공개", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const meeting = await h.createMeeting(owner.token);

  const anonymous = await h.api("POST", `/meetings/${meeting.id}/applications`);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.code, "UNAUTHENTICATED");

  const publicList = await h.api("GET", "/meetings");
  assert.equal(publicList.status, 200);
  assert.equal(publicList.body.items.length, 1);
  assert.ok(publicList.body.meta.total >= 1);
});

test("T7b 본인 모임에는 신청할 수 없다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const meeting = await h.createMeeting(owner.token);

  const res = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: owner.token });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, "SELF_APPLICATION");
});

// =====================================================================
// T8 · 처리 도중 오류 — 일부만 저장되지 않고 일관된 상태가 유지된다
// =====================================================================
test("T8 트랜잭션: 승인 저장 직후 실패하면 전부 되돌아간다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token, { capacity: 1 });
  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });

  process.env.FAULT_INJECT = "approve_after_update";
  try {
    const res = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: owner.token });
    assert.equal(res.status, 500);
  } finally {
    delete process.env.FAULT_INJECT;
  }

  // 신청 상태도, 정원 충족에 따른 모임 자동 마감도 반영되지 않아야 한다.
  const app = await h.query("SELECT status FROM applications WHERE id = $1", [applied.body.id]);
  const mt = await h.query("SELECT status FROM meetings WHERE id = $1", [meeting.id]);
  assert.equal(app.rows[0].status, "PENDING", "승인이 롤백되어야 한다");
  assert.equal(mt.rows[0].status, "OPEN", "모임 상태도 함께 롤백되어야 한다");

  // 장애가 사라지면 같은 요청이 정상 처리된다.
  const retry = await h.api("POST", `/applications/${applied.body.id}/approve`, { token: owner.token });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.status, "APPROVED");
});

// =====================================================================
// 보조 · 상태 전이와 목록 질의
// =====================================================================
test("S1 상태 전이: 종료된 모임에서는 추가 변경을 받지 않는다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token);

  const closed = await h.api("POST", `/meetings/${meeting.id}/close`, { token: owner.token });
  assert.equal(closed.body.status, "CLOSED");

  // 마감된 모임에는 신청할 수 없다
  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });
  assert.equal(applied.status, 409);
  assert.equal(applied.body.code, "INVALID_MEETING_STATE");

  // 완료 처리 후에는 더 이상 바꿀 수 없다
  await h.api("POST", `/meetings/${meeting.id}/complete`, { token: owner.token });
  const reclose = await h.api("POST", `/meetings/${meeting.id}/close`, { token: owner.token });
  assert.equal(reclose.status, 409);
});

test("S2 모임 취소: 대기 중이던 신청도 같은 트랜잭션에서 정리된다", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  const applicant = await h.createUser("applicant@jbnu.ac.kr", "준호");
  const meeting = await h.createMeeting(owner.token);
  const applied = await h.api("POST", `/meetings/${meeting.id}/applications`, { token: applicant.token });

  const res = await h.api("POST", `/meetings/${meeting.id}/cancel`, {
    token: owner.token,
    body: { reason: "개인 사정" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "CANCELED");

  const app = await h.query("SELECT status FROM applications WHERE id = $1", [applied.body.id]);
  assert.equal(app.rows[0].status, "REJECTED", "대기 중 신청이 남아 있으면 안 된다");
});

test("S3 목록 질의: 검색·정렬·페이지네이션과 범위 밖 파라미터 교정", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");
  await h.createMeeting(owner.token, { title: "초밥 모임", place: "신시가지 초밥집", menu: "연어 초밥" });
  await h.createMeeting(owner.token, { title: "칼국수 모임", place: "모래내시장", menu: "들깨칼국수" });
  await h.createMeeting(owner.token, { title: "파스타 모임", place: "객사길", menu: "트러플 파스타" });

  const searched = await h.api("GET", "/meetings?search=칼국수");
  assert.equal(searched.body.items.length, 1);
  assert.equal(searched.body.items[0].title, "칼국수 모임");

  // 정렬 키가 화이트리스트에 없으면 기본값(latest)으로 교정
  const badSort = await h.api("GET", "/meetings?sort=DROP%20TABLE");
  assert.equal(badSort.status, 200);
  assert.equal(badSort.body.meta.sort, "latest");

  // 범위를 벗어난 limit 는 상한으로 교정
  const bigLimit = await h.api("GET", "/meetings?limit=9999&page=-3");
  assert.equal(bigLimit.body.meta.limit, 50);
  assert.equal(bigLimit.body.meta.page, 1);
});

test("S4 입력 검증: 마감이 모임 시각보다 뒤면 거절", async () => {
  const owner = await h.createUser("owner@jbnu.ac.kr", "민지");

  const res = await h.api("POST", "/meetings", {
    token: owner.token,
    body: {
      title: "잘못된 모임",
      place: "어딘가",
      capacity: 2,
      meetAt: h.hoursFromNow(10),
      deadlineAt: h.hoursFromNow(20),
    },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, "VALIDATION");
});
