import { StrictMode, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import { App } from './App';
import { ToastProvider } from './components/ui';
import { ProjectProvider } from './lib/project';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="min-h-full grid place-items-center p-6">
        <div className="max-w-md rounded-xl border border-bad/40 bg-card p-5 space-y-2">
          <p className="font-semibold">Something went wrong in the dashboard.</p>
          <p className="text-muted text-[13px]">Your runs and evidence are safe on disk. Reload the page to continue.</p>
          <pre className="text-[12px] font-mono text-muted whitespace-pre-wrap">{this.state.error.message}</pre>
          <button className="mt-2 h-9 px-3 rounded-lg bg-accent text-on-accent font-semibold" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <ProjectProvider>
            <App />
          </ProjectProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
