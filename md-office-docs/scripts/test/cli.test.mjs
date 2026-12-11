import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, existsSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fixture, SCRIPTS } from './helpers.mjs';

const run = (script, args, opts = {}) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 120000, ...opts });
const BUILD = join(SCRIPTS, 'build.mjs');
const CHECK = join(SCRIPTS, 'check.mjs');
const userError = (r, pattern) => {
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`^md-office-docs: ${pattern.source}`, 'm'));
  assert.doesNotMatch(r.stderr, /\n\s+at /, 'no stack trace for a user error');
};

test('HP: build writes the asked formats and reports each file', () => {
  const f = fixture();
  try {
    const r = run(BUILD, [f.doc, '--formats', 'docx,pptx']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /docx ok .*document\.docx\npptx ok .*document\.pptx/);
    assert.ok(existsSync(join(f.out, 'document.docx')) && existsSync(join(f.out, 'document.pptx')));
    assert.ok(!existsSync(join(f.out, 'document.pdf')));
  } finally { f.cleanup(); }
});

test('EC: warnings are counted on stderr but the build succeeds', () => {
  const f = fixture({ files: { '01-a.md': '# A\n\n![x](https://example.com/x.png)\n' } });
  try {
    const r = run(BUILD, [f.doc, '--formats', 'docx']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /warning: 01-a.md: skipped remote image/);
    assert.match(r.stderr, /1 warning\(s\)/);
  } finally { f.cleanup(); }
});

test('NG: build without arguments prints usage, exit 1, no stack', () => userError(run(BUILD, []), /usage/));
test('NG: build with a bad doc.json prints the reason', () => {
  const f = fixture({ doc: { lang: 'fr' } });
  try { userError(run(BUILD, [f.doc]), /lang must be one of en, vi/); } finally { f.cleanup(); }
});

test('NG: check without a PDF path', () => userError(run(CHECK, []), /usage/));
test('NG: check a missing file', () => userError(run(CHECK, ['/nowhere/x.pdf']), /file not found/));
test('NG: check with a bad --min-chars', () => {
  const f = fixture();
  try {
    const pdf = join(f.dir, 'x.pdf');
    spawnSync('cp', [f.doc, pdf]);
    userError(run(CHECK, [pdf, '--min-chars', 'lots']), /--min-chars needs a number/);
  } finally { f.cleanup(); }
});

test('EC: scripts run through a symlinked skill folder (as when installed with ln -s)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'mdo-link-'));
  const f = fixture();
  try {
    symlinkSync(dirname(SCRIPTS), join(tmp, 'md-office-docs'));
    const linked = join(tmp, 'md-office-docs', 'scripts');
    const r = run(join(linked, 'build.mjs'), [f.doc, '--formats', 'docx']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(f.out, 'document.docx')));
    userError(run(join(linked, 'check.mjs'), []), /usage/);
  } finally { f.cleanup(); rmSync(tmp, { recursive: true, force: true }); }
});

test('NG: packages from a parent node_modules are refused (only the skill\'s own install is used)', () => {
  const proj = mkdtempSync(join(tmpdir(), 'mdo-proj-'));
  const f = fixture();
  try {
    // A project that has markdown-it installed, with an uninstalled copy of the scripts inside it.
    mkdirSync(join(proj, 'node_modules'));
    cpSync(join(SCRIPTS, 'node_modules', 'markdown-it'), join(proj, 'node_modules', 'markdown-it'), { recursive: true });
    const copy = join(proj, 'skill', 'scripts');
    mkdirSync(copy, { recursive: true });
    for (const x of ['build.mjs', 'check.mjs', 'lib', 'package.json']) cpSync(join(SCRIPTS, x), join(copy, x), { recursive: true });
    userError(run(join(copy, 'build.mjs'), [f.doc, '--formats', 'docx']), /markdown-it is not installed for this skill\. Run once: npm ci --prefix/);
  } finally { f.cleanup(); rmSync(proj, { recursive: true, force: true }); }
});
