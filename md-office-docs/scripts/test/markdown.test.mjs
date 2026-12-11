import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../lib/config.mjs';
import { load, UserError } from '../lib/deps.mjs';
import { parseDocument, extractHints, slug, plainText, sections } from '../lib/markdown.mjs';
import { fixture, argv, png } from './helpers.mjs';

const MarkdownIt = (await load('markdown-it')).default;
const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

// Parse the given parts; returns the model, the warnings and the config.
function parse(files, doc = {}, extra = {}) {
  const f = fixture({ files, doc, extra });
  try {
    const C = loadConfig(argv(f.doc));
    const warnings = [];
    const r = parseDocument(C, md, (m) => warnings.push(m));
    return { ...r, warnings, C };
  } finally { f.cleanup(); }
}
const blocksOf = (r, pi = 0) => r.parts[pi].blocks;
const find = (blocks, type) => blocks.find((b) => b.type === type);

test('HP: part title, headings with ids, paragraphs, lists, tables, code, notes', () => {
  const r = parse({ '01-a.md': [
    '# Intro', '', 'Some **bold** and *italic* and ~~gone~~ and `code`.', '',
    '## Rules', '', '1. First', '2. Second', '   - nested', '', '| Name | Age |', '|:--|--:|', '| A | 1 |', '',
    '> A note', '', '```js', 'let x = 1;', '```', '', '---', '', '### Deep', '', '#### Deeper', '', '##### Deepest',
  ].join('\n') });
  const p = r.parts[0];
  assert.equal(p.title, 'Intro');
  assert.equal(p.id, 'p1');
  assert.equal(p.ref, '', 'one part has no letter');
  const para = find(p.blocks, 'para');
  assert.deepEqual(para.runs.map((x) => [x.text, !!x.b, !!x.i, !!x.s, !!x.code]).filter(([t]) => t.trim()), [
    ['Some ', false, false, false, false], ['bold', true, false, false, false], [' and ', false, false, false, false],
    ['italic', false, true, false, false], [' and ', false, false, false, false], ['gone', false, false, true, false],
    [' and ', false, false, false, false], ['code', false, false, false, true], ['.', false, false, false, false],
  ]);
  const heads = p.blocks.filter((b) => b.type === 'heading');
  assert.deepEqual(heads.map((h) => [h.level, h.text, h.id]), [[2, 'Rules', 'p1_h1'], [3, 'Deep', 'p1_h2'], [4, 'Deeper', 'p1_h3'], [4, 'Deepest', 'p1_h4']]);
  const list = find(p.blocks, 'list');
  assert.equal(list.ordered, true);
  assert.equal(list.items.length, 2);
  assert.equal(find(list.items[1].blocks, 'list').ordered, false);
  const table = find(p.blocks, 'table');
  assert.deepEqual(table.align, ['left', 'right']);
  assert.equal(plainText(table.rows[0][1]), '1');
  assert.deepEqual(find(p.blocks, 'code'), { type: 'code', text: 'let x = 1;', lang: 'js' });
  assert.equal(find(p.blocks, 'note').blocks[0].type, 'para');
  assert.ok(find(p.blocks, 'hr'));
});

test('HP: several parts get letters, and links between parts become anchors', () => {
  const r = parse({
    '01-a.md': '# Alpha\n\nSee [the rules](02-b.md#the-rules), [part B](02-b.md) and [below](#later).\n\n## Later\n',
    '02-b.md': '# Beta\n\n## The rules\n\nText.\n',
  });
  assert.deepEqual(r.parts.map((p) => [p.ref, p.title]), [['A', 'Alpha'], ['B', 'Beta']]);
  const links = find(blocksOf(r), 'para').runs.filter((x) => x.anchor);
  assert.deepEqual(links.map((x) => [x.text, x.anchor]), [['the rules', 'p2_h1'], ['part B', 'p2'], ['below', 'p1_h1']]);
});

test('EC: a part without # takes its name from the file', () => {
  assert.equal(parse({ '03-faq.md': 'Just text.\n' }).parts[0].title, '03-faq');
});

test('EC: duplicate heading text still gets unique ids', () => {
  const r = parse({ '01-a.md': '# A\n\n## Same\n\n## Same\n' });
  const ids = blocksOf(r).filter((b) => b.type === 'heading').map((h) => h.id);
  assert.equal(new Set(ids).size, 2);
});

for (const [label, href, want] of [
  ['https link', 'https://example.com/x', { href: 'https://example.com/x' }],
  ['mailto link', 'mailto:team@example.com', { href: 'mailto:team@example.com' }],
  ['javascript: scheme', 'javascript:alert(1)', {}],
  ['data: scheme', 'data:text/html,x', {}],
  ['protocol-relative', '//evil.example/x', {}],
  ['unknown relative file', 'secret/notes.md', {}],
  ['encoded part name', '01%2Da.md', { anchor: 'p1' }],
]) {
  test(`EC: link ${label}`, () => {
    const r = parse({ '01-a.md': `# A\n\n[go](${href})\n` });
    const runs = find(blocksOf(r), 'para').runs;
    const run = runs.find((x) => x.text === 'go');
    // markdown-it itself refuses javascript: / data: links and leaves the source as plain text.
    if (!run) { assert.ok(!runs.some((x) => x.href || x.anchor)); assert.deepEqual(want, {}); return; }
    assert.deepEqual({ href: run.href, anchor: run.anchor }, { href: undefined, anchor: undefined, ...want });
  });
}

test('EC: raw HTML stays as text, never markup', () => {
  const r = parse({ '01-a.md': '# A\n\n<script>alert(1)</script> and <b>x</b>\n' });
  assert.match(plainText(find(blocksOf(r), 'para').runs), /<script>alert\(1\)<\/script> and <b>x<\/b>/);
});

test('HP: local image becomes an image block; text around it stays', () => {
  const r = parse({ '01-a.md': '# A\n\nBefore ![Chart](img/c.png "Monthly runs") after.\n' }, {}, { 'img/c.png': png(30, 20) });
  const b = blocksOf(r);
  assert.deepEqual(b.map((x) => x.type), ['para', 'image', 'para']);
  assert.equal(b[1].alt, 'Chart');
  assert.equal(b[1].caption, 'Monthly runs');
  assert.equal(b[1].img.width, 30);
});

test('EC: image path with spaces (encoded) resolves', () => {
  const r = parse({ '01-a.md': '# A\n\n![x](my%20chart.png)\n' }, {}, { 'my chart.png': png(3, 3) });
  assert.equal(find(blocksOf(r), 'image').img.height, 3);
});

test('EC: remote image is skipped with a warning, nothing fetched', () => {
  const r = parse({ '01-a.md': '# A\n\n![x](https://example.com/a.png)\n' });
  assert.equal(find(blocksOf(r), 'image'), undefined);
  assert.match(r.warnings[0], /skipped remote image https:\/\/example.com\/a.png/);
});

test('NG: missing local image stops the build', () => {
  assert.throws(() => parse({ '01-a.md': '# A\n\n![x](gone.png)\n' }), (e) => e instanceof UserError && /01-a.md: image not found/.test(e.message));
});

test('HP: highlights mark text, also when the match sits inside a bold run', () => {
  const r = parse({ '01-a.md': '# A\n\nThis is [TBD] and **must not** be **[TBD]** in `[TBD]`.\n' }, {
    highlights: [{ text: '[TBD]', style: 'placeholder' }, { regex: 'must\\s+not', style: 'danger' }],
  });
  const marked = find(blocksOf(r), 'para').runs.filter((x) => x.mark).map((x) => [x.text, x.mark, !!x.b]);
  assert.deepEqual(marked, [['[TBD]', 'placeholder', false], ['must not', 'danger', true], ['[TBD]', 'placeholder', true]]);
});

test('EC: severity applies to a whole bold word only', () => {
  const r = parse({ '01-a.md': '# A\n\n**High** risk, High in plain text, **High risk** in bold.\n' }, { severity: { high: ['High'] } });
  const sev = find(blocksOf(r), 'para').runs.filter((x) => x.sev);
  assert.deepEqual(sev.map((x) => [x.text, x.sev]), [['High', 'high']]);
});

test('HP: inlineRuns renders doc.json text with the same marks', () => {
  const r = parse({ '01-a.md': '# A\n' }, { highlights: [{ text: 'Draft', style: 'legal' }] });
  const runs = r.inlineRuns('**Status:** Draft');
  assert.deepEqual(runs.map((x) => [x.text, !!x.b, x.mark]), [['Status:', true, undefined], [' ', false, undefined], ['Draft', false, 'legal']]);
});

test('HP: layout hint is stored on its ## and removed from the text', () => {
  const r = parse({ '01-a.md': '# A\n\n## Principles\n<!-- layout: cards -->\n\n- One\n- Two\n\n## Steps\n\n<!-- layout: steps -->\n1. Go\n' });
  const heads = blocksOf(r).filter((b) => b.type === 'heading');
  assert.deepEqual(heads.map((h) => h.layout), ['cards', 'steps']);
  assert.doesNotMatch(JSON.stringify(r.parts), /layout:/);
  assert.deepEqual(r.warnings, []);
});

test('EC: hint lines keep line numbers so later hints match their heading', () => {
  const { text, hints } = extractHints('# A\n## One\n<!-- layout: cards -->\ntext\n## Two\n  <!-- layout:steps -->', () => {}, 'x.md');
  assert.equal(text.split('\n').length, 6);
  assert.deepEqual([...hints], [[1, 'cards'], [4, 'steps']]);
});

test('EC: unknown hint and hint before the first ## warn and are dropped', () => {
  const warnings = [];
  const { text, hints } = extractHints('<!-- layout: cards -->\n## One\n<!-- layout: grid -->', (m) => warnings.push(m), 'x.md');
  assert.equal(hints.size, 0);
  assert.equal(text, '\n## One\n');
  assert.deepEqual(warnings, ['x.md:1: layout hint before the first ## heading ignored', 'x.md:3: unknown layout "grid" ignored (use cards | steps)']);
});

test('EC: hint inside fenced code is kept as code', () => {
  const src = '## One\n```html\n<!-- layout: cards -->\n```\n~~~~\n```\n<!-- layout: steps -->\n~~~~';
  const { text, hints } = extractHints(src, () => {}, 'x.md');
  assert.equal(text, src);
  assert.equal(hints.size, 0);
});

test('EC: indented 4 spaces is code, not a hint', () => {
  const { hints } = extractHints('## One\n    <!-- layout: cards -->', () => {}, 'x.md');
  assert.equal(hints.size, 0);
});

for (const [input, want] of [
  ['Hello, World!', 'hello-world'],
  ['Quy trình xử lý sự cố', 'quy-trinh-xu-ly-su-co'],
  ['Đường dẫn', 'duong-dan'],
  ['  --  ', ''],
  ['x'.repeat(80), 'x'.repeat(60)],
]) {
  test(`EC: slug "${input.slice(0, 20)}"`, () => assert.equal(slug(input), want));
}

test('HP: sections split at ## and keep ### inside', () => {
  const r = parse({ '01-a.md': '# A\n\nIntro.\n\n## One\n\n### Sub\n\nx\n\n## Two\n' });
  const s = sections(r.parts[0]);
  assert.deepEqual(s.map((x) => [x.heading?.text ?? null, x.blocks.length]), [[null, 1], ['One', 2], ['Two', 0]]);
});
