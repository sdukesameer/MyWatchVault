import { Component, type ReactNode } from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Empty } from './ui'

/** A screen that fails to load or draw shows this instead of taking the whole app down with it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="pt-20 lg:pt-10" role="alert">
        <Empty
          icon={<TriangleAlert className="size-7" />}
          title="This screen didn't load"
          action={
            <button className="btn-primary" onClick={() => window.location.reload()}>
              <RefreshCw className="size-4" /> Reload
            </button>
          }
        >
          Check your connection, then reload. Your vault is safe.
        </Empty>
      </div>
    )
  }
}
