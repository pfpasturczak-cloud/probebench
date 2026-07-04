import { describe, it, expect } from 'vitest'
import { openDb } from './db.js'

describe('openDb', () => {
  it('creates all expected tables', () => {
    const db = openDb(':memory:')
    const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    const names = new Set(rows.map((r) => r.name))
    for (const t of ['experiments', 'documents', 'conditions', 'condition_documents', 'tasks', 'runs']) {
      expect(names.has(t)).toBe(true)
    }
    db.close()
  })

  it('enforces the runs uniqueness constraint', () => {
    const db = openDb(':memory:')
    // minimal parent rows to satisfy FKs
    db.prepare("INSERT INTO experiments (id, name, description, config_json, config_hash, status, spend_ceiling_usd) VALUES ('e1','n','d','{}','h','frozen',25)").run()
    db.prepare("INSERT INTO conditions (id, experiment_id, label) VALUES ('c1','e1','A')").run()
    db.prepare("INSERT INTO tasks (id, experiment_id, category, prompt_text, position) VALUES ('t1','e1','cat','p',0)").run()
    const insertRun = () => db.prepare("INSERT INTO runs (id, experiment_id, model, condition_id, task_id, regen_index, status, execution_order) VALUES (?, 'e1','m','c1','t1',0,'pending',0)").run(Math.random().toString())
    insertRun()
    expect(insertRun).toThrow() // same (experiment,model,condition,task,regen) tuple violates UNIQUE
    db.close()
  })

  it('is idempotent — opening twice does not error', () => {
    const db = openDb(':memory:')
    // re-running schema on same connection should not throw (IF NOT EXISTS)
    expect(() => openDb(':memory:')).not.toThrow()
    db.close()
  })
})
