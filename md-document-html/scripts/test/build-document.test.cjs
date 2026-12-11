'use strict';
// Runs the real CLI in a child process against throwaway folders under the OS temp dir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPTS = path.dirname(__dirname);
const BUILD = path.join(SCRIPTS, 'build-document.cjs');
const EXAMPLE = path.join(path.dirname(SCRIPTS), 'examples', 'data-retention');
const TOKENS = JSON.parse(fs.readFileSync(path.join(EXAMPLE, 'tokens.json'), 'utf8'));
const OFFLINE = { ...TOKENS, font: { ...TOKENS.font, googleFonts: undefined } };

const run = (args, opts = {}) => spawnSync(process.execPath, [BUILD, ...args], { encoding: 'utf8', timeout: 60000, ...opts });

// A folder with doc.json, tokens.json and the given Markdown files.
function fixture({ files = { '01-a.md': '# Part A\n\nHello.\n\n## Section\n\nText.\n' }, doc = {}, tokens = OFFLINE } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdh-test-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  fs.writeFileSync(path.join(dir, 'tokens.json'), JSON.stringify(tokens));
  const parts = Object.keys(files).filter((f) => /\.md$/.test(f)).map((file) => ({ file }));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify({ title: 'Test document', tokens: 'tokens.json', parts, output: 'out.html', ...doc }));
  return { dir, doc: path.join(dir, 'doc.json'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
// Build and return the page, or fail the test with the script's stderr.
function page(opts, args = []) {
  const f = fixture(opts);
  try {
    const r = run([f.doc, ...args]);
    assert.equal(r.status, 0, r.stderr);
    return fs.readFileSync(path.join(f.dir, 'out.html'), 'utf8');
  } finally { f.cleanup(); }
}
function userError(opts, pattern, args = []) {
  const f = fixture(opts);
  try {
    const r = run([f.doc, ...args]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, new RegExp(`^build-document: .*${pattern.source}`));
    assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack trace');
  } finally { f.cleanup(); }
}
const TWO = {
  '01-a.md': '# Alpha\n\nSee [the second](02-b.md#second), [part B](02-b.md) and [below](#later).\n\n## Later\n\nx\n',
  '02-b.md': '# Beta\n\n## Second\n\nText.\n',
};

// ---------- happy path ----------
test('HP: the committed example page matches a fresh build (dates aside)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdh-example-'));
  try {
    const r = run([path.join(EXAMPLE, 'doc.json'), '--out', path.join(dir, 'x.html')]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /wrote .*x\.html \(\d+ bytes, 4 part\(s\), cover on, contents on\)/);
    const mask = (s) => s.replace(/\d{4}-\d{2}-\d{2}/g, 'DATE');
    assert.equal(mask(fs.readFileSync(path.join(dir, 'x.html'), 'utf8')), mask(fs.readFileSync(path.join(EXAMPLE, 'data-retention.html'), 'utf8')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('HP: cover, contents, outline and one sheet per part; links between parts become anchors', () => {
  const h = page({ files: TWO, doc: { org: 'Example Org', control: [['Owner', '**Privacy** team']] } });
  assert.match(h, /<section class="sheet cover"/);
  assert.match(h, /<th scope="row">Owner<\/th><td><strong>Privacy<\/strong> team<\/td>/);
  assert.match(h, /<section class="sheet toc"/);
  assert.equal((h.match(/<section class="sheet"/g) || []).length, 2);
  assert.match(h, /<a href="#doc-02-second">the second<\/a>/);
  assert.match(h, /<a href="#doc-02">part B<\/a>/);
  assert.match(h, /<a href="#doc-01-later">below<\/a>/);
  assert.match(h, /<span class="ol-ref">A<\/span>Alpha/);
});

test('HP: Vietnamese labels with lang vi', () => {
  const h = page({ doc: { lang: 'vi', toc: true } });
  assert.match(h, /<html lang="vi"/);
  assert.match(h, /Mục lục/);
  assert.match(h, /Dàn ý/);
});

// ---------- edge cases ----------
test('EC: one short part has a cover but no contents; no title means no cover', () => {
  assert.doesNotMatch(page({}), /class="sheet toc"/);
  const h = page({ doc: { title: undefined } });
  assert.doesNotMatch(h, /class="sheet cover"/);
});

test('EC: layout hints for slides are removed, but kept inside code blocks', () => {
  const h = page({ files: { '01-a.md': '# A\n\n## Principles\n<!-- layout: cards -->\n\n- One\n\n```md\n<!-- layout: steps -->\n```\n' } });
  assert.doesNotMatch(h, /layout: cards/);
  assert.match(h, /<code class="language-md">&lt;!-- layout: steps --&gt;/);
});

test('EC: external links open in a new tab, an https .md link stays external, other schemes are not links', () => {
  const h = page({ files: { '01-a.md': '# A\n\n[site](https://example.com/guide.md) [mail](mailto:a@example.com) [bad](javascript:alert(1))\n' } });
  assert.match(h, /<a href="https:\/\/example.com\/guide.md" target="_blank" rel="noopener">site<\/a>/);
  assert.match(h, /<a href="mailto:a@example.com">mail<\/a>/);
  assert.doesNotMatch(h, /href="javascript:/);
});

test('EC: markup in Markdown and doc.json never becomes markup in the page', () => {
  const h = page({
    files: { '01-a.md': '# A "q" <b>\n\n<script>alert(1)</script>\n\n## H "x" <i>\n\n| a |\n|--|\n| b |\n' },
    doc: { title: '</title><script>1</script>', org: 'R&D "Lab"', runningHead: '<b>head</b>', parts: [{ file: '01-a.md', name: '"><img src=x onerror=alert(1)>', ref: '<i>' }] },
  });
  assert.doesNotMatch(h, /<script>alert|<script>1|<img src=x|<b>head|<i>/);
  assert.match(h, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(h, /R&amp;D &quot;Lab&quot;/);
  assert.match(h, /aria-label="Table: H &quot;x&quot; &lt;i&gt;"/);
});

test('EC: highlights touch text only, never tags or attributes; severity only on whole bold words', () => {
  const h = page({
    files: { '01-a.md': '# A\n\n[R&D link](https://example.com/R&D) has R&D [NAME] and **High** but not High or **High risk**.\n' },
    doc: { highlights: [{ text: 'R&D', style: 'danger' }, { regex: '\\[NAME\\]', style: 'placeholder' }], severity: { high: ['High'] } },
  });
  assert.match(h, /href="https:\/\/example.com\/R&amp;D"/);
  assert.equal((h.match(/<mark class="nf">R&amp;D<\/mark>/g) || []).length, 2);
  assert.match(h, /<mark class="ph">\[NAME\]<\/mark>/);
  assert.equal((h.match(/class="sev sev-high"/g) || []).length, 1);
});

test('EC: wide tables get the configured column widths', () => {
  const head = '| a | b | c | d | e | f |\n|--|--|--|--|--|--|\n| 1 | 2 | 3 | 4 | 5 | 6 |\n';
  const h = page({ files: { '01-a.md': `# A\n\n${head}` }, doc: { wideTable: { widths: ['3rem', null, '20%'] } } });
  assert.match(h, /<table class="t-wide">/);
  assert.match(h, /table\.t-wide th:nth-child\(1\)\{width:3rem\}\ntable\.t-wide th:nth-child\(3\)\{width:20%\}/);
});

test('EC: tokens can be inline in doc.json; Google Fonts link only when asked', () => {
  assert.doesNotMatch(page({ doc: { tokens: OFFLINE } }), /fonts.googleapis/);
  assert.match(page({ tokens: TOKENS }), /<link rel="stylesheet" href="https:\/\/fonts.googleapis.com\/css2\?family=/);
});

test('EC: --out writes where it is told, relative to the current folder', () => {
  const f = fixture();
  try {
    const r = run([f.doc, '--out', 'custom.htm'], { cwd: f.dir });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(f.dir, 'custom.htm')));
  } finally { f.cleanup(); }
});

// ---------- bad input ----------
test('NG: no arguments prints usage', () => {
  const r = run([]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^build-document: usage/);
});
const NG = [
  ['output is not HTML', { doc: { output: 'notes.txt' } }, /output must end in \.html or \.htm/],
  ['--out is not HTML', {}, /output must end in \.html or \.htm/, ['--out', 'x.env']],
  ['--out without a value', {}, /--out needs a file name/, ['--out']],
  ['lang not supported', { doc: { lang: 'fr' } }, /lang must be one of vi, en, got "fr"/],
  ['no parts', { doc: { parts: [] } }, /needs "parts"/],
  ['part without a file', { doc: { parts: [{}] } }, /parts\[0\] needs "file"/],
  ['part that is not Markdown', { doc: { parts: [{ file: '.env' }] } }, /must be a \.md or \.markdown file/],
  ['missing part', { doc: { parts: [{ file: 'gone.md' }] } }, /part file not found/],
  ['no tokens', { doc: { tokens: undefined } }, /no "tokens"/],
  ['missing colors', { tokens: { colors: {} } }, /token set is missing colors/],
  ['color with markup', { tokens: { ...OFFLINE, colors: { ...OFFLINE.colors, ink: 'red;}</style><script>' } } }, /token color "ink" is not a plain CSS color/],
  ['font with markup', { tokens: { ...OFFLINE, font: { family: 'X</style>' } } }, /characters not allowed in a font list/],
  ['googleFonts with a URL', { tokens: { ...OFFLINE, font: { googleFonts: 'x"><script>' } } }, /must look like/],
  ['highlight bad style', { doc: { highlights: [{ text: 'x', style: 'red' }] } }, /highlights\[0\]\.style must be/],
  ['highlight without text', { doc: { highlights: [{ style: 'danger' }] } }, /highlights\[0\] needs "text" or "regex"/],
  ['highlight bad regex', { doc: { highlights: [{ regex: '(', style: 'danger' }] } }, /highlights\[0\]\.regex is not a valid regex/],
  ['wide table width with markup', { doc: { wideTable: { widths: ['3rem}</style>'] } } }, /must be a CSS length/],
];
for (const [label, opts, pattern, args] of NG) test(`NG: ${label}`, () => userError(opts, pattern, args));

test('NG: doc.json that is not JSON', () => {
  const f = fixture();
  try {
    fs.writeFileSync(f.doc, '{ nope');
    const r = run([f.doc]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^build-document: cannot read .*doc\.json/);
  } finally { f.cleanup(); }
});

test('NG: markdown-it from a parent node_modules is refused', () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'mdh-proj-'));
  const f = fixture();
  try {
    fs.cpSync(path.join(SCRIPTS, 'node_modules', 'markdown-it'), path.join(proj, 'node_modules', 'markdown-it'), { recursive: true });
    fs.mkdirSync(path.join(proj, 'skill'));
    fs.copyFileSync(BUILD, path.join(proj, 'skill', 'build-document.cjs'));
    const r = spawnSync(process.execPath, [path.join(proj, 'skill', 'build-document.cjs'), f.doc], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /markdown-it is not installed for this skill\. Run once: npm ci --prefix/);
  } finally { f.cleanup(); fs.rmSync(proj, { recursive: true, force: true }); }
});

// ---------- output path ----------
// "output" comes from doc.json, which may be someone else's: it must stay in the doc.json folder.
test('NG: "output" that climbs out of the doc.json folder', () => userError({ doc: { output: '../escape.html' } }, /"output" must stay inside the doc\.json folder/));
test('NG: "output" given as an absolute path', () => userError({ doc: { output: path.join(os.tmpdir(), 'mdh-abs.html') } }, /"output" must stay inside the doc\.json folder/));
test('HP: "output" in a subfolder of the doc.json folder', () => {
  const f = fixture({ doc: { output: 'site/out.html' } });
  try {
    fs.mkdirSync(path.join(f.dir, 'site'));
    const r = run([f.doc]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(f.dir, 'site', 'out.html')));
  } finally { f.cleanup(); }
});
test('HP: --out typed by the user may point outside the doc.json folder', () => {
  const f = fixture();
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'mdh-out-'));
  try {
    const r = run([f.doc, '--out', path.join(elsewhere, 'x.html')]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(elsewhere, 'x.html')));
  } finally { f.cleanup(); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

// ---------- local images ----------
const PNG_1PX = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
function withFiles(files, extra, doc = {}) {
  const f = fixture({ files, doc });
  for (const [name, data] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(f.dir, name)), { recursive: true });
    fs.writeFileSync(path.join(f.dir, name), data);
  }
  return f;
}
test('HP: a local image is embedded, so the page still shows it after it is moved', () => {
  const f = withFiles({ '01-a.md': '# A\n\n![Chart](img/chart.png)\n' }, { 'img/chart.png': PNG_1PX });
  try {
    const r = run([f.doc]);
    assert.equal(r.status, 0, r.stderr);
    const html = fs.readFileSync(path.join(f.dir, 'out.html'), 'utf8');
    assert.match(html, /<img src="data:image\/png;base64,iVBORw0KGgo[^"]*" alt="Chart">/);
    assert.doesNotMatch(html, /src="img\/chart\.png"/);
  } finally { f.cleanup(); }
});
test('HP: a part in a subfolder resolves its images from its own folder', () => {
  const f = withFiles({}, { 'docs/a.md': '# A\n\n![x](pic.png)\n', 'docs/pic.png': PNG_1PX }, { parts: [{ file: 'docs/a.md' }] });
  try {
    const r = run([f.doc]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(path.join(f.dir, 'out.html'), 'utf8'), /src="data:image\/png;base64,/);
  } finally { f.cleanup(); }
});
test('EC: a remote image stays a link and is not fetched', () => {
  const h = page({ files: { '01-a.md': '# A\n\n![x](https://example.com/x.png)\n' } });
  assert.match(h, /<img src="https:\/\/example\.com\/x\.png" alt="x">/);
});
const IMG_NG = [
  ['image file missing', { '01-a.md': '# A\n\n![x](nope.png)\n' }, {}, /01-a\.md: image not found/],
  ['image type that cannot be embedded', { '01-a.md': '# A\n\n![x](d.svg)\n' }, { 'd.svg': '<svg/>' }, /only \.png, \.jpg, \.gif and \.webp/],
  ['file named .png that is not a PNG', { '01-a.md': '# A\n\n![x](fake.png)\n' }, { 'fake.png': 'API_KEY=x' }, /fake\.png is not a PNG file/],
];
for (const [label, files, extra, pattern] of IMG_NG) {
  test(`NG: ${label}`, () => {
    const f = withFiles(files, extra);
    try {
      const r = run([f.doc]);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, pattern);
      assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack trace');
    } finally { f.cleanup(); }
  });
}

// ---------- files that are not what they claim ----------
test('NG: tokens pointing at a .env file is refused without reading it', () => {
  const f = withFiles({ '01-a.md': '# A\n' }, { 'secrets.env': 'API_KEY=not-a-real-key-123\n' }, { tokens: 'secrets.env' });
  try {
    const r = run([f.doc]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the token file must be a \.json file/);
    assert.doesNotMatch(r.stderr, /not-a-real-key/);
  } finally { f.cleanup(); }
});
test('NG: a doc.json that is not JSON is reported without its contents', () => {
  const f = fixture();
  try {
    fs.writeFileSync(f.doc, 'TOKEN=not-a-real-token-456');
    const r = run([f.doc]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /it is not valid JSON/);
    assert.doesNotMatch(r.stderr, /not-a-real-token/);
  } finally { f.cleanup(); }
});

// ---------- build date ----------
test('EC: {{generated}} is the local date, the same day md-office-docs prints', () => {
  for (const tz of ['Etc/GMT-14', 'Etc/GMT+12']) {
    const f = fixture({ doc: { control: [['Built', '{{generated}}']] } });
    try {
      const r = run([f.doc], { env: { ...process.env, TZ: tz } });
      assert.equal(r.status, 0, r.stderr);
      const want = new Date().toLocaleDateString('sv-SE', { timeZone: tz });
      assert.match(fs.readFileSync(path.join(f.dir, 'out.html'), 'utf8'), new RegExp(`<td>${want}</td>`), tz);
    } finally { f.cleanup(); }
  }
});
