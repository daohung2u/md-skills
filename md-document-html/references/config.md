# `doc.json` and token files

`doc.json` sits next to the Markdown files. Relative paths in it (parts, tokens, output) resolve from its own folder. Image paths in the Markdown resolve from the Markdown file's folder; local images are embedded in the page.

## Example

This is a four-part data-retention policy with a cover:

```json
{
  "lang": "en",
  "title": "Data Retention Policy",
  "subtitle": "What we keep, for how long, and who deletes it.",
  "htmlTitle": "Data Retention Policy · internal draft",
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
    ["Owner", "[NAME]"],
    ["Approver", "[NAME]"],
    ["Source", "`policy/*.md`. Edit the source, then rebuild."]
  ],
  "tokens": "tokens.json",
  "parts": [
    { "file": "01-scope.md", "ref": "A", "name": "Scope" },
    { "file": "02-schedule.md", "ref": "B", "name": "Retention schedule" },
    { "file": "03-procedures.md", "ref": "C", "name": "Procedures", "extra": "with appendix", "outlineDepth": 3 },
    { "file": "04-open-questions.md", "ref": "D", "name": "Open questions" }
  ],
  "highlights": [
    { "text": "NOT FOUND", "style": "danger" },
    { "text": "[LEGAL REVIEW NEEDED]", "style": "legal" },
    { "regex": "\\[(NAME|PHONE|EMAIL|DATE)\\]", "style": "placeholder" }
  ],
  "severity": { "high": ["High", "Critical"], "mid": ["Medium"], "low": ["Low"] },
  "wideTable": { "minCols": 6, "widths": ["2.6rem", "23%", "18%", "4.9rem", null, "4.4rem"] },
  "output": "policy.html"
}
```

A single short note needs much less:

```json
{ "lang": "en", "title": "Retention rules", "cover": false, "tokens": "tokens.json",
  "parts": [{ "file": "retention.md" }], "output": "retention.html" }
```

## Fields

| Field | Required | Meaning |
|---|---|---|
| `parts` | yes | Ordered list of `{ file, ref?, name?, extra?, outlineDepth? }`. `file` must end in `.md` or `.markdown`. With more than one part, `ref` defaults to A, B, C… and labels read «Part A · name». `name` defaults to the file's first `#` heading. `extra` is a muted note in the contents page. `outlineDepth: 3` also lists `###` headings for that part in the outline (default 2). |
| `tokens` | yes | Path to a `.json` token file (see below), or the token object inline. |
| `lang` | no | `en` or `vi` (default `en`). Any other value stops the build. It sets the chrome labels (Outline, Contents, Part, Print…) and `<html lang>`. |
| `title` | no | Document title. It drives the cover, the app bar and the default running head. Without it there is no cover. |
| `subtitle` | no | One or two sentences on the cover. Inline Markdown is allowed. |
| `htmlTitle` | no | Browser tab title. Defaults to `title`. |
| `org` | no | Organisation line at the top of the cover. |
| `runningHead` | no | Left side of each sheet's header. Defaults to `org · title`. |
| `status` | no | For example "Draft". Shown in the footer as «status · build date» and in the app bar. |
| `classification.short` | no | Right side of each sheet's header, e.g. "Internal, do not share". |
| `classification.note` | no | Boxed note on the cover, in danger colour. Inline Markdown is allowed. |
| `control` | no | Rows of `[label, value]` for the cover's control table. Values allow inline Markdown and `{{generated}}` (build date). |
| `cover` | no | `false` turns the cover off. Default: on when `title` is set. |
| `toc` | no | Force the contents page on or off. Default: on with several parts, or with six or more `##` sections. |
| `highlights` | no | `{ text \| regex, style }`, where style is `danger`, `legal` or `placeholder`. It matches plain text only, never inside tags or attributes. `text` is literal; `regex` is a JavaScript regex source. |
| `severity` | no | Words that get a severity highlighter when written as `**word**` exactly. Keys: `high`, `mid`, `low`. |
| `wideTable` | no | Tables with at least `minCols` columns (default 6) get a fixed layout. `widths[i]` sets column *i*'s width (`rem`, `em`, `px`, `%`, `ch`, `mm`); `null` leaves it free. |
| `noindex` | no | `false` drops `<meta name="robots" content="noindex">`, which is included by default. |
| `output` | no | Output file name (default `document.html`); it must end in `.html` or `.htm` and stay inside the `doc.json` folder (a subfolder is fine). `--out` on the command line overrides it and may point anywhere. |

## Token file

All 21 colours are required. The script stops and lists any that are missing, and rejects values that are not plain CSS colours or that contain characters which could break out of the stylesheet.

| Key | Used for |
|---|---|
| `desk` | Background around the sheets |
| `paper` | Sheet, app bar and drawer background |
| `ink` | Body text |
| `ink2` | Secondary text, outline links (≥ 4.5:1 on paper) |
| `muted` | Running head and footer, captions (≥ 4.5:1 on paper) |
| `rule` | Thin rules and borders |
| `grid` | Table grid lines, dot leaders |
| `headFill` | Table header row, hover and active states |
| `primary` | Headings, focus ring, the h1 rule (≥ 4.5:1 on paper) |
| `accent` | Short rule under the cover title (decorative) |
| `accentInk` | Part letters in the outline (≥ 4.5:1 on paper) |
| `link` | Links (≥ 4.5:1 on paper) |
| `danger` | "Not found" marks, classification box |
| `legal` | Legal-placeholder marks |
| `noteBg`, `noteLine` | Blockquote box |
| `codeBg` | Inline code and code blocks |
| `hlHigh`, `hlMid`, `hlLow`, `hlLegal` | Highlighter colours behind severity labels and marks (light, behind ink text) |

The `font` block is optional:

- `family`: the body font name.
- `googleFonts`: the `family=` value for Google Fonts, e.g. `Inter:wght@400;500;600;700`. Leave it empty for a local or system font.
- `fallback`: the fallback stack.
- `mono`: the code font stack.
