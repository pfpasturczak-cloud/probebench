import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Assemble the single self-contained findings-export HTML for one study.
 *
 * The document inlines everything — the report runtime bundle, the ReportData
 * source (the raw grouped export payload + scores), and the composition — then
 * calls `ProbeBenchReport.renderReportFromExport` on load. No external requests,
 * so it runs from `file://`; this file IS the shareable portfolio artifact.
 *
 * The runtime injects its own styles (light editorial / dark poster), so no CSS
 * is templated here — the skin lives in the composition.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
/** The prebuilt runtime bundle (see web/vite.report.config.ts + `build:report`). */
const RUNTIME_PATH = join(HERE, 'assets', 'report-runtime.js')

/** Escape a JSON string for safe embedding inside a <script> element. */
function embed(value: unknown): string {
  // Escaping "<" is enough to prevent a "</script>" (or "<!--") break-out.
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

/** HTML-escape text destined for element content (the <title>). */
function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
}

export interface ReportHtmlInput {
  name: string
  /** The raw grouped export payload the runtime normalizes in-browser. */
  exportPayload: unknown
  scores: unknown
  composition: { charts: string[]; skin: 'light' | 'dark' }
}

/**
 * Read the runtime bundle from disk. Throws a clear error if the bundle is
 * missing so a forgotten `npm run build:report` surfaces as an obvious message
 * rather than a broken export.
 */
export function readReportRuntime(): string {
  if (!existsSync(RUNTIME_PATH)) {
    throw new Error(
      `report runtime bundle not found at ${RUNTIME_PATH} — run "npm run build:report" in web/`,
    )
  }
  return readFileSync(RUNTIME_PATH, 'utf8')
}

/** Build the complete self-contained HTML document string. */
export function renderReportHtml(input: ReportHtmlInput, runtimeJs: string): string {
  const title = `${input.name} — ProbeBench findings`
  const bg = input.composition.skin === 'dark' ? '#0e0e12' : '#ffffff'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  html, body { margin: 0; background: ${bg}; }
  body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  #pb-report-root { max-width: 1020px; margin: 0 auto; padding: 40px 20px 80px; }
</style>
</head>
<body>
<div id="pb-report-root"></div>
<script>${runtimeJs}</script>
<script>
(function () {
  var EXPORT = ${embed(input.exportPayload)};
  var SCORES = ${embed(input.scores)};
  var COMPOSITION = ${embed(input.composition)};
  var root = document.getElementById('pb-report-root');
  ProbeBenchReport.renderReportFromExport(root, EXPORT, SCORES, COMPOSITION);
})();
</script>
</body>
</html>`
}
