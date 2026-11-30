# 같이 먹을래? — 캠퍼스 맛집 모임 모집·참가 서비스

웹서비스설계 Term Project · 2026학년도 2학기
학번 202410034 · 이름 승연

> **학생이 맛집 모임을 열고, 다른 학생이 참가를 신청하면 주최자가 정원 안에서 승인하는 서비스.**

모집 → 신청 → 승인 → 완료까지의 흐름을 하나의 기록으로 남기고,
그 과정의 업무 규칙(중복 신청 금지 · 마감 시각 · 정원 · 상태 전이 · 주최자 권한)을 **서버가 최종 검사**합니다.

| 문서 | 내용 |
|---|---|
| [`docs/report.pdf`](docs/report.pdf) | **제출용 보고서** (설계·구현·검증·자료 활용, 22쪽) |
| [`docs/design.md`](docs/design.md) | 설계 문서 — 상태 전이, 업무 규칙, 정책 Q1~Q6 |
| [`docs/demo-script.md`](docs/demo-script.md) | 시연 영상 대본 (1~3분, 장면·시간·대사) |
| [`docs/evidence/`](docs/evidence/) | 화면 캡처 16장 · 테스트 원본 출력 · 참고용 무음 녹화본 |
| `/api-docs` | Swagger UI (서버 실행 후 <http://127.0.0.1:8000/api-docs>) |

---

## 사용 기술

| 영역 | 사용 기술 |
|---|---|
| 프론트엔드 | Vue 3.5 · Vite 6 |
| 백엔드 | Node.js 20+ · Express 5 · jsonwebtoken · bcryptjs |
| 데이터베이스 | PostgreSQL 16 (Docker) |
| 문서 | OpenAPI 3.0 · Swagger UI |
| 테스트 | `node:test` + fetch (실제 DB 연동) |

---

## 프로젝트 구조

```text
term-project/
├─ docker-compose.yml       PostgreSQL 16
├─ docs/design.md           설계 문서(상태 전이 · 업무 규칙 · 검증 계획)
├─ docs/report.pdf          보고서
├─ deploy/                  JCloud 배포용 nginx 설정 · systemd 서비스
├─ backend/
│  ├─ db/schema.sql         스키마 + 제약(UNIQUE·CHECK)
│  ├─ db/reset.js           DB 초기화 + 예시 데이터
│  ├─ src/
│  │  ├─ server.js app.js db.js auth.js errors.js validate.js openapi.js
│  │  ├─ routes/index.js    HTTP 입출력만 담당
│  │  └─ services/          ★ 업무 규칙이 모여 있는 곳
│  │     ├─ userService.js
│  │     ├─ meetingService.js
│  │     └─ applicationService.js
│  └─ tests/api.test.js     T1~T8 · S1~S4
└─ frontend/
   └─ src/
      ├─ api.js             토큰 보관 · 실패 코드 전달
      ├─ App.vue
      └─ components/        AuthView · MeetingList · MeetingDetail · MeetingForm · MyApplications
```

---

## 실행 환경

| 항목 | 버전 |
|---|---|
| 운영체제 | Windows 11 (개발) / Ubuntu 24.04 (JCloud 배포) |
| Node.js | v24.18.0 (요구: 20.19 이상) |
| Docker | 29.x (PostgreSQL 컨테이너용) |

---

## 설치와 실행

### 1. 데이터베이스 띄우기

```sh
docker compose up -d db
```

PostgreSQL 16이 `127.0.0.1:5432` 에 뜹니다. 상태 확인:

```sh
docker inspect --format "{{.State.Health.Status}}" meetup-db   # healthy
```

### 2. 백엔드

```sh
cd backend
npm install
cp .env.example .env          # Windows: copy .env.example .env
```

`.env` 의 `JWT_SECRET` 에 새 난수 키를 넣습니다(64자리 16진수).
값이 없거나 32자 미만이면 서버가 **시작하지 않습니다**.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

DB 초기화 + 예시 데이터 투입:

```sh
npm run db:reset
```

서버 실행:

```sh
npm start
```

- API: <http://127.0.0.1:8000/api>
- 상태 확인: <http://127.0.0.1:8000/api/health> → `{"status":"ok","service":"meetup-api"}`
- API 문서: <http://127.0.0.1:8000/api-docs>

### 3. 프론트엔드

백엔드를 켜 둔 채 새 터미널에서:

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173
```

개발 중에는 Vite 프록시가 `/api` 요청을 백엔드로 넘깁니다.
배포본을 만들 때는 `frontend/.env` 에 배포된 API 주소를 넣습니다.

```sh
cp .env.example .env     # VITE_API_BASE=https://<배포 주소>
npm run build            # dist/ 생성
```

> 배포 후에는 브라우저 개발자 도구 Network 탭에서 요청 주소가 `localhost` 가 아니라
> **배포된 API 주소**인지 반드시 확인합니다.

---

## 환경변수

### backend/.env

| 이름 | 설명 |
|---|---|
| `PORT` | 서버 포트 (기본 8000) |
| `DATABASE_URL` | PostgreSQL 접속 문자열 |
| `JWT_SECRET` | 토큰 서명 키. 64자리 16진수 권장. **저장소에 넣지 않습니다** |
| `TOKEN_TTL` | 토큰 유효 시간(초). 기본 3600 |
| `CORS_ORIGIN` | 허용할 프론트엔드 출처. 쉼표로 여러 개 |
| `SEED_PASSWORD` | 예시 계정 비밀번호 (db:reset 전용) |
| `SEED_SHIFT_DAYS` | 예시 모임의 모임·마감 시각을 N일 뒤로 미룸 (기본 0, 배포본 40) |
| `FAULT_INJECT` | **테스트 전용.** `approve_after_update` 로 두면 승인 저장 직후 강제 실패 |

### frontend/.env

| 이름 | 설명 |
|---|---|
| `VITE_API_BASE` | 배포된 API 주소. 비우면 같은 출처(`/api`) |

비밀번호·비밀키·토큰은 저장소에 커밋하지 않습니다.
역할별 테스트 계정 정보는 LMS 제출란에 적습니다.

---

## 예시 계정 (`npm run db:reset` 이후)

| 이메일 | 역할 | 비고 |
|---|---|---|
| `minji@jbnu.ac.kr` | 주최자 | 모임 2건 보유, 신청 명단 확인 가능 |
| `junho@jbnu.ac.kr` | 신청자 | 민지 모임에 대기 중 신청 1건 |
| `seoyeon@jbnu.ac.kr` | 신청자 | 승인된 신청 1건 |
| `doyun@jbnu.ac.kr` | 신청자 | 정원 1명짜리 모임 주최 |
| `admin@jbnu.ac.kr` | 관리자 | 모임 강제 취소 |

비밀번호는 모두 `password1234` (`SEED_PASSWORD` 로 변경 가능).

---

## 테스트

```sh
cd backend
npm test
```

실제 PostgreSQL에 붙어서 돌아갑니다(`docker compose up -d db` 가 먼저 필요).
각 테스트는 스키마를 다시 적용해 빈 상태에서 시작합니다.

```text
✔ T1  정상 흐름: 신청 -> 승인 -> 명단과 승인 인원에 반영
✔ T2  중복 신청: 두 번째 요청은 409, 신청 기록은 1건만 남는다
✔ T2b 중복 신청 동시 전송: 두 요청이 겹쳐도 기록은 1건
✔ T3  취소 후 승인 시도: 409로 거부되고 취소 상태가 유지된다
✔ T4  정원 경쟁: 동시 승인 요청 중 하나만 성공하고 승인 인원은 정원 이하
✔ T5  마감 경계: 마감 전은 접수, 마감 시각 이후는 DEADLINE_PASSED
✔ T6  권한 위반: 그 모임의 주최자가 아니면 승인할 수 없다
✔ T6b 본인 신청만 취소할 수 있다
✔ T7  인증: 비로그인 신청은 401, 목록 조회는 공개
✔ T7b 본인 모임에는 신청할 수 없다
✔ T8  트랜잭션: 승인 저장 직후 실패하면 전부 되돌아간다
✔ S1  상태 전이: 종료된 모임에서는 추가 변경을 받지 않는다
✔ S2  모임 취소: 대기 중이던 신청도 같은 트랜잭션에서 정리된다
✔ S3  목록 질의: 검색·정렬·페이지네이션과 범위 밖 파라미터 교정
✔ S4  입력 검증: 마감이 모임 시각보다 뒤면 거절

ℹ tests 15 · pass 15 · fail 0
```

---

## JCloud 배포

| 항목 | 값 |
|---|---|
| 접속 주소 | **http://s.jedutools.io:23101** (외부 23101 → VM 80) |
| API 문서 | http://s.jedutools.io:23101/api-docs |
| VM | Ubuntu 24.04 · Node.js 22 · PostgreSQL 16 · nginx 1.24 |

구성: nginx(80)가 `frontend/dist` 를 직접 서비스하고, `/api`·`/api-docs` 는 Express(127.0.0.1:8000)로 넘깁니다.
화면은 같은 출처의 `/api` 를 호출하므로 브라우저가 localhost 를 부르지 않습니다.
API 서버는 systemd 서비스로 등록되어 VM 재시작 후에도 자동으로 뜹니다.
역할별 테스트 계정 비밀번호는 저장소가 아니라 LMS 제출란에 적습니다.

```sh
# VM 에서 (최초 1회)
sudo apt-get install -y postgresql nginx            # Node.js 22 는 NodeSource 로 설치
sudo -u postgres psql -c "CREATE USER meetup WITH PASSWORD '<DB 비밀번호>';"
sudo -u postgres psql -c "CREATE DATABASE meetup OWNER meetup;"
git clone https://github.com/nguyenthingocduyen0405/webservice-term-project.git ~/term-project

# backend/.env 작성 (backend/.env.example 참고: DATABASE_URL, JWT_SECRET, NODE_ENV=production)
cd ~/term-project/backend && npm ci --omit=dev
SEED_PASSWORD='<시연 계정 비밀번호>' SEED_SHIFT_DAYS=40 npm run db:reset   # 채점 기간에도 모집 중인 모임이 남도록
cd ../frontend && npm ci && npm run build

sudo cp ../deploy/nginx-meetup.conf /etc/nginx/sites-available/meetup
sudo ln -sf /etc/nginx/sites-available/meetup /etc/nginx/sites-enabled/meetup
sudo rm -f /etc/nginx/sites-enabled/default && sudo nginx -t && sudo systemctl reload nginx
sudo cp ../deploy/meetup-api.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now meetup-api

# 코드 갱신
cd ~/term-project && git pull && (cd frontend && npm run build) && sudo systemctl restart meetup-api
```

---

## 증빙 재현 (tools/)

보고서에 들어간 화면 캡처와 시연 참고 영상을 다시 만들 수 있습니다.
실제 Chrome 을 Playwright 로 구동해, 사람이 조작하는 것과 같은 경로를 지나갑니다.

```sh
cd tools && npm install          # 설치된 Chrome 을 사용(브라우저 내려받지 않음)

npm run demo       # 시연용 데이터 준비 (정원 1자리 대기 2건, 마감 경과 모임 등)
npm run capture    # 화면 캡처 16장 → docs/evidence/
npm run record     # 무음 화면 녹화   → docs/evidence/demo-video/
```

> `npm run record` 가 만드는 영상은 **해설이 없는 참고용**입니다.
> 제출용 시연 영상은 [`docs/demo-script.md`](docs/demo-script.md) 의 대본대로 직접 설명하며 촬영합니다.

---

## 업무 규칙 요약

| # | 규칙 | 구현 위치 | 테스트 |
|---|---|---|---|
| R1 | 같은 학생·같은 모임 신청은 1건 | `UNIQUE(meeting_id, user_id)` + `applicationService.apply` | T2, T2b |
| R2 | 마감 시각 이후 신청 불가 (정각 불포함) | `applicationService.apply` — DB `now() < deadline_at` | T5 |
| R3 | 승인 인원 ≤ 정원 | `applicationService.decide` — `FOR UPDATE` + 트랜잭션 | T4 |
| R4 | 취소·거절된 신청은 승인 불가 | `applicationService.decide` — 잠금 후 상태 재확인 | T3 |
| R5 | 승인은 그 모임의 주최자만 | `meetingService.assertOwnerOrAdmin` | T6 |

화면에서 버튼을 숨기는 것과 무관하게, 위 판단은 모두 서버에서 이뤄집니다.

---

## 기존 코드 재사용

| 출처 | 가져온 것 | 바꾼 것 |
|---|---|---|
| `jwt-board` | JWT 발급·검증 구조, `{code,message}` 오류 규격 | 저장소를 `sql.js` → PostgreSQL (행 잠금이 필요) |
| `week09-board` | 방어적 파라미터 파싱, 정렬 화이트리스트, `{items, meta}` 봉투 | 메모리 배열 → SQL 질의, `ILIKE` 검색 추가 |
| 신규 | 모임·신청 도메인, R1~R5, 트랜잭션 승인, 상태 전이, 감사 로그, OpenAPI, T1~T8 | — |
