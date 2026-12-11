// Real-use scenarios: the kinds of documents people actually build with this skill, each
// built in every format. The checks are the ones a reader would notice: no text missing,
// every picture present, every internal link landing somewhere, no surprise warnings.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { build } from '../build.mjs';
import { load } from '../lib/deps.mjs';
import { fixture, argv, zipText, png, hasChrome } from './helpers.mjs';

const chrome = await hasChrome();

// Every word of 5+ letters a reader sees in the Markdown: no link targets, image paths or hints.
function visibleWords(md) {
  const text = md
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')
    .normalize('NFC');
  return [...new Set(text.match(/[\p{L}\p{N}]{5,}/gu))];
}
const missing = (words, text) => words.filter((w) => !text.includes(w));
const xmlText = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => m[1]).join('')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

async function readDocx(file) {
  const xml = await zipText(file, 'word/document.xml');
  return {
    text: xmlText(xml, 'w:t').normalize('NFC'),
    pictures: (xml.match(/<pic:pic\b/g) || []).length,
    anchors: [...new Set([...xml.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1]))],
    bookmarks: new Set([...xml.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1])),
  };
}
async function readPptx(file) {
  const slides = await zipText(file, /^ppt\/slides\/slide\d+\.xml$/);
  const rels = await zipText(file, /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/);
  const notes = await zipText(file, /^ppt\/notesSlides\/notesSlide\d+\.xml$/);
  return {
    count: slides.length,
    text: [...slides, ...notes].map((s) => xmlText(s.text, 'a:t')).join(' ').normalize('NFC'),
    pictures: slides.reduce((n, s) => n + (s.text.match(/<p:pic>/g) || []).length, 0),
    jumps: rels.flatMap((r) => [...r.text.matchAll(/Target="slide(\d+)\.xml"/g)].map((m) => +m[1])),
    emptyNotes: notes.filter((n) => !xmlText(n.text, 'a:t').trim()).length,
  };
}
async function readPdf(file) {
  const { getDocumentProxy, extractText } = await load('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(file)));
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  return { pages: totalPages, text: text.replace(/\s+/g, ' ').normalize('NFC') };
}

// Build one scenario in all formats once, then let the tests look at the files.
function scenario(name, { files, doc = {}, extra = {}, pictures, expectWarnings = [] }) {
  describe(name, () => {
    let f, warnings, words, docx, pptx, pdf;
    before(async () => {
      f = fixture({ files, doc: { ...doc, office: { name: 'out' } }, extra });
      warnings = [];
      const formats = chrome ? 'docx,pptx,pdf' : 'docx,pptx';
      await build(argv(f.doc, '--formats', formats), { log: () => {}, warn: (m) => warnings.push(m) });
      words = visibleWords(Object.values(files).join('\n'));
      docx = await readDocx(join(f.out, 'out.docx'));
      pptx = await readPptx(join(f.out, 'out.pptx'));
      if (chrome) pdf = await readPdf(join(f.out, 'out.pdf'));
    });
    after(() => f && f.cleanup());

    test('HP: no warning except the expected ones', () => {
      assert.equal(warnings.length, expectWarnings.length, warnings.join('\n'));
      expectWarnings.forEach((re, i) => assert.match(warnings[i], re));
    });
    test('HP: DOCX keeps every word of the Markdown', () => assert.deepEqual(missing(words, docx.text), []));
    test('HP: PPTX keeps every word on a slide or in its notes', () => assert.deepEqual(missing(words, pptx.text), []));
    test('HP: PDF keeps every word', { skip: !chrome && 'Chrome not found' }, () => assert.deepEqual(missing(words, pdf.text), []));
    test('HP: every picture is in the DOCX and the PPTX', () => {
      assert.equal(docx.pictures, pictures, 'docx');
      assert.equal(pptx.pictures, pictures, 'pptx');
    });
    test('HP: every internal link lands on a bookmark (DOCX) or an existing slide (PPTX)', () => {
      assert.deepEqual(docx.anchors.filter((a) => !docx.bookmarks.has(a)), []);
      for (const n of pptx.jumps) assert.ok(n >= 1 && n <= pptx.count, `slide link to ${n} of ${pptx.count}`);
    });
    test('HP: every slide has speaker notes', () => assert.equal(pptx.emptyNotes, 0));
  });
}

// 1. An incident runbook: numbered steps with screenshots and commands inside the steps,
//    a warning quote with a picture, a steps slide hint. Vietnamese, one part.
scenario('Runbook xử lý sự cố (vi, một phần, ảnh trong từng bước)', {
  doc: { lang: 'vi', title: 'Runbook khôi phục dịch vụ', status: 'Bản nháp', control: [['Phiên bản', '0.3'], ['Ngày', '{{generated}}']] },
  files: {
    'runbook.md': `# Khôi phục dịch vụ thanh toán

Tài liệu dành cho kỹ sư trực ca khi dịch vụ thanh toán ngừng phản hồi.

## Quy trình xử lý
<!-- layout: steps -->

1. **Xác nhận sự cố**: kiểm tra bảng giám sát và cảnh báo.
2. **Khoanh vùng**: xem nhật ký của cổng thanh toán.
3. **Khởi động lại**: chạy lệnh khởi động lại dịch vụ.
4. **Thông báo**: cập nhật kênh sự cố cho khách hàng.

Sau khi hoàn tất, ghi lại thời gian khôi phục.

## Chi tiết từng bước

1. Mở bảng giám sát.

   ![Bảng giám sát lúc sự cố](img/giam-sat.png)

2. Lọc nhật ký theo mã lỗi:

   \`\`\`
   journalctl --unit payments --since "10 minutes ago"
   \`\`\`

   - Lỗi kết nối cơ sở dữ liệu: chuyển sang bước bốn.
   - Lỗi chứng chỉ: liên hệ nhóm bảo mật.

3. Khởi động lại và xác minh.

   ![Màn hình xác minh](img/xac-minh.png)

> **Cảnh báo:** không khởi động lại trong khung giờ đối soát cuối ngày.
>
> ![Lịch đối soát](img/doi-soat.png)

## Liên hệ

| Vai trò | Kênh liên lạc |
|---|---|
| Trưởng ca | Điện thoại trực |
| Nhóm bảo mật | Kênh bảo mật nội bộ |
`,
  },
  extra: { 'img/giam-sat.png': png(640, 360), 'img/xac-minh.png': png(600, 340), 'img/doi-soat.png': png(500, 200) },
  pictures: 3,
});

// 2. An onboarding / training deck: card grids from ### subsections and from a bold-led list,
//    a long table, links between parts, and one card section with a picture that cannot be a card.
const rows = Array.from({ length: 28 }, (_, i) => `| Module${String(i + 1).padStart(2, '0')} | Owner${i + 1} | Week${(i % 4) + 1} |`).join('\n');
scenario('Onboarding deck (en, two parts, cards, long table)', {
  doc: { title: 'New starter handbook', subtitle: 'Your first month' },
  files: {
    '01-welcome.md': `# Welcome

Everything a new starter needs in the first month. The schedule is in [the plan](02-plan.md#schedule).

## Our values
<!-- layout: cards -->

### Ownership
Finish what you start and say early when something slips.

- Raise blockers in standup
- Write things down

### Candour
Give feedback directly, kindly and promptly.

### Curiosity
Ask questions; nobody expects you to know everything yet.

## Tools you will use
<!-- layout: cards -->

- **Tracker**: tickets, sprints and roadmaps.
- **Wiki**: handbooks and decisions.
- **Calendar**: rituals and one-to-ones.

Request access through the service desk.

## Office tour
<!-- layout: cards -->

### Kitchen
Coffee machine and lockers.

![Kitchen floor plan](kitchen.png)

### Library
Quiet room with books.
`,
    '02-plan.md': `# The plan

## Schedule

| Module | Owner | Week |
|---|---|---|
${rows}

## Checklist

- [x] Laptop collected
- [ ] Security training finished
- [ ] Buddy assigned, see [values](01-welcome.md#our-values)
`,
  },
  extra: { 'kitchen.png': png(800, 450) },
  pictures: 1,
  expectWarnings: [/Office tour.*cannot put an image or table inside a card/],
});

// 3. An audit report: cover with control table and classification, severity words, highlight
//    rules, a figure with text beside it, a quote holding a list. Vietnamese, three parts.
scenario('Báo cáo kiểm toán (vi, ba phần, bìa, mức độ, đánh dấu)', {
  doc: {
    lang: 'vi', title: 'Báo cáo kiểm toán bảo mật', org: 'Phòng Kiểm soát nội bộ', status: 'Lưu hành nội bộ',
    classification: { short: 'Nội bộ', note: 'Chỉ chia sẻ trong **ban điều hành**.' },
    control: [['Người lập', 'Nhóm kiểm toán'], ['Ngày', '{{generated}}']],
    severity: { high: ['Cao'], mid: ['Trung bình'], low: ['Thấp'] },
    highlights: [{ text: 'CẦN XÁC MINH', style: 'placeholder' }, { regex: 'Điều \\d+', style: 'legal' }],
  },
  files: {
    '01-tom-tat.md': `# Tóm tắt

Kiểm toán phát hiện bốn vấn đề; chi tiết ở [danh sách phát hiện](02-phat-hien.md).

![Phân bố mức độ phát hiện](tom-tat.png "Phân bố theo mức độ")

Phần lớn vấn đề thuộc nhóm cấu hình. Thời hạn khắc phục CẦN XÁC MINH với pháp chế.
`,
    '02-phat-hien.md': `# Phát hiện

## Danh sách

| Mã | Mô tả | Mức độ |
|---|---|---|
| F01 | Mật khẩu mặc định trên thiết bị mạng | **Cao** |
| F02 | Nhật ký truy cập lưu quá ngắn | **Trung bình** |
| F03 | Thiếu quy trình thu hồi quyền | **Trung bình** |
| F04 | Tài liệu vận hành lỗi thời | **Thấp** |

## Căn cứ

> Theo Điều 26, dữ liệu nhật ký phải được lưu giữ:
>
> - tối thiểu mười hai tháng;
> - có kiểm soát truy cập.
`,
    '03-khuyen-nghi.md': `# Khuyến nghị

1. Đổi toàn bộ mật khẩu mặc định trong tuần đầu.
2. Kéo dài thời gian lưu nhật ký.
   1. Cấu hình lại máy chủ nhật ký.
   2. Kiểm tra dung lượng lưu trữ.
3. Ban hành quy trình thu hồi quyền.

---

Liên hệ nhóm kiểm toán khi cần làm rõ.
`,
  },
  extra: { 'tom-tat.png': png(900, 500) },
  pictures: 1,
});

// 4. Handover notes: no title (so no cover), contents off, plain lists and an external link.
scenario('Handover notes (en, no cover, no contents)', {
  doc: { title: '', toc: false },
  files: {
    'handover.md': `# Handover notes

## Open work

- Finish the billing migration, about two days left.
- Review the pending access requests.

## Useful links

- Status page: [status](https://status.example.com)
- Runbooks live in the wiki.

---

Questions go to the platform channel.
`,
  },
  pictures: 0,
});
