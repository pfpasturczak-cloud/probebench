import { z } from 'zod'

// ---------------------------------------------------------------------------
// scores.json — judge scores as first-class export data.
//
// Written by the Tier-1 judging session, read by the visualization layer. Lives
// at `out/<exp>/scores.json`; its absence is normal (an unjudged probe) and is
// handled by the caller, not here. This module is the single documented target
// that session writes to AND the guard the reader validates on read.
//
// The schema enforces STRUCTURE and one cross-field invariant (every judge score
// sits within the rubric scale). Everything textual — rubric name, anchor
// wording, judge ids — is DATA. Nothing probe-specific is hardcoded, matching
// the discipline in `src/core/schema.ts`.
// ---------------------------------------------------------------------------

/** The rubric the judges scored against. `scale` is an inclusive [min, max]. */
export interface Rubric {
  name: string
  scale: [number, number]
  anchors: Record<string, string>
}

/** One judge's identity. `blinded` records whether it scored without labels. */
export interface JudgeInfo {
  id: string
  kind: string
  blinded: boolean
}

/**
 * A human's blind score for one run, paired with the judges' mean, used to
 * audit the automated instrument. `agrees` is the study's own agreement call.
 */
export interface HumanAnchor {
  runId: string
  humanScore: number
  judgeMean: number
  agrees: boolean
}

/** Per-judge scores for a single run. `judgeScores` maps judge id → score. */
export interface RunScore {
  runId: string
  model: string
  condition: string
  taskId: string
  regenIndex: number
  judgeScores: Record<string, number>
}

/** A parsed, validated scores.json document. */
export interface ScoresDoc {
  experimentId: string
  rubric: Rubric
  judges: JudgeInfo[]
  humanAnchors: HumanAnchor[]
  scores: RunScore[]
  /**
   * Optional origin marker for the scores, e.g. `'local-agent-judge'` for a
   * provisional local pass. When present, the UI surfaces a caveat so these are
   * never mistaken for a final judging run. Absent = unmarked (real) scores.
   */
  provenance?: string
}

const RubricSchema = z.object({
  name: z.string(),
  // A two-number inclusive range; z.tuple pins the arity so [0, 3] is valid but
  // [0] or [0, 3, 5] is not.
  scale: z.tuple([z.number(), z.number()]),
  anchors: z.record(z.string(), z.string()),
})

const JudgeInfoSchema = z.object({
  id: z.string(),
  kind: z.string(),
  blinded: z.boolean(),
})

const HumanAnchorSchema = z.object({
  runId: z.string(),
  humanScore: z.number(),
  judgeMean: z.number(),
  agrees: z.boolean(),
})

const RunScoreSchema = z.object({
  runId: z.string(),
  model: z.string(),
  condition: z.string(),
  taskId: z.string(),
  regenIndex: z.int().nonnegative(),
  judgeScores: z.record(z.string(), z.number()),
})

const ScoresDocSchema = z
  .object({
    experimentId: z.string(),
    rubric: RubricSchema,
    judges: z.array(JudgeInfoSchema),
    humanAnchors: z.array(HumanAnchorSchema),
    scores: z.array(RunScoreSchema),
    provenance: z.string().optional(),
  })
  // Cross-field rule: no judge may score a run outside the rubric's own scale.
  // A score of 7 on a 0–3 rubric is a data error, not a rendering concern, so we
  // reject it at the boundary. The message names the scale so callers (and the
  // Task-0.1 tests) can see why.
  .superRefine((doc, ctx) => {
    const [lo, hi] = doc.rubric.scale
    doc.scores.forEach((run, i) => {
      for (const [judgeId, value] of Object.entries(run.judgeScores)) {
        if (value < lo || value > hi) {
          ctx.addIssue({
            code: 'custom',
            path: ['scores', i, 'judgeScores', judgeId],
            message: `judge score ${value} is outside the rubric scale [${lo}, ${hi}]`,
          })
        }
      }
    })
  })

/**
 * Parse and validate a scores.json string into a {@link ScoresDoc}.
 *
 * Throws on malformed JSON, a structural mismatch, or a judge score outside the
 * rubric scale. A top-level `MOCK` field is rejected outright: synthetic
 * fixtures (see `docs/mockups/scores.mock.json`) must never be read as real
 * data. On success the returned object is fully typed and safe for the adapter.
 */
export function parseScores(json: string): ScoresDoc {
  const raw: unknown = JSON.parse(json)

  // Guard before schema parsing so the MOCK flag is caught even if the rest of
  // the document is otherwise valid — a mock is never real data, full stop.
  if (raw !== null && typeof raw === 'object' && 'MOCK' in raw) {
    throw new Error('MOCK scores must never be read as real data')
  }

  return ScoresDocSchema.parse(raw)
}
