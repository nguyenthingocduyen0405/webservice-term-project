/**
 * 모임(모집 글) 업무 규칙.
 *
 * 화면이 버튼을 숨기든 숨기지 않든, 변경 가능 여부는 이 파일이 최종 판단합니다.
 */
const { query, withTransaction } = require("../db");
const { ERRORS } = require("../errors");
const v = require("../validate");

const PUBLIC_COLUMNS = `
  m.id, m.owner_id, m.title, m.place, m.menu, m.description,
  m.meet_at, m.deadline_at, m.capacity, m.status, m.view_count, m.created_at,
  u.name AS owner_name
`;

/** 승인 인원을 함께 계산해 주는 서브쿼리 (정원에는 승인된 인원만 포함) */
const APPROVED_COUNT = `
  (SELECT COUNT(*)::int FROM applications a
    WHERE a.meeting_id = m.id AND a.status = 'APPROVED') AS approved_count
`;

function serialize(row) {
  if (!row) return null;
  const approved = row.approved_count ?? 0;
  return {
    id: Number(row.id),
    ownerId: Number(row.owner_id),
    ownerName: row.owner_name,
    title: row.title,
    place: row.place,
    menu: row.menu,
    description: row.description,
    meetAt: row.meet_at,
    deadlineAt: row.deadline_at,
    capacity: row.capacity,
    approvedCount: approved,
    remaining: Math.max(0, row.capacity - approved),
    status: row.status,
    viewCount: row.view_count,
    createdAt: row.created_at,
  };
}

/** 목록: 검색 · 정렬 · 페이지네이션 (9주차 코드 재사용) */
async function list(params) {
  const { page, limit, offset, orderBy, search, status, sortKey } = v.parseListQuery(params);

  const where = [];
  const args = [];
  if (search) {
    args.push(`%${search}%`);
    const i = args.length;
    where.push(`(m.title ILIKE $${i} OR m.place ILIKE $${i} OR m.menu ILIKE $${i})`);
  }
  if (status) {
    args.push(status);
    where.push(`m.status = $${args.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const totalResult = await query(`SELECT COUNT(*)::int AS total FROM meetings m ${whereSql}`, args);
  const total = totalResult.rows[0].total;

  args.push(limit, offset);
  const rows = await query(
    `SELECT ${PUBLIC_COLUMNS}, ${APPROVED_COUNT}
       FROM meetings m JOIN users u ON u.id = m.owner_id
       ${whereSql}
      ORDER BY ${orderBy}
      LIMIT $${args.length - 1} OFFSET $${args.length}`,
    args
  );

  return {
    items: rows.rows.map(serialize),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      sort: sortKey,
      search,
      status,
    },
  };
}

async function getById(id, { countView = false } = {}) {
  if (countView) {
    await query("UPDATE meetings SET view_count = view_count + 1 WHERE id = $1", [id]);
  }
  const result = await query(
    `SELECT ${PUBLIC_COLUMNS}, ${APPROVED_COUNT}
       FROM meetings m JOIN users u ON u.id = m.owner_id
      WHERE m.id = $1`,
    [id]
  );
  const meeting = serialize(result.rows[0]);
  if (!meeting) throw ERRORS.NOT_FOUND("모임을 찾을 수 없습니다.");
  return meeting;
}

/** 생성 — 허용 조건: 마감 시각이 미래이고, 모임 시각보다 앞선다. */
async function create(actor, body) {
  const title = v.requireString(body.title, "제목", { max: 120 });
  const place = v.requireString(body.place, "장소", { max: 120 });
  const menu = v.optionalString(body.menu, "메뉴", { max: 120 });
  const description = v.optionalString(body.description, "설명", { max: 2000 });
  const capacity = v.requireInt(body.capacity, "정원", { min: 1, max: 50 });
  const meetAt = v.requireDate(body.meetAt, "모임 시각");
  const deadlineAt = v.requireDate(body.deadlineAt, "신청 마감 시각");

  const now = new Date();
  if (deadlineAt.getTime() <= now.getTime()) {
    throw ERRORS.VALIDATION("신청 마감 시각은 현재보다 뒤여야 합니다.", { field: "deadlineAt" });
  }
  if (deadlineAt.getTime() >= meetAt.getTime()) {
    throw ERRORS.VALIDATION("신청 마감 시각은 모임 시각보다 앞서야 합니다.", { field: "deadlineAt" });
  }

  const result = await query(
    `INSERT INTO meetings (owner_id, title, place, menu, description, meet_at, deadline_at, capacity)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [actor.id, title, place, menu, description, meetAt, deadlineAt, capacity]
  );
  return getById(result.rows[0].id);
}

/** 수정 — 주최자 본인, 그리고 아직 OPEN 일 때만. */
async function update(actor, meetingId, body) {
  await withTransaction(async (tx) => {
    const meeting = await lockMeeting(tx, meetingId);
    assertOwner(actor, meeting);
    if (meeting.status !== "OPEN") throw ERRORS.INVALID_MEETING_STATE(meeting.status);

    const fields = [];
    const args = [];
    const push = (col, value) => {
      args.push(value);
      fields.push(`${col} = $${args.length}`);
    };

    if (body.title !== undefined) push("title", v.requireString(body.title, "제목", { max: 120 }));
    if (body.place !== undefined) push("place", v.requireString(body.place, "장소", { max: 120 }));
    if (body.menu !== undefined) push("menu", v.optionalString(body.menu, "메뉴", { max: 120 }));
    if (body.description !== undefined) {
      push("description", v.optionalString(body.description, "설명", { max: 2000 }));
    }

    if (body.capacity !== undefined) {
      const capacity = v.requireInt(body.capacity, "정원", { min: 1, max: 50 });
      // 이미 승인한 인원보다 작게 줄일 수는 없다 (승인 인원 <= 정원 유지)
      const approved = await countApproved(tx, meetingId);
      if (capacity < approved) {
        throw ERRORS.VALIDATION(
          `이미 ${approved}명을 승인했으므로 정원을 ${approved}명 미만으로 줄일 수 없습니다.`,
          { field: "capacity" }
        );
      }
      push("capacity", capacity);
    }

    if (body.deadlineAt !== undefined) {
      const deadlineAt = v.requireDate(body.deadlineAt, "신청 마감 시각");
      if (deadlineAt.getTime() >= new Date(meeting.meet_at).getTime()) {
        throw ERRORS.VALIDATION("신청 마감 시각은 모임 시각보다 앞서야 합니다.", { field: "deadlineAt" });
      }
      push("deadline_at", deadlineAt);
    }

    if (!fields.length) throw ERRORS.VALIDATION("수정할 내용이 없습니다.");

    args.push(meetingId);
    await tx.query(
      `UPDATE meetings SET ${fields.join(", ")}, updated_at = now() WHERE id = $${args.length}`,
      args
    );
    await writeAudit(tx, actor.id, "MEETING_UPDATE", "meeting", meetingId, meeting.status, meeting.status, null);
  });
  // 커밋이 끝난 뒤에 다시 읽습니다. 트랜잭션 안에서 다른 커넥션으로 읽으면
  // 아직 반영되지 않은 예전 값이 보입니다.
  return getById(meetingId);
}

/** 상태 변경: 조기 마감 / 완료 / 취소. 허용된 전이만 통과시킵니다. */
const MEETING_TRANSITIONS = {
  close: { from: ["OPEN"], to: "CLOSED", action: "MEETING_CLOSE" },
  complete: { from: ["CLOSED"], to: "COMPLETED", action: "MEETING_COMPLETE" },
  cancel: { from: ["OPEN", "CLOSED"], to: "CANCELED", action: "MEETING_CANCEL" },
};

async function changeStatus(actor, meetingId, transitionName, reason) {
  const transition = MEETING_TRANSITIONS[transitionName];
  if (!transition) throw ERRORS.VALIDATION("알 수 없는 상태 변경입니다.");

  await withTransaction(async (tx) => {
    const meeting = await lockMeeting(tx, meetingId);
    // 취소는 관리자도 할 수 있고, 나머지는 주최자만 한다.
    if (transitionName === "cancel") assertOwnerOrAdmin(actor, meeting);
    else assertOwner(actor, meeting);

    if (!transition.from.includes(meeting.status)) throw ERRORS.INVALID_MEETING_STATE(meeting.status);

    await tx.query("UPDATE meetings SET status = $1, updated_at = now() WHERE id = $2", [
      transition.to,
      meetingId,
    ]);

    // 모임이 취소되면 아직 대기 중인 신청도 함께 정리한다 (하나의 트랜잭션으로 묶는다).
    if (transition.to === "CANCELED") {
      await tx.query(
        `UPDATE applications SET status = 'REJECTED', decided_at = now(), decided_by = $1
          WHERE meeting_id = $2 AND status = 'PENDING'`,
        [actor.id, meetingId]
      );
    }

    await writeAudit(tx, actor.id, transition.action, "meeting", meetingId, meeting.status, transition.to, reason);
  });
  return getById(meetingId);
}

// ---------------------------------------------------------------------
// 공용 헬퍼 — applicationService 와 함께 씁니다.
// ---------------------------------------------------------------------

/**
 * 모임 행을 잠급니다.
 * 잠금 순서는 항상 meetings -> applications 로 고정해 교착(deadlock)을 피합니다.
 */
async function lockMeeting(tx, meetingId) {
  const result = await tx.query("SELECT * FROM meetings WHERE id = $1 FOR UPDATE", [meetingId]);
  if (!result.rows[0]) throw ERRORS.NOT_FOUND("모임을 찾을 수 없습니다.");
  return result.rows[0];
}

async function countApproved(tx, meetingId) {
  const result = await tx.query(
    "SELECT COUNT(*)::int AS c FROM applications WHERE meeting_id = $1 AND status = 'APPROVED'",
    [meetingId]
  );
  return result.rows[0].c;
}

function assertOwner(actor, meetingRow) {
  if (Number(meetingRow.owner_id) !== Number(actor.id)) {
    throw ERRORS.FORBIDDEN("이 모임의 주최자만 할 수 있는 작업입니다.");
  }
}

function assertOwnerOrAdmin(actor, meetingRow) {
  if (actor.role === "ADMIN") return;
  assertOwner(actor, meetingRow);
}

async function writeAudit(tx, actorId, action, targetType, targetId, before, after, reason) {
  await tx.query(
    `INSERT INTO audit_logs (actor_id, action, target_type, target_id, before_status, after_status, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actorId, action, targetType, targetId, before, after, reason ?? null]
  );
}

module.exports = {
  list,
  getById,
  create,
  update,
  changeStatus,
  serialize,
  lockMeeting,
  countApproved,
  assertOwner,
  assertOwnerOrAdmin,
  writeAudit,
};
