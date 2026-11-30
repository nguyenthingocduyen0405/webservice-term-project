/**
 * 보고서용 도식 생성: ERD 와 상태 전이도.
 *
 *   cd tools && npm run diagrams
 *
 * SVG 를 직접 그린 뒤 Chrome(Playwright)으로 PNG 를 찍어 docs/evidence/ 에 저장합니다.
 * 보고서 서식 규칙에 맞춰 검정 선과 글자, 한 가지 글꼴만 씁니다.
 */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const OUT = path.join(__dirname, "..", "docs", "evidence");
const FONT = `"Malgun Gothic", "맑은 고딕", sans-serif`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ── ERD ──────────────────────────────────────────────────────────
const HEAD = 34;
const ROW = 26;
const BOX_W = 310;

const tables = {
  users: {
    x: 30, y: 250,
    cols: [
      ["PK", "id", "BIGSERIAL"],
      ["UQ", "email", "TEXT"],
      ["", "password_hash", "TEXT (bcrypt)"],
      ["", "name", "TEXT"],
      ["", "role", "USER | ADMIN"],
      ["", "created_at", "TIMESTAMPTZ"],
    ],
  },
  meetings: {
    x: 455, y: 40,
    cols: [
      ["PK", "id", "BIGSERIAL"],
      ["FK", "owner_id", "-> users.id"],
      ["", "title, place, menu", "TEXT"],
      ["", "description", "TEXT"],
      ["", "meet_at", "TIMESTAMPTZ"],
      ["", "deadline_at", "TIMESTAMPTZ"],
      ["", "capacity", "INT (1 ~ 50)"],
      ["", "status", "meeting_status"],
      ["", "view_count", "INT"],
      ["", "created_at, updated_at", "TIMESTAMPTZ"],
    ],
    foot: "CHECK (deadline_at < meet_at)",
  },
  applications: {
    x: 455, y: 430,
    cols: [
      ["PK", "id", "BIGSERIAL"],
      ["FK", "meeting_id", "-> meetings.id"],
      ["FK", "user_id", "-> users.id"],
      ["", "status", "application_status"],
      ["", "message", "TEXT"],
      ["", "created_at", "TIMESTAMPTZ"],
      ["", "decided_at", "TIMESTAMPTZ"],
      ["FK", "decided_by", "-> users.id"],
    ],
    foot: "UNIQUE (meeting_id, user_id)",
  },
  audit_logs: {
    x: 880, y: 250,
    cols: [
      ["PK", "id", "BIGSERIAL"],
      ["FK", "actor_id", "-> users.id"],
      ["", "action", "TEXT"],
      ["", "target_type", "TEXT"],
      ["", "target_id", "BIGINT"],
      ["", "before_status", "TEXT"],
      ["", "after_status", "TEXT"],
      ["", "reason", "TEXT"],
      ["", "created_at", "TIMESTAMPTZ"],
    ],
  },
};

const boxH = (t) => HEAD + t.cols.length * ROW + (t.foot ? ROW : 0) + 6;
const rowY = (t, i) => t.y + HEAD + i * ROW + ROW / 2; // 행 가운데 y

function drawTable(name, t) {
  const h = boxH(t);
  const parts = [
    `<rect x="${t.x}" y="${t.y}" width="${BOX_W}" height="${h}" fill="#fff" stroke="#000" stroke-width="1.6"/>`,
    `<rect x="${t.x}" y="${t.y}" width="${BOX_W}" height="${HEAD}" fill="#e6e6e6" stroke="#000" stroke-width="1.6"/>`,
    `<text x="${t.x + BOX_W / 2}" y="${t.y + 23}" text-anchor="middle" font-size="17" font-weight="700">${name}</text>`,
  ];
  t.cols.forEach(([key, col, type], i) => {
    const cy = rowY(t, i) + 5;
    parts.push(`<text x="${t.x + 10}" y="${cy}" font-size="11.5" font-weight="700">${key}</text>`);
    parts.push(`<text x="${t.x + 40}" y="${cy}" font-size="14"${key === "PK" ? ' font-weight="700"' : ""}>${esc(col)}</text>`);
    parts.push(`<text x="${t.x + BOX_W - 10}" y="${cy}" font-size="12" text-anchor="end" fill="#444">${esc(type)}</text>`);
  });
  if (t.foot) {
    const fy = t.y + HEAD + t.cols.length * ROW;
    parts.push(`<line x1="${t.x}" y1="${fy + 2}" x2="${t.x + BOX_W}" y2="${fy + 2}" stroke="#000" stroke-dasharray="4 3"/>`);
    parts.push(`<text x="${t.x + 10}" y="${fy + 19}" font-size="12.5" font-style="italic">${esc(t.foot)}</text>`);
  }
  return parts.join("\n");
}

const label = (x, y, s, anchor = "middle") =>
  `<text x="${x}" y="${y}" font-size="15" font-weight="700" text-anchor="${anchor}">${s}</text>`;

function erdSvg() {
  const { users: U, meetings: M, applications: A, audit_logs: L } = tables;
  const uR = U.x + BOX_W;
  const lines = [];
  const path_ = (d, dash) =>
    `<path d="${d}" fill="none" stroke="#000" stroke-width="1.6"${dash ? ' stroke-dasharray="6 4"' : ""}/>`;

  // users 1 -- N meetings.owner_id
  const y1 = rowY(U, 0), y1b = rowY(M, 1);
  lines.push(path_(`M ${uR} ${y1} H 400 V ${y1b} H ${M.x}`));
  lines.push(label(uR + 12, y1 - 6, "1", "start"), label(M.x - 10, y1b - 6, "N", "end"));
  lines.push(`<text x="394" y="${(y1 + y1b) / 2}" font-size="12" text-anchor="end">owner_id</text>`);

  // users 1 -- N applications.user_id
  const y2 = rowY(U, 3), y2b = rowY(A, 2);
  lines.push(path_(`M ${uR} ${y2} H 380 V ${y2b} H ${A.x}`));
  lines.push(label(uR + 12, y2 - 6, "1", "start"), label(A.x - 10, y2b - 6, "N", "end"));
  lines.push(`<text x="385" y="${(y2 + y2b) / 2 + 30}" font-size="12">user_id</text>`);

  // users 1 -- N applications.decided_by (점선: 선택)
  const ux = U.x + BOX_W / 2, uB = U.y + boxH(U), y3b = rowY(A, 7);
  lines.push(path_(`M ${ux} ${uB} V ${y3b} H ${A.x}`, true));
  lines.push(label(ux + 10, uB + 18, "1", "start"), label(A.x - 10, y3b - 6, "N", "end"));
  lines.push(`<text x="${ux + 10}" y="${y3b - 8}" font-size="12">decided_by (승인·거절한 사람)</text>`);

  // meetings 1 -- N applications.meeting_id
  const mx = M.x + BOX_W / 2, mB = M.y + boxH(M);
  lines.push(path_(`M ${mx} ${mB} V ${A.y}`));
  lines.push(label(mx + 10, mB + 17, "1", "start"), label(mx + 10, A.y - 6, "N", "start"));
  lines.push(`<text x="${mx + 26}" y="${(mB + A.y) / 2 + 5}" font-size="12">meeting_id</text>`);

  // users 1 -- N audit_logs.actor_id (위로 돌아감)
  const ax = L.x + BOX_W / 2, top = 18;
  lines.push(path_(`M ${ux} ${U.y} V ${top} H ${ax} V ${L.y}`, true));
  lines.push(label(ux + 10, U.y - 8, "1", "start"), label(ax + 10, L.y - 8, "N", "start"));
  lines.push(`<text x="${ax + 10}" y="${top + 30}" font-size="12">actor_id (NULL 허용)</text>`);

  const W = L.x + BOX_W + 30, H = A.y + boxH(A) + 30;
  return { W, H, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family='${FONT}'>
<rect width="100%" height="100%" fill="#fff"/>
${lines.join("\n")}
${Object.entries(tables).map(([n, t]) => drawTable(n, t)).join("\n")}
<g font-size="12.5">
  <text x="30" y="${H - 52}">PK 기본키, FK 외래키, UQ 유일</text>
  <line x1="30" y1="${H - 34}" x2="70" y2="${H - 34}" stroke="#000" stroke-width="1.6"/><text x="78" y="${H - 30}">필수 관계</text>
  <line x1="30" y1="${H - 14}" x2="70" y2="${H - 14}" stroke="#000" stroke-width="1.6" stroke-dasharray="6 4"/><text x="78" y="${H - 10}">선택 관계 (NULL 허용)</text>
</g>
</svg>` };
}

// ── 상태 전이도 ───────────────────────────────────────────────────
function stateBox(x, y, w, title, sub, terminal) {
  const h = 58;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#fff" stroke="#000" stroke-width="${terminal ? 3 : 1.6}"/>
<text x="${x + w / 2}" y="${y + 25}" text-anchor="middle" font-size="16" font-weight="700">${title}</text>
<text x="${x + w / 2}" y="${y + 45}" text-anchor="middle" font-size="13">${sub}</text>`;
}
const arrow = (d, text, tx, ty, anchor = "middle") =>
  `<path d="${d}" fill="none" stroke="#000" stroke-width="1.6" marker-end="url(#ah)"/>` +
  (text ? text.split("\n").map((t, i) =>
    `<text x="${tx}" y="${ty + i * 16}" font-size="12.5" text-anchor="${anchor}">${esc(t)}</text>`).join("") : "");

function stateSvg() {
  const W = 1180, H = 470, bw = 170;
  const s = [];
  // 모임
  s.push(`<text x="20" y="32" font-size="18" font-weight="700">모임 (meetings.status)</text>`);
  const r1 = 70, r2 = 250;
  s.push(stateBox(20, r1, bw, "OPEN", "모집중"));
  s.push(stateBox(330, r1, bw, "CLOSED", "마감"));
  s.push(stateBox(330 + 0, r2 + 80, bw, "COMPLETED", "완료", true));
  s.push(stateBox(20, r2 + 80, bw, "CANCELED", "취소", true));
  s.push(arrow(`M ${20 + bw} ${r1 + 29} H 326`, "주최자 조기 마감\n또는 정원 충족(자동)", 265, r1 - 14));
  s.push(arrow(`M ${330 + bw / 2} ${r1 + 58} V ${r2 + 76}`, "주최자 완료 처리", 330 + bw / 2 + 8, r1 + 150, "start"));
  s.push(arrow(`M ${20 + bw / 2} ${r1 + 58} V ${r2 + 76}`, "주최자·관리자 취소", 20 + bw / 2 + 8, r1 + 120, "start"));
  s.push(arrow(`M 345 ${r1 + 58} L ${20 + bw - 10} ${r2 + 76}`, "주최자·관리자 취소", 262, r1 + 205, "start"));
  s.push(`<text x="20" y="${r2 + 170}" font-size="12.5">취소되면 대기 중 신청은 같은 트랜잭션에서 REJECTED 처리</text>`);

  // 신청
  const ox = 620;
  s.push(`<line x1="${ox - 30}" y1="20" x2="${ox - 30}" y2="${H - 50}" stroke="#999" stroke-dasharray="4 4"/>`);
  s.push(`<text x="${ox}" y="32" font-size="18" font-weight="700">참가 신청 (applications.status)</text>`);
  const py = 190;
  s.push(stateBox(ox, py, bw, "PENDING", "승인 대기"));
  const tx = ox + 360;
  s.push(stateBox(tx, 70, bw, "APPROVED", "참가 승인", true));
  s.push(stateBox(tx, py, bw, "REJECTED", "거절", true));
  s.push(stateBox(tx, 310, bw, "CANCELED", "취소", true));
  s.push(arrow(`M ${ox + bw} ${py + 15} L ${tx - 4} ${70 + 40}`, "주최자 승인\n(정원 미만, 모임 OPEN/CLOSED)", ox + bw + 80, 70));
  s.push(arrow(`M ${ox + bw} ${py + 29} H ${tx - 4}`, "주최자 거절", ox + bw + 95, py + 22));
  s.push(arrow(`M ${ox + bw} ${py + 43} L ${tx - 4} ${310 + 18}`, "신청자 본인 취소", ox + bw + 70, 330));
  s.push(`<text x="${ox}" y="${py - 64}" font-size="12.5">로그인 학생이 신청</text>`);
  s.push(`<text x="${ox}" y="${py - 48}" font-size="12.5">(마감 전, 본인 모임 아님, 1회)</text>`);
  s.push(arrow(`M ${ox + bw / 2} ${py - 40} V ${py - 4}`, "", 0, 0));

  // 범례
  s.push(`<rect x="20" y="${H - 34}" width="40" height="22" rx="6" fill="#fff" stroke="#000" stroke-width="3"/>`);
  s.push(`<text x="70" y="${H - 18}" font-size="13">굵은 테두리 = 종료 상태. 종료 상태에서는 어떤 변경도 받지 않으며 서버가 409로 거절합니다.</text>`);

  return { W, H, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family='${FONT}'>
<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>
${s.join("\n")}
</svg>` };
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const [file, d] of [["erd.png", erdSvg()], ["state-diagram.png", stateSvg()]]) {
    const page = await browser.newPage({ viewport: { width: d.W, height: d.H }, deviceScaleFactor: 2 });
    await page.setContent(`<html><body style="margin:0">${d.svg}</body></html>`);
    await page.screenshot({ path: path.join(OUT, file), clip: { x: 0, y: 0, width: d.W, height: d.H } });
    fs.writeFileSync(path.join(OUT, file.replace(".png", ".svg")), d.svg);
    await page.close();
    console.log("ok", file, d.W, d.H);
  }
  await browser.close();
})();
