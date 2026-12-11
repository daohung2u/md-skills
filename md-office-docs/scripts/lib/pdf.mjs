// PDF: the model → one A4 HTML page → a local Chrome / Chromium / Edge prints it.
// Chrome runs with JavaScript off and may load nothing but the page itself and, when the token
// file names a Google font, fonts.googleapis.com / fonts.gstatic.com. Images are inlined as data URIs.
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load, fail } from './deps.mjs';
import { sections } from './markdown.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dataUri = (img) => `data:${img.mime};base64,${img.data.toString('base64')}`;

export function findChrome() {
  if (process.env.CHROME_PATH) {
    if (!existsSync(process.env.CHROME_PATH)) fail(`CHROME_PATH points to a missing file: ${process.env.CHROME_PATH}`);
    return process.env.CHROME_PATH;
  }
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const list = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
      '/snap/bin/chromium', '/usr/bin/microsoft-edge'],
    win32: [`${pf}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
      `${local}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`, `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`],
  }[process.platform] || [];
  const found = list.find((p) => p && existsSync(p));
  if (!found) fail('no Chrome, Chromium or Edge found for the PDF. Install one, set CHROME_PATH to its executable, or build without pdf (--formats docx,pptx).');
  return found;
}

function runsHtml(runs) {
  return runs.map((r) => {
    if (r.br) return '<br>';
    let h = esc(r.text);
    if (r.code) h = `<code>${h}</code>`;
    if (r.b) h = `<strong>${h}</strong>`;
    if (r.i) h = `<em>${h}</em>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.mark) h = `<mark class="${r.mark}">${h}</mark>`;
    if (r.sev) h = `<span class="sev sev-${r.sev}">${h}</span>`;
    if (r.href) h = `<a href="${esc(r.href)}">${h}</a>`;
    else if (r.anchor) h = `<a href="#${r.anchor}">${h}</a>`;
    return h;
  }).join('');
}

function blockHtml(b) {
  switch (b.type) {
    case 'heading': return `<h${b.level} id="${b.id}">${runsHtml(b.runs)}</h${b.level}>`;
    case 'para': return `<p>${runsHtml(b.runs)}</p>`;
    case 'list': {
      const tag = b.ordered ? 'ol' : 'ul';
      const start = b.ordered && b.start !== 1 ? ` start="${b.start}"` : '';
      return `<${tag}${start}>${b.items.map((it) => `<li>${it.blocks.map((x) => (x.type === 'para' ? runsHtml(x.runs) + (it.blocks.length > 1 ? '<br>' : '') : blockHtml(x))).join('')}</li>`).join('')}</${tag}>`;
    }
    case 'table': {
      const al = (i) => (b.align[i] && b.align[i] !== 'left' ? ` style="text-align:${b.align[i]}"` : '');
      return `<table><thead><tr>${b.head.map((c, i) => `<th${al(i)}>${runsHtml(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => `<td${al(i)}>${runsHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    case 'image': return `<figure><img src="${dataUri(b.img)}" alt="${esc(b.alt)}" style="max-width:min(100%,${Math.round(b.img.width * 0.75)}px)">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`;
    case 'code': return `<pre><code>${esc(b.text)}</code></pre>`;
    case 'note': return `<blockquote>${b.blocks.map(blockHtml).join('')}</blockquote>`;
    case 'hr': return '<hr>';
    default: return '';
  }
}

function css(C) {
  const c = C.tokens.css;
  const f = C.tokens.font;
  const stack = [f.family ? `"${f.family}"` : null, f.fallback].filter(Boolean).join(',');
  return `
@page{size:A4}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:${stack};font-size:10.4pt;line-height:1.55;color:${c.ink};background:${c.paper}}
a{color:${c.link};text-decoration:none}
p{margin:0 0 2.6mm}
strong{font-weight:600}
code{font-family:${f.mono};font-size:.86em;background:${c.codeBg};padding:.1em .3em;border-radius:2px}
pre{background:${c.codeBg};padding:3mm 3.5mm;border-radius:2px;white-space:pre-wrap;word-break:break-word;font-size:8.6pt;line-height:1.45;margin:0 0 3.5mm;break-inside:avoid}
pre code{background:none;padding:0;font-size:inherit}
ul,ol{margin:0 0 3mm;padding-left:6mm}
li{margin:0 0 1.2mm}
li>ul,li>ol{margin:1.2mm 0 0}
ul li::marker{color:${c.accent}}
ol li::marker{color:${c.accentInk};font-weight:600}
blockquote{margin:2mm 0 4mm;padding:2.6mm 3.6mm;background:${c.noteBg};border:1px solid ${c.noteLine};border-left:3px solid ${c.accent};break-inside:avoid}
blockquote p:last-child{margin:0}
hr{border:0;border-top:1px solid ${c.rule};margin:5mm 0}
table{width:100%;border-collapse:collapse;margin:1mm 0 4.5mm;font-size:8.9pt;line-height:1.4}
thead{display:table-header-group}
th{background:${c.headFill};color:${c.ink};font-weight:600;text-align:left}
th,td{padding:1.6mm 2.2mm;border:1px solid ${c.grid};vertical-align:top}
tr{break-inside:avoid}
figure{margin:2mm 0 5mm;break-inside:avoid;text-align:center}
figure img{max-height:190mm;border:1px solid ${c.rule}}
figcaption{font-size:8.6pt;color:${c.muted};margin-top:1.6mm}
h1,h2,h3,h4{break-after:avoid;color:${c.primary};line-height:1.25}
h2{font-size:14pt;margin:7mm 0 2.6mm;padding-bottom:1.2mm;border-bottom:1px solid ${c.rule}}
h3{font-size:11.4pt;margin:5mm 0 2mm}
h4{font-size:10.4pt;margin:4mm 0 1.6mm;color:${c.ink}}
mark,.sev{-webkit-box-decoration-break:clone;box-decoration-break:clone;color:inherit}
.sev{font-weight:600;white-space:nowrap;padding:0 2px;background:linear-gradient(transparent 52%,var(--hl) 52%,var(--hl) 92%,transparent 92%)}
.sev-high{--hl:${c.hlHigh}}.sev-mid{--hl:${c.hlMid}}.sev-low{--hl:${c.hlLow}}
mark.danger{color:${c.danger};font-weight:600;background:linear-gradient(transparent 55%,${c.hlHigh} 55%,${c.hlHigh} 92%,transparent 92%)}
mark.legal{color:${c.legal};background:linear-gradient(transparent 55%,${c.hlLegal} 55%,${c.hlLegal} 92%,transparent 92%)}
mark.placeholder{background:linear-gradient(transparent 50%,${c.hlMid} 50%,${c.hlMid} 92%,transparent 92%)}
.cover{min-height:248mm;display:flex;flex-direction:column;break-after:page;border-top:5mm solid ${c.primary};padding-top:16mm}
.cover .logo{height:13mm;width:auto;align-self:flex-start;margin-bottom:12mm}
.cover .org{font-size:9.5pt;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:${c.accentInk}}
.cover .title{font-size:32pt;line-height:1.1;font-weight:700;color:${c.primary};margin:5mm 0 4mm;letter-spacing:-.01em}
.cover .subtitle{font-size:14pt;line-height:1.4;color:${c.ink2};max-width:150mm}
.cover .status{display:inline-block;margin-top:8mm;align-self:flex-start;font-size:8.5pt;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${c.paper};background:${c.accent};padding:1.2mm 3mm;border-radius:1mm}
.cover .grow{flex:1}
.cover .class{font-size:9.4pt;color:${c.ink2};background:${c.noteBg};border:1px solid ${c.noteLine};padding:2.6mm 3.6mm;margin-bottom:5mm}
.cover .ctl-label{font-size:8.4pt;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:${c.muted};margin:0 0 1.6mm}
.cover table{font-size:9pt;margin:0}
.cover table th{width:32%;font-weight:500;color:${c.ink2}}
.toc{break-after:page}
.toc .label{font-size:22pt;font-weight:700;color:${c.primary};margin:0 0 6mm}
.toc a{display:flex;align-items:baseline;gap:2mm;color:${c.ink};padding:1.3mm 0}
.toc a .t{flex:0 1 auto}
.toc a .dots{flex:1;border-bottom:1px dotted ${c.grid};transform:translateY(-1mm);min-width:6mm}
.toc a .pg{flex:none;min-width:7mm;text-align:right;font-variant-numeric:tabular-nums;color:${c.muted}}
.toc a.tp{font-weight:600;color:${c.primary};margin-top:3mm;font-size:11pt}
.toc a.tp .ref{color:${c.accent};min-width:6mm}
.toc a.ts{padding-left:8mm;font-size:9.8pt}
.part{break-before:page}
.part-head{display:flex;align-items:baseline;gap:4mm;border-bottom:2px solid ${c.primary};padding-bottom:2.6mm;margin-bottom:5mm}
.part-head .ref{font-size:24pt;font-weight:700;color:${c.accent};line-height:1}
.part-head h1{font-size:21pt;margin:0}
`;
}

export function buildHtml(C, parts, inlineRuns, pages = {}) {
  const pg = (id) => `<span class="pg">${pages[id] ?? ''}</span>`;
  const cover = !C.cover ? '' : `<section class="cover">
${C.tokens.logo ? `<img class="logo" src="${dataUri(C.tokens.logo)}" alt="">` : ''}
${C.org ? `<div class="org">${esc(C.org)}</div>` : ''}
<div class="title">${esc(C.title)}</div>
${C.subtitle ? `<div class="subtitle">${runsHtml(inlineRuns(C.subtitle))}</div>` : ''}
${C.status ? `<div class="status">${esc(C.status)}</div>` : ''}
<div class="grow"></div>
${C.classification.note ? `<div class="class">${runsHtml(inlineRuns(C.classification.note))}</div>` : ''}
${C.control.length ? `<div class="ctl-label">${esc(C.L.control)}</div><table>${C.control.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${runsHtml(inlineRuns(v))}</td></tr>`).join('')}</table>` : ''}
</section>`;
  const toc = !C.toc ? '' : `<nav class="toc"><div class="label">${esc(C.L.toc)}</div>${parts.map((p) => {
    const subs = sections(p).filter((s) => s.heading && s.heading.level === 2);
    return `<a class="tp" href="#${p.id}">${p.ref ? `<span class="ref">${esc(p.ref)}</span>` : ''}<span class="t">${esc(p.title)}</span><span class="dots"></span>${pg(p.id)}</a>`
      + subs.map((s) => `<a class="ts" href="#${s.heading.id}"><span class="t">${esc(s.heading.text)}</span><span class="dots"></span>${pg(s.heading.id)}</a>`).join('');
  }).join('')}</nav>`;
  const body = parts.map((p) => `<section class="part"><div class="part-head">${p.ref ? `<span class="ref">${esc(p.ref)}</span>` : ''}<h1 id="${p.id}">${esc(p.title)}</h1></div>${p.blocks.map(blockHtml).join('\n')}</section>`).join('\n');
  const fontLink = C.tokens.font.googleFonts
    ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${C.tokens.font.googleFonts}&display=swap">` : '';
  return `<!doctype html><html lang="${C.lang}"><head><meta charset="utf-8"><title>${esc(C.htmlTitle)}</title>${fontLink}<style>${css(C)}</style></head><body>${cover}${toc}${body}</body></html>`;
}

// Page number of every bookmark in the PDF outline (Chrome builds it from h1–h3), by heading text.
async function outlinePages(buf) {
  const { getDocumentProxy } = await load('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const found = [];
  const walk = async (items) => {
    for (const it of items || []) {
      let dest = it.dest;
      if (typeof dest === 'string') dest = await pdf.getDestination(dest);
      if (Array.isArray(dest) && dest[0]) {
        try { found.push({ title: it.title.replace(/\s+/g, ' ').trim(), page: (await pdf.getPageIndex(dest[0])) + 1 }); } catch { /* no page */ }
      }
      await walk(it.items);
    }
  };
  await walk(await pdf.getOutline());
  return found;
}

export async function writePdf(C, parts, inlineRuns, outFile, warn) {
  const puppeteer = (await load('puppeteer-core')).default;
  // The page is written to a private temp folder and opened from there; that one file is the
  // only local URL Chrome may load.
  const tmp = mkdtempSync(join(tmpdir(), 'md-office-docs-'));
  const htmlFile = join(tmp, 'document.html');
  const htmlUrl = pathToFileURL(htmlFile).href;
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking'],
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    const fonts = !!C.tokens.font.googleFonts;
    page.on('request', (r) => {
      const u = r.url();
      const ok = u.startsWith('data:') || u === htmlUrl
        || (fonts && (u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/')));
      if (ok) r.continue(); else r.abort();
    });
    await page.emulateMediaType('print');
    const muted = C.tokens.css.muted;
    const stack = "system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    const line = (l, r) => `<div style="width:100%;font-family:${stack};font-size:8pt;color:${muted};padding:0 18mm;display:flex;justify-content:space-between;gap:8mm"><span>${l}</span><span>${r}</span></div>`;
    const opts = {
      format: 'A4', printBackground: true, margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' }, tagged: true, outline: true,
      displayHeaderFooter: true,
      headerTemplate: line(esc(C.runningHead), esc(C.classification.short)),
      footerTemplate: line(esc([C.status, C.generated].filter(Boolean).join(' · ')),
        `${esc(C.L.page)} <span class="pageNumber"></span> ${esc(C.L.of)} <span class="totalPages"></span>`),
    };
    const render = async (pages) => {
      writeFileSync(htmlFile, buildHtml(C, parts, inlineRuns, pages));
      await page.goto(htmlUrl, { waitUntil: 'networkidle0', timeout: 60000 });
      return Buffer.from(await page.pdf(opts));
    };
    let buf = await render({});
    if (C.toc) {
      // Second pass: put real page numbers in the contents, read from the first PDF's bookmarks.
      const marks = await outlinePages(buf);
      const pages = {};
      let from = 0;
      const want = parts.flatMap((p) => [{ id: p.id, t: p.title }, ...sections(p).filter((s) => s.heading && s.heading.level === 2).map((s) => ({ id: s.heading.id, t: s.heading.text }))]);
      for (const w of want) {
        const k = marks.findIndex((m, i) => i >= from && m.title === w.t.replace(/\s+/g, ' ').trim());
        if (k >= 0) { pages[w.id] = marks[k].page; from = k + 1; }
      }
      if (Object.keys(pages).length < want.length) warn('pdf: some contents entries have no page number (heading not found in the PDF outline)');
      buf = await render(pages);
    }
    writeFileSync(outFile, buf);
  } finally {
    await browser.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}
