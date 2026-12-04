import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Circle, CircleDashed, Copy, Loader2, MinusCircle, OctagonAlert, Square, X, XCircle } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

// ---------------------------------------------------------------- Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-accent text-on-accent hover:bg-accent2 border border-transparent font-semibold',
    secondary: 'bg-card2 text-fg border border-line hover:border-muted/60',
    ghost: 'text-muted hover:text-fg hover:bg-card2 border border-transparent',
    danger: 'bg-bad/10 text-bad border border-bad/40 hover:bg-bad/20',
  };
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg transition-colors duration-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-9 px-3.5 text-[13.5px]',
        styles[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Card
export function Card({ title, actions, children, className, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-line bg-card', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b kp-stitch px-4 py-3">
          <h2 className="text-[13.5px] font-semibold tracking-tight">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------- Status
const STATUS: Record<string, { label: string; tone: string; Icon: typeof Check }> = {
  passed: { label: 'Passed', tone: 'text-ok border-ok/40 bg-ok/10', Icon: CheckCircle2 },
  verified: { label: 'Verified', tone: 'text-ok border-ok/40 bg-ok/10', Icon: CheckCircle2 },
  // All linked tests passed, but at least one acceptance criterion has no test — not fully proven.
  partial: { label: 'Partially verified', tone: 'text-warn border-warn/40 bg-warn/10', Icon: CheckCircle2 },
  failed: { label: 'Failed', tone: 'text-bad border-bad/40 bg-bad/10', Icon: XCircle },
  error: { label: 'Error', tone: 'text-bad border-bad/40 bg-bad/10', Icon: OctagonAlert },
  skipped: { label: 'Skipped', tone: 'text-warn border-warn/40 bg-warn/10', Icon: MinusCircle },
  cancelled: { label: 'Cancelled', tone: 'text-warn border-warn/40 bg-warn/10', Icon: Square },
  'not-run': { label: 'Not run', tone: 'text-muted border-line bg-card2', Icon: Circle },
  untested: { label: 'No tests', tone: 'text-muted border-line bg-card2', Icon: CircleDashed },
  running: { label: 'Running', tone: 'text-accent border-accent/40 bg-accent/10', Icon: Loader2 },
  pending: { label: 'Pending', tone: 'text-muted border-line bg-card2', Icon: Circle },
  'verified-passing': { label: 'Verified passing', tone: 'text-ok border-ok/40 bg-ok/10', Icon: CheckCircle2 },
  'still-failing': { label: 'Still failing', tone: 'text-bad border-bad/40 bg-bad/10', Icon: XCircle },
};

/** Status always shows an icon and a word — never color alone. */
export function StatusBadge({ status, size = 'md', label }: { status: string; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const s = STATUS[status] ?? { label: status, tone: 'text-muted border-line', Icon: Circle };
  const Icon = s.Icon;
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap', s.tone, size === 'sm' ? 'px-1.5 py-px text-[11px]' : size === 'lg' ? 'px-3 py-1 text-[14px]' : 'px-2 py-0.5 text-[12px]')}>
      <Icon className={cx(size === 'lg' ? 'size-4' : 'size-3.5', status === 'running' && 'animate-spin')} aria-hidden />
      {label ?? s.label}
    </span>
  );
}

export function StatusIcon({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? STATUS['not-run']!;
  const Icon = s.Icon;
  const color = s.tone.split(' ')[0];
  return <Icon className={cx('size-4 shrink-0', color, status === 'running' && 'animate-spin', className)} aria-label={s.label} role="img" />;
}

// ---------------------------------------------------------------- Misc
export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  // IDs and paths: monospace but quiet, so they don't compete with the content around them.
  return <code className={cx('font-mono text-[12px] font-normal tracking-tight', className)}>{children}</code>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-muted text-[13px] py-8 justify-center">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center gap-2 py-10 px-6">
      {icon && <div className="text-muted mb-1">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {children && <div className="text-muted text-[13px] max-w-md">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: { message: string; hint?: string } | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2.5 text-[13px] flex items-start gap-2">
      <AlertTriangle className="size-4 text-bad mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1">
        <p className="text-fg">{error.message}</p>
        {error.hint && <p className="text-muted whitespace-pre-line mt-0.5">{error.hint}</p>}
      </div>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

export function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: 'ok' | 'bad' | 'warn' | 'muted'; hint?: string }) {
  const color = tone === 'ok' ? 'text-ok' : tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-fg';
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3" title={hint}>
      <p className="text-[12px] text-muted">{label}</p>
      <p className={cx('text-[22px] font-semibold tracking-tight tabular-nums mt-0.5', color)}>{value}</p>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={copied ? <Check className="size-3.5 text-ok" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.push({ tone: 'error', title: 'Clipboard unavailable', body: 'Select the text and copy it manually.' });
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  return (
    <div className="rounded-lg border border-line bg-bg2 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-line">
        <span className="text-[11.5px] text-muted">{label}</span>
        <CopyButton text={code} />
      </div>
      <pre className="p-3 overflow-x-auto font-mono text-[12px] leading-relaxed">{code}</pre>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg border border-line bg-bg2 p-0.5">
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx('h-7 px-3 rounded-md text-[12.5px] transition-colors', value === it.value ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: (id: string) => ReactNode; error?: string }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12.5px] font-medium">{label}</label>
      {children(id)}
      {hint && !error && <p className="text-[12px] text-muted">{hint}</p>}
      {error && <p className="text-[12px] text-bad">{error}</p>}
    </div>
  );
}

export const inputCls = 'w-full h-9 rounded-lg border border-line bg-bg2 px-3 text-[13.5px] text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none';
/** Same look as inputCls but sized to its content (for filter bars). */
export const selectCls = inputCls.replace('w-full', 'w-auto');

// ---------------------------------------------------------------- Modal
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []).filter((x) => !x.hasAttribute('disabled'));
    (focusables()[0] ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[8vh] bg-black/60 kp-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cx('w-full rounded-xl border border-line bg-card shadow-2xl max-h-[84vh] flex flex-col', wide ? 'max-w-5xl' : 'max-w-lg')}>
        <header className="flex items-center justify-between px-4 py-3 border-b border-line">
          <h2 id={titleId} className="font-semibold">{title}</h2>
          <Button variant="ghost" size="sm" aria-label="Close dialog" onClick={onClose} icon={<X className="size-4" aria-hidden />} />
        </header>
        <div className="p-4 overflow-y-auto">{children}</div>
        {footer && <footer className="flex justify-end gap-2 px-4 py-3 border-t border-line">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onClose, busy }: { open: boolean; title: string; body: ReactNode; confirmLabel: string; onConfirm: () => void; onClose: () => void; busy?: boolean }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="text-[13.5px] text-muted">{body}</div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Toasts
interface Toast { id: number; tone: 'success' | 'error' | 'info'; title: string; body?: string }
const ToastCtx = createContext<{ push: (t: Omit<Toast, 'id'>) => void }>({ push: () => undefined });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === 'error' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[min(360px,calc(100vw-2rem))]">
        {toasts.map((t) => (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className="kp-in rounded-lg border border-line bg-card2 shadow-xl px-3 py-2.5 flex gap-2 items-start">
            {t.tone === 'success' ? <CheckCircle2 className="size-4 text-ok mt-0.5" aria-hidden /> : t.tone === 'error' ? <XCircle className="size-4 text-bad mt-0.5" aria-hidden /> : <Circle className="size-4 text-accent mt-0.5" aria-hidden />}
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-medium">{t.title}</p>
              {t.body && <p className="text-[12.5px] text-muted whitespace-pre-line">{t.body}</p>}
            </div>
            <button className="text-muted hover:text-fg" aria-label="Dismiss notification" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-muted text-[13px] mt-1 max-w-3xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
