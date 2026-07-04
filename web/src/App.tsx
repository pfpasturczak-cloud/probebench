import { useState } from 'react'
import { BuildScreen } from './screens/BuildScreen'
import { FreezeScreen } from './screens/FreezeScreen'
import { RunScreen } from './run/RunScreen'
import { ResultsScreen } from './results/ResultsScreen'
import { ExportScreen } from './export/ExportScreen'
import { ReaderScreen } from './reader/ReaderScreen'
import type { DerivedConfig } from './build/types'
import './app.css'

type Step = 'build' | 'freeze' | 'run' | 'results' | 'export' | 'read'

const STEPS: { id: Step; n: string; label: string }[] = [
  { id: 'build', n: '01', label: 'Build' },
  { id: 'freeze', n: '02', label: 'Freeze' },
  { id: 'run', n: '03', label: 'Run' },
  { id: 'results', n: '04', label: 'Results' },
  { id: 'export', n: '05', label: 'Export' },
  { id: 'read', n: '06', label: 'Read' },
]

export default function App() {
  const [step, setStep] = useState<Step>('build')
  // Flow state shared across screens: Build produces a config → Freeze produces
  // an experimentId → Run/Results/Export consume that id.
  const [config, setConfig] = useState<DerivedConfig | null>(null)
  const [experimentId, setExperimentId] = useState<string | null>(null)

  function renderScreen() {
    switch (step) {
      case 'build':
        return (
          <BuildScreen
            onFreeze={(cfg) => {
              setConfig(cfg)
              setStep('freeze')
            }}
          />
        )
      case 'freeze':
        return (
          <FreezeScreen
            config={config}
            onFrozen={(id) => {
              setExperimentId(id)
              setStep('run')
            }}
          />
        )
      case 'run':
        return (
          <RunScreen
            experimentId={experimentId}
            onViewResults={() => setStep('results')}
          />
        )
      case 'results':
        return (
          <ResultsScreen
            experimentId={experimentId}
            onContinue={() => setStep('export')}
          />
        )
      case 'export':
        return <ExportScreen experimentId={experimentId} />
      case 'read':
        return <ReaderScreen />
    }
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="wordmark">
          ProbeBench<span> / console</span>
        </div>
        <div className="env">
          <span className="dot">●</span> local · openrouter connected · key loaded
        </div>
      </header>

      <nav className="flow" aria-label="Experiment flow">
        {STEPS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={s.id === step ? 'active' : undefined}
            aria-current={s.id === step ? 'step' : undefined}
            onClick={() => setStep(s.id)}
          >
            <span className="n">{s.n}</span> {s.label}
          </button>
        ))}
      </nav>

      <main>{renderScreen()}</main>
    </div>
  )
}
