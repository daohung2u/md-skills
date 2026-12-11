import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../build.mjs';
import { fixture, argv, zipText, EXAMPLE } from './helpers.mjs';

const quiet = { log: () => {}, warn: () => {} };
let out, xml, header, settings, rels;
before(async () => {
  out = mkdtempSync(join(tmpdir(), 'mdo-docx-'));
  await build(argv(join(EXAMPLE, 'doc.json'), '--formats', 'docx', '--out-dir', out), quiet);
  const file = join(out, 'data-retention.docx');
  xml = await zipText(file, 'word/document.xml');
  header = (await zipText(file, /^word\/header\d+\.xml$/)).map((h) => h.text).join('\n');
  settings = await zipText(file, 'word/settings.xml');
  rels = await zipText(file, 'word/_rels/document.xml.rels');
});
after(() => rmSync(out, { recursive: true, force: true }));

test('HP: one bookmark per part and per heading', () => {
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p1_h1', 'p3_h1']) assert.match(xml, new RegExp(`<w:bookmarkStart [^>]*w:name="${id}"`));
});

test('HP: the link to Part B jumps to its bookmark', () => {
  assert.match(xml, /<w:hyperlink [^>]*w:anchor="p2"[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*Part B/);
});

test('HP: contents field is present and Word is asked to update fields on open', () => {
  assert.match(xml, /TOC \\h \\o &quot;1-2&quot;/);
  assert.match(settings, /<w:updateFields(?: w:val="true")?\/>/);
});

test('HP: header carries running head and classification; cover has its own blank header', () => {
  assert.match(header, /Fernhill Labs · Data Retention Policy/);
  assert.match(header, /Internal, do not share/);
  assert.match(xml, /<w:titlePg\/>/);
});

test('HP: tables, highlights and the legal-hold text are in the body', () => {
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /Legal hold/);
  assert.match(xml, /w:highlight|w:shd [^>]*w:fill/);
  assert.match(xml, /NOT FOUND/);
});

test('HP: the image is embedded as a media file', () => {
  assert.match(rels, /media\/[^"]+\.png/);
});

test('EC: external links get a relationship, unsafe ones stay text; markup in config is escaped', async () => {
  const f = fixture({
    files: { '01-a.md': '# A\n\n[site](https://example.com/a?b=1&c=2) and [bad](javascript:alert(1)) and <b>raw</b>\n' },
    doc: { runningHead: 'Acme "R&D" <internal>', control: [['Owner', '<script>x</script>']] },
  });
  try {
    await build(argv(f.doc, '--formats', 'docx'), quiet);
    const file = join(f.out, 'document.docx');
    assert.ok(existsSync(file));
    const body = await zipText(file, 'word/document.xml');
    const r = await zipText(file, 'word/_rels/document.xml.rels');
    const h = (await zipText(file, /^word\/header\d+\.xml$/)).map((x) => x.text).join('');
    assert.match(r, /Target="https:\/\/example.com\/a\?b=1&amp;c=2" TargetMode="External"/);
    assert.doesNotMatch(r, /javascript:/);
    assert.match(body, /&lt;b&gt;raw&lt;\/b&gt;/);
    assert.match(body, /&lt;script&gt;x&lt;\/script&gt;/);
    assert.match(h, /Acme "R&amp;D" &lt;internal&gt;|Acme &quot;R&amp;D&quot; &lt;internal&gt;/);
  } finally { f.cleanup(); }
});

test('EC: one part and no cover still builds a document', async () => {
  const f = fixture({ doc: { cover: false } });
  try {
    await build(argv(f.doc, '--formats', 'docx'), quiet);
    const body = await zipText(join(f.out, 'document.docx'), 'word/document.xml');
    assert.match(body, /Part A/);
    assert.doesNotMatch(body, /TOC \\h/);
  } finally { f.cleanup(); }
});
