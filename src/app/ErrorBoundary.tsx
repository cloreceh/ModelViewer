import { Component, type ErrorInfo, type ReactNode } from 'react'
import { APP_NAME } from './version'

interface Props {
  children: ReactNode
}
interface State {
  error?: Error
}

// Catches anything that breaks while drawing the app (Week 11), so a bug
// shows a short message with Reload instead of a blank screen. Map and
// layer errors are handled where they happen (the error card); this is the
// last line.
export class ErrorBoundary extends Component<Props, State> {
  state: State = {}

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App error', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <main className="crash-screen" role="alert">
        <h1 className="t-heading">Something went wrong</h1>
        <p className="t-body">
          {APP_NAME} hit a problem and stopped. Reloading usually fixes it.
        </p>
        <button
          type="button"
          className="crash-reload t-body-strong"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
        <p className="crash-detail t-caption">{error.message}</p>
      </main>
    )
  }
}
