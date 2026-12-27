import { RefreshCw } from 'lucide-preact';

import { useStatusRefresh } from '../markers';
import type { Server } from '../types';

type Props = { busy: boolean; seconds: number | undefined; onClick: () => void };

export function Refresh({ busy, seconds, onClick }: Props) {
  return (
    <button type="button" class="btn btn-sm refresh" disabled={busy} onClick={onClick}>
      <RefreshCw size={14} aria-hidden="true" class={busy ? 'turning' : undefined} />
      {busy ? 'Refreshing' : 'Refresh'}
      {!busy && seconds !== undefined && <span class="count">{seconds}s</span>}
    </button>
  );
}

export function StatusRefresh({ server }: { server: Server }) {
  const { busy, seconds, refresh } = useStatusRefresh(server);
  return <Refresh busy={busy} seconds={seconds} onClick={refresh} />;
}
