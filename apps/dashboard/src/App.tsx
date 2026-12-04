import { useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ChevronsUpDown, FileSearch, FolderPlus, History, LayoutDashboard, ListChecks, Loader2, Network, Menu, PlayCircle, Plug, Settings, ShieldCheck, X } from 'lucide-react';
import { useProject } from './lib/project';
import { api } from './lib/api';
import { useAsync } from './lib/useAsync';
import { Button, cx, ErrorNote, Spinner } from './components/ui';
import { Welcome, AddProjectDialog } from './pages/Welcome';
import { Overview } from './pages/Overview';
import { Requirements } from './pages/Requirements';
import { Traceability } from './pages/Traceability';
import { Verification } from './pages/Verification';
import { EvidencePage } from './pages/Evidence';
import { HistoryPage } from './pages/History';
import { Integrations } from './pages/Integrations';
import { SettingsPage } from './pages/Settings';
import { SetupProject } from './pages/Setup';

const NAV = [
  { to: '/', label: 'Overview', Icon: LayoutDashboard, group: '' },
  { to: '/requirements', label: 'Requirements', Icon: ListChecks, group: 'Spec' },
  { to: '/traceability', label: 'Traceability', Icon: Network, group: 'Spec' },
  { to: '/verification', label: 'Verification', Icon: PlayCircle, group: 'Runs' },
  { to: '/evidence', label: 'Evidence', Icon: FileSearch, group: 'Runs' },
  { to: '/history', label: 'History', Icon: History, group: 'Runs' },
  { to: '/integrations', label: 'Integrations', Icon: Plug, group: 'Connect' },
  { to: '/settings', label: 'Settings', Icon: Settings, group: 'Connect' },
];

function ReadOnlyBanner() {
  const audit = useAsync(() => api.audit(), []);
  if (!audit.data?.readOnly) return null;
  return <p role="status" className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[13px]">Read-only viewer: results are visible, but running verification and editing are turned off on this dashboard.</p>;
}

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <span className="grid place-items-center size-7 rounded-lg bg-accent/15 text-accent"><ShieldCheck className="size-4" aria-hidden /></span>
      <span className="font-semibold tracking-tight">KiroProof</span>
      <span className="ml-1 text-[10px] uppercase tracking-wider text-accent/80 border border-accent/30 rounded px-1">lab</span>
    </div>
  );
}

function ProjectSwitcher() {
  const { state, projectId, selectProject } = useProject();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = state?.projects.find((p) => p.id === projectId);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-full flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-left hover:border-muted/50"
      >
        <span className="size-6 rounded-md bg-accent/15 text-accent grid place-items-center text-[11px] font-semibold shrink-0" aria-hidden>
          {(current?.name ?? '?').slice(0, 2).toUpperCase()}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] font-medium truncate">{current?.name ?? 'No project'}</span>
          <span className="block text-[11px] text-muted truncate">{current?.path ?? 'Select a project'}</span>
        </span>
        <ChevronsUpDown className="size-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div role="listbox" aria-label="Projects" className="absolute z-40 mt-1 w-full rounded-lg border border-line bg-card2 shadow-xl p-1 kp-in">
          {state?.projects.map((p) => (
            <button
              key={p.id}
              role="option"
              aria-selected={p.id === projectId}
              onClick={() => {
                setOpen(false);
                void selectProject(p.id);
              }}
              className={cx('w-full text-left rounded-md px-2 py-1.5 hover:bg-card', p.id === projectId && 'bg-card')}
            >
              <span className="block text-[13px] truncate">{p.name}</span>
              <span className="block text-[11px] text-muted truncate">{p.exists ? p.path : 'Folder missing'}</span>
            </button>
          ))}
          <button onClick={() => { setOpen(false); setAdding(true); }} className="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-accent hover:bg-card">
            <FolderPlus className="size-4" aria-hidden /> Open another project
          </button>
        </div>
      )}
      <AddProjectDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { live, isRunning, state } = useProject();
  return (
    <nav aria-label="Main" className="flex flex-col h-full gap-4 p-3">
      <div className="px-1 pt-1 hidden md:block"><Logo /></div>
      <ProjectSwitcher />
      <ul className="space-y-0.5">
        {NAV.map(({ to, label, Icon, group }, i) => (
          <li key={to}>
            {group && group !== NAV[i - 1]?.group && <p className="kp-label px-2.5 pt-3 pb-1" aria-hidden>{group}</p>}
            <NavLink
              to={to}
              end={to === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cx('flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[13.5px] transition-colors', isActive ? 'bg-accent/12 text-fg font-medium shadow-[inset_2px_0_0_var(--kp-accent)]' : 'text-muted hover:text-fg hover:bg-card')
              }
            >
              <Icon className="size-4" aria-hidden />
              {label}
              {to === '/verification' && isRunning && (
                <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent">
                  <Loader2 className="size-3 animate-spin" aria-hidden /> {live?.completed}/{live?.total}
                </span>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="mt-auto rounded-lg border border-line bg-card px-3 py-2.5 text-[11.5px] text-muted space-y-0.5">
        <p className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-ok" aria-hidden /> Local server · 127.0.0.1</p>
        <p>No account · data stays on this machine</p>
        <p className="font-mono">v{state?.version ?? '—'}</p>
      </div>
    </nav>
  );
}

export function App() {
  const { state, stateError, projectId, detail, detailError, reloadState } = useProject();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useEffect(() => setMenu(false), [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.altKey && /^[1-8]$/.test(e.key)) navigate(NAV[Number(e.key) - 1]!.to);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate]);

  if (stateError && !state) {
    return (
      <div className="min-h-full grid place-items-center p-6">
        <div className="max-w-md w-full"><ErrorNote error={stateError} onRetry={() => void reloadState()} /></div>
      </div>
    );
  }
  if (!state) return <Spinner label="Starting KiroProof" />;
  if (!projectId) return <Welcome />;

  let content;
  if (detailError) content = <ErrorNote error={detailError} />;
  else if (!detail) content = <Spinner label="Loading project" />;
  else if (!detail.hasConfig) content = <SetupProject />;
  else
    content = (
      <>
      <ReadOnlyBanner />
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/requirements" element={<Requirements />} />
        <Route path="/traceability" element={<Traceability />} />
        <Route path="/verification" element={<Verification />} />
        <Route path="/evidence" element={<EvidencePage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/integrations" element={<Integrations />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Overview />} />
      </Routes>
      </>
    );

  return (
    <div className="min-h-full md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 bg-card px-3 py-2 rounded-lg border border-line">Skip to content</a>
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg2/95 backdrop-blur px-4 h-12">
        <Logo />
        <Button variant="ghost" size="sm" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} onClick={() => setMenu((m) => !m)} icon={menu ? <X className="size-4" aria-hidden /> : <Menu className="size-4" aria-hidden />} />
      </header>
      {menu && <div className="md:hidden fixed inset-0 top-12 z-20 bg-bg2 overflow-y-auto"><Sidebar onNavigate={() => setMenu(false)} /></div>}
      <aside className="hidden md:block sticky top-0 h-screen border-r border-line bg-bg2">
        <Sidebar />
      </aside>
      <main id="main" className="min-w-0 px-4 sm:px-6 lg:px-8 py-6 max-w-[1280px] w-full">
        {content}
      </main>
    </div>
  );
}
