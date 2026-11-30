-- =====================================================================
-- 같이 먹을래? — 캠퍼스 맛집 모임 서비스 · 스키마
-- 웹서비스설계 Term Project
--
-- 업무 규칙(R1~R5)을 DB 제약으로도 함께 지킵니다.
--   R1 같은 학생·같은 모임 신청은 1건   -> UNIQUE(meeting_id, user_id)
--   R2 마감 시각 이후 신청 불가          -> 서버 시각 비교(애플리케이션) + CHECK(deadline < meet)
--   R3 승인 인원 <= 정원                 -> 트랜잭션 + SELECT FOR UPDATE (applicationService)
--   R4 취소/거절된 신청은 승인 불가      -> 잠금 후 상태 재확인 (applicationService)
--   R5 승인은 그 모임의 주최자만         -> owner_id 비교 (applicationService)
-- =====================================================================

DROP TABLE IF EXISTS audit_logs    CASCADE;
DROP TABLE IF EXISTS applications  CASCADE;
DROP TABLE IF EXISTS meetings      CASCADE;
DROP TABLE IF EXISTS users         CASCADE;
DROP TYPE  IF EXISTS application_status;
DROP TYPE  IF EXISTS meeting_status;

CREATE TYPE meeting_status     AS ENUM ('OPEN', 'CLOSED', 'COMPLETED', 'CANCELED');
CREATE TYPE application_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELED');

-- ---------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT        NOT NULL UNIQUE,
  password_hash TEXT        NOT NULL,
  name          TEXT        NOT NULL,
  role          TEXT        NOT NULL DEFAULT 'USER',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN'))
);

-- ---------------------------------------------------------------------
-- meetings : 모임(모집 글)
-- ---------------------------------------------------------------------
CREATE TABLE meetings (
  id          BIGSERIAL PRIMARY KEY,
  owner_id    BIGINT         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT           NOT NULL,
  place       TEXT           NOT NULL,
  menu        TEXT,
  description TEXT,
  meet_at     TIMESTAMPTZ    NOT NULL,
  deadline_at TIMESTAMPTZ    NOT NULL,
  capacity    INT            NOT NULL,
  status      meeting_status NOT NULL DEFAULT 'OPEN',
  view_count  INT            NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ    NOT NULL DEFAULT now(),
  -- 정원은 주최자 본인을 제외한 모집 인원이므로 1명 이상
  CONSTRAINT meetings_capacity_check CHECK (capacity >= 1 AND capacity <= 50),
  -- 마감은 모임 시각보다 앞서야 한다
  CONSTRAINT meetings_deadline_check CHECK (deadline_at < meet_at)
);

CREATE INDEX idx_meetings_status_created ON meetings (status, created_at DESC);
CREATE INDEX idx_meetings_deadline       ON meetings (deadline_at);
CREATE INDEX idx_meetings_owner          ON meetings (owner_id);

-- ---------------------------------------------------------------------
-- applications : 참가 신청
-- ---------------------------------------------------------------------
CREATE TABLE applications (
  id         BIGSERIAL PRIMARY KEY,
  meeting_id BIGINT             NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id    BIGINT             NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  status     application_status NOT NULL DEFAULT 'PENDING',
  message    TEXT,
  created_at TIMESTAMPTZ        NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by BIGINT             REFERENCES users(id) ON DELETE SET NULL,
  -- [R1] 같은 학생이 같은 모임에 남길 수 있는 신청 기록은 하나.
  --      취소 후 재신청은 이번 구현에서 허용하지 않는다(docs/design.md 정책 Q1 참고).
  CONSTRAINT uq_application_meeting_user UNIQUE (meeting_id, user_id)
);

CREATE INDEX idx_applications_meeting_status ON applications (meeting_id, status);
CREATE INDEX idx_applications_user           ON applications (user_id, created_at DESC);

-- ---------------------------------------------------------------------
-- audit_logs : 누가·무엇을·어떤 상태에서 바꿨는지 추적 기록
--              (11주차 "추적 기록: 행위자 · 변경 전후 상태 · 판단 사유")
-- ---------------------------------------------------------------------
CREATE TABLE audit_logs (
  id            BIGSERIAL PRIMARY KEY,
  actor_id      BIGINT      REFERENCES users(id) ON DELETE SET NULL,
  action        TEXT        NOT NULL,
  target_type   TEXT        NOT NULL,
  target_id     BIGINT      NOT NULL,
  before_status TEXT,
  after_status  TEXT,
  reason        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_target ON audit_logs (target_type, target_id, created_at DESC);
