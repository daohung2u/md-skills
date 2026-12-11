'use strict';
// Real-use scenarios: the kinds of documents people actually turn into a page, built with the
// real CLI. The checks are the ones a reader would notice: no text missing, every picture shown
// (and embedded, so it survives the page being sent on), every internal link landing somewhere.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const SCRIPTS = path.dirname(__dirname);
const BUILD = path.join(SCRIPTS, 'build-document.cjs');
const EXAMPLE = path.join(path.dirname(SCRIPTS), 'examples', 'data-retention');
const TOKENS = JSON.parse(fs.readFileSync(path.join(EXAMPLE, 'tokens.json'), 'utf8'));
const OFFLINE = { ...TOKENS, font: { ...TOKENS.font, googleFonts: undefined } };

// A valid grey PNG of the given size, so each picture in a scenario is a distinct file.
function png(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8;
  const raw = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Every word of 5+ letters a reader sees in the Markdown: no link targets, image paths or hints.
function visibleWords(md) {
  const text = md.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\]\([^)]*\)/g, '] ').normalize('NFC');
  return [...new Set(text.match(/[\p{L}\p{N}]{5,}/gu))];
}
// The text of the page body as a reader sees it, plus image alt text (shown when a picture fails).
function pageText(html) {
  const body = html.replace(/<style>[\s\S]*?<\/style>/g, ' ').replace(/<script>[\s\S]*?<\/script>/g, ' ');
  const alts = [...body.matchAll(/<img [^>]*alt="([^"]*)"/g)].map((m) => m[1]).join(' ');
  return (body.replace(/<[^>]+>/g, '') + ' ' + alts)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .normalize('NFC');
}

function scenario(name, { files, doc = {}, extra = {}, pictures }) {
  describe(name, () => {
    let dir, html, r;
    before(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdh-scenario-'));
      for (const [file, body] of Object.entries({ ...files, ...extra })) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        fs.writeFileSync(path.join(dir, file), body);
      }
      fs.writeFileSync(path.join(dir, 'tokens.json'), JSON.stringify(OFFLINE));
      const parts = Object.keys(files).map((file) => ({ file }));
      fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify({ title: 'Test document', tokens: 'tokens.json', parts, output: 'out.html', ...doc }));
      r = spawnSync(process.execPath, [BUILD, path.join(dir, 'doc.json')], { encoding: 'utf8', timeout: 60000 });
      html = r.status === 0 ? fs.readFileSync(path.join(dir, 'out.html'), 'utf8') : '';
    });
    after(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('HP: builds without an error', () => assert.equal(r.status, 0, r.stderr));
    test('HP: the page keeps every word of the Markdown', () => {
      const text = pageText(html);
      assert.deepEqual(visibleWords(Object.values(files).join('\n')).filter((w) => !text.includes(w)), []);
    });
    test('HP: every picture is embedded in the page', () => {
      assert.equal((html.match(/<img src="data:image\/png;base64,/g) || []).length, pictures);
      assert.doesNotMatch(html, /<img src="(?!data:|https:)/, 'no picture left pointing at a local file');
    });
    test('HP: every in-page link lands on an element of the page', () => {
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
      const broken = [...new Set([...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]))].filter((id) => !ids.has(id));
      assert.deepEqual(broken, []);
    });
  });
}

// 1. An incident runbook: numbered steps with screenshots and commands inside the steps, a
//    warning quote with a picture, a slide hint that must not show. Vietnamese, one part.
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

## Chi tiết từng bước

1. Mở bảng giám sát.

   ![Bảng giám sát lúc sự cố](img/giam-sat.png)

2. Lọc nhật ký theo mã lỗi:

   \`\`\`
   journalctl --unit payments --since "10 minutes ago"
   \`\`\`

3. Khởi động lại và xác minh.

   ![Màn hình xác minh](img/xac-minh.png)

> **Cảnh báo:** không khởi động lại trong khung giờ đối soát cuối ngày.
>
> ![Lịch đối soát](img/doi-soat.png)
`,
  },
  extra: { 'img/giam-sat.png': png(64, 36), 'img/xac-minh.png': png(60, 34), 'img/doi-soat.png': png(50, 20) },
  pictures: 3,
});

// 2. A handbook in two parts with links between them and a long table.
const rows = Array.from({ length: 28 }, (_, i) => `| Module${String(i + 1).padStart(2, '0')} | Owner${i + 1} | Week${(i % 4) + 1} |`).join('\n');
scenario('Onboarding handbook (en, two parts, links between parts, long table)', {
  doc: { title: 'New starter handbook', subtitle: 'Your first month' },
  files: {
    '01-welcome.md': `# Welcome

Everything a new starter needs. The schedule is in [the plan](02-plan.md#schedule).

## Our values
<!-- layout: cards -->

### Ownership
Finish what you start and say early when something slips.

### Candour
Give feedback directly, kindly and promptly.

![Kitchen floor plan](kitchen.png)
`,
    '02-plan.md': `# The plan

## Schedule

| Module | Owner | Week |
|---|---|---|
${rows}

## Checklist

- [x] Laptop collected
- [ ] Buddy assigned, see [values](01-welcome.md#our-values)
`,
  },
  extra: { 'kitchen.png': png(80, 45) },
  pictures: 1,
});

// 3. An audit report: cover with control table and classification, severity words, highlight rules.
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

Thời hạn khắc phục CẦN XÁC MINH với pháp chế.
`,
    '02-phat-hien.md': `# Phát hiện

## Danh sách

| Mã | Mô tả | Mức độ |
|---|---|---|
| F01 | Mật khẩu mặc định trên thiết bị mạng | **Cao** |
| F02 | Nhật ký truy cập lưu quá ngắn | **Trung bình** |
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

---

Liên hệ nhóm kiểm toán khi cần làm rõ.
`,
  },
  extra: { 'tom-tat.png': png(90, 50) },
  pictures: 1,
});

// 4. Handover notes: no title (so no cover), contents off, an external link.
scenario('Handover notes (en, no cover, no contents)', {
  doc: { title: '', toc: false },
  files: {
    'handover.md': `# Handover notes

## Open work

- Finish the billing migration, about two days left.
- Review the pending access requests.

## Useful links

- Status page: [status](https://status.example.com)

---

Questions go to the platform channel.
`,
  },
  pictures: 0,
});

