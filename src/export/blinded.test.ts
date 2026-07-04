import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { buildBlindedPack, writeBlindedPack } from './blinded.js'
import { seedExperiment, markAllOk, markRunOk } from './testHelpers.js'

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
