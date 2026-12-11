# `doc.json`, token file and slide hints

The format is the same one the `md-document-html` skill uses, so one folder of Markdown + `doc.json` + `tokens.json` can build an HTML page there and DOCX / PDF / PPTX here. Fields that only this skill reads live under `office` (in `doc.json`) and `brand` (in the token file). Each skill ignores the other's extra fields.

Relative paths in `doc.json` (parts, tokens) resolve from its own folder. Image paths in the Markdown resolve from the Markdown file's folder.

## Example

```json
{
  "lang": "en",
  "title": "Data Retention Policy",
  "subtitle": "What we keep, for how long, and who deletes it.",
  "org": "Example Co.",
  "runningHead": "Example Co. · Data Retention",
  "status": "Draft",
  "classification": {
    "short": "Internal, do not share",
    "note": "**Internal only.** Names systems that still keep data too long."
  },
  "control": [
    ["Status", "Draft, not approved"],
    ["Built on", "{{generated}}"],
    ["Owner", "[NAME]"]
  ],
  "tokens": "tokens.json",
  "parts": [
    { "file": "01-scope.md", "ref": "A", "name": "Scope" },
    { "file": "02-schedule.md", "ref": "B", "name": "Retention schedule" }
  ],
  "highlights": [
    { "text": "NOT FOUND", "style": "danger" },
    { "regex": "\\[(NAME|DATE)\\]", "style": "placeholder" }
  ],
  "severity": { "high": ["High"], "mid": ["Medium"], "low": ["Low"] },
  "office": { "formats": ["docx", "pdf", "pptx"], "outDir": "dist", "name": "data-retention" }
}
```

## Fields

| Field | Required | Meaning here |
|---|---|---|
| `parts` | yes | Ordered list of `{ file, ref?, name? }`. `file` must end in `.md` or `.markdown`. With more than one part, `ref` defaults to A, B, C… The part title is the file's first `#` heading; without one, `name`, then the file name. |
| `tokens` | yes | Path to a `.json` token file, or the token object inline. See below. |
| `lang` | no | `en` or `vi` (default `en`). Sets labels such as Contents, Part, Page … of. |
| `title` | no | Document title: cover, title slide, file properties. Without it there is no cover page. |
| `subtitle` | no | Under the title on the cover and the title slide. Inline Markdown allowed. |
| `org` | no | Organisation line on the cover; document author in the file properties. |
| `runningHead` | no | Left side of the page header (DOCX, PDF) and the slide footer. Defaults to `org · title`. |
| `status` | no | Shown in the footer as «status · build date». |
| `classification.short` | no | Right side of the page header, e.g. "Internal, do not share". |
| `classification.note` | no | Boxed note on the cover. Inline Markdown allowed. |
| `control` | no | `[label, value]` rows for the cover's control table. Values allow inline Markdown and `{{generated}}` (build date). |
| `cover` | no | `false` turns the cover page off (DOCX, PDF). The PPTX always starts with a title slide. |
| `toc` | no | Force the contents page on or off. Default: on with more than one part. |
| `highlights` | no | `{ text \| regex, style }`, style `danger`, `legal` or `placeholder`. Matches text, also inside bold or italic runs, never inside code. |
| `severity` | no | Words that get a severity colour when written as `**word**` exactly. Keys `high`, `mid`, `low`. |
| `output` | no | The HTML file name in `md-document-html`. Here it only gives the default file name (`policy.html` → `policy.docx`). |
| `office.formats` | no | Any of `docx`, `pdf`, `pptx` (default: all three). `--formats` on the command line overrides it. |
| `office.outDir` | no | Output folder, default `dist`. It must stay inside the `doc.json` folder; `--out-dir` on the command line may point anywhere. |
| `office.name` | no | File name without extension. Letters, digits, `.`, `_`, `-` only; no leading dot. |

`htmlTitle` sets the PDF's internal title, and the PPTX title when `title` is empty. Ignored here: `wideTable`, `noindex`, `extra`, `outlineDepth`.

## Token file

The same 21 colours as `md-document-html` are required. Word and PowerPoint need plain hex colours, so each value must be `#rgb`, `#rrggbb`, `#rrggbbaa` (alpha is dropped) or `rgb()` / `rgba()`. Named colours, `hsl()`, `oklch()` and the like stop the build with a message naming the key; convert them to hex first.

All 21 keys are checked even though the office formats use most, not all, of them: `paper` is the page and slide background, `desk` (the grey around the HTML sheets) is not used here. The contrast rules from `md-document-html` apply unchanged: text colours need at least 4.5:1 on `paper`.

`font`:

- `family`: the font Word, PowerPoint and the PDF ask for. It must be installed on the machine that opens the file (DOCX, PPTX) or builds it (PDF), or the app substitutes another font.
- `googleFonts`: used by the PDF build only; Chrome fetches the font from Google while rendering. Leave it out to build fully offline.
- `fallback`: if `family` is empty, the first real font name in this stack is used (generic names such as `system-ui` are skipped); else Arial.
- `mono`: first real font name for code; else Consolas.

`brand` (optional, this skill only):

- `logo`: path to a `.png` or `.jpg`, relative to the token file. Shown on the cover page (DOCX, PDF) and the title slide. The file's signature is checked, not just its extension.

## Slide layout hints

PPTX slides are planned from the Markdown:

- Each part (`#`) gets a divider slide when there is more than one part.
- Each `##` section becomes one slide, or several marked "(continued)" when its text, list or table does not fit. Nothing is dropped, and the speaker notes carry the slide's full text.
- A table or an image gets a slide of its own; a short paragraph before it becomes the slide's lead line, and short text after an image sits beside it. An image inside a list item or a quote gets its own slide right after that list or quote.
- `###` and `####` inside a section become bold lines.

A hint on its own line, anywhere under a `##` heading, asks for a different layout for that section:

```markdown
## Principles

<!-- layout: cards -->

- **Keep less.** Collect only what a task needs.
- **Delete on time.** Every store has an owner and a deletion date.
- **Write it down.** Each exception has a ticket.
```

| Hint | Result |
|---|---|
| `cards` | A grid of up to 6 cards per slide. Each card is one list item, or one `###` subsection: whichever comes first in the section decides. A leading bold phrase in a list item becomes the card title. |
| `steps` | Numbered steps in a row, up to 5 per slide, from an ordered or bullet list or from `###` subsections. |

Text before the list becomes the slide's lead line when it is short (≤ 240 characters); otherwise it gets its own slide first. Short text after the list goes under the grid; longer text, and any `###` after the list, goes on a continuation slide. A card holds text only: when a `###` card would need an image or a table, the section keeps the default layout and the build prints a warning.

A hint needs at least two items. Without them the build warns and uses the default layout. A hint before the first `##`, or an unknown hint, is ignored with a warning. Hints inside fenced code are left as code.

`md-document-html` removes these lines from its HTML page, and DOCX and PDF ignore them, so the same Markdown works everywhere.
