/**
 * 보고서 HTML 생성 (PDF 인쇄용).
 *
 *   cd tools && npm run html
 *   그 다음 Chrome 으로 PDF 인쇄: npm run pdf
 *
 * report-content.js 의 같은 내용을 Word 와 똑같은 서식 규칙으로 그립니다.
 *   글꼴 한 가지, 글자색 검정, 음영 없음, 제목 밑줄 없음, 특수문자 없음.
 */
const fs = require("node:fs");
const path = require("node:path");
const { cover, blocks } = require("./report-content");

const OUT = path.join(__dirname, "..", "docs", "report.html");

const esc = (s) => String(s)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;");

/** **굵게** 만 해석합니다. */
const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");

const td = (v) => {
  const cls = String(v) === "PASS" ? ' class="center"' : "";
  return `<td${cls}>${inline(v).replace(/\n/g, "<br />")}</td>`;
};

const render = {
  h1: (b) => `<h1>${esc(b.text)}</h1>`,
  h2: (b) => `<h2>${esc(b.text)}</h2>`,
  h3: (b) => `<h3>${esc(b.text)}</h3>`,
  p: (b) => `<p${b.muted ? ' class="muted"' : ""}>${inline(b.text)}</p>`,
  ul: (b) => `<ul>${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`,
  ol: (b) => `<ol>${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</ol>`,
  code: (b) => `<div class="code">${b.lines.map((l) => esc(l) || "&nbsp;").join("<br />")}</div>`,
  note: (b) => `<p class="note">${b.label ? `<b>${esc(b.label)}.</b> ` : ""}${inline(b.text)}</p>`,
  table: (b) => `
<table>
  <colgroup>${b.widths.map((w) => `<col style="width:${(w * 100).toFixed(1)}%" />`).join("")}</colgroup>
  <thead><tr>${b.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
  <tbody>${b.rows.map((r) => `<tr>${r.map(td).join("")}</tr>`).join("")}</tbody>
</table>`,
  figure: (b) => `
<figure>
  <img src="evidence/${b.file}" alt="" />
  <figcaption>${inline(b.caption)}</figcaption>
</figure>`,
};

const bodyHtml = blocks.map((b) => {
  const fn = render[b.t];
  if (!fn) throw new Error(`알 수 없는 블록 종류: ${b.t}`);
  return fn(b);
}).join("\n");

const coverHtml = `
<div class="cover">
  <p class="eyebrow">${esc(cover.eyebrow)}</p>
  <h1 class="cover-title">${esc(cover.title)}</h1>
  <p class="cover-sub">${esc(cover.subtitle)}</p>
  <p class="oneline">${cover.oneLiner.map(esc).join("<br />")}</p>
  <table class="info">
    ${cover.info.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}
  </table>
</div>`;

const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>${esc(cover.title)} Term Project 보고서</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }

  /* 글꼴 한 가지, 글자색 검정, 음영 없음 */
  * { box-sizing: border-box; }
  body {
    font-family: "Malgun Gothic", "맑은 고딕", sans-serif;
    color: #000;
    background: #fff;
    font-size: 10.5pt;
    line-height: 1.65;
    margin: 0;
  }

  h1, h2, h3 { color: #000; border: none; }
  h1 { font-size: 20pt; margin: 0 0 14px; page-break-before: always; page-break-after: avoid; }
  h2 { font-size: 14pt; margin: 20px 0 8px; page-break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 16px 0 6px; page-break-after: avoid; }

  p { margin: 7px 0; }
  p.muted { color: #000; }
  p.note { margin: 10px 0 12px; padding-left: 18px; }

  ul, ol { margin: 7px 0; padding-left: 22px; }
  li { margin: 3px 0; }
  ul { list-style-type: "- "; }

  .code {
    margin: 10px 0 14px;
    padding-left: 18px;
    line-height: 1.5;
    page-break-inside: avoid;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10px 0 14px;
    font-size: 9.5pt;
    page-break-inside: auto;
  }
  th, td {
    border: 1px solid #808080;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    color: #000;
  }
  th { font-weight: 700; }
  td.center { text-align: center; font-weight: 700; }
  tr { page-break-inside: avoid; }

  figure { margin: 14px 0 18px; page-break-inside: avoid; }
  figure img { width: 100%; border: 1px solid #808080; display: block; }
  figcaption { font-size: 9pt; margin-top: 6px; }

  /* 표지 */
  .cover { height: 245mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
  .cover .eyebrow { font-size: 11pt; margin: 0 0 10px; }
  .cover-title { font-size: 30pt; margin: 0 0 6px; page-break-before: avoid; }
  .cover-sub { font-size: 13pt; margin: 0 0 40px; }
  .oneline { font-size: 12pt; margin: 0 0 44px; padding-left: 16px; }
  table.info { width: 420px; font-size: 10.5pt; }
  table.info td { border: none; padding: 5px 0; }
  table.info td:first-child { width: 120px; }
</style>
</head>
<body>
${coverHtml}
${bodyHtml}
</body>
</html>
`;

fs.writeFileSync(OUT, html, "utf8");
console.log(`생성 완료: docs/report.html (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
