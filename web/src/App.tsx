import { useState } from 'react'
import { BuildScreen } from './screens/BuildScreen'
import { FreezeScreen } from './screens/FreezeScreen'
import { RunScreen } from './screens/RunScreen'
import { ResultsScreen } from './screens/ResultsScreen'
import { ExportScreen } from './screens/ExportScreen'
import './app.css'

type Step = 'build' | 'freeze' | 'run' | 'results' | 'export'

const STEPS: { id: Step; n: string; label: string }[] = [
  { id: 'build', n: '01', label: 'Build' },
  { id: 'freeze', n: '02', label: 'Freeze' },
  { id: 'run', n: '03', label: 'Run' },
  { id: 'results', n: '04', label: 'Results' },
  { id: 'export', n: '05', label: 'Export' },
]

const SCREENS: Record<Step, () => React.JSX.Element> = {
  build: BuildScreen,
  freeze: FreezeScreen,
  run: RunScreen,
  results: ResultsScreen,
  export: ExportScreen,
}

export default function App() {
  const [step, setStep] = useState<Step>('build')
  const Screen = SCREENS[step]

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

      <main>
        <Screen />
      </main>
    </div>
  )
}
