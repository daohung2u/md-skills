import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from '../build.mjs';
import { checkPdf } from '../check.mjs';
import { loadConfig } from '../lib/config.mjs';
import { load } from '../lib/deps.mjs';
import { parseDocument } from '../lib/markdown.mjs';
import { buildHtml } from '../lib/pdf.mjs';
import { fixture, argv, exampleCopy, TOKENS, png, hasChrome } from './helpers.mjs';

const quiet = { log: () => {}, warn: () => {} };
const MarkdownIt = (await load('markdown-it')).default;
const md = new MarkdownIt({ html: false });

function html(opts, pages) {
  const f = fixture(opts);
  try {
    const C = loadConfig(argv(f.doc));
    const { parts, inlineRuns } = parseDocument(C, md, () => {});
    return buildHtml(C, parts, inlineRuns, pages);
  } finally { f.cleanup(); }
}
const TWO = { '01-a.md': '# Alpha\n\n## First\n\nText.\n', '02-b.md': '# Beta\n\n## Second\n\nText.\n' };

// ---------- HTML (no browser needed) ----------
test('HP: cover, contents and parts; contents shows the page numbers it is given', () => {
  const h = html({ files: TWO, doc: { control: [['Owner', '**Privacy** team']] } }, { p1: 3, p1_h1: 3, p2: 5 });
  assert.match(h, /<section class="cover">/);
  assert.match(h, /<th>Owner<\/th><td><strong>Privacy<\/strong> team<\/td>/);
  assert.match(h, /<a class="tp" href="#p1"><span class="ref">A<\/span><span class="t">Alpha<\/span><span class="dots"><\/span><span class="pg">3<\/span><\/a>/);
  assert.match(h, /<a class="ts" href="#p2_h1"><span class="t">Second<\/span><span class="dots"><\/span><span class="pg"><\/span><\/a>/);
  assert.equal((h.match(/<section class="part">/g) || []).length, 2);
});

test('EC: no contents for a single part unless asked', () => {
  assert.doesNotMatch(html({}), /<nav class="toc">/);
  assert.match(html({ doc: { toc: true } }), /<nav class="toc">/);
});

test('EC: the only remote URL is Google Fonts, and only when the tokens ask for it', () => {
  const remote = (h) => [...h.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  const files = { '01-a.md': '# A\n\n![c](c.png)\n\n[site](https://example.com)\n' };
  const plain = html({ files, extra: { 'c.png': png(4, 4) } });
  assert.deepEqual(remote(plain), ['https://example.com']);
  assert.match(plain, /<img src="data:image\/png;base64,/);
  const withFonts = html({ files, extra: { 'c.png': png(4, 4) }, tokens: { ...TOKENS, font: { ...TOKENS.font, googleFonts: 'Inter:wght@400;700' } } });
  assert.deepEqual(remote(withFonts).sort(), ['https://example.com', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap']);
});

test('EC: text from Markdown and doc.json is escaped', () => {
  const h = html({
    files: { '01-a.md': '# A <i>\n\n<img src=x onerror=alert(1)> and [x](https://e.com/"onmouseover="a)\n' },
    doc: { htmlTitle: '</title><script>alert(1)</script>', org: 'R&D "Lab"' },
  });
  assert.doesNotMatch(h, /<script>alert|<img src=x|<i>/);
  assert.match(h, /<title>&lt;\/title&gt;&lt;script&gt;/);
  assert.match(h, /R&amp;D &quot;Lab&quot;/);
  assert.match(h, /href="https:\/\/e.com\/%22onmouseover=%22a"|href="https:\/\/e.com\/&quot;onmouseover=&quot;a"/);
});

test('EC: highlights and severity get their classes', () => {
  const h = html({ files: { '01-a.md': '# A\n\n**High** risk, [NAME] to confirm.\n' }, doc: { highlights: [{ regex: '\\[NAME\\]', style: 'placeholder' }], severity: { high: ['High'] } } });
  assert.match(h, /<mark class="placeholder">\[NAME\]<\/mark>/);
  assert.match(h, /<span class="sev sev-high"><strong>High<\/strong><\/span>/);
});

// ---------- PDF (needs Chrome) ----------
const chrome = await hasChrome();
const skip = chrome ? false : 'Chrome not found (set CHROME_PATH)';

let ex, out, pdfText, info;
before(async () => {
  if (!chrome) return;
  ex = exampleCopy();
  out = join(ex.dir, 'dist');
  await build(argv(ex.doc, '--formats', 'pdf'), quiet);
  const { getDocumentProxy, extractText } = await load('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(join(out, 'data-retention.pdf'))));
  pdfText = (await extractText(pdf, { mergePages: false })).text;
  info = await checkPdf(join(out, 'data-retention.pdf'));
});
after(() => ex?.cleanup());

test('HP: contents page lists each part with the page it starts on', { skip }, () => {
  const toc = pdfText[1];
  assert.match(toc, /Contents/);
  for (const [title, i] of [['Scope and principles', 0], ['Retention schedule', 1], ['Procedures', 2], ['Open questions', 3]]) {
    const m = toc.match(new RegExp(`${title}[ .]*?(\\d+)`));
    assert.ok(m, `${title} in contents`);
    const page = +m[1];
    assert.match(pdfText[page - 1], new RegExp(title), `${title} starts on page ${page}`);
    assert.ok(page >= 3 + i);
  }
});

test('HP: header and footer on every page after the cover', { skip }, () => {
  pdfText.slice(1).forEach((t, i) => {
    assert.match(t, /Fernhill Labs · Data Retention Policy/);
    assert.match(t, /Internal, do not share/);
    assert.match(t, new RegExp(`Page ${i + 2} of ${pdfText.length}`));
  });
});

test('HP: check finds no sparse pages in the example', { skip }, () => {
  assert.equal(info.totalPages, pdfText.length);
  assert.deepEqual(info.sparse, []);
});

test('EC: check flags a near-empty page but never the cover', { skip }, async () => {
  const f = fixture({ files: { '01-a.md': '# Alpha\n\n' + 'Long text. '.repeat(400) + '\n', '02-b.md': '# B\n\nShort.\n' } });
  try {
    await build(argv(f.doc, '--formats', 'pdf'), quiet);
    const r = await checkPdf(join(f.out, 'document.pdf'));
    assert.ok(r.sparse.length >= 1);
    assert.ok(!r.sparse.includes(1));
    assert.equal(r.sparse.at(-1), r.totalPages, 'the short last part is flagged');
  } finally { f.cleanup(); }
});
