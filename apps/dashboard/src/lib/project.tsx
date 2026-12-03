import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type ApiError, type AppStateDTO, type ProjectDetail, type RunEvent, type RunSummaryRecord, type StepResult, type TestResult } from './api';
import { useToast } from '../components/ui';

export interface LiveRun {
  runId: string;
  startedAt: string;
  total: number;
  completed: number;
  order: { id: string; name: string; requirementId: string }[];
  state: Record<string, 'pending' | 'running' | TestResult['status']>;
  results: Record<string, TestResult>;
  steps: Record<string, StepResult[]>;
  currentTestId: string | null;
  logs: { level: string; message: string; at: string }[];
  finished: { status: string; durationMs: number } | null;
  cancelling: boolean;
}

export function reduceLive(prev: LiveRun | null, e: RunEvent): LiveRun | null {
  if (e.type === 'run-started') {
    return {
      runId: e.runId,
      startedAt: e.startedAt,
      total: e.total,
      completed: 0,
      order: e.tests,
      state: Object.fromEntries(e.tests.map((t) => [t.id, 'pending' as const])),
      results: {},
      steps: {},
      currentTestId: null,
      logs: [],
      finished: null,
      cancelling: false,
    };
  }
  if (!prev || prev.runId !== e.runId) return prev;
  switch (e.type) {
    case 'test-started':
      return { ...prev, currentTestId: e.testId, state: { ...prev.state, [e.testId]: 'running' }, steps: { ...prev.steps, [e.testId]: [] } };
    case 'step-finished':
      return { ...prev, steps: { ...prev.steps, [e.testId]: [...(prev.steps[e.testId] ?? []), e.step] } };
    case 'test-finished':
      return { ...prev, completed: e.completed, state: { ...prev.state, [e.test.id]: e.test.status }, results: { ...prev.results, [e.test.id]: e.test }, currentTestId: null };
    case 'log':
      return { ...prev, logs: [...prev.logs.slice(-299), { level: e.level, message: e.message, at: e.at }] };
    case 'run-finished':
      return { ...prev, finished: { status: e.status, durationMs: e.durationMs }, currentTestId: null };
  }
}

interface Ctx {
  state: AppStateDTO | null;
  stateError: ApiError | null;
  projectId: string | null;
  detail: ProjectDetail | null;
  detailError: ApiError | null;
  runs: RunSummaryRecord[];
  live: LiveRun | null;
  reloadState: () => Promise<void>;
  reloadProject: () => Promise<void>;
  selectProject: (id: string) => Promise<void>;
  addProject: (path: string) => Promise<boolean>;
  startRun: (opts?: { testIds?: string[]; label?: string }) => Promise<string | null>;
  cancelRun: () => Promise<void>;
  isRunning: boolean;
}

const ProjectCtx = createContext<Ctx | null>(null);
export const useProject = () => {
  const c = useContext(ProjectCtx);
  if (!c) throw new Error('useProject outside provider');
  return c;
};

export function ProjectProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [state, setState] = useState<AppStateDTO | null>(null);
  const [stateError, setStateError] = useState<ApiError | null>(null);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [detailError, setDetailError] = useState<ApiError | null>(null);
  const [runs, setRuns] = useState<RunSummaryRecord[]>([]);
  const [live, setLive] = useState<LiveRun | null>(null);
  const projectId = state?.activeProjectId && state.projects.some((p) => p.id === state.activeProjectId) ? state.activeProjectId : null;
  const pidRef = useRef(projectId);
  pidRef.current = projectId;

  const reloadState = useCallback(async () => {
    try {
      const s = await api.state();
      setState(s);
      setStateError(null);
      document.documentElement.dataset.theme = s.preferences.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : s.preferences.theme;
    } catch (e) {
      setStateError(e as ApiError);
    }
  }, []);

  const reloadProject = useCallback(async () => {
    const id = pidRef.current;
    if (!id) {
      setDetail(null);
      setRuns([]);
      return;
    }
    try {
      const [d, r] = await Promise.all([api.project(id), api.runs(id).catch(() => [] as RunSummaryRecord[])]);
      if (pidRef.current !== id) return;
      setDetail(d);
      setRuns(r);
      setDetailError(null);
    } catch (e) {
      setDetailError(e as ApiError);
    }
  }, []);

  useEffect(() => {
    void reloadState();
  }, [reloadState]);

  useEffect(() => {
    setDetail(null);
    setLive(null);
    void reloadProject();
    if (!projectId) return;
    let cancelled = false;
    // Replay any run already in progress, then follow live events.
    api.activeRun(projectId).then((a) => {
      if (cancelled || !a) return;
      setLive(a.events.reduce<LiveRun | null>((acc, e) => reduceLive(acc, e), null));
    }).catch(() => undefined);
    const es = new EventSource(`/api/projects/${encodeURIComponent(projectId)}/events`);
    es.onmessage = (msg) => {
      try {
        const e = JSON.parse(msg.data) as RunEvent;
        setLive((prev) => reduceLive(prev, e));
        if (e.type === 'run-finished') {
          void reloadProject();
          toast.push({
            tone: e.status === 'passed' ? 'success' : e.status === 'failed' || e.status === 'error' ? 'error' : 'info',
            title: `Run ${e.status}`,
            body: `${e.summary.passed} passed · ${e.summary.failed} failed · ${e.summary.error} error · ${e.summary.skipped} skipped`,
          });
        }
      } catch {
        /* ignore malformed */
      }
    };
    return () => {
      cancelled = true;
      es.close();
    };
  }, [projectId, reloadProject, toast]);

  const selectProject = useCallback(async (id: string) => {
    try {
      await api.activate(id);
      await reloadState();
    } catch (e) {
      toast.push({ tone: 'error', title: 'Could not open project', body: (e as ApiError).message });
    }
  }, [reloadState, toast]);

  const addProject = useCallback(async (path: string) => {
    try {
      const p = await api.addProject(path);
      await reloadState();
      toast.push({ tone: 'success', title: `Opened ${p.name}`, body: p.hasConfig ? 'Configuration found.' : 'No kiroproof.config.json yet — you can create one.' });
      return true;
    } catch (e) {
      const err = e as ApiError;
      toast.push({ tone: 'error', title: err.message, ...(err.hint ? { body: err.hint } : {}) });
      return false;
    }
  }, [reloadState, toast]);

  const startRun = useCallback(async (opts: { testIds?: string[]; label?: string } = {}) => {
    const id = pidRef.current;
    if (!id) return null;
    try {
      const { runId } = await api.startRun(id, opts);
      void reloadProject();
      return runId;
    } catch (e) {
      const err = e as ApiError;
      toast.push({ tone: 'error', title: err.message, ...(err.hint ? { body: err.hint } : {}) });
      return null;
    }
  }, [reloadProject, toast]);

  const cancelRun = useCallback(async () => {
    const id = pidRef.current;
    if (!id || !live || live.finished) return;
    setLive((l) => (l ? { ...l, cancelling: true } : l));
    try {
      await api.cancelRun(id, live.runId);
    } catch (e) {
      toast.push({ tone: 'error', title: 'Cancel failed', body: (e as ApiError).message });
    }
  }, [live, toast]);

  const isRunning = !!live && !live.finished;
  const value = useMemo<Ctx>(
    () => ({ state, stateError, projectId, detail, detailError, runs, live, reloadState, reloadProject, selectProject, addProject, startRun, cancelRun, isRunning }),
    [state, stateError, projectId, detail, detailError, runs, live, reloadState, reloadProject, selectProject, addProject, startRun, cancelRun, isRunning],
  );
  return <ProjectCtx.Provider value={value}>{children}</ProjectCtx.Provider>;
}
