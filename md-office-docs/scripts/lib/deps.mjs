// Load a dependency from this skill's own scripts/node_modules and nowhere else.
// A bare `import 'docx'` would walk up parent folders and could pick up a package from the
// project being documented, which would run that project's code. Resolve first, check the path,
// then import the absolute file.
import { realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url)));
const OWN = join(SCRIPTS, 'node_modules') + sep;

// A problem with the user's input or setup: the CLI prints the message alone, without a stack.
export class UserError extends Error {}
export function fail(msg) { throw new UserError(msg); }

// Run a CLI entry point: user errors print one line and exit 1; anything else is a bug and keeps its stack.
export async function runCli(fn) {
  try { await fn(); } catch (e) {
    if (e instanceof UserError) { console.error('md-office-docs: ' + e.message); process.exit(1); }
    throw e;
  }
}

// True when this module file is the script node was started with (also through a symlinked skill folder).
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try { return metaUrl === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
}

export async function load(name) {
  let url;
  try { url = import.meta.resolve(name); } catch { url = null; }
  const file = url && url.startsWith('file:') ? fileURLToPath(url) : null;
  if (!file || !file.startsWith(OWN)) {
    fail(`${name} is not installed for this skill. Run once: npm ci --prefix "${SCRIPTS}"`);
  }
  return import(pathToFileURL(file).href);
}
