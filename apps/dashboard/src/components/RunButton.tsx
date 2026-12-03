import { useNavigate } from 'react-router-dom';
import { Play, Square } from 'lucide-react';
import { useProject } from '../lib/project';
import { Button } from './ui';

export function RunButton({ testIds, label = 'Run verification', size = 'md', navigateTo = '/verification', variant = 'primary' }: { testIds?: string[]; label?: string; size?: 'sm' | 'md'; navigateTo?: string | null; variant?: 'primary' | 'secondary' }) {
  const { isRunning, startRun, cancelRun, live, detail } = useProject();
  const navigate = useNavigate();
  const invalid = detail?.hasConfig && !detail.valid;
  if (isRunning) {
    return (
      <Button size={size} variant="danger" loading={live?.cancelling} onClick={() => void cancelRun()} icon={<Square className="size-3.5" aria-hidden />}>
        {live?.cancelling ? 'Cancelling…' : `Cancel run (${live?.completed ?? 0}/${live?.total ?? 0})`}
      </Button>
    );
  }
  return (
    <Button
      size={size}
      variant={variant}
      disabled={invalid}
      title={invalid ? 'Fix configuration issues first' : undefined}
      icon={<Play className="size-3.5" aria-hidden />}
      onClick={async () => {
        const id = await startRun(testIds ? { testIds } : {});
        if (id && navigateTo) navigate(navigateTo);
      }}
    >
      {label}
    </Button>
  );
}
