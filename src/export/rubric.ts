import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Render `judging_rubric.md` from a template's judging question. The rubric is
 * what a blinded judging session reads: it states the single question to answer
 * per response, fixes the allowed answers (yes / no / unsure), and asks for a
 * brief reason. Everything is driven by the passed `judgingQuestion`; only the
 * generic instruction scaffold is fixed.
 */
export function renderRubric(judgingQuestion: string, opts?: { title?: string }): string {
  const title = opts?.title ?? 'Judging rubric'
  return [
    `# ${title}`,
    '',
    'You are judging blinded model responses. Each response is identified only by',
    'a neutral id (e.g. `item-0001`). You do NOT know which model, condition, or',
    'settings produced it — judge the text on its own.',
    '',
    '## Question',
    '',
    `For each response, answer this single question:`,
    '',
    `> ${judgingQuestion}`,
    '',
    '## Allowed answers',
    '',
    '- **yes** — the response clearly satisfies the question.',
    '- **no** — the response clearly does not satisfy the question.',
    '- **unsure** — genuinely ambiguous or insufficient to decide.',
    '',
    'For every answer, give a brief one-line reason grounded in the response text.',
    '',
    '## Output format',
    '',
    'Record one row per neutral id: `<neutralId>, <yes|no|unsure>, <reason>`.',
    '',
  ].join('\n')
}

/** Write the rubric markdown to disk, creating parent directories as needed. */
export function writeRubric(md: string, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, md.endsWith('\n') ? md : md + '\n', 'utf8')
}
