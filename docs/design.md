# 같이 먹을래? — 설계 문서

웹서비스설계 Term Project · 2026학년도 2학기
학번 202410034 · 이름 승연

> 한 문장 정의: **학생이 맛집 모임을 열고, 다른 학생이 참가를 신청하면 주최자가 정원 안에서 승인하는 서비스.**

---

## 1. 서비스 소개와 범위

### 해결하려는 문제
혼자 가기 애매한 식당에 같이 갈 사람을 찾는 과정이 단체 채팅방 공지로 흩어져 있습니다.
누가 신청했는지, 자리가 남았는지, 언제까지 신청할 수 있는지가 기록으로 남지 않습니다.
이 서비스는 **모집 → 신청 → 승인 → 완료**를 하나의 기록으로 남기고, 그 과정의 규칙을 서버가 보증합니다.

### 역할

| 역할 | 할 수 있는 일 |
|---|---|
| 비로그인 | 모임 목록·상세 조회 (검색·정렬·페이지네이션) |
| 학생(USER) | 모임 등록, 참가 신청, 본인 신청 취소, 내 신청 목록 |
| 주최자 | 그 모임을 만든 학생. 자기 모임의 신청만 승인·거절, 조기 마감·완료·취소 |
| 관리자(ADMIN) | 모임 강제 취소, 전체 신청 조회 |

주최자는 별도 계정이 아니라 **그 모임을 만든 학생**입니다.
즉 같은 사용자가 어떤 모임에서는 주최자, 다른 모임에서는 신청자가 됩니다.
그래서 권한 검사는 "역할"만으로는 부족하고, **대상 데이터의 소유권**까지 함께 봐야 합니다.

### 구현 범위

구현함: 회원가입·로그인(JWT), 모임 CRUD, 목록 검색·정렬·페이지네이션, 참가 신청, 승인·거절,
본인 취소, 상태 전이(마감·완료·취소), 정원 동시성 제어, 감사 로그, 자동 테스트, Swagger 문서, JCloud 배포.

구현하지 않음(보고서에 사유와 함께 기재): 실시간 채팅, 외부 결제, 푸시·이메일 알림, 소셜 로그인,
이미지 업로드. Term Project 안내문 04장에서 "필수가 아니다"라고 명시한 항목이며,
핵심 업무 흐름을 끝까지 완성하는 쪽에 시간을 쓰기 위해 제외했습니다.

---

## 2. 상태 설계

### 모임(Meeting)

```
              주최자 조기 마감
              또는 정원 충족
  OPEN 모집중 ─────────────────> CLOSED 마감
     │                             │
     │                             │ 주최자 완료 처리
     │                             v
     │                        COMPLETED 완료
     │
     └── 주최자·관리자 취소 ──> CANCELED 취소

  COMPLETED / CANCELED 는 종료 상태이며 추가 변경을 받지 않는다.
```

### 참가 신청(Application)

```
                    ┌── 주최자 승인 ──> APPROVED 승인
  PENDING 승인 대기 ─┼── 주최자 거절 ──> REJECTED 거절
                    └── 신청자 취소 ──> CANCELED 취소

  취소·거절된 신청을 다시 승인할 수 없다. (취소 후 승인 불가)
```

### 행동 · 주체 · 허용 조건

| 행동 | 주체 | 허용 조건 | 위반 시 코드 |
|---|---|---|---|
| 모임 등록 | 로그인 학생 | 정원 1~50, 마감 > 현재, 마감 < 모임 시각 | `VALIDATION` |
| 모임 수정 | 주최자 | 상태가 `OPEN`, 정원을 승인 인원 밑으로 줄이지 않음 | `FORBIDDEN` / `INVALID_MEETING_STATE` |
| 참가 신청 | 로그인 학생 | 모임 `OPEN` · 서버 시각 < 마감 · 본인 모임 아님 · 기존 신청 없음 | `DEADLINE_PASSED` / `SELF_APPLICATION` / `DUPLICATE_APPLICATION` |
| 신청 취소 | 신청자 본인 | 본인 신청이며 상태가 `PENDING` | `FORBIDDEN` / `INVALID_APPLICATION_STATE` |
| 승인 | 그 모임의 주최자 | 신청 `PENDING` · 모임이 `OPEN` 또는 `CLOSED` · 승인 인원 < 정원 | `FORBIDDEN` / `CAPACITY_FULL` |
| 거절 | 그 모임의 주최자 | 신청 `PENDING` · 모임이 `OPEN` 또는 `CLOSED` | `INVALID_APPLICATION_STATE` |
| 조기 마감 | 주최자 | 모임 `OPEN` | `INVALID_MEETING_STATE` |
| 완료 처리 | 주최자 | 모임 `CLOSED` | `INVALID_MEETING_STATE` |
| 모임 취소 | 주최자 또는 관리자 | 모임 `OPEN` 또는 `CLOSED` | `FORBIDDEN` |

---

## 3. 업무 규칙 R1~R5

| # | 규칙 | 지키는 방법 | 검증 |
|---|---|---|---|
| **R1** | 같은 학생·같은 모임 신청은 **1건** | `UNIQUE(meeting_id, user_id)` 제약 + 서버 사전 조회. 동시 요청은 제약이 최종적으로 막고, `23505` 를 `DUPLICATE_APPLICATION` 으로 바꿔 안내 | T2, T2b |
| **R2** | **마감 시각 이후 신청 불가** | DB의 `now() < deadline_at`. 클라이언트 시각을 믿지 않음 | T5 |
| **R3** | **승인 인원 ≤ 정원** | 트랜잭션 안에서 모임 행을 `FOR UPDATE` 로 잠근 뒤 카운트→승인 | T4 |
| **R4** | 취소·거절된 신청은 **승인 불가** | 잠금 안에서 신청 상태를 **다시 읽어** 판단 | T3 |
| **R5** | 승인은 **그 모임의 주최자만** | `meeting.owner_id === actor.id` (관리자 예외) | T6 |

### 정해 둔 정책 (임의로 가정하지 않고 명시)

- **Q1. 취소 후 재신청을 허용할까?** → **불허.** 고유 기준을 `(모임, 학생)` 으로 두었기 때문에,
  한 번 취소하면 같은 모임에 다시 신청할 수 없습니다. 노쇼·연속 취소를 막기 위한 선택입니다.
  허용하도록 정책이 바뀌면 고유 기준도 다시 검토해야 합니다
  (`PENDING`/`APPROVED` 행에만 적용되는 부분 유니크 인덱스로 교체).
- **Q2. "마감 시각까지"가 마감 정각을 포함할까?** → **포함하지 않음.**
  허용 조건은 `서버 처리 시각 < 마감 시각` 입니다. 시간대는 `Asia/Seoul`.
- **Q3. 승인된 신청을 본인이 취소할 수 있을까?** → **이번 구현에서는 불가.**
  주최자의 재조정이 필요한 별개의 업무이므로 `cancel()` 에 섞지 않았습니다.
  필요하면 "승인 취소 요청" 이라는 다른 업무로 추가합니다.
- **Q4. 정원이 다 찼는데 들어온 신청은?** → **받습니다(PENDING).**
  정원에 포함되는 것은 **승인된 참가자**뿐이며, 정원 검사는 승인 단계에서 합니다.
  누가 승인될지는 주최자가 고릅니다.
- **Q5. 정원이 모두 차면?** → 같은 트랜잭션에서 모임을 **자동으로 `CLOSED`** 로 바꿉니다.
- **Q6. 마감된(`CLOSED`) 모임의 대기 신청은?** → **승인·거절할 수 있습니다.**
  "마감"은 더 이상 **새 신청을 받지 않는다**는 뜻이지, 이미 들어온 신청의 처리를 막는다는 뜻이 아닙니다.
  주최자가 모집을 닫고 나서 명단을 확정하는 흐름이 자연스럽기 때문입니다.
  완료(`COMPLETED`)·취소(`CANCELED`)는 종료 상태이므로 더 이상 결정하지 않습니다.
  이 정책 덕분에, 정원이 차서 자동 마감된 모임에 남은 신청을 승인하려 하면
  `INVALID_MEETING_STATE` 가 아니라 이유가 분명한 `CAPACITY_FULL` 이 돌아갑니다.

---

## 4. 데이터 모델

```
users                      meetings                         applications
───────────────            ──────────────────────           ─────────────────────────
id          PK             id            PK                 id          PK
email       UNIQUE         owner_id      FK→users           meeting_id  FK→meetings
password_hash              title, place, menu, description   user_id     FK→users
name                       meet_at       TIMESTAMPTZ         status      PENDING|APPROVED
role        USER|ADMIN     deadline_at   TIMESTAMPTZ                     |REJECTED|CANCELED
created_at                 capacity      INT  CHECK 1..50    message
                           status        OPEN|CLOSED|        created_at
                                         COMPLETED|CANCELED  decided_at, decided_by
                           view_count                        UNIQUE(meeting_id,user_id) ← R1
                           CHECK(deadline_at < meet_at)

audit_logs : actor_id, action, target_type, target_id, before_status, after_status, reason, created_at
```

**DB 선택 이유**: PostgreSQL.
R3(정원)은 "확인과 변경 사이에 다른 요청이 끼어드는" 문제이므로 행 잠금(`SELECT … FOR UPDATE`)이
필요하고, 11주차에서 참고 자료로 제시한 것도 PostgreSQL 제약·트랜잭션·동시성 제어입니다.
이전 과제에서 쓰던 `sql.js` 는 단일 프로세스 메모리 DB라 동시 요청을 재현할 수 없어 교체했습니다.

**잠금 순서 고정**: 항상 `meetings` → `applications` 순으로 잠급니다.
두 자원을 다른 순서로 잠그는 요청이 섞이면 교착이 생길 수 있기 때문입니다.

---

## 5. API

| Method | Path | 권한 | 설명 |
|---|---|---|---|
| GET | `/api/health` | 공개 | 상태 확인 |
| POST | `/api/auth/signup` | 공개 | 회원가입 (bcrypt 해시) |
| POST | `/api/auth/login` | 공개 | JWT 발급 |
| GET | `/api/auth/me` | 인증 | 내 정보 |
| GET | `/api/meetings` | 공개 | 목록 · `search` `sort` `status` `page` `limit` |
| POST | `/api/meetings` | 인증 | 모임 등록 |
| GET | `/api/meetings/:id` | 공개 | 상세 (조회수 증가) |
| PATCH | `/api/meetings/:id` | 주최자 | 수정 (OPEN일 때만) |
| POST | `/api/meetings/:id/close` | 주최자 | 조기 마감 |
| POST | `/api/meetings/:id/complete` | 주최자 | 완료 처리 |
| POST | `/api/meetings/:id/cancel` | 주최자·관리자 | 취소 (대기 신청 일괄 정리) |
| POST | `/api/meetings/:id/applications` | 인증 | **참가 신청** |
| GET | `/api/meetings/:id/applications` | 주최자 | 신청 명단 |
| GET | `/api/me/applications` | 인증 | 내 신청 목록 |
| GET | `/api/applications/:id` | 본인·주최자 | 신청 상세 |
| POST | `/api/applications/:id/approve` | 주최자 | **승인** |
| POST | `/api/applications/:id/reject` | 주최자 | 거절 |
| DELETE | `/api/applications/:id` | 본인 | 신청 취소 |
| — | `/api-docs` | 공개 | Swagger UI |

### 실패 응답 규격

```json
{ "code": "CAPACITY_FULL", "message": "정원이 마감되어 승인할 수 없습니다." }
```

| 상태 | code |
|---|---|
| 400 | `VALIDATION` |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 409 | `DUPLICATE_EMAIL`, `DUPLICATE_APPLICATION`, `DEADLINE_PASSED`, `CAPACITY_FULL`, `INVALID_MEETING_STATE`, `INVALID_APPLICATION_STATE`, `SELF_APPLICATION` |
| 500 | `INTERNAL` |

---

## 6. 구현 구조

```
backend/src/
├─ server.js        실행 진입점 · 환경변수 검사
├─ app.js           Express 조립 · CORS · 로깅 · Swagger
├─ db.js            커넥션 풀 · withTransaction()
├─ auth.js          JWT 발급·검증, bcrypt  ← jwt-board 재사용
├─ errors.js        { code, message } 규격  ← jwt-board 재사용
├─ validate.js      방어적 파싱 · 정렬 화이트리스트  ← week09-board 재사용
├─ openapi.js       OpenAPI 3.0 명세
├─ routes/index.js  HTTP 입출력만
└─ services/
   ├─ userService.js          회원가입·로그인
   ├─ meetingService.js       모임 상태 전이 · 소유권 검사 · 잠금 헬퍼
   └─ applicationService.js   ★ R1~R5 가 모두 모여 있는 곳
```

**설계 원칙**: 허용·거부 판단은 `services/` 안에만 둡니다.
라우터는 규칙을 중복해서 쓰지 않고, 화면은 안내만 합니다.
같은 "본인 취소" 업무가 웹·관리 도구 어디서 들어오든 같은 함수를 지나게 하기 위해서입니다.

### 승인 처리 순서 (applicationService.decide)

```
1. 신청이 어느 모임인지 조회 (잠금 없음)
2. meetings 행을 FOR UPDATE 로 잠금          ← 여기서부터 경쟁이 직렬화된다
3. [R5] 그 모임의 주최자인가?                 아니면 403
4.      모임이 OPEN 또는 CLOSED 인가?         아니면 409 (완료·취소는 종료 상태)
5. [R4] applications 행을 다시 읽어 PENDING?  아니면 409  (취소됐을 수 있다)
6. [R3] 승인 인원 < 정원?                     아니면 409
7. UPDATE applications
8. 정원이 찼으면 UPDATE meetings → CLOSED     (같은 트랜잭션)
9. audit_logs 기록
   → COMMIT. 중간에 실패하면 7~9 가 전부 되돌아간다.
```

---

## 7. 검증 계획

| # | 준비 상태 | 수행 동작 | 예상 결과 |
|---|---|---|---|
| T1 | 모임(정원 2), 신청자 1명 | 신청 → 승인 | 201 → 200, 승인 인원 1 |
| T2 | 모임, 신청자 1명 | 같은 사용자가 두 번 신청 | 2번째 409, 기록 1건 |
| T2b | 〃 | 두 요청을 **동시** 전송 | 하나만 201, 기록 1건 |
| T3 | 신청 1건(PENDING) | 본인 취소 후 주최자 승인 | 409, 취소 상태 유지 |
| T4 | 정원 1, 신청 2건 | 두 승인을 **동시** 전송 | 하나만 200, 승인 인원 ≤ 정원 |
| T5 | 모임 | 마감 1분 전 신청 / 마감 후 신청 | 201 / 409 `DEADLINE_PASSED` |
| T6 | 신청 1건 | 제3자·신청자 본인이 승인 시도 | 403, 상태 유지 |
| T6b | 신청 1건 | 제3자가 취소 시도 | 403, 상태 유지 |
| T7 | 모임 | 비로그인 신청 / 비로그인 목록 조회 | 401 / 200 |
| T7b | 본인 모임 | 본인이 신청 | 409 `SELF_APPLICATION` |
| T8 | 정원 1, 신청 1건 | 승인 저장 직후 장애 주입 | 500, 신청·모임 모두 롤백, 재시도 시 성공 |
| S1 | 모임 | 마감 후 신청 / 완료 후 재마감 | 409 |
| S2 | 대기 신청 있는 모임 | 모임 취소 | 신청도 함께 REJECTED |
| S3 | 모임 3건 | 검색·잘못된 정렬 키·범위 밖 limit | 교정된 meta |
| S4 | — | 마감 > 모임 시각으로 등록 | 400 |

**장애 주입**: `FAULT_INJECT=approve_after_update` 환경변수를 켜면 승인 UPDATE 직후 강제로 예외를
던집니다. 운영에서는 비워 둡니다. 트랜잭션이 실제로 되돌아가는지 눈으로 확인하기 위한 장치입니다.

---

## 8. 기존 코드 재사용 구분

| 출처 | 가져온 것 | 새로 만든 것 / 바꾼 이유 |
|---|---|---|
| `jwt-board` (JWT 과제) | `auth.js` 의 토큰 발급·검증 구조, `errors.js` 의 `{code,message}` 규격, Vue 화면 구성 | 저장소를 `sql.js` → PostgreSQL 로 교체. 동시 요청을 제어하려면 행 잠금이 필요하기 때문 |
| `week09-board` (9주차) | 방어적 파라미터 파싱, 정렬 화이트리스트, `{items, meta}` 응답 봉투 | 메모리 배열 대신 SQL 질의로 이전, `ILIKE` 검색 추가 |
| 신규 | 모임·신청 도메인 전체, R1~R5, 트랜잭션 승인, 상태 전이, 감사 로그, OpenAPI 명세, T1~T8 | — |

---

## 9. 구현 중 알게 된 것

- **트랜잭션 안에서 다른 커넥션으로 읽으면 안 된다.**
  상태를 바꾼 뒤 `getById()` 를 트랜잭션 콜백 안에서 호출했더니, 풀의 다른 커넥션이
  **아직 커밋되지 않은 변경을 보지 못해** 예전 값(`OPEN`)을 돌려줬습니다.
  커밋이 끝난 뒤에 다시 읽도록 고쳤습니다. (S1·S2 테스트가 이 문제를 잡아냈습니다.)
- **거절 사유는 원인에 가장 가까운 것으로.**
  정원이 차서 자동 마감된 모임을 승인하려 할 때 처음에는 `INVALID_MEETING_STATE` 가 나왔습니다.
  사용자에게는 "정원이 마감되었다"가 진짜 이유이므로 Q6 정책으로 바꿨습니다. (T4)
- **거절 직후 상태를 다시 읽는 코드가 실패 이유를 지웠다.**
  화면은 어떤 동작이 끝나면 항상 `load()` 로 현재 상태를 다시 읽는데, 이 함수가 시작할 때
  오류 메시지를 비우고 있었습니다. 서버는 409와 이유를 보냈는데 화면에는 아무것도 뜨지 않았습니다.
  **자동 테스트는 API 응답만 보므로 잡지 못했고**, 브라우저에서 중복 신청을 재현하다 발견했습니다.
  실제 화면 확인이 따로 필요한 이유를 보여 준 사례입니다.

## 10. 남은 과제

- [ ] JCloud 배포 및 외부 접속 확인
- [ ] 멱등성 키(`Idempotency-Key`)로 "응답을 받지 못한 재시도" 처리 — 11주차 p.18
- [ ] 승인된 신청의 취소 요청 업무 (Q3)
