export interface RunScreenProps {
  /** Threaded from App; the live run monitor lands in a later task. */
  experimentId?: string | null
}

export function RunScreen({ experimentId }: RunScreenProps) {
  return (
    <section className="panel" aria-labelledby="screen-title">
      <p className="eyebrow">Step 03 · run</p>
      <h1 className="title" id="screen-title">
        Run the probe
      </h1>
      <p className="lede">Placeholder — live run monitor lands in a later task.</p>
      {experimentId && (
        <div className="note-block">
          Experiment{' '}
          <span style={{ fontFamily: 'var(--mono)' }}>{experimentId}</span> is
          frozen and ready to run.
        </div>
      )}
    </section>
  )
}
