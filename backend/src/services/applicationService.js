/**
 * 참가 신청 업무 규칙 — 이 서비스가 프로젝트의 핵심입니다.
 *
 * 11주차 "누가 · 어떤 대상 · 어떤 시점" 순서를 그대로 코드로 옮깁니다.
 *
 *   R1 같은 학생·같은 모임 신청은 1건     -> UNIQUE(meeting_id, user_id) + 23505 처리
 *   R2 마감 시각 이후 신청 불가            -> DB의 now() < deadline_at  (경계: 정각은 불가)
 *   R3 승인 인원 <= 정원                   -> 모임 행 잠금 후 카운트 -> 승인
 *   R4 취소·거절된 신청은 승인 불가        -> 잠금 안에서 상태를 "다시" 읽어 판단
 *   R5 승인은 그 모임의 주최자만           -> meeting.owner_id === actor.id
 *
 * 화면에 보이던 값이 지금도 같다고 가정하지 않습니다. 변경 시점의 저장 상태로 판단합니다.
 */
const { query, withTransaction } = require("../db");
const { ERRORS } = require("../errors");
const v = require("../validate");
const meetingService = require("./meetingService");

const UNIQUE_VIOLATION = "23505";

function serialize(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    meetingId: Number(row.meeting_id),
    meetingTitle: row.meeting_title,
    meetingStatus: row.meeting_status,
    meetAt: row.meet_at,
    userId: Number(row.user_id),
    userName: row.user_name,
    status: row.status,
    message: row.message,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

const SELECT_WITH_JOINS = `
  SELECT a.*, u.name AS user_name,
         m.title AS meeting_title, m.status AS meeting_status, m.meet_at
    FROM applications a
    JOIN users u    ON u.id = a.user_id
    JOIN meetings m ON m.id = a.meeting_id
`;

// =====================================================================
// 신청
// =====================================================================

/**
 * 참가 신청.
 *
 * 정원이 다 찼더라도 신청(PENDING)은 받습니다.
 * 정원에 포함되는 것은 "승인된 참가자"뿐이므로, 정원 검사는 승인 단계에서 합니다.
 */
async function apply(actor, meetingId, body = {}) {
  const message = v.optionalString(body.message, "하고 싶은 말", { max: 300 });

  return withTransaction(async (tx) => {
    const meeting = await meetingService.lockMeeting(tx, meetingId);

    // [누가] 본인이 만든 모임에는 신청할 수 없다.
    if (Number(meeting.owner_id) === Number(actor.id)) throw ERRORS.SELF_APPLICATION();

    // [어떤 상태] 모집 중인 모임만 신청을 받는다.
    if (meeting.status !== "OPEN") throw ERRORS.INVALID_MEETING_STATE(meeting.status);

    // [R2 · 어떤 시점] 서버 처리 시각 < 마감 시각.
    //   "18시까지"가 18:00:00 을 포함하는지 정해 두었고, 여기서는 포함하지 않는다.
    //   클라이언트 시각이 아니라 DB 시각을 기준으로 판단한다.
    const timeCheck = await tx.query("SELECT (now() < $1::timestamptz) AS open, now() AS server_now", [
      meeting.deadline_at,
    ]);
    if (!timeCheck.rows[0].open) throw ERRORS.DEADLINE_PASSED();

    // [R1] 같은 학생·같은 모임 신청은 하나.
    //   먼저 조회해서 안내하고, 동시에 들어온 두 요청은 UNIQUE 제약이 최종적으로 막는다.
    const existing = await tx.query(
      "SELECT id FROM applications WHERE meeting_id = $1 AND user_id = $2",
      [meetingId, actor.id]
    );
    if (existing.rows[0]) throw ERRORS.DUPLICATE_APPLICATION(Number(existing.rows[0].id));

    let inserted;
    try {
      inserted = await tx.query(
        `INSERT INTO applications (meeting_id, user_id, status, message)
         VALUES ($1, $2, 'PENDING', $3) RETURNING id`,
        [meetingId, actor.id, message]
      );
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) throw ERRORS.DUPLICATE_APPLICATION();
      throw err;
    }

    const applicationId = Number(inserted.rows[0].id);
    await meetingService.writeAudit(tx, actor.id, "APPLICATION_CREATE", "application", applicationId, null, "PENDING", null);
    return getByIdWith(tx, applicationId);
  });
}

// =====================================================================
// 승인 — 정원과 상태를 함께 보호하는 지점
// =====================================================================

/**
 * 참가 승인.
 *
 * "확인과 변경 사이에 다른 요청이 온다"(11주차 p.16)를 막기 위해
 * 모임 행을 FOR UPDATE 로 잠근 뒤에야 승인 인원을 세고 상태를 바꿉니다.
 * 같은 모임을 동시에 승인하려는 두 요청은 여기서 줄을 서게 되고,
 * 나중 요청은 갱신된 인원을 보게 되므로 정원을 넘지 않습니다.
 */
async function approve(actor, applicationId) {
  return decide(actor, applicationId, "APPROVED");
}

/** 참가 거절. 정원과는 무관하지만 주체·상태 조건은 승인과 같습니다. */
async function reject(actor, applicationId, reason) {
  return decide(actor, applicationId, "REJECTED", reason);
}

async function decide(actor, applicationId, nextStatus, reason) {
  return withTransaction(async (tx) => {
    // 잠금 없이 먼저 어떤 모임의 신청인지만 찾는다.
    const found = await tx.query("SELECT meeting_id FROM applications WHERE id = $1", [applicationId]);
    if (!found.rows[0]) throw ERRORS.NOT_FOUND("신청을 찾을 수 없습니다.");

    // 잠금 순서 고정: meetings -> applications
    const meeting = await meetingService.lockMeeting(tx, Number(found.rows[0].meeting_id));

    // [R5 · 누가 + 어떤 대상] 인증된 사용자라고 모든 신청을 바꿀 수는 없다.
    //   "그 모임의" 주최자여야 한다.
    meetingService.assertOwnerOrAdmin(actor, meeting);

    // [어떤 상태 - 모임] 모집이 끝났어도(CLOSED) 남은 대기자를 정리할 수는 있어야 한다.
    //   다만 완료·취소된 모임은 종료 상태이므로 더 이상 결정하지 않는다.
    if (!["OPEN", "CLOSED"].includes(meeting.status)) {
      throw ERRORS.INVALID_MEETING_STATE(meeting.status);
    }

    // [R4 · 어떤 상태 - 신청] 화면에 보이던 값이 아니라, 변경 시점의 저장 상태를 다시 읽는다.
    //   주최자가 화면을 열어 둔 사이에 신청자가 취소했을 수 있다.
    const locked = await tx.query("SELECT * FROM applications WHERE id = $1 FOR UPDATE", [applicationId]);
    const application = locked.rows[0];
    if (application.status !== "PENDING") throw ERRORS.INVALID_APPLICATION_STATE(application.status);

    // [R3] 승인 인원 <= 정원. 잠금 안에서 세었으므로 이 값은 더 이상 바뀌지 않는다.
    if (nextStatus === "APPROVED") {
      const approved = await meetingService.countApproved(tx, meeting.id);
      if (approved >= meeting.capacity) throw ERRORS.CAPACITY_FULL();
    }

    await tx.query(
      "UPDATE applications SET status = $1, decided_at = now(), decided_by = $2 WHERE id = $3",
      [nextStatus, actor.id, applicationId]
    );

    // 테스트 T8 전용: 저장 도중 실패했을 때 일부만 반영되지 않는지 확인하기 위한 장애 주입.
    if (process.env.FAULT_INJECT === "approve_after_update") {
      throw ERRORS.INTERNAL("장애 주입(FAULT_INJECT): 승인 저장 직후 강제 실패");
    }

    // 정원이 가득 찼으면 모임을 자동으로 마감한다 (같은 트랜잭션에서 함께 바뀐다).
    if (nextStatus === "APPROVED" && meeting.status === "OPEN") {
      const approvedNow = await meetingService.countApproved(tx, meeting.id);
      if (approvedNow >= meeting.capacity) {
        await tx.query("UPDATE meetings SET status = 'CLOSED', updated_at = now() WHERE id = $1", [meeting.id]);
        await meetingService.writeAudit(tx, actor.id, "MEETING_AUTO_CLOSE", "meeting", meeting.id, "OPEN", "CLOSED", "정원 충족");
      }
    }

    await meetingService.writeAudit(
      tx, actor.id,
      nextStatus === "APPROVED" ? "APPLICATION_APPROVE" : "APPLICATION_REJECT",
      "application", applicationId, application.status, nextStatus, reason ?? null
    );

    return getByIdWith(tx, applicationId);
  });
}

// =====================================================================
// 본인 취소
// =====================================================================

/**
 * 신청 취소 — 신청자 본인이, 아직 대기 중일 때만.
 *
 * 승인된 신청의 취소는 주최자 재조정이 필요한 "다른 업무"이므로
 * 이 함수에 섞지 않습니다. (11주차 p.13 "같은 업무에는 같은 규칙")
 */
async function cancel(actor, applicationId) {
  return withTransaction(async (tx) => {
    const found = await tx.query("SELECT meeting_id FROM applications WHERE id = $1", [applicationId]);
    if (!found.rows[0]) throw ERRORS.NOT_FOUND("신청을 찾을 수 없습니다.");

    await meetingService.lockMeeting(tx, Number(found.rows[0].meeting_id));
    const locked = await tx.query("SELECT * FROM applications WHERE id = $1 FOR UPDATE", [applicationId]);
    const application = locked.rows[0];

    // [누가] 본인 신청만 취소할 수 있다. 버튼을 숨기는 것과 별개로 서버가 검사한다.
    if (Number(application.user_id) !== Number(actor.id)) {
      throw ERRORS.FORBIDDEN("본인의 신청만 취소할 수 있습니다.");
    }
    // [어떤 상태] 대기 중인 신청만 취소할 수 있다.
    if (application.status !== "PENDING") throw ERRORS.INVALID_APPLICATION_STATE(application.status);

    await tx.query("UPDATE applications SET status = 'CANCELED', decided_at = now() WHERE id = $1", [applicationId]);
    await meetingService.writeAudit(tx, actor.id, "APPLICATION_CANCEL", "application", applicationId, "PENDING", "CANCELED", null);
    return getByIdWith(tx, applicationId);
  });
}

// =====================================================================
// 조회
// =====================================================================

/** 모임의 신청 명단 — 주최자(또는 관리자)만 볼 수 있습니다. */
async function listByMeeting(actor, meetingId) {
  const meetingRow = await query("SELECT * FROM meetings WHERE id = $1", [meetingId]);
  if (!meetingRow.rows[0]) throw ERRORS.NOT_FOUND("모임을 찾을 수 없습니다.");
  meetingService.assertOwnerOrAdmin(actor, meetingRow.rows[0]);

  const result = await query(
    `${SELECT_WITH_JOINS} WHERE a.meeting_id = $1 ORDER BY a.created_at ASC`,
    [meetingId]
  );
  return result.rows.map(serialize);
}

/** 내 신청 목록. */
async function listMine(actor) {
  const result = await query(
    `${SELECT_WITH_JOINS} WHERE a.user_id = $1 ORDER BY a.created_at DESC`,
    [actor.id]
  );
  return result.rows.map(serialize);
}

/** 신청 1건 — 신청자 본인 또는 그 모임의 주최자만. */
async function getOne(actor, applicationId) {
  const result = await query(`${SELECT_WITH_JOINS} WHERE a.id = $1`, [applicationId]);
  const row = result.rows[0];
  if (!row) throw ERRORS.NOT_FOUND("신청을 찾을 수 없습니다.");

  const meetingRow = await query("SELECT owner_id FROM meetings WHERE id = $1", [row.meeting_id]);
  const isApplicant = Number(row.user_id) === Number(actor.id);
  const isOwner = Number(meetingRow.rows[0].owner_id) === Number(actor.id);
  if (!isApplicant && !isOwner && actor.role !== "ADMIN") throw ERRORS.FORBIDDEN();

  return serialize(row);
}

async function getByIdWith(tx, applicationId) {
  const result = await tx.query(`${SELECT_WITH_JOINS} WHERE a.id = $1`, [applicationId]);
  return serialize(result.rows[0]);
}

module.exports = { apply, approve, reject, cancel, listByMeeting, listMine, getOne, serialize };
