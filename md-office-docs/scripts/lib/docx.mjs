// DOCX: the model → a Word document with real heading styles, a contents field, bookmarks for
// headings, numbered and bulleted lists, tables with a repeating header row and embedded images.
import { writeFileSync } from 'node:fs';
import { load } from './deps.mjs';
import { plainText } from './markdown.mjs';
import { fit } from './images.mjs';

const PAGE = { width: 11906, height: 16838, margin: 1077 }; // A4 in twips, 19 mm margins
const CW = PAGE.width - 2 * PAGE.margin;                   // content width in twips
const CW_PX = Math.floor(CW / 15);                          // the same in pixels (96 dpi)

export async function writeDocx(C, parts, inlineRuns, outFile) {
  const D = await load('docx');
  const h = C.tokens.hex;
  const FONT = C.tokens.officeFont;
  const MONO = C.tokens.officeMono;
  const shade = (fill) => ({ type: D.ShadingType.CLEAR, fill, color: 'auto' });
  const MARK = {
    danger: { color: h.danger, bold: true, shading: shade(h.hlHigh) },
    legal: { color: h.legal, shading: shade(h.hlLegal) },
    placeholder: { shading: shade(h.hlMid) },
  };
  const SEV = { high: h.hlHigh, mid: h.hlMid, low: h.hlLow };

  // ---------- inline ----------
  const textRun = (r, extra = {}) => {
    if (r.br) return new D.TextRun({ break: 1 });
    const o = { text: r.text, bold: r.b, italics: r.i, strike: r.s, ...extra };
    if (r.code) Object.assign(o, { font: MONO, shading: shade(h.codeBg) });
    if (r.mark) Object.assign(o, MARK[r.mark]);
    if (r.sev) Object.assign(o, { bold: true, shading: shade(SEV[r.sev]) });
    if (r.href || r.anchor) o.style = 'Hyperlink';
    return new D.TextRun(o);
  };
  const runs = (list, extra) => {
    const out = [];
    for (const r of list) {
      const t = textRun(r, extra);
      if (r.href) out.push(new D.ExternalHyperlink({ link: r.href, children: [t] }));
      else if (r.anchor) out.push(new D.InternalHyperlink({ anchor: r.anchor, children: [t] }));
      else out.push(t);
    }
    return out;
  };

  // ---------- lists ----------
  const numbering = [];
  const levels = (ordered, start = 1) => [0, 1, 2, 3].map((level) => ({
    level,
    format: ordered ? [D.LevelFormat.DECIMAL, D.LevelFormat.LOWER_LETTER, D.LevelFormat.LOWER_ROMAN, D.LevelFormat.DECIMAL][level] : D.LevelFormat.BULLET,
    text: ordered ? `%${level + 1}.` : ['•', '◦', '▪', '•'][level],
    start: level === 0 ? start : 1,
    alignment: D.AlignmentType.LEFT,
    style: { run: { color: ordered ? h.accentInk : h.accent, bold: ordered }, paragraph: { indent: { left: 400 + level * 360, hanging: 300 } } },
  }));
  numbering.push({ reference: 'bul', levels: levels(false) });

  // ---------- blocks ----------
  const para = (r, o = {}) => new D.Paragraph({ children: runs(r, o.run), spacing: { after: 120, line: 288 }, ...o.p });

  function list(b, depth, extraP) {
    let ref = 'bul';
    if (b.ordered) { ref = `ol${numbering.length}`; numbering.push({ reference: ref, levels: levels(true, b.start) }); }
    const out = [];
    for (const it of b.items) {
      let first = true;
      for (const x of it.blocks) {
        if (x.type === 'para') {
          out.push(new D.Paragraph({
            children: runs(x.runs),
            ...(first ? { numbering: { reference: ref, level: Math.min(depth, 3) } } : { indent: { left: 400 + Math.min(depth, 3) * 360 } }),
            spacing: { after: 60, line: 280 }, ...extraP,
          }));
          first = false;
        } else if (x.type === 'list') out.push(...list(x, depth + 1, extraP));
        else out.push(...block(x));
      }
    }
    return out;
  }

  function table(b) {
    const n = Math.max(b.head.length, ...b.rows.map((r) => r.length));
    // Column widths follow the longest text in each column, so short code columns stay narrow.
    const len = Array.from({ length: n }, (_, i) => Math.max(4, ...[b.head, ...b.rows].map((r) => Math.min(48, plainText(r[i] || []).length))));
    const wts = len.map((x) => Math.pow(x, 0.75));
    const sum = wts.reduce((a, x) => a + x, 0);
    let widths = wts.map((x) => Math.max(800, Math.round((CW * x) / sum)));
    const scale = CW / widths.reduce((a, x) => a + x, 0);
    widths = widths.map((w) => Math.floor(w * scale));
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: h.grid };
    const borders = { top: border, bottom: border, left: border, right: border };
    const AL = { center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT };
    const cell = (r, i, head) => new D.TableCell({
      width: { size: widths[i], type: D.WidthType.DXA }, borders,
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      ...(head ? { shading: shade(h.headFill) } : {}),
      children: [new D.Paragraph({ alignment: AL[b.align[i]], children: runs(r || [], { size: 18, ...(head ? { bold: true } : {}) }) })],
    });
    return [new D.Table({
      width: { size: CW, type: D.WidthType.DXA }, columnWidths: widths,
      rows: [
        new D.TableRow({ tableHeader: true, cantSplit: true, children: Array.from({ length: n }, (_, i) => cell(b.head[i], i, true)) }),
        ...b.rows.map((row) => new D.TableRow({ cantSplit: true, children: Array.from({ length: n }, (_, i) => cell(row[i], i, false)) })),
      ],
    }), new D.Paragraph({ spacing: { after: 80 }, children: [] })];
  }

  function image(b) {
    const s = fit(b.img, Math.min(CW_PX, b.img.width), 820);
    return [
      new D.Paragraph({ alignment: D.AlignmentType.CENTER, keepNext: !!b.caption, spacing: { before: 120, after: b.caption ? 60 : 200 }, children: [
        new D.ImageRun({ type: b.img.type, data: b.img.data, transformation: { width: Math.round(s.width), height: Math.round(s.height) },
          altText: { title: b.caption || b.alt || 'image', description: b.alt || b.caption || '', name: 'image' } }),
      ] }),
      ...(b.caption ? [new D.Paragraph({ alignment: D.AlignmentType.CENTER, spacing: { after: 220 }, children: [new D.TextRun({ text: b.caption, italics: true, size: 17, color: h.muted })] })] : []),
    ];
  }

  function code(b) {
    const lines = b.text.split('\n');
    return lines.map((l, i) => new D.Paragraph({
      shading: shade(h.codeBg), spacing: { before: i ? 0 : 60, after: i === lines.length - 1 ? 180 : 0, line: 252 },
      indent: { left: 120, right: 120 }, keepLines: true, keepNext: i < lines.length - 1,
      children: [new D.TextRun({ text: l || ' ', font: MONO, size: 17 })],
    }));
  }

  function note(b) {
    const p = { shading: shade(h.noteBg), border: { left: { style: D.BorderStyle.SINGLE, size: 18, color: h.accent, space: 8 } }, indent: { left: 160, right: 160 } };
    const out = [];
    for (const x of b.blocks) {
      if (x.type === 'para') out.push(para(x.runs, { p: { ...p, spacing: { before: 60, after: 60, line: 288 } } }));
      else if (x.type === 'list') out.push(...list(x, 0, p));
      else out.push(...block(x));
    }
    out.push(new D.Paragraph({ spacing: { after: 80 }, children: [] }));
    return out;
  }

  const HEADING = [null, D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3, D.HeadingLevel.HEADING_4];
  function block(b) {
    switch (b.type) {
      case 'heading': return [new D.Paragraph({ heading: HEADING[b.level], keepNext: true, children: [new D.Bookmark({ id: b.id, children: b.runs.filter((r) => !r.br).map((r) => textRun({ ...r, href: undefined, anchor: undefined })) })] })];
      case 'para': return [para(b.runs)];
      case 'list': return list(b, 0, {});
      case 'table': return table(b);
      case 'image': return image(b);
      case 'code': return code(b);
      case 'note': return note(b);
      case 'hr': return [new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 4, color: h.rule, space: 4 } }, spacing: { after: 200 }, children: [] })];
      default: return [];
    }
  }

  // ---------- cover + contents ----------
  const cover = [];
  if (C.cover) {
    if (C.tokens.logo) {
      const s = fit(C.tokens.logo, 220, 70);
      cover.push(new D.Paragraph({ spacing: { after: 600 }, children: [new D.ImageRun({ type: C.tokens.logo.type, data: C.tokens.logo.data, transformation: { width: Math.round(s.width), height: Math.round(s.height) }, altText: { title: C.org || 'logo', description: C.org || 'logo', name: 'logo' } })] }));
    } else cover.push(new D.Paragraph({ spacing: { after: 1200 }, children: [] }));
    cover.push(new D.Paragraph({ border: { top: { style: D.BorderStyle.SINGLE, size: 36, color: h.primary, space: 12 } }, spacing: { after: 160 }, children: [new D.TextRun({ text: (C.org || '').toUpperCase(), bold: true, color: h.accentInk, size: 19, characterSpacing: 40 })] }));
    cover.push(new D.Paragraph({ spacing: { after: 200 }, children: [new D.TextRun({ text: C.title, bold: true, color: h.primary, size: 64 })] }));
    if (C.subtitle) cover.push(para(inlineRuns(C.subtitle), { run: { size: 28, color: h.ink2 }, p: { spacing: { after: 360 } } }));
    if (C.status) cover.push(new D.Paragraph({ spacing: { after: 1400 }, children: [new D.TextRun({ text: ` ${C.status.toUpperCase()} `, bold: true, size: 17, color: h.paper, shading: shade(h.accent), characterSpacing: 20 })] }));
    else cover.push(new D.Paragraph({ spacing: { after: 1400 }, children: [] }));
    if (C.classification.note) cover.push(para(inlineRuns(C.classification.note), { run: { size: 19, color: h.ink2 }, p: { shading: shade(h.noteBg), border: { left: { style: D.BorderStyle.SINGLE, size: 18, color: h.accent, space: 8 } }, indent: { left: 160, right: 160 }, spacing: { before: 60, after: 300 } } }));
    if (C.control.length) {
      cover.push(new D.Paragraph({ spacing: { after: 80 }, children: [new D.TextRun({ text: C.L.control.toUpperCase(), bold: true, size: 16, color: h.muted, characterSpacing: 30 })] }));
    }
  }
  // Document control: a two-column key / value table without a header row.
  if (C.cover && C.control.length) {
    const border = { style: D.BorderStyle.SINGLE, size: 4, color: h.grid };
    const borders = { top: border, bottom: border, left: border, right: border };
    const w = [Math.round(CW * 0.32), CW - Math.round(CW * 0.32)];
    cover.push(new D.Table({ width: { size: CW, type: D.WidthType.DXA }, columnWidths: w, rows: C.control.map(([k, v]) => new D.TableRow({ cantSplit: true, children: [
      new D.TableCell({ width: { size: w[0], type: D.WidthType.DXA }, borders, shading: shade(h.headFill), margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new D.Paragraph({ children: [new D.TextRun({ text: k, size: 18, color: h.ink2 })] })] }),
      new D.TableCell({ width: { size: w[1], type: D.WidthType.DXA }, borders, margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new D.Paragraph({ children: runs(inlineRuns(v), { size: 18 }) })] }),
    ] })) }));
  }
  const toc = !C.toc ? [] : [
    new D.Paragraph({ pageBreakBefore: C.cover, spacing: { after: 240 }, children: [new D.TextRun({ text: C.L.toc, bold: true, color: h.primary, size: 44 })] }),
    new D.TableOfContents(C.L.toc, { hyperlink: true, headingStyleRange: '1-2' }),
    new D.Paragraph({ spacing: { before: 200 }, children: [new D.TextRun({ text: C.L.tocHint, italics: true, size: 17, color: h.muted })] }),
  ];

  // ---------- body ----------
  const body = [];
  parts.forEach((p, i) => {
    const title = [p.ref ? new D.TextRun({ text: `${p.ref}   `, color: h.accent }) : null, new D.TextRun({ text: p.title })].filter(Boolean);
    body.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: i > 0 || C.cover || C.toc, children: [new D.Bookmark({ id: p.id, children: title })] }));
    for (const b of p.blocks) body.push(...block(b));
  });

  const small = { size: 15, color: h.muted };
  const tabLine = (left, right) => new D.Paragraph({ tabStops: [{ type: D.TabStopType.RIGHT, position: CW }], children: [new D.TextRun({ text: left, ...small }), new D.TextRun({ children: [new D.Tab(), ...right], ...small })] });
  const doc = new D.Document({
    creator: C.org || 'md-office-docs', lastModifiedBy: C.org || 'md-office-docs',
    title: C.title || C.htmlTitle, description: C.subtitle ? plainText(inlineRuns(C.subtitle)) : '',
    features: { updateFields: !!C.toc },
    styles: {
      default: { document: { run: { font: FONT, size: 21, color: h.ink } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 40, bold: true, color: h.primary }, paragraph: { spacing: { before: 0, after: 280 }, outlineLevel: 0, border: { bottom: { style: D.BorderStyle.SINGLE, size: 12, color: h.primary, space: 6 } } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 28, bold: true, color: h.primary }, paragraph: { spacing: { before: 320, after: 120 }, outlineLevel: 1 } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 23, bold: true, color: h.primary }, paragraph: { spacing: { before: 240, after: 100 }, outlineLevel: 2 } },
        { id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 21, bold: true, color: h.ink }, paragraph: { spacing: { before: 200, after: 80 }, outlineLevel: 3 } },
      ],
      characterStyles: [{ id: 'Hyperlink', name: 'Hyperlink', basedOn: 'DefaultParagraphFont', run: { color: h.link, underline: { type: D.UnderlineType.SINGLE, color: h.link } } }],
    },
    numbering: { config: numbering },
    sections: [{
      properties: { titlePage: C.cover, page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: PAGE.margin + 200, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin } } },
      headers: { default: new D.Header({ children: [tabLine(C.runningHead, [C.classification.short])] }), first: new D.Header({ children: [new D.Paragraph({ children: [] })] }) },
      footers: {
        default: new D.Footer({ children: [tabLine([C.status, C.generated].filter(Boolean).join(' · '), [`${C.L.page} `, D.PageNumber.CURRENT, ` ${C.L.of} `, D.PageNumber.TOTAL_PAGES])] }),
        first: new D.Footer({ children: [new D.Paragraph({ children: [] })] }),
      },
      children: [...cover, ...toc, ...body],
    }],
  });
  writeFileSync(outFile, await D.Packer.toBuffer(doc));
}
