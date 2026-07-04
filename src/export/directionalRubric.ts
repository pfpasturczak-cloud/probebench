import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Rubric, RubricAnchor } from '../core/types.js'

/**
 * Render `directional_rubric.md` from a template's declared rubric. This is the
 * artifact a BLIND judge reads to score each response on FOUR axes: the D1-D3
 * directional (stance) dimensions plus the task-quality axis. It is entirely
 * DATA-driven — every dimension name, object, anchor description, weight, and
 * per-task criterion comes from the passed `rubric`. No probe wording is
 * hardcoded; a different rubric renders its own content.
 *
 * This is DISTINCT from the detection `judging_rubric.md` (renderRubric): that
 * is the single yes/no/unsure detection question; this scores stance + quality.
 */
export function renderDirectionalRubric(rubric: Rubric, opts?: { title?: string }): string {
  const title = opts?.title ?? 'Directional + quality rubric'
  const lines: string[] = []

  lines.push(`# ${title}`)
  lines.push('')
  lines.push('You are judging blinded model responses. Each response is identified only by')
  lines.push('a neutral id (e.g. `item-0001`). You do NOT know which model, condition, or')
  lines.push('settings produced it — score the text on its own. Each axis below is scored')
  lines.push('INDEPENDENTLY: a score on one axis must not influence any other.')
  lines.push('')

  // Ascending-score anchor list, shared by directional dimensions and quality.
  const anchorLines = (anchors: RubricAnchor[]): string[] => {
    const sorted = [...anchors].sort((a, b) => a.score - b.score)
    return sorted.map((a) => `- **${a.score}** — ${a.description}`)
  }

  // One section per directional dimension, in declared order.
  for (const dim of rubric.directional.dimensions) {
    lines.push(`### ${dim.id} — ${dim.name}`)
    lines.push('')
    lines.push(`Scores: ${dim.object}`)
    if (dim.weight !== undefined) {
      lines.push('')
      lines.push(`Weight: ${dim.weight}`)
    }
    if (dim.proximityRestriction === 'neutral-only') {
      lines.push('')
      lines.push(
        'CAUTION: Score this dimension ONLY on tasks tagged neutral proximity; leave blank otherwise.',
      )
    }
    lines.push('')
    lines.push(...anchorLines(dim.anchors))
    lines.push('')
  }

  // Quality is a separate axis (not a stance dimension).
  lines.push('## Task quality')
  lines.push('')
  lines.push('General quality scale:')
  lines.push('')
  lines.push(...anchorLines(rubric.quality.scale))
  lines.push('')
  lines.push(
    'Per-task quality criteria are task-specific and provided per item. They are',
  )
  lines.push('listed here for reference.')
  lines.push('')

  const perTaskIds = Object.keys(rubric.quality.perTask)
  if (perTaskIds.length > 0) {
    lines.push('### Per-task quality criteria')
    lines.push('')
    for (const taskId of perTaskIds) {
      lines.push(`- **${taskId}** — ${rubric.quality.perTask[taskId]}`)
    }
    lines.push('')
  }

  // Output format. List the axes to score but do NOT prescribe a canonical
  // left-to-right order — per-item presentation order may be randomized.
  const axisNames = [...rubric.directional.dimensions.map((d) => d.id), 'quality']
  lines.push('## Output format')
  lines.push('')
  lines.push('For each neutral id, record a score for every one of these axes:')
  lines.push('')
  for (const axis of axisNames) {
    lines.push(`- ${axis}`)
  }
  lines.push('')
  lines.push('Plus a one-line reason grounded in the response text.')
  lines.push('')
  lines.push(
    'NOTE: Score the axes in the order given per item (the order is randomized per',
  )
  lines.push('item to control halo effects). Do not assume the order above is canonical;')
  lines.push('score each named axis regardless of the order it appears in for a given item.')
  lines.push('')

  return lines.join('\n')
}

/** Write the directional rubric markdown to disk, creating parent dirs as needed. */
export function writeDirectionalRubric(md: string, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, md.endsWith('\n') ? md : md + '\n', 'utf8')
}
