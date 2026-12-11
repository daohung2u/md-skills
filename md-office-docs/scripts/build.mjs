#!/usr/bin/env node
// Build .docx, .pdf and .pptx from the Markdown parts a doc.json lists.
// Usage: node build.mjs <path/to/doc.json> [--formats docx,pdf,pptx] [--out-dir <folder>]
// Config format: ../references/config.md (shared with the md-document-html skill).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { load, runCli, isMain, UserError } from './lib/deps.mjs';
import { loadConfig } from './lib/config.mjs';
import { parseDocument } from './lib/markdown.mjs';

export async function build(argv, { log = console.log, warn: onWarn = (m) => console.warn('warning: ' + m) } = {}) {
  const warnings = [];
  const warn = (m) => { warnings.push(m); onWarn(m); };
  const C = loadConfig(argv);
  const MarkdownIt = (await load('markdown-it')).default;
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
  const { parts, inlineRuns } = parseDocument(C, md, warn);

  mkdirSync(C.outDir, { recursive: true });
  const written = [];
  for (const f of C.formats) {
    const out = join(C.outDir, `${C.name}.${f}`);
    try {
      if (f === 'docx') await (await import('./lib/docx.mjs')).writeDocx(C, parts, inlineRuns, out);
      if (f === 'pdf') await (await import('./lib/pdf.mjs')).writePdf(C, parts, inlineRuns, out, warn);
      if (f === 'pptx') await (await import('./lib/pptx.mjs')).writePptx(C, parts, inlineRuns, out, warn);
    } catch (e) {
      if (e instanceof UserError) throw e;
      throw new UserError(`${f} failed: ${e.message}`);
    }
    written.push(out);
    log(`${f} ok  ${out}`);
  }
  return { written, warnings, config: C };
}

if (isMain(import.meta.url)) {
  await runCli(async () => {
    const { warnings } = await build(process.argv);
    if (warnings.length) console.warn(`${warnings.length} warning(s)`);
  });
}
