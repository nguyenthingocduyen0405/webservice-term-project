/**
 * 보고서 Word 파일(.docx) 생성.
 *
 *   cd tools && npm run docx
 *
 * 서식 규칙
 *   - 글꼴 한 가지(맑은 고딕)만 사용
 *   - 글자색은 전부 검정, 글자 배경(음영) 없음
 *   - 제목 아래 가로줄 없음
 *   - 특수문자 사용 안 함
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, BorderStyle,
  ImageRun, LevelFormat, convertMillimetersToTwip,
} = require("docx");

const { cover, blocks } = require("./report-content");

const DOCS = path.join(__dirname, "..", "docs");
const EV = path.join(DOCS, "evidence");
const OUT = path.join(DOCS, "report.docx");

const FONT = "맑은 고딕";
const BLACK = "000000";
const LINE = "808080"; // 표 테두리만 회색, 글자는 전부 검정
const CONTENT_WIDTH = convertMillimetersToTwip(178); // A4 210mm - 좌우 16mm

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

/** **굵게** 표시만 해석합니다. */
function runs(text, { size = 21, bold = false } = {}) {
  const out = [];
  const re = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, size, color: BLACK, bold }));
    }
    out.push(new TextRun({ text: m[1], font: FONT, size, color: BLACK, bold: true }));
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    out.push(new TextRun({ text: text.slice(last), font: FONT, size, color: BLACK, bold }));
  }
  if (!out.length) out.push(new TextRun({ text: "", font: FONT, size, color: BLACK }));
  return out;
}

const para = (text, opts = {}) =>
  new Paragraph({
    children: runs(text, opts),
    spacing: { before: opts.before ?? 60, after: opts.after ?? 110, line: 300 },
    alignment: opts.alignment,
    indent: opts.indent,
  });

// ── 블록별 렌더링 ────────────────────────────────────────────────

/** PNG 머리에서 원본 크기를 읽어, 가로 폭에 맞춘 비율 그대로의 크기를 돌려줍니다. */
function pngSize(file, width) {
  const buf = fs.readFileSync(file);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  return { width, height: Math.round((width * h) / w) };
}

const render = {
  h1: (b) => [new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text: b.text, font: FONT, size: 30, bold: true, color: BLACK })],
    spacing: { before: 0, after: 240 },
    pageBreakBefore: true,
    keepNext: true,
  })],

  h2: (b) => [new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text: b.text, font: FONT, size: 24, bold: true, color: BLACK })],
    spacing: { before: 320, after: 130 },
    keepNext: true,
  })],

  h3: (b) => [new Paragraph({
    heading: HeadingLevel.HEADING_3,
    children: [new TextRun({ text: b.text, font: FONT, size: 21, bold: true, color: BLACK })],
    spacing: { before: 240, after: 90 },
    keepNext: true,
  })],

  p: (b) => [para(b.text)],

  ul: (b) => b.items.map((item) => new Paragraph({
    children: runs(item),
    numbering: { reference: "bullets", level: 0 },
    spacing: { before: 40, after: 40, line: 300 },
  })),

  ol: (b) => b.items.map((item) => new Paragraph({
    children: runs(item),
    numbering: { reference: "steps", level: 0 },
    spacing: { before: 40, after: 40, line: 300 },
  })),

  /** 명령이나 응답 예시. 음영 없이 들여쓰기만 합니다. */
  code: (b) => b.lines.map((line, i) => new Paragraph({
    children: [new TextRun({ text: line || " ", font: FONT, size: 19, color: BLACK })],
    spacing: {
      before: i === 0 ? 120 : 0,
      after: i === b.lines.length - 1 ? 160 : 0,
      line: 260,
    },
    indent: { left: 400 },
    keepNext: i < b.lines.length - 1,
  })),

  /** 짚고 넘어갈 점. 음영 대신 라벨을 굵게 쓰고 들여씁니다. */
  note: (b) => [new Paragraph({
    children: [
      ...(b.label ? [new TextRun({ text: b.label + ". ", font: FONT, size: 20, bold: true, color: BLACK })] : []),
      ...runs(b.text, { size: 20 }),
    ],
    spacing: { before: 140, after: 170, line: 300 },
    indent: { left: 400, right: 200 },
  })],

  table: (b) => {
    const cols = b.widths.map((w) => Math.round(CONTENT_WIDTH * w));
    cols[cols.length - 1] += CONTENT_WIDTH - cols.reduce((a, c) => a + c, 0);

    const cell = (text, i, { bold = false, align } = {}) =>
      new TableCell({
        width: { size: cols[i], type: WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 110, right: 110 },
        children: String(text).split("\n").map((line, k) => new Paragraph({
          children: runs(line, { size: 19, bold }),
          alignment: align,
          spacing: { before: k === 0 ? 0 : 20, after: 0, line: 280 },
        })),
      });

    return [new Table({
      columnWidths: cols,
      width: { size: CONTENT_WIDTH, type: WidthType.DXA },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: LINE },
        bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE },
        left: { style: BorderStyle.SINGLE, size: 4, color: LINE },
        right: { style: BorderStyle.SINGLE, size: 4, color: LINE },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: LINE },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: LINE },
      },
      rows: [
        new TableRow({
          tableHeader: true,
          children: b.header.map((h, i) => cell(h, i, { bold: true })),
        }),
        ...b.rows.map((r) => new TableRow({
          children: r.map((v, i) => cell(v, i, {
            bold: String(v) === "PASS",
            align: String(v) === "PASS" ? AlignmentType.CENTER : undefined,
          })),
        })),
      ],
    }), new Paragraph({ children: [], spacing: { before: 0, after: 140 } })];
  },

  figure: (b) => [
    new Paragraph({
      children: [new ImageRun({
        data: fs.readFileSync(path.join(EV, b.file)),
        type: "png",
        transformation: pngSize(path.join(EV, b.file), 624),
      })],
      spacing: { before: 180, after: 70 },
      alignment: AlignmentType.CENTER,
      keepNext: true,
    }),
    new Paragraph({
      children: runs(b.caption, { size: 18 }),
      spacing: { before: 0, after: 240, line: 280 },
    }),
  ],
};

// ── 표지 ─────────────────────────────────────────────────────────

function renderCover() {
  const row = (k, v) => new TableRow({
    children: [
      new TableCell({
        width: { size: Math.round(CONTENT_WIDTH * 0.25), type: WidthType.DXA },
        borders: noBorders,
        margins: { top: 60, bottom: 60, left: 0, right: 0 },
        children: [new Paragraph({ children: runs(k, { size: 20 }), spacing: { before: 0, after: 0 } })],
      }),
      new TableCell({
        width: { size: Math.round(CONTENT_WIDTH * 0.75), type: WidthType.DXA },
        borders: noBorders,
        margins: { top: 60, bottom: 60, left: 0, right: 0 },
        children: [new Paragraph({ children: runs(v, { size: 20 }), spacing: { before: 0, after: 0 } })],
      }),
    ],
  });

  return [
    new Paragraph({ children: [], spacing: { after: 1500 } }),
    para(cover.eyebrow, { size: 22, after: 180 }),
    new Paragraph({
      children: [new TextRun({ text: cover.title, font: FONT, size: 60, bold: true, color: BLACK })],
      spacing: { after: 120 },
    }),
    para(cover.subtitle, { size: 26, after: 520 }),
    ...cover.oneLiner.map((line, i) => para(line, {
      size: 24,
      before: 0,
      after: i === cover.oneLiner.length - 1 ? 560 : 0,
      indent: { left: 200 },
    })),
    new Table({
      columnWidths: [Math.round(CONTENT_WIDTH * 0.25), Math.round(CONTENT_WIDTH * 0.75)],
      width: { size: CONTENT_WIDTH, type: WidthType.DXA },
      borders: noBorders,
      rows: cover.info.map(([k, v]) => row(k, v)),
    }),
  ];
}

// ── 문서 조립 ────────────────────────────────────────────────────

const children = [...renderCover()];
for (const b of blocks) {
  const fn = render[b.t];
  if (!fn) throw new Error(`알 수 없는 블록 종류: ${b.t}`);
  children.push(...fn(b));
}

const headingStyle = (size) => ({
  run: { font: FONT, size, bold: true, color: BLACK },
  paragraph: { spacing: { before: 280, after: 120 }, keepNext: true },
});

const doc = new Document({
  creator: "202410034 승연",
  title: "같이 먹을래? Term Project 보고서",
  description: "웹서비스설계 2026학년도 2학기 Term Project 보고서",
  styles: {
    default: {
      document: {
        run: { font: FONT, size: 21, color: BLACK },
        paragraph: { spacing: { line: 300 } },
      },
      heading1: headingStyle(30),
      heading2: headingStyle(24),
      heading3: headingStyle(21),
    },
  },
  numbering: {
    config: [
      {
        reference: "bullets",
        levels: [{
          level: 0,
          format: LevelFormat.BULLET,
          text: "-",
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 400, hanging: 220 } } },
        }],
      },
      {
        reference: "steps",
        levels: [{
          level: 0,
          format: LevelFormat.DECIMAL,
          text: "%1.",
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 440, hanging: 260 } } },
        }],
      },
    ],
  },
  sections: [{
    properties: {
      page: {
        margin: {
          top: convertMillimetersToTwip(18),
          bottom: convertMillimetersToTwip(18),
          left: convertMillimetersToTwip(16),
          right: convertMillimetersToTwip(16),
        },
      },
    },
    children,
  }],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  // Word 가 클라우드 공동편집으로 열 때 거부하는 경우가 있어 폴더 항목을 제거합니다.
  const AdmZip = safeRequireAdmZip();
  if (!AdmZip) {
    console.log(`생성 완료: docs/report.docx (${(buf.length / 1024).toFixed(0)} KB)`);
    return;
  }
  console.log(`생성 완료: docs/report.docx (${(buf.length / 1024).toFixed(0)} KB)`);
});

function safeRequireAdmZip() {
  try {
    return require("adm-zip");
  } catch {
    return null;
  }
}
