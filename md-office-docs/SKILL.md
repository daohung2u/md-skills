---
name: md-office-docs
description: Build Word (.docx), PDF and PowerPoint (.pptx) files from Markdown, all three from the same source, with the user's own colours and font. The DOCX has real heading styles, a contents field and working internal links. The PDF has a cover, a contents page with page numbers, running headers and footers. The PPTX has native, editable slides (one per ## section, card and step layouts, speaker notes). Use it whenever the user has md files or content in the chat and wants them "as a Word document", "as a PDF", "as slides" or "in all formats", for a policy, report, runbook, proposal, training or handover pack, even if they never say Markdown. It shares doc.json and tokens.json with the md-document-html skill. Not for editing an existing .docx/.pptx, filling a template, or a single web page (use md-document-html for that).
license: MIT
compatibility: Node.js 20.6 or later; run npm ci in scripts/ once after installing. PDF needs Chrome, Chromium or Edge installed (it is never downloaded).
---

# Markdown → DOCX, PDF and PPTX

This skill turns one or more Markdown files into office files that look like the user's own documents:

- **DOCX:** Word heading styles (so the navigation pane works), a contents field, bookmarks and internal links between parts, numbered and bulleted lists, tables with a repeating header row, embedded images, a cover page with a document-control table, and a header and footer with page numbers.
- **PDF:** the same document printed by headless Chrome: cover, contents with real page numbers, PDF bookmarks, running header and footer with «Page n of N».
- **PPTX:** native slides, not pictures of slides. A title slide, a divider per part, one slide per `##` section (more when it does not fit), tables and images on their own slides, optional card and step layouts, and speaker notes with the slide's full text.

The Markdown stays the source of truth. To change an output, edit the md and rebuild; never hand-edit the generated files.

## Bundled files

| File | Purpose |
|---|---|
| `scripts/build.mjs` | The builder. `node build.mjs <doc.json> [--formats docx,pdf,pptx] [--out-dir <folder>]` |
| `scripts/check.mjs` | Layout check for a built PDF: page count and pages with little text. `node check.mjs <file.pdf>` |
| `scripts/lib/` | Config, Markdown model and one writer per format |
| `scripts/package.json` | Dependencies (docx, pptxgenjs, puppeteer-core, unpdf, markdown-it, jszip). Run `npm ci --prefix <skill>/scripts` once; the scripts load packages from there only |
| `scripts/test/` | `npm test --prefix <skill>/scripts`. PDF tests are skipped when no Chrome is found |
| `references/config.md` | Every `doc.json` and token field this skill reads, and the slide layout hints. Read it before writing a `doc.json` |
| `examples/data-retention/` | A complete fictional sample: md parts, an image, `doc.json`, `tokens.json` |

## Workflow

### 1. Pin down the input and the formats

- **Several md files → one document.** Each file becomes a Part (A, B, C… in the order given) with a shared cover and contents page. Links between the files become internal links.
- **One md file.** One part; the contents page is off unless asked for.
- **Content not in Markdown yet** (notes in the chat, pasted text). Draft the md first, in a folder the user agrees on, and build once the content is right. Content changes are cheap in md and expensive in three output files.

Ask which formats they need if it is not obvious. Default to all three only when the user said "all formats" or similar; a report usually wants DOCX + PDF, a briefing wants PPTX.

If the folder already has a `doc.json` (for example from `md-document-html`), reuse it: add an `office` block instead of writing a second config.

### 2. Get design tokens before building

The builder refuses to run without a token file, so the files look like the user's documents rather than a default theme. Look in this order:

1. A token file the user names, or a `tokens.json` next to the md files.
2. The project's design system (design doc, CSS custom properties, Tailwind theme). Derive a token file, show the mapping in a few lines, and let the user confirm.
3. Otherwise ask: a few quick questions (primary colour, accent colour, body font, how formal), a design skill if the session has one, or the `md-document-html` neutral template if that skill is installed.

Office files need plain colours: every token colour must be hex (`#1f3d33`) or `rgb()`. Convert `hsl()`, `oklch()` or named colours before building; the script names the key it cannot use. Check that text colours have at least 4.5:1 contrast on `paper`.

The font in `font.family` must exist where the file is opened (DOCX, PPTX) or built (PDF). For files that travel, prefer a font most readers have, or tell the user which font to install.

### 3. Ask only for what is still missing

At most about four questions at once, each with a recommended default:

- **Cover with a control table?** Recommend it for multi-part, formal or to-be-approved documents.
- **Classification line** (e.g. "Internal, do not share") if the content is sensitive.
- **Language of the labels:** `en` or `vi`, defaulting to the language of the content.
- **Slide layouts** (PPTX only): suggest `cards` for a short list of principles or options, `steps` for a procedure of 3–5 steps. Propose where; do not add hints to every section.

Do not ask about things you can read from the files.

### 4. Write `doc.json` next to the md files

Follow `references/config.md`. Put the slide hints in the Markdown, on their own line under the `##` heading:

```markdown
## Manual deletion requests

<!-- layout: steps -->

1. Log the request in the privacy queue.
2. Confirm the requester's identity.
3. Delete, then reply with what was deleted.
```

The hint is ignored by DOCX and PDF and removed from the `md-document-html` page, so the same md works everywhere.

### 5. Build

```bash
npm ci --prefix <skill-dir>/scripts            # once, after installing the skill
node <skill-dir>/scripts/build.mjs path/to/doc.json
```

It prints one line per file written, then any warnings (a remote image skipped, a layout hint that could not be used, a contents entry without a page number). Read the warnings: each one names the file or slide.

PDF needs Chrome, Chromium or Edge. The script looks in the usual install folders; if it is elsewhere, set `CHROME_PATH`. Without a browser, build `--formats docx,pptx` and say why the PDF is missing.

### 6. Verify once, then stop

- **PDF:** run `node <skill-dir>/scripts/check.mjs <out>.pdf`. It lists pages with little text, which often means a page break in the wrong place. The last page of a part is often short; that is fine. If you can render PDF pages to images, look at the cover, the contents and one dense page.
- **PPTX:** read the warnings. If you can render slides, look at the card and step slides and the longest table.
- **DOCX:** Word fills in the contents and page numbers when the file is opened (it may ask to update fields; the answer is Yes). Other apps show the contents without page numbers, so do not judge the contents from a LibreOffice or ONLYOFFICE render.

Fix what the round finds, rebuild, confirm once more, and stop. Say what was not checked visually.

### 7. Deliver

Give the user the file paths (default `dist/` next to `doc.json`) and the one command that rebuilds them.

If the content is sensitive (vulnerabilities, personal data, unreleased plans), keep it local and do not upload it anywhere. If the folder is in a git repository, mention that `dist/` is not ignored unless they add it to `.gitignore`.

## Why it looks this way

- **Native objects.** Headings are Word heading styles, slides hold text boxes and tables. The user can edit the result, restyle it, or paste a slide into another deck.
- **One source, three outputs.** The document model is built once from the Markdown, so the DOCX, PDF and PPTX cannot drift apart.
- **Nothing dropped on slides.** Long sections continue on the next slide instead of squeezing body text below 18 pt or cutting it. The speaker notes hold the full text, so a presenter never loses a sentence.
- **Colour only where it means something:** headings, severity, legal and "not found" flags, links.

## Gotchas

- **Raw HTML in the md is shown as text**, never rendered (markdown-it runs with `html: false`).
- **Links.** `http`, `https` and `mailto` links stay links. Links to another part (`02-schedule.md`, `02-schedule.md#heading`) and to `#heading` become internal links. Any other link becomes plain text.
- **Images.** Local `.png` and `.jpg` files only, resolved from the md file's folder; the file signature is checked. Remote images are skipped with a warning, never fetched. A Markdown file from someone else can name any local image path the build can read, so review md you did not write before building it.
- **Network.** The DOCX and PPTX builds never touch the network. The PDF build loads nothing but the page itself, unless the tokens name a Google font: then Chrome fetches that font from Google while rendering. JavaScript is off in the page.
- **Highlights and severity** work as in `md-document-html`, except that a highlight also matches inside bold or italic text here.
- **Output names.** `office.outDir` must stay inside the `doc.json` folder and `office.name` must be a plain file name, so a `doc.json` from someone else cannot write elsewhere. `--out-dir` on the command line can point anywhere.
