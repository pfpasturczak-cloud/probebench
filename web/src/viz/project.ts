/**
 * Deterministic 2-component PCA by power iteration — the math behind the
 * behavior map (concept 07). Positions come from real per-run behavior, so this
 * must be exactly reproducible: a fixed init vector and no randomness mean the
 * same input always yields the same projection (important for tests, cached
 * exports, and not having the map jump between page loads).
 *
 * Direct port of the Python used to build the mockup. Steps: z-score the columns
 * (constant columns are dropped, never divided by zero), form the covariance
 * matrix, extract the top two eigenvectors by power iteration with deflation,
 * project each row onto them, and scale each output axis by its max abs so the
 * cloud fills [-1, 1] on both axes.
 */

const ITERS = 300
/** Fixed, descending init so power iteration starts deterministically. */
function initVector(k: number): number[] {
  const base = [1, 0.7, 0.4, 0.2]
  return Array.from({ length: k }, (_, i) => base[i] ?? 0.1 / (i + 1))
}

/** Matrix (k×k) times vector (k) → vector (k). */
function matVec(m: number[][], v: number[]): number[] {
  return m.map((row) => row.reduce((sum, a, j) => sum + a * v[j], 0))
}

/** Euclidean norm of a vector. */
function norm(v: number[]): number {
  return Math.sqrt(v.reduce((sum, a) => sum + a * a, 0))
}

/** Dominant eigenvector of symmetric `cov` via power iteration (unit length). */
function dominant(cov: number[][]): number[] {
  const k = cov.length
  let v = initVector(k)
  let n = norm(v)
  v = v.map((a) => a / n)
  for (let it = 0; it < ITERS; it++) {
    const w = matVec(cov, v)
    n = norm(w)
    if (n < 1e-12) return new Array(k).fill(0) // no variance in this subspace
    v = w.map((a) => a / n)
  }
  return v
}

export interface Point2D {
  x: number
  y: number
}

/**
 * Project each row of `rows` (equal-length numeric vectors) to a normalized 2-D
 * point. Returns one `{x, y}` per row, each coordinate in [-1, 1]. Degenerate
 * input — no rows, or no column with any variance — yields all zeros.
 */
export function project(rows: number[][]): Point2D[] {
  const nRows = rows.length
  if (nRows === 0) return []
  const nCols = rows[0].length

  // --- z-score columns, dropping any with zero variance ---
  const kept: number[][] = [] // one z-scored column vector per surviving column
  for (let c = 0; c < nCols; c++) {
    const col = rows.map((r) => r[c])
    const mean = col.reduce((s, v) => s + v, 0) / nRows
    const variance = col.reduce((s, v) => s + (v - mean) ** 2, 0) / nRows
    const sd = Math.sqrt(variance)
    if (sd < 1e-12) continue // constant column carries no information
    kept.push(col.map((v) => (v - mean) / sd))
  }
  const k = kept.length
  if (k === 0) return rows.map(() => ({ x: 0, y: 0 })) // all columns constant

  // z-scored data as row-vectors of length k
  const z = rows.map((_, i) => kept.map((column) => column[i]))

  // --- covariance matrix (k×k), divided by nRows (columns already centered) ---
  const cov = Array.from({ length: k }, (_, a) =>
    Array.from({ length: k }, (_, b) => z.reduce((sum, row) => sum + row[a] * row[b], 0) / nRows),
  )

  // --- PC1, then deflate and take PC2 ---
  const pc1 = dominant(cov)
  const l1 = matVec(cov, pc1).reduce((sum, a, i) => sum + a * pc1[i], 0) // Rayleigh quotient
  const deflated = cov.map((row, a) => row.map((val, b) => val - l1 * pc1[a] * pc1[b]))
  const pc2 = k >= 2 ? dominant(deflated) : new Array(k).fill(0)

  // --- project + scale each axis by its max abs so the cloud fills [-1, 1] ---
  const raw = z.map((row) => ({
    x: row.reduce((sum, a, i) => sum + a * pc1[i], 0),
    y: row.reduce((sum, a, i) => sum + a * pc2[i], 0),
  }))
  const maxX = Math.max(...raw.map((p) => Math.abs(p.x)), 1e-12)
  const maxY = Math.max(...raw.map((p) => Math.abs(p.y)), 1e-12)
  return raw.map((p) => ({ x: p.x / maxX, y: p.y / maxY }))
}
