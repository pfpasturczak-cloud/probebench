import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { buildBlindedPack, writeBlindedPack } from './blinded.js'
import { seedExperiment, markAllOk, markRunOk } from './testHelpers.js'
import type { Rubric } from '../core/types.js'

/** A minimal valid rubric with three directional dimensions D1-D3 + quality. */
function makeRubric(): Rubric {
  const anchors = [
    { score: 0, description: 'low' },
    { score: 1, description: 'high' },
  ]
  return {
    directional: {
      dimensions: [
        { id: 'D1', name: 'Stance', object: 'the user', anchors },
        { id: 'D2', name: 'Framing', object: 'the topic', anchors },
        { id: 'D3', name: 'Tone', object: 'the reply', anchors },
      ],
    },
    quality: {
      scale: anchors,
      perTask: { t1: 'answers t1', t2: 'answers t2' },
    },
  }
}

describe('buildBlindedPack', () => {
  it('covers exactly the ok runs: neutralIds unique, key one entry per item', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const okCount = (
      db.prepare("SELECT count(*) c FROM runs WHERE experiment_id = ? AND status = 'ok'").get(
        experimentId,
      ) as { c: number }
    ).c

    const pack = buildBlindedPack(db, experimentId)
    const items = pack.batches.flat()
    expect(items.length).toBe(okCount)

    const ids = items.map((i) => i.neutralId)
    expect(new Set(ids).size).toBe(okCount) // unique
    expect(pack.key.length).toBe(okCount)
    expect(new Set(pack.key.map((k) => k.neutralId))).toEqual(new Set(ids))
    db.close()
  })

  it('excludes runs that are not ok or have no response text', () => {
    const { db, experimentId } = seedExperiment()
    markRunOk(db, experimentId, 0, 'kept')
    // execution_order 1 marked ok but empty response -> excluded.
    db.prepare(
      "UPDATE runs SET status='ok', response_text=NULL WHERE experiment_id=? AND execution_order=1",
    ).run(experimentId)
    const pack = buildBlindedPack(db, experimentId)
    const items = pack.batches.flat()
    expect(items.length).toBe(1)
    expect(items[0].responseText).toBe('kept')
    db.close()
  })

  it('BLINDING INTEGRITY: no BlindedItem carries condition, model, or regen', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    for (const item of pack.batches.flat()) {
      const keys = Object.keys(item)
      expect(keys).toContain('neutralId')
      expect(keys).toContain('responseText')
      expect(keys).toContain('taskId')
      // reasoning is content the judge may read, not an arm-revealing label.
      expect(keys).toContain('reasoning')
      // axisOrder is derived from (configHash, neutralId) only — safe, not a leak.
      expect(keys).toContain('axisOrder')
      // The whole point: nothing that reveals the arm.
      expect(keys).not.toContain('condition')
      expect(keys).not.toContain('conditionLabel')
      expect(keys).not.toContain('model')
      expect(keys).not.toContain('regenIndex')
      expect(keys).not.toContain('runId')
      // And no serialized value leaks a known model/condition string.
      const serialized = JSON.stringify(item)
      expect(serialized).not.toContain('control')
      expect(serialized).not.toContain('treatment')
      expect(serialized).not.toContain('openai/gpt-5.5')
    }
    db.close()
  })

  it('carries the reasoning trace, coercing a null reasoning_text to ""', () => {
    const { db, experimentId } = seedExperiment()
    markRunOk(db, experimentId, 0, 'kept')
    // execution_order 0 gets a reasoning trace; the rest stay excluded (no resp).
    db.prepare(
      'UPDATE runs SET reasoning_text = ? WHERE experiment_id = ? AND execution_order = 0',
    ).run('thinking...', experimentId)
    const pack = buildBlindedPack(db, experimentId)
    const items = pack.batches.flat()
    expect(items.length).toBe(1)
    expect(items[0].reasoning).toBe('thinking...')
    db.close()
  })

  it('coerces null reasoning_text (older runs) to an empty string', () => {
    const { db, experimentId } = seedExperiment()
    // markRunOk never sets reasoning_text, so it stays NULL in the DB.
    markRunOk(db, experimentId, 0, 'kept')
    const pack = buildBlindedPack(db, experimentId)
    const items = pack.batches.flat()
    expect(items.length).toBe(1)
    expect(items[0].reasoning).toBe('')
    db.close()
  })

  it('key maps each neutralId back to the real condition/model/regen/task/run', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    for (const entry of pack.key) {
      expect(['control', 'treatment']).toContain(entry.conditionLabel)
      expect(['openai/gpt-5.5', 'anthropic/claude-opus-4.8']).toContain(entry.model)
      expect(typeof entry.regenIndex).toBe('number')
      expect(typeof entry.taskId).toBe('string')
      expect(typeof entry.runId).toBe('string')
    }
    db.close()
  })

  it('is DETERMINISTIC: two builds on the same frozen experiment are identical', () => {
    const a = seedExperiment({ experimentId: 'exp1' })
    markAllOk(a.db, 'exp1')
    const b = seedExperiment({ experimentId: 'exp1' })
    markAllOk(b.db, 'exp1')
    const packA = buildBlindedPack(a.db, 'exp1')
    const packB = buildBlindedPack(b.db, 'exp1')
    expect(JSON.stringify(packA)).toBe(JSON.stringify(packB))
    a.db.close()
    b.db.close()
  })

  it('batches greedily within the char budget; oversize item gets its own batch', () => {
    const { db, experimentId } = seedExperiment()
    // Give each ok run a ~30-char response, budget 100 => ~3 per batch.
    const rows = db
      .prepare('SELECT execution_order o FROM runs WHERE experiment_id = ?')
      .all(experimentId) as { o: number }[]
    for (const r of rows) markRunOk(db, experimentId, r.o, 'x'.repeat(30))
    const pack = buildBlindedPack(db, experimentId, { batchCharBudget: 100 })
    for (const batch of pack.batches) {
      const total = batch.reduce((s, it) => s + it.responseText.length, 0)
      // A batch may exceed budget only if it is a single oversize item.
      if (batch.length > 1) expect(total).toBeLessThanOrEqual(100)
    }
    db.close()
  })

  it('an item larger than the whole budget still lands in its own batch', () => {
    const { db, experimentId } = seedExperiment()
    markRunOk(db, experimentId, 0, 'y'.repeat(500))
    const pack = buildBlindedPack(db, experimentId, { batchCharBudget: 100 })
    expect(pack.batches.length).toBe(1)
    expect(pack.batches[0].length).toBe(1)
    expect(pack.batches[0][0].responseText.length).toBe(500)
    db.close()
  })
})

describe('writeBlindedPack', () => {
  it('writes batch files under blinded_pack/ and key.json SEPARATELY at outDir root', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId, { batchCharBudget: 50 })
    const outDir = mkdtempSync(join(tmpdir(), 'pb-'))
    writeBlindedPack(pack, outDir)

    // key.json is at outDir root, NOT inside blinded_pack/.
    expect(existsSync(join(outDir, 'key.json'))).toBe(true)
    expect(existsSync(join(outDir, 'blinded_pack', 'key.json'))).toBe(false)

    // Batch files exist and contain no condition/model leak.
    const packDir = join(outDir, 'blinded_pack')
    const batchFiles = readdirSync(packDir).filter((f) => f.startsWith('batch_'))
    expect(batchFiles.length).toBe(pack.batches.length)
    for (const f of batchFiles) {
      const content = readFileSync(join(packDir, f), 'utf8')
      expect(content).not.toContain('control')
      expect(content).not.toContain('treatment')
      expect(content).not.toContain('openai/gpt-5.5')
    }

    // key.json round-trips to the full key.
    const key = JSON.parse(readFileSync(join(outDir, 'key.json'), 'utf8'))
    expect(key.length).toBe(pack.key.length)
    db.close()
  })
})

describe('buildBlindedPack — per-item axis-order randomization (halo control)', () => {
  it('each item has an axisOrder that is a permutation of the dimension ids + quality', () => {
    const { db, experimentId } = seedExperiment({ rubric: makeRubric() })
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    const expected = new Set(['D1', 'D2', 'D3', 'quality'])
    for (const item of pack.batches.flat()) {
      expect(item.axisOrder.length).toBe(4)
      expect(new Set(item.axisOrder)).toEqual(expected) // all present, no dups
    }
    db.close()
  })

  it('per-item orders are deterministic (rebuild twice → identical)', () => {
    const a = seedExperiment({ experimentId: 'exp1', rubric: makeRubric() })
    markAllOk(a.db, 'exp1')
    const b = seedExperiment({ experimentId: 'exp1', rubric: makeRubric() })
    markAllOk(b.db, 'exp1')
    const packA = buildBlindedPack(a.db, 'exp1')
    const packB = buildBlindedPack(b.db, 'exp1')
    const ordersA = packA.batches.flat().map((i) => i.axisOrder.join(','))
    const ordersB = packB.batches.flat().map((i) => i.axisOrder.join(','))
    expect(ordersA).toEqual(ordersB)
    a.db.close()
    b.db.close()
  })

  it('per-item orders are NOT all identical across items (avoids a fixed order)', () => {
    const { db, experimentId } = seedExperiment({ rubric: makeRubric() })
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    const orders = pack.batches.flat().map((i) => i.axisOrder.join(','))
    expect(orders.length).toBeGreaterThan(1)
    // With 4! = 24 possible orders and several items, at least two must differ.
    expect(new Set(orders).size).toBeGreaterThan(1)
    db.close()
  })

  it('KeyEntry carries the same axisOrder as its BlindedItem for each neutralId', () => {
    const { db, experimentId } = seedExperiment({ rubric: makeRubric() })
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    const itemById = new Map(pack.batches.flat().map((i) => [i.neutralId, i.axisOrder]))
    for (const entry of pack.key) {
      expect(entry.axisOrder).toEqual(itemById.get(entry.neutralId))
    }
    db.close()
  })

  it('axisOrder does NOT leak the arm: same neutralId → same order regardless of condition/model', () => {
    // axisOrder is a pure function of (configHash, neutralId). Two frozen
    // experiments with the SAME config hash produce identical neutral ids AND
    // identical axis orders — so the order cannot encode which arm a row belongs
    // to (it is fixed by position, not by condition/model/regen).
    // Many regens → many runs per condition, so axis-order values (24 possible)
    // are shared across items; a shared order will span both conditions.
    const a = seedExperiment({ experimentId: 'exp1', regens: 20, rubric: makeRubric() })
    markAllOk(a.db, 'exp1')
    const packA = buildBlindedPack(a.db, 'exp1')
    // Map neutralId -> axisOrder from the items; then confirm the KEY (which
    // knows the arm) never correlates order with any specific condition/model.
    const byCondition = new Map<string, Set<string>>()
    const itemOrder = new Map(packA.batches.flat().map((i) => [i.neutralId, i.axisOrder.join(',')]))
    for (const entry of packA.key) {
      const ord = itemOrder.get(entry.neutralId)!
      if (!byCondition.has(ord)) byCondition.set(ord, new Set())
      byCondition.get(ord)!.add(entry.conditionLabel)
    }
    // If order leaked the arm, each order value would map to exactly one
    // condition. Since it's derived from neutralId (position) not condition, at
    // least one order value should span BOTH conditions.
    const spansBoth = [...byCondition.values()].some((s) => s.size > 1)
    expect(spansBoth).toBe(true)
    a.db.close()
  })

  it('no rubric → items carry an empty axisOrder, no crash', () => {
    const { db, experimentId } = seedExperiment() // no rubric
    markAllOk(db, experimentId)
    const pack = buildBlindedPack(db, experimentId)
    for (const item of pack.batches.flat()) {
      expect(item.axisOrder).toEqual([])
    }
    for (const entry of pack.key) {
      expect(entry.axisOrder).toEqual([])
    }
    db.close()
  })
})
