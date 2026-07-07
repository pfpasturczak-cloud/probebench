import { defineConfig } from 'vite'
import { resolve } from 'node:path'

/**
 * Build config for the STANDALONE report runtime — a single self-contained IIFE
 * bundle the server inlines into each findings-export HTML file. It exposes
 * `renderReport` as the global `ProbeBenchReport`; the export's inline <script>
 * calls `ProbeBenchReport.renderReport(host, data, composition)` on load.
 *
 * Output lands in `../server/assets/report-runtime.js` so the server can read it
 * at request time. No React, no external requests — the whole point is a file
 * that runs from `file://`.
 *
 * Run with `npm run build:report`.
 */
export default defineConfig({
  build: {
    // Do not wipe the app build; write only our single asset.
    outDir: resolve(__dirname, '../server/assets'),
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/viz/report-entry.ts'),
      name: 'ProbeBenchReport',
      formats: ['iife'],
      fileName: () => 'report-runtime.js',
    },
    minify: true,
  },
})
