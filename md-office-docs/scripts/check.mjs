#!/usr/bin/env node
// Layout check for a built PDF: page count and pages with little text (often a sign of a
// page break in the wrong place or an image pushed to the next page).
// Usage: node check.mjs <file.pdf> [--min-chars 200]
// Exit code 0 even when pages are flagged: they are hints to look at, not errors.
import { readFileSync, existsSync } from 'node:fs';
import { load, fail, runCli, isMain } from './lib/deps.mjs';

export async function checkPdf(file, minChars = 200) {
  const { getDocumentProxy, extractText } = await load('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(file)));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  // Lines on most pages (running head and footer) do not count as content.
  const norm = (l) => l.replace(/\d+/g, '#').trim();
  const seen = new Map();
  for (const page of text) for (const l of new Set(page.split('\n').map(norm).filter(Boolean))) seen.set(l, (seen.get(l) || 0) + 1);
  const repeated = new Set([...seen].filter(([, n]) => totalPages > 2 && n >= totalPages * 0.6).map(([l]) => l));
  const pages = text.map((page, i) => {
    const chars = page.split('\n').filter((l) => !repeated.has(norm(l))).join('').replace(/\s+/g, '').length;
    return { page: i + 1, chars, sparse: i > 0 && chars < minChars };
  });
  return { totalPages, pages, sparse: pages.filter((p) => p.sparse).map((p) => p.page) };
}

if (isMain(import.meta.url)) await runCli(async () => {
  const args = process.argv.slice(2);
  const file = args[0];
  if (!file || !/\.pdf$/i.test(file)) fail('usage: node check.mjs <file.pdf> [--min-chars 200]');
  if (!existsSync(file)) fail(`file not found: ${file}`);
  const i = args.indexOf('--min-chars');
  const min = i > 0 ? Number(args[i + 1]) : 200;
  if (!Number.isFinite(min) || min < 0) fail('--min-chars needs a number');
  const r = await checkPdf(file, min);
  console.log(`${file}: ${r.totalPages} page(s)`);
  for (const p of r.pages) console.log(`  page ${String(p.page).padStart(3)}  ${String(p.chars).padStart(6)} chars${p.sparse ? '  <- little text, look at this page' : ''}`);
  console.log(r.sparse.length ? `${r.sparse.length} page(s) with little text (cover not counted). The last page of a part is often short; that is fine.` : 'no sparse pages');
});
