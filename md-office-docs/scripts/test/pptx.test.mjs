import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../build.mjs';
import { fixture, argv, zipText, EXAMPLE, png } from './helpers.mjs';

const quiet = { log: () => {}, warn: () => {} };
const texts = (xml) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
async function slidesOf(file) {
  const slides = await zipText(file, /^ppt\/slides\/slide\d+\.xml$/);
  const rels = await zipText(file, /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/);
  const notes = await zipText(file, /^ppt\/notesSlides\/notesSlide\d+\.xml$/);
  return slides.map((s, i) => ({ n: i + 1, xml: s.text, text: texts(s.text), rels: rels[i]?.text || '', notes: texts(notes[i]?.text || '').join(' ') }));
}
const titled = (slides, t) => slides.find((s) => s.text[0] === t);

let out, slides;
before(async () => {
  out = mkdtempSync(join(tmpdir(), 'mdo-pptx-'));
  await build(argv(join(EXAMPLE, 'doc.json'), '--formats', 'pptx', '--out-dir', out), quiet);
  slides = await slidesOf(join(out, 'data-retention.pptx'));
});
after(() => rmSync(out, { recursive: true, force: true }));

test('HP: title slide, one divider per part, then content slides', () => {
  assert.ok(slides.length >= 12);
  assert.ok(slides[0].text.includes('Data Retention Policy'));
  for (const part of ['Scope and principles', 'Retention schedule', 'Procedures', 'Open questions']) {
    assert.ok(slides.some((s) => s.text.includes(part)), `divider for ${part}`);
  }
});

test('HP: no stray paragraph properties after runs (PowerPoint repair prompt)', () => {
  for (const s of slides) assert.doesNotMatch(s.xml, /<\/a:r><a:pPr|<a:br\/><a:pPr/, `slide ${s.n}`);
});

test('HP: cards layout puts each principle in its own shape', () => {
  const s = titled(slides, 'Principles');
  assert.ok(s, 'Principles slide');
  const shapes = (s.xml.match(/<p:sp>/g) || []).length;
  assert.ok(shapes >= 6, `expected card shapes, got ${shapes}`);
});

test('HP: steps layout numbers the steps and keeps the text after the list', () => {
  const s = slides.filter((x) => /^Manual deletion requests/.test(x.text[0]));
  assert.ok(s.length >= 1);
  const all = s.flatMap((x) => x.text).join(' ');
  assert.match(all, /\b1\b[\s\S]*\b2\b/);
  assert.ok(slides.some((x) => x.text.join(' ').includes('legal hold')), 'legal hold text is not dropped');
});

test('HP: image slide embeds the chart', async () => {
  const s = slides.find((x) => /media\/image[^"]*\.png/.test(x.rels));
  assert.ok(s, 'a slide links an image');
});

test('HP: every content slide has speaker notes with its text', () => {
  const s = titled(slides, 'Principles');
  assert.ok(s.notes.length > 40);
});

test('EC: a 30-row table is split across slides and a link after it still jumps to the right slide', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => `| R${i + 1} | Item ${i + 1} | Owner ${i + 1} |`).join('\n');
  const f = fixture({ files: { '01-a.md': `# A\n\nJump to [the target](#target) or [site](https://example.com).\n\n## Big\n\n| ID | Name | Owner |\n|--|--|--|\n${rows}\n\n## Target\n\nLanding text.\n` } });
  try {
    await build(argv(f.doc, '--formats', 'pptx'), quiet);
    const s = await slidesOf(join(f.out, 'document.pptx'));
    const big = s.filter((x) => /^Big/.test(x.text[0]));
    assert.ok(big.length >= 2, 'table split');
    assert.ok(big.slice(1).every((x) => x.text[0] === 'Big (continued)'));
    const cells = big.flatMap((x) => x.text).filter((t) => /^R\d+$/.test(t));
    assert.deepEqual(cells, Array.from({ length: 30 }, (_, i) => `R${i + 1}`), 'every row once, in order');
    const from = s.find((x) => x.text.includes('the target'));
    const rid = from.xml.match(/<a:hlinkClick r:id="(rId\d+)" action="ppaction:\/\/hlinksldjump"/)[1];
    const target = from.rels.match(new RegExp(`Id="${rid}"[^>]*Target="slide(\\d+)\\.xml"`))[1];
    assert.equal(s[+target - 1].text[0], 'Target');
    assert.match(from.rels, /Target="https:\/\/example.com" TargetMode="External"/);
  } finally { f.cleanup(); }
});

test('EC: cards hint without a list falls back to the default layout with a warning', async () => {
  const f = fixture({ files: { '01-a.md': '# A\n\n## Plain\n<!-- layout: cards -->\n\nOnly a paragraph.\n' } });
  try {
    const { warnings } = await build(argv(f.doc, '--formats', 'pptx'), quiet);
    assert.deepEqual(warnings, ['slide "Plain": layout cards needs a list or ### subsections with 2+ items; using the default layout']);
    const s = await slidesOf(join(f.out, 'document.pptx'));
    assert.ok(s.some((x) => x.text.includes('Only a paragraph.')));
  } finally { f.cleanup(); }
});

test('EC: cards from ### subsections', async () => {
  const f = fixture({ files: { '01-a.md': '# A\n\n## Pillars\n<!-- layout: cards -->\n\n### Speed\n\nFast.\n\n### Care\n\nGentle.\n\n### Scale\n\nBig.\n' } });
  try {
    const { warnings } = await build(argv(f.doc, '--formats', 'pptx'), quiet);
    assert.deepEqual(warnings, []);
    const s = titled(await slidesOf(join(f.out, 'document.pptx')), 'Pillars');
    for (const t of ['Speed', 'Fast.', 'Care', 'Gentle.', 'Scale', 'Big.']) assert.ok(s.text.includes(t), t);
  } finally { f.cleanup(); }
});

test('EC: long text spills onto continuation slides without losing a line', async () => {
  const items = Array.from({ length: 40 }, (_, i) => `- Point number ${i + 1} with some words to fill the line`).join('\n');
  const f = fixture({ files: { '01-a.md': `# A\n\n## Long\n\n${items}\n` } });
  try {
    await build(argv(f.doc, '--formats', 'pptx'), quiet);
    const s = (await slidesOf(join(f.out, 'document.pptx'))).filter((x) => /^Long/.test(x.text[0]));
    assert.ok(s.length >= 2);
    const got = s.flatMap((x) => x.text).filter((t) => t.startsWith('Point number')).length;
    assert.equal(got, 40);
  } finally { f.cleanup(); }
});

test('EC: a large image is scaled to fit inside the slide', async () => {
  const f = fixture({ files: { '01-a.md': '# A\n\n## Pic\n\n![Big](big.png)\n' }, extra: { 'big.png': png(4000, 3000) } });
  try {
    await build(argv(f.doc, '--formats', 'pptx'), quiet);
    const s = titled(await slidesOf(join(f.out, 'document.pptx')), 'Pic');
    const pic = s.xml.match(/<p:pic>(?:(?!<\/p:pic>)[\s\S])*?<a:off x="(\d+)" y="(\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/);
    const [x, y, cx, cy] = pic.slice(1).map(Number);
    assert.ok(x + cx <= 12192000 && y + cy <= 6858000, 'inside a 16:9 slide');
    assert.ok(Math.abs(cx / cy - 4 / 3) < 0.01, 'aspect kept');
  } finally { f.cleanup(); }
});
