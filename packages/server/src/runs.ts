import { KiroProofError, type RunReport } from '@kiroproof/core';
import { runVerification, type RunEvent } from '@kiroproof/verification-engine';

export interface ActiveRun {
  projectId: string;
  runId: string;
  startedAt: string;
  controller: AbortController;
  events: RunEvent[];
  done: boolean;
}

type Listener = (e: RunEvent) => void;

/** Tracks one active run per project and fans out real engine events to SSE listeners. */
export class RunManager {
  private active = new Map<string, ActiveRun>();
  private listeners = new Map<string, Set<Listener>>();

  get(projectId: string): ActiveRun | null {
    const a = this.active.get(projectId);
    return a && !a.done ? a : null;
  }

  subscribe(projectId: string, fn: Listener): () => void {
    let set = this.listeners.get(projectId);
    if (!set) this.listeners.set(projectId, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(projectId: string, e: RunEvent) {
    for (const fn of this.listeners.get(projectId) ?? []) {
      try {
        fn(e);
      } catch {
        /* a broken SSE client must not affect the run */
      }
    }
  }

  /** Starts a run in the background; resolves with the run ID once it exists (or rejects on config errors). */
  start(projectId: string, projectDir: string, opts: { testIds?: string[]; label?: string; headless?: boolean }): Promise<{ runId: string; finished: Promise<RunReport | null> }> {
    if (this.get(projectId)) {
      return Promise.reject(new KiroProofError('RUN_IN_PROGRESS', 'A verification run is already in progress for this project', 'Wait for it to finish or cancel it.'));
    }
    const controller = new AbortController();
    return new Promise((resolve, reject) => {
      let entry: ActiveRun | null = null;
      const finished = runVerification({
        projectDir,
        ...(opts.testIds?.length ? { testIds: opts.testIds } : {}),
        ...(opts.label ? { label: opts.label } : {}),
        ...(opts.headless !== undefined ? { headless: opts.headless } : {}),
        trigger: 'dashboard',
        signal: controller.signal,
        onRunId: (runId) => {
          entry = { projectId, runId, startedAt: new Date().toISOString(), controller, events: [], done: false };
          this.active.set(projectId, entry);
          // onRunId fires synchronously inside runVerification(), before `finished` is assigned.
          queueMicrotask(() => resolve({ runId, finished }));
        },
        onEvent: (e) => {
          if (entry) {
            if (e.type !== 'log' || entry.events.length < 2000) entry.events.push(e);
          }
          this.emit(projectId, e);
        },
      })
        .then((r) => r)
        .catch((err) => {
          if (!entry) reject(err);
          else console.error(`[kiroproof] run ${entry.runId} failed unexpectedly:`, err);
          if (!entry) return null;
          else this.emit(projectId, { type: 'log', runId: entry.runId, level: 'error', message: String((err as Error).message), at: new Date().toISOString() });
          return null;
        })
        .finally(() => {
          if (entry) entry.done = true;
        });
    });
  }

  cancel(projectId: string, runId: string): boolean {
    const a = this.get(projectId);
    if (!a || a.runId !== runId) return false;
    a.controller.abort();
    return true;
  }

  cancelAll(): void {
    for (const a of this.active.values()) if (!a.done) a.controller.abort();
  }
}
