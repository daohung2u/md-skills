import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { loadConfig } from '../lib/config.mjs';
import { UserError } from '../lib/deps.mjs';
import { fixture, argv, TOKENS, png } from './helpers.mjs';

const withColors = (colors) => ({ ...TOKENS, colors: { ...TOKENS.colors, ...colors } });
const rejects = (opts, pattern, args = []) => {
  const f = fixture(opts);
  try {
    assert.throws(() => loadConfig(argv(f.doc, ...args)), (e) => e instanceof UserError && pattern.test(e.message));
  } finally { f.cleanup(); }
};

test('HP: reads doc.json, tokens and defaults', () => {
  const f = fixture({ doc: { lang: 'vi', control: [['Version', '{{generated}}']] } });
  try {
    const C = loadConfig(argv(f.doc));
    assert.deepEqual(C.formats, ['docx', 'pdf', 'pptx']);
    assert.equal(C.outDir, join(f.dir, 'dist'));
    assert.equal(C.name, 'document');
    assert.equal(C.lang, 'vi');
    assert.equal(C.L.toc, 'Mục lục');
    assert.equal(C.tokens.hex.primary, '1F3D33');
    assert.equal(C.tokens.officeFont, 'IBM Plex Sans');
    assert.match(C.control[0][1], /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(C.toc, false, 'one part: no contents by default');
  } finally { f.cleanup(); }
});

test('HP: name comes from office.name, else from the HTML output name', () => {
  const f = fixture({ doc: { output: 'policy.html' } });
  try { assert.equal(loadConfig(argv(f.doc)).name, 'policy'); } finally { f.cleanup(); }
  const g = fixture({ doc: { output: 'policy.html', office: { name: 'policy-v2' } } });
  try { assert.equal(loadConfig(argv(g.doc)).name, 'policy-v2'); } finally { g.cleanup(); }
});

test('HP: lang defaults to en', () => {
  const f = fixture();
  try { assert.equal(loadConfig(argv(f.doc)).L.toc, 'Contents'); } finally { f.cleanup(); }
});

test('EC: --formats and --out-dir override doc.json; duplicates collapse', () => {
  const f = fixture({ doc: { office: { formats: ['pdf'] } } });
  try {
    const C = loadConfig(argv(f.doc, '--formats', 'DOCX, pptx,docx', '--out-dir', '/tmp/elsewhere'));
    assert.deepEqual(C.formats, ['docx', 'pptx']);
    assert.equal(C.outDir, '/tmp/elsewhere');
  } finally { f.cleanup(); }
});

test('EC: office.outDir inside the doc folder is allowed', () => {
  const f = fixture({ doc: { office: { outDir: 'build/office' } } });
  try { assert.equal(loadConfig(argv(f.doc)).outDir, join(f.dir, 'build', 'office')); } finally { f.cleanup(); }
});

for (const [label, value, hex] of [
  ['#rgb', '#abc', 'AABBCC'],
  ['#rrggbb', '#1f3d33', '1F3D33'],
  ['#rrggbbaa (alpha dropped)', '#1f3d3380', '1F3D33'],
  ['rgb()', 'rgb(31, 61, 51)', '1F3D33'],
  ['rgba() with space syntax', 'rgba(255 0 0 / 50%)', 'FF0000'],
]) {
  test(`EC: color ${label} converts to hex`, () => {
    const f = fixture({ tokens: withColors({ primary: value }) });
    try { assert.equal(loadConfig(argv(f.doc)).tokens.hex.primary, hex); } finally { f.cleanup(); }
  });
}

test('EC: font names are cleaned for Word and PowerPoint', () => {
  const f = fixture({ tokens: { ...TOKENS, font: { fallback: '-apple-system, "Segoe UI", sans-serif', mono: 'ui-monospace, Menlo, monospace' } } });
  try {
    const C = loadConfig(argv(f.doc));
    assert.equal(C.tokens.officeFont, 'Segoe UI');
    assert.equal(C.tokens.officeMono, 'Menlo');
  } finally { f.cleanup(); }
});

test('EC: brand.logo resolves next to the token file', () => {
  const f = fixture({ extra: { 'brand/logo.png': png(20, 10) }, tokens: { ...TOKENS, brand: { logo: 'brand/logo.png' } } });
  try {
    const C = loadConfig(argv(f.doc));
    assert.equal(C.tokens.logo.width, 20);
    assert.equal(C.tokens.logo.type, 'png');
  } finally { f.cleanup(); }
});

const NG = [
  ['no doc.json argument', {}, /usage/, null],
  ['part that is not Markdown', { files: { 'notes.txt': 'x' }, doc: { parts: [{ file: 'notes.txt' }] } }, /\.md or \.markdown/],
  ['missing part file', { doc: { parts: [{ file: 'gone.md' }] } }, /not found/],
  ['empty parts', { doc: { parts: [] } }, /needs "parts"/],
  ['part without a file', { doc: { parts: [{}] } }, /parts\[0\] needs "file"/],
  ['part is null', { doc: { parts: [null] } }, /parts\[0\] needs "file"/],
  ['unknown format', { doc: { office: { formats: ['xlsx'] } } }, /unknown format "xlsx"/],
  ['office.formats is a string', { doc: { office: { formats: 'docx' } } }, /office.formats must be a list/],
  ['office.name with a path', { doc: { office: { name: '../evil' } } }, /plain file name/],
  ['office.name hidden file', { doc: { office: { name: '.hidden' } } }, /plain file name/],
  ['office.outDir outside the folder', { doc: { office: { outDir: '../../x' } } }, /must stay inside/],
  ['office.outDir absolute', { doc: { office: { outDir: '/tmp/x' } } }, /must stay inside/],
  ['lang not supported', { doc: { lang: 'fr' } }, /lang must be one of en, vi/],
  ['no tokens', { doc: { tokens: undefined } }, /no "tokens"/],
  ['token file missing', { doc: { tokens: 'nope.json' } }, /token file not found/],
  ['missing token colors', { tokens: { colors: { ink: '#000' } } }, /missing colors: desk/],
  ['hsl() color', { tokens: withColors({ primary: 'hsl(120 40% 20%)' }) }, /need hex or rgb\(\) colors/],
  ['named color', { tokens: withColors({ primary: 'teal' }) }, /need hex or rgb\(\) colors/],
  ['color with markup', { tokens: withColors({ primary: '#fff;}</style><script>' }) }, /not a plain CSS color/],
  ['font with markup', { tokens: { ...TOKENS, font: { family: 'X"><script>' } } }, /not allowed in a font list/],
  ['googleFonts with a URL', { tokens: { ...TOKENS, font: { googleFonts: 'https://evil.example/x.css' } } }, /must look like/],
  ['control is not pairs', { doc: { control: ['Version 1'] } }, /\[label, value\] pairs/],
  ['highlight item is null', { doc: { highlights: [null] } }, /highlights\[0\] must be an object/],
  ['highlight bad style', { doc: { highlights: [{ text: 'x', style: 'red' }] } }, /danger \| legal \| placeholder/],
  ['highlight bad regex', { doc: { highlights: [{ regex: '(', style: 'danger' }] } }, /not a valid regex/],
  ['severity level is a string', { doc: { severity: { high: 'High' } } }, /severity.high must be a list/],
  ['brand.logo not a path', { tokens: { ...TOKENS, brand: { logo: 42 } } }, /brand.logo must be a path/],
];
for (const [label, opts, pattern] of NG) {
  test(`NG: ${label}`, () => {
    if (label === 'no doc.json argument') {
      assert.throws(() => loadConfig(['node', 'build.mjs']), (e) => e instanceof UserError && pattern.test(e.message));
      return;
    }
    rejects(opts, pattern);
  });
}

test('NG: --formats without a value', () => rejects({}, /--formats needs a value/, ['--formats']));
test('NG: doc.json is not JSON', () => {
  const f = fixture();
  try {
    writeFileSync(f.doc, '{ nope');
    assert.throws(() => loadConfig(argv(f.doc)), (e) => e instanceof UserError && /cannot read doc.json/.test(e.message));
  } finally { f.cleanup(); }
});

// A wrong "tokens" path must never print the file it points at (it may be a .env or a key).
test('NG: tokens pointing at a .env file is refused before it is read', () => {
  const f = fixture({ doc: { tokens: 'secrets.env' }, extra: { 'secrets.env': 'API_KEY=not-a-real-key-123\n' } });
  try {
    assert.throws(() => loadConfig(argv(f.doc)), (e) => e instanceof UserError && /token file must be a \.json file/.test(e.message) && !/not-a-real-key/.test(e.message));
  } finally { f.cleanup(); }
});
test('NG: a token .json that is not JSON is reported without its contents', () => {
  const f = fixture({ doc: { tokens: 'bad.json' }, extra: { 'bad.json': 'API_KEY=not-a-real-key-123\n' } });
  try {
    assert.throws(() => loadConfig(argv(f.doc)), (e) => e instanceof UserError && /it is not valid JSON/.test(e.message) && !/not-a-real-key/.test(e.message));
  } finally { f.cleanup(); }
});
test('NG: doc.json that is not JSON is reported without its contents', () => {
  const f = fixture();
  try {
    writeFileSync(f.doc, 'TOKEN=not-a-real-token-456');
    assert.throws(() => loadConfig(argv(f.doc)), (e) => e instanceof UserError && /not valid JSON/.test(e.message) && !/not-a-real-token/.test(e.message));
  } finally { f.cleanup(); }
});
