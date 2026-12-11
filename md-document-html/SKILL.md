---
name: md-document-html
description: Turn one or more Markdown files, or content still in the chat, into a single self-contained HTML page that reads like a printed document. The page has A4 sheets on a grey desk, an optional cover with a document-control table, a contents page with dot leaders, running headers and footers, an outline pane (a drawer on mobile), highlighter-style labels and print-to-PDF. Use it whenever the user wants Markdown "as a document", "easier to read", or "printable". Also use it for a polished page for an internal report, policy, runbook, spec, audit or proposal, for a PDF-ready version of md files, or when the user says "convert these md files to html", even if they never say "document". Not for marketing websites, slide decks, or files that must be .docx/.pdf natively.
license: MIT
compatibility: Node.js; run npm ci in scripts/ once after installing.
---

# Markdown → document-style HTML

This skill builds one HTML file that feels like a document someone would print and sign. It does not look like a web page.

- **Sheets:** each part sits on an A4-width white sheet on a grey desk.
- **Running header and footer:** title, classification, status, date and part name.
- **Cover and contents:** an optional cover with a document-control table (status, owner, approver…). A contents page with dot leaders follows.
- **Outline pane:** sticky beside the sheets on desktop, an off-canvas drawer on narrow screens. It tracks the section being read. Esc closes the drawer and returns focus to the toggle.
- **Tables:** Word-style, with a full grid and a grey header row. Wide tables get fixed column widths so they fit a portrait sheet.
- **Highlights:** highlighter marks for severity words and for chosen phrases ("not found", legal placeholders, `[NAME]`-style blanks).
- **Print:** A4 `@page`, one sheet per page, the app chrome hidden.
- **Accessibility:** skip link, labelled scroll regions, `prefers-reduced-motion`.

The Markdown files stay the source of truth. The HTML is generated output: to change it, edit the md and rebuild, never hand-edit the HTML.

## Bundled files

| File | Purpose |
|---|---|
| `scripts/build-document.cjs` | The builder. `node build-document.cjs <doc.json> [--out file.html]` |
| `scripts/package.json` | Its only dependency, `markdown-it`. Run `npm ci --prefix <skill>/scripts` once after installing the skill (`package-lock.json` pins the tested version); the script loads it from there only |
| `references/config.md` | Every `doc.json` field, with an example. Read it before writing a `doc.json` |
| `references/tokens.example.json` | A neutral design-token template. Copy and adapt it; never use it silently |
| `scripts/test/` | `npm test --prefix <skill>/scripts` runs the builder on temp folders and checks the output |
| `examples/data-retention/` | A complete fictional sample: md parts, `doc.json`, `tokens.json` and the built HTML |

## Workflow

### 1. Pin down the input

Three cases:

- **Several md files → one document.** Each file becomes a Part (A, B, C… in the order given), with a shared cover and contents page. Links between the files become in-page anchors.
- **One md file.** It becomes a single sheet. A cover is optional. A contents page appears by default only when there are six or more `##` sections.
- **Content not in Markdown yet** (notes in the chat, pasted text). Draft the md first, in a folder the user agrees on. Show it or summarise it, and build once the user is happy with the content. Content changes are cheap in md and expensive in HTML.

### 2. Get design tokens before building

The script refuses to run without a token file. This is on purpose: the page should look like *the user's* documents, not like a default theme. Look for tokens in this order:

1. A token file the user names, or a `tokens.json` from an earlier build next to the md files.
2. The project's own design system: a design doc, CSS custom properties, or a Tailwind theme. Derive a token file from it, show the mapping in a few lines, and let the user confirm.
3. If there is none, ask. Use the structured question tool if the session has one, so the user can click. Offer:
   - **Quick questions:** about five questions (primary colour, accent colour, body font, how formal the document is, whether severity labels are needed). Derive the full set from the answers.
   - **A design skill:** if the session has a design or design-system skill, suggest running it to create the tokens.
   - **The neutral template:** start from `references/tokens.example.json` and tweak.

Whichever route you take, check contrast on `paper` before building. `ink`, `ink2`, `muted`, `link`, `accentInk` and `primary` (used as heading colour) each need at least 4.5:1. `accent` is only used for a thin rule on the cover, so it may be lighter. Fix a failing colour instead of shipping it.

### 3. Ask only for what is still missing

Ask at most about four questions at once, each with a recommended default:

- **Cover with a control table?** Recommend it for multi-part, formal or to-be-approved documents. For short notes, recommend no cover.
- **Classification line** (e.g. "Internal, do not share")? Needed if the content is sensitive.
- **Part names and order.** Default: file order and each file's first `#` heading.
- **Language of the chrome.** `en` or `vi`; default to the language of the content. Leaving `lang` out of `doc.json` gives `en`.

Do not ask about things you can read from the files.

### 4. Write `doc.json` next to the md files

Follow `references/config.md`. Keep the file: rebuilding later is the same one command, and the user can tweak titles or approvers without you. Put dates the document must carry (survey date, approval date) in `control`. Use `{{generated}}` for "built on".

### 5. Build

```bash
node <skill-dir>/scripts/build-document.cjs path/to/doc.json
```

The script prints the output path, the number of parts, and whether the cover and contents are on. A token file with an unsafe value is rejected with a message saying which field.

### 6. Verify once, then stop

If a browser tool is available, check the page at about 1440px and 390px wide:

- The page has no horizontal overflow (`document.documentElement.scrollWidth === innerWidth`).
- No `.table-wrap` or `.pre-wrap` overflows unless it holds a genuinely wide table.
- Every `href="#…"` points to an existing `id`.
- On mobile the outline starts closed, opens from the outline button and closes with Esc.
- The console shows no errors.

Fix what the round finds, rebuild, confirm once more, and stop. If there is no browser, run the link and overflow checks you can do on the HTML text, and say what was not checked visually (print preview included).

### 7. Deliver

Send or open the HTML file, and tell the user how to rebuild it after editing the md.

If the content is sensitive (vulnerabilities, personal data, unreleased plans), keep it local. Do not publish or upload it anywhere. If it sits inside a git repository, mention that the HTML is not ignored by default.

## Why it looks this way

These choices keep later edits consistent.

- **The paper metaphor.** Sheets, running headers and a control table signal "this is a document under change control". That matters for policies, audits and processes that someone must approve.
- **No web furniture.** There are no cards, hero sections, icons next to headings or coloured section bands.
- **Colour is mostly ink.** Colour only appears where it carries meaning: severity, legal or "not found" flags, and links.
- **Highlighter marks, not pills.** A mark keeps the text readable in print and reads like a reviewer's pen.
- **Word-style tables.** A full grid is what readers of a printed report expect. Fixed widths on wide tables beat a horizontal scrollbar on a sheet of paper.

## Gotchas

- **Raw HTML in the md is shown as text.** `markdown-it` runs with `html: false`. This is deliberate, so an md file cannot inject script into the page. Use Markdown constructs instead.
- **Links between parts.** `other-part.md` and `other-part.md#heading` links resolve to the right part. A `#heading-slug` link resolves by matching the heading text, so GitHub-style anchors keep working.
- **Highlight phrases only match plain text.** A phrase split by formatting (half bold, for example) will not be highlighted.
- **Severity words.** Only exact `**word**` bold runs get severity marks.
- **Inputs and output.** Parts must be `.md` or `.markdown`, the token file `.json`, and the output must end in `.html` or `.htm`. An `output` from `doc.json` must stay inside the `doc.json` folder; only `--out` writes elsewhere. The script refuses anything else, so it cannot be pointed at a key file or made to overwrite one, and its error messages never quote a file's contents.
- **Local images are embedded.** `![](chart.png)` becomes part of the page (PNG, JPEG, GIF or WebP, up to 25 MB, path relative to the Markdown file), so the page still shows it after it is moved or sent. A missing or mislabelled image stops the build. SVG is not embedded: convert it to PNG. A Markdown file from someone else can name any local image path the build can read, and the page then carries that picture, so review md you did not write before building it.
- **Remote images load on open.** `![](https://…)` stays a live image, so whoever hosts it sees each view. For sensitive documents, use local images or none.
- **Fonts.** Google Fonts needs network access. Offline, the page falls back to the `fallback` stack, so keep that stack sensible.
- **Wide tables.** If a column in a wide table is too narrow, set `wideTable.widths`. Do not shrink the font further.
- **Slide hints.** A line `<!-- layout: cards -->` or `<!-- layout: steps -->` is a hint for the `md-office-docs` skill, which builds slides from the same Markdown. This builder blanks such lines (outside code blocks) instead of printing them, so leave them in place.
